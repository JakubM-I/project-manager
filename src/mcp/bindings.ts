import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import type { OwnerApprovalRepository } from './approvals.js';

/** Length of a directory identity hash in lowercase hex. */
export const DIRECTORY_ID_LENGTH = 64;

/** One binding as the registry and the administrative reads present it. */
export interface DirectoryBindingRecord {
  readonly id: string;
  readonly projectId: string;
  readonly deviceId: string;
  readonly directoryId: string;
  readonly establishedAt: string;
  readonly approvalId: string;
  readonly supersededAt: string | null;
}

/** What one explicit binding produced. */
export type EstablishBindingOutcome =
  | { readonly result: 'established'; readonly binding: DirectoryBindingRecord }
  | { readonly result: 'unknown_project' }
  /**
   * The device named in the request is no longer registered or no longer active.
   *
   * A revoke between the request and the owner decision must not produce a
   * binding: the effect is refused inside the same transaction that would have
   * written it, so neither the binding nor an applied decision is left behind.
   */
  | { readonly result: 'device_unknown' }
  | { readonly result: 'device_revoked' }
  | { readonly result: 'not_approved' };

interface BindingRow {
  id: string;
  project_id: string;
  device_id: string;
  directory_id: string;
  established_at: string;
  approval_id: string;
  superseded_at: string | null;
}

const SELECT_BINDINGS_SQL = `
  SELECT id, project_id, device_id, directory_id, established_at, approval_id, superseded_at
  FROM project_directory_binding
  ORDER BY established_at DESC, id ASC
`;

const SELECT_ACTIVE_BINDINGS_SQL = `
  SELECT id, project_id, device_id, directory_id, established_at, approval_id, superseded_at
  FROM project_directory_binding
  WHERE superseded_at IS NULL
  ORDER BY established_at DESC, id ASC
`;

const SELECT_ACTIVE_FOR_DIRECTORY_SQL = `
  SELECT id, project_id, device_id, directory_id, established_at, approval_id, superseded_at
  FROM project_directory_binding
  WHERE device_id = ? AND directory_id = ? AND superseded_at IS NULL
`;

const SELECT_BY_ID_SQL = `
  SELECT id, project_id, device_id, directory_id, established_at, approval_id, superseded_at
  FROM project_directory_binding
  WHERE id = ?
`;

const SELECT_BY_APPROVAL_SQL = `
  SELECT id, project_id, device_id, directory_id, established_at, approval_id, superseded_at
  FROM project_directory_binding
  WHERE approval_id = ?
`;

const SUPERSEDE_DIRECTORY_SQL = `
  UPDATE project_directory_binding
  SET superseded_at = ?
  WHERE device_id = ? AND directory_id = ? AND superseded_at IS NULL
`;

const INSERT_BINDING_SQL = `
  INSERT INTO project_directory_binding
    (id, project_id, device_id, directory_id, established_at, approval_id, superseded_at)
  VALUES (?, ?, ?, ?, ?, ?, NULL)
`;

function toRecord(row: BindingRow): DirectoryBindingRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    deviceId: row.device_id,
    directoryId: row.directory_id,
    establishedAt: row.established_at,
    approvalId: row.approval_id,
    supersededAt: row.superseded_at,
  };
}

/**
 * Reads and writes the directory bindings the server knows.
 *
 * A binding is one directory identity bound to one project by one device. The
 * directory identity is a hash computed on the device, so this table never holds
 * a path: a server on another machine can verify a binding without learning
 * anything about the owner's file system.
 *
 * Establishing a binding is the application of an owner approval, and it
 * supersedes that directory's previous binding in the same transaction while
 * touching no other row. That is what keeps a second directory's binding and the
 * project card unchanged when one directory is rewired.
 */
export class DirectoryBindingRepository {
  private readonly database: SqliteDatabase;
  private readonly approvals: OwnerApprovalRepository;

  constructor(database: SqliteDatabase, approvals: OwnerApprovalRepository) {
    this.database = database;
    this.approvals = approvals;
  }

  /** Every binding, active or superseded, newest first. */
  list(): DirectoryBindingRecord[] {
    const rows = this.database.prepare(SELECT_BINDINGS_SQL).all() as BindingRow[];
    return rows.map(toRecord);
  }

  /** Every binding that still confirms anything, newest first. */
  listActive(): DirectoryBindingRecord[] {
    const rows = this.database.prepare(SELECT_ACTIVE_BINDINGS_SQL).all() as BindingRow[];
    return rows.map(toRecord);
  }

  /** The active binding of one directory on one device, if there is one. */
  findActive(deviceId: string, directoryId: string): DirectoryBindingRecord | undefined {
    const row = this.database
      .prepare(SELECT_ACTIVE_FOR_DIRECTORY_SQL)
      .get(deviceId, directoryId) as BindingRow | undefined;
    return row === undefined ? void 0 : toRecord(row);
  }

  find(bindingId: string): DirectoryBindingRecord | undefined {
    const row = this.database.prepare(SELECT_BY_ID_SQL).get(bindingId) as BindingRow | undefined;
    return row === undefined ? void 0 : toRecord(row);
  }

  /** The binding one approval created, if that approval has been applied. */
  findByApproval(approvalId: string): DirectoryBindingRecord | undefined {
    const row = this.database.prepare(SELECT_BY_APPROVAL_SQL).get(approvalId) as BindingRow | undefined;
    return row === undefined ? void 0 : toRecord(row);
  }

  /**
   * Establishes one explicit binding and supersedes the directory's previous one.
   *
   * The effect only lands for an owner approval that names this project, device
   * and directory. The approval, the supersede and the insert run in one
   * transaction, so an interrupted bind leaves either the previous binding or the
   * new one, never both and never neither.
   */
  establish(input: {
    readonly projectId: string;
    readonly deviceId: string;
    readonly directoryId: string;
    readonly approvalId: string;
    readonly bindingId?: string;
    readonly nowMs: number;
  }): EstablishBindingOutcome {
    if (input.directoryId.length !== DIRECTORY_ID_LENGTH) {
      throw new Error('the directory identity must be a 64-character hex string');
    }

    const establish = this.database.transaction((): EstablishBindingOutcome => {
      const project = this.database
        .prepare('SELECT id FROM projects WHERE id = ?')
        .get(input.projectId) as { id: string } | undefined;
      if (project === undefined) {
        return { result: 'unknown_project' };
      }

      // A device revoked between the request and the owner decision cannot gain
      // a new active binding. The check is inside this transaction, so a
      // revocation committed before it is always seen.
      const device = this.database
        .prepare('SELECT id, revoked_at FROM mcp_device WHERE id = ?')
        .get(input.deviceId) as { id: string; revoked_at: string | null } | undefined;
      if (device === undefined) {
        return { result: 'device_unknown' };
      }
      if (device.revoked_at !== null) {
        return { result: 'device_revoked' };
      }

      const approval = this.approvals.find(input.approvalId);
      if (
        approval === undefined ||
        approval.decision !== 'approved' ||
        approval.operation !== 'bind_directory' ||
        approval.payload['projectId'] !== input.projectId ||
        approval.payload['deviceId'] !== input.deviceId ||
        approval.payload['directoryId'] !== input.directoryId ||
        !this.approvals.isApproved(input.approvalId)
      ) {
        return { result: 'not_approved' };
      }

      const establishedAt = new Date(input.nowMs).toISOString();
      this.database
        .prepare(SUPERSEDE_DIRECTORY_SQL)
        .run(establishedAt, input.deviceId, input.directoryId);

      const binding: DirectoryBindingRecord = {
        id: input.bindingId ?? randomUUID(),
        projectId: input.projectId,
        deviceId: input.deviceId,
        directoryId: input.directoryId,
        establishedAt,
        approvalId: input.approvalId,
        supersededAt: null,
      };

      this.database
        .prepare(INSERT_BINDING_SQL)
        .run(
          binding.id,
          binding.projectId,
          binding.deviceId,
          binding.directoryId,
          binding.establishedAt,
          binding.approvalId,
        );

      return { result: 'established', binding };
    });

    return establish.immediate();
  }
}
