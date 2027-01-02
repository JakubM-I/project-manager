import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { createMcpGuard, isMcpRequestOriginAllowed, readAuthenticatedClient, readBearerToken } from './guard.js';
import { McpClientTokenRepository } from './tokens.js';

let directory: string;
let database: SqliteDatabase;
let tokens: McpClientTokenRepository;

const PORT = 3100;
const NOW = Date.parse('2026-12-15T18:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-guard-'));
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

/** A request carrying exactly the headers a check names, and nothing else. */
interface FakeRequest {
  headers: Record<string, string | undefined>;
  resumed: boolean;
  resume(): void;
}

function fakeRequest(headers: Record<string, string | undefined>): FakeRequest {
  const lower = Object.fromEntries(
    Object.entries(headers)
      .filter(([, value]) => value !== undefined)
      .map(([name, value]) => [name.toLowerCase(), value]),
  );
  return {
    headers: lower,
    resumed: false,
    resume(): void {
      this.resumed = true;
    },
  };
}

/** The subset of `express.Request` the guard reads. */
function asRequest(fake: FakeRequest): Request {
  return {
    get: (name: string) => fake.headers[name.toLowerCase()],
    resume: () => {
      fake.resume();
    },
  } as unknown as Request;
}

function fakeResponse(): Response & { statusCode: number; body: unknown; locals: Record<string, unknown> } {
  const response = {
    statusCode: 200,
    body: undefined as unknown,
    locals: {} as Record<string, unknown>,
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(body: unknown) {
      response.body = body;
      return response;
    },
  };
  return response as unknown as Response & {
    statusCode: number;
    body: unknown;
    locals: Record<string, unknown>;
  };
}

/** Runs the guard and reports whether it passed the request on. */
function run(
  headers: Record<string, string | undefined>,
): { passed: boolean; statusCode: number; body: unknown; locals: Record<string, unknown> } {
  const guard = createMcpGuard({ port: PORT, tokens });
  const request = fakeRequest(headers);
  const response = fakeResponse();
  let passed = false;
  const next: NextFunction = () => {
    passed = true;
  };
  guard(asRequest(request), response, next);
  return { passed, statusCode: response.statusCode, body: response.body, locals: response.locals };
}

describe('MCP endpoint guard', () => {
  it('passes a loopback request with a live credential and records its client', () => {
    const issued = tokens.issue('Codex', NOW);

    const result = run({ host: `127.0.0.1:${PORT}`, authorization: `Bearer ${issued.token}` });
    expect(result.passed).toBe(true);

    const response = fakeResponse();
    (response.locals as Record<string, unknown>)['mcpClient'] = result.locals['mcpClient'];
    expect(readAuthenticatedClient(response)).toEqual({
      tokenId: issued.record.id,
      clientName: 'Codex',
    });
  });

  it('refuses a missing, unknown or revoked credential before any handler runs', () => {
    const issued = tokens.issue('Codex', NOW);

    for (const authorization of [undefined, `Bearer pmc_unknown`, `Basic ${issued.token}`]) {
      const result = run({ host: `127.0.0.1:${PORT}`, ...(authorization !== undefined && { authorization }) });
      expect(result).toEqual({
        passed: false,
        statusCode: 403,
        body: { error: 'forbidden', reason: 'authorization' },
        locals: {},
      });
    }

    tokens.revoke(issued.record.id, NOW + 60_000);
    // The same repository reads the same database the running process holds, so
    // this is the access a revoke closes without any restart.
    expect(
      run({ host: `127.0.0.1:${PORT}`, authorization: `Bearer ${issued.token}` }),
    ).toMatchObject({ passed: false, statusCode: 403 });
  });

  it('refuses a foreign Host and a malformed Origin, even with a live credential', () => {
    const issued = tokens.issue('Codex', NOW);
    const authorization = `Bearer ${issued.token}`;

    expect(run({ host: 'example.test', authorization })).toMatchObject({
      passed: false,
      body: { error: 'forbidden', reason: 'host' },
    });
    expect(run({ host: `127.0.0.1:${PORT + 1}`, authorization })).toMatchObject({
      passed: false,
      body: { error: 'forbidden', reason: 'host' },
    });

    for (const origin of [
      `http://127.0.0.1:${PORT}/path`,
      `http://127.0.0.1:${PORT}/`,
      `http://127.0.0.1:${PORT}?q=1`,
      `https://127.0.0.1:${PORT}`,
      'null',
      `http://127.0.0.1:${PORT} http://elsewhere.test`,
    ]) {
      expect(run({ host: `127.0.0.1:${PORT}`, origin, authorization })).toMatchObject({
        passed: false,
        body: { error: 'forbidden', reason: 'origin' },
      });
    }
  });

  it('accepts an absent or exact Origin and does not use an owner cookie', () => {
    const issued = tokens.issue('Codex', NOW);
    const authorization = `Bearer ${issued.token}`;

    for (const headers of [
      { host: `127.0.0.1:${PORT}`, authorization },
      { host: `localhost:${PORT}`, authorization },
      { host: `127.0.0.1:${PORT}`, origin: `http://127.0.0.1:${PORT}`, authorization },
      { host: `localhost:${PORT}`, origin: `http://LOCALHOST:${PORT}`, authorization },
    ]) {
      expect(run(headers).passed).toBe(true);
    }

    // A browser session of the owner is a cookie, and this endpoint reads none.
    expect(
      run({
        host: `127.0.0.1:${PORT}`,
        cookie: 'pm_session=owner-session-token',
      }),
    ).toMatchObject({ passed: false, body: { error: 'forbidden', reason: 'authorization' } });
  });

  it('reads only a single Bearer value', () => {
    expect(readBearerToken('Bearer abc')).toBe('abc');
    expect(readBearerToken('bearer abc')).toBe('abc');
    expect(readBearerToken('  Bearer   abc  ')).toBe('abc');
    expect(readBearerToken('Bearer')).toBeUndefined();
    expect(readBearerToken('Bearer ')).toBeUndefined();
    expect(readBearerToken('Bearer abc def')).toBeUndefined();
    expect(readBearerToken('Basic abc')).toBeUndefined();
    expect(readBearerToken(undefined)).toBeUndefined();
  });

  it('admits the documented port-80 Host and Origin forms', () => {
    expect(isMcpRequestOriginAllowed('127.0.0.1', undefined, 80)).toBe(true);
    expect(isMcpRequestOriginAllowed('127.0.0.1:80', 'http://127.0.0.1:80', 80)).toBe(true);
    expect(isMcpRequestOriginAllowed('localhost', 'http://localhost', 80)).toBe(true);
    expect(isMcpRequestOriginAllowed('127.0.0.1:81', undefined, 80)).toBe(false);
    expect(isMcpRequestOriginAllowed('127.0.0.1', 'http://127.0.0.1:81', 80)).toBe(false);
  });
});
