import { createPublicKey, randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import type { OwnerApprovalRepository } from './approvals.js';

/**
 * The only key algorithm a device may register with.
 *
 * Ed25519 is a fixed-size signature scheme with a small public key, so a
 * credential is short enough to travel through a tool argument and a stored key
 * is cheap to validate. Nothing here performs a key agreement or stores a secret.
 */
export const DEVICE_KEY_ALGORITHM = 'ed25519' as const;

/** Upper bound on the device label, counted in Unicode code points. */
export const DEVICE_LABEL_MAX_CHARACTERS = 80;

/** Characters a label may not contain: they would break a line-oriented log. */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/** One registered device as every administrative read presents it. */
export interface McpDeviceRecord {
  readonly id: string;
  readonly label: string;
  readonly algorithm: typeof DEVICE_KEY_ALGORITHM;
  readonly publicKey: string;
  readonly registeredAt: string;
  readonly approvalId: string;
  readonly revokedAt: string | null;
}

/** What one registration produced. */
export type RegisterDeviceOutcome =
  | { readonly result: 'registered'; readonly device: McpDeviceRecord }
  | { readonly result: 'not_approved' }
  | { readonly result: 'duplicate_id' }
  | { readonly result: 'duplicate_key' }
  | { readonly result: 'invalid_key' };

/** What one revoke produced. */
export type RevokeDeviceOutcome =
  | { readonly result: 'revoked'; readonly device: McpDeviceRecord }
  | { readonly result: 'already_revoked'; readonly device: McpDeviceRecord }
  | { readonly result: 'not_found' };

interface DeviceRow {
  id: string;
  label: string;
  key_algorithm: string;
  public_key: string;
  registered_at: string;
  approval_id: string;
  revoked_at: string | null;
}

const SELECT_DEVICES_SQL = `
  SELECT id, label, key_algorithm, public_key, registered_at, approval_id, revoked_at
  FROM mcp_device
  ORDER BY registered_at DESC, id ASC
`;

const SELECT_DEVICE_BY_ID_SQL = `
  SELECT id, label, key_algorithm, public_key, registered_at, approval_id, revoked_at
  FROM mcp_device
  WHERE id = ?
`;

const SELECT_DEVICE_BY_APPROVAL_SQL = `
  SELECT id, label, key_algorithm, public_key, registered_at, approval_id, revoked_at
  FROM mcp_device
  WHERE approval_id = ?
`;

const INSERT_DEVICE_SQL = `
  INSERT INTO mcp_device
    (id, label, key_algorithm, public_key, registered_at, approval_id, revoked_at)
  VALUES (?, ?, ?, ?, ?, ?, NULL)
`;

const REVOKE_DEVICE_SQL = `
  UPDATE mcp_device
  SET revoked_at = ?
  WHERE id = ? AND revoked_at IS NULL
`;

/**
 * Reads one device label.
 *
 * The label is trimmed and bounded; a blank value, one over the bound or one
 * carrying a control character is refused instead of being stored. Labels are
 * shown next to a binding, never used to identify a device.
 */
export function readDeviceLabel(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || CONTROL_CHARACTER.test(trimmed)) {
    return undefined;
  }
  return [...trimmed].length > DEVICE_LABEL_MAX_CHARACTERS ? undefined : trimmed;
}

/**
 * Whether the value is the base64url SPKI encoding of one Ed25519 public key.
 *
 * The check decodes the key with the platform's own parser and then confirms the
 * algorithm, so a key of another type or a truncated buffer cannot be stored as
 * an Ed25519 device key.
 */
export function isEd25519PublicKey(raw: string): boolean {
  if (!/^[A-Za-z0-9_-]+$/.test(raw)) {
    return false;
  }
  try {
    const key = createPublicKey({ key: Buffer.from(raw, 'base64url'), format: 'der', type: 'spki' });
    return key.asymmetricKeyType === 'ed25519';
  } catch {
    return false;
  }
}

function toRecord(row: DeviceRow): McpDeviceRecord {
  return {
    id: row.id,
    label: row.label,
    algorithm: DEVICE_KEY_ALGORITHM,
    publicKey: row.public_key,
    registeredAt: row.registered_at,
    approvalId: row.approval_id,
    revokedAt: row.revoked_at,
  };
}

/**
 * Reads and writes the registered devices.
 *
 * A device row holds the public key and the registration state only. The private
 * key never reaches this table: it stays in the owner's local state directory, so
 * copying the database (or the repository) grants nothing.
 *
 * Registration is the application of an owner approval. The row and its approval
 * are read in one transaction, and the approval must still be approved as a whole
 * — so access to the local command, the process files or the private key is not
 * what creates a device; the owner's decision is.
 *
 * Revocation is read on every verification instead of at startup, which is what
 * makes a withdrawl effective in a session that is already open.
 */
export class McpDeviceRepository {
  private readonly database: SqliteDatabase;
  private readonly approvals: OwnerApprovalRepository;

  constructor(database: SqliteDatabase, approvals: OwnerApprovalRepository) {
    this.database = database;
    this.approvals = approvals;
  }

  /**
   * Registers one device by applying the owner's approval of exactly this key.
   *
   * The caller has already validated the label and the key shape; both rules are
   * repeated here and by the schema, so a row cannot be stored without them.
   */
  register(input: {
    readonly label: string;
    readonly publicKey: string;
    readonly approvalId: string;
    readonly nowMs: number;
  }): RegisterDeviceOutcome {
    if (!isEd25519PublicKey(input.publicKey)) {
      return { result: 'invalid_key' };
    }

    const record: McpDeviceRecord = {
      id: randomUUID(),
      // The caller has read the label through `readDeviceLabel`; trimming again
      // keeps a directly constructed call from storing padding around it.
      label: input.label.trim(),
      algorithm: DEVICE_KEY_ALGORITHM,
      publicKey: input.publicKey,
      registeredAt: new Date(input.nowMs).toISOString(),
      approvalId: input.approvalId,
      revokedAt: null,
    };

    const register = this.database.transaction((): RegisterDeviceOutcome => {
      // The approval has to be approved for this very key and label, still
      // undecided-until-now and unexpired. Anything else creates nothing.
      const approval = this.approvals.find(input.approvalId);
      if (
        approval === undefined ||
        approval.decision !== 'approved' ||
        approval.operation !== 'register_device' ||
        approval.payload['label'] !== record.label ||
        approval.payload['publicKey'] !== record.publicKey ||
        !this.approvals.isApproved(input.approvalId)
      ) {
        return { result: 'not_approved' };
      }

      try {
        this.database
          .prepare(INSERT_DEVICE_SQL)
          .run(
            record.id,
            record.label,
            record.algorithm,
            record.publicKey,
            record.registeredAt,
            record.approvalId,
          );
      } catch (error) {
        const message = (error as Error).message;
        // The two unique constraints answer their own name; any other failure is
        // a real fault and is rethrown for the caller to report.
        if (message.includes('mcp_device.public_key')) {
          return { result: 'duplicate_key' };
        }
        if (message.includes('mcp_device.id') || message.includes('mcp_device.approval_id')) {
          return { result: 'duplicate_id' };
        }
        throw error;
      }

      return { result: 'registered', device: record };
    });

    return register.immediate();
  }

  /** Every device as metadata, newest registration first. Never includes a secret. */
  list(): McpDeviceRecord[] {
    const rows = this.database.prepare(SELECT_DEVICES_SQL).all() as DeviceRow[];
    return rows.map(toRecord);
  }

  /** One device by its stable id, revoked or not. */
  find(deviceId: string): McpDeviceRecord | undefined {
    const row = this.database.prepare(SELECT_DEVICE_BY_ID_SQL).get(deviceId) as DeviceRow | undefined;
    return row === undefined ? void 0 : toRecord(row);
  }

  /** The device one approval created, if that approval has been applied. */
  findByApproval(approvalId: string): McpDeviceRecord | undefined {
    const row = this.database.prepare(SELECT_DEVICE_BY_APPROVAL_SQL).get(approvalId) as DeviceRow | undefined;
    return row === undefined ? void 0 : toRecord(row);
  }

  /**
   * Revokes one device by its stable id.
   *
   * Revocation is the owner withdrawing trust in a device they already approved,
   * so it needs no new approval: it only ever removes access. The first revoke
   * writes the time; a repeated call reports the time already stored instead of
   * writing a second one, so the metadata stays a record of when confirmation
   * actually stopped being possible.
   */
  revoke(deviceId: string, nowMs: number): RevokeDeviceOutcome {
    const revoke = this.database.transaction((): RevokeDeviceOutcome => {
      const row = this.database.prepare(SELECT_DEVICE_BY_ID_SQL).get(deviceId) as DeviceRow | undefined;
      if (row === undefined) {
        return { result: 'not_found' };
      }
      if (row.revoked_at !== null) {
        return { result: 'already_revoked', device: toRecord(row) };
      }

      this.database.prepare(REVOKE_DEVICE_SQL).run(new Date(nowMs).toISOString(), deviceId);
      const updated = this.database.prepare(SELECT_DEVICE_BY_ID_SQL).get(deviceId) as DeviceRow;
      return { result: 'revoked', device: toRecord(updated) };
    });

    return revoke.immediate();
  }
}
