import { createHash } from 'node:crypto';
import { readTechnologies } from './technologies.js';
import {
  NAME_MAX_CHARACTERS,
  OPTIONAL_TEXT_MAX_CHARACTERS,
  isProjectStatus,
  type ProjectField,
  type ProjectLink,
  type ProjectStatus,
} from './project.js';

/**
 * The normal form of one field or status command.
 *
 * Reading the body here is the only place that decides what a valid field
 * command is, so the route, the fingerprint and the stored record all agree on
 * which values count as the same command. The MCP adapter can reuse these rules
 * when it writes the same fields.
 */

/** Body fields a field command accepts; anything else is a malformed request. */
const ACCEPTED_FIELDS = new Set(['value', 'expectedVersion']);

/** Keys the details value accepts; anything else is a malformed request. */
const ACCEPTED_DETAILS_KEYS = new Set(['text', 'links', 'technologies']);

/** Keys one link accepts. */
const ACCEPTED_LINK_KEYS = new Set(['label', 'url']);

/** Upper bound on a link label, counted in Unicode code points. */
const LINK_LABEL_MAX_CHARACTERS = NAME_MAX_CHARACTERS;

/** Upper bound on a link address, counted in Unicode code points. */
const LINK_URL_MAX_CHARACTERS = OPTIONAL_TEXT_MAX_CHARACTERS;

/** Marks a field that is present but breaks its rule. Absent fields use `null`. */
const INVALID = Symbol('invalid');

/** The card fields that carry their own text; status has a route of its own. */
export const TEXT_PROJECT_FIELDS = [
  'name',
  'description',
  'currentState',
  'plan',
  'details',
] as const;

export type TextProjectField = (typeof TEXT_PROJECT_FIELDS)[number];

/**
 * One normalized command: the field it writes, the version the draft was read
 * from and the value to store.
 */
/**
 * The details section as a command names it.
 *
 * `technologies` is absent when the body did not name it, and the stored list
 * then stays as it is. A panel tab opened before the list existed sends such a
 * body, so its save can never clear technologies it does not know about.
 */
export interface ProjectDetailsInput {
  readonly text: string | null;
  readonly links: readonly ProjectLink[];
  readonly technologies?: readonly string[];
}

export type ProjectFieldCommand =
  | { readonly field: 'name'; readonly expectedVersion: number; readonly name: string }
  | { readonly field: 'description'; readonly expectedVersion: number; readonly text: string | null }
  | { readonly field: 'currentState'; readonly expectedVersion: number; readonly text: string | null }
  | { readonly field: 'plan'; readonly expectedVersion: number; readonly text: string | null }
  | { readonly field: 'details'; readonly expectedVersion: number; readonly details: ProjectDetailsInput }
  | { readonly field: 'status'; readonly expectedVersion: number; readonly status: ProjectStatus };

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
 * Reads the expected version a draft was based on.
 *
 * A version is a whole number from zero upwards; zero means no field command has
 * written the value yet.
 */
function readExpectedVersion(value: unknown): number | typeof INVALID {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return INVALID;
  }
  return value;
}

/** Reads the required name with the create contract's limit and trimming. */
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
 * A missing value, `null` and a value that trims to nothing all become `null`,
 * so clearing a field is the same command as never setting it. A present value
 * must be text and may not exceed the field limit after trimming.
 */
function readOptionalText(value: unknown): string | null | typeof INVALID {
  if (value === undefined || value === null) {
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

/**
 * Whether the address is absolute and uses a scheme a link may have.
 *
 * Only `http:` and `https:` pass, so a `javascript:`, `data:` or `file:` address
 * can never be stored and later rendered as a link. The parsed address is what
 * gets stored, which drops surrounding whitespace and normalizes the spelling.
 */
function isLinkAddress(value: string): boolean {
  if (!URL.canParse(value)) {
    return false;
  }
  const url = new URL(value);
  return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.length > 0;
}

function readLink(value: unknown): ProjectLink | typeof INVALID {
  if (!isPlainObject(value)) {
    return INVALID;
  }
  if (Object.keys(value).some((key) => !ACCEPTED_LINK_KEYS.has(key))) {
    return INVALID;
  }

  const label = value['label'];
  if (typeof label !== 'string' || !isWellFormedText(label)) {
    return INVALID;
  }
  const trimmedLabel = label.trim();
  if (trimmedLabel.length < 1 || characterCount(trimmedLabel) > LINK_LABEL_MAX_CHARACTERS) {
    return INVALID;
  }

  const url = value['url'];
  if (typeof url !== 'string' || !isWellFormedText(url)) {
    return INVALID;
  }
  const trimmedUrl = url.trim();
  if (characterCount(trimmedUrl) > LINK_URL_MAX_CHARACTERS || !isLinkAddress(trimmedUrl)) {
    return INVALID;
  }

  return { label: trimmedLabel, url: new URL(trimmedUrl).href };
}

/**
 * Reads one link with the shared label and address rules, or `undefined` when it
 * breaks them.
 *
 * The panel's section editor and the agent's single-link command both use this
 * reader, so the two channels store exactly the same normalized pair: the same
 * label bounds, the same code-point count and the same absolute HTTP/HTTPS
 * address. No request is ever made to the address itself.
 */
export function readProjectLink(value: unknown): ProjectLink | undefined {
  const link = readLink(value);
  return link === INVALID ? undefined : link;
}

/**
 * Reads the version a draft was based on, or `undefined` when it is not a whole
 * number from zero upwards.
 */
export function readProjectVersion(value: unknown): number | undefined {
  const version = readExpectedVersion(value);
  return version === INVALID ? undefined : version;
}

/**
 * Reads the order-preserving list of links.
 *
 * The editor's order is the stored order, so the list is kept as written and the
 * position is derived from the index. An empty list clears the section's links.
 */
function readDetails(value: unknown): ProjectDetailsInput | typeof INVALID {
  if (!isPlainObject(value)) {
    return INVALID;
  }
  if (Object.keys(value).some((key) => !ACCEPTED_DETAILS_KEYS.has(key))) {
    return INVALID;
  }

  const text = readOptionalText(value['text']);
  if (text === INVALID) {
    return INVALID;
  }

  const rawLinks = value['links'];
  if (!Array.isArray(rawLinks)) {
    return INVALID;
  }

  const links: ProjectLink[] = [];
  for (const rawLink of rawLinks) {
    const link = readLink(rawLink);
    if (link === INVALID) {
      return INVALID;
    }
    links.push(link);
  }

  if (value['technologies'] === undefined) {
    return { text, links };
  }
  const technologies = readTechnologies(value['technologies']);
  return technologies === undefined ? INVALID : { text, links, technologies };
}

/**
 * Reads the value of one text field.
 *
 * `details` carries the section text and its link list in one value; the other
 * fields carry a string or `null`.
 */
function readTextValue(field: TextProjectField, value: unknown): ProjectFieldCommand | typeof INVALID {
  if (field === 'details') {
    const details = readDetails(value);
    return details === INVALID ? INVALID : { field: 'details', expectedVersion: 0, details };
  }
  if (field === 'name') {
    const name = readName(value);
    return name === INVALID ? INVALID : { field: 'name', expectedVersion: 0, name };
  }

  const text = readOptionalText(value);
  return text === INVALID ? INVALID : { field, expectedVersion: 0, text };
}

/** Rebuilds one text command with its expected version, keeping the value type. */
function withExpectedVersion(
  command: ProjectFieldCommand,
  expectedVersion: number,
): ProjectFieldCommand {
  switch (command.field) {
    case 'name':
      return { field: 'name', expectedVersion, name: command.name };
    case 'details':
      return { field: 'details', expectedVersion, details: command.details };
    case 'status':
      return { field: 'status', expectedVersion, status: command.status };
    default:
      return { field: command.field, expectedVersion, text: command.text };
  }
}

/**
 * Validates one field body and returns the normalized command, or `undefined`
 * when the body is malformed.
 *
 * The body carries only the edited value and the version the draft was read
 * from; the project, the field and the clock come from the request and the
 * server. An unknown body key, a value that breaks the field's rule or a version
 * that is not a whole number from zero makes the request invalid, so it never
 * reaches the idempotency register.
 */
export function readFieldCommand(
  field: TextProjectField,
  body: unknown,
): ProjectFieldCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_FIELDS.has(key))) {
    return undefined;
  }
  // The value key is required even where `null` is a legal value: a command states
  // the value it writes, so an omitted key can never be confused with a clear.
  if (!Object.hasOwn(body, 'value')) {
    return undefined;
  }

  const expectedVersion = readExpectedVersion(body['expectedVersion']);
  if (expectedVersion === INVALID) {
    return undefined;
  }

  const command = readTextValue(field, body['value']);
  if (command === INVALID) {
    return undefined;
  }

  return withExpectedVersion(command, expectedVersion);
}

/** Validates one status body with the same rules as a field command. */
export function readStatusCommand(body: unknown): ProjectFieldCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_FIELDS.has(key))) {
    return undefined;
  }
  if (!Object.hasOwn(body, 'value')) {
    return undefined;
  }

  const expectedVersion = readExpectedVersion(body['expectedVersion']);
  if (expectedVersion === INVALID) {
    return undefined;
  }

  const status = body['value'];
  if (!isProjectStatus(status)) {
    return undefined;
  }

  return { field: 'status', expectedVersion, status };
}

/**
 * The value of a command as the API returns it, for the card, the conflict and
 * the fingerprint alike.
 */
export function fieldCommandValue(
  command: ProjectFieldCommand,
): string | null | ProjectDetailsInput | ProjectStatus {
  switch (command.field) {
    case 'name':
      return command.name;
    case 'details':
      return command.details;
    case 'status':
      return command.status;
    default:
      return command.text;
  }
}

/** The JSON form of a value, with the link list flattened to ordered pairs. */
function canonicalValue(
  command: ProjectFieldCommand,
): string | null | readonly (readonly [string, string])[] | ProjectStatus {
  if (command.field === 'details') {
    return command.details.links.map((link) => [link.label, link.url] as const);
  }
  return fieldCommandValue(command) as string | null | ProjectStatus;
}

/**
 * Stable digest of the normalized command.
 *
 * Two requests share a command when their project, field, expected version and
 * value are equal, so a retry after a lost answer replays instead of conflicting,
 * while a changed value or a newer base version is a different command under the
 * same key and is refused.
 */
export function fingerprintFieldCommand(projectId: string, command: ProjectFieldCommand): string {
  const detailsText = command.field === 'details' ? command.details.text : null;
  const canonical = JSON.stringify([
    projectId,
    command.field,
    command.expectedVersion,
    detailsText,
    canonicalValue(command),
    // Appended only when the command names the list, so a command stored before
    // technologies existed keeps its digest and still replays.
    ...(command.field === 'details' && command.details.technologies !== undefined
      ? [['technologies', command.details.technologies] as const]
      : []),
  ]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** The operation name one field command is registered under. */
export function fieldCommandOperation(field: ProjectField): string {
  return field === 'status' ? 'set_project_status' : `set_project_field:${field}`;
}
