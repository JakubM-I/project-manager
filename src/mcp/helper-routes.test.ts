import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { ProjectRepository } from '../projects/repository.js';
import { OwnerApprovalRepository } from './approvals.js';
import { signBindingRequest } from './binding-signature.js';
import { DirectoryBindingRepository } from './bindings.js';
import { BindingChallengeRepository } from './challenges.js';
import { McpDeviceRepository } from './devices.js';
import { HELPER_MOUNT_PATH } from './helper-api.js';
import { createHelperRouter } from './helper-routes.js';
import { generateDeviceKeyPair, privateKeyBuffer } from './local-state.js';
import { approveAndApply } from './owner-effect.js';
import { McpClientTokenRepository } from './tokens.js';
import express from 'express';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let approvals: OwnerApprovalRepository;
let devices: McpDeviceRepository;
let bindings: DirectoryBindingRepository;
let challenges: BindingChallengeRepository;
let tokens: McpClientTokenRepository;
let server: Server;
let origin: string;

const NOW = Date.parse('2026-12-15T18:00:00.000Z');

async function reservePort(): Promise<number> {
  const probe = createServer();
  await new Promise<void>((settle) => {
    probe.listen(0, '127.0.0.1', () => settle());
  });
  const address = probe.address();
  const port = address !== null && typeof address !== 'string' ? address.port : 0;
  await new Promise<void>((settle, reject) => {
    probe.close((error) => (error === undefined ? settle() : reject(error)));
  });
  return port;
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-helper-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  approvals = new OwnerApprovalRepository(database);
  devices = new McpDeviceRepository(database, approvals);
  bindings = new DirectoryBindingRepository(database, approvals);
  challenges = new BindingChallengeRepository(database);
  tokens = new McpClientTokenRepository(database);

  const port = await reservePort();
  const app = express();
  app.use(
    HELPER_MOUNT_PATH,
    createHelperRouter({
      projects,
      tokens,
      approvals,
      devices,
      bindings,
      challenges,
      port,
      now: () => NOW,
    }),
  );
  server = await new Promise<Server>((settle) => {
    const listening = app.listen(port, '127.0.0.1', () => settle(listening));
  });
  origin = `http://127.0.0.1:${port}`;
});

afterEach(async () => {
  if (server !== undefined) {
    await new Promise<void>((settle, reject) => {
      server.close((error) => (error === undefined ? settle() : reject(error)));
    });
  }
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

async function call(
  method: 'GET' | 'POST',
  path: string,
  options: { readonly token?: string; readonly body?: unknown } = {},
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.token !== undefined) {
    headers.authorization = `Bearer ${options.token}`;
  }
  let payload: string | undefined;
  if (options.body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(options.body);
  }
  const response = await fetch(`${origin}${HELPER_MOUNT_PATH}${path}`, {
    method,
    headers,
    ...(payload !== undefined && { body: payload }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

function createProject(): string {
  const outcome = projects.createProject(
    'owner',
    'create-project',
    'a'.repeat(64),
    { name: 'Projekt Łąka', status: 'active', description: null, currentState: null },
    NOW,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the project was not created');
  }
  return outcome.project.id;
}

describe('helper HTTP', () => {
  it('keeps registration pending until the owner applies it, and retries the same request', async () => {
    const issued = tokens.issue('Codex', NOW);
    const keys = generateDeviceKeyPair();
    const body = { requestKey: 'request-register-1', label: 'Mac', publicKey: keys.publicKey };

    expect((await call('POST', '/registrations', { body })).status).toBe(403);
    expect(approvals.listPending(NOW)).toEqual([]);

    const created = await call('POST', '/registrations', { token: issued.token, body });
    expect(created.status).toBe(200);
    expect(created.body['replayed']).toBe(false);
    expect(created.body['decision']).toBeNull();
    expect(created.body['device']).toBeNull();
    expect(JSON.stringify(created.body)).not.toContain(keys.privateKey);
    expect(devices.list()).toEqual([]);

    const replayed = await call('POST', '/registrations', { token: issued.token, body });
    expect(replayed.body['replayed']).toBe(true);
    expect(replayed.body['approvalId']).toBe(created.body['approvalId']);
    expect(approvals.listPending(NOW)).toHaveLength(1);

    const conflict = await call('POST', '/registrations', {
      token: issued.token,
      body: { ...body, label: 'Inny' },
    });
    expect(conflict.status).toBe(409);
    expect(approvals.listPending(NOW)).toHaveLength(1);

    const other = tokens.issue('Cursor', NOW);
    const hidden = await call('GET', `/requests/${created.body['approvalId'] as string}`, { token: other.token });
    expect(hidden.status).toBe(404);

    const waiting = await call('GET', `/requests/${created.body['approvalId'] as string}`, { token: issued.token });
    expect(waiting.body['decision']).toBeNull();

    const applied = approveAndApply({
      database,
      approvals,
      devices,
      bindings,
      approvalId: created.body['approvalId'] as string,
      nowMs: NOW + 1000,
    });
    expect(applied.result).toBe('registered');

    const ready = await call('GET', `/requests/${created.body['approvalId'] as string}`, { token: issued.token });
    expect(ready.body['decision']).toBe('approved');
    expect(ready.body['device']).toMatchObject({ label: 'Mac', publicKey: keys.publicKey });
    expect(JSON.stringify(ready.body)).not.toContain(keys.privateKey);
  });

  it('accepts a binding only when the device key signed that directory identity', async () => {
    const issued = tokens.issue('Codex', NOW);
    const projectId = createProject();
    const keys = generateDeviceKeyPair();
    const registered = await call('POST', '/registrations', {
      token: issued.token,
      body: { requestKey: 'request-register-2', label: 'Mac', publicKey: keys.publicKey },
    });
    approveAndApply({
      database,
      approvals,
      devices,
      bindings,
      approvalId: registered.body['approvalId'] as string,
      nowMs: NOW,
    });
    const deviceId = devices.list()[0]?.id;
    if (deviceId === undefined) {
      throw new Error('the device was not registered');
    }
    const directoryId = 'a'.repeat(64);
    const claims = { deviceId, projectId, directoryId };
    const unsigned = await call('POST', '/bindings', {
      token: issued.token,
      body: { requestKey: 'request-bind-1', ...claims, signature: 'not-a-signature' },
    });
    expect(unsigned.status).toBe(403);
    expect(bindings.list()).toEqual([]);

    const signed = await call('POST', '/bindings', {
      token: issued.token,
      body: {
        requestKey: 'request-bind-1',
        ...claims,
        signature: signBindingRequest(claims, privateKeyBuffer({
          format: 1,
          deviceId,
          label: 'Mac',
          algorithm: 'ed25519',
          publicKey: keys.publicKey,
          privateKey: keys.privateKey,
          registeredAt: new Date(NOW).toISOString(),
          revokedAt: null,
        })),
      },
    });
    expect(signed.status).toBe(200);
    expect(signed.body['operation']).toBe('bind_directory');
    expect(JSON.stringify(signed.body)).not.toContain('/tmp');
    expect(JSON.stringify(approvals.find(signed.body['approvalId'] as string)?.payload)).not.toContain('directory":');

    const missing = await call('GET', '/challenges/no-such-challenge', { token: issued.token });
    expect(missing.status).toBe(404);

    const challenge = challenges.issue({
      tokenId: issued.record.id,
      projectId,
      purpose: 'read_context',
      nowMs: NOW,
    });
    if (challenge === undefined) {
      throw new Error('the challenge was not issued');
    }
    const other = tokens.issue('Cursor', NOW);
    expect((await call('GET', `/challenges/${challenge.challenge}`, { token: other.token })).status).toBe(404);
    const visible = await call('GET', `/challenges/${challenge.challenge}`, { token: issued.token });
    expect(visible.status).toBe(200);
    expect(visible.body).toMatchObject({
      tokenId: issued.record.id,
      projectId,
      purpose: 'read_context',
      consumed: false,
    });
  });

  it('keeps a legacy id with spaces exact and refuses a binding after a revoke', async () => {
    const issued = tokens.issue('Codex', NOW);
    const keys = generateDeviceKeyPair();
    const registered = await call('POST', '/registrations', {
      token: issued.token,
      body: { requestKey: 'request-register-legacy', label: 'Mac', publicKey: keys.publicKey },
    });
    approveAndApply({
      database,
      approvals,
      devices,
      bindings,
      approvalId: registered.body['approvalId'] as string,
      nowMs: NOW,
    });
    const deviceId = devices.list()[0]?.id;
    if (deviceId === undefined) {
      throw new Error('the device was not registered');
    }

    // Two cards whose ids differ only by the spaces around them.
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run(
      ' exact-legacy-id ',
      'Ze spacjami',
      'active',
    );
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run(
      'exact-legacy-id',
      'Bez spacji',
      'active',
    );
    const directoryId = 'c'.repeat(64);
    const claims = { deviceId, projectId: ' exact-legacy-id ', directoryId };
    const signed = await call('POST', '/bindings', {
      token: issued.token,
      body: {
        requestKey: 'request-bind-legacy',
        ...claims,
        signature: signBindingRequest(claims, privateKeyBuffer({
          format: 1,
          deviceId,
          label: 'Mac',
          algorithm: 'ed25519',
          publicKey: keys.publicKey,
          privateKey: keys.privateKey,
          registeredAt: new Date(NOW).toISOString(),
          revokedAt: null,
        })),
      },
    });
    expect(signed.status).toBe(200);
    const stored = approvals.find(signed.body['approvalId'] as string);
    expect(stored?.payload['projectId']).toBe(' exact-legacy-id ');

    // The decision names the exact card: the other one is untouched.
    const applied = approveAndApply({
      database,
      approvals,
      devices,
      bindings,
      approvalId: signed.body['approvalId'] as string,
      nowMs: NOW + 1000,
    });
    expect(applied.result).toBe('bound');
    if (applied.result === 'bound') {
      expect(applied.binding.projectId).toBe(' exact-legacy-id ');
    }

    const requestUrl = '/requests/' + String(signed.body['approvalId']);
    const result = await call('GET', requestUrl, { token: issued.token });
    expect(result.status).toBe(200);
    expect(result.body['binding']).toMatchObject({
      projectId: ' exact-legacy-id ',
      projectName: 'Ze spacjami',
      projectUrl: origin + '/projects/%20exact-legacy-id%20',
    });
    const another = tokens.issue('Other', NOW);
    expect((await call('GET', requestUrl, { token: another.token })).status).toBe(404);

    // A revoke between submission and approval refuses the effect and creates
    // no active binding for the second directory.
    const secondClaims = { deviceId, projectId: 'exact-legacy-id', directoryId: 'd'.repeat(64) };
    const pending = await call('POST', '/bindings', {
      token: issued.token,
      body: {
        requestKey: 'request-bind-after-revoke',
        ...secondClaims,
        signature: signBindingRequest(secondClaims, privateKeyBuffer({
          format: 1,
          deviceId,
          label: 'Mac',
          algorithm: 'ed25519',
          publicKey: keys.publicKey,
          privateKey: keys.privateKey,
          registeredAt: new Date(NOW).toISOString(),
          revokedAt: null,
        })),
      },
    });
    expect(pending.status).toBe(200);
    devices.revoke(deviceId, NOW + 2000);
    const stale = await call('GET', requestUrl, { token: issued.token });
    expect(JSON.stringify(stale.body['binding'])).not.toContain('projectName');
    expect(JSON.stringify(stale.body['binding'])).not.toContain('projectUrl');
    const refused = approveAndApply({
      database,
      approvals,
      devices,
      bindings,
      approvalId: pending.body['approvalId'] as string,
      nowMs: NOW + 3000,
    });
    expect(refused.result).toBe('refused');
    expect(bindings.listActive().map((binding) => binding.projectId)).toEqual([' exact-legacy-id ']);

    const status = await call('GET', `/requests/${pending.body['approvalId'] as string}`, { token: issued.token });
    expect(status.body).toMatchObject({ decision: 'approved', effectRefusal: 'device_revoked', binding: null });
  });

  it('reads the device of its own client only, including the revocation', async () => {
    const issued = tokens.issue('Codex', NOW);
    const keys = generateDeviceKeyPair();
    const registered = await call('POST', '/registrations', {
      token: issued.token,
      body: { requestKey: 'request-register-device-read', label: 'Mac', publicKey: keys.publicKey },
    });
    approveAndApply({
      database,
      approvals,
      devices,
      bindings,
      approvalId: registered.body['approvalId'] as string,
      nowMs: NOW,
    });
    const deviceId = devices.list()[0]?.id;
    if (deviceId === undefined) {
      throw new Error('the device was not registered');
    }

    const own = await call('GET', `/devices/${deviceId}`, { token: issued.token });
    expect(own.status).toBe(200);
    expect(own.body).toMatchObject({ device: { id: deviceId, label: 'Mac', revokedAt: null } });

    // Another client cannot read it, and an unknown id answers the same way.
    const other = tokens.issue('Cursor', NOW);
    expect((await call('GET', `/devices/${deviceId}`, { token: other.token })).status).toBe(404);
    expect((await call('GET', '/devices/no-such-device', { token: issued.token })).status).toBe(404);

    devices.revoke(deviceId, NOW + 1000);
    const revoked = await call('GET', `/devices/${deviceId}`, { token: issued.token });
    expect(revoked.body).toMatchObject({ device: { id: deviceId, revokedAt: new Date(NOW + 1000).toISOString() } });
  });
});
