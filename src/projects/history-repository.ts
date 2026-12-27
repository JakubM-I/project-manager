import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import {
  compareHistoryEntries,
  type HistoryActor,
  type HistoryAuthor,
  type HistorySource,
  type ProjectHistoryCorrection,
  type ProjectHistoryEntryView,
} from './history.js';
import {
  ADD_HISTORY_ENTRY_OPERATION,
  APPEND_HISTORY_ENTRIES_OPERATION,
  CORRECT_HISTORY_ENTRY_OPERATION,
  DELETE_HISTORY_ENTRY_OPERATION,
  type AddHistoryCommand,
  type AppendHistoryEntriesCommand,
  type CorrectHistoryCommand,
  type DeleteHistoryCommand,
} from './history-request.js';
import {
  changeActorOf,
  logAddition,
  logDeletion,
  logUpdate,
  readHistoryLogState,
} from './change-log.js';

interface EntryRow {
  id: string;
  project_id: string;
  original_text: string;
  text: string;
  version: number;
  author_type: string;
  author_id: string;
  author_name: string | null;
  source: string;
  created_at: string;
  occurred_at: string | null;
  updated_at: string | null;
}

interface CorrectionRow {
  entry_id: string;
  version: number;
  text: string;
  author_type: string;
  author_id: string;
  author_name: string | null;
  source: string;
  created_at: string;
}

interface HistoryCommandRow {
  project_id: string;
  entry_id: string;
  request_fingerprint: string;
  result_snapshot: string;
}

interface GroupCommandRow {
  project_id: string;
  request_fingerprint: string;
  result_snapshot: string;
}

const SELECT_ENTRIES_SQL = `
  SELECT id, project_id, original_text, text, version, author_type, author_id,
         author_name, source, created_at, occurred_at, updated_at
  FROM project_history_entry
  WHERE project_id = ?
  ORDER BY created_at DESC, id ASC
`;

const SELECT_ENTRY_SQL = `
  SELECT id, project_id, original_text, text, version, author_type, author_id,
         author_name, source, created_at, occurred_at, updated_at
  FROM project_history_entry
  WHERE project_id = ? AND id = ?
`;

const SELECT_CORRECTIONS_SQL = `
  SELECT entry_id, version, text, author_type, author_id, author_name, source, created_at
  FROM project_history_correction
  WHERE entry_id = ?
  ORDER BY version DESC
`;

const INSERT_ENTRY_SQL = `
  INSERT INTO project_history_entry
    (id, project_id, original_text, text, version, author_type, author_id, author_name,
     source, created_at, occurred_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
`;

const UPDATE_ENTRY_TEXT_SQL = `
  UPDATE project_history_entry
  SET text = ?, version = ?, updated_at = ?
  WHERE project_id = ? AND id = ?
`;

const INSERT_CORRECTION_SQL = `
  INSERT INTO project_history_correction
    (entry_id, version, text, author_type, author_id, author_name, source, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`;

const SELECT_HISTORY_COMMAND_SQL = `
  SELECT project_id, entry_id, request_fingerprint, result_snapshot
  FROM project_history_command
  WHERE owner_id = ? AND operation = ? AND idempotency_key = ?
`;

const INSERT_HISTORY_COMMAND_SQL = `
  INSERT INTO project_history_command
    (owner_id, operation, idempotency_key, project_id, entry_id, request_fingerprint,
     result_snapshot, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)
`;

const SELECT_GROUP_COMMAND_SQL = `
  SELECT project_id, request_fingerprint, result_snapshot
  FROM project_history_group_command
  WHERE owner_id = ? AND operation = ? AND idempotency_key = ?
`;

const INSERT_GROUP_COMMAND_SQL = `
  INSERT INTO project_history_group_command
    (owner_id, operation, idempotency_key, project_id, request_fingerprint,
     result_snapshot, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`;

const SELECT_PROJECT_EXISTS_SQL = 'SELECT id FROM projects WHERE id = ?';

const SELECT_DELETION_SQL = `
  SELECT entry_id, deleted_by, deleted_at
  FROM project_history_deletion
  WHERE entry_id = ?
`;

const INSERT_DELETION_SQL = `
  INSERT INTO project_history_deletion (entry_id, deleted_by, deleted_at)
  VALUES (?, ?, ?)
`;

const SELECT_DELETED_IDS_SQL = `
  SELECT deletions.entry_id
  FROM project_history_deletion AS deletions
  JOIN project_history_entry AS entries ON entries.id = deletions.entry_id
  WHERE entries.project_id = ?
  ORDER BY deletions.entry_id ASC
`;

/**
 * One history command's answer.
 *
 * `applied` and `replayed` both carry the effect the command produced — the entry
 * as that command left it, with the correction metadata it wrote — so a replay
 * after a lost answer hands back exactly what the first answer gave, even if a
 * later correction has since replaced the text. A stale correction answers with
 * the server's current entry for the same comparison the card fields use, and the
 * stored entry is untouched by the check.
 */
export type HistoryCommandOutcome =
  | {
      readonly result: 'applied' | 'replayed';
      readonly effect: ProjectHistoryEntryView;
    }
  | {
      readonly result: 'version_conflict';
      readonly expectedVersion: number;
      readonly current: ProjectHistoryEntryView;
    }
  | { readonly result: 'idempotency_conflict' }
  | { readonly result: 'not_found' }
  | { readonly result: 'entry_not_found' };

/** The immutable effect one accepted deletion stored. */
export interface HistoryDeletionEffect {
  readonly entryId: string;
  /** The content version the deletion accepted. */
  readonly version: number;
  readonly deletedAt: string;
  readonly deletedBy: string;
}

/**
 * The immutable effect one accepted group stored.
 *
 * It names exactly what that command wrote: the ordered ids of the entries it
 * created, so a replay repeats the first answer with the same ids even after a
 * later correction or deletion changed what the card now shows.
 */
export interface HistoryGroupEffect {
  readonly projectId: string;
  readonly entryIds: readonly string[];
}

/** One group command's answer. */
export type HistoryGroupOutcome =
  | { readonly result: 'applied' | 'replayed'; readonly effect: HistoryGroupEffect }
  | { readonly result: 'idempotency_conflict' }
  | { readonly result: 'not_found' };

/** One deletion command's answer. */
export type HistoryDeletionOutcome =
  | {
      readonly result: 'applied' | 'replayed';
      readonly effect: HistoryDeletionEffect;
    }
  | {
      readonly result: 'version_conflict';
      readonly expectedVersion: number;
      readonly current: ProjectHistoryEntryView;
    }
  | { readonly result: 'idempotency_conflict' }
  | { readonly result: 'not_found' }
  | { readonly result: 'entry_not_found' };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isOptionalString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isAuthor(value: unknown): value is HistoryAuthor {
  if (!isPlainObject(value)) {
    return false;
  }
  const type = value['type'];
  const id = value['id'];
  return (
    (type === 'owner' || type === 'agent') &&
    typeof id === 'string' &&
    id.length > 0 &&
    isOptionalString(value['name']) &&
    (type === 'agent' || value['name'] === null)
  );
}

function isCorrection(value: unknown): value is ProjectHistoryCorrection {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value['version'] === 'number' &&
    Number.isSafeInteger(value['version']) &&
    value['version'] >= 2 &&
    isAuthor(value['author']) &&
    (value['source'] === 'panel' || value['source'] === 'mcp') &&
    typeof value['createdAt'] === 'string'
  );
}

function isEntryView(value: unknown): value is ProjectHistoryEntryView {
  if (!isPlainObject(value)) {
    return false;
  }
  const lastCorrection = value['lastCorrection'];
  return (
    typeof value['id'] === 'string' &&
    value['id'].length > 0 &&
    typeof value['text'] === 'string' &&
    isOptionalString(value['originalText']) &&
    typeof value['version'] === 'number' &&
    Number.isSafeInteger(value['version']) &&
    value['version'] >= 1 &&
    isAuthor(value['author']) &&
    (value['source'] === 'panel' || value['source'] === 'mcp') &&
    typeof value['createdAt'] === 'string' &&
    // A snapshot written before event dates existed has no key, which is read as
    // the `null` that entry stored: it has no event date of its own.
    (value['occurredAt'] === undefined || isOptionalString(value['occurredAt'])) &&
    (lastCorrection === null || isCorrection(lastCorrection))
  );
}

/**
 * Reads back the entry stored with a history command.
 *
 * Like the field snapshot, a shape that does not match means the register was
 * changed outside this code, and that must fail instead of answering success. A
 * snapshot written before event dates existed has no `occurredAt` key, which
 * describes exactly that entry: it carries no event date.
 */
function readHistorySnapshot(snapshot: string): ProjectHistoryEntryView {
  const parsed: unknown = JSON.parse(snapshot);
  if (!isEntryView(parsed)) {
    throw new Error('The stored history result does not match the entry shape.');
  }
  return { ...parsed, occurredAt: parsed.occurredAt ?? null };
}

function isDeletionEffect(value: unknown): value is HistoryDeletionEffect {
  if (!isPlainObject(value)) {
    return false;
  }
  return (
    typeof value['entryId'] === 'string' &&
    value['entryId'].length > 0 &&
    typeof value['version'] === 'number' &&
    Number.isSafeInteger(value['version']) &&
    value['version'] >= 1 &&
    typeof value['deletedAt'] === 'string' &&
    typeof value['deletedBy'] === 'string' &&
    value['deletedBy'].length > 0
  );
}

function readDeletionSnapshot(snapshot: string): HistoryDeletionEffect {
  const parsed: unknown = JSON.parse(snapshot);
  if (!isDeletionEffect(parsed)) {
    throw new Error('The stored history result does not match the deletion shape.');
  }
  return parsed;
}

function isGroupEffect(value: unknown): value is HistoryGroupEffect {
  if (!isPlainObject(value)) {
    return false;
  }
  const entryIds = value['entryIds'];
  return (
    typeof value['projectId'] === 'string' &&
    value['projectId'].length > 0 &&
    Array.isArray(entryIds) &&
    entryIds.length > 0 &&
    entryIds.every((id) => typeof id === 'string' && id.length > 0)
  );
}

function readGroupSnapshot(snapshot: string): HistoryGroupEffect {
  const parsed: unknown = JSON.parse(snapshot);
  if (!isGroupEffect(parsed)) {
    throw new Error('The stored history result does not match the group shape.');
  }
  return parsed;
}

/** The schema restricts the column to the two author types. */
function toAuthor(row: EntryRow | CorrectionRow): HistoryAuthor {
  return {
    type: row.author_type === 'agent' ? 'agent' : 'owner',
    id: row.author_id,
    name: row.author_name,
  };
}

function toCorrection(row: CorrectionRow): ProjectHistoryCorrection {
  return {
    version: row.version,
    author: toAuthor(row),
    source: row.source as HistorySource,
    createdAt: row.created_at,
  };
}

/** One stored entry, with its newest correction when it was corrected. */
function toEntryView(row: EntryRow, corrections: readonly CorrectionRow[]): ProjectHistoryEntryView {
  const [newest] = corrections;
  return {
    id: row.id,
    text: row.text,
    // Only a corrected entry carries its first content: before any correction the
    // current text is the original one, and repeating it would invent a history.
    originalText: row.version > 1 ? row.original_text : null,
    version: row.version,
    author: toAuthor(row),
    source: row.source as HistorySource,
    createdAt: row.created_at,
    occurredAt: row.occurred_at,
    lastCorrection: newest === undefined ? null : toCorrection(newest),
  };
}

/**
 * One history entry a create writes together with its card.
 *
 * It names only what the accepted proposal said — the text and the event date, if
 * any — and leaves the id, the version and the recording time to the insert, which
 * is the only place those are produced.
 */
export interface InitialHistoryEntry {
  readonly text: string;
  /** The event as an ISO 8601 UTC string, or `null` when the entry has no date. */
  readonly occurredAt: string | null;
}

/**
 * Writes the history entries of a new card inside the create's own transaction.
 *
 * Each one becomes its own row with a new stable id, version 1, the stored creation
 * author, the one recording time of the create and, when the proposal named it, its
 * own event date. The rows are read back in the documented order, so the create
 * stores exactly the ids the card will show.
 *
 * The caller runs this inside the create transaction, so a failure anywhere leaves
 * neither the card nor a single entry behind.
 */
export function insertInitialHistory(
  database: SqliteDatabase,
  projectId: string,
  entries: readonly InitialHistoryEntry[],
  createdAt: string,
  author: HistoryActor | undefined,
  fallbackAuthorId: string,
): string[] {
  if (entries.length === 0) {
    return [];
  }
  const authorType: HistoryAuthor['type'] = author?.type ?? (fallbackAuthorId === 'owner' ? 'owner' : 'agent');
  const authorId = author?.id ?? fallbackAuthorId;
  const authorName = authorType === 'agent' ? (author?.name ?? null) : null;
  const source: HistorySource = author?.source ?? 'panel';
  const insert = database.prepare(INSERT_ENTRY_SQL);
  const ids: string[] = [];
  for (const entry of entries) {
    const entryId = randomUUID();
    insert.run(
      entryId,
      projectId,
      entry.text,
      entry.text,
      1,
      authorType,
      authorId,
      authorName,
      source,
      createdAt,
      entry.occurredAt,
      null,
    );
    ids.push(entryId);
  }
  return ids;
}

/**
 * Reads the history of one project.
 *
 * One ordered query serves every entry and one ordered query serves every
 * correction of that project, so the cost stays two reads however many entries
 * the history holds.
 */
export function readHistory(
  database: SqliteDatabase,
  projectId: string,
): ProjectHistoryEntryView[] {
  const deleted = new Set(readDeletedHistoryEntryIds(database, projectId));
  const rows = (database.prepare(SELECT_ENTRIES_SQL).all(projectId) as EntryRow[]).filter(
    (row) => !deleted.has(row.id),
  );
  if (rows.length === 0) {
    return [];
  }
  const correctionsOf = new Map<string, CorrectionRow[]>();
  const corrections = database
    .prepare(
      `SELECT corrections.entry_id, corrections.version, corrections.text,
              corrections.author_type, corrections.author_id, corrections.author_name,
              corrections.source, corrections.created_at
       FROM project_history_correction AS corrections
       JOIN project_history_entry AS entries ON entries.id = corrections.entry_id
       WHERE entries.project_id = ?
       ORDER BY corrections.entry_id ASC, corrections.version DESC`,
    )
    .all(projectId) as CorrectionRow[];
  for (const correction of corrections) {
    if (deleted.has(correction.entry_id)) {
      continue;
    }
    const list = correctionsOf.get(correction.entry_id) ?? [];
    list.push(correction);
    correctionsOf.set(correction.entry_id, list);
  }
  return rows
    .map((row) => toEntryView(row, correctionsOf.get(row.id) ?? []))
    .sort(compareHistoryEntries);
}

/**
 * Terminal ids of one project's deleted entries.
 *
 * The list is ids only, scoped to the project through the entry row, so a
 * deletion of another project never appears on this card.
 */
export function readDeletedHistoryEntryIds(
  database: SqliteDatabase,
  projectId: string,
): string[] {
  const rows = database.prepare(SELECT_DELETED_IDS_SQL).all(projectId) as { entry_id: string }[];
  return rows.map((row) => row.entry_id);
}

/**
 * Reads and writes the history of projects.
 *
 * Reads only ever select. Every command — its decision, the row it changes, the
 * correction row it adds and its idempotency record — runs in one write-locked
 * transaction, so a replay is answered from the register, a stale correction
 * writes nothing, and a failed write leaves neither an entry nor a success record
 * behind.
 *
 * A correction raises only the entry's own version: the project's fields, plan,
 * steps and status are separate data and are never touched here.
 */
export class ProjectHistoryRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  /** The history of one project, newest first, with stable ids resolving ties. */
  listEntries(projectId: string): ProjectHistoryEntryView[] {
    return readHistory(this.database, projectId);
  }

  /** Whether the project exists; the read route answers `404` before listing. */
  hasProject(projectId: string): boolean {
    return this.database.prepare(SELECT_PROJECT_EXISTS_SQL).get(projectId) !== undefined;
  }

  /**
   * Appends one entry written by the authenticated actor.
   *
   * The append needs no expected version because it cannot contradict a newer
   * correction. The author type, the source and the time come from the caller,
   * which derives them from the authenticated context — never from the body.
   */
  /** The stored fingerprint of one add command, or `undefined` when the key is unused. */
  findAddCommand(
    ownerId: string,
    idempotencyKey: string,
  ): { readonly fingerprint: string } | undefined {
    const existing = this.readCommand(ownerId, ADD_HISTORY_ENTRY_OPERATION, idempotencyKey);
    return existing === undefined ? undefined : { fingerprint: existing.request_fingerprint };
  }

  addEntry(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    command: AddHistoryCommand,
    actor: HistoryActor,
    nowMs: number,
  ): HistoryCommandOutcome {
    const apply = this.database.transaction((): HistoryCommandOutcome => {
      const existing = this.readCommand(ownerId, ADD_HISTORY_ENTRY_OPERATION, idempotencyKey);
      if (existing !== undefined) {
        return this.replay(existing, fingerprint);
      }
      if (!this.projectExists(projectId)) {
        return { result: 'not_found' };
      }

      const now = new Date(nowMs).toISOString();
      const entryId = randomUUID();
      this.database
        .prepare(INSERT_ENTRY_SQL)
        .run(
          entryId,
          projectId,
          command.text,
          command.text,
          1,
          actor.type,
          actor.id,
          actor.name,
          actor.source,
          now,
          // A single append describes progress that is happening now, so it
          // carries no separate event date and reads by its recording time.
          null,
          null,
        );
      const stored = readHistoryLogState(this.database, projectId, entryId);
      if (stored === undefined) {
        throw new Error('The history entry disappeared inside its own write transaction.');
      }
      logAddition(
        this.database,
        {
          projectId,
          recordedAtMs: nowMs,
          actor: changeActorOf(actor),
          operation: ADD_HISTORY_ENTRY_OPERATION,
        },
        'history',
        entryId,
        stored,
      );
      const effect = this.entryEffect(projectId, entryId);
      this.registerCommand(
        ownerId,
        ADD_HISTORY_ENTRY_OPERATION,
        idempotencyKey,
        projectId,
        entryId,
        fingerprint,
        effect,
        now,
      );

      return { result: 'applied', effect };
    });

    return apply.immediate();
  }

  /** The stored fingerprint of one group command, or `undefined` when the key is unused. */
  findGroupCommand(
    ownerId: string,
    idempotencyKey: string,
  ): { readonly fingerprint: string } | undefined {
    const existing = this.readGroupCommand(ownerId, idempotencyKey);
    return existing === undefined ? undefined : { fingerprint: existing.request_fingerprint };
  }

  /**
   * Writes one accepted group of entries inside the caller's transaction.
   *
   * Every entry becomes its own row with its own stable id, its own recording time
   * and, when the group named one, its own event date. The rows, the group result
   * and the register row share the caller's transaction, so a failure anywhere
   * leaves neither a single entry nor a success record behind. An identical retry
   * replays the stored ids; a changed group under the same key writes nothing.
   *
   * The caller holds the transaction: this method runs the statements, not a
   * transaction of its own, so it can commit together with a form decision.
   */
  appendEntriesInTransaction(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    command: AppendHistoryEntriesCommand,
    actor: HistoryActor,
    nowMs: number,
  ): HistoryGroupOutcome {
    const existing = this.readGroupCommand(ownerId, idempotencyKey);
    if (existing !== undefined) {
      return this.replayGroup(existing, fingerprint);
    }
    if (!this.projectExists(projectId)) {
      return { result: 'not_found' };
    }

    const now = new Date(nowMs).toISOString();
    const insert = this.database.prepare(INSERT_ENTRY_SQL);
    const entryIds: string[] = [];
    for (const entry of command) {
      const entryId = randomUUID();
      insert.run(
        entryId,
        projectId,
        entry.text,
        entry.text,
        1,
        actor.type,
        actor.id,
        actor.name,
        actor.source,
        now,
        entry.occurredAt,
        null,
      );
      entryIds.push(entryId);
      const stored = readHistoryLogState(this.database, projectId, entryId);
      if (stored === undefined) {
        throw new Error('The history entry disappeared inside its own write transaction.');
      }
      logAddition(
        this.database,
        {
          projectId,
          recordedAtMs: nowMs,
          actor: changeActorOf(actor),
          operation: APPEND_HISTORY_ENTRIES_OPERATION,
        },
        'history',
        entryId,
        stored,
      );
    }

    const effect: HistoryGroupEffect = { projectId, entryIds };
    this.database
      .prepare(INSERT_GROUP_COMMAND_SQL)
      .run(ownerId, APPEND_HISTORY_ENTRIES_OPERATION, idempotencyKey, projectId, fingerprint, JSON.stringify(effect), now);

    return { result: 'applied', effect };
  }

  /**
   * Writes one accepted group in its own transaction.
   *
   * The panel never writes a group; this entry point exists so the shared service
   * can be called and checked on its own, and it uses exactly the write the MCP
   * tool runs inside its form's transaction.
   */
  appendEntries(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    command: AppendHistoryEntriesCommand,
    actor: HistoryActor,
    nowMs: number,
  ): HistoryGroupOutcome {
    const apply = this.database.transaction((): HistoryGroupOutcome =>
      this.appendEntriesInTransaction(
        ownerId,
        idempotencyKey,
        fingerprint,
        projectId,
        command,
        actor,
        nowMs,
      ),
    );
    return apply.immediate();
  }

  /**
   * Replaces the current text of one entry.
   *
   * The replaced content and the corrector's own identity, time and resulting
   * version go into a correction row, so the entry's original content and the
   * original author stay readable however many corrections follow. A command based
   * on an older version writes nothing and answers the server's current entry.
   *
   * The correction never touches the entry's event date: the event still happened
   * when it happened, and the correction keeps its own recording time in the
   * correction row.
   */
  correctEntry(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    entryId: string,
    command: CorrectHistoryCommand,
    actor: HistoryActor,
    nowMs: number,
  ): HistoryCommandOutcome {
    const apply = this.database.transaction((): HistoryCommandOutcome => {
      const existing = this.readCommand(ownerId, CORRECT_HISTORY_ENTRY_OPERATION, idempotencyKey);
      if (existing !== undefined) {
        return this.replay(existing, fingerprint);
      }
      if (!this.projectExists(projectId)) {
        return { result: 'not_found' };
      }

      const row = this.database.prepare(SELECT_ENTRY_SQL).get(projectId, entryId) as
        | EntryRow
        | undefined;
      if (row === undefined || this.isDeleted(entryId)) {
        return { result: 'entry_not_found' };
      }
      if (row.version !== command.expectedVersion) {
        return {
          result: 'version_conflict',
          expectedVersion: command.expectedVersion,
          current: this.entryView(row),
        };
      }

      const now = new Date(nowMs).toISOString();
      const version = row.version + 1;
      const beforeText = row.text;
      // The correction records what it replaced, before the entry takes the new text.
      this.database
        .prepare(INSERT_CORRECTION_SQL)
        .run(entryId, version, row.text, actor.type, actor.id, actor.name, actor.source, now);
      this.database.prepare(UPDATE_ENTRY_TEXT_SQL).run(command.text, version, now, projectId, entryId);
      logUpdate(
        this.database,
        {
          projectId,
          recordedAtMs: nowMs,
          actor: changeActorOf(actor),
          operation: CORRECT_HISTORY_ENTRY_OPERATION,
        },
        'history',
        entryId,
        { text: beforeText },
        { text: command.text },
      );
      const effect = this.entryEffect(projectId, entryId);
      this.registerCommand(
        ownerId,
        CORRECT_HISTORY_ENTRY_OPERATION,
        idempotencyKey,
        projectId,
        entryId,
        fingerprint,
        effect,
        now,
      );

      return { result: 'applied', effect };
    });

    return apply.immediate();
  }

  /**
   * Marks one visible entry as deleted.
   *
   * The original row, its corrections and earlier command snapshots stay in
   * place. A replay returns the first deletion effect without changing the
   * stored time, version or deletion count. A stale version of a still-visible
   * entry writes nothing and answers the current entry.
   */
  deleteEntry(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    projectId: string,
    entryId: string,
    command: DeleteHistoryCommand,
    nowMs: number,
    actor?: HistoryActor,
  ): HistoryDeletionOutcome {
    const writer: HistoryActor = actor ?? { type: 'owner', id: ownerId, name: null, source: 'panel' };
    const apply = this.database.transaction((): HistoryDeletionOutcome => {
      const existing = this.readCommand(ownerId, DELETE_HISTORY_ENTRY_OPERATION, idempotencyKey);
      if (existing !== undefined) {
        return this.replayDeletion(existing, fingerprint);
      }
      if (!this.projectExists(projectId)) {
        return { result: 'not_found' };
      }

      const row = this.database.prepare(SELECT_ENTRY_SQL).get(projectId, entryId) as
        | EntryRow
        | undefined;
      if (row === undefined || this.isDeleted(entryId)) {
        return { result: 'entry_not_found' };
      }
      if (row.version !== command.expectedVersion) {
        return {
          result: 'version_conflict',
          expectedVersion: command.expectedVersion,
          current: this.entryView(row),
        };
      }

      const visible = readHistoryLogState(this.database, projectId, entryId);
      if (visible === undefined) {
        throw new Error('The history entry disappeared inside its own write transaction.');
      }
      const now = new Date(nowMs).toISOString();
      this.database.prepare(INSERT_DELETION_SQL).run(entryId, ownerId, now);
      logDeletion(
        this.database,
        {
          projectId,
          recordedAtMs: nowMs,
          actor: changeActorOf(writer),
          operation: DELETE_HISTORY_ENTRY_OPERATION,
        },
        'history',
        entryId,
        visible,
      );
      const effect: HistoryDeletionEffect = {
        entryId,
        version: row.version,
        deletedAt: now,
        deletedBy: ownerId,
      };
      this.registerCommand(
        ownerId,
        DELETE_HISTORY_ENTRY_OPERATION,
        idempotencyKey,
        projectId,
        entryId,
        fingerprint,
        effect,
        now,
      );

      return { result: 'applied', effect };
    });

    return apply.immediate();
  }

  /**
   * Answers a command already stored under this key.
   *
   * The same fingerprint replays the stored entry as it was written; a different
   * command under the same key is refused, and the two answers stay
   * distinguishable so the panel can say which one happened.
   */
  private replay(existing: HistoryCommandRow, fingerprint: string): HistoryCommandOutcome {
    if (existing.request_fingerprint !== fingerprint) {
      return { result: 'idempotency_conflict' };
    }
    return { result: 'replayed', effect: readHistorySnapshot(existing.result_snapshot) };
  }

  private replayDeletion(
    existing: HistoryCommandRow,
    fingerprint: string,
  ): HistoryDeletionOutcome {
    if (existing.request_fingerprint !== fingerprint) {
      return { result: 'idempotency_conflict' };
    }
    return { result: 'replayed', effect: readDeletionSnapshot(existing.result_snapshot) };
  }

  private replayGroup(existing: GroupCommandRow, fingerprint: string): HistoryGroupOutcome {
    if (existing.request_fingerprint !== fingerprint) {
      return { result: 'idempotency_conflict' };
    }
    return { result: 'replayed', effect: readGroupSnapshot(existing.result_snapshot) };
  }

  private isDeleted(entryId: string): boolean {
    return this.database.prepare(SELECT_DELETION_SQL).get(entryId) !== undefined;
  }

  private projectExists(projectId: string): boolean {
    return this.database.prepare(SELECT_PROJECT_EXISTS_SQL).get(projectId) !== undefined;
  }

  private readCommand(
    ownerId: string,
    operation: string,
    idempotencyKey: string,
  ): HistoryCommandRow | undefined {
    return this.database
      .prepare(SELECT_HISTORY_COMMAND_SQL)
      .get(ownerId, operation, idempotencyKey) as HistoryCommandRow | undefined;
  }

  private readGroupCommand(ownerId: string, idempotencyKey: string): GroupCommandRow | undefined {
    return this.database
      .prepare(SELECT_GROUP_COMMAND_SQL)
      .get(ownerId, APPEND_HISTORY_ENTRIES_OPERATION, idempotencyKey) as GroupCommandRow | undefined;
  }

  private registerCommand(
    ownerId: string,
    operation: string,
    idempotencyKey: string,
    projectId: string,
    entryId: string,
    fingerprint: string,
    effect: ProjectHistoryEntryView | HistoryDeletionEffect,
    now: string,
  ): void {
    this.database
      .prepare(INSERT_HISTORY_COMMAND_SQL)
      .run(
        ownerId,
        operation,
        idempotencyKey,
        projectId,
        entryId,
        fingerprint,
        JSON.stringify(effect),
        now,
      );
  }

  /** The newest stored state of one entry, read inside the command's transaction. */
  private entryEffect(projectId: string, entryId: string): ProjectHistoryEntryView {
    const row = this.database.prepare(SELECT_ENTRY_SQL).get(projectId, entryId) as
      | EntryRow
      | undefined;
    if (row === undefined) {
      throw new Error('The history entry disappeared inside its own write transaction.');
    }
    return this.entryView(row);
  }

  private entryView(row: EntryRow): ProjectHistoryEntryView {
    const corrections = this.database
      .prepare(SELECT_CORRECTIONS_SQL)
      .all(row.id) as CorrectionRow[];
    return toEntryView(row, corrections);
  }
}