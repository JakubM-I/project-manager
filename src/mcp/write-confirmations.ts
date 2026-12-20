import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';

/** How long one owner confirmation stays decidable. */
export const WRITE_CONFIRMATION_TTL_MS = 120_000;

export const WRITE_CONFIRMATION_DECISIONS = [
  'accepted',
  'declined',
  'cancelled',
  'expired',
  'unconfirmed',
  'invalid',
] as const;

export type WriteConfirmationDecision = (typeof WRITE_CONFIRMATION_DECISIONS)[number];

export type WriteConfirmationMode = 'bound' | 'propose';

/** One stored confirmation of a protected MCP write. */
export interface WriteConfirmationRecord {
  readonly id: string;
  readonly tokenId: string;
  readonly projectId: string;
  readonly operation: string;
  readonly fingerprint: string;
  readonly payload: Record<string, unknown>;
  readonly projectStatus: string;
  readonly statusVersion: number;
  readonly mode: WriteConfirmationMode;
  readonly bindingId: string | null;
  readonly deviceId: string | null;
  readonly directoryId: string | null;
  readonly challengeNonce: string | null;
  /** End of the signed credential's validity, as stored when the form opened. */
  readonly attestationExpiresAt: string | null;
  /** End of the challenge's validity, as stored when the form opened. */
  readonly challengeExpiresAt: string | null;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly decidedAt: string | null;
  readonly decision: WriteConfirmationDecision | null;
  readonly consumedAt: string | null;
}

interface ConfirmationRow {
  id: string;
  token_id: string;
  project_id: string;
  operation: string;
  fingerprint: string;
  payload: string;
  project_status: string;
  status_version: number;
  mode: string;
  binding_id: string | null;
  device_id: string | null;
  directory_id: string | null;
  challenge_nonce: string | null;
  attestation_expires_at: string | null;
  challenge_expires_at: string | null;
  created_at: string;
  expires_at: string;
  decided_at: string | null;
  decision: string | null;
  consumed_at: string | null;
}

const SELECT_SQL = `
  SELECT id, token_id, project_id, operation, fingerprint, payload, project_status, status_version,
         mode, binding_id, device_id, directory_id, challenge_nonce, attestation_expires_at,
         challenge_expires_at, created_at, expires_at, decided_at, decision, consumed_at
  FROM mcp_write_confirmation
  WHERE id = ?
`;

const INSERT_SQL = `
  INSERT INTO mcp_write_confirmation
    (id, token_id, project_id, operation, fingerprint, payload, project_status, status_version,
     mode, binding_id, device_id, directory_id, challenge_nonce, attestation_expires_at,
     challenge_expires_at, created_at, expires_at, decided_at, decision, consumed_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)
`;

const DECIDE_SQL = `
  UPDATE mcp_write_confirmation
  SET decided_at = ?, decision = ?
  WHERE id = ? AND decision IS NULL
`;

const CONSUME_SQL = `
  UPDATE mcp_write_confirmation
  SET consumed_at = ?
  WHERE id = ? AND decision = 'accepted' AND consumed_at IS NULL
`;

const PRUNE_SQL = `
  DELETE FROM mcp_write_confirmation
  WHERE expires_at <= ? AND consumed_at IS NULL AND decision IS NOT NULL AND decision != 'accepted'
`;

function toRecord(row: ConfirmationRow): WriteConfirmationRecord {
  let payload: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.payload) as unknown;
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    tokenId: row.token_id,
    projectId: row.project_id,
    operation: row.operation,
    fingerprint: row.fingerprint,
    payload,
    projectStatus: row.project_status,
    statusVersion: row.status_version,
    mode: row.mode as WriteConfirmationMode,
    bindingId: row.binding_id,
    deviceId: row.device_id,
    directoryId: row.directory_id,
    challengeNonce: row.challenge_nonce,
    attestationExpiresAt: row.attestation_expires_at,
    challengeExpiresAt: row.challenge_expires_at,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    decidedAt: row.decided_at,
    decision: row.decision as WriteConfirmationDecision | null,
    consumedAt: row.consumed_at,
  };
}

export interface OpenWriteConfirmationInput {
  readonly id: string;
  readonly tokenId: string;
  readonly projectId: string;
  readonly operation: string;
  readonly fingerprint: string;
  readonly payload: Record<string, unknown>;
  readonly projectStatus: string;
  readonly statusVersion: number;
  readonly mode: WriteConfirmationMode;
  readonly bindingId: string | null;
  readonly deviceId: string | null;
  readonly directoryId: string | null;
  readonly challengeNonce: string | null;
  readonly attestationExpiresAt: string | null;
  readonly challengeExpiresAt: string | null;
  readonly nowMs: number;
}

/**
 * Stores the owner confirmations a protected MCP write waits for.
 *
 * Opening a confirmation writes nothing to the project. A decision is recorded
 * once. The `*Raw` methods are the plain statements the caller runs inside its
 * own transaction, so a form and the authorization it reserves are committed
 * together; the wrapping methods exist for standalone use.
 */
export class WriteConfirmationRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  /** A new confirmation id, generated before the row and its reservation commit. */
  static newId(): string {
    return randomUUID();
  }

  /** Inserts one pending confirmation without opening a transaction. */
  insert(input: OpenWriteConfirmationInput): void {
    const createdAt = new Date(input.nowMs).toISOString();
    const expiresAt = new Date(input.nowMs + WRITE_CONFIRMATION_TTL_MS).toISOString();
    this.database.prepare(PRUNE_SQL).run(createdAt);
    this.database
      .prepare(INSERT_SQL)
      .run(
        input.id,
        input.tokenId,
        input.projectId,
        input.operation,
        input.fingerprint,
        JSON.stringify(input.payload),
        input.projectStatus,
        input.statusVersion,
        input.mode,
        input.bindingId,
        input.deviceId,
        input.directoryId,
        input.challengeNonce,
        input.attestationExpiresAt,
        input.challengeExpiresAt,
        createdAt,
        expiresAt,
      );
  }

  /** Inserts one pending confirmation in its own transaction. */
  open(input: Omit<OpenWriteConfirmationInput, 'id'>): WriteConfirmationRecord {
    const id = WriteConfirmationRepository.newId();
    const open = this.database.transaction(() => {
      this.insert({ ...input, id });
      return this.find(id);
    });
    const stored = open.immediate();
    if (stored === undefined) {
      throw new Error('The write confirmation disappeared after it was stored.');
    }
    return stored;
  }

  find(id: string): WriteConfirmationRecord | undefined {
    const row = this.database.prepare(SELECT_SQL).get(id) as ConfirmationRow | undefined;
    return row === undefined ? undefined : toRecord(row);
  }

  /** Records one decision without opening a transaction. */
  decideRaw(id: string, decision: WriteConfirmationDecision, nowMs: number): void {
    this.database.prepare(DECIDE_SQL).run(new Date(nowMs).toISOString(), decision, id);
  }

  decide(
    id: string,
    decision: WriteConfirmationDecision,
    nowMs: number,
  ): WriteConfirmationRecord | undefined {
    const decide = this.database.transaction(() => {
      this.decideRaw(id, decision, nowMs);
      return this.find(id);
    });
    return decide.immediate();
  }

  /** Consumes an accepted confirmation without opening a transaction. */
  consumeRaw(id: string, nowMs: number): boolean {
    const result = this.database.prepare(CONSUME_SQL).run(new Date(nowMs).toISOString(), id);
    return result.changes === 1;
  }

  consume(id: string, nowMs: number): boolean {
    const consume = this.database.transaction(() => this.consumeRaw(id, nowMs));
    return consume.immediate();
  }
}
