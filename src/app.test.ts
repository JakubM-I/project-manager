import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer, request, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, type CreateAppOptions } from './app.js';
import { OwnerRepository } from './auth/sessions.js';
import { hashPassword } from './auth/password.js';
import { loadConfig } from './config.js';
import { openDatabase, type SqliteDatabase } from './db/database.js';
import { prepareMigrations, runMigrations } from './db/migrations.js';
import { createMcpApp, type McpApp } from './mcp/app.js';
import { McpClientTokenRepository } from './mcp/tokens.js';
import { ProjectHistoryRepository } from './projects/history-repository.js';
import { ProjectRepository } from './projects/repository.js';
import { ProjectStepRepository } from './projects/step-repository.js';

let directory: string;
let database: SqliteDatabase;
let server: Server;
let mcp: McpApp | undefined;
let port: number;
let base: string;
let tokens: McpClientTokenRepository;

const NOW = Date.parse('2026-12-15T18:00:00.000Z');

/** Composes one application over the same database, listening on the given port. */
async function listen(withMcp: boolean, portToUse: number, publicOrigin?: string): Promise<void> {
  const projects = new ProjectRepository(database);
  const created = withMcp ? createMcpApp({ projects, tokens, port: portToUse, publicOrigin }) : undefined;
  mcp = created;

  const options: CreateAppOptions = {
    owners: new OwnerRepository(database),
    projects,
    steps: new ProjectStepRepository(database),
    history: new ProjectHistoryRepository(database),
    port: portToUse,
    publicOrigin,
    now: () => NOW,
    panelDirectory: join(directory, 'no-panel'),
    ...(created !== undefined && { mcp: created }),
  };

  server = createApp(options).listen(portToUse, '127.0.0.1');
  await new Promise<void>((resolveListening) => {
    server.once('listening', () => {
      resolveListening();
    });
  });
}

/**
 * Reserves a free loopback port.
 *
 * The Host and Origin rules compare against the port the process is configured
 * with, so the application cannot listen on port `0` and learn its port
 * afterwards. A short-lived probe server supplies a free port; the application
 * then binds it.
 */
async function reservePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((resolveListening) => {
    probe.listen(0, '127.0.0.1', () => {
      resolveListening();
    });
  });
  const address = probe.address();
  const reserved = typeof address === 'object' && address !== null ? address.port : 0;
  await new Promise<void>((resolveClose) => {
    probe.close(() => {
      resolveClose();
    });
  });
  return reserved;
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-app-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', 'migrations')));
  tokens = new McpClientTokenRepository(database);

  port = await reservePort();
  base = `http://127.0.0.1:${port}`;
  await listen(false, port);
});

afterEach(async () => {
  await mcp?.close();
  mcp = undefined;
  await new Promise<void>((resolveClose) => {
    server.close(() => {
      resolveClose();
    });
  });
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

/** Replaces the running application with one that mounts the MCP endpoint. */
async function remountWithMcp(): Promise<void> {
  await new Promise<void>((resolveClose) => {
    server.close(() => {
      resolveClose();
    });
  });
  await listen(true, port);
}

describe('application wiring', () => {
  it('accepts only the configured HTTPS host and origin and issues a Secure cookie', async () => {
    const publicOrigin = 'https://192.168.0.5:3100';
    expect(loadConfig({ PM_PUBLIC_ORIGIN: publicOrigin }).host).toBe('0.0.0.0');
    expect(loadConfig({}).host).toBe('127.0.0.1');
    expect(() => loadConfig({ PM_PUBLIC_ORIGIN: 'http://192.168.0.5:3100' })).toThrow();

    const password = 'Synthetic owner password for HTTPS';
    const owners = new OwnerRepository(database);
    owners.createAccount(await hashPassword(password));
    await new Promise<void>((done) => server.close(() => done()));
    await listen(false, port, publicOrigin);

    // Reproduce the headers received from the HTTPS reverse proxy. The
    // connection itself stays private and uses HTTP between the containers.
    const login = (host: string, origin: string) => new Promise<{
      status: number | undefined;
      cookie: string | undefined;
    }>((done, reject) => {
      const body = JSON.stringify({ password });
      const call = request(base + '/api/session', {
        method: 'POST',
        headers: {
          host,
          origin,
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          'x-project-manager-request': '1',
        },
      }, (response) => {
        response.resume();
        response.on('end', () => done({
          status: response.statusCode,
          cookie: response.headers['set-cookie']?.[0],
        }));
      });
      call.on('error', reject);
      call.end(body);
    });
    expect((await login('192.168.0.5:3100', 'http://192.168.0.5:3100')).status).toBe(403);
    expect((await login('foreign.invalid', publicOrigin)).status).toBe(403);
    const authenticated = await login('192.168.0.5:3100', publicOrigin);
    expect(authenticated.status).toBe(200);
    expect(authenticated.cookie).toContain('Secure');
    expect(authenticated.cookie).toContain('HttpOnly');
    expect(authenticated.cookie).toContain('SameSite=Strict');
    expect((await fetch(base + '/mcp', { method: 'POST' })).status).toBe(404);
  });


  it('can enable authenticated read-only MCP for the exact HTTPS origin', async () => {
    const publicOrigin = 'https://192.168.0.5:3100';
    expect(loadConfig({ PM_PUBLIC_ORIGIN: publicOrigin }).mcpEnabled).toBe(false);
    expect(loadConfig({ PM_PUBLIC_ORIGIN: publicOrigin, PM_MCP_ENABLED: 'true' }).mcpEnabled).toBe(true);
    expect(loadConfig({}).mcpEnabled).toBe(true);
    expect(() => loadConfig({ PM_MCP_ENABLED: 'maybe' })).toThrow();

    await new Promise<void>((done) => server.close(() => done()));
    await listen(true, port, publicOrigin);
    const issued = tokens.issue('Codex', NOW);
    const initialize = (host: string, origin?: string, token?: string) => new Promise<{
      status: number | undefined;
      text: string;
      session?: string;
    }>((done, reject) => {
      const body = JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'zima-test', version: '1' },
        },
      });
      const call = request(base + '/mcp', {
        method: 'POST',
        headers: {
          host,
          ...(origin !== undefined && { origin }),
          ...(token !== undefined && { authorization: `Bearer ${token}` }),
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          accept: 'application/json, text/event-stream',
        },
      }, (response) => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', chunk => text += chunk);
        response.on('end', () => done({
          status: response.statusCode,
          text,
          session: response.headers['mcp-session-id'] as string | undefined,
        }));
      });
      call.on('error', reject);
      call.end(body);
    });
    const host = new URL(publicOrigin).host;
    expect((await initialize(host)).status).toBe(403);
    expect((await initialize('other.invalid', publicOrigin, issued.token)).status).toBe(403);
    expect((await initialize(host, 'http://' + host, issued.token)).status).toBe(403);
    const accepted = await initialize(host, undefined, issued.token);
    expect(accepted.status).toBe(200);
    expect(accepted.session).toBeTruthy();
    expect(accepted.text).toContain('2025-06-18');
  });

  it('rejects malformed project URLs while preserving host, session and mutation guards', async () => {
    const password = 'Synthetic owner password for malformed URL checks';
    const owners = new OwnerRepository(database);
    owners.createAccount(await hashPassword(password));
    const mutationHeaders = { origin: base, 'x-project-manager-request': '1' };
    const login = await fetch(`${base}/api/session`, {
      method: 'POST',
      headers: { ...mutationHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const headers = { ...mutationHeaders, cookie };
    const created = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json', 'idempotency-key': 'malformed-url-fixture' },
      body: JSON.stringify({ name: 'Synthetic project' }),
    });
    expect(created.status).toBe(201);
    const project = await created.json() as { id: string };

    const badUrl = `${base}/api/projects/%zz`;
    const unauthenticated = await fetch(badUrl);
    expect(unauthenticated.status).toBe(401);
    expect(await unauthenticated.json()).toEqual({ error: 'unauthenticated' });

    const foreignHost = await new Promise<number | undefined>((done, reject) => {
      const call = request(badUrl, { headers: { host: 'foreign.invalid', cookie } }, (response) => {
        response.resume();
        response.on('end', () => done(response.statusCode));
      });
      call.on('error', reject);
      call.end();
    });
    expect(foreignHost).toBe(403);

    for (const encodedId of ['%zz', '%E0%A4%A', '%FF']) {
      const reply = await fetch(`${base}/api/projects/${encodedId}`, { headers: { cookie } });
      expect(reply.status).toBe(400);
      expect(reply.headers.get('cache-control')).toBe('no-store');
      expect(await reply.json()).toEqual({ error: 'invalid_request' });
    }
    const head = await fetch(badUrl, { method: 'HEAD', headers: { cookie } });
    expect(head.status).toBe(400);
    expect(await head.text()).toBe('');

    const wrongOrigin = await fetch(badUrl, { method: 'POST', headers: { ...headers, origin: 'https://foreign.invalid' } });
    expect(wrongOrigin.status).toBe(403);
    expect(await wrongOrigin.json()).toEqual({ error: 'forbidden', reason: 'origin' });
    const missingHeader = await fetch(badUrl, { method: 'POST', headers: { cookie, origin: base } });
    expect(missingHeader.status).toBe(403);
    expect(await missingHeader.json()).toEqual({ error: 'forbidden', reason: 'request-header' });
    const missingSession = await fetch(badUrl, { method: 'POST', headers: mutationHeaders });
    expect(missingSession.status).toBe(401);
    const invalidMutation = await fetch(badUrl, { method: 'POST', headers });
    expect(invalidMutation.status).toBe(400);
    expect(await invalidMutation.json()).toEqual({ error: 'invalid_request' });

    // A valid escape is decoded once; it is an unknown ID, not a malformed URL.
    const encodedPercent = await fetch(`${base}/api/projects/%25zz`, { headers: { cookie } });
    expect(encodedPercent.status).toBe(404);
    expect((await fetch(`${base}/api/projects/${project.id}`, { headers: { cookie } })).status).toBe(200);
    expect(database.prepare('SELECT COUNT(*) AS count FROM projects').get()).toEqual({ count: 1 });
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_create_command').get()).toEqual({ count: 1 });
  });

  it('keeps an internal URIError a generic application failure', async () => {
    const password = 'Synthetic owner password for application error checks';
    const owners = new OwnerRepository(database);
    owners.createAccount(await hashPassword(password));
    const login = await fetch(`${base}/api/session`, {
      method: 'POST',
      headers: { origin: base, 'x-project-manager-request': '1', 'content-type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    expect(login.status).toBe(200);
    const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const find = vi.spyOn(ProjectRepository.prototype, 'findProject').mockImplementationOnce(() => {
      throw new URIError('synthetic internal application failure');
    });
    try {
      const reply = await fetch(`${base}/api/projects/valid-id`, { headers: { cookie } });
      expect(reply.status).toBe(500);
      expect(await reply.json()).toEqual({ error: 'internal_error' });
    } finally {
      find.mockRestore();
    }
  });

  it('answers the panel API as before when no MCP endpoint is composed', async () => {
    expect((await fetch(`${base}/healthz`)).status).toBe(200);
    // The panel's own guard still answers first, so nothing about the shared
    // database or its addresses changes when MCP is absent.
    expect((await fetch(`${base}/api/projects`)).status).toBe(401);
    // A plain process without the endpoint serves no `/mcp` at all.
    expect((await fetch(`${base}/mcp`, { method: 'POST' })).status).toBe(404);
  });

  it('mounts `/mcp` with its own guard and leaves the panel API untouched', async () => {
    await remountWithMcp();
    const issued = tokens.issue('Codex', NOW);

    // The endpoint exists and refuses a call without its credential.
    const refused = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'forbidden', reason: 'authorization' });

    // A valid credential reaches the SDK and negotiates the 2025-era transport.
    const accepted = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${issued.token}`,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-06-18',
          capabilities: {},
          clientInfo: { name: 'wiring-check', version: '0.0.0' },
        },
      }),
    });
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get('mcp-session-id')).toBeTruthy();

    // The panel API keeps its own guard next to the endpoint.
    expect((await fetch(`${base}/api/projects`)).status).toBe(401);
    expect((await fetch(`${base}/api/unknown`)).status).toBe(404);
  });
});
