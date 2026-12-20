import { createHash } from 'node:crypto';
import {
  NAME_MAX_CHARACTERS,
  OPTIONAL_TEXT_MAX_CHARACTERS,
  isProjectStatus,
  type ProjectLink,
  type ProjectStatus,
} from './project.js';
import { readProjectLink } from './field-request.js';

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

/** Distinguishes a new idea from a project that is already underway. */
export const MCP_CREATE_KINDS = ['idea', 'ongoing'] as const;

export type McpCreateKind = (typeof MCP_CREATE_KINDS)[number];

/** Why an MCP create proposal cannot yet be shown as a form. */
export type McpCreateInputGap =
  | 'missing_name'
  | 'missing_kind'
  | 'missing_status'
  | 'missing_current_state'
  | 'invalid_input';

export interface McpCreateProjectInput extends CreateProjectInput {
  readonly kind: McpCreateKind;
  readonly sourceProjectId: string | null;
  readonly consideredCandidateIds: readonly string[] | null;
  /**
   * The ordered links the new card starts with.
   *
   * An absent list and an empty list are the same proposal — a card with no
   * links — so an older request without the field keeps its exact meaning. A
   * link that breaks the shared label or address rule refuses the whole
   * proposal instead of being dropped.
   */
  readonly links: readonly ProjectLink[];
}

export type McpCreateProjectRead =
  | { readonly ok: true; readonly input: McpCreateProjectInput }
  | { readonly ok: false; readonly gap: McpCreateInputGap; readonly detail: string };

const MCP_ACCEPTED_FIELDS = new Set([
  'name',
  'kind',
  'status',
  'description',
  'currentState',
  'sourceProjectId',
  'consideredCandidateIds',
  'links',
  'idempotencyKey',
]);

function isMcpCreateKind(value: unknown): value is McpCreateKind {
  return typeof value === 'string' && (MCP_CREATE_KINDS as readonly string[]).includes(value);
}

/**
 * Reads one exact source id.
 *
 * The value is kept exactly as given. A blank value is not an id; trimming
 * would change which card is named.
 */
function readExactId(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return undefined;
  }
  return value;
}

function readConsideredCandidateIds(value: unknown): readonly string[] | null | typeof INVALID {
  if (value === undefined) {
    return null;
  }
  if (!Array.isArray(value)) {
    return INVALID;
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    const id = readExactId(entry);
    if (id === undefined || seen.has(id)) {
      return INVALID;
    }
    seen.add(id);
    ids.push(id);
  }
  return ids;
}

/**
 * Reads the optional ordered list of links of a new card.
 *
 * An absent list and an empty list are the same proposal. Every present element
 * must be a valid link under the shared rules, and the order is kept exactly as
 * written: it is the order the card will show and the order the create
 * fingerprint names.
 */
function readInitialLinks(value: unknown): readonly ProjectLink[] | typeof INVALID {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return INVALID;
  }
  const links: ProjectLink[] = [];
  for (const entry of value) {
    const link = readProjectLink(entry);
    if (link === undefined) {
      return INVALID;
    }
    links.push(link);
  }
  return links;
}

/**
 * Validates one MCP create proposal.
 *
 * The shared name, status, description and current-state rules stay the same as
 * the panel. An idea without a status becomes `planned`. An ongoing project
 * must name a valid status and a non-empty current state. Missing or unclear
 * required data is a distinguishable gap, not a write.
 */
export function readMcpCreateProjectInput(body: unknown): McpCreateProjectRead {
  if (!isPlainObject(body)) {
    return { ok: false, gap: 'invalid_input', detail: 'the create arguments must be an object' };
  }
  if (Object.keys(body).some((key) => !MCP_ACCEPTED_FIELDS.has(key))) {
    return { ok: false, gap: 'invalid_input', detail: 'the create arguments contain an unknown field' };
  }

  if (body['name'] === undefined) {
    return { ok: false, gap: 'missing_name', detail: 'name is required before a card can be proposed' };
  }
  const name = readName(body['name']);
  if (name === INVALID) {
    return { ok: false, gap: 'invalid_input', detail: 'name must be a non-empty trimmed name within the shared limit' };
  }

  if (body['kind'] === undefined) {
    return {
      ok: false,
      gap: 'missing_kind',
      detail: 'kind must distinguish a new idea from a project that is already underway',
    };
  }
  if (!isMcpCreateKind(body['kind'])) {
    return { ok: false, gap: 'invalid_input', detail: 'kind must be "idea" or "ongoing"' };
  }
  const kind = body['kind'];

  let status: ProjectStatus;
  if (kind === 'ongoing') {
    if (body['status'] === undefined) {
      return {
        ok: false,
        gap: 'missing_status',
        detail: 'an ongoing project needs an explicit status the owner can confirm',
      };
    }
    if (!isProjectStatus(body['status'])) {
      return { ok: false, gap: 'invalid_input', detail: 'status must be one of the four stored values' };
    }
    status = body['status'];
  } else if (body['status'] === undefined) {
    status = 'planned';
  } else if (!isProjectStatus(body['status'])) {
    return { ok: false, gap: 'invalid_input', detail: 'status must be one of the four stored values' };
  } else {
    status = body['status'];
  }

  const description = readOptionalText(body['description']);
  if (description === INVALID) {
    return { ok: false, gap: 'invalid_input', detail: 'description must match the shared optional-text rules' };
  }

  if (kind === 'ongoing' && body['currentState'] === undefined) {
    return {
      ok: false,
      gap: 'missing_current_state',
      detail: 'an ongoing project needs a non-empty current state the owner can confirm',
    };
  }
  const currentState = readOptionalText(body['currentState']);
  if (currentState === INVALID) {
    return { ok: false, gap: 'invalid_input', detail: 'currentState must match the shared optional-text rules' };
  }
  if (kind === 'ongoing' && currentState === null) {
    return {
      ok: false,
      gap: 'missing_current_state',
      detail: 'an ongoing project needs a non-empty current state the owner can confirm',
    };
  }

  let sourceProjectId: string | null = null;
  if (body['sourceProjectId'] !== undefined) {
    const sourceId = readExactId(body['sourceProjectId']);
    if (sourceId === undefined) {
      return {
        ok: false,
        gap: 'invalid_input',
        detail: 'sourceProjectId must be the exact stored id as a non-blank string',
      };
    }
    sourceProjectId = sourceId;
  }

  const consideredCandidateIds = readConsideredCandidateIds(body['consideredCandidateIds']);
  if (consideredCandidateIds === INVALID) {
    return {
      ok: false,
      gap: 'invalid_input',
      detail: 'consideredCandidateIds must be a list of exact project ids',
    };
  }

  const links = readInitialLinks(body['links']);
  if (links === INVALID) {
    return {
      ok: false,
      gap: 'invalid_input',
      detail:
        'links must be a list of links with a non-empty label and an absolute http or https address within the shared limits',
    };
  }

  return {
    ok: true,
    input: {
      name,
      kind,
      status,
      description,
      currentState,
      sourceProjectId,
      consideredCandidateIds,
      links,
    },
  };
}

/**
 * Stable digest of one MCP create proposal.
 *
 * The owner fingerprint stays unchanged so a panel retry stored before this
 * version still matches. The MCP digest names the kind, the source and the
 * agreed candidate set as well as the shared create fields.
 *
 * The initial links are appended in their exact order when the proposal carries
 * any. A proposal without links keeps the digest it had before links existed, so
 * an older request stored under a key still replays under that same key.
 */
export function fingerprintMcpCreateProjectInput(input: McpCreateProjectInput): string {
  const canonical = JSON.stringify([
    input.name,
    input.status,
    input.description,
    input.currentState,
    input.kind,
    input.sourceProjectId,
    input.consideredCandidateIds === null ? null : [...input.consideredCandidateIds].sort(),
    ...(input.links.length === 0
      ? []
      : [input.links.map((link) => [link.label, link.url] as const)]),
  ]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
