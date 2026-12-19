import { createHash, randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';

/**
 * The changes a local tool may ask the owner to approve.
 *
 * There are two, because the two are the only changes this task makes: a device
 * that may sign, and a directory bound to a project. Everything else is a read.
 */
export const APPROVAL_OPERATIONS = ['register_device', 'bind_directory'] as const;

export type ApprovalOperation = (typeof APPROVAL_OPERATIONS)[number];

/**
 * How long a request stays decidable.
 *
 * A request names facts the owner should still recognise when they approve it, so
 * it expires instead of waiting indefinitely. An expired request can only be
 * repeated, which is exactly the "ponowienie dotyczy istniejącego projektu" rule.
 */
export const APPROVAL_TTL_MS = 30 * 60_000;

/** What one approval row holds, as the local tool and the panel read it. */
export interface OwnerApproval {
  readonly id: string;
  readonly operation: ApprovalOperation;
  readonly payload: Record<string, unknown>;
  readonly fingerprint: string;
  readonly summary: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly decidedAt: string | null;
  readonly decision: 'approved' | 'declined' | null;
  /**
   * Why an approved request has no effect.
   *
   * A revoke between the request and the owner decision refuses the effect with
   * `device_revoked`; the decision stays on record so the helper can read that
   * the request will never produce local state.
   */
  readonly effectRefusal: 'device_revoked' | 'device_unknown' | null;
  /** The MCP client that submitted the request. Status reads answer only this client. */
  readonly tokenId: string;
  /** The helper's idempotency key for this client. */
  readonly requestKey: string;
}

/** What submitting one request produced. */
export type SubmitApprovalOutcome =
  | { readonly result: 'submitted'; readonly approval: OwnerApproval; readonly replayed: boolean }
  | { readonly result: 'conflict' };

/** What one decision produced. */
export type ApprovalOutcome =
  | { readonly result: 'approved'; readonly approval: OwnerApproval }
  | { readonly result: 'declined'; readonly approval: OwnerApproval }
  | { readonly result: 'already_decided'; readonly approval: OwnerApproval }
  | { readonly result: 'expired'; readonly approval: OwnerApproval }
  /**
   * The owner decided a request whose content no longer matches what was shown.
   *
   * It is a refusal of its own, not an expiry: the request is still live, but its
   * approved content was changed and cannot be approved under the old identifier.
   */
  | { readonly result: 'content_changed'; readonly approval: OwnerApproval }
  | { readonly result: 'not_found' };

interface ApprovalRow {
  id: string;
  operation: string;
  payload: string;
  fingerprint: string;
  summary: string;
  created_at: string;
  expires_at: string;
  decided_at: string | null;
  decision: string | null;
  effect_refusal: string | null;
  token_id: string;
  request_key: string;
}

const APPROVAL_COLUMNS = `
  id, operation, payload, fingerprint, summary, created_at, expires_at, decided_at, decision,
  effect_refusal, token_id, request_key
`;

const SELECT_APPROVAL_SQL = `
  SELECT ${APPROVAL_COLUMNS}
  FROM mcp_owner_approval
  WHERE id = ?
`;

const SELECT_BY_REQUEST_SQL = `
  SELECT ${APPROVAL_COLUMNS}
  FROM mcp_owner_approval
  WHERE token_id = ? AND request_key = ?
`;

const SELECT_PENDING_SQL = `
  SELECT ${APPROVAL_COLUMNS}
  FROM mcp_owner_approval
  WHERE decision IS NULL AND expires_at > ?
  ORDER BY created_at ASC, id ASC
`;

const INSERT_APPROVAL_SQL = `
  INSERT INTO mcp_owner_approval
    (id, operation, payload, fingerprint, summary, created_at, expires_at, decided_at, decision,
     token_id, request_key)
  VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
`;

const DECIDE_APPROVAL_SQL = `
  UPDATE mcp_owner_approval
  SET decided_at = ?, decision = ?
  WHERE id = ? AND decision IS NULL
`;

const REFUSE_EFFECT_SQL = `
  UPDATE mcp_owner_approval
  SET effect_refusal = ?
  WHERE id = ? AND decision = 'approved' AND effect_refusal IS NULL
`;

// A decided request is kept as the record of what the owner allowed; an expired
// undecided one can never be approved, so it is pruned as new ones are created.
const PRUNE_APPROVALS_SQL = `
  DELETE FROM mcp_owner_approval
  WHERE decision IS NULL AND expires_at <= ?
`;

/**
 * Serializes one payload canonically.
 *
 * The keys are sorted so the same facts always produce the same text and so the
 * same fingerprint, whatever order the caller built the object in. That is what
 * lets the approval be bound to its content: a changed payload is a changed
 * fingerprint.
 */
export function canonicalPayload(payload: Record<string, unknown>): string {
  const sorted = Object.fromEntries(
    Object.entries(payload).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  );
  return JSON.stringify(sorted);
}

/** The fingerprint of one canonical payload. */
export function approvalFingerprint(payload: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalPayload(payload), 'utf8').digest('hex');
}

/** Whether one stored request is the same operation and the same facts. */
function sameRequest(approval: OwnerApproval, operation: ApprovalOperation, fingerprint: string): boolean {
  return approval.operation === operation && approval.fingerprint === fingerprint;
}

function toApproval(row: ApprovalRow): OwnerApproval {
  let payload: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.payload) as unknown;
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    // A row this build cannot read is reported with an empty payload; its
    // fingerprint still has to match before anything is applied.
  }

  return {
    id: row.id,
    operation: row.operation as ApprovalOperation,
    payload,
    fingerprint: row.fingerprint,
    summary: row.summary,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    decidedAt: row.decided_at,
    decision: row.decision === null ? null : (row.decision as 'approved' | 'declined'),
    effectRefusal:
      row.effect_refusal === null
        ? null
        : (row.effect_refusal as 'device_revoked' | 'device_unknown'),
    tokenId: row.token_id,
    requestKey: row.request_key,
  };
}

/**
 * Reads, creates and decides the owner approvals.
 *
 * The repository never applies an effect itself: it records what the owner
 * decided. The device and binding repositories then apply the approved payload in
 * one transaction with the decision, so an approval and its effect cannot
 * disagree.
 */
export class OwnerApprovalRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  /**
   * Records one request for the owner to decide.
   *
   * Nothing else changes: no device becomes usable, no binding becomes active and
   * no marker is written. The answer names the request and the facts it carries,
   * which is what the owner will read before approving.
   */
  /**
   * Records one request, or returns the request this client already submitted
   * under the same key.
   *
   * The same key and the same facts are one operation: a lost response is
   * answered again with the row that was stored. The same key and different
   * facts are a conflict, and nothing new is stored.
   */
  submit(input: {
    readonly operation: ApprovalOperation;
    readonly payload: Record<string, unknown>;
    readonly summary: string;
    readonly nowMs: number;
    readonly tokenId: string;
    readonly requestKey: string;
  }): SubmitApprovalOutcome {
    const fingerprint = approvalFingerprint(input.payload);
    const existing = this.findByRequest(input.tokenId, input.requestKey);
    if (existing !== undefined) {
      return sameRequest(existing, input.operation, fingerprint)
        ? { result: 'submitted', approval: existing, replayed: true }
        : { result: 'conflict' };
    }

    const approval: OwnerApproval = {
      id: randomUUID(),
      operation: input.operation,
      payload: input.payload,
      fingerprint,
      summary: input.summary,
      createdAt: new Date(input.nowMs).toISOString(),
      expiresAt: new Date(input.nowMs + APPROVAL_TTL_MS).toISOString(),
      decidedAt: null,
      decision: null,
      effectRefusal: null,
      tokenId: input.tokenId,
      requestKey: input.requestKey,
    };

    const submit = this.database.transaction((): SubmitApprovalOutcome => {
      this.database.prepare(PRUNE_APPROVALS_SQL).run(approval.createdAt);
      const raced = this.findByRequest(input.tokenId, input.requestKey);
      if (raced !== undefined) {
        return sameRequest(raced, input.operation, fingerprint)
          ? { result: 'submitted', approval: raced, replayed: true }
          : { result: 'conflict' };
      }
      this.database
        .prepare(INSERT_APPROVAL_SQL)
        .run(
          approval.id,
          approval.operation,
          canonicalPayload(approval.payload),
          approval.fingerprint,
          approval.summary,
          approval.createdAt,
          approval.expiresAt,
          approval.tokenId,
          approval.requestKey,
        );
      return { result: 'submitted', approval, replayed: false };
    });

    try {
      return submit.immediate();
    } catch (error) {
      const message = (error as Error).message;
      if (!message.includes('mcp_owner_approval_request') && !message.includes('request_key')) {
        throw error;
      }
      const raced = this.findByRequest(input.tokenId, input.requestKey);
      if (raced === undefined) {
        throw error;
      }
      return sameRequest(raced, input.operation, fingerprint)
        ? { result: 'submitted', approval: raced, replayed: true }
        : { result: 'conflict' };
    }
  }

  /**
   * Records one new request.
   *
   * Callers that already hold a unique key use this. A key that names different
   * facts is a programming error here; the HTTP entry uses `submit` and reports
   * that conflict to the client instead.
   */
  create(input: {
    readonly operation: ApprovalOperation;
    readonly payload: Record<string, unknown>;
    readonly summary: string;
    readonly nowMs: number;
    readonly tokenId: string;
    readonly requestKey: string;
  }): OwnerApproval {
    const submitted = this.submit(input);
    if (submitted.result === 'conflict') {
      throw new Error('a request with this key already names different content');
    }
    return submitted.approval;
  }

  find(approvalId: string): OwnerApproval | undefined {
    const row = this.database.prepare(SELECT_APPROVAL_SQL).get(approvalId) as ApprovalRow | undefined;
    return row === undefined ? void 0 : toApproval(row);
  }

  /** The request this client already submitted under one key, if any. */
  findByRequest(tokenId: string, requestKey: string): OwnerApproval | undefined {
    const row = this.database.prepare(SELECT_BY_REQUEST_SQL).get(tokenId, requestKey) as
      | ApprovalRow
      | undefined;
    return row === undefined ? void 0 : toApproval(row);
  }

  /** Every request the owner can still decide, oldest first. */
  listPending(nowMs: number): OwnerApproval[] {
    const rows = this.database
      .prepare(SELECT_PENDING_SQL)
      .all(new Date(nowMs).toISOString()) as ApprovalRow[];
    return rows.map(toApproval);
  }

  /**
   * Whether one approval is approved as a whole.
   *
   * The fingerprint is compared here as well as at decision time, so a row whose
   * payload was changed after the decision no longer counts as an approval.
   */
  isApproved(approvalId: string): boolean {
    const approval = this.find(approvalId);
    return (
      approval !== undefined &&
      approval.decision === 'approved' &&
      approvalFingerprint(approval.payload) === approval.fingerprint
    );
  }

  /**
   * Records one decision, once.
   *
   * The update only matches an undecided row, so two concurrent approvals cannot
   * both be the one that decided it. The fingerprint is checked before the row is
   * written, so an approval can never cover content the owner did not see.
   */
  decide(input: {
    readonly approvalId: string;
    readonly decision: 'approved' | 'declined';
    readonly expectedFingerprint: string;
    readonly nowMs: number;
  }): ApprovalOutcome {
    const decide = this.database.transaction((): ApprovalOutcome => {
      const row = this.database.prepare(SELECT_APPROVAL_SQL).get(input.approvalId) as
        | ApprovalRow
        | undefined;
      if (row === undefined) {
        return { result: 'not_found' };
      }

      const approval = toApproval(row);
      if (approval.decision !== null) {
        return { result: 'already_decided', approval };
      }
      if (Date.parse(approval.expiresAt) <= input.nowMs) {
        return { result: 'expired', approval };
      }
      // The owner must be deciding the content that was shown, not a payload
      // that changed between the request and the decision.
      if (approval.fingerprint !== input.expectedFingerprint) {
        return { result: 'content_changed', approval };
      }

      this.database
        .prepare(DECIDE_APPROVAL_SQL)
        .run(new Date(input.nowMs).toISOString(), input.decision, input.approvalId);

      const updated = this.database.prepare(SELECT_APPROVAL_SQL).get(input.approvalId) as ApprovalRow;
      return {
        result: input.decision === 'approved' ? 'approved' : 'declined',
        approval: toApproval(updated),
      };
    });

    return decide.immediate();
  }

  /**
   * Records that an approved request will never be applied.
   *
   * This is what a revoke between the request and the owner decision leaves: the
   * approval is a real decision and stays on record, but its effect was refused.
   * The marker is written once, so a repeated approval answers with the refusal it
   * already stored rather than trying the effect again.
   */
  refuseEffect(input: {
    readonly approvalId: string;
    readonly reason: 'device_revoked' | 'device_unknown';
  }): OwnerApproval | undefined {
    const refuse = this.database.transaction((): OwnerApproval | undefined => {
      const current = this.find(input.approvalId);
      if (current === undefined) {
        return undefined;
      }
      if (current.effectRefusal === null) {
        this.database.prepare(REFUSE_EFFECT_SQL).run(input.reason, input.approvalId);
      }
      return this.find(input.approvalId);
    });
    return refuse.immediate();
  }
}
