/**
 * The panel's only door to the server: relative same-origin calls with the
 * `HttpOnly` session cookie, the documented mutation header and `no-store`
 * reads. Nothing here keeps the password or a session token in application
 * state; the browser owns the cookie.
 */

export const PROJECT_STATUSES = ['planned', 'active', 'paused', 'done'] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** The two stored step states; a command always names the one it wants. */
export const STEP_STATES = ['open', 'done'] as const;

export type StepState = (typeof STEP_STATES)[number];

/** The states a step command can ask for; `in_progress` is stored as a started open step. */
export type StepTargetState = StepState | 'in_progress';

/**
 * The operations one confirmed change can describe.
 *
 * Each value names exactly the stored record it comes from: the project's
 * creation, a field or status version, a step append, update, start or completion, the
 * step order, a history entry and a history correction.
 */
export const PROJECT_CHANGE_KINDS = [
  'created',
  'field',
  'stepAdded',
  'stepUpdated',
  'stepStarted',
  'stepDone',
  'stepOrder',
  'historyEntry',
  'historyCorrection',
] as const;

export type ProjectChangeKind = (typeof PROJECT_CHANGE_KINDS)[number];

/** The next step the card and the list show, or `null` when there is none. */
export interface ProjectStepReference {
  readonly id: string;
  readonly text: string;
}

/** The next step and the progress, derived by the same rule on both views. */
export interface ProjectStepSummary {
  readonly total: number;
  readonly done: number;
  readonly nextStep: ProjectStepReference | null;
}

/** The version a reorder must present. */
export interface ProjectStepVersion {
  readonly version: number;
  readonly updatedAt: string | null;
  readonly updatedBy: string | null;
}

/** One step as the card lists it, in the confirmed order. */
export interface ProjectStepView {
  readonly id: string;
  readonly text: string;
  readonly state: StepState;
  readonly version: number;
  readonly createdAt: string;
  readonly createdBy: string;
  readonly updatedAt: string | null;
  readonly updatedBy: string | null;
  readonly updatedByType?: 'owner' | 'agent' | null;
  readonly updatedByName?: string | null;
  /** When an open step was started; absent or `null` means it was not. */
  readonly startedAt?: string | null;
  readonly startedBy?: string | null;
  readonly startedByType?: 'owner' | 'agent' | null;
  readonly startedByName?: string | null;
  readonly doneAt: string | null;
  readonly doneBy: string | null;
  readonly doneByType?: 'owner' | 'agent' | null;
  readonly doneByName?: string | null;
}

/**
 * What one confirmed step command produced, as the register recorded it.
 *
 * The effect describes the command, not the project: a step effect carries the
 * step at the version that command produced, an order effect carries the order it
 * wrote. The current card arrives separately, so a replay can hand back the first
 * answer without pretending a later change never happened.
 */
export type ProjectStepCommandEffect =
  | {
      readonly kind: 'step';
      readonly step: ProjectStepView;
      readonly orderVersion: ProjectStepVersion;
    }
  | {
      readonly kind: 'order';
      readonly stepIds: readonly string[];
      readonly orderVersion: ProjectStepVersion;
    };

export interface ProjectView {
  readonly id: string;
  readonly name: string;
  readonly status: ProjectStatus;
  readonly description: string | null;
  readonly currentState: string | null;
  readonly createdAt: string | null;
  readonly createdBy: string | null;
  readonly createdByType?: 'owner' | 'agent' | null;
  readonly createdByName?: string | null;
  readonly source?: { readonly id: string; readonly name: string } | null;
  readonly steps: ProjectStepSummary;
}

/**
 * Who wrote a confirmed change, as the record stores it.
 *
 * `type` is `null` when the record keeps only the writing principal's id, which is
 * the case for field versions, steps and the step order; the panel then shows the
 * stored id without claiming whether it was the owner or an agent.
 */
export interface ProjectChangeAuthor {
  readonly type: HistoryAuthorType | null;
  readonly id: string;
  readonly name: string | null;
}

/** The newest confirmed change of one project, as the server projects it. */
export interface ProjectChange {
  readonly at: string;
  readonly author: ProjectChangeAuthor | null;
  readonly kind: ProjectChangeKind;
  /** The field a `field` change wrote; `null` for every other kind. */
  readonly field: ProjectField | null;
  /** The value that field write stored when it is plain text; otherwise `null`. */
  readonly fieldValue: string | null;
  /** The step's stored text for a step change; `null` for every other kind. */
  readonly stepText: string | null;
  /** The stored entry text of a `historyEntry`; `null` for every other kind. */
  readonly text: string | null;
}

/** A list row or dashboard card: the project plus its newest confirmed change. */
export interface ProjectSummaryView extends ProjectView {
  readonly lastChange: ProjectChange | null;
}

/** Where a task stands, derived by the server from its step. */
export type TaskState = 'planned' | 'in_progress' | 'done';

/** One project step as a task on the board. */
export interface TaskView {
  readonly id: string;
  readonly projectId: string;
  readonly text: string;
  readonly state: TaskState;
  /** The place in the project's step order, counted from 1. */
  readonly position: number;
  /** The version the next command on this step presents. */
  readonly version: number;
  readonly startedAt: string | null;
  readonly startedBy: string | null;
  readonly startedByType: 'owner' | 'agent' | null;
  readonly startedByName: string | null;
  readonly doneAt: string | null;
  readonly doneBy: string | null;
  readonly doneByType: 'owner' | 'agent' | null;
  readonly doneByName: string | null;
}

export interface TaskProject {
  readonly id: string;
  readonly name: string;
  readonly status: ProjectStatus;
  readonly stepCount: number;
  readonly nextStepId: string | null;
}

/** Every project, latest change first, with its steps as tasks in the same order. */
export interface ProjectTasksView {
  readonly projects: readonly TaskProject[];
  readonly tasks: readonly TaskView[];
}

/** One entry of "Ostatnia aktywność". */
export interface ProjectActivityItem {
  readonly projectId: string;
  readonly projectName: string;
  readonly projectStatus: ProjectStatus;
  readonly change: ProjectChange;
}

/** The S-001 projection. */
export interface ProjectDashboardView {
  readonly registryCount: number;
  readonly active: readonly ProjectSummaryView[];
  readonly activity: readonly ProjectActivityItem[];
}

/** One saved link of the "Technologie i szczegóły" section, in editor order. */
export interface ProjectLink {
  readonly label: string;
  readonly url: string;
}

/** The details section: its text, ordered links and ordered technologies. */
export interface ProjectDetails {
  readonly text: string | null;
  readonly links: readonly ProjectLink[];
  readonly technologies: readonly string[];
}

/** Every card field that carries its own version. */
export const PROJECT_FIELDS = [
  'name',
  'description',
  'currentState',
  'plan',
  'details',
  'status',
] as const;

export type ProjectField = (typeof PROJECT_FIELDS)[number];

/** The card fields that carry their own text; status is changed from its menu. */
export type TextProjectField = Exclude<ProjectField, 'status'>;

/** One field's version: `0` with no author and no time means never written. */
export interface ProjectFieldVersion {
  readonly version: number;
  readonly updatedAt: string | null;
  readonly updatedBy: string | null;
  readonly updatedByType?: 'owner' | 'agent' | null;
  readonly updatedByName?: string | null;
}

export type ProjectFieldVersions = Record<ProjectField, ProjectFieldVersion>;

/** The stored value of one field, in the shape its command writes it. */
export type ProjectFieldValue = string | null | ProjectDetails | ProjectStatus;

/** Who wrote a history entry or a correction. The panel can only produce `owner`. */
export const HISTORY_AUTHOR_TYPES = ['owner', 'agent'] as const;

export type HistoryAuthorType = (typeof HISTORY_AUTHOR_TYPES)[number];

/** The channel a history command arrived on. */
export const HISTORY_SOURCES = ['panel', 'mcp'] as const;

export type HistorySource = (typeof HISTORY_SOURCES)[number];

/**
 * The identity recorded with one entry or correction.
 *
 * `name` is an agent client's name when it is known and is always `null` for the
 * owner, so the panel never shows an invented agent identity.
 */
export interface HistoryAuthor {
  readonly type: HistoryAuthorType;
  readonly id: string;
  readonly name: string | null;
}

/** The newest correction of one entry, apart from the content it produced. */
export interface ProjectHistoryCorrection {
  readonly version: number;
  readonly author: HistoryAuthor;
  readonly source: HistorySource;
  readonly createdAt: string;
}

/**
 * One history entry as the card shows it.
 *
 * `text` is what readers see now and `originalText` is what its author wrote,
 * present only once a correction replaced it. `author`, `createdAt` and
 * `occurredAt` always describe the entry itself, never the correction.
 *
 * `occurredAt` is when the described event happened, or `null` when the entry
 * carries no event date; the card then shows and orders it by `createdAt`.
 */
export interface ProjectHistoryEntryView {
  readonly id: string;
  readonly text: string;
  readonly originalText: string | null;
  readonly version: number;
  readonly author: HistoryAuthor;
  readonly source: HistorySource;
  readonly createdAt: string;
  readonly occurredAt: string | null;
  readonly lastCorrection: ProjectHistoryCorrection | null;
}

/** The card read: the list fields plus the fields only the card edits. */
export interface ProjectCardView extends ProjectView {
  readonly plan: string | null;
  readonly details: ProjectDetails;
  readonly versions: ProjectFieldVersions;
  readonly stepList: readonly ProjectStepView[];
  readonly stepOrder: ProjectStepVersion;
  /** The history, newest entry first, with the stable id resolving a tie. */
  readonly history: readonly ProjectHistoryEntryView[];
  /**
   * Terminal ids of this project's deleted history entries.
   *
   * An older payload without the field is read as an empty list.
   */
  readonly deletedHistoryEntryIds: readonly string[];
}

/**
 * Author and time of a non-empty current state that still sits at version 0.
 *
 * Version 0 means no field command has written the value. When an agent supplied
 * that initial text at creation, the stored creation author and time describe it.
 */
export function initialCurrentStateMeta(card: {
  readonly currentState: string | null;
  readonly createdAt: string | null;
  readonly createdBy: string | null;
  readonly createdByType?: 'owner' | 'agent' | null;
  readonly createdByName?: string | null;
  readonly versions: { readonly currentState: { readonly version: number } };
}): {
  readonly updatedAt: string;
  readonly updatedBy: string;
  readonly updatedByType: 'agent';
  readonly updatedByName: string | null;
} | null {
  if (card.versions.currentState.version !== 0) {
    return null;
  }
  if (card.currentState === null || card.currentState.trim().length === 0) {
    return null;
  }
  if (card.createdByType !== 'agent' || card.createdBy === null || card.createdAt === null) {
    return null;
  }
  return {
    updatedAt: card.createdAt,
    updatedBy: card.createdBy,
    updatedByType: 'agent',
    updatedByName: card.createdByName ?? null,
  };
}

/**
 * Author and time of an initial "Technologie i szczegóły" section that still sits at
 * version 0.
 *
 * Version 0 means no field command has written the section. When an agent
 * supplied links or technologies at creation, the stored creation author and time describe them,
 * exactly as they describe an initial current state.
 */
export function initialDetailsMeta(card: {
  readonly details: ProjectDetails;
  readonly createdAt: string | null;
  readonly createdBy: string | null;
  readonly createdByType?: 'owner' | 'agent' | null;
  readonly createdByName?: string | null;
  readonly versions: { readonly details: { readonly version: number } };
}): {
  readonly updatedAt: string;
  readonly updatedBy: string;
  readonly updatedByType: 'agent';
  readonly updatedByName: string | null;
} | null {
  if (card.versions.details.version !== 0) {
    return null;
  }
  const hasText = card.details.text !== null && card.details.text.trim().length > 0;
  if (!hasText && card.details.links.length === 0 && card.details.technologies.length === 0) {
    return null;
  }
  if (card.createdByType !== 'agent' || card.createdBy === null || card.createdAt === null) {
    return null;
  }
  return {
    updatedAt: card.createdAt,
    updatedBy: card.createdBy,
    updatedByType: 'agent',
    updatedByName: card.createdByName ?? null,
  };
}

export interface CreateProjectInput {  readonly name: string;
  readonly status: ProjectStatus;
  readonly description: string | null;
  readonly currentState: string | null;
}

/** Why one call did not produce the expected answer. */
export type ApiFailure =
  | { readonly kind: 'http'; readonly status: number }
  | { readonly kind: 'network' }
  | { readonly kind: 'invalid-response' };

class ApiError extends Error {
  readonly failure: ApiFailure;

  constructor(failure: ApiFailure) {
    super(`API failure: ${failure.kind}`);
    this.name = 'ApiError';
    this.failure = failure;
  }
}

/** A protected call answered `401`: the session is gone and the panel must lock. */
export function isUnauthorized(error: unknown): boolean {
  return (
    error instanceof ApiError && error.failure.kind === 'http' && error.failure.status === 401
  );
}

/** One create command's result, in the terms the form distinguishes. */
export type CreateOutcome =
  | { readonly result: 'created'; readonly project: ProjectView }
  | { readonly result: 'rejected' }
  | { readonly result: 'conflict' }
  | { readonly result: 'failed' };

const MUTATION_HEADERS = { 'X-Project-Manager-Request': '1' } as const;

/**
 * Upper bound for one request. A server that never answers must end as the
 * documented unavailability state instead of a spinner that never stops.
 */
const REQUEST_TIMEOUT_MS = 15_000;

const STATUS_SET: ReadonlySet<string> = new Set(PROJECT_STATUSES);

const FIELD_SET: ReadonlySet<string> = new Set(PROJECT_FIELDS);

function isOptionalString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

const STEP_STATE_SET: ReadonlySet<string> = new Set(STEP_STATES);

/** Reads the next-step reference of one project; `null` means there is none. */
function readStepReference(value: unknown): ProjectStepReference | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'object') {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { id, text } = candidate;
  if (typeof id !== 'string' || id.length === 0 || typeof text !== 'string') {
    return null;
  }
  return { id, text };
}

/** Reads the summary both views show, or `null` when the payload breaks its shape. */
function readStepSummary(value: unknown): ProjectStepSummary | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { total, done, nextStep } = candidate;
  if (
    typeof total !== 'number' ||
    !Number.isSafeInteger(total) ||
    total < 0 ||
    typeof done !== 'number' ||
    !Number.isSafeInteger(done) ||
    done < 0 ||
    done > total
  ) {
    return null;
  }
  const next = readStepReference(nextStep);
  if (nextStep !== null && next === null) {
    return null;
  }
  return { total, done, nextStep: next };
}

function isAuthorType(value: unknown): value is 'owner' | 'agent' | null {
  return value === null || value === 'owner' || value === 'agent';
}

/** Reads when and by whom a step was started; absent fields mean it was not. */
function readStart(
  candidate: Record<string, unknown>,
): Pick<TaskView, 'startedAt' | 'startedBy' | 'startedByType' | 'startedByName'> | null {
  const {
    startedAt = null,
    startedBy = null,
    startedByType = null,
    startedByName = null,
  } = candidate;
  return isOptionalString(startedAt) &&
    isOptionalString(startedBy) &&
    isAuthorType(startedByType) &&
    isOptionalString(startedByName)
    ? { startedAt, startedBy, startedByType, startedByName }
    : null;
}

/** Reads one listed step, including the version its next command presents. */
function readStep(value: unknown): ProjectStepView | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { id, text, state, version, createdAt, createdBy, updatedAt, updatedBy, doneAt, doneBy } =
    candidate;
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    typeof text !== 'string' ||
    typeof state !== 'string' ||
    !STEP_STATE_SET.has(state) ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    typeof createdAt !== 'string' ||
    typeof createdBy !== 'string' ||
    !isOptionalString(updatedAt) ||
    !isOptionalString(updatedBy) ||
    !isOptionalString(doneAt) ||
    !isOptionalString(doneBy)
  ) {
    return null;
  }
  const start = readStart(candidate);
  if (start === null) {
    return null;
  }
  const updatedByType = candidate['updatedByType'];
  const updatedByName = candidate['updatedByName'];
  const doneByType = candidate['doneByType'];
  const doneByName = candidate['doneByName'];
  if (
    !(updatedByType === undefined || updatedByType === null || updatedByType === 'owner' || updatedByType === 'agent') ||
    !(doneByType === undefined || doneByType === null || doneByType === 'owner' || doneByType === 'agent') ||
    !(updatedByName === undefined || isOptionalString(updatedByName)) ||
    !(doneByName === undefined || isOptionalString(doneByName))
  ) {
    return null;
  }
  return {
    id,
    text,
    state: state as StepState,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
    ...(updatedByType !== undefined && { updatedByType }),
    ...(updatedByName !== undefined && { updatedByName }),
    ...start,
    doneAt,
    doneBy,
    ...(doneByType !== undefined && { doneByType }),
    ...(doneByName !== undefined && { doneByName }),
  };
}

/** Reads one project answer, or `null` when the payload breaks its shape. */
function readProject(value: unknown): ProjectView | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { id, name, status, description, currentState, createdAt, createdBy } = candidate;
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    typeof name !== 'string' ||
    typeof status !== 'string' ||
    !STATUS_SET.has(status) ||
    !isOptionalString(description) ||
    !isOptionalString(currentState) ||
    !isOptionalString(createdAt) ||
    !isOptionalString(createdBy)
  ) {
    return null;
  }
  const steps = readStepSummary(candidate['steps']);
  if (steps === null) {
    return null;
  }
  const createdByType = candidate['createdByType'];
  const createdByName = candidate['createdByName'];
  if (
    createdByType !== undefined &&
    createdByType !== null &&
    createdByType !== 'owner' &&
    createdByType !== 'agent'
  ) {
    return null;
  }
  if (createdByName !== undefined && !isOptionalString(createdByName)) {
    return null;
  }
  const rawSource = candidate['source'];
  let source: ProjectView['source'] = null;
  if (rawSource !== undefined && rawSource !== null) {
    if (typeof rawSource !== 'object' || Array.isArray(rawSource)) {
      return null;
    }
    const sourceCandidate = rawSource as Record<string, unknown>;
    if (
      typeof sourceCandidate['id'] !== 'string' ||
      sourceCandidate['id'].length === 0 ||
      typeof sourceCandidate['name'] !== 'string'
    ) {
      return null;
    }
    source = { id: sourceCandidate['id'], name: sourceCandidate['name'] };
  }
  return {
    id,
    name,
    status: status as ProjectStatus,
    description,
    currentState,
    createdAt,
    createdBy,
    createdByType:
      createdByType === 'owner' || createdByType === 'agent'
        ? createdByType
        : createdBy === 'owner'
          ? 'owner'
          : null,
    createdByName: createdByName === undefined ? null : createdByName,
    source,
    steps,
  };
}

function readLink(value: unknown): ProjectLink | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { label, url } = candidate;
  if (typeof label !== 'string' || typeof url !== 'string') {
    return null;
  }
  return { label, url };
}

function readDetails(value: unknown): ProjectDetails | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { text, links, technologies } = candidate;
  if (
    !isOptionalString(text) ||
    !Array.isArray(links) ||
    !Array.isArray(technologies) ||
    !technologies.every((name) => typeof name === 'string')
  ) {
    return null;
  }
  const parsed: ProjectLink[] = [];
  for (const entry of links) {
    const link = readLink(entry);
    if (link === null) {
      return null;
    }
    parsed.push(link);
  }
  return { text, links: parsed, technologies };
}

function readVersion(value: unknown): ProjectFieldVersion | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { version, updatedAt, updatedBy } = candidate;
  if (
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    !isOptionalString(updatedAt) ||
    !isOptionalString(updatedBy)
  ) {
    return null;
  }
  const updatedByType = candidate['updatedByType'];
  const updatedByName = candidate['updatedByName'];
  if (
    !(updatedByType === undefined || updatedByType === null || updatedByType === 'owner' || updatedByType === 'agent') ||
    !(updatedByName === undefined || isOptionalString(updatedByName))
  ) {
    return null;
  }
  return {
    version,
    updatedAt,
    updatedBy,
    ...(updatedByType !== undefined && { updatedByType }),
    ...(updatedByName !== undefined && { updatedByName }),
  };
}

function readFieldValue(field: ProjectField, value: unknown): { ok: true; value: ProjectFieldValue } | { ok: false } {
  if (field === 'status') {
    return typeof value === 'string' && STATUS_SET.has(value)
      ? { ok: true, value: value as ProjectStatus }
      : { ok: false };
  }
  if (field === 'details') {
    const details = readDetails(value);
    return details === null ? { ok: false } : { ok: true, value: details };
  }
  if (field === 'name') {
    return typeof value === 'string' ? { ok: true, value } : { ok: false };
  }
  return isOptionalString(value) ? { ok: true, value } : { ok: false };
}

/** Reads the version of the step order, which a reorder must present. */
function readStepVersion(value: unknown): ProjectStepVersion | null {
  const version = readVersion(value);
  return version === null ? null : version;
}

const HISTORY_AUTHOR_TYPE_SET: ReadonlySet<string> = new Set(HISTORY_AUTHOR_TYPES);
const HISTORY_SOURCE_SET: ReadonlySet<string> = new Set(HISTORY_SOURCES);

/** Reads the identity recorded with one entry or correction. */
function readHistoryAuthor(value: unknown): HistoryAuthor | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { type, id, name } = candidate;
  if (
    typeof type !== 'string' ||
    !HISTORY_AUTHOR_TYPE_SET.has(type) ||
    typeof id !== 'string' ||
    id.length === 0 ||
    !isOptionalString(name)
  ) {
    return null;
  }
  return { type: type as HistoryAuthorType, id, name };
}

function readHistorySource(value: unknown): HistorySource | null {
  return typeof value === 'string' && HISTORY_SOURCE_SET.has(value)
    ? (value as HistorySource)
    : null;
}

/** Reads the newest correction of one entry, apart from the content it produced. */
function readHistoryCorrection(value: unknown): ProjectHistoryCorrection | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { version, createdAt } = candidate;
  const author = readHistoryAuthor(candidate['author']);
  const source = readHistorySource(candidate['source']);
  if (
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 2 ||
    typeof createdAt !== 'string' ||
    author === null ||
    source === null
  ) {
    return null;
  }
  return { version, author, source, createdAt };
}

/** Reads one listed history entry, or `null` when the payload breaks its shape. */
function readHistoryEntry(value: unknown): ProjectHistoryEntryView | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { id, text, originalText, version, createdAt } = candidate;
  const author = readHistoryAuthor(candidate['author']);
  const source = readHistorySource(candidate['source']);
  const lastCorrection = candidate['lastCorrection'];
  // An answer from a server that stored no event date has no key, which is read
  // as the `null` that entry carries: it is dated and ordered by its recording.
  const occurredAt = candidate['occurredAt'] === undefined ? null : candidate['occurredAt'];
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    typeof text !== 'string' ||
    !isOptionalString(originalText) ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    typeof createdAt !== 'string' ||
    !isOptionalString(occurredAt) ||
    author === null ||
    source === null
  ) {
    return null;
  }
  const correction =
    lastCorrection === null
      ? null
      : readHistoryCorrection(lastCorrection);
  if (lastCorrection !== null && correction === null) {
    return null;
  }
  return {
    id,
    text,
    originalText,
    version,
    author,
    source,
    createdAt,
    occurredAt,
    lastCorrection: correction,
  };
}

/** Reads one card answer including the version of every field and the step list. */
function readCard(value: unknown): ProjectCardView | null {
  const project = readProject(value);
  if (project === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { plan, details, versions, stepList, stepOrder } = candidate;
  if (!isOptionalString(plan)) {
    return null;
  }
  const parsedDetails = readDetails(details);
  if (parsedDetails === null || typeof versions !== 'object' || versions === null) {
    return null;
  }
  const source = versions as Record<string, unknown>;
  const parsedVersions = {} as Record<ProjectField, ProjectFieldVersion>;
  for (const field of PROJECT_FIELDS) {
    const version = readVersion(source[field]);
    if (version === null) {
      return null;
    }
    parsedVersions[field] = version;
  }
  if (!Array.isArray(stepList)) {
    return null;
  }
  const parsedSteps: ProjectStepView[] = [];
  for (const entry of stepList) {
    const step = readStep(entry);
    if (step === null) {
      return null;
    }
    parsedSteps.push(step);
  }
  const parsedOrder = readStepVersion(stepOrder);
  if (parsedOrder === null) {
    return null;
  }
  // The history arrives beside the earlier card fields. An answer without the key
  // is read as the documented empty history, so a card written by an earlier
  // server still opens; a present key must be a list of valid entries.
  const history = candidate['history'];
  const parsedHistory: ProjectHistoryEntryView[] = [];
  if (history !== undefined) {
    if (!Array.isArray(history)) {
      return null;
    }
    for (const entry of history) {
      const parsed = readHistoryEntry(entry);
      if (parsed === null) {
        return null;
      }
      parsedHistory.push(parsed);
    }
  }
  const deletedHistoryEntryIds = readDeletedHistoryEntryIds(candidate['deletedHistoryEntryIds']);
  if (deletedHistoryEntryIds === null) {
    return null;
  }
  return {
    ...project,
    plan,
    details: parsedDetails,
    versions: parsedVersions,
    stepList: parsedSteps,
    stepOrder: parsedOrder,
    history: parsedHistory,
    deletedHistoryEntryIds,
  };
}

/** Reads the terminal deletion ids; a missing field is the empty list. */
function readDeletedHistoryEntryIds(value: unknown): string[] | null {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const ids: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.length === 0) {
      return null;
    }
    ids.push(entry);
  }
  return ids;
}

const CHANGE_KIND_SET: ReadonlySet<string> = new Set(PROJECT_CHANGE_KINDS);

/** Reads the identity a change records, or `null` when the record names none. */
function readChangeAuthor(value: unknown): ProjectChangeAuthor | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { type, id, name } = candidate;
  if (
    id === undefined ||
    typeof id !== 'string' ||
    id.length === 0 ||
    !isOptionalString(name) ||
    !(type === null || type === 'owner' || type === 'agent')
  ) {
    return null;
  }
  // A field-recorded principal keeps an unknown kind, which is why `type` may be
  // `null`; a client name only ever accompanies an agent identity.
  if (name !== null && type !== 'agent') {
    return null;
  }
  return { type, id, name };
}

/** Reads the newest change of one project; `null` means it has none. */
function readChange(value: unknown): ProjectChange | null {
  if (value === null) {
    return null;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { at, kind, field, fieldValue, stepText, text } = candidate;
  if (typeof at !== 'string' || at.length === 0) {
    return null;
  }
  if (typeof kind !== 'string' || !CHANGE_KIND_SET.has(kind)) {
    return null;
  }
  if (!isOptionalString(stepText) || !isOptionalString(text) || !isOptionalString(fieldValue)) {
    return null;
  }
  const parsedField =
    field === null ? null : typeof field === 'string' && FIELD_SET.has(field) ? (field as ProjectField) : undefined;
  if (parsedField === undefined) {
    return null;
  }
  if ((kind === 'field') !== (parsedField !== null)) {
    return null;
  }
  const rawAuthor = candidate['author'];
  const author = readChangeAuthor(rawAuthor);
  if (rawAuthor !== null && author === null) {
    return null;
  }
  return {
    at,
    author,
    kind: kind as ProjectChangeKind,
    field: parsedField,
    fieldValue,
    stepText,
    text,
  };
}

/** Reads one listed project together with the newest change it carries. */
function readSummary(value: unknown): ProjectSummaryView | null {
  const project = readProject(value);
  if (project === null) {
    return null;
  }
  const rawChange = (value as Record<string, unknown>)['lastChange'];
  const change = readChange(rawChange === undefined ? null : rawChange);
  if (rawChange !== null && rawChange !== undefined && change === null) {
    return null;
  }
  return { ...project, lastChange: change };
}

function readActivityItem(value: unknown): ProjectActivityItem | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { projectId, projectName, projectStatus } = candidate;
  if (
    typeof projectId !== 'string' ||
    projectId.length === 0 ||
    typeof projectName !== 'string' ||
    typeof projectStatus !== 'string' ||
    !STATUS_SET.has(projectStatus)
  ) {
    return null;
  }
  const change = readChange(candidate['change']);
  if (change === null) {
    return null;
  }
  return {
    projectId,
    projectName,
    projectStatus: projectStatus as ProjectStatus,
    change,
  };
}

function readDashboard(value: unknown): ProjectDashboardView | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { registryCount, active, activity } = candidate;
  if (
    typeof registryCount !== 'number' ||
    !Number.isSafeInteger(registryCount) ||
    registryCount < 0 ||
    !Array.isArray(active) ||
    !Array.isArray(activity)
  ) {
    return null;
  }
  const parsedActive: ProjectSummaryView[] = [];
  for (const entry of active) {
    const summary = readSummary(entry);
    if (summary === null) {
      return null;
    }
    parsedActive.push(summary);
  }
  const parsedActivity: ProjectActivityItem[] = [];
  for (const entry of activity) {
    const item = readActivityItem(entry);
    if (item === null) {
      return null;
    }
    parsedActivity.push(item);
  }
  return { registryCount, active: parsedActive, activity: parsedActivity };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/**
 * Sends one request and returns the raw answer. A transport failure, an aborted
 * timeout or a broken connection all become the same network failure.
 */
async function request(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(path, {
      ...init,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...init.headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError({ kind: 'network' });
  }
}

function httpFailure(status: number): ApiError {
  return new ApiError({ kind: 'http', status });
}

function invalidResponse(): ApiError {
  return new ApiError({ kind: 'invalid-response' });
}

/**
 * Whether the panel may show its screens.
 *
 * `true` — an owner session is valid; `false` — the server answered `401`;
 * anything else throws, because an unreachable server is not an anonymous one.
 */
export async function checkSession(): Promise<boolean> {
  const response = await request('/api/session');
  if (response.status === 200) {
    return true;
  }
  if (response.status === 401) {
    return false;
  }
  throw httpFailure(response.status);
}

/** Logs in with the exact password text; `refused` is the documented `401`. */
export async function signIn(password: string): Promise<'ok' | 'refused'> {
  const response = await request('/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...MUTATION_HEADERS },
    body: JSON.stringify({ password }),
  });
  if (response.status === 200) {
    return 'ok';
  }
  if (response.status === 401) {
    return 'refused';
  }
  throw httpFailure(response.status);
}

/** Ends the server session. `401` means it was already gone. */
export async function signOut(): Promise<void> {
  const response = await request('/api/session', {
    method: 'DELETE',
    headers: MUTATION_HEADERS,
  });
  if (response.status === 204 || response.status === 401) {
    return;
  }
  throw httpFailure(response.status);
}

/**
 * The S-002 list: every project in registry order with the newest confirmed change
 * of each.
 *
 * The earlier fields keep their names, order and null rules, so the list keeps its
 * search, its filter and its row order; the change is added beside them, and a
 * project with no stored change answers `lastChange: null` instead of an invented
 * time.
 */
export async function listProjects(): Promise<ProjectSummaryView[]> {
  const response = await request('/api/projects');
  if (response.status === 200) {
    const answer = await readJson(response);
    const projects =
      typeof answer === 'object' && answer !== null
        ? (answer as Record<string, unknown>)['projects']
        : undefined;
    if (!Array.isArray(projects)) {
      throw invalidResponse();
    }
    const result: ProjectSummaryView[] = [];
    for (const entry of projects) {
      const summary = readSummary(entry);
      if (summary === null) {
        throw invalidResponse();
      }
      result.push(summary);
    }
    return result;
  }
  throw httpFailure(response.status);
}

/** The S-001 projection: registry size, active projects and the last changes. */
export async function getDashboard(): Promise<ProjectDashboardView> {
  const response = await request('/api/dashboard');
  if (response.status === 200) {
    const dashboard = readDashboard(await readJson(response));
    if (dashboard === null) {
      throw invalidResponse();
    }
    return dashboard;
  }
  throw httpFailure(response.status);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function readTask(value: unknown): TaskView | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { id, projectId, text, state, position, version, doneAt, doneBy, doneByType, doneByName } = candidate;
  const start = readStart(candidate);
  if (
    typeof id !== 'string' ||
    typeof projectId !== 'string' ||
    typeof text !== 'string' ||
    !(state === 'planned' || state === 'in_progress' || state === 'done') ||
    !isCount(position) ||
    !isCount(version) ||
    start === null ||
    !isOptionalString(doneAt) ||
    !isOptionalString(doneBy) ||
    !isAuthorType(doneByType) ||
    !isOptionalString(doneByName)
  ) {
    return null;
  }
  return { id, projectId, text, state, position, version, ...start, doneAt, doneBy, doneByType, doneByName };
}

function readTaskProject(value: unknown): TaskProject | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { id, name, status, stepCount, nextStepId } = value as Record<string, unknown>;
  return typeof id === 'string' &&
    typeof name === 'string' &&
    typeof status === 'string' &&
    STATUS_SET.has(status) &&
    isCount(stepCount) &&
    isOptionalString(nextStepId)
    ? { id, name, status: status as ProjectStatus, stepCount, nextStepId }
    : null;
}

/** The S-006 projection: the steps of every project as tasks. */
export async function getTasks(): Promise<ProjectTasksView> {
  const response = await request('/api/tasks');
  if (response.status !== 200) {
    throw httpFailure(response.status);
  }
  const answer = await readJson(response);
  const { projects, tasks } = (typeof answer === 'object' && answer !== null ? answer : {}) as Record<string, unknown>;
  if (!Array.isArray(projects) || !Array.isArray(tasks)) {
    throw invalidResponse();
  }
  const readProjects = projects.map(readTaskProject);
  const readTasks = tasks.map(readTask);
  if (!readProjects.every((entry) => entry !== null) || !readTasks.every((entry) => entry !== null)) {
    throw invalidResponse();
  }
  return { projects: readProjects, tasks: readTasks };
}

/** Reads one card; `null` is the documented `404` for an unknown id. */
export async function getProject(id: string): Promise<ProjectView | null> {
  const response = await request(`/api/projects/${encodeURIComponent(id)}`);
  if (response.status === 200) {
    const project = readProject(await readJson(response));
    if (project === null) {
      throw invalidResponse();
    }
    return project;
  }
  if (response.status === 404) {
    return null;
  }
  throw httpFailure(response.status);
}

/**
 * Sends one create command with the key the form kept for these exact values.
 *
 * An optional field that is empty after trimming is left out of the JSON rather
 * than sent as `null`: the server's contract rejects the explicit `null`, while
 * an absent field means exactly the same thing on its side.
 *
 * `201` and `200` both carry the project, so a replay after a lost answer opens
 * the card that already exists instead of creating a second one.
 */
export async function createProject(
  input: CreateProjectInput,
  idempotencyKey: string,
): Promise<CreateOutcome> {
  const body: Record<string, unknown> = { name: input.name, status: input.status };
  if (input.description !== null) {
    body['description'] = input.description;
  }
  if (input.currentState !== null) {
    body['currentState'] = input.currentState;
  }

  const response = await request('/api/projects', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...MUTATION_HEADERS,
    },
    body: JSON.stringify(body),
  });

  if (response.status === 201 || response.status === 200) {
    const project = readProject(await readJson(response));
    if (project === null) {
      throw invalidResponse();
    }
    return { result: 'created', project };
  }
  if (response.status === 400) {
    return { result: 'rejected' };
  }
  if (response.status === 409) {
    return { result: 'conflict' };
  }
  if (response.status === 401) {
    throw httpFailure(401);
  }
  return { result: 'failed' };
}

/** Reads the card including every field version; `null` is the documented `404`. */
export async function getProjectCard(id: string): Promise<ProjectCardView | null> {
  const response = await request(`/api/projects/${encodeURIComponent(id)}/card`);
  if (response.status === 200) {
    const card = readCard(await readJson(response));
    if (card === null) {
      throw invalidResponse();
    }
    return card;
  }
  if (response.status === 404) {
    return null;
  }
  throw httpFailure(response.status);
}

/**
 * What one field or status command produced, in the terms the editors act on.
 *
 * A stale draft answers with the server's current value and version of that one
 * field; the editor compares both versions and keeps its own draft. A key reused
 * for a changed command is a separate answer from a stale draft, so the panel can
 * say which one happened.
 */
export type FieldCommandOutcome =
  | {
      readonly result: 'saved';
      readonly field: ProjectField;
      readonly value: ProjectFieldValue;
      readonly version: ProjectFieldVersion;
      readonly card: ProjectCardView;
    }
  | {
      readonly result: 'conflict';
      readonly field: ProjectField;
      readonly expectedVersion: number;
      readonly current: { readonly value: ProjectFieldValue; readonly version: ProjectFieldVersion };
    }
  | { readonly result: 'idempotency-conflict' }
  | { readonly result: 'rejected' }
  | { readonly result: 'missing' }
  | { readonly result: 'failed' };

/** Reads one saved or conflicting field answer, or `null` when its shape breaks. */
function readSavedField(value: unknown): FieldCommandOutcome | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const field = candidate['field'];
  const version = readVersion(candidate['version']);
  const card = readCard(candidate['card']);
  if (typeof field !== 'string' || !FIELD_SET.has(field) || version === null || card === null) {
    return null;
  }
  const fieldValue = readFieldValue(field as ProjectField, candidate['value']);
  if (!fieldValue.ok) {
    return null;
  }
  return {
    result: 'saved',
    field: field as ProjectField,
    value: fieldValue.value,
    version,
    card,
  };
}

function readConflict(value: unknown): FieldCommandOutcome | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const field = candidate['field'];
  const expectedVersion = candidate['expectedVersion'];
  const current = candidate['current'];
  if (
    typeof field !== 'string' ||
    !FIELD_SET.has(field) ||
    typeof expectedVersion !== 'number' ||
    typeof current !== 'object' ||
    current === null
  ) {
    return null;
  }
  const currentCandidate = current as Record<string, unknown>;
  const version = readVersion(currentCandidate['version']);
  if (version === null) {
    return null;
  }
  const fieldValue = readFieldValue(field as ProjectField, currentCandidate['value']);
  if (!fieldValue.ok) {
    return null;
  }
  return {
    result: 'conflict',
    field: field as ProjectField,
    expectedVersion,
    current: { value: fieldValue.value, version },
  };
}

/**
 * Sends one field or status command with the key the editor kept for exactly
 * this value and base version.
 *
 * The body carries only the edited value and the version the draft was read
 * from; the project, the field and the clock are the server's. `200` covers both
 * a fresh write and the replay of a lost answer, so a retry never bumps the
 * version twice.
 */
export async function saveField(
  projectId: string,
  field: ProjectField,
  value: unknown,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<FieldCommandOutcome> {
  const path =
    field === 'status'
      ? `/api/projects/${encodeURIComponent(projectId)}/status`
      : `/api/projects/${encodeURIComponent(projectId)}/fields/${field}`;

  const response = await request(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...MUTATION_HEADERS,
    },
    body: JSON.stringify({ value, expectedVersion }),
  });

  if (response.status === 200) {
    const saved = readSavedField(await readJson(response));
    if (saved === null) {
      throw invalidResponse();
    }
    return saved;
  }
  if (response.status === 409) {
    const answer = await readJson(response);
    const conflict = readConflict(answer);
    if (conflict !== null) {
      return conflict;
    }
    return { result: 'idempotency-conflict' };
  }
  if (response.status === 400) {
    return { result: 'rejected' };
  }
  if (response.status === 404) {
    return { result: 'missing' };
  }
  if (response.status === 401) {
    throw httpFailure(401);
  }
  return { result: 'failed' };
}

/**
 * What one step command produced, in the terms the step list acts on.
 *
 * A saved answer keeps the recorded effect apart from the current card: the
 * effect is what the command wrote and is what a replay of a lost answer returns,
 * while `currentCard` is a fresh read that may already carry a newer change from
 * another session. Neither is presented as the other.
 *
 * A stale draft answers with which version was stale — the step's own or the
 * project's order — so the list can name the right row or the list itself and
 * refresh to the current state; a key reused for a changed command and a list
 * that is not exactly the project's steps stay separate answers.
 */
export type StepCommandOutcome =
  | {
      readonly result: 'saved';
      readonly effect: ProjectStepCommandEffect;
      readonly currentCard: ProjectCardView;
    }
  | {
      readonly result: 'conflict';
      readonly target: 'step' | 'order';
      readonly stepId: string | null;
      readonly expectedVersion: number;
      /** The step as it is stored now, when the stale version was a step's. */
      readonly current: ProjectStepView | null;
    }
  | { readonly result: 'idempotency-conflict' }
  | { readonly result: 'invalid-order' }
  | { readonly result: 'rejected' }
  | { readonly result: 'missing' }
  | { readonly result: 'failed' };

/** Reads one recorded effect, or `null` when its shape breaks. */
function readStepEffect(value: unknown): ProjectStepCommandEffect | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const orderVersion = readVersion(candidate['orderVersion']);
  if (orderVersion === null) {
    return null;
  }
  if (candidate['kind'] === 'step') {
    const step = readStep(candidate['step']);
    return step === null ? null : { kind: 'step', step, orderVersion };
  }
  if (candidate['kind'] === 'order') {
    const stepIds = candidate['stepIds'];
    if (!Array.isArray(stepIds) || !stepIds.every((id) => typeof id === 'string')) {
      return null;
    }
    return { kind: 'order', stepIds: stepIds as string[], orderVersion };
  }
  return null;
}

/** Reads one saved or conflicting step answer, or `null` when its shape breaks. */
function readSavedStep(value: unknown): StepCommandOutcome | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const effect = readStepEffect(candidate['effect']);
  const card = readCard(candidate['currentCard']);
  if (effect === null || card === null) {
    return null;
  }
  return { result: 'saved', effect, currentCard: card };
}

function isStepConflictTarget(value: unknown): value is 'step' | 'order' {
  return value === 'step' || value === 'order';
}

function readStepConflict(value: unknown): StepCommandOutcome | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const target = candidate['target'];
  const stepId = candidate['stepId'];
  const expectedVersion = candidate['expectedVersion'];
  if (
    !isStepConflictTarget(target) ||
    (stepId !== null && typeof stepId !== 'string') ||
    typeof expectedVersion !== 'number'
  ) {
    return null;
  }
  if (target === 'step') {
    const step = readStep(candidate['currentStep']);
    if (step === null) {
      return null;
    }
    return {
      result: 'conflict',
      target,
      stepId,
      expectedVersion,
      current: step,
    };
  }
  return { result: 'conflict', target, stepId, expectedVersion, current: null };
}

/**
 * Sends one step command with the key the panel kept for exactly this content and
 * base version.
 *
 * The body carries only what the command writes and the version the panel read;
 * the project, the step and the clock come from the request and the server. `200`
 * covers both a fresh write and the replay of a lost answer, so a retry never
 * appends a second step or bumps a version twice.
 */
async function sendStepCommand(
  projectId: string,
  path: string,
  body: unknown,
  idempotencyKey: string,
): Promise<StepCommandOutcome> {
  const response = await request(
    `/api/projects/${encodeURIComponent(projectId)}/${path}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
        ...MUTATION_HEADERS,
      },
      body: JSON.stringify(body),
    },
  );

  if (response.status === 200) {
    const saved = readSavedStep(await readJson(response));
    if (saved === null) {
      throw invalidResponse();
    }
    return saved;
  }
  if (response.status === 409) {
    const answer = await readJson(response);
    const conflict = readStepConflict(answer);
    if (conflict !== null) {
      return conflict;
    }
    if (typeof answer === 'object' && answer !== null) {
      const error = (answer as Record<string, unknown>)['error'];
      if (error === 'invalid_order') {
        return { result: 'invalid-order' };
      }
      if (error === 'idempotency_conflict') {
        return { result: 'idempotency-conflict' };
      }
    }
    return { result: 'failed' };
  }
  if (response.status === 400) {
    return { result: 'rejected' };
  }
  if (response.status === 404) {
    return { result: 'missing' };
  }
  if (response.status === 401) {
    throw httpFailure(401);
  }
  return { result: 'failed' };
}

/** Appends one open step; the append needs no order version. */
export function addStep(
  projectId: string,
  text: string,
  idempotencyKey: string,
): Promise<StepCommandOutcome> {
  return sendStepCommand(projectId, 'steps', { text }, idempotencyKey);
}

/** Replaces one step's text based on the version it was read from. */
export function saveStepText(
  projectId: string,
  stepId: string,
  text: string,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<StepCommandOutcome> {
  return sendStepCommand(
    projectId,
    `steps/${encodeURIComponent(stepId)}/text`,
    { text, expectedVersion },
    idempotencyKey,
  );
}

/** Sets one step to the explicit state on its own version. */
export function saveStepState(
  projectId: string,
  stepId: string,
  state: StepTargetState,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<StepCommandOutcome> {
  return sendStepCommand(
    projectId,
    `steps/${encodeURIComponent(stepId)}/state`,
    { state, expectedVersion },
    idempotencyKey,
  );
}

/** Writes the complete order, based on the order version the panel was shown. */
export function saveStepOrder(
  projectId: string,
  stepIds: readonly string[],
  expectedVersion: number,
  idempotencyKey: string,
): Promise<StepCommandOutcome> {
  return sendStepCommand(
    projectId,
    'steps/order',
    { stepIds, expectedVersion },
    idempotencyKey,
  );
}

/**
 * What one history command produced, in the terms the history section acts on.
 *
 * A saved answer keeps the recorded entry apart from the current card: the entry
 * is what the command wrote and is what a replay of a lost answer returns, while
 * `currentCard` is a fresh read that may already carry a newer correction from
 * another session. Neither is presented as the other.
 *
 * A stale correction answers with the version the command presented and the
 * server's current entry for that same entry, so the card compares both without a
 * second read; a key reused for a changed command and an entry that no longer
 * belongs to the project stay separate answers.
 */
export type HistoryCommandOutcome =
  | {
      readonly result: 'saved';
      readonly effect: ProjectHistoryEntryView;
      readonly currentCard: ProjectCardView;
    }
  | {
      readonly result: 'conflict';
      readonly expectedVersion: number;
      readonly current: ProjectHistoryEntryView;
    }
  | { readonly result: 'idempotency-conflict' }
  | { readonly result: 'rejected' }
  | { readonly result: 'missing' }
  | { readonly result: 'entry-missing' }
  | { readonly result: 'failed' };

/** Reads one saved or conflicting history answer, or `null` when its shape breaks. */
function readSavedHistory(value: unknown): HistoryCommandOutcome | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const effect = readHistoryEntry(candidate['effect']);
  const card = readCard(candidate['currentCard']);
  if (effect === null || card === null) {
    return null;
  }
  return { result: 'saved', effect, currentCard: card };
}

function readHistoryConflict(value: unknown): HistoryCommandOutcome | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const expectedVersion = candidate['expectedVersion'];
  const current = readHistoryEntry(candidate['current']);
  if (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || current === null) {
    return null;
  }
  return { result: 'conflict', expectedVersion, current };
}

/**
 * Sends one history command with the key the panel kept for exactly this content
 * and base version.
 *
 * The body carries only what the command writes and the version the panel read;
 * the project, the entry, the author and the clock come from the request and the
 * server. `200` covers both a fresh write and the replay of a lost answer, so a
 * retry never appends a second entry or bumps a version twice.
 */
async function sendHistoryCommand(
  projectId: string,
  path: string,
  body: unknown,
  idempotencyKey: string,
): Promise<HistoryCommandOutcome> {
  const response = await request(
    `/api/projects/${encodeURIComponent(projectId)}/${path}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
        ...MUTATION_HEADERS,
      },
      body: JSON.stringify(body),
    },
  );

  if (response.status === 200) {
    const saved = readSavedHistory(await readJson(response));
    if (saved === null) {
      throw invalidResponse();
    }
    return saved;
  }
  if (response.status === 409) {
    const answer = await readJson(response);
    const conflict = readHistoryConflict(answer);
    if (conflict !== null) {
      return conflict;
    }
    if (typeof answer === 'object' && answer !== null) {
      const error = (answer as Record<string, unknown>)['error'];
      if (error === 'idempotency_conflict') {
        return { result: 'idempotency-conflict' };
      }
    }
    return { result: 'failed' };
  }
  if (response.status === 400) {
    return { result: 'rejected' };
  }
  if (response.status === 404) {
    const answer = await readJson(response);
    if (typeof answer === 'object' && answer !== null) {
      const error = (answer as Record<string, unknown>)['error'];
      if (error === 'entry_not_found') {
        return { result: 'entry-missing' };
      }
    }
    return { result: 'missing' };
  }
  if (response.status === 401) {
    throw httpFailure(401);
  }
  return { result: 'failed' };
}

/** Appends one entry; an append needs no expected version. */
export function addHistoryEntry(
  projectId: string,
  text: string,
  idempotencyKey: string,
): Promise<HistoryCommandOutcome> {
  return sendHistoryCommand(projectId, 'history', { text }, idempotencyKey);
}

/** Replaces one entry's current text, based on the version it was read from. */
export function correctHistoryEntry(
  projectId: string,
  entryId: string,
  text: string,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<HistoryCommandOutcome> {
  return sendHistoryCommand(
    projectId,
    `history/${encodeURIComponent(entryId)}/correct`,
    { text, expectedVersion },
    idempotencyKey,
  );
}

/** The recorded effect of one accepted deletion. */
export interface HistoryDeletionEffect {
  readonly entryId: string;
  readonly version: number;
  readonly deletedAt: string;
  readonly deletedBy: string;
}

/** What one deletion command produced, in the terms the history section acts on. */
export type HistoryDeletionOutcome =
  | {
      readonly result: 'saved';
      readonly effect: HistoryDeletionEffect;
      readonly currentCard: ProjectCardView;
    }
  | {
      readonly result: 'conflict';
      readonly expectedVersion: number;
      readonly current: ProjectHistoryEntryView;
    }
  | { readonly result: 'idempotency-conflict' }
  | { readonly result: 'rejected' }
  | { readonly result: 'missing' }
  | { readonly result: 'entry-missing' }
  | { readonly result: 'failed' };

function readDeletionEffect(value: unknown): HistoryDeletionEffect | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { entryId, version, deletedAt, deletedBy } = candidate;
  if (
    typeof entryId !== 'string' ||
    entryId.length === 0 ||
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    typeof deletedAt !== 'string' ||
    typeof deletedBy !== 'string' ||
    deletedBy.length === 0
  ) {
    return null;
  }
  return { entryId, version, deletedAt, deletedBy };
}

function readSavedDeletion(value: unknown): HistoryDeletionOutcome | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const effect = readDeletionEffect(candidate['effect']);
  const card = readCard(candidate['currentCard']);
  if (effect === null || card === null) {
    return null;
  }
  return { result: 'saved', effect, currentCard: card };
}

/**
 * Deletes one history entry, based on the version the confirmation showed.
 *
 * The body carries only that version. A retry of an unconfirmed write repeats
 * the same key, id and expected version.
 */
export async function deleteHistoryEntry(
  projectId: string,
  entryId: string,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<HistoryDeletionOutcome> {
  const response = await request(
    `/api/projects/${encodeURIComponent(projectId)}/history/${encodeURIComponent(entryId)}/delete`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencyKey,
        ...MUTATION_HEADERS,
      },
      body: JSON.stringify({ expectedVersion }),
    },
  );

  if (response.status === 200) {
    const saved = readSavedDeletion(await readJson(response));
    if (saved === null) {
      throw invalidResponse();
    }
    return saved;
  }
  if (response.status === 409) {
    const answer = await readJson(response);
    const conflict = readHistoryConflict(answer);
    if (conflict !== null && conflict.result === 'conflict') {
      return conflict;
    }
    if (typeof answer === 'object' && answer !== null) {
      const error = (answer as Record<string, unknown>)['error'];
      if (error === 'idempotency_conflict') {
        return { result: 'idempotency-conflict' };
      }
    }
    return { result: 'failed' };
  }
  if (response.status === 400) {
    return { result: 'rejected' };
  }
  if (response.status === 404) {
    const answer = await readJson(response);
    if (typeof answer === 'object' && answer !== null) {
      const error = (answer as Record<string, unknown>)['error'];
      if (error === 'entry_not_found') {
        return { result: 'entry-missing' };
      }
    }
    return { result: 'missing' };
  }
  if (response.status === 401) {
    throw httpFailure(401);
  }
  return { result: 'failed' };
}
