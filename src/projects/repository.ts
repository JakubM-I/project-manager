import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import type { CreateProjectInput } from './create-request.js';
import {
  UPDATE_PROJECT_CONTEXT_OPERATION,
  contextProposalHasNoChange,
  contextVersionConflict,
  findStepConflicts,
  technologiesChange,
  textPartChanges,
  type ContextVersionConflict,
  type StepConflict,
  type UpdateProjectContextCommand,
} from './context-request.js';
import type { ProjectFieldCommand } from './field-request.js';
import type { HistoryActor } from './history.js';
import { fieldCommandOperation } from './field-request.js';
import { computeLinkChange, type LinkCommand, type LinkTarget } from './link-request.js';
import { compareActivityItems, compareByLastChange, readProjectChanges } from './change-repository.js';
import {
  changeActorOf,
  logAddition,
  logDeletion,
  logLinkListReplacement,
  logUpdate,
  panelChangeActor,
  readHistoryLogState,
  readLinkLogStates,
  readProjectLogState,
  readStepLogState,
  type ChangeLogCommand,
  type ProjectLogState,
} from './change-log.js';
import {
  FIELD_STORAGE_NAMES,
  PROJECT_FIELDS,
  fieldFromStorageName,
  initialFieldVersions,
  isProjectStatus,
  type ProjectActivityItem,
  type ProjectCardView,
  type ProjectDashboardView,
  type ProjectDetails,
  type ProjectField,
  type ProjectFieldValue,
  type ProjectFieldVersion,
  type ProjectFieldVersions,
  type ProjectLink,
  type ProjectSummaryView,
  type ProjectView,
} from './project.js';
import {
  emptyStepSummary,
  restoreStepView,
  summarizeSteps,
  type ProjectStepSnapshot,
  type ProjectStepSummary,
  type ProjectStepVersion,
  type ProjectStepView,
  type StoredProjectStepView,
} from './step.js';
import { buildProjectTasks, type ProjectTasksView } from './task.js';
import { matchProjects, PROJECT_SEARCH_LIMIT, type ProjectSearchResult, type SearchableProject } from './search.js';
import { readRepositoryUrl, type CanonicalRepository } from './repository-url.js';
import { CHANGE_LOG_RETENTION_MS } from './change-log.js';
import { isTechnologyList, parseTechnologies, serializeTechnologies } from './technologies.js';
import { insertInitialHistory, readDeletedHistoryEntryIds, readHistory } from './history-repository.js';
import type { InitialHistoryEntry } from './history-repository.js';
import {
  appendAcceptedSteps,
  initializeStepOrder,
  insertInitialSteps,
  readStepSummaries,
  readStepsByProject,
  readStepSummary,
  readStepVersion,
  readSteps,
  type InitialStep,
} from './step-repository.js';

/**
 * The name recorded for the create operation in the idempotency register.
 *
 * The key is scoped to this operation together with the owner, so a later kind
 * of command can reuse the same key spelling without colliding.
 */
export const CREATE_PROJECT_OPERATION = 'create_project';

/**
 * The name one link command is registered under.
 *
 * It is its own operation, not the section's full `set_project_field:details`
 * command: the register then keeps a link command apart from a panel edit of the
 * whole section, even when both use the same key spelling.
 */
export const LINK_COMMAND_OPERATION = 'change_project_link';

export { UPDATE_PROJECT_CONTEXT_OPERATION };

interface ProjectRow {
  id: string;
  name: string;
  status: string;
  description: string | null;
  current_state: string | null;
  plan: string | null;
  details_text: string | null;
  technologies: string | null;
  created_at: string | null;
  created_by: string | null;
  created_by_type: string | null;
  created_by_name: string | null;
  source_project_id: string | null;
  source_project_name: string | null;
}

interface CreateCommandRow {
  request_fingerprint: string;
  project_id: string;
  result_snapshot: string;
}

interface FieldVersionRow {
  field: string;
  version: number;
  updated_at: string | null;
  updated_by: string | null;
  updated_by_type: string | null;
  updated_by_name: string | null;
}

interface FieldCommandRow {
  project_id: string;
  request_fingerprint: string;
  result_snapshot: string;
}

interface LinkRow {
  label: string;
  url: string;
}

interface RepositoryLinkRow extends SearchableProject {
  url: string;
}

interface NameChangeRow {
  before_json: string | null;
  after_json: string | null;
}

/** How a presented name relates to one card. */
export type ProjectNameMatch = 'current' | 'previous' | 'unknown';

/** Optional authorship and source stored with one create. */
export interface CreateProjectRecordOptions {
  readonly author?: HistoryActor;
  readonly sourceProjectId?: string | null;
  /**
   * The ordered links the new card starts with.
   *
   * They are written in the same transaction as the card, so a failure anywhere
   * leaves neither a card nor a link behind. Absent means the card starts with
   * no links, which is exactly what a create without the field always stored.
   */
  readonly links?: readonly ProjectLink[];
  /**
   * The ordered technologies the new card starts with, under the same section
   * version 0 as the initial links. Absent means the create did not name them.
   */
  readonly technologies?: readonly string[];
  /**
   * The plan the new card starts with.
   *
   * It is stored in the card's own plan column and keeps the plan field at
   * version 0, the same state an initial current state or link list has: no
   * field command has written it, and the stored creation author and time
   * describe it.
   */
  readonly plan?: string | null;
  /**
   * The ordered milestones the new card starts with.
   *
   * They are written in the same transaction as the card, with new stable ids,
   * positions in the given order, version 0 and the stored creation author and
   * time. A done milestone also records that author and time as its confirmed
   * execution, so the state is part of the accepted create rather than a later
   * completion command. Absent means the card starts with no steps.
   */
  readonly steps?: readonly InitialStep[];
  /**
   * The ordered history entries the new card starts with.
   *
   * They are written in the same transaction as the card, one row per event, in
   * the given order, with the stored creation author, the one recording time and
   * their own event dates. Absent means the card starts with no entries.
   */
  readonly history?: readonly InitialHistoryEntry[];
}

/** What one create command produced, in the terms the route answers with. */
export type CreateProjectOutcome =
  | { readonly result: 'created'; readonly project: ProjectView }
  | { readonly result: 'replayed'; readonly project: ProjectView }
  | { readonly result: 'conflict' };

/**
 * The immutable answer one create command stored.
 *
 * It describes the card exactly as the create call produced it: the original
 * plan, links and steps are part of it, so a replay repeats the first answer
 * even after those were edited later.
 */
export interface StoredCreateSnapshot extends Omit<ProjectView, 'steps'> {
  readonly plan: string | null;
  readonly links: readonly ProjectLink[];
  /** Absent when the create did not name technologies, as in every older snapshot. */
  readonly technologies?: readonly string[];
  readonly steps: ProjectView['steps'];
  /** The milestones the create wrote, in the order it wrote them. */
  readonly stepList: readonly ProjectStepSnapshot[];
  /**
   * The ids of the history entries the create wrote, in the order it wrote them.
   *
   * A snapshot written before the create carried history has no key at all, and
   * that absence is part of its shape: a replay repeats the answer the earlier
   * build stored instead of answering a field that create never wrote. A snapshot
   * written now keeps the key even when the list is empty, which is the same
   * immutable fact — that create stored no entries.
   */
  readonly historyEntryIds?: readonly string[];
}

/**
 * What one field or status command produced.
 *
 * A stale draft answers with the server's current value and version of that one
 * field, so the panel can compare both versions without inventing anything; the
 * independent fields of the same project are untouched by the check.
 */
export type FieldCommandOutcome =
  | {
      readonly result: 'applied' | 'replayed';
      readonly card: ProjectCardView;
      readonly field: ProjectField;
      readonly value: ProjectFieldValue;
      readonly version: ProjectFieldVersion;
    }
  | {
      readonly result: 'version_conflict';
      readonly field: ProjectField;
      readonly expectedVersion: number;
      readonly current: { readonly value: ProjectFieldValue; readonly version: ProjectFieldVersion };
    }
  | { readonly result: 'idempotency_conflict' }
  | { readonly result: 'not_found' };

/** The immutable effect one accepted context update stored. */
export interface ContextUpdateEffect {
  readonly projectId: string;
  readonly description?: { readonly value: string | null; readonly version: ProjectFieldVersion };
  /** The new list and the version of the details section it belongs to. */
  readonly technologies?: { readonly value: readonly string[]; readonly version: ProjectFieldVersion };
  readonly plan?: { readonly value: string | null; readonly version: ProjectFieldVersion };
  readonly appendedSteps?: readonly ProjectStepView[];
  readonly stepOrder?: ProjectStepVersion;
  readonly steps?: ProjectStepSummary;
}

/** What one context-update command produced. */
export type ContextUpdateOutcome =
  | {
      readonly result: 'applied' | 'replayed';
      readonly card: ProjectCardView;
      readonly effect: ContextUpdateEffect;
    }
  | {
      readonly result: 'version_conflict';
      readonly current: ContextVersionConflict;
    }
  | {
      readonly result: 'step_conflict';
      readonly conflicts: readonly StepConflict[];
      readonly stepList: readonly ProjectStepView[];
    }
  | { readonly result: 'no_change'; readonly card: ProjectCardView }
  | { readonly result: 'idempotency_conflict' }
  | { readonly result: 'not_found' }
  | { readonly result: 'unreadable_register' };

/**
 * What one link command produced.
 *
 * `applied` and `replayed` both carry the complete section the command stored —
 * its text, its ordered links and the version with its author and time. A replay
 * reads that section from the register, never from the card as it stands later,
 * so the first answer and every repeat describe exactly the same write.
 *
 * `already_present`, `url_conflict` and `target_mismatch` are answers about the
 * current list: they name the stored elements and wrote nothing.
 */
export type LinkWriteOutcome =
  | {
      readonly result: 'applied' | 'replayed';
      readonly card: ProjectCardView;
      readonly details: ProjectDetails;
      readonly version: ProjectFieldVersion;
    }
  | {
      readonly result: 'version_conflict';
      readonly expectedVersion: number;
      readonly current: {
        readonly value: ProjectDetails;
        readonly version: ProjectFieldVersion;
      };
    }
  | { readonly result: 'already_present'; readonly links: readonly ProjectLink[] }
  | {
      readonly result: 'url_conflict';
      readonly links: readonly ProjectLink[];
      readonly conflicts: readonly LinkTarget[];
    }
  | { readonly result: 'target_mismatch'; readonly links: readonly ProjectLink[] }
  | { readonly result: 'idempotency_conflict' }
  | { readonly result: 'not_found' }
  /** The register holds a result this build cannot read; nothing was answered. */
  | { readonly result: 'unreadable_register' };

const PROJECT_COLUMNS = `
  projects.id, projects.name, projects.status, projects.description, projects.current_state,
  projects.plan, projects.details_text, projects.technologies, projects.created_at, projects.created_by,
  projects.created_by_type, projects.created_by_name, projects.source_project_id,
  source.name AS source_project_name
`;

const PROJECT_FROM = `
  FROM projects
  LEFT JOIN projects AS source ON source.id = projects.source_project_id
`;

// Records without a creation date sort last; `id` resolves a tie between two
// records of the same instant so the order is stable across reads.
const SELECT_PROJECTS_SQL = `
  SELECT${PROJECT_COLUMNS}
  ${PROJECT_FROM}
  ORDER BY projects.created_at DESC NULLS LAST, projects.id ASC
`;

const SELECT_PROJECT_BY_ID_SQL = `
  SELECT${PROJECT_COLUMNS}
  ${PROJECT_FROM}
  WHERE projects.id = ?
`;

// The name search reads only the three fields a match carries, in the same
// registry order the list and the card use, so a match sits where the panel
// would show it.
const SELECT_SEARCHABLE_PROJECTS_SQL = `
  SELECT id, name, status
  FROM projects
  ORDER BY created_at DESC NULLS LAST, id ASC
`;

const SELECT_REPOSITORY_LINKS_SQL = `
  SELECT projects.id, projects.name, projects.status, project_link.url
  FROM projects
  INNER JOIN project_link ON project_link.project_id = projects.id
  WHERE project_link.label = ?
  ORDER BY projects.created_at DESC NULLS LAST, projects.id ASC, project_link.position ASC
`;

const SELECT_NAME_CHANGE_EVIDENCE_SQL = `
  SELECT before_json, after_json
  FROM project_change_log
  WHERE project_id = ?
    AND element_kind = ?
    AND element_id = ?
    AND recorded_at_ms >= ?
    AND recorded_at_ms <= ?
`;

const INSERT_PROJECT_SQL = `
  INSERT INTO projects
    (id, name, status, description, current_state, plan, details_text, technologies, created_at, created_by,
     created_by_type, created_by_name, source_project_id)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

const SELECT_CREATE_COMMAND_SQL = `
  SELECT request_fingerprint, project_id, result_snapshot
  FROM project_create_command
  WHERE owner_id = ? AND operation = ? AND idempotency_key = ?
`;

const INSERT_CREATE_COMMAND_SQL = `
  INSERT INTO project_create_command
    (owner_id, operation, idempotency_key, request_fingerprint, project_id, result_snapshot, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`;

const SELECT_FIELD_VERSIONS_SQL = `
  SELECT field, version, updated_at, updated_by, updated_by_type, updated_by_name
  FROM project_field_version
  WHERE project_id = ?
`;

const INSERT_FIELD_VERSION_SQL = `
  INSERT INTO project_field_version
    (project_id, field, version, updated_at, updated_by, updated_by_type, updated_by_name)
  VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (project_id, field) DO UPDATE SET
    version = excluded.version,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by,
    updated_by_type = excluded.updated_by_type,
    updated_by_name = excluded.updated_by_name
`;

const SELECT_FIELD_COMMAND_SQL = `
  SELECT project_id, request_fingerprint, result_snapshot
  FROM project_field_command
  WHERE owner_id = ? AND operation = ? AND idempotency_key = ?
`;

const INSERT_FIELD_COMMAND_SQL = `
  INSERT INTO project_field_command
    (owner_id, operation, idempotency_key, project_id, request_fingerprint, result_snapshot, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`;

const SELECT_LINKS_SQL = `
  SELECT label, url
  FROM project_link
  WHERE project_id = ?
  ORDER BY position ASC
`;

const DELETE_LINKS_SQL = 'DELETE FROM project_link WHERE project_id = ?';

const INSERT_LINK_SQL = `
  INSERT INTO project_link (project_id, position, label, url)
  VALUES (?, ?, ?, ?)
`;

/** The column one text field is stored in, so the write SQL stays a single statement. */
const TEXT_FIELD_COLUMNS = {
  name: 'name',
  description: 'description',
  currentState: 'current_state',
  plan: 'plan',
  details: 'details_text',
} as const;

/**
 * The schema restricts `status` to the four V1 values, so a stored row always
 * carries one of them; the narrow cast keeps the view free of a second default.
 *
 * The step summary comes from the same rule the card uses, so a project with no
 * rows simply answers the empty summary instead of a separate default.
 */
function createdByTypeOf(row: ProjectRow): ProjectView['createdByType'] {
  if (row.created_by_type === 'owner' || row.created_by_type === 'agent') {
    return row.created_by_type;
  }
  return row.created_by === 'owner' ? 'owner' : null;
}

function sourceOf(row: ProjectRow): ProjectView['source'] {
  if (row.source_project_id === null || row.source_project_name === null) {
    return null;
  }
  return { id: row.source_project_id, name: row.source_project_name };
}

function toProjectView(row: ProjectRow, steps: ProjectStepSummary): ProjectView {
  return {
    id: row.id,
    name: row.name,
    status: row.status as ProjectView['status'],
    description: row.description,
    currentState: row.current_state,
    createdAt: row.created_at,
    createdBy: row.created_by,
    createdByType: createdByTypeOf(row),
    createdByName: row.created_by_name,
    source: sourceOf(row),
    steps,
  };
}

function optionalString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isFieldVersion(value: unknown): value is ProjectFieldVersion {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate['version'] === 'number' &&
    optionalString(candidate['updatedAt']) &&
    optionalString(candidate['updatedBy'])
  );
}

function isLink(value: unknown): value is ProjectLink {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return typeof candidate['label'] === 'string' && typeof candidate['url'] === 'string';
}

/**
 * Reads back the answer stored with a create command.
 *
 * The snapshot is written by this module only, so a shape that does not match
 * means the register was changed outside this code; that is a failure, not an
 * answer, and it must not be reported as a successful replay.
 *
 * The stored answer describes the project as it was created and carries no step
 * summary: steps belong to their own records, so a replay reads them fresh and
 * never repeats a step list the create call could not have known.
 */
function readSnapshot(snapshot: string): Omit<ProjectView, 'steps'> {
  const parsed: unknown = JSON.parse(snapshot);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('The stored create result is not an object.');
  }

  const candidate = parsed as Record<string, unknown>;
  const { id, name, status, description, currentState, createdAt, createdBy } = candidate;
  if (
    typeof id !== 'string' ||
    typeof name !== 'string' ||
    !isProjectStatus(status) ||
    !optionalString(description) ||
    !optionalString(currentState) ||
    !optionalString(createdAt) ||
    !optionalString(createdBy)
  ) {
    throw new Error('The stored create result does not match the project shape.');
  }

  const createdByType =
    candidate['createdByType'] === 'owner' || candidate['createdByType'] === 'agent'
      ? candidate['createdByType']
      : createdBy === 'owner'
        ? 'owner'
        : null;
  const createdByName = optionalString(candidate['createdByName']) ? candidate['createdByName'] : null;
  const rawSource = candidate['source'];
  let source: ProjectView['source'] = null;
  if (rawSource !== undefined && rawSource !== null) {
    if (typeof rawSource !== 'object' || Array.isArray(rawSource)) {
      throw new Error('The stored create result does not match the project shape.');
    }
    const sourceCandidate = rawSource as Record<string, unknown>;
    if (typeof sourceCandidate['id'] !== 'string' || typeof sourceCandidate['name'] !== 'string') {
      throw new Error('The stored create result does not match the project shape.');
    }
    source = { id: sourceCandidate['id'], name: sourceCandidate['name'] };
  }

  return {
    id,
    name,
    status,
    description,
    currentState,
    createdAt,
    createdBy,
    createdByType,
    createdByName,
    source,
  };
}

/**
 * The immutable create effect stored with one command.
 *
 * Older snapshots have no step summary: a create always starts with an empty
 * plan, so the missing summary is the empty one rather than a later card read.
 * Older snapshots also have no link list, which is the same immutable fact: that
 * create stored no links, whatever the section holds now. A snapshot written
 * before plans and initial steps existed has no plan and no step list either,
 * which describes exactly that create: a card with no plan and no steps.
 *
 * The history entry ids follow the same rule: a snapshot written before the
 * create carried history has no key, and the replay keeps that absence instead of
 * answering an empty list the earlier answer never contained.
 */
function storedCreateEffect(snapshot: string): StoredCreateSnapshot {
  const stored = readSnapshot(snapshot);
  const parsed: unknown = JSON.parse(snapshot);
  const rawSteps =
    typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)['steps']
      : undefined;
  const links = storedCreateLinks(parsed);
  const plan = storedCreatePlan(parsed);
  const stepList = storedCreateStepList(parsed);
  const historyEntryIds = storedCreateHistoryEntryIds(parsed);
  const technologies = storedCreateTechnologies(parsed);
  const historyPart = {
    ...(historyEntryIds === undefined ? {} : { historyEntryIds }),
    ...(technologies === undefined ? {} : { technologies }),
  };
  if (rawSteps === undefined) {
    return { ...stored, plan, links, steps: emptyStepSummary(), stepList, ...historyPart };
  }
  if (typeof rawSteps !== 'object' || rawSteps === null || Array.isArray(rawSteps)) {
    throw new Error('The stored create result does not match the project shape.');
  }
  const steps = rawSteps as Record<string, unknown>;
  const nextStep = steps['nextStep'];
  if (
    typeof steps['total'] !== 'number' ||
    typeof steps['done'] !== 'number' ||
    (nextStep !== null &&
      (typeof nextStep !== 'object' ||
        nextStep === null ||
        typeof (nextStep as Record<string, unknown>)['id'] !== 'string' ||
        typeof (nextStep as Record<string, unknown>)['text'] !== 'string'))
  ) {
    throw new Error('The stored create result does not match the project shape.');
  }
  return {
    ...stored,
    plan,
    links,
    steps: {
      total: steps['total'],
      done: steps['done'],
      nextStep:
        nextStep === null
          ? null
          : {
              id: (nextStep as Record<string, unknown>)['id'] as string,
              text: (nextStep as Record<string, unknown>)['text'] as string,
            },
    },
    stepList,
    ...historyPart,
  };
}

/**
 * The history entry ids one stored create wrote, in the order it wrote them.
 *
 * `undefined` means the snapshot has no key at all: it was written before the
 * create carried history, so the replay must keep that absence rather than invent
 * an empty list. A key that is present must be a list of non-empty ids; a list is
 * kept exactly as stored, including an empty one, because that is what the create
 * answered.
 */
function storedCreateHistoryEntryIds(parsed: unknown): readonly string[] | undefined {
  const raw =
    typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)['historyEntryIds']
      : undefined;
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw) || !raw.every((id) => typeof id === 'string' && id.length > 0)) {
    throw new Error('The stored create result does not match the project shape.');
  }
  return raw as string[];
}

/**
 * The plan one stored create wrote.
 *
 * A snapshot written before the plan existed has no key, which is read as the
 * `null` plan that create stored. A key of the wrong shape is a register this
 * module did not write, and that fails instead of answering an invented plan.
 */
function storedCreatePlan(parsed: unknown): string | null {
  const raw =
    typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)['plan']
      : undefined;
  if (raw === undefined || raw === null) {
    return null;
  }
  if (typeof raw !== 'string') {
    throw new Error('The stored create result does not match the project shape.');
  }
  return raw;
}

/**
 * The milestones one stored create wrote, in the order it wrote them.
 *
 * A snapshot written before initial steps existed has no key, which is read as
 * the empty list that create stored. A key of the wrong shape, or an entry this
 * build cannot read, is a register this module did not write and fails instead
 * of answering an invented step list.
 */
function storedCreateStepList(parsed: unknown): readonly ProjectStepSnapshot[] {
  const raw =
    typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)['stepList']
      : undefined;
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new Error('The stored create result does not match the project shape.');
  }
  return raw.map((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error('The stored create result does not match the project shape.');
    }
    const step = entry as Record<string, unknown>;
    if (
      typeof step['id'] !== 'string' ||
      typeof step['text'] !== 'string' ||
      (step['state'] !== 'open' && step['state'] !== 'done')
    ) {
      throw new Error('The stored create result does not match the project shape.');
    }
    return { id: step['id'], text: step['text'], state: step['state'] };
  });
}

/** The technologies one stored create named, or `undefined` when it named none. */
function storedCreateTechnologies(parsed: unknown): readonly string[] | undefined {
  const stored = isPlainObject(parsed) ? parsed['technologies'] : undefined;
  if (stored === undefined) {
    return undefined;
  }
  if (!isTechnologyList(stored)) {
    throw new Error('The stored create result carries technologies of the wrong shape.');
  }
  return stored;
}

/**
 * The original links one stored create wrote.
 *
 * A snapshot written before the link list existed has no key, which is read as
 * the empty list that create stored. A key of the wrong shape is a register this
 * module did not write, and that fails instead of answering an invented list.
 */
function storedCreateLinks(parsed: unknown): readonly ProjectLink[] {
  const raw =
    typeof parsed === 'object' && parsed !== null
      ? (parsed as Record<string, unknown>)['links']
      : undefined;
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw) || !raw.every(isLink)) {
    throw new Error('The stored create result does not match the project shape.');
  }
  return raw.map((link) => ({ label: link.label, url: link.url }));
}

/** The stored result of one field command: what it wrote and the version it produced. */
interface StoredFieldResult {
  readonly projectId: string;
  readonly field: ProjectField;
  readonly value: ProjectFieldValue;
  readonly version: ProjectFieldVersion;
}

/**
 * Reads back the result stored with a field command.
 *
 * Like the create snapshot, a shape that does not match means the register was
 * changed outside this code, and that must fail instead of answering success.
 */
function readFieldSnapshot(snapshot: string): StoredFieldResult {
  const parsed: unknown = JSON.parse(snapshot);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('The stored field result is not an object.');
  }

  const candidate = parsed as Record<string, unknown>;
  const projectId = candidate['projectId'];
  const field = candidate['field'];
  const value = candidate['value'];
  const version = candidate['version'];
  if (typeof projectId !== 'string' || !isField(field) || !isFieldVersion(version)) {
    throw new Error('The stored field result does not match the field shape.');
  }
  if (!isStoredValue(field, value)) {
    throw new Error('The stored field result carries a value of the wrong shape.');
  }

  if (field === 'details') {
    // A result stored before technologies existed has no list to repeat.
    const details = value as ProjectDetails;
    return {
      projectId,
      field,
      value: { text: details.text, links: details.links, technologies: details.technologies ?? [] },
      version,
    };
  }

  return { projectId, field, value, version };
}

function isField(value: unknown): value is ProjectField {
  return typeof value === 'string' && (PROJECT_FIELDS as readonly string[]).includes(value);
}

function isStoredValue(field: ProjectField, value: unknown): value is ProjectFieldValue {
  if (field === 'status') {
    return isProjectStatus(value);
  }
  if (field === 'details') {
    if (typeof value !== 'object' || value === null) {
      return false;
    }
    const candidate = value as Record<string, unknown>;
    return (
      optionalString(candidate['text']) &&
      Array.isArray(candidate['links']) &&
      candidate['links'].every(isLink) &&
      (candidate['technologies'] === undefined || isTechnologyList(candidate['technologies']))
    );
  }
  if (field === 'name') {
    return typeof value === 'string';
  }
  return optionalString(value);
}

/** Whether a stored value is one complete "Technologie i szczegóły" section. */
function isDetailsValue(value: unknown): value is ProjectDetails {
  return isStoredValue('details', value);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The name stored on one side of a project change, or `undefined` when unreadable. */
function readNamePayload(raw: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainObject(parsed) || typeof parsed['name'] !== 'string') {
      return undefined;
    }
    return parsed['name'];
  } catch {
    return undefined;
  }
}

function isStepViewSnapshot(value: unknown): value is StoredProjectStepView {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value['id'] === 'string' &&
    value['id'].length > 0 &&
    typeof value['text'] === 'string' &&
    (value['state'] === 'open' || value['state'] === 'done') &&
    typeof value['version'] === 'number' &&
    typeof value['createdAt'] === 'string' &&
    typeof value['createdBy'] === 'string'
  );
}

function isStepOrderSnapshot(value: unknown): value is ProjectStepVersion {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value['version'] === 'number' &&
    Number.isSafeInteger(value['version']) &&
    value['version'] >= 0 &&
    optionalString(value['updatedAt']) &&
    optionalString(value['updatedBy'])
  );
}

function isStepSummarySnapshot(value: unknown): value is ProjectStepSummary {
  if (!isPlainObject(value)) {
    return false;
  }
  const next = value['nextStep'];
  return (
    typeof value['total'] === 'number' &&
    typeof value['done'] === 'number' &&
    (next === null ||
      (isPlainObject(next) && typeof next['id'] === 'string' && typeof next['text'] === 'string'))
  );
}

/**
 * Reads back the result stored with a context-update command.
 *
 * A shape that does not match means the register cannot answer this command,
 * and that must fail instead of reconstructing a success from the card as it
 * stands now. Older field snapshots keep their own reader.
 */
function readContextSnapshot(snapshot: string): ContextUpdateEffect {
  const parsed: unknown = JSON.parse(snapshot);
  if (!isPlainObject(parsed) || typeof parsed['projectId'] !== 'string') {
    throw new Error('The stored context result is not an object.');
  }
  const effect: {
    projectId: string;
    description?: { value: string | null; version: ProjectFieldVersion };
    technologies?: { value: readonly string[]; version: ProjectFieldVersion };
    plan?: { value: string | null; version: ProjectFieldVersion };
    appendedSteps?: ProjectStepView[];
    stepOrder?: ProjectStepVersion;
    steps?: ProjectStepSummary;
  } = { projectId: parsed['projectId'] };

  if (parsed['description'] !== undefined) {
    const part = parsed['description'];
    if (!isPlainObject(part) || !optionalString(part['value']) || !isFieldVersion(part['version'])) {
      throw new Error('The stored context result carries a description of the wrong shape.');
    }
    effect.description = { value: part['value'] as string | null, version: part['version'] };
  }
  if (parsed['technologies'] !== undefined) {
    const part = parsed['technologies'];
    if (!isPlainObject(part) || !isTechnologyList(part['value']) || !isFieldVersion(part['version'])) {
      throw new Error('The stored context result carries technologies of the wrong shape.');
    }
    effect.technologies = { value: part['value'], version: part['version'] };
  }
  if (parsed['plan'] !== undefined) {
    const part = parsed['plan'];
    if (!isPlainObject(part) || !optionalString(part['value']) || !isFieldVersion(part['version'])) {
      throw new Error('The stored context result carries a plan of the wrong shape.');
    }
    effect.plan = { value: part['value'] as string | null, version: part['version'] };
  }
  if (parsed['appendedSteps'] !== undefined) {
    const steps = parsed['appendedSteps'];
    if (!Array.isArray(steps) || !steps.every(isStepViewSnapshot)) {
      throw new Error('The stored context result carries steps of the wrong shape.');
    }
    effect.appendedSteps = steps.map(restoreStepView);
  }
  if (parsed['stepOrder'] !== undefined) {
    if (!isStepOrderSnapshot(parsed['stepOrder'])) {
      throw new Error('The stored context result carries an order version of the wrong shape.');
    }
    effect.stepOrder = parsed['stepOrder'];
  }
  if (parsed['steps'] !== undefined) {
    if (!isStepSummarySnapshot(parsed['steps'])) {
      throw new Error('The stored context result carries a summary of the wrong shape.');
    }
    effect.steps = parsed['steps'];
  }
  return effect;
}

/** The stored details section of one row with its links. */
function detailsOf(row: ProjectRow, links: readonly ProjectLink[]): ProjectDetails {
  return {
    text: row.details_text,
    links: [...links],
    technologies: parseTechnologies(row.technologies),
  };
}

/** The current value of one field, in the shape the field writes. */
function fieldValueOf(row: ProjectRow, field: ProjectField, links: readonly ProjectLink[]): ProjectFieldValue {
  switch (field) {
    case 'name':
      return row.name;
    case 'status':
      return row.status as ProjectView['status'];
    case 'description':
      return row.description;
    case 'currentState':
      return row.current_state;
    case 'plan':
      return row.plan;
    case 'details':
      return detailsOf(row, links);
  }
}

/** The stored domain value of one card field, in the log's own payload. */
function fieldLogValue(state: ProjectLogState, field: ProjectField): string | null {
  switch (field) {
    case 'name':
      return state.name;
    case 'status':
      return state.status;
    case 'description':
      return state.description;
    case 'currentState':
      return state.currentState;
    case 'plan':
      return state.plan;
    case 'details':
      return state.details;
  }
}

/**
 * The value one command writes, in the shape stored for the field.
 *
 * A details command that does not name technologies keeps the stored list.
 */
function commandValueOf(command: ProjectFieldCommand, row: ProjectRow): ProjectFieldValue {
  switch (command.field) {
    case 'name':
      return command.name;
    case 'status':
      return command.status;
    case 'details':
      return {
        text: command.details.text,
        links: command.details.links,
        technologies: command.details.technologies ?? parseTechnologies(row.technologies),
      };
    default:
      return command.text;
  }
}

/**
 * Reads and writes project records.
 *
 * Reads only ever select; every write that belongs to one command — the project
 * row and its idempotency record — happens in a single immediate transaction.
 */
export class ProjectRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  /**
   * Every project, in the documented order, with the fields the card exposes and
   * the newest confirmed change of each.
   *
   * The previous fields keep their names, order and null rules, so every reader of
   * the list contract keeps working; the change is read once for the whole
   * registry rather than once per row, so a large registry still costs a small,
   * fixed number of reads.
   *
   * The latest changed project comes first. The dashboard, the list and the tasks
   * all take this order, so none of them sorts on its own.
   */
  listProjects(): ProjectSummaryView[] {
    const rows = this.database.prepare(SELECT_PROJECTS_SQL).all() as ProjectRow[];
    const steps = readStepSummaries(this.database);
    const changes = readProjectChanges(this.database);
    return rows
      .map((row) => ({
        ...toProjectView(row, steps.get(row.id) ?? emptyStepSummary()),
        lastChange: changes.get(row.id) ?? null,
      }))
      .sort(compareByLastChange);
  }

  /**
   * The S-001 projection: the registry size, the active projects and the last five
   * distinct changes, all from one read of the same data the list and the card use.
   *
   * The active section keeps the list order, so a card sits where the list
   * would show it. The activity section is ordered by the stored change time, most
   * recent first, with the documented tie order, and only projects that have a
   * stored change with a time appear; a project without one stays in the registry
   * and, when active, in the active section.
   */
  readDashboard(activityLimit: number): ProjectDashboardView {
    const summaries = this.listProjects();
    const activity: ProjectActivityItem[] = [];
    for (const project of summaries) {
      if (project.lastChange === null) {
        continue;
      }
      activity.push({
        projectId: project.id,
        projectName: project.name,
        projectStatus: project.status,
        change: project.lastChange,
      });
    }
    activity.sort(compareActivityItems);

    return {
      registryCount: summaries.length,
      active: summaries.filter((project) => project.status === 'active'),
      activity: activity.slice(0, Math.max(0, activityLimit)),
    };
  }

  /** Every project with its steps as tasks, from a fixed number of reads. */
  readTasks(): ProjectTasksView {
    return buildProjectTasks(this.listProjects(), readStepsByProject(this.database));
  }

  /**
   * Reads one project by the exact stored id.
   *
   * The id is treated as an opaque string, so a project created before the UUID
   * convention is still found by the identifier it already had.
   */
  findProject(id: string): ProjectView | undefined {
    const row = this.database.prepare(SELECT_PROJECT_BY_ID_SQL).get(id) as ProjectRow | undefined;
    return row === undefined ? undefined : toProjectView(row, readStepSummary(this.database, id));
  }

  /**
   * Finds projects whose name contains the given fragment, across every status.
   *
   * The read selects only the three fields a match carries, so a search over a
   * large registry never loads a card per candidate, and the rows keep the
   * registry order the list and the card use. The matching rule itself — case
   * folding with Polish letters, the bound and the limit — lives in
   * {@link matchProjects}; the panel's list folds the same way over the names it
   * already holds, so both channels find a project by the same fragment.
   */
  searchProjects(fragment: string, limit?: number): ProjectSearchResult {
    const rows = this.database.prepare(SELECT_SEARCHABLE_PROJECTS_SQL).all() as SearchableProject[];
    return matchProjects(rows, fragment, limit);
  }

  /**
   * Finds unique cards whose link labelled exactly `Repozytorium` matches one
   * canonical repository key computed from the original query address.
   *
   * The whole registry is compared before the limit. A stored link that cannot
   * be canonicalized is skipped. Description text and other labels are ignored.
   * The published HTTPS form is not parsed again, because that would drop a
   * non-default source port 443.
   */
  searchProjectsByRepository(wanted: CanonicalRepository, limit?: number): ProjectSearchResult {
    const bound = Number.isSafeInteger(limit) ? Math.max(0, limit ?? PROJECT_SEARCH_LIMIT) : PROJECT_SEARCH_LIMIT;
    const rows = this.database.prepare(SELECT_REPOSITORY_LINKS_SQL).all('Repozytorium') as RepositoryLinkRow[];
    const matched: SearchableProject[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (seen.has(row.id)) {
        continue;
      }
      const stored = readRepositoryUrl(row.url);
      if (stored === undefined || stored.key !== wanted.key) {
        continue;
      }
      seen.add(row.id);
      matched.push({ id: row.id, name: row.name, status: row.status });
    }
    return {
      matches: matched.slice(0, bound),
      totalMatches: matched.length,
      truncated: matched.length > bound,
    };
  }

  /**
   * Reads one card: the list fields, the editable context, the version of every
   * field and the steps in their confirmed order, so one read opens any editor
   * and lists the steps without a second call.
   *
   * A field a field command never wrote answers version `0` with no author and
   * no time, which is the same initial state the migration stores for projects
   * that existed before this version.
   */
  findCard(id: string): ProjectCardView | undefined {
    const row = this.database.prepare(SELECT_PROJECT_BY_ID_SQL).get(id) as ProjectRow | undefined;
    if (row === undefined) {
      return undefined;
    }

    const links = this.database.prepare(SELECT_LINKS_SQL).all(id) as LinkRow[];
    const versions = this.readVersions(id);
    const stepList = readSteps(this.database, id);

    return {
      ...toProjectView(row, stepList.length === 0 ? emptyStepSummary() : summarizeSteps(stepList)),
      plan: row.plan,
      details: detailsOf(row, links),
      versions,
      stepList,
      stepOrder: readStepVersion(this.database, id),
      history: readHistory(this.database, id),
      deletedHistoryEntryIds: readDeletedHistoryEntryIds(this.database, id),
    };
  }

  /**
   * Reads one card and, when a name is presented, how that name relates to it.
   *
   * The card and the retained name-change evidence are read in one SQLite
   * snapshot. The current name wins. A previous name is confirmed only by a
   * real name change of this project element inside the retention window.
   * Damaged JSON and missing evidence leave the name unknown. The log itself
   * is never returned.
   */
  findCardWithNameMatch(
    id: string,
    projectName: string,
    nowMs: number,
  ): { readonly card: ProjectCardView; readonly nameMatch: ProjectNameMatch } | undefined {
    const read = this.database.transaction(() => {
      const card = this.findCard(id);
      if (card === undefined) {
        return undefined;
      }
      if (card.name === projectName) {
        return { card, nameMatch: 'current' as const };
      }
      return {
        card,
        nameMatch: this.hasPreviousName(id, projectName, nowMs) ? ('previous' as const) : ('unknown' as const),
      };
    });
    return read();
  }

  private hasPreviousName(projectId: string, projectName: string, nowMs: number): boolean {
    const fromMs = nowMs - CHANGE_LOG_RETENTION_MS;
    const rows = this.database
      .prepare(SELECT_NAME_CHANGE_EVIDENCE_SQL)
      .all(projectId, 'project', projectId, fromMs, nowMs) as NameChangeRow[];
    for (const row of rows) {
      if (row.before_json === null || row.after_json === null) {
        continue;
      }
      const before = readNamePayload(row.before_json);
      const after = readNamePayload(row.after_json);
      if (before === undefined || after === undefined) {
        continue;
      }
      if (before === projectName && after !== projectName) {
        return true;
      }
    }
    return false;
  }

  /**
   * Creates a project once per idempotency key.
   *
   * The command lookup, the project insert, its field versions and the command
   * insert run inside one write-locked transaction, so a concurrent or repeated
   * retry either sees the stored command or waits for it instead of creating a
   * second project. A failure anywhere in the transaction rolls back both rows
   * and leaves the key unused.
   */
  /** The stored fingerprint of one create command, or `undefined` when the key is unused. */
  findCreateCommand(
    ownerId: string,
    idempotencyKey: string,
  ):
    | {
        readonly fingerprint: string;
        readonly projectId: string;
        readonly snapshot: StoredCreateSnapshot;
      }
    | undefined {
    const existing = this.database
      .prepare(SELECT_CREATE_COMMAND_SQL)
      .get(ownerId, CREATE_PROJECT_OPERATION, idempotencyKey) as CreateCommandRow | undefined;
    if (existing === undefined) {
      return undefined;
    }
    return {
      fingerprint: existing.request_fingerprint,
      projectId: existing.project_id,
      snapshot: storedCreateEffect(existing.result_snapshot),
    };
  }

  createProject(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    input: CreateProjectInput,
    nowMs: number,
    options?: CreateProjectRecordOptions,
  ): CreateProjectOutcome {
    const create = this.database.transaction((): CreateProjectOutcome =>
      this.createProjectInTransaction(ownerId, idempotencyKey, fingerprint, input, nowMs, options),
    );

    return create.immediate();
  }

  /**
   * The create write itself, for a caller that already holds the transaction.
   *
   * MCP create uses this so the card, the author, the source reference, the
   * confirmation and the replay register commit together.
   */
  createProjectInTransaction(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    input: CreateProjectInput,
    nowMs: number,
    options?: CreateProjectRecordOptions,
  ): CreateProjectOutcome {
    const existing = this.database
      .prepare(SELECT_CREATE_COMMAND_SQL)
      .get(ownerId, CREATE_PROJECT_OPERATION, idempotencyKey) as
      | CreateCommandRow
      | undefined;

    if (existing !== undefined) {
      if (existing.request_fingerprint !== fingerprint) {
        return { result: 'conflict' };
      }
      const stored = readSnapshot(existing.result_snapshot);
      // Owner HTTP replay keeps the earlier representation: stored create fields
      // plus the current step summary. MCP replay reads the immutable snapshot
      // separately and does not use this overlay.
      return {
        result: 'replayed',
        project: {
          ...stored,
          steps: readStepSummary(this.database, stored.id),
        },
      };
    }

    const author = options?.author;
    const sourceProjectId = options?.sourceProjectId ?? null;
    if (sourceProjectId !== null && this.findProject(sourceProjectId) === undefined) {
      throw new Error('The source project disappeared inside the create transaction.');
    }

    const id = randomUUID();
    const createdAt = new Date(nowMs).toISOString();
    const createdBy = author?.id ?? ownerId;
    const createdByType: ProjectView['createdByType'] =
      author?.type ?? (createdBy === 'owner' ? 'owner' : null);
    const createdByName = author?.type === 'agent' ? author.name : null;
    const source =
      sourceProjectId === null
        ? null
        : { id: sourceProjectId, name: this.findProject(sourceProjectId)?.name ?? '' };
    const links = options?.links ?? [];
    const technologies = options?.technologies;
    const plan = options?.plan ?? null;
    const initialSteps = options?.steps ?? [];
    const initialHistory = options?.history ?? [];
    const project: Omit<ProjectView, 'steps'> = {
      id,
      name: input.name,
      status: input.status,
      description: input.description,
      currentState: input.currentState,
      createdAt,
      createdBy,
      createdByType,
      createdByName,
      source,
    };

    this.database
      .prepare(INSERT_PROJECT_SQL)
      .run(
        id,
        project.name,
        project.status,
        project.description,
        project.currentState,
        plan,
        null,
        serializeTechnologies(technologies ?? []),
        project.createdAt,
        project.createdBy,
        project.createdByType,
        project.createdByName,
        sourceProjectId,
      );
    this.insertInitialVersions(id);
    // The initial links belong to the card from its first version, so they are
    // written here rather than as a later field command: the section stays at
    // version 0 and the stored create author and time describe it.
    this.insertLinks(id, links);
    // The initial milestones are part of the same accepted create: each one gets
    // its own stable id and position, starts at version 0 and names the stored
    // creation author and time. A done milestone also records that author and
    // time as the confirmed execution the owner accepted with the card.
    const stepList = insertInitialSteps(this.database, id, initialSteps, createdAt, author, ownerId);
    // The initial history belongs to the same accepted create: each event becomes
    // its own entry with its own id, the stored creation author and time and, when
    // the proposal named one, its own event date. Nothing is merged or reordered.
    const historyEntryIds = insertInitialHistory(
      this.database,
      id,
      initialHistory,
      createdAt,
      author,
      ownerId,
    );
    // A new project's order starts at version 0, which is the same stored state
    // the migration writes for every project that existed before it.
    initializeStepOrder(this.database, id);
    this.logCreatedProject(
      id,
      nowMs,
      author === undefined ? panelChangeActor(ownerId) : changeActorOf(author),
      stepList.map((step) => step.id),
      historyEntryIds,
    );
    const summary = stepList.length === 0 ? emptyStepSummary() : summarizeSteps(stepList);
    this.database
      .prepare(INSERT_CREATE_COMMAND_SQL)
      .run(
        ownerId,
        CREATE_PROJECT_OPERATION,
        idempotencyKey,
        fingerprint,
        id,
        JSON.stringify({ ...project, plan, links, technologies, steps: summary, stepList, historyEntryIds }),
        createdAt,
      );

    return { result: 'created', project: { ...project, steps: summary } };
  }

  /**
   * Applies one field or status command once per key.
   *
   * The whole decision runs inside one write-locked transaction: a replay is
   * answered from the stored result; a key already used for a different command
   * is refused; a draft based on an older version of that one field is answered
   * with the server's current value instead of being written; and only a current
   * draft writes the value, the next version and the stored result. Because the
   * write, the version bump and the register row share the transaction, a failed
   * or conflicting attempt leaves no value, no version and no success record
   * behind.
   */
  /** The stored fingerprint of one field command, or `undefined` when the key is unused. */
  findFieldCommand(
    ownerId: string,
    operation: string,
    idempotencyKey: string,
  ): { readonly fingerprint: string } | undefined {
    const existing = this.database
      .prepare(SELECT_FIELD_COMMAND_SQL)
      .get(ownerId, operation, idempotencyKey) as FieldCommandRow | undefined;
    return existing === undefined ? undefined : { fingerprint: existing.request_fingerprint };
  }

  applyFieldCommand(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    command: ProjectFieldCommand,
    nowMs: number,
    actor?: HistoryActor,
  ): FieldCommandOutcome {
    const operation = fieldCommandOperation(command.field);
    const writer: HistoryActor = actor ?? { type: 'owner', id: ownerId, name: null, source: 'panel' };

    const apply = this.database.transaction((): FieldCommandOutcome => {
      const existing = this.database
        .prepare(SELECT_FIELD_COMMAND_SQL)
        .get(ownerId, operation, idempotencyKey) as FieldCommandRow | undefined;

      if (existing !== undefined) {
        if (existing.request_fingerprint !== fingerprint) {
          return { result: 'idempotency_conflict' };
        }
        // The fingerprint names the project, so a replay always belongs to the
        // project that was asked for; the card is read fresh for it.
        const stored = readFieldSnapshot(existing.result_snapshot);
        const card = this.findCard(stored.projectId);
        if (card === undefined) {
          return { result: 'not_found' };
        }
        return {
          result: 'replayed',
          card,
          field: stored.field,
          value: stored.value,
          version: stored.version,
        };
      }

      const row = this.database.prepare(SELECT_PROJECT_BY_ID_SQL).get(projectId) as
        | ProjectRow
        | undefined;
      if (row === undefined) {
        return { result: 'not_found' };
      }

      const links = this.database.prepare(SELECT_LINKS_SQL).all(projectId) as LinkRow[];
      const versions = this.readVersions(projectId);
      const current = versions[command.field];

      if (current.version !== command.expectedVersion) {
        return {
          result: 'version_conflict',
          field: command.field,
          expectedVersion: command.expectedVersion,
          current: { value: fieldValueOf(row, command.field, links), version: current },
        };
      }

      const value = commandValueOf(command, row);
      const updatedAt = new Date(nowMs).toISOString();
      const version: ProjectFieldVersion = {
        version: current.version + 1,
        updatedAt,
        updatedBy: writer.id,
        updatedByType: writer.type,
        updatedByName: writer.name,
      };
      const beforeState = readProjectLogState(this.database, projectId);
      const beforeLinks = command.field === 'details' ? readLinkLogStates(this.database, projectId) : [];

      this.writeFieldValue(projectId, command, value);
      this.database
        .prepare(INSERT_FIELD_VERSION_SQL)
        .run(
          projectId,
          FIELD_STORAGE_NAMES[command.field],
          version.version,
          version.updatedAt,
          version.updatedBy,
          version.updatedByType,
          version.updatedByName,
        );
      this.database
        .prepare(INSERT_FIELD_COMMAND_SQL)
        .run(
          ownerId,
          operation,
          idempotencyKey,
          projectId,
          fingerprint,
          JSON.stringify({ projectId, field: command.field, value, version }),
          updatedAt,
        );

      const afterState = readProjectLogState(this.database, projectId);
      if (beforeState === undefined || afterState === undefined) {
        throw new Error('The project disappeared inside its own write transaction.');
      }
      const logCommand: ChangeLogCommand = {
        projectId,
        recordedAtMs: nowMs,
        actor: changeActorOf(writer),
        operation,
      };
      if (command.field === 'details') {
        logUpdate(
          this.database,
          logCommand,
          'project',
          projectId,
          { details: beforeState.details, technologies: beforeState.technologies },
          { details: afterState.details, technologies: afterState.technologies },
        );
        logLinkListReplacement(
          this.database,
          logCommand,
          beforeLinks,
          readLinkLogStates(this.database, projectId),
        );
      } else {
        logUpdate(
          this.database,
          logCommand,
          'project',
          projectId,
          { [command.field]: fieldLogValue(beforeState, command.field) },
          { [command.field]: fieldLogValue(afterState, command.field) },
        );
      }

      const card = this.findCard(projectId);
      if (card === undefined) {
        throw new Error('The project disappeared inside its own write transaction.');
      }

      return { result: 'applied', card, field: command.field, value, version };
    });

    return apply.immediate();
  }

  /** The stored fingerprint of one context-update command, or `undefined` when the key is unused. */
  findContextCommand(
    ownerId: string,
    idempotencyKey: string,
  ): { readonly fingerprint: string } | undefined {
    const existing = this.database
      .prepare(SELECT_FIELD_COMMAND_SQL)
      .get(ownerId, UPDATE_PROJECT_CONTEXT_OPERATION, idempotencyKey) as FieldCommandRow | undefined;
    return existing === undefined ? undefined : { fingerprint: existing.request_fingerprint };
  }

  /**
   * Applies one accepted context update once per key.
   *
   * Description, plan and appended milestones share one transaction with the
   * stored effect. A stale version of any named part, a duplicate milestone or
   * a proposal that would change nothing writes nothing. A replay answers the
   * stored effect, never a later edit of the same card.
   */
  applyContextCommand(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    command: UpdateProjectContextCommand,
    nowMs: number,
    actor?: HistoryActor,
  ): ContextUpdateOutcome {
    const writer: HistoryActor = actor ?? { type: 'owner', id: ownerId, name: null, source: 'panel' };

    const apply = this.database.transaction((): ContextUpdateOutcome => {
      const existing = this.database
        .prepare(SELECT_FIELD_COMMAND_SQL)
        .get(ownerId, UPDATE_PROJECT_CONTEXT_OPERATION, idempotencyKey) as FieldCommandRow | undefined;

      if (existing !== undefined) {
        if (existing.request_fingerprint !== fingerprint) {
          return { result: 'idempotency_conflict' };
        }
        let stored: ContextUpdateEffect;
        try {
          stored = readContextSnapshot(existing.result_snapshot);
        } catch {
          return { result: 'unreadable_register' };
        }
        const card = this.findCard(stored.projectId);
        if (card === undefined) {
          return { result: 'not_found' };
        }
        return { result: 'replayed', card, effect: stored };
      }

      const card = this.findCard(projectId);
      if (card === undefined) {
        return { result: 'not_found' };
      }

      const stale = contextVersionConflict(card, command);
      if (stale !== undefined) {
        return { result: 'version_conflict', current: stale };
      }

      if (command.appendSteps !== undefined) {
        const conflicts = findStepConflicts(card.stepList, command.appendSteps.steps);
        if (conflicts.length > 0) {
          return { result: 'step_conflict', conflicts, stepList: card.stepList };
        }
      }

      if (contextProposalHasNoChange(card, command)) {
        return { result: 'no_change', card };
      }

      const updatedAt = new Date(nowMs).toISOString();
      const beforeState = {
        description: card.description,
        plan: card.plan,
        technologies: card.details.technologies,
      };
      const effect: {
        projectId: string;
        description?: { value: string | null; version: ProjectFieldVersion };
        technologies?: { value: readonly string[]; version: ProjectFieldVersion };
        plan?: { value: string | null; version: ProjectFieldVersion };
        appendedSteps?: readonly ProjectStepView[];
        stepOrder?: ProjectStepVersion;
        steps?: ProjectStepSummary;
      } = { projectId };

      if (textPartChanges(card.description, command.description) && command.description !== undefined) {
        const current = card.versions.description;
        const version: ProjectFieldVersion = {
          version: current.version + 1,
          updatedAt,
          updatedBy: writer.id,
          updatedByType: writer.type,
          updatedByName: writer.name,
        };
        this.writeFieldValue(
          projectId,
          { field: 'description', expectedVersion: command.description.expectedVersion, text: command.description.value },
          command.description.value,
        );
        this.database
          .prepare(INSERT_FIELD_VERSION_SQL)
          .run(
            projectId,
            FIELD_STORAGE_NAMES.description,
            version.version,
            version.updatedAt,
            version.updatedBy,
            version.updatedByType,
            version.updatedByName,
          );
        effect.description = { value: command.description.value, version };
      }

      if (command.technologies !== undefined && technologiesChange(card, command)) {
        // Only the list changes: the text and the links of the section stay as
        // they are, while the shared section version moves by one.
        const version: ProjectFieldVersion = {
          version: card.versions.details.version + 1,
          updatedAt,
          updatedBy: writer.id,
          updatedByType: writer.type,
          updatedByName: writer.name,
        };
        this.database
          .prepare('UPDATE projects SET technologies = ? WHERE id = ?')
          .run(serializeTechnologies(command.technologies.value), projectId);
        this.database
          .prepare(INSERT_FIELD_VERSION_SQL)
          .run(
            projectId,
            FIELD_STORAGE_NAMES.details,
            version.version,
            version.updatedAt,
            version.updatedBy,
            version.updatedByType,
            version.updatedByName,
          );
        effect.technologies = { value: command.technologies.value, version };
      }

      if (textPartChanges(card.plan, command.plan) && command.plan !== undefined) {
        const current = card.versions.plan;
        const version: ProjectFieldVersion = {
          version: current.version + 1,
          updatedAt,
          updatedBy: writer.id,
          updatedByType: writer.type,
          updatedByName: writer.name,
        };
        this.writeFieldValue(
          projectId,
          { field: 'plan', expectedVersion: command.plan.expectedVersion, text: command.plan.value },
          command.plan.value,
        );
        this.database
          .prepare(INSERT_FIELD_VERSION_SQL)
          .run(
            projectId,
            FIELD_STORAGE_NAMES.plan,
            version.version,
            version.updatedAt,
            version.updatedBy,
            version.updatedByType,
            version.updatedByName,
          );
        effect.plan = { value: command.plan.value, version };
      }

      if (command.appendSteps !== undefined) {
        const appended = appendAcceptedSteps(
          this.database,
          projectId,
          command.appendSteps.steps,
          updatedAt,
          writer,
        );
        effect.appendedSteps = appended.appended;
        effect.stepOrder = appended.orderVersion;
      }

      const written = this.findCard(projectId);
      if (written === undefined) {
        throw new Error('The project disappeared inside its own write transaction.');
      }
      if (command.appendSteps !== undefined) {
        effect.steps = written.steps;
      }

      this.database
        .prepare(INSERT_FIELD_COMMAND_SQL)
        .run(
          ownerId,
          UPDATE_PROJECT_CONTEXT_OPERATION,
          idempotencyKey,
          projectId,
          fingerprint,
          JSON.stringify(effect),
          updatedAt,
        );

      const logCommand: ChangeLogCommand = {
        projectId,
        recordedAtMs: nowMs,
        actor: changeActorOf(writer),
        operation: UPDATE_PROJECT_CONTEXT_OPERATION,
      };
      logUpdate(
        this.database,
        logCommand,
        'project',
        projectId,
        beforeState,
        {
          description: written.description,
          plan: written.plan,
          technologies: written.details.technologies,
        },
      );
      if (effect.appendedSteps !== undefined) {
        for (const step of effect.appendedSteps) {
          const stored = readStepLogState(this.database, projectId, step.id);
          if (stored === undefined) {
            throw new Error('The appended step disappeared inside its own write transaction.');
          }
          logAddition(this.database, logCommand, 'step', step.id, stored);
        }
      }

      return { result: 'applied', card: written, effect };
    });

    return apply.immediate();
  }

  /** The stored fingerprint of one link command, or `undefined` when the key is unused. */
  findLinkCommand(
    ownerId: string,
    idempotencyKey: string,
  ): { readonly fingerprint: string } | undefined {
    const existing = this.database
      .prepare(SELECT_FIELD_COMMAND_SQL)
      .get(ownerId, LINK_COMMAND_OPERATION, idempotencyKey) as FieldCommandRow | undefined;
    return existing === undefined ? undefined : { fingerprint: existing.request_fingerprint };
  }

  /**
   * Applies one link command once per key, inside the section's own version.
   *
   * The list is read, the target and the new element are checked against it, the
   * ordered result is computed and the section is written as one `details` field
   * command: the text is kept, the list is replaced in order, the version moves
   * by one and the author and time are stored with it. The command register row
   * shares the transaction, so a failure anywhere leaves neither a changed list
   * nor a changed version behind.
   *
   * A stale version, a target that no longer holds that exact pair, a link the
   * list already holds, an address stored under another label and a reused key
   * all answer without writing anything. A replay answers the whole section the
   * register stored — text, links, version and author — so it never describes a
   * later edit of the same card.
   */
  applyLinkCommand(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    command: LinkCommand,
    nowMs: number,
    actor?: HistoryActor,
  ): LinkWriteOutcome {
    const writer: HistoryActor = actor ?? { type: 'owner', id: ownerId, name: null, source: 'panel' };

    const apply = this.database.transaction((): LinkWriteOutcome => {
      const existing = this.database
        .prepare(SELECT_FIELD_COMMAND_SQL)
        .get(ownerId, LINK_COMMAND_OPERATION, idempotencyKey) as FieldCommandRow | undefined;

      if (existing !== undefined) {
        if (existing.request_fingerprint !== fingerprint) {
          return { result: 'idempotency_conflict' };
        }
        let stored: StoredFieldResult;
        try {
          stored = readFieldSnapshot(existing.result_snapshot);
        } catch {
          // A register row this build cannot read is a failure, never a success
          // reconstructed from the card as it stands now.
          return { result: 'unreadable_register' };
        }
        if (stored.field !== 'details' || !isDetailsValue(stored.value)) {
          return { result: 'unreadable_register' };
        }
        const card = this.findCard(stored.projectId);
        if (card === undefined) {
          return { result: 'not_found' };
        }
        return { result: 'replayed', card, details: stored.value, version: stored.version };
      }

      const row = this.database.prepare(SELECT_PROJECT_BY_ID_SQL).get(projectId) as
        | ProjectRow
        | undefined;
      if (row === undefined) {
        return { result: 'not_found' };
      }

      const versions = this.readVersions(projectId);
      const current = versions.details;
      const links = this.database.prepare(SELECT_LINKS_SQL).all(projectId) as LinkRow[];
      if (current.version !== command.expectedVersion) {
        return {
          result: 'version_conflict',
          expectedVersion: command.expectedVersion,
          current: { value: detailsOf(row, links), version: current },
        };
      }

      const computed = computeLinkChange(links, command);
      if (computed.result === 'already_present') {
        return { result: 'already_present', links };
      }
      if (computed.result === 'url_conflict') {
        return { result: 'url_conflict', links, conflicts: computed.conflicts };
      }
      if (computed.result === 'target_mismatch') {
        return { result: 'target_mismatch', links };
      }

      const details = detailsOf(row, computed.links);
      const updatedAt = new Date(nowMs).toISOString();
      const version: ProjectFieldVersion = {
        version: current.version + 1,
        updatedAt,
        updatedBy: writer.id,
        updatedByType: writer.type,
        updatedByName: writer.name,
      };

      // The section's text stays exactly as it was: this command never writes it.
      this.insertLinks(projectId, computed.links);
      this.database
        .prepare(INSERT_FIELD_VERSION_SQL)
        .run(
          projectId,
          FIELD_STORAGE_NAMES.details,
          version.version,
          version.updatedAt,
          version.updatedBy,
          version.updatedByType,
          version.updatedByName,
        );
      this.database
        .prepare(INSERT_FIELD_COMMAND_SQL)
        .run(
          ownerId,
          LINK_COMMAND_OPERATION,
          idempotencyKey,
          projectId,
          fingerprint,
          JSON.stringify({ projectId, field: 'details', value: details, version }),
          updatedAt,
        );

      this.logLinkCommand(projectId, nowMs, changeActorOf(writer), command, links, computed.links);

      const card = this.findCard(projectId);
      if (card === undefined) {
        throw new Error('The project disappeared inside its own link transaction.');
      }
      return { result: 'applied', card, details, version };
    });

    return apply.immediate();
  }

  /**
   * Logs the card and the initial collections of one create, in input order.
   *
   * The card payload keeps the project's own fields and leaves links, steps and
   * history to their own addition rows.
   */
  private logCreatedProject(
    projectId: string,
    recordedAtMs: number,
    actor: ChangeLogCommand['actor'],
    stepIds: readonly string[],
    historyEntryIds: readonly string[],
  ): void {
    const stored = readProjectLogState(this.database, projectId);
    if (stored === undefined) {
      throw new Error('The project disappeared inside its own create transaction.');
    }
    const command: ChangeLogCommand = {
      projectId,
      recordedAtMs,
      actor,
      operation: CREATE_PROJECT_OPERATION,
    };
    logAddition(this.database, command, 'project', projectId, {
      name: stored.name,
      status: stored.status,
      description: stored.description,
      currentState: stored.currentState,
      plan: stored.plan,
      details: stored.details,
      technologies: stored.technologies,
      source: stored.source,
      createdAt: stored.createdAt,
    });
    readLinkLogStates(this.database, projectId).forEach((link, position) => {
      logAddition(this.database, command, 'link', String(position), link);
    });
    for (const stepId of stepIds) {
      const step = readStepLogState(this.database, projectId, stepId);
      if (step === undefined) {
        throw new Error('The initial step disappeared inside its own create transaction.');
      }
      logAddition(this.database, command, 'step', stepId, step);
    }
    for (const entryId of historyEntryIds) {
      const entry = readHistoryLogState(this.database, projectId, entryId);
      if (entry === undefined) {
        throw new Error('The initial history entry disappeared inside its own create transaction.');
      }
      logAddition(this.database, command, 'history', entryId, entry);
    }
  }

  /** Logs one link command against the actual target, not the shifted neighbours. */
  private logLinkCommand(
    projectId: string,
    recordedAtMs: number,
    actor: ChangeLogCommand['actor'],
    command: LinkCommand,
    before: readonly ProjectLink[],
    after: readonly ProjectLink[],
  ): void {
    const logCommand: ChangeLogCommand = {
      projectId,
      recordedAtMs,
      actor,
      operation: LINK_COMMAND_OPERATION,
    };
    if (command.action === 'add') {
      const added = after[after.length - 1];
      if (added === undefined) {
        throw new Error('The added link disappeared inside its own write transaction.');
      }
      logAddition(this.database, logCommand, 'link', String(after.length - 1), {
        label: added.label,
        url: added.url,
      });
      return;
    }
    const target = command.target;
    if (target === null) {
      throw new Error('The link command lost its target inside its own write transaction.');
    }
    const previous = before[target.position];
    if (previous === undefined) {
      throw new Error('The targeted link disappeared inside its own write transaction.');
    }
    if (command.action === 'remove') {
      logDeletion(this.database, logCommand, 'link', String(target.position), {
        label: previous.label,
        url: previous.url,
      });
      return;
    }
    const next = after[target.position];
    if (next === undefined) {
      throw new Error('The updated link disappeared inside its own write transaction.');
    }
    logUpdate(
      this.database,
      logCommand,
      'link',
      String(target.position),
      { label: previous.label, url: previous.url },
      { label: next.label, url: next.url },
    );
  }

  /** Replaces the ordered link list of one project, keeping the text untouched. */
  private insertLinks(projectId: string, links: readonly ProjectLink[]): void {
    this.database.prepare(DELETE_LINKS_SQL).run(projectId);
    const insert = this.database.prepare(INSERT_LINK_SQL);
    links.forEach((link, position) => {
      insert.run(projectId, position, link.label, link.url);
    });
  }

  /** Every field's version, with the initial state for the fields not stored yet. */
  private readVersions(projectId: string): ProjectFieldVersions {
    const rows = this.database.prepare(SELECT_FIELD_VERSIONS_SQL).all(projectId) as FieldVersionRow[];
    const versions = initialFieldVersions();
    for (const row of rows) {
      const field = fieldFromStorageName(row.field);
      if (field === undefined) {
        continue;
      }
      versions[field] = {
        version: row.version,
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
        updatedByType: row.updated_by_type === 'owner' || row.updated_by_type === 'agent' ? row.updated_by_type : null,
        updatedByName: row.updated_by_name,
      };
    }
    return versions;
  }

  /** Stores the initial version of every field for a project created now. */
  private insertInitialVersions(projectId: string): void {
    const insert = this.database.prepare(INSERT_FIELD_VERSION_SQL);
    for (const field of PROJECT_FIELDS) {
      insert.run(projectId, FIELD_STORAGE_NAMES[field], 0, null, null, null, null);
    }
  }

  /**
   * Writes one field's value.
   *
   * The text fields share a single statement whose column comes from the fixed
   * field table, never from request text; the details section also replaces its
   * ordered links, so the text and the list always change together.
   */
  private writeFieldValue(
    projectId: string,
    command: ProjectFieldCommand,
    value: ProjectFieldValue,
  ): void {
    if (command.field === 'status') {
      this.database
        .prepare('UPDATE projects SET status = ? WHERE id = ?')
        .run(command.status, projectId);
      return;
    }

    if (command.field === 'details') {
      const details = value as ProjectDetails;
      this.database
        .prepare('UPDATE projects SET details_text = ?, technologies = ? WHERE id = ?')
        .run(details.text, serializeTechnologies(details.technologies), projectId);
      this.insertLinks(projectId, details.links);
      return;
    }

    const text = value as string | null;
    const column = TEXT_FIELD_COLUMNS[command.field];
    this.database.prepare(`UPDATE projects SET ${column} = ? WHERE id = ?`).run(text, projectId);
  }
}
