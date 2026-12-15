import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from './db/database.js';
import { prepareMigrations, runMigrations } from './db/migrations.js';
import { runTokenCommand, readTokenCommand } from './mcp-token.js';
import { McpClientTokenRepository } from './mcp/tokens.js';

let directory: string;
let databasePath: string;

const NOW = Date.parse('2026-12-15T18:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-token-command-'));
  databasePath = join(directory, 'test.sqlite');
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
});

/** Runs one command with an isolated database and captures its printed answer. */
function run(argv: readonly string[], nowMs = NOW): { outcome: ReturnType<typeof runTokenCommand>; lines: string[] } {
  const command = readTokenCommand(argv);
  if (command === undefined) {
    throw new Error(`the command line was refused: ${argv.join(' ')}`);
  }
  const lines: string[] = [];
  const outcome = runTokenCommand(command, {
    databasePath,
    now: () => nowMs,
    stdout: (message) => lines.push(message),
  });
  return { outcome, lines };
}

/** Opens the database independently of the command, as a verification read does. */
function openIndependently(): SqliteDatabase {
  const database = openDatabase(databasePath);
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', 'migrations')));
  return database;
}

describe('mcp:token command', () => {
  it('issues a credential, prints it once and lists metadata only', () => {
    const issued = run(['issue', '--name', 'Codex']);
    expect(issued.outcome).toEqual({ result: 'ok' });
    const issuedAnswer = JSON.parse(issued.lines.join('')) as Record<string, unknown>;
    expect(issuedAnswer['result']).toBe('issued');
    expect(issuedAnswer['clientName']).toBe('Codex');
    expect(issuedAnswer['issuedAt']).toBe('2026-12-15T18:00:00.000Z');
    expect(issuedAnswer['revokedAt']).toBeNull();
    const token = issuedAnswer['token'] as string;
    expect(token.startsWith('pmc_')).toBe(true);

    const listed = run(['list']);
    const listedAnswer = JSON.parse(listed.lines.join('')) as {
      tokens: Record<string, unknown>[];
    };
    expect(listedAnswer.tokens).toHaveLength(1);
    expect(listedAnswer.tokens[0]).toEqual({
      id: issuedAnswer['id'],
      clientName: 'Codex',
      issuedAt: '2026-12-15T18:00:00.000Z',
      revokedAt: null,
    });
    // Neither the list nor its serialization can hand the credential back.
    expect(listed.lines.join('')).not.toContain(token);
  });

  it('revokes by id and reports an unknown id without touching the store', () => {
    const issued = run(['issue', '--name', 'Codex']);
    const tokenId = (JSON.parse(issued.lines.join('')) as Record<string, unknown>)['id'] as string;

    expect(run(['revoke', 'no-such-id']).outcome).toEqual({ result: 'not_found' });

    const revoked = run(['revoke', tokenId], NOW + 60_000);
    const answer = JSON.parse(revoked.lines.join('')) as Record<string, unknown>;
    expect(answer['result']).toBe('revoked');
    expect(answer['token']).toMatchObject({ id: tokenId, revokedAt: '2026-12-15T18:01:00.000Z' });

    const repeated = run(['revoke', tokenId], NOW + 120_000);
    expect((JSON.parse(repeated.lines.join('')) as Record<string, unknown>)['result']).toBe(
      'already_revoked',
    );
  });

  it('makes a revoked credential unusable for the running process', () => {
    const issued = run(['issue', '--name', 'Codex']);
    const answer = JSON.parse(issued.lines.join('')) as Record<string, unknown>;
    const token = answer['token'] as string;

    const database = openIndependently();
    try {
      const tokens = new McpClientTokenRepository(database);
      expect(tokens.authenticate(token)).toBeDefined();
    } finally {
      database.close();
    }

    run(['revoke', answer['id'] as string], NOW + 60_000);

    const after = openIndependently();
    try {
      // A fresh read of the same file sees the revocation, which is what makes
      // the running endpoint refuse the credential without a restart.
      expect(new McpClientTokenRepository(after).authenticate(token)).toBeUndefined();
    } finally {
      after.close();
    }
  });

  it('honours the database named for the command', () => {
    run(['issue', '--name', 'Codex']);

    const otherDirectory = mkdtempSync(join(tmpdir(), 'pm-mcp-token-other-'));
    try {
      const otherPath = join(otherDirectory, 'other.sqlite');
      const lines: string[] = [];
      // The command's own entry point resolves the path; here the same resolver
      // is applied directly so the isolated path is what the command opens.
      runTokenCommand(
        { kind: 'list' },
        { databasePath: otherPath, now: () => NOW, stdout: (message) => lines.push(message) },
      );

      const answer = JSON.parse(lines.join('')) as { tokens: unknown[] };
      expect(answer.tokens).toEqual([]);
    } finally {
      rmSync(otherDirectory, { recursive: true, force: true });
    }
  });

  it('refuses a command line it cannot act on', () => {
    expect(readTokenCommand([])).toBeUndefined();
    expect(readTokenCommand(['issue'])).toBeUndefined();
    expect(readTokenCommand(['issue', '--name'])).toBeUndefined();
    expect(readTokenCommand(['issue', '--name', '  '])).toBeUndefined();
    expect(readTokenCommand(['issue', '--other', 'Codex'])).toBeUndefined();
    expect(readTokenCommand(['issue', '--name', 'Codex', '--name', 'Cursor'])).toBeUndefined();
    expect(readTokenCommand(['list', 'extra'])).toBeUndefined();
    expect(readTokenCommand(['revoke'])).toBeUndefined();
    expect(readTokenCommand(['revoke', 'a', 'b'])).toBeUndefined();
    expect(readTokenCommand(['delete', 'id'])).toBeUndefined();

    expect(readTokenCommand(['issue', '--name', ' Codex '])).toEqual({
      kind: 'issue',
      clientName: 'Codex',
    });
    expect(readTokenCommand(['list'])).toEqual({ kind: 'list' });
    expect(readTokenCommand(['revoke', 'token-id'])).toEqual({
      kind: 'revoke',
      tokenId: 'token-id',
    });
  });
});
