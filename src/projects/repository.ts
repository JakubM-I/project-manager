import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import type { CreateProjectInput } from './create-request.js';
import { isProjectStatus, type ProjectView } from './project.js';

/**
 * The name recorded for the create operation in the idempotency register.
 *
 * The key is scoped to this operation together with the owner, so a later kind
 * of command can reuse the same key spelling without colliding.
 */
export const CREATE_PROJECT_OPERATION = 'create_project';

interface ProjectRow {
  id: string;
  name: string;
  status: string;
  description: string | null;
  current_state: string | null;
  created_at: string | null;
  created_by: string | null;
}

interface CreateCommandRow {
  request_fingerprint: string;
  project_id: string;
  result_snapshot: string;
}

/** What one create command produced, in the terms the route answers with. */
export type CreateProjectOutcome =
  | { readonly result: 'created'; readonly project: ProjectView }
  | { readonly result: 'replayed'; readonly project: ProjectView }
  | { readonly result: 'conflict' };

const PROJECT_COLUMNS = `
  id, name, status, description, current_state, created_at, created_by
`;

// Records without a creation date sort last; `id` resolves a tie between two
// records of the same instant so the order is stable across reads.
const SELECT_PROJECTS_SQL = `
  SELECT${PROJECT_COLUMNS}
  FROM projects
  ORDER BY created_at DESC NULLS LAST, id ASC
`;

const SELECT_PROJECT_BY_ID_SQL = `
  SELECT${PROJECT_COLUMNS}
  FROM projects
  WHERE id = ?
`;

const INSERT_PROJECT_SQL = `
  INSERT INTO projects (id, name, status, description, current_state, created_at, created_by)
  VALUES (?, ?, ?, ?, ?, ?, ?)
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

/**
 * The schema restricts `status` to the four V1 values, so a stored row always
 * carries one of them; the narrow cast keeps the view free of a second default.
 */
function toProjectView(row: ProjectRow): ProjectView {
  return {
    id: row.id,
    name: row.name,
    status: row.status as ProjectView['status'],
    description: row.description,
    currentState: row.current_state,
    createdAt: row.created_at,
    createdBy: row.created_by,
  };
}

function optionalString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

/**
 * Reads back the answer stored with a create command.
 *
 * The snapshot is written by this module only, so a shape that does not match
 * means the register was changed outside this code; that is a failure, not an
 * answer, and it must not be reported as a successful replay.
 */
function readSnapshot(snapshot: string): ProjectView {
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

  return { id, name, status, description, currentState, createdAt, createdBy };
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

  /** Every project, in the documented order, with the fields the card exposes. */
  listProjects(): ProjectView[] {
    const rows = this.database.prepare(SELECT_PROJECTS_SQL).all() as ProjectRow[];
    return rows.map(toProjectView);
  }

  /**
   * Reads one project by the exact stored id.
   *
   * The id is treated as an opaque string, so a project created before the UUID
   * convention is still found by the identifier it already had.
   */
  findProject(id: string): ProjectView | undefined {
    const row = this.database.prepare(SELECT_PROJECT_BY_ID_SQL).get(id) as ProjectRow | undefined;
    return row === undefined ? undefined : toProjectView(row);
  }

  /**
   * Creates a project once per idempotency key.
   *
   * The command lookup, the project insert and the command insert run inside one
   * write-locked transaction, so a concurrent or repeated retry either sees the
   * stored command or waits for it instead of creating a second project. A
   * failure anywhere in the transaction rolls back both rows and leaves the key
   * unused.
   */
  createProject(
    ownerId: string,
    idempotencyKey: string,
    fingerprint: string,
    input: CreateProjectInput,
    nowMs: number,
  ): CreateProjectOutcome {
    const create = this.database.transaction((): CreateProjectOutcome => {
      const existing = this.database
        .prepare(SELECT_CREATE_COMMAND_SQL)
        .get(ownerId, CREATE_PROJECT_OPERATION, idempotencyKey) as
        | CreateCommandRow
        | undefined;

      if (existing !== undefined) {
        if (existing.request_fingerprint !== fingerprint) {
          return { result: 'conflict' };
        }
        return { result: 'replayed', project: readSnapshot(existing.result_snapshot) };
      }

      const id = randomUUID();
      const createdAt = new Date(nowMs).toISOString();
      const project: ProjectView = {
        id,
        name: input.name,
        status: input.status,
        description: input.description,
        currentState: input.currentState,
        createdAt,
        createdBy: ownerId,
      };

      this.database
        .prepare(INSERT_PROJECT_SQL)
        .run(
          id,
          project.name,
          project.status,
          project.description,
          project.currentState,
          project.createdAt,
          project.createdBy,
        );
      this.database
        .prepare(INSERT_CREATE_COMMAND_SQL)
        .run(
          ownerId,
          CREATE_PROJECT_OPERATION,
          idempotencyKey,
          fingerprint,
          id,
          JSON.stringify(project),
          createdAt,
        );

      return { result: 'created', project };
    });

    return create.immediate();
  }
}
