import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import {
  emptyStepSummary,
  initialStepVersion,
  restoreStepView,
  summarizeSteps,
  type ProjectStepCommandEffect,
  type ProjectStepSnapshot,
  type ProjectStepSummary,
  type ProjectStepVersion,
  type ProjectStepView,
  type StepState,
  type StoredProjectStepView,
} from './step.js';
import {
  ADD_STEP_OPERATION,
  STEP_ORDER_OPERATION,
  STEP_STATE_OPERATION,
  STEP_TEXT_OPERATION,
  type AddStepCommand,
  type StepOrderCommand,
  type StepStateCommand,
  type StepTextCommand,
} from './step-request.js';
import type { HistoryActor } from './history.js';
import {
  changeActorOf,
  logAddition,
  logUpdate,
  readStepLogState,
  readStepOrderIds,
} from './change-log.js';

interface StepRow {
  id: string;
  project_id: string;
  position: number;
  text: string;
  state: string;
  version: number;
  created_at: string;
  created_by: string;
  updated_at: string | null;
  updated_by: string | null;
  updated_by_type: string | null;
  updated_by_name: string | null;
  started_at: string | null;
  started_by: string | null;
  started_by_type: string | null;
  started_by_name: string | null;
  done_at: string | null;
  done_by: string | null;
  done_by_type: string | null;
  done_by_name: string | null;
}

interface StepOrderRow {
  version: number;
  updated_at: string | null;
  updated_by: string | null;
}

interface StepCommandRow {
  project_id: string;
  request_fingerprint: string;
  result_snapshot: string;
}

interface ProjectIdRow {
  id: string;
}

const SELECT_STEPS_SQL = `
  SELECT id, project_id, position, text, state, version, created_at, created_by,
         updated_at, updated_by, updated_by_type, updated_by_name,
         started_at, started_by, started_by_type, started_by_name,
         done_at, done_by, done_by_type, done_by_name
  FROM project_step
  WHERE project_id = ?
  ORDER BY position ASC
`;

const SELECT_STEP_SQL = `
  SELECT id, project_id, position, text, state, version, created_at, created_by,
         updated_at, updated_by, updated_by_type, updated_by_name,
         started_at, started_by, started_by_type, started_by_name,
         done_at, done_by, done_by_type, done_by_name
  FROM project_step
  WHERE project_id = ? AND id = ?
`;

const SELECT_ALL_STEPS_SQL = `
  SELECT id, project_id, position, text, state, version, created_at, created_by,
         updated_at, updated_by, updated_by_type, updated_by_name,
         started_at, started_by, started_by_type, started_by_name,
         done_at, done_by, done_by_type, done_by_name
  FROM project_step
  ORDER BY project_id ASC, position ASC
`;

const SELECT_STEP_POSITIONS_SQL = `
  SELECT id, position
  FROM project_step
  WHERE project_id = ?
  ORDER BY position ASC
`;

const INSERT_STEP_SQL = `
  INSERT INTO project_step
    (id, project_id, position, text, state, version, created_at, created_by,
     updated_at, updated_by, done_at, done_by)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

/**
 * One milestone a create writes before any step command exists.
 *
 * The initial insert names every column a done step needs, including the stored
 * author type and client name, so a milestone the owner accepted as done carries
 * the same confirmed-execution metadata a later completion would have written.
 */
const INSERT_INITIAL_STEP_SQL = `
  INSERT INTO project_step
    (id, project_id, position, text, state, version, created_at, created_by,
     updated_at, updated_by, updated_by_type, updated_by_name,
     done_at, done_by, done_by_type, done_by_name)
  VALUES (?, ?, ?, ?, ?, 0, ?, ?, NULL, NULL, NULL, NULL, ?, ?, ?, ?)
`;

const UPDATE_STEP_TEXT_SQL = `
  UPDATE project_step
  SET text = ?, version = ?, updated_at = ?, updated_by = ?, updated_by_type = ?, updated_by_name = ?
  WHERE project_id = ? AND id = ?
`;

const UPDATE_STEP_STATE_SQL = `
  UPDATE project_step
  SET state = ?, version = ?, updated_at = ?, updated_by = ?, updated_by_type = ?, updated_by_name = ?,
      started_at = ?, started_by = ?, started_by_type = ?, started_by_name = ?,
      done_at = ?, done_by = ?, done_by_type = ?, done_by_name = ?
  WHERE project_id = ? AND id = ?
`;

const SHIFT_STEP_POSITIONS_SQL = `
  UPDATE project_step
  SET position = position + ?
  WHERE project_id = ?
`;

const SET_STEP_POSITION_SQL = `
  UPDATE project_step
  SET position = ?
  WHERE project_id = ? AND id = ?
`;

const SELECT_STEP_ORDER_SQL = 'SELECT version, updated_at, updated_by FROM project_step_order WHERE project_id = ?';

const UPSERT_STEP_ORDER_SQL = `
  INSERT INTO project_step_order (project_id, version, updated_at, updated_by)
  VALUES (?, ?, ?, ?)
  ON CONFLICT (project_id) DO UPDATE SET
    version = excluded.version,
    updated_at = excluded.updated_at,
    updated_by = excluded.updated_by
`;

const SELECT_STEP_COMMAND_SQL = `
  SELECT project_id, request_fingerprint, result_snapshot
  FROM project_step_command
  WHERE owner_id = ? AND operation = ? AND idempotency_key = ?
`;

const INSERT_STEP_COMMAND_SQL = `
  INSERT INTO project_step_command
    (owner_id, operation, idempotency_key, project_id, request_fingerprint, result_snapshot, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`;

const SELECT_PROJECT_EXISTS_SQL = 'SELECT id FROM projects WHERE id = ?';

/**
 * One step command's answer.
 *
 * `applied` and `replayed` both carry the effect the command produced — the step
 * it wrote with that step's version, or the order it wrote with the order version
 * — so a replay after a lost answer hands back exactly what the first answer
 * gave, even if another session has changed the step or moved it since. The
 * current card is a separate read and is never substituted for this result.
 *
 * A stale version answers with the server's current value of exactly what the
 * command targeted, so the panel can compare both versions without inventing
 * anything and the independent data of the project is untouched by the check.
 */
export type StepCommandOutcome =
  | {
      readonly result: 'applied' | 'replayed';
      readonly effect: ProjectStepCommandEffect;
    }
  | {
      readonly result: 'version_conflict';
      /** Which version the command presented: one step's or the order's. */
      readonly target: 'step' | 'order';
      readonly stepId: string | null;
      readonly expectedVersion: number;
      /** The step as it is stored now, when the stale version was a step's. */
      readonly currentStep: ProjectStepView | null;
      /** The stored order version, when the stale version was the order's. */
      readonly currentOrder: ProjectStepVersion;
    }
  | { readonly result: 'idempotency_conflict' }
  | { readonly result: 'not_found' }
  | { readonly result: 'step_not_found' }
  | { readonly result: 'invalid_order' };

/** The stored result of one step command: its project and the effect it produced. */
interface StoredStepResult {
  readonly projectId: string;
  readonly effect: ProjectStepCommandEffect;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isVersion(value: unknown): value is ProjectStepVersion {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value['version'] === 'number' &&
    Number.isSafeInteger(value['version']) &&
    value['version'] >= 0 &&
    isOptionalString(value['updatedAt']) &&
    isOptionalString(value['updatedBy'])
  );
}

function isAuthorType(value: unknown): value is 'owner' | 'agent' | null {
  return value === null || value === 'owner' || value === 'agent';
}

function isStepView(value: unknown): value is StoredProjectStepView {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value['id'] === 'string' &&
    value['id'].length > 0 &&
    typeof value['text'] === 'string' &&
    (value['state'] === 'open' || value['state'] === 'done') &&
    typeof value['version'] === 'number' &&
    Number.isSafeInteger(value['version']) &&
    value['version'] >= 0 &&
    typeof value['createdAt'] === 'string' &&
    typeof value['createdBy'] === 'string' &&
    isOptionalString(value['updatedAt']) &&
    isOptionalString(value['updatedBy']) &&
    // Results stored before migration 015 carry no start at all.
    isOptionalString(value['startedAt'] ?? null) &&
    isOptionalString(value['startedBy'] ?? null) &&
    isAuthorType(value['startedByType'] ?? null) &&
    isOptionalString(value['startedByName'] ?? null) &&
    isOptionalString(value['doneAt']) &&
    isOptionalString(value['doneBy'])
  );
}

/**
 * Reads back the result stored with a step command.
 *
 * Like the field snapshot, a shape that does not match means the register was
 * changed outside this code, and that must fail instead of answering success.
 * The effect is restored as it was written, so a replay never re-derives it from
 * rows that the next command may already have changed.
 */
function readStepSnapshot(snapshot: string): StoredStepResult {
  const parsed: unknown = JSON.parse(snapshot);
  if (!isPlainObject(parsed)) {
    throw new Error('The stored step result is not an object.');
  }
  const projectId = parsed['projectId'];
  if (typeof projectId !== 'string') {
    throw new Error('The stored step result has no project.');
  }

  const effect = parsed['effect'];
  if (!isPlainObject(effect)) {
    throw new Error('The stored step result has no effect.');
  }
  if (effect['kind'] === 'step') {
    const step = effect['step'];
    if (!isStepView(step) || !isVersion(effect['orderVersion'])) {
      throw new Error('The stored step effect does not match the step shape.');
    }
    return { projectId, effect: { kind: 'step', step: restoreStepView(step), orderVersion: effect['orderVersion'] } };
  }
  if (effect['kind'] === 'order') {
    const stepIds = effect['stepIds'];
    if (!Array.isArray(stepIds) || !stepIds.every((id) => typeof id === 'string')) {
      throw new Error('The stored order effect does not list step ids.');
    }
    if (!isVersion(effect['orderVersion'])) {
      throw new Error('The stored order effect carries no order version.');
    }
    return {
      projectId,
      effect: { kind: 'order', stepIds: stepIds as string[], orderVersion: effect['orderVersion'] },
    };
  }
  throw new Error('The stored step effect names an unknown kind.');
}

function authorTypeOf(value: string | null): 'owner' | 'agent' | null {
  return value === 'owner' || value === 'agent' ? value : null;
}

/** The schema restricts the state to the two stored values. */
function toStepView(row: StepRow): ProjectStepView {
  return {
    id: row.id,
    text: row.text,
    state: row.state as StepState,
    version: row.version,
    createdAt: row.created_at,
    createdBy: row.created_by,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
    updatedByType: authorTypeOf(row.updated_by_type),
    updatedByName: row.updated_by_name,
    startedAt: row.started_at,
    startedBy: row.started_by,
    startedByType: authorTypeOf(row.started_by_type),
    startedByName: row.started_by_name,
    doneAt: row.done_at,
    doneBy: row.done_by,
    doneByType: authorTypeOf(row.done_by_type),
    doneByName: row.done_by_name,
  };
}

/** Every step of one project, in the confirmed order. */
export function readSteps(database: SqliteDatabase, projectId: string): ProjectStepView[] {
  const rows = database.prepare(SELECT_STEPS_SQL).all(projectId) as StepRow[];
  return rows.map(toStepView);
}

/** Every stored step grouped by project, each group in its confirmed order. */
export function readStepsByProject(database: SqliteDatabase): Map<string, ProjectStepView[]> {
  const rows = database.prepare(SELECT_ALL_STEPS_SQL).all() as StepRow[];
  const grouped = new Map<string, ProjectStepView[]>();
  for (const row of rows) {
    const steps = grouped.get(row.project_id) ?? [];
    steps.push(toStepView(row));
    grouped.set(row.project_id, steps);
  }
  return grouped;
}

/**
 * The step summary of every project that has steps.
 *
 * One ordered query serves the whole list, so the list read never asks for a card
 * per project; a project with no rows is simply absent and gets the empty
 * summary.
 */
export function readStepSummaries(database: SqliteDatabase): Map<string, ProjectStepSummary> {
  const summaries = new Map<string, ProjectStepSummary>();
  for (const [projectId, steps] of readStepsByProject(database)) {
    summaries.set(projectId, summarizeSteps(steps));
  }
  return summaries;
}

/** The order version of one project, or the initial state when none was written. */
export function readStepVersion(database: SqliteDatabase, projectId: string): ProjectStepVersion {
  const row = database.prepare(SELECT_STEP_ORDER_SQL).get(projectId) as StepOrderRow | undefined;
  if (row === undefined) {
    return initialStepVersion();
  }
  return { version: row.version, updatedAt: row.updated_at, updatedBy: row.updated_by };
}

/**
 * Stores the initial order version of a project created now.
 *
 * The migration writes the same row for every project that existed before this
 * version, so a project created afterwards starts in exactly that state instead
 * of relying on the read's fallback.
 */
export function initializeStepOrder(database: SqliteDatabase, projectId: string): void {
  database.prepare(UPSERT_STEP_ORDER_SQL).run(projectId, 0, null, null);
}

/** The summary of the steps of one project, as the list shows them. */
export function readStepSummary(database: SqliteDatabase, projectId: string): ProjectStepSummary {
  const steps = readSteps(database, projectId);
  return steps.length === 0 ? emptyStepSummary() : summarizeSteps(steps);
}

/**
 * One milestone a create writes together with its card.
 *
 * It names only what the accepted proposal said — the text and the state — and
 * leaves the id, the position, the version and the metadata to the insert, which
 * is the only place those are produced.
 */
export interface InitialStep {
  readonly text: string;
  readonly state: StepState;
}

/**
 * Writes the milestones of a new card inside the create's own transaction.
 *
 * Each one gets a new stable id and its position from the list order, starts at
 * version 0 with no later change, and records the stored creation author and
 * time. A done milestone also records that author and time as the confirmed
 * execution: the state was part of the accepted create, so no separate completion
 * command is needed and the step never claims an execution it does not have.
 *
 * The caller runs this inside the create transaction, so a failure anywhere
 * leaves neither the card nor a single milestone behind. The stored rows are read
 * back through the same reader the card uses, which is what the create stores in
 * its immutable result.
 */
export function insertInitialSteps(
  database: SqliteDatabase,
  projectId: string,
  steps: readonly InitialStep[],
  createdAt: string,
  author: HistoryActor | undefined,
  fallbackAuthorId: string,
): ProjectStepSnapshot[] {
  if (steps.length === 0) {
    return [];
  }
  const createdBy = author?.id ?? fallbackAuthorId;
  const createdByType = author?.type ?? (createdBy === 'owner' ? 'owner' : null);
  const createdByName = author?.type === 'agent' ? author.name : null;
  const insert = database.prepare(INSERT_INITIAL_STEP_SQL);
  steps.forEach((step, position) => {
    const done = step.state === 'done';
    insert.run(
      randomUUID(),
      projectId,
      position,
      step.text,
      step.state,
      createdAt,
      createdBy,
      done ? createdAt : null,
      done ? createdBy : null,
      done ? createdByType : null,
      done ? createdByName : null,
    );
  });
  return readSteps(database, projectId).map((step) => ({
    id: step.id,
    text: step.text,
    state: step.state,
  }));
}

/**
 * Appends an accepted group of milestones to an existing card.
 *
 * Each new step gets a stable id, the next position after the current list,
 * version 0 and the stored author and time. A done milestone also records that
 * author and time as its confirmed execution. Existing steps keep their id,
 * text, position, state, version and metadata. The order version advances once
 * for the whole group. The caller runs this inside the update transaction.
 */
export function appendAcceptedSteps(
  database: SqliteDatabase,
  projectId: string,
  steps: readonly InitialStep[],
  createdAt: string,
  author: HistoryActor,
): { readonly appended: ProjectStepView[]; readonly orderVersion: ProjectStepVersion } {
  if (steps.length === 0) {
    return { appended: [], orderVersion: readStepVersion(database, projectId) };
  }

  const positions = database.prepare(SELECT_STEP_POSITIONS_SQL).all(projectId) as {
    id: string;
    position: number;
  }[];
  const start =
    positions.length === 0 ? 0 : (positions[positions.length - 1] as { position: number }).position + 1;
  const insert = database.prepare(INSERT_INITIAL_STEP_SQL);
  steps.forEach((step, offset) => {
    const done = step.state === 'done';
    insert.run(
      randomUUID(),
      projectId,
      start + offset,
      step.text,
      step.state,
      createdAt,
      author.id,
      done ? createdAt : null,
      done ? author.id : null,
      done ? author.type : null,
      done ? (author.type === 'agent' ? author.name : null) : null,
    );
  });

  const current = readStepVersion(database, projectId);
  const orderVersion: ProjectStepVersion = {
    version: current.version + 1,
    updatedAt: createdAt,
    updatedBy: author.id,
  };
  database
    .prepare(UPSERT_STEP_ORDER_SQL)
    .run(projectId, orderVersion.version, orderVersion.updatedAt, orderVersion.updatedBy);

  const stored = readSteps(database, projectId);
  return { appended: stored.slice(stored.length - steps.length), orderVersion };
}

/**
 * Reads and writes the steps of one project.
 *
 * Reads only ever select. Every command — its decision, the row it changes, the
 * order version it produces and its idempotency record — runs in one write-locked
 * transaction, so a replay is answered from the register, a stale version writes
 * nothing, and a failed write leaves neither a step nor a success record behind.
 *
 * The step's own version and the project's order version are separate: an edit or
 * a state change checks only the step's version and a reorder checks only the
 * order's, so moving a step never turns a pending execution into a conflict and
 * finishing a step never turns a pending reorder into one.
 */
export class ProjectStepRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  /**
   * Appends one open step to the end of the order.
   *
   * The append needs no expected version because it cannot contradict a newer
   * order, but it still advances the order version: an older reorder read before
   * the append then conflicts instead of silently dropping the new step.
   */
  addStep(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    command: AddStepCommand,
    nowMs: number,
    actor?: HistoryActor,
  ): StepCommandOutcome {
    const writer: HistoryActor = actor ?? { type: 'owner', id: ownerId, name: null, source: 'panel' };
    const apply = this.database.transaction((): StepCommandOutcome => {
      const existing = this.readCommand(ownerId, ADD_STEP_OPERATION, idempotencyKey);
      if (existing !== undefined) {
        return this.replay(existing, fingerprint);
      }
      if (!this.projectExists(projectId)) {
        return { result: 'not_found' };
      }

      const now = new Date(nowMs).toISOString();
      const positions = this.database.prepare(SELECT_STEP_POSITIONS_SQL).all(projectId) as {
        id: string;
        position: number;
      }[];
      const position = positions.length === 0 ? 0 : (positions[positions.length - 1] as { position: number }).position + 1;
      const stepId = randomUUID();

      this.database
        .prepare(INSERT_STEP_SQL)
        .run(stepId, projectId, position, command.text, 'open', 0, now, ownerId, null, null, null, null);
      this.writeOrderVersion(projectId, now, ownerId);
      const stored = readStepLogState(this.database, projectId, stepId);
      if (stored === undefined) {
        throw new Error('The step disappeared inside its own write transaction.');
      }
      logAddition(
        this.database,
        {
          projectId,
          recordedAtMs: nowMs,
          actor: changeActorOf(writer),
          operation: ADD_STEP_OPERATION,
        },
        'step',
        stepId,
        stored,
      );
      const effect = this.stepEffect(projectId, stepId);
      this.registerCommand(ownerId, ADD_STEP_OPERATION, idempotencyKey, projectId, fingerprint, effect, now);

      return { result: 'applied', effect };
    });

    return apply.immediate();
  }

  /** Replaces the text of one step, keeping its order position and its state. */
  setStepText(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    stepId: string,
    command: StepTextCommand,
    nowMs: number,
    actor?: HistoryActor,
  ): StepCommandOutcome {
    const writer: HistoryActor = actor ?? { type: 'owner', id: ownerId, name: null, source: 'panel' };
    const apply = this.database.transaction((): StepCommandOutcome => {
      const existing = this.readCommand(ownerId, STEP_TEXT_OPERATION, idempotencyKey);
      if (existing !== undefined) {
        return this.replay(existing, fingerprint);
      }

      const refused = this.checkStep(projectId, stepId, command.expectedVersion);
      if (refused !== null) {
        return refused;
      }

      const before = readStepLogState(this.database, projectId, stepId);
      const now = new Date(nowMs).toISOString();
      this.database
        .prepare(UPDATE_STEP_TEXT_SQL)
        .run(command.text, command.expectedVersion + 1, now, ownerId, 'owner', null, projectId, stepId);
      const after = readStepLogState(this.database, projectId, stepId);
      if (before === undefined || after === undefined) {
        throw new Error('The step disappeared inside its own write transaction.');
      }
      logUpdate(
        this.database,
        {
          projectId,
          recordedAtMs: nowMs,
          actor: changeActorOf(writer),
          operation: STEP_TEXT_OPERATION,
        },
        'step',
        stepId,
        { text: before.text },
        { text: after.text },
      );
      const effect = this.stepEffect(projectId, stepId);
      this.registerCommand(ownerId, STEP_TEXT_OPERATION, idempotencyKey, projectId, fingerprint, effect, now);

      return { result: 'applied', effect };
    });

    return apply.immediate();
  }

  /**
   * Sets one step to the state the command names.
   *
   * A started step stays open and records the writer and the UTC time of this
   * write as its start, clearing any execution. A done step records them as its
   * execution and keeps the start it had. A reopened step clears both, so it can
   * never claim a start or an execution it no longer has. Because the command is versioned, a completion read before a
   * reopen conflicts even when the step is open again.
   */
  /** The stored fingerprint of one state command, or `undefined` when the key is unused. */
  findStateCommand(
    ownerId: string,
    idempotencyKey: string,
  ): { readonly fingerprint: string } | undefined {
    const existing = this.readCommand(ownerId, STEP_STATE_OPERATION, idempotencyKey);
    return existing === undefined ? undefined : { fingerprint: existing.request_fingerprint };
  }

  setStepState(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    stepId: string,
    command: StepStateCommand,
    nowMs: number,
    actor?: HistoryActor,
  ): StepCommandOutcome {
    const writer: HistoryActor = actor ?? { type: 'owner', id: ownerId, name: null, source: 'panel' };
    const apply = this.database.transaction((): StepCommandOutcome => {
      const existing = this.readCommand(ownerId, STEP_STATE_OPERATION, idempotencyKey);
      if (existing !== undefined) {
        return this.replay(existing, fingerprint);
      }

      const refused = this.checkStep(projectId, stepId, command.expectedVersion);
      if (refused !== null) {
        return refused;
      }

      const before = this.readStep(projectId, stepId);
      const now = new Date(nowMs).toISOString();
      const done = command.state === 'done';
      const started = command.state === 'in_progress';
      this.database
        .prepare(UPDATE_STEP_STATE_SQL)
        .run(
          done ? 'done' : 'open',
          command.expectedVersion + 1,
          now,
          writer.id,
          writer.type,
          writer.name,
          started ? now : done ? before.startedAt : null,
          started ? writer.id : done ? before.startedBy : null,
          started ? writer.type : done ? before.startedByType : null,
          started ? writer.name : done ? before.startedByName : null,
          done ? now : null,
          done ? writer.id : null,
          done ? writer.type : null,
          done ? writer.name : null,
          projectId,
          stepId,
        );
      const after = this.readStep(projectId, stepId);
      logUpdate(
        this.database,
        {
          projectId,
          recordedAtMs: nowMs,
          actor: changeActorOf(writer),
          operation: STEP_STATE_OPERATION,
        },
        'step',
        stepId,
        { state: before.state, startedAt: before.startedAt },
        { state: after.state, startedAt: after.startedAt },
      );
      const effect = this.stepEffect(projectId, stepId);
      this.registerCommand(ownerId, STEP_STATE_OPERATION, idempotencyKey, projectId, fingerprint, effect, now);

      return { result: 'applied', effect };
    });

    return apply.immediate();
  }

  /**
   * Writes the complete order of one project's steps.
   *
   * The command must list every step of the project exactly once; a list with a
   * duplicate, an unknown id or a missing step is refused before anything moves.
   * Positions are rewritten in two passes through a free range, so the unique
   * position of each step never collides while the order is being replaced.
   */
  reorderSteps(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    command: StepOrderCommand,
    nowMs: number,
    actor?: HistoryActor,
  ): StepCommandOutcome {
    const writer: HistoryActor = actor ?? { type: 'owner', id: ownerId, name: null, source: 'panel' };
    const apply = this.database.transaction((): StepCommandOutcome => {
      const existing = this.readCommand(ownerId, STEP_ORDER_OPERATION, idempotencyKey);
      if (existing !== undefined) {
        return this.replay(existing, fingerprint);
      }

      if (!this.projectExists(projectId)) {
        return { result: 'not_found' };
      }

      const stored = this.database.prepare(SELECT_STEP_POSITIONS_SQL).all(projectId) as {
        id: string;
        position: number;
      }[];
      const beforeIds = stored.map((row) => row.id);
      const currentVersion = readStepVersion(this.database, projectId);
      if (currentVersion.version !== command.expectedVersion) {
        return {
          result: 'version_conflict',
          target: 'order',
          stepId: null,
          expectedVersion: command.expectedVersion,
          currentStep: null,
          currentOrder: currentVersion,
        };
      }

      const known = new Set(stored.map((row) => row.id));
      const listed = new Set(command.stepIds);
      if (
        listed.size !== command.stepIds.length ||
        listed.size !== known.size ||
        command.stepIds.some((id) => !known.has(id))
      ) {
        return { result: 'invalid_order' };
      }

      const shift = stored.length;
      this.database.prepare(SHIFT_STEP_POSITIONS_SQL).run(shift, projectId);
      const setPosition = this.database.prepare(SET_STEP_POSITION_SQL);
      command.stepIds.forEach((id, index) => {
        setPosition.run(index, projectId, id);
      });

      const now = new Date(nowMs).toISOString();
      const orderVersion = this.writeOrderVersion(projectId, now, ownerId);
      const afterIds = readStepOrderIds(this.database, projectId);
      logUpdate(
        this.database,
        {
          projectId,
          recordedAtMs: nowMs,
          actor: changeActorOf(writer),
          operation: STEP_ORDER_OPERATION,
        },
        'step_order',
        projectId,
        { stepIds: beforeIds },
        { stepIds: afterIds },
      );
      const effect: ProjectStepCommandEffect = {
        kind: 'order',
        stepIds: [...command.stepIds],
        orderVersion,
      };
      this.registerCommand(ownerId, STEP_ORDER_OPERATION, idempotencyKey, projectId, fingerprint, effect, now);

      return { result: 'applied', effect };
    });

    return apply.immediate();
  }

  /**
   * Answers a command already stored under this key.
   *
   * The same fingerprint replays the stored effect as it was written; a different
   * command under the same key is refused, and the two answers stay
   * distinguishable so the panel can say which one happened.
   */
  private replay(existing: StepCommandRow, fingerprint: string): StepCommandOutcome {
    if (existing.request_fingerprint !== fingerprint) {
      return { result: 'idempotency_conflict' };
    }
    const stored = readStepSnapshot(existing.result_snapshot);
    return { result: 'replayed', effect: stored.effect };
  }

  /**
   * Verifies the project and step exist and the step is still at the presented
   * version, or answers why it cannot be written.
   */
  private checkStep(
    projectId: string,
    stepId: string,
    expectedVersion: number,
  ): StepCommandOutcome | null {
    if (!this.projectExists(projectId)) {
      return { result: 'not_found' };
    }
    const row = this.database.prepare(SELECT_STEP_SQL).get(projectId, stepId) as StepRow | undefined;
    if (row === undefined) {
      return { result: 'step_not_found' };
    }
    if (row.version !== expectedVersion) {
      return {
        result: 'version_conflict',
        target: 'step',
        stepId,
        expectedVersion,
        currentStep: toStepView(row),
        currentOrder: readStepVersion(this.database, projectId),
      };
    }
    return null;
  }

  private projectExists(projectId: string): boolean {
    return this.database.prepare(SELECT_PROJECT_EXISTS_SQL).get(projectId) !== undefined;
  }

  private readCommand(
    ownerId: string,
    operation: string,
    idempotencyKey: string,
  ): StepCommandRow | undefined {
    return this.database
      .prepare(SELECT_STEP_COMMAND_SQL)
      .get(ownerId, operation, idempotencyKey) as StepCommandRow | undefined;
  }

  /** Stores the command's answer and bumps the order version where it applies. */
  private registerCommand(
    ownerId: string,
    operation: string,
    idempotencyKey: string,
    projectId: string,
    fingerprint: string,
    effect: ProjectStepCommandEffect,
    now: string,
  ): void {
    this.database
      .prepare(INSERT_STEP_COMMAND_SQL)
      .run(
        ownerId,
        operation,
        idempotencyKey,
        projectId,
        fingerprint,
        JSON.stringify({ projectId, effect }),
        now,
      );
  }

  /**
   * Reads the effect of one step-scoped command: the step as it now stands, with
   * the order version that was in force when the command ran.
   *
   * It is read inside the command's own transaction, so the stored effect names
   * exactly the row and version the command produced and can be replayed later
   * even after the step has changed again.
   */
  private stepEffect(projectId: string, stepId: string): ProjectStepCommandEffect {
    return {
      kind: 'step',
      step: this.readStep(projectId, stepId),
      orderVersion: readStepVersion(this.database, projectId),
    };
  }

  /** Reads one step the running command has already found. */
  private readStep(projectId: string, stepId: string): ProjectStepView {
    const row = this.database.prepare(SELECT_STEP_SQL).get(projectId, stepId) as StepRow | undefined;
    if (row === undefined) {
      throw new Error('The step disappeared inside its own write transaction.');
    }
    return toStepView(row);
  }

  /** Writes the next order version, naming the writer and the UTC time. */
  private writeOrderVersion(projectId: string, now: string, ownerId: string): ProjectStepVersion {
    const current = readStepVersion(this.database, projectId);
    const version: ProjectStepVersion = { version: current.version + 1, updatedAt: now, updatedBy: ownerId };
    this.database
      .prepare(UPSERT_STEP_ORDER_SQL)
      .run(projectId, version.version, version.updatedAt, version.updatedBy);
    return version;
  }
}
