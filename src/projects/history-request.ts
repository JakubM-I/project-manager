import { createHash } from 'node:crypto';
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

/** Marks a field that is present but breaks its rule. Absent fields use `null`. */
const INVALID = Symbol('invalid');

/** Upper bound on an entry id sent back in a correction, counted in code points. */
const ENTRY_ID_MAX_CHARACTERS = 200;

/** The operation names the idempotency register stores per history command. */
export const ADD_HISTORY_ENTRY_OPERATION = 'add_project_history_entry';
export const CORRECT_HISTORY_ENTRY_OPERATION = 'correct_project_history_entry';
export const DELETE_HISTORY_ENTRY_OPERATION = 'delete_project_history_entry';

/** A new entry's text, already trimmed. */
export type AddHistoryCommand = { readonly text: string };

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
