import { createHash } from 'node:crypto';
import {
  NAME_MAX_CHARACTERS,
  OPTIONAL_TEXT_MAX_CHARACTERS,
  isProjectStatus,
  type ProjectLink,
  type ProjectStatus,
} from './project.js';
import { readProjectLink } from './field-request.js';
import { readEventDate, type EventDateFailure } from './event-date.js';
import { HISTORY_TEXT_MAX_CHARACTERS } from './history.js';
import { isStepState, type StepState } from './step.js';
import { readStepTextValue } from './step-request.js';
import {
  TECHNOLOGIES_MAX_COUNT,
  TECHNOLOGY_NAME_MAX_CHARACTERS,
  readTechnologies,
} from './technologies.js';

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

/**
 * The optional reason a registration names when it has no history to propose.
 *
 * It is the owner's explicit exception, not the agent's summary: the form shows it
 * as the stated reason the card starts without entries, and it is stored nowhere
 * else.
 */
export const HISTORY_UNAVAILABLE_REASON_MAX_CHARACTERS = 500;

/** The same limit for the reason a registration names when it has no plan. */
export const PLAN_UNAVAILABLE_REASON_MAX_CHARACTERS = 500;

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
  /**
   * The ordered technologies the new card starts with.
   *
   * An empty list is a deliberate answer: the project has none. `null` means the
   * proposal did not name the field, which a registration must settle first.
   */
  readonly technologies: readonly string[] | null;
  /**
   * The optional plan the new card starts with.
   *
   * It follows the shared optional-text rules of the plan field, so a proposal
   * that names one stores exactly the text the panel's plan editor would store,
   * and an absent, null or blank plan is the same card with no plan.
   */
  readonly plan: string | null;
  /**
   * The ordered milestones the new card starts with.
   *
   * One entry is one milestone with the state the owner confirmed. An absent
   * list and an empty list are the same card with no steps, and a list that
   * holds any malformed entry refuses the whole proposal instead of dropping it.
   */
  readonly steps: readonly CreateProjectStep[];
  /**
   * The explicit reason the owner accepts a registration without plan and steps.
   *
   * It covers both fields, because the steps name the plan's milestones. It is
   * `null` whenever the proposal carries either of them.
   */
  readonly planUnavailableReason: string | null;
  /**
   * The ordered entries the new card starts with.
   *
   * One entry is one event, kept in the order it was written and stored with its
   * own stable id. An absent list and an empty list are the same card with no
   * entries, so an older request without the field keeps its exact meaning.
   */
  readonly history: readonly CreateProjectHistoryEntry[];
  /**
   * The explicit reason the owner accepts a registration without history.
   *
   * It is `null` when the proposal carries entries, and it is the only way a
   * registration of an ongoing project may name no entries at all.
   */
  readonly historyUnavailableReason: string | null;
}

/** One history entry a create stores: its text and its event date, if it has one. */
export interface CreateProjectHistoryEntry {
  readonly text: string;
  /** The event as an ISO 8601 UTC string, or `null` when the entry has no date. */
  readonly occurredAt: string | null;
}

/** One milestone a create stores: its text and the state it starts in. */
export interface CreateProjectStep {
  readonly text: string;
  readonly state: StepState;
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
  'technologies',
  'plan',
  'steps',
  'planUnavailableReason',
  'history',
  'historyUnavailableReason',
  'idempotencyKey',
]);

/** The sentence a refused list of technologies answers with. */
const TECHNOLOGIES_RULE = `technologies must be a list of at most ${TECHNOLOGIES_MAX_COUNT} different names, each one line of 1 to ${TECHNOLOGY_NAME_MAX_CHARACTERS} characters; letter case does not make two names different`;

/** Keys one proposed step accepts; anything else is a malformed proposal. */
const ACCEPTED_STEP_KEYS = new Set(['text', 'state']);

/** Keys one proposed history entry accepts; anything else is malformed. */
const ACCEPTED_HISTORY_KEYS = new Set(['text', 'occurredAt']);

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
 * Reads the optional plan of a create proposal.
 *
 * The declared schema types the field as `string | null`, so an explicit `null`
 * is a value a client may legitimately send, and it means exactly what omitting
 * the field means: the card starts with no plan. The shared optional-text reader
 * answers `null` only for a missing field, which is why the explicit null is
 * settled here before that rule is applied to everything else. A blank text is
 * the same absence, and any other type, malformed Unicode or over-long text is
 * still refused by the shared rule.
 */
function readOptionalPlan(value: unknown): string | null | typeof INVALID {
  if (value === null) {
    return null;
  }
  return readOptionalText(value);
}

/**
 * Reads one proposed milestone.
 *
 * The text follows the shared step rule, so a milestone the create stores is
 * exactly one the step list could hold. The state is one of the two stored
 * values and nothing else; a missing, unknown or differently spelled state is a
 * malformed proposal rather than an invented `open`.
 */
function readCreateStep(value: unknown): CreateProjectStep | typeof INVALID {
  if (!isPlainObject(value)) {
    return INVALID;
  }
  if (Object.keys(value).some((key) => !ACCEPTED_STEP_KEYS.has(key))) {
    return INVALID;
  }
  const text = readStepTextValue(value['text']);
  if (text === undefined) {
    return INVALID;
  }
  if (!isStepState(value['state'])) {
    return INVALID;
  }
  return { text, state: value['state'] };
}

/**
 * Reads the optional ordered list of milestones of a new card.
 *
 * An absent list and an empty list are the same proposal. Every present entry
 * must be a valid milestone and the order is kept exactly as written: it is the
 * order the card will show, the order the next step is derived from and the
 * order the create fingerprint names. A malformed entry refuses the whole
 * proposal, because dropping it would store a card the owner never saw.
 */
function readInitialSteps(value: unknown): readonly CreateProjectStep[] | typeof INVALID {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return INVALID;
  }
  const steps: CreateProjectStep[] = [];
  for (const entry of value) {
    const step = readCreateStep(entry);
    if (step === INVALID) {
      return INVALID;
    }
    steps.push(step);
  }
  return steps;
}

/**
 * Reads one proposed history entry.
 *
 * The text follows the shared rule of a single append, so a create stores exactly
 * the entries the history composer would accept. The event date is read by the
 * shared rule as well: an absent value is the documented absence, and a value
 * that names no real moment, carries no zone or lies in the future refuses the
 * whole proposal instead of being dropped or corrected.
 */
function readCreateHistoryEntry(value: unknown, nowMs: number): CreateProjectHistoryEntry | typeof INVALID {
  if (!isPlainObject(value)) {
    return INVALID;
  }
  if (Object.keys(value).some((key) => !ACCEPTED_HISTORY_KEYS.has(key))) {
    return INVALID;
  }
  const text = readHistoryTextValue(value['text']);
  if (text === undefined) {
    return INVALID;
  }
  const occurredAt = readEventDate(value['occurredAt'], nowMs);
  if (!occurredAt.ok) {
    return INVALID;
  }
  return { text, occurredAt: occurredAt.occurredAt };
}

/**
 * Reads one entry's text with the shared history rule: trimmed, non-empty, bounded.
 *
 * A NUL character anywhere in the text refuses the entry, because SQLite binds a
 * JS string through a NUL-terminated buffer: the stored row would be cut at that
 * byte and no longer match the text the owner accepted. The whole entry is
 * refused rather than stripped or shortened.
 */
function readHistoryTextValue(value: unknown): string | undefined {
  if (typeof value !== 'string' || !isWellFormedText(value) || value.includes('\u0000')) {
    return undefined;
  }
  const trimmed = value.trim();
  const characters = characterCount(trimmed);
  if (characters < 1 || characters > HISTORY_TEXT_MAX_CHARACTERS) {
    return undefined;
  }
  return trimmed;
}

/**
 * Reads the optional ordered list of entries of a new card.
 *
 * An absent list and an empty list are the same proposal, and the order is kept
 * exactly as written: it is the order the form shows and the order the create
 * fingerprint names. Nothing is merged, split or reordered, and one malformed
 * entry refuses the whole proposal.
 */
function readInitialHistory(
  value: unknown,
  nowMs: number,
): readonly CreateProjectHistoryEntry[] | typeof INVALID {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return INVALID;
  }
  const entries: CreateProjectHistoryEntry[] = [];
  for (const entry of value) {
    const parsed = readCreateHistoryEntry(entry, nowMs);
    if (parsed === INVALID) {
      return INVALID;
    }
    entries.push(parsed);
  }
  return entries;
}

/**
 * Reads the optional explicit reason for a registration without history or plan.
 *
 * Only an absent field is the documented absence. A field that is present but
 * trims to nothing is refused rather than read as absence: the owner's exception
 * is the sentence the form shows, so an empty one would let a registration pass
 * its rule without saying anything the owner could accept. A present
 * value must be well-formed text within its own short limit, so the reason stays
 * a sentence rather than a second description.
 */
function readUnavailableReason(value: unknown, maxCharacters: number): string | null | typeof INVALID {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || !isWellFormedText(value)) {
    return INVALID;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return INVALID;
  }
  if (characterCount(trimmed) > maxCharacters) {
    return INVALID;
  }
  return trimmed;
}

/**
 * The sentence one refused event date answers with.
 *
 * The gap is `invalid_input` either way; the detail names the rule so the agent
 * can correct the one value instead of the whole proposal.
 */
function eventDateDetail(failure: EventDateFailure): string {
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
 * Validates one MCP create proposal.
 *
 * The shared name, status, description and current-state rules stay the same as
 * the panel. An idea without a status becomes `planned`. An ongoing project
 * must name a valid status and a non-empty current state. Missing or unclear
 * required data is a distinguishable gap, not a write.
 *
 * A registration of an ongoing project also carries its history: either at least
 * one entry, or the owner's explicit reason that there are no sources. Neither is
 * a gap the form can settle, so it answers `missing_history` before any form.
 * An idea keeps the history optional, and a reason for an idea is refused because
 * it describes an exception only an ongoing registration can need.
 *
 * `nowMs` is the server's clock, used only to refuse an event date in the future.
 */
export function readMcpCreateProjectInput(body: unknown, nowMs: number = Date.now()): McpCreateProjectRead {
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

  let technologies: readonly string[] | null = null;
  if (body['technologies'] !== undefined) {
    const list = readTechnologies(body['technologies']);
    if (list === undefined) {
      return { ok: false, gap: 'invalid_input', detail: TECHNOLOGIES_RULE };
    }
    technologies = list;
  }

  const plan = readOptionalPlan(body['plan']);
  if (plan === INVALID) {
    return { ok: false, gap: 'invalid_input', detail: 'plan must match the shared optional-text rules' };
  }

  const steps = readInitialSteps(body['steps']);
  if (steps === INVALID) {
    return {
      ok: false,
      gap: 'invalid_input',
      detail:
        'steps must be a list of milestones, each with a non-empty text within the shared step limit and a state of "open" or "done"',
    };
  }

  const planUnavailableReason = readUnavailableReason(
    body['planUnavailableReason'],
    PLAN_UNAVAILABLE_REASON_MAX_CHARACTERS,
  );
  if (planUnavailableReason === INVALID) {
    return {
      ok: false,
      gap: 'invalid_input',
      detail: `a supplied planUnavailableReason must be non-blank text within ${PLAN_UNAVAILABLE_REASON_MAX_CHARACTERS} characters after trimming; omit the field instead of sending an empty reason`,
    };
  }
  if (kind === 'idea' && planUnavailableReason !== null) {
    return {
      ok: false,
      gap: 'invalid_input',
      detail: 'planUnavailableReason describes a registration without a plan; an idea does not name it',
    };
  }
  if (planUnavailableReason !== null && (plan !== null || steps.length > 0)) {
    return {
      ok: false,
      gap: 'invalid_input',
      detail: 'planUnavailableReason and a plan or steps describe different cards; name only one of them',
    };
  }

  const history = readInitialHistory(body['history'], nowMs);
  if (history === INVALID) {
    // A refused event date names its own rule; a refused entry names the text one.
    const detail = refusedHistoryDetail(body['history'], nowMs);
    return { ok: false, gap: 'invalid_input', detail };
  }

  const historyUnavailableReason = readUnavailableReason(
    body['historyUnavailableReason'],
    HISTORY_UNAVAILABLE_REASON_MAX_CHARACTERS,
  );
  if (historyUnavailableReason === INVALID) {
    return {
      ok: false,
      gap: 'invalid_input',
      detail:
        body['historyUnavailableReason'] === undefined
          ? 'historyUnavailableReason must be text'
          : `a supplied historyUnavailableReason must be non-blank text within ${HISTORY_UNAVAILABLE_REASON_MAX_CHARACTERS} characters after trimming; omit the field instead of sending an empty reason`,
    };
  }
  if (kind === 'idea' && historyUnavailableReason !== null) {
    return {
      ok: false,
      gap: 'invalid_input',
      detail: 'historyUnavailableReason describes a registration without sources; an idea does not name it',
    };
  }
  if (history.length > 0 && historyUnavailableReason !== null) {
    return {
      ok: false,
      gap: 'invalid_input',
      detail: 'historyUnavailableReason and history entries describe different cards; name only one of them',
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
      technologies,
      plan,
      steps,
      planUnavailableReason,
      history,
      historyUnavailableReason,
    },
  };
}

/**
 * The sentence one refused history list answers with.
 *
 * The whole list is checked before this runs, so a present but malformed date can
 * be named as such while every other refusal keeps the shared text rule.
 */
function refusedHistoryDetail(value: unknown, nowMs: number): string {
  if (Array.isArray(value)) {
    for (const entry of value) {
      if (!isPlainObject(entry) || Object.keys(entry).some((key) => !ACCEPTED_HISTORY_KEYS.has(key))) {
        continue;
      }
      const date = readEventDate(entry['occurredAt'], nowMs);
      if (!date.ok) {
        return eventDateDetail(date.failure);
      }
    }
  }
  return `history must be a list of entries, each with a non-empty text within ${HISTORY_TEXT_MAX_CHARACTERS} characters and an optional occurredAt`;
}

/**
 * Stable digest of one MCP create proposal.
 *
 * The owner fingerprint stays unchanged so a panel retry stored before this
 * version still matches. The MCP digest names the kind, the source and the
 * agreed candidate set as well as the shared create fields.
 *
 * The initial links, plan, steps, history and the stated reasons for a
 * registration without a plan or history are appended in their exact order when the
 * proposal carries any. A proposal without links keeps the digest it had before
 * links existed, and a proposal without a plan, steps or history keeps the digest
 * it had before those fields existed, so an older request stored under a key still
 * replays under that same key.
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
    ...(input.plan === null ? [] : [['plan', input.plan] as const]),
    ...(input.steps.length === 0
      ? []
      : [['steps', input.steps.map((step) => [step.text, step.state] as const)] as const]),
    ...(input.planUnavailableReason === null
      ? []
      : [['planUnavailableReason', input.planUnavailableReason] as const]),
    ...(input.history.length === 0
      ? []
      : [['history', input.history.map((entry) => [entry.text, entry.occurredAt] as const)] as const]),
    ...(input.historyUnavailableReason === null
      ? []
      : [['historyUnavailableReason', input.historyUnavailableReason] as const]),
    ...(input.technologies === null ? [] : [['technologies', input.technologies] as const]),
  ]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
