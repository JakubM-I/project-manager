import { randomBytes } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';

/**
 * The purposes a challenge may authorise.
 *
 * A context read and each allowed write have their own purpose. The value is
 * stored and compared on every verification, so a credential issued for one
 * purpose can never confirm another.
 */
export const CHALLENGE_PURPOSES = [
  'read_context',
  'append_history',
  'append_history_entries',
  'update_current_state',
  'complete_step',
  'set_project_status',
  'change_project_link',
  'update_project_context',
] as const;

export type ChallengePurpose = (typeof CHALLENGE_PURPOSES)[number];

/**
 * How long a challenge stays usable.
 *
 * The window is short on purpose: a challenge exists to bind one verification to
 * one authenticated client, not to be stored for later. A credential signed for
 * it is shorter still, so an accepted attestation names an operation the owner's
 * machine performed just now.
 */
export const CHALLENGE_TTL_MS = 5 * 60_000;

/** Entropy of one challenge nonce: 32 random bytes, encoded as base64url. */
const CHALLENGE_ENTROPY_BYTES = 32;

/** One issued challenge, as the issuing tool answers with it. */
export interface IssuedChallenge {
  readonly challenge: string;
  readonly projectId: string;
  readonly purpose: ChallengePurpose;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

/** What one challenge lookup found. */
export type ChallengeState = 'active' | 'used' | 'expired' | 'unknown';

/** One stored challenge row, as the verifier reads it. */
export interface StoredChallenge {
  readonly nonce: string;
  readonly tokenId: string;
  readonly purpose: string;
  readonly projectId: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly consumedAt: string | null;
}

interface ChallengeRow {
  nonce: string;
  token_id: string;
  purpose: string;
  project_id: string;
  issued_at: string;
  expires_at: string;
  consumed_at: string | null;
}

const SELECT_CHALLENGE_SQL = `
  SELECT nonce, token_id, purpose, project_id, issued_at, expires_at, consumed_at
  FROM mcp_binding_challenge
  WHERE nonce = ?
`;

const INSERT_CHALLENGE_SQL = `
  INSERT INTO mcp_binding_challenge
    (id, token_id, purpose, project_id, nonce, issued_at, expires_at, consumed_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
`;

const CONSUME_CHALLENGE_SQL = `
  UPDATE mcp_binding_challenge
  SET consumed_at = ?
  WHERE nonce = ? AND consumed_at IS NULL
`;

// The reservation a write form takes on its challenge: one unused, unexpired
// row can be claimed exactly once, and two concurrent forms cannot both win.
const RESERVE_CHALLENGE_SQL = `
  UPDATE mcp_binding_challenge
  SET consumed_at = ?
  WHERE nonce = ? AND consumed_at IS NULL AND expires_at > ?
`;

// A challenge past its window can never be answered, and a consumed one never
// counts again, so issuing a new challenge drops the rows that are already
// spent. A consumed row is kept until it expires, which keeps the "already used"
// answer accurate instead of turning it into "unknown".
const PRUNE_CHALLENGES_SQL = `
  DELETE FROM mcp_binding_challenge
  WHERE expires_at <= ?
`;

function toStoredChallenge(row: ChallengeRow): StoredChallenge {
  return {
    nonce: row.nonce,
    tokenId: row.token_id,
    purpose: row.purpose,
    projectId: row.project_id,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    consumedAt: row.consumed_at,
  };
}

/**
 * Reads, issues and consumes the binding challenges.
 *
 * A challenge is bound to the authenticated client token that asked for it and
 * to one project. Consumption is a single conditional update, so two concurrent
 * verifications cannot both claim the same challenge: exactly one sees the row
 * as still unused.
 */
export class BindingChallengeRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  /**
   * Issues one challenge for an authenticated client and an existing project.
   *
   * A challenge naming a project the registry does not hold is not issued at all,
   * so the answer never depends on a row that cannot be bound.
   */
  issue(input: {
    readonly tokenId: string;
    readonly projectId: string;
    readonly purpose: ChallengePurpose;
    readonly nowMs: number;
  }): IssuedChallenge | undefined {
    const project = this.database
      .prepare('SELECT id FROM projects WHERE id = ?')
      .get(input.projectId) as { id: string } | undefined;
    if (project === undefined) {
      return undefined;
    }

    const nonce = randomBytes(CHALLENGE_ENTROPY_BYTES).toString('base64url');
    const issuedAt = new Date(input.nowMs).toISOString();
    const expiresAt = new Date(input.nowMs + CHALLENGE_TTL_MS).toISOString();

    const issue = this.database.transaction((): IssuedChallenge => {
      // Every challenge is single-use and short-lived, so the table is pruned as
      // new challenges are issued rather than growing without a bound.
      this.database.prepare(PRUNE_CHALLENGES_SQL).run(issuedAt);

      this.database
        .prepare(INSERT_CHALLENGE_SQL)
        .run(
          randomBytes(16).toString('hex'),
          input.tokenId,
          input.purpose,
          input.projectId,
          nonce,
          issuedAt,
          expiresAt,
        );

      return {
        challenge: nonce,
        projectId: input.projectId,
        purpose: input.purpose,
        issuedAt,
        expiresAt,
      };
    });

    return issue.immediate();
  }

  /**
   * Reads one challenge as the given client and time see it.
   *
   * A challenge issued to another client answers `unknown`, exactly like a value
   * that was never issued, so the endpoint cannot be used to learn whether some
   * other client holds a challenge.
   */
  state(nonce: string, tokenId: string, nowMs: number): ChallengeState {
    const row = this.database.prepare(SELECT_CHALLENGE_SQL).get(nonce) as ChallengeRow | undefined;
    if (row === undefined || row.token_id !== tokenId) {
      return 'unknown';
    }
    if (row.consumed_at !== null) {
      return 'used';
    }
    return Date.parse(row.expires_at) <= nowMs ? 'expired' : 'active';
  }

  /** The stored row for one nonce, whoever it was issued to. */
  find(nonce: string): StoredChallenge | undefined {
    const row = this.database.prepare(SELECT_CHALLENGE_SQL).get(nonce) as ChallengeRow | undefined;
    return row === undefined ? undefined : toStoredChallenge(row);
  }

  /**
   * Marks one challenge used.
   *
   * The update only matches a row that is still unused, so the answer reports
   * whether this call was the one that consumed it. The challenge is not deleted:
   * the row still names the client and project the confirmed operation used.
   */
  consume(nonce: string, nowMs: number): boolean {
    const result = this.database
      .prepare(CONSUME_CHALLENGE_SQL)
      .run(new Date(nowMs).toISOString(), nonce);
    return result.changes === 1;
  }

  /**
   * Claims one challenge for exactly one write form.
   *
   * Unlike {@link consume}, a challenge that has already expired cannot be
   * claimed: the reservation is the form's authorization, so it is only taken
   * while it is still valid. The update matches a row that is still unused, so
   * exactly one of two concurrent claims sees a change.
   */
  reserve(nonce: string, nowMs: number): boolean {
    const now = new Date(nowMs).toISOString();
    const result = this.database
      .prepare(RESERVE_CHALLENGE_SQL)
      .run(now, nonce, now);
    return result.changes === 1;
  }
}
