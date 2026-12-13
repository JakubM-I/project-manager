import { createHash, randomBytes } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import type { StoredPassword } from './password.js';

/**
 * The single owner's account id. There is one account, so a fixed identifier is
 * enough for the session foreign key and makes the singleton intent explicit.
 */
export const OWNER_ID = 'owner';

/** Lifetime of one session, measured from the login that created it. */
export const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;

/** Random token size. 32 bytes is well above the required 32-byte entropy floor. */
const SESSION_TOKEN_BYTES = 32;

export interface OwnerSession {
  /** Hash of the presented token, as stored. */
  readonly tokenHash: string;
  readonly ownerId: string;
  readonly expiresAtMs: number;
}

interface AccountRow {
  id: string;
  password_algorithm: string;
  scrypt_n: number;
  scrypt_r: number;
  scrypt_p: number;
  key_length: number;
  salt: Buffer;
  password_hash: Buffer;
}

interface SessionRow {
  token_hash: string;
  owner_id: string;
  expires_at: string;
}

const SELECT_ACCOUNT_SQL = `
  SELECT id, password_algorithm, scrypt_n, scrypt_r, scrypt_p, key_length, salt, password_hash
  FROM owner_account
  LIMIT 1
`;

const SELECT_SESSION_SQL = `
  SELECT token_hash, owner_id, expires_at
  FROM owner_session
  WHERE token_hash = ?
`;

const INSERT_SESSION_SQL = `
  INSERT INTO owner_session (token_hash, owner_id, expires_at)
  VALUES (?, ?, ?)
`;

const DELETE_SESSION_SQL = 'DELETE FROM owner_session WHERE token_hash = ?';

const DELETE_EXPIRED_SESSIONS_SQL = 'DELETE FROM owner_session WHERE expires_at <= ?';

/** A generated session: the wire token goes to the cookie, the hash to SQLite. */
export interface IssuedSession {
  readonly token: string;
  readonly session: OwnerSession;
}

/**
 * Hashes a session token for storage. A SHA-256 digest is enough here: the token
 * itself is 32 random bytes, so it cannot be guessed and needs no slow hash.
 */
export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

function toSession(row: SessionRow): OwnerSession {
  return {
    tokenHash: row.token_hash,
    ownerId: row.owner_id,
    expiresAtMs: Date.parse(row.expires_at),
  };
}

/**
 * Reads and writes the owner account and its HTTP sessions.
 *
 * Nothing here returns a password hash or a raw token in a shape that a response
 * could serialize without an explicit field choice.
 */
export class OwnerRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  findAccount(): StoredPassword | undefined {
    const row = this.database.prepare(SELECT_ACCOUNT_SQL).get() as AccountRow | undefined;
    if (row === undefined) {
      return undefined;
    }

    return {
      algorithm: 'scrypt',
      parameters: {
        N: row.scrypt_n,
        r: row.scrypt_r,
        p: row.scrypt_p,
        keyLength: row.key_length,
      },
      salt: row.salt,
      hash: row.password_hash,
    };
  }

  hasAccount(): boolean {
    const row = this.database.prepare('SELECT 1 AS present FROM owner_account LIMIT 1').get();
    return row !== undefined;
  }

  /**
   * Stores the first account. Refused when an account already exists, so the
   * administrative command cannot overwrite an existing owner.
   *
   * The insert relies on the schema's singleton index; a concurrent second
   * attempt is rejected by SQLite rather than silently replacing this row.
   */
  createAccount(stored: StoredPassword): boolean {
    const insert = this.database.prepare(`
      INSERT INTO owner_account
        (id, password_algorithm, scrypt_n, scrypt_r, scrypt_p, key_length, salt, password_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT DO NOTHING
    `);

    const result = insert.run(
      OWNER_ID,
      stored.algorithm,
      stored.parameters.N,
      stored.parameters.r,
      stored.parameters.p,
      stored.parameters.keyLength,
      stored.salt,
      stored.hash,
    );

    return result.changes === 1;
  }

  /**
   * Issues a new session and, in the same transaction, removes a session that
   * this browser presented. Other sessions of the owner stay valid.
   *
   * Expired rows are dropped in the same transaction, so a session that timed out
   * cannot accumulate while the owner keeps logging in.
   */
  issueSession(replacingTokenHash: string | undefined, nowMs: number): IssuedSession {
    const token = randomBytes(SESSION_TOKEN_BYTES).toString('base64url');
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(nowMs + SESSION_LIFETIME_MS).toISOString();
    const nowIso = new Date(nowMs).toISOString();

    const issue = this.database.transaction((): IssuedSession => {
      this.database.prepare(DELETE_EXPIRED_SESSIONS_SQL).run(nowIso);
      if (replacingTokenHash !== undefined) {
        this.database.prepare(DELETE_SESSION_SQL).run(replacingTokenHash);
      }
      this.database.prepare(INSERT_SESSION_SQL).run(tokenHash, OWNER_ID, expiresAt);
      return {
        token,
        session: {
          tokenHash,
          ownerId: OWNER_ID,
          expiresAtMs: nowMs + SESSION_LIFETIME_MS,
        },
      };
    });

    return issue.immediate();
  }

  /**
   * Resolves a presented token to a live session.
   *
   * An unknown hash and an expired row both answer `undefined`, and an expired
   * row is removed so a token that timed out cannot linger in the database.
   */
  findValidSession(token: string, nowMs: number): OwnerSession | undefined {
    const tokenHash = hashSessionToken(token);
    const row = this.database.prepare(SELECT_SESSION_SQL).get(tokenHash) as SessionRow | undefined;
    if (row === undefined) {
      return undefined;
    }

    const session = toSession(row);
    if (!Number.isFinite(session.expiresAtMs) || session.expiresAtMs <= nowMs) {
      this.database.prepare(DELETE_SESSION_SQL).run(tokenHash);
      return undefined;
    }

    return session;
  }

  /** Invalidates one presented token. Returns whether a row was actually removed. */
  revokeSession(token: string): boolean {
    const result = this.database.prepare(DELETE_SESSION_SQL).run(hashSessionToken(token));
    return result.changes === 1;
  }
}
