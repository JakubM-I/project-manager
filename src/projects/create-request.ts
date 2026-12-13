import { createHash } from 'node:crypto';
import {
  NAME_MAX_CHARACTERS,
  OPTIONAL_TEXT_MAX_CHARACTERS,
  isProjectStatus,
  type ProjectStatus,
} from './project.js';

/**
 * The normal form of one create command.
 *
 * Reading the body here is the only place that decides what a valid create
 * request is, so the route, the fingerprint and the stored record all agree on
 * which values count as the same command.
 */

/** Fields the create route accepts; anything else is a malformed request. */
const ACCEPTED_FIELDS = new Set(['name', 'status', 'description', 'currentState']);

/** Marks a field that is present but breaks its rule. Absent fields use `null`. */
const INVALID = Symbol('invalid');

export interface CreateProjectInput {
  readonly name: string;
  readonly status: ProjectStatus;
  readonly description: string | null;
  readonly currentState: string | null;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether the text is well-formed UTF-16.
 *
 * JSON can carry a lone high or low surrogate escape, which is not a Unicode
 * character. SQLite stores such a string with `U+FFFD` in place of the lone
 * surrogate, so accepting it would make the create answer and a later read
 * disagree about the same field. Both are rejected at the door instead.
 */
function isWellFormedText(value: string): boolean {
  return value.isWellFormed();
}

/** Counts Unicode code points, so a surrogate pair is one character. */
function characterCount(value: string): number {
  return [...value].length;
}

/**
 * Reads the required name.
 *
 * Only the surrounding whitespace is trimmed; the remaining characters are kept
 * exactly, so a name with inner spaces stays as the owner wrote it.
 */
function readName(value: unknown): string | typeof INVALID {
  if (typeof value !== 'string' || !isWellFormedText(value)) {
    return INVALID;
  }

  const trimmed = value.trim();
  const characters = characterCount(trimmed);
  if (characters < 1 || characters > NAME_MAX_CHARACTERS) {
    return INVALID;
  }

  return trimmed;
}

/**
 * Reads one optional text field.
 *
 * A missing field and a field that trims to nothing both become `null`. A
 * present value must be text and may not exceed the field limit after trimming.
 * Newlines and inner characters survive the trim.
 */
function readOptionalText(value: unknown): string | null | typeof INVALID {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || !isWellFormedText(value)) {
    return INVALID;
  }

  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (characterCount(trimmed) > OPTIONAL_TEXT_MAX_CHARACTERS) {
    return INVALID;
  }

  return trimmed;
}

function readStatus(value: unknown): ProjectStatus | typeof INVALID {
  if (value === undefined) {
    return 'planned';
  }
  return isProjectStatus(value) ? value : INVALID;
}

/**
 * Validates one create body and returns its normalized form, or `undefined`
 * when the body is malformed. An unknown field, a wrong type, text that is not
 * well-formed UTF-16, an empty name, a name over 200 characters, an optional
 * text over 4000 characters or an unknown status all make the request invalid.
 *
 * This runs before the fingerprint is computed and before any transaction, so a
 * rejected request never reaches the idempotency register.
 */
export function readCreateProjectInput(body: unknown): CreateProjectInput | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_FIELDS.has(key))) {
    return undefined;
  }

  const name = readName(body['name']);
  if (name === INVALID) {
    return undefined;
  }

  const status = readStatus(body['status']);
  if (status === INVALID) {
    return undefined;
  }

  const description = readOptionalText(body['description']);
  if (description === INVALID) {
    return undefined;
  }

  const currentState = readOptionalText(body['currentState']);
  if (currentState === INVALID) {
    return undefined;
  }

  return { name, status, description, currentState };
}

/**
 * Stable digest of the normalized create command.
 *
 * Two requests share a command when their normalized fields are equal, so a
 * retried create that only differs in surrounding whitespace replays instead of
 * conflicting. SHA-256 keeps the stored comparison value fixed-width and the
 * canonical JSON order explicit.
 */
export function fingerprintCreateProjectInput(input: CreateProjectInput): string {
  const canonical = JSON.stringify([
    input.name,
    input.status,
    input.description,
    input.currentState,
  ]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
