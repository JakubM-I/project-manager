import { randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import {
  WRITE_CONFIRMATION_DECISIONS,
  WRITE_CONFIRMATION_TTL_MS,
  type WriteConfirmationDecision,
} from './write-confirmations.js';

export const CREATE_CONFIRMATION_TTL_MS = WRITE_CONFIRMATION_TTL_MS;
export const CREATE_CONFIRMATION_DECISIONS = WRITE_CONFIRMATION_DECISIONS;
export type CreateConfirmationDecision = WriteConfirmationDecision;

/** One stored confirmation of a protected MCP create. */
export interface CreateConfirmationRecord {
  readonly id: string;
  readonly tokenId: string;
  readonly operation: string;
  readonly fingerprint: string;
  readonly payload: Record<string, unknown>;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly decidedAt: string | null;
  readonly decision: CreateConfirmationDecision | null;
  readonly consumedAt: string | null;
}

interface ConfirmationRow {
  id: string;
  token_id: string;
  operation: string;
  fingerprint: string;
  payload: string;
  created_at: string;
  expires_at: string;
  decided_at: string | null;
  decision: string | null;
  consumed_at: string | null;
}

const SELECT_SQL = `
  SELECT id, token_id, operation, fingerprint, payload, created_at, expires_at,
         decided_at, decision, consumed_at
  FROM mcp_create_confirmation
  WHERE id = ?
`;

const INSERT_SQL = `
  INSERT INTO mcp_create_confirmation
    (id, token_id, operation, fingerprint, payload, created_at, expires_at,
     decided_at, decision, consumed_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL)
`;

const DECIDE_SQL = `
  UPDATE mcp_create_confirmation
  SET decided_at = ?, decision = ?
  WHERE id = ? AND decision IS NULL
`;

const CONSUME_SQL = `
  UPDATE mcp_create_confirmation
  SET consumed_at = ?
  WHERE id = ? AND decision = 'accepted' AND consumed_at IS NULL
`;

const PRUNE_SQL = `
  DELETE FROM mcp_create_confirmation
  WHERE expires_at <= ? AND consumed_at IS NULL AND decision IS NOT NULL AND decision != 'accepted'
`;

function toRecord(row: ConfirmationRow): CreateConfirmationRecord {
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
    operation: row.operation,
    fingerprint: row.fingerprint,
    payload,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    decidedAt: row.decided_at,
    decision: row.decision as CreateConfirmationDecision | null,
    consumedAt: row.consumed_at,
  };
}

export interface OpenCreateConfirmationInput {
  readonly id: string;
  readonly tokenId: string;
  readonly operation: string;
  readonly fingerprint: string;
  readonly payload: Record<string, unknown>;
  readonly nowMs: number;
}

/**
 * Stores the owner confirmations a protected MCP create waits for.
 *
 * Opening a confirmation writes nothing to the registry. A decision is recorded
 * once. The `*Raw` methods run inside the caller's transaction.
 */
export class CreateConfirmationRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  static newId(): string {
    return randomUUID();
  }

  insert(input: OpenCreateConfirmationInput): void {
    const createdAt = new Date(input.nowMs).toISOString();
    const expiresAt = new Date(input.nowMs + CREATE_CONFIRMATION_TTL_MS).toISOString();
    this.database.prepare(PRUNE_SQL).run(createdAt);
    this.database
      .prepare(INSERT_SQL)
      .run(
        input.id,
        input.tokenId,
        input.operation,
        input.fingerprint,
        JSON.stringify(input.payload),
        createdAt,
        expiresAt,
      );
  }

  find(id: string): CreateConfirmationRecord | undefined {
    const row = this.database.prepare(SELECT_SQL).get(id) as ConfirmationRow | undefined;
    return row === undefined ? undefined : toRecord(row);
  }

  decideRaw(id: string, decision: CreateConfirmationDecision, nowMs: number): void {
    this.database.prepare(DECIDE_SQL).run(new Date(nowMs).toISOString(), decision, id);
  }

  decide(
    id: string,
    decision: CreateConfirmationDecision,
    nowMs: number,
  ): CreateConfirmationRecord | undefined {
    const decide = this.database.transaction(() => {
      this.decideRaw(id, decision, nowMs);
      return this.find(id);
    });
    return decide.immediate();
  }

  consumeRaw(id: string, nowMs: number): boolean {
    const result = this.database.prepare(CONSUME_SQL).run(new Date(nowMs).toISOString(), id);
    return result.changes === 1;
  }
}
