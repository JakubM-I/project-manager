import { createHash } from 'node:crypto';
import { readEventDate, type EventDateFailure } from './event-date.js';
import { HISTORY_TEXT_MAX_CHARACTERS } from './history.js';

/**
 * The normal form of one history command.
 *
 * Reading the body here is the only place that decides what a valid history
 * command is, so the route, the fingerprint and the stored record all agree on
 * which values count as the same command. A later MCP adapter reuses these rules
 * instead of writing the table on its own.
 *
 * A correction always names the entry version it was read from, so a retry after a
 * newer correction is a distinct command rather than an accidental overwrite.
 */

/** Body fields one history write accepts; anything else is a malformed request. */
const ACCEPTED_ADD_KEYS = new Set(['text']);
const ACCEPTED_CORRECT_KEYS = new Set(['text', 'expectedVersion']);
const ACCEPTED_DELETE_KEYS = new Set(['expectedVersion']);
const ACCEPTED_ENTRY_KEYS = new Set(['text', 'occurredAt']);

/** Marks a field that is present but breaks its rule. Absent fields use `null`. */
const INVALID = Symbol('invalid');

/** Upper bound on an entry id sent back in a correction, counted in code points. */
const ENTRY_ID_MAX_CHARACTERS = 200;

/** The operation names the idempotency register stores per history command. */
export const ADD_HISTORY_ENTRY_OPERATION = 'add_project_history_entry';
export const CORRECT_HISTORY_ENTRY_OPERATION = 'correct_project_history_entry';
export const DELETE_HISTORY_ENTRY_OPERATION = 'delete_project_history_entry';

/**
 * The operation name the group register stores for one accepted group.
 *
 * A group is its own operation, not a series of single appends: the register then
 * keeps the whole accepted list apart from every single entry command, even when
 * both use the same key spelling.
 */
export const APPEND_HISTORY_ENTRIES_OPERATION = 'append_project_history_entries';

/** A new entry's text, already trimmed. */
export type AddHistoryCommand = { readonly text: string };

/** One entry of an accepted group: its text and its event date, if it has one. */
export interface HistoryEntryInput {
  readonly text: string;
  /** The event as an ISO 8601 UTC string, or `null` when the entry has no date. */
  readonly occurredAt: string | null;
}

/** A correction of one entry, based on the version it was read from. */
export interface CorrectHistoryCommand {
  readonly text: string;
  readonly expectedVersion: number;
}

/** A deletion of one entry, based on the version it was read from. */
export interface DeleteHistoryCommand {
  readonly expectedVersion: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether the text is well-formed UTF-16, for the same reason as the create body. */
function isWellFormedText(value: string): boolean {
  return value.isWellFormed();
}

/**
 * Whether the text carries a NUL character.
 *
 * `U+0000` is not storable as plain text: SQLite binds a JS string through a
 * NUL-terminated buffer, so an entry containing it is cut at that byte and the
 * stored row no longer matches what the owner accepted. The whole entry is
 * refused instead of being stripped or shortened, which keeps the accepted text
 * and the stored text identical.
 *
 * Only the group reader applies this rule. A single append and a correction keep
 * the rules they had before the group existed, so their answers do not change.
 */
function hasNulCharacter(value: string): boolean {
  return value.includes('\u0000');
}

/** Counts Unicode code points, so a surrogate pair is one character. */
function characterCount(value: string): number {
  return [...value].length;
}

/**
 * Reads one entry's text.
 *
 * The text is treated as plain text: it is trimmed, may not be empty and may not
 * exceed the shared limit for the longer card texts. Newlines and inner characters
 * survive, so an entry may carry a short multi-line note.
 *
 * This reader keeps the rules the single append and the correction have always
 * applied. The extra refusal of a NUL character belongs to the group command
 * alone, which checks it in {@link readGroupEntry}, so a single entry and a
 * correction answer exactly what they answered before the group existed.
 */
function readHistoryText(value: unknown): string | typeof INVALID {
  if (typeof value !== 'string' || !isWellFormedText(value)) {
    return INVALID;
  }
  const trimmed = value.trim();
  const characters = characterCount(trimmed);
  if (characters < 1 || characters > HISTORY_TEXT_MAX_CHARACTERS) {
    return INVALID;
  }
  return trimmed;
}

/**
 * Reads the expected version a correction was based on.
 *
 * A version is a whole number from one upwards: an entry exists at version `1`
 * before any correction, so `0` never describes a readable entry.
 */
function readExpectedVersion(value: unknown): number | typeof INVALID {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    return INVALID;
  }
  return value;
}

/** Reads one listed entry id; membership is verified against the project later. */
export function readEntryId(value: unknown): string | undefined {
  if (typeof value !== 'string' || !isWellFormedText(value)) {
    return undefined;
  }
  if (value.length < 1 || characterCount(value) > ENTRY_ID_MAX_CHARACTERS) {
    return undefined;
  }
  return value;
}

/**
 * Validates one add body.
 *
 * An entry is appended to the end of the history's read order, so the command
 * carries no version: an append cannot contradict a newer correction.
 */
export function readAddHistoryCommand(body: unknown): AddHistoryCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_ADD_KEYS.has(key))) {
    return undefined;
  }
  const text = readHistoryText(body['text']);
  return text === INVALID ? undefined : { text };
}

/** Validates one correction body. */
export function readCorrectHistoryCommand(body: unknown): CorrectHistoryCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_CORRECT_KEYS.has(key))) {
    return undefined;
  }
  const expectedVersion = readExpectedVersion(body['expectedVersion']);
  if (expectedVersion === INVALID) {
    return undefined;
  }
  const text = readHistoryText(body['text']);
  return text === INVALID ? undefined : { text, expectedVersion };
}

/**
 * Validates one deletion body.
 *
 * The command names only the version the owner was shown. Extra keys, a missing
 * version and a defaulted value are all refused, so a retry cannot silently
 * target a newer correction.
 */
export function readDeleteHistoryCommand(body: unknown): DeleteHistoryCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_DELETE_KEYS.has(key))) {
    return undefined;
  }
  const expectedVersion = readExpectedVersion(body['expectedVersion']);
  return expectedVersion === INVALID ? undefined : { expectedVersion };
}

/** Stable digest of the normalized add command. */
export function fingerprintAddHistoryEntry(projectId: string, command: AddHistoryCommand): string {
  return digest([projectId, command.text]);
}

/** Stable digest of the normalized correction command. */
export function fingerprintCorrectHistoryEntry(
  projectId: string,
  entryId: string,
  command: CorrectHistoryCommand,
): string {
  return digest([projectId, entryId, command.expectedVersion, command.text]);
}

/** Stable digest of the normalized deletion command. */
export function fingerprintDeleteHistoryEntry(
  projectId: string,
  entryId: string,
  command: DeleteHistoryCommand,
): string {
  return digest([projectId, entryId, command.expectedVersion]);
}

/** The normalized group a group command writes, in the order it will be stored. */
export type AppendHistoryEntriesCommand = readonly HistoryEntryInput[];

/**
 * Reads one entry of a group command.
 *
 * The entry keeps the shared text rule of a single append, so a group can never
 * store content the composer would refuse. An unknown key, a text that is not
 * plain well-formed text within the shared limit, or an event date that names no
 * real moment refuses the whole entry.
 */
function readGroupEntry(value: unknown, nowMs: number): HistoryEntryInput | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  if (Object.keys(value).some((key) => !ACCEPTED_ENTRY_KEYS.has(key))) {
    return undefined;
  }
  // A group is checked as a whole before its form, and SQLite binds a JS string
  // through a NUL-terminated buffer: an entry containing `U+0000` would be cut at
  // that byte, so the whole group is refused rather than stored differently from
  // what the owner accepted. The check stays here, in the group reader, so the
  // single append and the correction keep their own long-standing rules.
  if (typeof value['text'] === 'string' && hasNulCharacter(value['text'])) {
    return undefined;
  }
  const text = readHistoryText(value['text']);
  if (text === INVALID) {
    return undefined;
  }
  const occurredAt = readEventDate(value['occurredAt'], nowMs);
  if (!occurredAt.ok) {
    return undefined;
  }
  return { text, occurredAt: occurredAt.occurredAt };
}

/** Why one presented group cannot be written, in the terms the caller acts on. */
export type AppendHistoryEntriesFailure =
  | { readonly reason: 'empty_list'; readonly detail: string }
  | { readonly reason: 'invalid_entry'; readonly index: number; readonly detail: string }
  | { readonly reason: 'invalid_date'; readonly index: number; readonly failure: EventDateFailure; readonly detail: string };

/** The answer of reading one group command. */
export type AppendHistoryEntriesRead =
  | { readonly ok: true; readonly command: AppendHistoryEntriesCommand }
  | ({ readonly ok: false } & AppendHistoryEntriesFailure);

/**
 * Validates one group of entries as a whole.
 *
 * The whole list is checked before any form is opened, so a single malformed entry
 * refuses the entire group instead of writing the rest. The order is kept exactly
 * as written: it is the order the form shows and the order the fingerprint names,
 * and nothing here merges or splits an entry.
 */
export function readAppendHistoryEntriesCommand(
  value: unknown,
  nowMs: number,
): AppendHistoryEntriesRead {
  if (!Array.isArray(value) || value.length < 1) {
    return {
      ok: false,
      reason: 'empty_list',
      detail: 'history must hold at least one entry with text and an optional occurredAt',
    };
  }
  const entries: HistoryEntryInput[] = [];
  for (const [index, raw] of value.entries()) {
    const entry = readGroupEntry(raw, nowMs);
    if (entry === undefined) {
      // The date and the text fail differently, so the caller learns which rule
      // the entry broke instead of a single generic refusal.
      const plain = isPlainObject(raw) ? raw : undefined;
      const dateFailure =
        plain === undefined || Object.keys(plain).some((key) => !ACCEPTED_ENTRY_KEYS.has(key))
          ? undefined
          : readEventDate(plain['occurredAt'], nowMs);
      if (dateFailure !== undefined && !dateFailure.ok) {
        return {
          ok: false,
          reason: 'invalid_date',
          index,
          failure: dateFailure.failure,
          detail: dateFailureDetail(dateFailure.failure),
        };
      }
      return {
        ok: false,
        reason: 'invalid_entry',
        index,
        detail:
          'every history entry must be an object with a non-empty text within the shared limit and only the text and occurredAt keys',
      };
    }
    entries.push(entry);
  }
  return { ok: true, command: entries };
}

/** The sentence one refused event date answers with. */
function dateFailureDetail(failure: EventDateFailure): string {
  switch (failure) {
    case 'missing_zone':
      return 'occurredAt with a time needs an explicit zone: end it with Z or an offset such as +02:00';
    case 'future_day':
      return 'occurredAt may not name a day after today in Europe/Warsaw';
    case 'invalid_calendar':
      return 'occurredAt must name a real calendar day and a real time';
    default:
      return 'occurredAt must be YYYY-MM-DD or a full ISO instant such as 2026-12-20T09:30:00Z';
  }
}

/**
 * Stable digest of one normalized group command.
 *
 * Two requests share a group when their project, the ordered texts and the
 * ordered event dates are equal, so an identical retry after a lost answer
 * replays instead of appending twice. A changed text, date or order under the same
 * key is a different group and is refused.
 */
export function fingerprintAppendHistoryEntries(
  projectId: string,
  command: AppendHistoryEntriesCommand,
): string {
  return digest([projectId, APPEND_HISTORY_ENTRIES_OPERATION, command.map((entry) => [entry.text, entry.occurredAt])]);
}

/**
 * Stable digest of one normalized command.
 *
 * Two requests share a command when their project, entry, expected version and
 * value are equal, so a retry after a lost answer replays instead of conflicting,
 * while a changed value or a newer base version is a different command under the
 * same key and is refused.
 */
function digest(parts: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts), 'utf8').digest('hex');
}
