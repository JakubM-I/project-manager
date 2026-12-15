import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { CLIENT_NAME_MAX_CHARACTERS, McpClientTokenRepository, hashMcpToken, readClientName } from './tokens.js';

let directory: string;
let database: SqliteDatabase;
let tokens: McpClientTokenRepository;

const NOW = Date.parse('2026-12-15T18:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-tokens-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  tokens = new McpClientTokenRepository(database);
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

describe('MCP client tokens', () => {
  it('issues a credential once and stores only its verifier', () => {
    const issued = tokens.issue('Codex', NOW);

    expect(issued.record).toEqual({
      id: expect.any(String),
      clientName: 'Codex',
      issuedAt: '2026-12-15T18:00:00.000Z',
      revokedAt: null,
    });
    expect(issued.token.startsWith('pmc_')).toBe(true);

    const row = database
      .prepare('SELECT id, client_name, token_hash, issued_at, revoked_at FROM mcp_client_token')
      .get() as Record<string, unknown>;
    expect(row['client_name']).toBe('Codex');
    expect(row['token_hash']).toBe(hashMcpToken(issued.token));
    // The credential itself is nowhere in the row.
    expect(JSON.stringify(row)).not.toContain(issued.token);
  });

  it('lists metadata only, newest issuance first, and never a verifier or credential', () => {
    const first = tokens.issue('Cursor', NOW);
    const second = tokens.issue('Codex', NOW + 1000);

    const listed = tokens.list();
    expect(listed.map((token) => token.clientName)).toEqual(['Codex', 'Cursor']);
    expect(Object.keys(listed[0] ?? {}).sort()).toEqual(['clientName', 'id', 'issuedAt', 'revokedAt']);
    const serialized = JSON.stringify(listed);
    expect(serialized).not.toContain(first.token);
    expect(serialized).not.toContain(second.token);
    expect(serialized).not.toContain(hashMcpToken(first.token));
  });

  it('authenticates a live credential and refuses an unknown one', () => {
    const issued = tokens.issue('Codex', NOW);

    expect(tokens.authenticate(issued.token)).toEqual({
      tokenId: issued.record.id,
      clientName: 'Codex',
    });
    expect(tokens.authenticate('pmc_unknown')).toBeUndefined();
    expect(tokens.authenticate('')).toBeUndefined();
    // The stored verifier is not a credential: presenting it does not authenticate.
    expect(tokens.authenticate(hashMcpToken(issued.token))).toBeUndefined();
  });

  it('withdraws access without a restart and keeps the revocation time', () => {
    const issued = tokens.issue('Codex', NOW);
    expect(tokens.authenticate(issued.token)).toBeDefined();

    const revoked = tokens.revoke(issued.record.id, NOW + 60_000);
    expect(revoked).toEqual({
      result: 'revoked',
      record: {
        id: issued.record.id,
        clientName: 'Codex',
        issuedAt: '2026-12-15T18:00:00.000Z',
        revokedAt: '2026-12-15T18:01:00.000Z',
      },
    });
    // The same repository instance reads the same database the running process
    // holds, so this is the check that no restart is needed.
    expect(tokens.authenticate(issued.token)).toBeUndefined();

    // A repeated revoke reports the time already stored instead of moving it.
    expect(tokens.revoke(issued.record.id, NOW + 120_000)).toEqual({
      result: 'already_revoked',
      record: {
        id: issued.record.id,
        clientName: 'Codex',
        issuedAt: '2026-12-15T18:00:00.000Z',
        revokedAt: '2026-12-15T18:01:00.000Z',
      },
    });
  });

  it('answers an unknown token id and leaves the other tokens untouched', () => {
    const kept = tokens.issue('Codex', NOW);
    const other = tokens.issue('Cursor', NOW + 1000);

    expect(tokens.revoke('no-such-token', NOW + 2000)).toEqual({ result: 'not_found' });
    expect(tokens.authenticate(kept.token)).toBeDefined();

    tokens.revoke(other.record.id, NOW + 3000);
    // A second client's revocation never closes the first client's access.
    expect(tokens.authenticate(kept.token)).toBeDefined();
    expect(tokens.authenticate(other.token)).toBeUndefined();
  });

  it('reads a client name trimmed, bounded and without control characters', () => {
    expect(readClientName('  Codex  ')).toBe('Codex');
    expect(readClientName('   ')).toBeUndefined();
    expect(readClientName('Co\ndex')).toBeUndefined();
    expect(readClientName('a'.repeat(CLIENT_NAME_MAX_CHARACTERS))).toBe(
      'a'.repeat(CLIENT_NAME_MAX_CHARACTERS),
    );
    expect(readClientName('a'.repeat(CLIENT_NAME_MAX_CHARACTERS + 1))).toBeUndefined();
  });

  it('refuses a stored row that carries no usable client name', () => {
    expect(() =>
      database
        .prepare(
          'INSERT INTO mcp_client_token (id, client_name, token_hash, issued_at) VALUES (?, ?, ?, ?)',
        )
        .run('t1', '   ', 'a'.repeat(64), '2026-12-15T18:00:00.000Z'),
    ).toThrow();

    expect(() =>
      database
        .prepare(
          'INSERT INTO mcp_client_token (id, client_name, token_hash, issued_at) VALUES (?, ?, ?, ?)',
        )
        .run('t1', 'Codex', 'short', '2026-12-15T18:00:00.000Z'),
    ).toThrow();
  });
});
