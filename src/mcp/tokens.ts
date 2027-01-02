import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';

/**
 * Prefix carried by every issued credential.
 *
 * It makes a value that leaked into a log, a transcript or a shell history
 * recognisable at a glance, and it never appears in the stored verifier.
 */
export const MCP_TOKEN_PREFIX = 'pmc_';

/** Entropy of one credential: 32 random bytes, encoded as base64url. */
const TOKEN_ENTROPY_BYTES = 32;

/** Upper bound on the client name, counted in Unicode code points. */
export const CLIENT_NAME_MAX_CHARACTERS = 80;

/** A stored token as every administrative read presents it: metadata only. */
export interface McpClientTokenMetadata {
  readonly id: string;
  readonly clientName: string;
  readonly issuedAt: string;
  readonly revokedAt: string | null;
}

/**
 * What one issuing command produced.
 *
 * `token` is the credential itself. It exists only in this answer: the stored
 * row keeps its verifier, so the credential cannot be recovered later.
 */
export interface IssuedMcpClientToken {
  readonly token: string;
  readonly record: McpClientTokenMetadata;
}

/** The authenticated client a verified credential stands for. */
export interface AuthenticatedMcpClient {
  readonly tokenId: string;
  readonly clientName: string;
}

/** What one revoke command produced. */
export type RevokeTokenOutcome =
  | { readonly result: 'revoked'; readonly record: McpClientTokenMetadata }
  | { readonly result: 'already_revoked'; readonly record: McpClientTokenMetadata }
  | { readonly result: 'not_found' };

interface TokenRow {
  id: string;
  client_name: string;
  issued_at: string;
  revoked_at: string | null;
}

const SELECT_TOKENS_SQL = `
  SELECT id, client_name, issued_at, revoked_at
  FROM mcp_client_token
  ORDER BY issued_at DESC, id ASC
`;

const SELECT_TOKEN_BY_ID_SQL = `
  SELECT id, client_name, issued_at, revoked_at
  FROM mcp_client_token
  WHERE id = ?
`;

const SELECT_TOKEN_BY_HASH_SQL = `
  SELECT id, client_name, issued_at, revoked_at
  FROM mcp_client_token
  WHERE token_hash = ?
`;

const INSERT_TOKEN_SQL = `
  INSERT INTO mcp_client_token (id, client_name, token_hash, issued_at, revoked_at)
  VALUES (?, ?, ?, ?, NULL)
`;

const REVOKE_TOKEN_SQL = `
  UPDATE mcp_client_token
  SET revoked_at = ?
  WHERE id = ? AND revoked_at IS NULL
`;

/** Characters the client name may not contain: they would break a line-oriented log. */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/**
 * Hashes one credential for storage and lookup.
 *
 * A single SHA-256 digest is enough here: the credential is 32 random bytes, so
 * it cannot be guessed and needs no slow hash. Because the verifier is what the
 * lookup uses, the stored table never holds a value a reader could present.
 */
export function hashMcpToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/**
 * Reads one client name.
 *
 * The name is trimmed and bounded; a blank value, one over the bound or one
 * carrying a control character is refused instead of being stored.
 */
export function readClientName(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || CONTROL_CHARACTER.test(trimmed)) {
    return undefined;
  }
  return [...trimmed].length > CLIENT_NAME_MAX_CHARACTERS ? undefined : trimmed;
}

function toMetadata(row: TokenRow): McpClientTokenMetadata {
  return {
    id: row.id,
    clientName: row.client_name,
    issuedAt: row.issued_at,
    revokedAt: row.revoked_at,
  };
}

/**
 * Reads and writes the MCP client tokens.
 *
 * Every command runs in one write-locked transaction, so a concurrent revoke
 * and read cannot interleave. The credential is compared by its verifier: a
 * presented value is hashed and looked up, so no stored row can be replayed as
 * a credential and no comparison happens over the secret itself.
 */
export class McpClientTokenRepository {
  private readonly database: SqliteDatabase;

  constructor(database: SqliteDatabase) {
    this.database = database;
  }

  /**
   * Issues one credential for a named client and returns it once.
   *
   * The caller has already validated the name; the schema repeats the rule so a
   * row cannot be stored without one.
   */
  issue(clientName: string, nowMs: number): IssuedMcpClientToken {
    const token = `${MCP_TOKEN_PREFIX}${randomBytes(TOKEN_ENTROPY_BYTES).toString('base64url')}`;
    const record: McpClientTokenMetadata = {
      id: randomUUID(),
      clientName,
      issuedAt: new Date(nowMs).toISOString(),
      revokedAt: null,
    };

    this.database
      .prepare(INSERT_TOKEN_SQL)
      .run(record.id, record.clientName, hashMcpToken(token), record.issuedAt);

    return { token, record };
  }

  /** Every token as metadata, newest issuance first. Never includes a verifier. */
  list(): McpClientTokenMetadata[] {
    const rows = this.database.prepare(SELECT_TOKENS_SQL).all() as TokenRow[];
    return rows.map(toMetadata);
  }

  /**
   * Revokes one token by its stable id.
   *
   * The first revoke writes the time; a repeated call reports the time already
   * stored instead of writing a second one, so the metadata stays a record of
   * when access actually ended.
   */
  revoke(tokenId: string, nowMs: number): RevokeTokenOutcome {
    const revoke = this.database.transaction((): RevokeTokenOutcome => {
      const row = this.database.prepare(SELECT_TOKEN_BY_ID_SQL).get(tokenId) as TokenRow | undefined;
      if (row === undefined) {
        return { result: 'not_found' };
      }
      if (row.revoked_at !== null) {
        return { result: 'already_revoked', record: toMetadata(row) };
      }

      this.database.prepare(REVOKE_TOKEN_SQL).run(new Date(nowMs).toISOString(), tokenId);
      const updated = this.database.prepare(SELECT_TOKEN_BY_ID_SQL).get(tokenId) as TokenRow;
      return { result: 'revoked', record: toMetadata(updated) };
    });

    return revoke.immediate();
  }

  /**
   * Resolves one presented credential to its client.
   *
   * An unknown value and a revoked row both answer `undefined`, so a caller
   * cannot tell a token that never existed from one that was withdrawn. The row
   * is read on every call, which is what makes a revoke take effect immediately
   * in a session that is already open.
   */
  authenticate(presented: string): AuthenticatedMcpClient | undefined {
    const row = this.database
      .prepare(SELECT_TOKEN_BY_HASH_SQL)
      .get(hashMcpToken(presented)) as TokenRow | undefined;
    if (row === undefined || row.revoked_at !== null) {
      return undefined;
    }
    return { tokenId: row.id, clientName: row.client_name };
  }

  /**
   * Resolves one stored token row to its client, without a credential.
   *
   * A tool call arrives with the row the HTTP guard authenticated, so a handler
   * reads the client from the row it already proved instead of re-reading the
   * credential. A revoked row answers `undefined` on every call, which is what
   * makes a revoke effective in a session that is already open.
   */
  find(tokenId: string): AuthenticatedMcpClient | undefined {
    const row = this.database.prepare(SELECT_TOKEN_BY_ID_SQL).get(tokenId) as TokenRow | undefined;
    if (row === undefined || row.revoked_at !== null) {
      return undefined;
    }
    return { tokenId: row.id, clientName: row.client_name };
  }
}
