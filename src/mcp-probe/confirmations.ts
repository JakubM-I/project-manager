import { randomUUID } from 'node:crypto';

export type ConfirmationStatus =
  | 'pending'
  | 'accepted'
  | 'declined'
  | 'cancelled'
  | 'expired'
  | 'unconfirmed'
  | 'invalid';

/**
 * One confirmation the server is waiting for. The record is the server-side
 * binding between an authenticated call, a marker identifier and the single
 * form request that was sent for it.
 */
export interface ConfirmationRecord {
  readonly id: string;
  readonly probeId: string;
  readonly clientId: string;
  readonly createdAtMs: number;
  readonly expiresAtMs: number;
  status: ConfirmationStatus;
}

/** Settled and expired records are kept only long enough to explain a late retry. */
const RECORD_RETENTION_MS = 600_000;

/** In-process store of pending confirmations for a single probe run. */
export class ConfirmationStore {
  private readonly records = new Map<string, ConfirmationRecord>();
  private readonly ttlMs: number;

  constructor(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  /**
   * Opens one pending confirmation for a marker identifier. A refusal or an
   * expiry does not block a fresh attempt: each call gets its own record.
   */
  open(probeId: string, clientId: string, nowMs: number): ConfirmationRecord {
    const record: ConfirmationRecord = {
      id: randomUUID(),
      probeId,
      clientId,
      createdAtMs: nowMs,
      expiresAtMs: nowMs + this.ttlMs,
      status: 'pending',
    };

    this.records.set(record.id, record);
    return record;
  }

  get(id: string): ConfirmationRecord | undefined {
    return this.records.get(id);
  }

  isExpired(record: ConfirmationRecord, nowMs: number): boolean {
    return nowMs >= record.expiresAtMs;
  }

  /**
   * Settles a pending confirmation at most once. A second attempt on the same
   * record is refused, so a replayed protocol answer cannot write twice.
   */
  settle(record: ConfirmationRecord, status: ConfirmationStatus): boolean {
    if (record.status !== 'pending') {
      return false;
    }

    record.status = status;
    return true;
  }

  /**
   * Expires overdue pending records and drops long-settled ones, so a leaked or
   * abandoned confirmation cannot be reused and the store does not grow.
   */
  prune(nowMs: number): void {
    for (const [id, record] of this.records) {
      if (record.status === 'pending') {
        if (nowMs >= record.expiresAtMs) {
          record.status = 'expired';
        }
        continue;
      }

      if (nowMs - record.expiresAtMs >= RECORD_RETENTION_MS) {
        this.records.delete(id);
      }
    }
  }
}

/** The integrity-protected payload carried in the multi-round-trip `requestState`. */
export interface PendingConsentState {
  readonly confirmationId: string;
  readonly probeId: string;
  readonly expiresAtMs: number;
}
