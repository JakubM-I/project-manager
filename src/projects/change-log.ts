import type { SqliteDatabase } from '../db/database.js';
import type { HistoryActor } from './history.js';
import type { ProjectLink, ProjectStatus } from './project.js';
import type { StepState } from './step.js';
import { parseTechnologies } from './technologies.js';

/**
 * Technical change log of project cards.
 *
 * One accepted command writes one row per changed element, inside the same
 * transaction as the domain write. The payload holds only the domain fields of
 * that element: an addition stores the full after state, a deletion the full
 * before state, and an update only the keys that actually changed. SQL NULL
 * means that side of the change does not exist; JSON `null` inside a payload
 * means the field was cleared.
 */

/** Thirty days of write time, independent of a history entry's event date. */
export const CHANGE_LOG_RETENTION_MS = 2_592_000_000;

/** How often the server process repeats retention after the first cleanup. */
export const CHANGE_LOG_CLEANUP_INTERVAL_MS = 86_400_000;

export const CHANGE_LOG_ELEMENT_KINDS = [
  'project',
  'step',
  'step_order',
  'link',
  'history',
] as const;

export type ChangeLogElementKind = (typeof CHANGE_LOG_ELEMENT_KINDS)[number];

/** The authenticated writer of one logged command. */
export interface ChangeLogActor {
  readonly type: 'owner' | 'agent';
  readonly id: string;
  readonly name: string | null;
  readonly source: 'panel' | 'mcp';
}

/** Shared metadata of every row one command writes. */
export interface ChangeLogCommand {
  readonly projectId: string;
  readonly recordedAtMs: number;
  readonly actor: ChangeLogActor;
  readonly operation: string;
}

export interface ProjectLogState {
  readonly name: string;
  readonly status: ProjectStatus;
  readonly description: string | null;
  readonly currentState: string | null;
  readonly plan: string | null;
  readonly details: string | null;
  readonly technologies: readonly string[];
  readonly source: { readonly id: string; readonly name: string } | null;
  readonly createdAt: string | null;
}

export interface StepLogState {
  readonly text: string;
  readonly state: StepState;
  readonly position: number;
}

export interface LinkLogState {
  readonly label: string;
  readonly url: string;
}

export interface HistoryLogState {
  readonly text: string;
  readonly occurredAt: string | null;
  readonly createdAt: string;
  readonly author: {
    readonly type: 'owner' | 'agent';
    readonly id: string;
    readonly name: string | null;
  };
}

interface ProjectLogRow {
  name: string;
  status: string;
  description: string | null;
  current_state: string | null;
  plan: string | null;
  details_text: string | null;
  technologies: string | null;
  created_at: string | null;
  source_project_id: string | null;
  source_project_name: string | null;
}

interface StepLogRow {
  text: string;
  state: string;
  position: number;
}

interface LinkLogRow {
  position: number;
  label: string;
  url: string;
}

interface HistoryLogRow {
  text: string;
  occurred_at: string | null;
  created_at: string;
  author_type: string;
  author_id: string;
  author_name: string | null;
}

const INSERT_CHANGE_SQL = `
  INSERT INTO project_change_log
    (project_id, recorded_at_ms, source, author_type, author_id, author_name,
     operation, element_kind, element_id, before_json, after_json)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

const DELETE_EXPIRED_SQL = `
  DELETE FROM project_change_log
  WHERE recorded_at_ms < ?
`;

const SELECT_PROJECT_LOG_SQL = `
  SELECT projects.name, projects.status, projects.description, projects.current_state,
         projects.plan, projects.details_text, projects.technologies, projects.created_at, projects.source_project_id,
         source.name AS source_project_name
  FROM projects
  LEFT JOIN projects AS source ON source.id = projects.source_project_id
  WHERE projects.id = ?
`;

const SELECT_STEP_LOG_SQL = `
  SELECT text, state, position
  FROM project_step
  WHERE project_id = ? AND id = ?
`;

const SELECT_STEP_IDS_SQL = `
  SELECT id
  FROM project_step
  WHERE project_id = ?
  ORDER BY position ASC
`;

const SELECT_LINKS_LOG_SQL = `
  SELECT position, label, url
  FROM project_link
  WHERE project_id = ?
  ORDER BY position ASC
`;

const SELECT_HISTORY_LOG_SQL = `
  SELECT text, occurred_at, created_at, author_type, author_id, author_name
  FROM project_history_entry
  WHERE project_id = ? AND id = ?
`;

/** The panel writer derived from the authenticated owner session. */
export function panelChangeActor(ownerId: string): ChangeLogActor {
  return { type: 'owner', id: ownerId, name: null, source: 'panel' };
}

/** The writer already authenticated on a history or field command. */
export function changeActorOf(actor: HistoryActor): ChangeLogActor {
  return {
    type: actor.type,
    id: actor.id,
    name: actor.type === 'agent' ? actor.name : null,
    source: actor.source,
  };
}

function jsonOrNull(value: unknown | undefined): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

function sameValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/**
 * Inserts one change row on the caller's database connection.
 *
 * The caller holds the command transaction, so a failed insert rolls the domain
 * write back with it. `before` or `after` left `undefined` is stored as SQL NULL.
 */
export function insertChangeLog(
  database: SqliteDatabase,
  command: ChangeLogCommand,
  elementKind: ChangeLogElementKind,
  elementId: string,
  before: unknown | undefined,
  after: unknown | undefined,
): void {
  database
    .prepare(INSERT_CHANGE_SQL)
    .run(
      command.projectId,
      command.recordedAtMs,
      command.actor.source,
      command.actor.type,
      command.actor.id,
      command.actor.name,
      command.operation,
      elementKind,
      elementId,
      jsonOrNull(before),
      jsonOrNull(after),
    );
}

/** Logs an addition: no before side, full domain state after. */
export function logAddition(
  database: SqliteDatabase,
  command: ChangeLogCommand,
  elementKind: ChangeLogElementKind,
  elementId: string,
  after: unknown,
): void {
  insertChangeLog(database, command, elementKind, elementId, undefined, after);
}

/** Logs a deletion: full domain state before, no after side. */
export function logDeletion(
  database: SqliteDatabase,
  command: ChangeLogCommand,
  elementKind: ChangeLogElementKind,
  elementId: string,
  before: unknown,
): void {
  insertChangeLog(database, command, elementKind, elementId, before, undefined);
}

/**
 * Logs an update of the keys that actually changed.
 *
 * Both sides carry the same keys. When nothing differs, nothing is written.
 */
export function logUpdate(
  database: SqliteDatabase,
  command: ChangeLogCommand,
  elementKind: ChangeLogElementKind,
  elementId: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): void {
  const changedBefore: Record<string, unknown> = {};
  const changedAfter: Record<string, unknown> = {};
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of keys) {
    if (!sameValue(before[key], after[key])) {
      changedBefore[key] = before[key] ?? null;
      changedAfter[key] = after[key] ?? null;
    }
  }
  if (Object.keys(changedBefore).length === 0) {
    return;
  }
  insertChangeLog(database, command, elementKind, elementId, changedBefore, changedAfter);
}

/** The stored card fields the log treats as the project's own data. */
export function readProjectLogState(
  database: SqliteDatabase,
  projectId: string,
): ProjectLogState | undefined {
  const row = database.prepare(SELECT_PROJECT_LOG_SQL).get(projectId) as ProjectLogRow | undefined;
  if (row === undefined) {
    return undefined;
  }
  return {
    name: row.name,
    status: row.status as ProjectStatus,
    description: row.description,
    currentState: row.current_state,
    plan: row.plan,
    details: row.details_text,
    technologies: parseTechnologies(row.technologies),
    source:
      row.source_project_id === null || row.source_project_name === null
        ? null
        : { id: row.source_project_id, name: row.source_project_name },
    createdAt: row.created_at,
  };
}

/** The stored domain state of one step, including its confirmed position. */
export function readStepLogState(
  database: SqliteDatabase,
  projectId: string,
  stepId: string,
): StepLogState | undefined {
  const row = database.prepare(SELECT_STEP_LOG_SQL).get(projectId, stepId) as StepLogRow | undefined;
  if (row === undefined) {
    return undefined;
  }
  return {
    text: row.text,
    state: row.state as StepState,
    position: row.position,
  };
}

/** The confirmed step ids of one project, in stored order. */
export function readStepOrderIds(database: SqliteDatabase, projectId: string): string[] {
  const rows = database.prepare(SELECT_STEP_IDS_SQL).all(projectId) as { id: string }[];
  return rows.map((row) => row.id);
}

/** The stored links of one project, in list order. */
export function readLinkLogStates(
  database: SqliteDatabase,
  projectId: string,
): LinkLogState[] {
  const rows = database.prepare(SELECT_LINKS_LOG_SQL).all(projectId) as LinkLogRow[];
  return rows.map((row) => ({ label: row.label, url: row.url }));
}

/** The visible domain state of one history entry. */
export function readHistoryLogState(
  database: SqliteDatabase,
  projectId: string,
  entryId: string,
): HistoryLogState | undefined {
  const row = database.prepare(SELECT_HISTORY_LOG_SQL).get(projectId, entryId) as
    | HistoryLogRow
    | undefined;
  if (row === undefined) {
    return undefined;
  }
  return {
    text: row.text,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
    author: {
      type: row.author_type === 'agent' ? 'agent' : 'owner',
      id: row.author_id,
      name: row.author_name,
    },
  };
}

/**
 * Logs per-position link differences of a whole-list replacement.
 *
 * Identical positions are skipped. A neighbour that only shifted after a
 * single-link removal is not compared here: that path logs the removed target
 * alone.
 */
export function logLinkListReplacement(
  database: SqliteDatabase,
  command: ChangeLogCommand,
  before: readonly ProjectLink[],
  after: readonly ProjectLink[],
): void {
  const length = Math.max(before.length, after.length);
  for (let position = 0; position < length; position += 1) {
    const previous = before[position];
    const next = after[position];
    const elementId = String(position);
    if (previous === undefined && next !== undefined) {
      logAddition(database, command, 'link', elementId, { label: next.label, url: next.url });
      continue;
    }
    if (previous !== undefined && next === undefined) {
      logDeletion(database, command, 'link', elementId, { label: previous.label, url: previous.url });
      continue;
    }
    if (previous !== undefined && next !== undefined) {
      logUpdate(
        database,
        command,
        'link',
        elementId,
        { label: previous.label, url: previous.url },
        { label: next.label, url: next.url },
      );
    }
  }
}

/**
 * Deletes log rows whose write time is strictly older than the retention
 * window. A row written exactly 30 days ago stays. The caller supplies `nowMs`
 * so the boundary can be checked without waiting.
 */
export function cleanupProjectChangeLog(database: SqliteDatabase, nowMs: number): number {
  const cutoff = nowMs - CHANGE_LOG_RETENTION_MS;
  const result = database.prepare(DELETE_EXPIRED_SQL).run(cutoff);
  return result.changes;
}
