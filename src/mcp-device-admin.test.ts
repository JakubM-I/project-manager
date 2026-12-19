import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from './auth/password.js';
import { OwnerRepository } from './auth/sessions.js';
import { openDatabase, type SqliteDatabase } from './db/database.js';
import { prepareMigrations, runMigrations } from './db/migrations.js';
import { OwnerApprovalRepository } from './mcp/approvals.js';
import { DirectoryBindingRepository } from './mcp/bindings.js';
import { McpDeviceRepository } from './mcp/devices.js';
import { generateDeviceKeyPair } from './mcp/local-state.js';
import { McpClientTokenRepository } from './mcp/tokens.js';
import { readDeviceAdminCommand, runDeviceAdminCommand } from './mcp-device-admin.js';

let root: string;
let databasePath: string;
let database: SqliteDatabase;

const NOW = Date.parse('2026-12-15T18:00:00.000Z');
const OWNER_PASSWORD = 'poprawne-haslo-123';

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'pm-mcp-admin-'));
  databasePath = join(root, 'test.sqlite');
  database = openDatabase(databasePath);
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', 'migrations')));
  database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p1', 'Projekt Łąka', 'active');
  database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p2', 'Inny projekt', 'planned');
  await new OwnerRepository(database).createAccount(await hashPassword(OWNER_PASSWORD));
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(root, { recursive: true, force: true });
});

async function run(
  argv: readonly string[],
  options: { readonly password?: string; readonly nowMs?: number } = {},
): Promise<{ outcome: Awaited<ReturnType<typeof runDeviceAdminCommand>>; answer: Record<string, unknown> }> {
  const command = readDeviceAdminCommand(argv);
  if (command === undefined) {
    throw new Error(`the command line was refused: ${argv.join(' ')}`);
  }
  const lines: string[] = [];
  const outcome = await runDeviceAdminCommand(command, {
    databasePath,
    now: () => options.nowMs ?? NOW,
    stdout: (message) => lines.push(message),
    ...(command.kind === 'approve' && {
      readOwnerPassword: async () => {
        if (options.password === undefined) {
          throw new Error('no password supplied');
        }
        return options.password;
      },
    }),
  });
  return { outcome, answer: lines.length === 0 ? {} : (JSON.parse(lines.join('')) as Record<string, unknown>) };
}

function submitRegistration(label: string, publicKey: string): string {
  const tokens = new McpClientTokenRepository(database);
  const issued = tokens.issue('Codex', NOW);
  const approvals = new OwnerApprovalRepository(database);
  const submitted = approvals.submit({
    operation: 'register_device',
    payload: { label, publicKey },
    summary: `Zarejestruj urządzenie „${label}”.`,
    nowMs: NOW,
    tokenId: issued.record.id,
    requestKey: `register-${label}-${publicKey.slice(0, 8)}`,
  });
  if (submitted.result !== 'submitted') {
    throw new Error('the registration was not submitted');
  }
  return submitted.approval.id;
}

describe('mcp:device:admin', () => {
  it('registers nothing until the owner password approves that request', async () => {
    const keys = generateDeviceKeyPair();
    const approvalId = submitRegistration('Mac', keys.publicKey);

    const wrong = await run(['approve', approvalId], { password: 'zle-haslo' });
    expect(wrong.outcome.result).toBe('refused');
    expect(new McpDeviceRepository(database, new OwnerApprovalRepository(database)).list()).toEqual([]);

    const missing = await run(['approve', approvalId]);
    expect(missing.outcome.result).toBe('refused');
    expect(new McpDeviceRepository(database, new OwnerApprovalRepository(database)).list()).toEqual([]);

    const approved = await run(['approve', approvalId], { password: OWNER_PASSWORD });
    expect(approved.outcome).toEqual({ result: 'ok' });
    expect(approved.answer).toMatchObject({
      result: 'registered',
      approvalId,
      label: 'Mac',
      publicKey: keys.publicKey,
    });
    expect(JSON.stringify(approved.answer)).not.toContain(keys.privateKey);

    const again = await run(['approve', approvalId], { password: OWNER_PASSWORD, nowMs: NOW + 1000 });
    expect(again.answer['deviceId']).toBe(approved.answer['deviceId']);
    expect(new McpDeviceRepository(database, new OwnerApprovalRepository(database)).list()).toHaveLength(1);
  });

  it('declines a request without creating a device, and revocation stops confirmation', async () => {
    const keys = generateDeviceKeyPair();
    const declinedId = submitRegistration('Odrzucony', keys.publicKey);
    const declined = await run(['decline', declinedId]);
    expect(declined.outcome).toEqual({ result: 'ok' });
    expect(declined.answer['decision']).toBe('declined');
    expect(new McpDeviceRepository(database, new OwnerApprovalRepository(database)).list()).toEqual([]);

    const approvalId = submitRegistration('Mac', generateDeviceKeyPair().publicKey);
    const approved = await run(['approve', approvalId], { password: OWNER_PASSWORD });
    const revoked = await run(['revoke', approved.answer['deviceId'] as string], { nowMs: NOW + 5000 });
    expect(revoked.answer['result']).toBe('revoked');
    const device = new McpDeviceRepository(database, new OwnerApprovalRepository(database)).find(
      approved.answer['deviceId'] as string,
    );
    expect(device?.revokedAt).not.toBeNull();
  });

  it('binds one directory without changing another, and a second approval rewires only the first', async () => {
    const keys = generateDeviceKeyPair();
    const registrationId = submitRegistration('Mac', keys.publicKey);
    const registered = await run(['approve', registrationId], { password: OWNER_PASSWORD });
    const deviceId = registered.answer['deviceId'] as string;
    const directoryA = 'a'.repeat(64);
    const directoryB = 'b'.repeat(64);
    const tokens = new McpClientTokenRepository(database);
    const issued = tokens.issue('Codex', NOW + 1);
    const approvals = new OwnerApprovalRepository(database);

    const bind = (projectId: string, directoryId: string, key: string): string => {
      const submitted = approvals.submit({
        operation: 'bind_directory',
        payload: { projectId, deviceId, directoryId },
        summary: `Powiąż katalog z projektem ${projectId}.`,
        nowMs: NOW + 1000,
        tokenId: issued.record.id,
        requestKey: key,
      });
      if (submitted.result !== 'submitted') {
        throw new Error('the bind was not submitted');
      }
      return submitted.approval.id;
    };

    const first = bind('p1', directoryA, 'bind-directory-a');
    const second = bind('p1', directoryB, 'bind-directory-b');
    await run(['approve', first], { password: OWNER_PASSWORD, nowMs: NOW + 2000 });
    await run(['approve', second], { password: OWNER_PASSWORD, nowMs: NOW + 3000 });

    const repository = new DirectoryBindingRepository(database, approvals);
    expect(repository.listActive()).toHaveLength(2);

    const rewired = bind('p2', directoryA, 'bind-directory-a-again');
    await run(['approve', rewired], { password: OWNER_PASSWORD, nowMs: NOW + 4000 });
    const active = repository.listActive();
    expect(active).toHaveLength(2);
    expect(active.find((binding) => binding.directoryId === directoryA)?.projectId).toBe('p2');
    expect(active.find((binding) => binding.directoryId === directoryB)?.projectId).toBe('p1');
    expect(database.prepare('SELECT id, name FROM projects WHERE id = ?').get('p1')).toEqual({
      id: 'p1',
      name: 'Projekt Łąka',
    });
  });

  it('refuses a command line it cannot act on', () => {
    expect(readDeviceAdminCommand(['approve'])).toBeUndefined();
    expect(readDeviceAdminCommand(['pending', 'extra'])).toBeUndefined();
    expect(readDeviceAdminCommand(['list'])).toEqual({ kind: 'list' });
  });

  it('refuses a binding whose device was revoked between the request and the approval', async () => {
    const registrationId = submitRegistration('Mac', generateDeviceKeyPair().publicKey);
    const registered = await run(['approve', registrationId], { password: OWNER_PASSWORD });
    const deviceId = registered.answer['deviceId'] as string;

    const issued = new McpClientTokenRepository(database).issue('Codex', NOW + 1);
    const approvals = new OwnerApprovalRepository(database);
    const submitted = approvals.submit({
      operation: 'bind_directory',
      payload: { projectId: 'p1', deviceId, directoryId: 'a'.repeat(64) },
      summary: 'Powiąż katalog z projektem p1.',
      nowMs: NOW + 1000,
      tokenId: issued.record.id,
      requestKey: 'bind-after-revoke',
    });
    if (submitted.result !== 'submitted') {
      throw new Error('the bind was not submitted');
    }

    // The owner revokes the device after the request was submitted.
    await run(['revoke', deviceId], { nowMs: NOW + 1500 });

    const approved = await run(['approve', submitted.approval.id], {
      password: OWNER_PASSWORD,
      nowMs: NOW + 2000,
    });
    // The refusal is distinguishable and creates nothing.
    expect(approved.outcome.result).toBe('refused');
    expect(approved.answer).toMatchObject({ result: 'refused', reason: 'device_revoked' });

    const bindings = new DirectoryBindingRepository(database, approvals);
    expect(bindings.list()).toEqual([]);
    expect(bindings.listActive()).toEqual([]);

    // The decision stays on record with the refusal, so the helper reads that
    // this request will never produce local state.
    const stored = approvals.find(submitted.approval.id);
    expect(stored?.decision).toBe('approved');
    expect(stored?.effectRefusal).toBe('device_revoked');

    // Repeating the approval answers the same refusal instead of retrying.
    const repeated = await run(['approve', submitted.approval.id], {
      password: OWNER_PASSWORD,
      nowMs: NOW + 3000,
    });
    expect(repeated.outcome.result).toBe('refused');
    expect(bindings.list()).toEqual([]);
  });

  it('keeps a historical binding when its device is revoked later', async () => {
    const registrationId = submitRegistration('Mac', generateDeviceKeyPair().publicKey);
    const registered = await run(['approve', registrationId], { password: OWNER_PASSWORD });
    const deviceId = registered.answer['deviceId'] as string;

    const issued = new McpClientTokenRepository(database).issue('Codex', NOW + 1);
    const approvals = new OwnerApprovalRepository(database);
    const submitted = approvals.submit({
      operation: 'bind_directory',
      payload: { projectId: 'p1', deviceId, directoryId: 'b'.repeat(64) },
      summary: 'Powiąż katalog z projektem p1.',
      nowMs: NOW + 1000,
      tokenId: issued.record.id,
      requestKey: 'bind-then-revoke',
    });
    if (submitted.result !== 'submitted') {
      throw new Error('the bind was not submitted');
    }
    const bound = await run(['approve', submitted.approval.id], { password: OWNER_PASSWORD, nowMs: NOW + 2000 });
    expect(bound.answer['result']).toBe('bound');

    await run(['revoke', deviceId], { nowMs: NOW + 3000 });

    // The applied request keeps its historical effect; the binding row is not
    // deleted or reactivated, and repeating the approval does not add another.
    const again = await run(['approve', submitted.approval.id], {
      password: OWNER_PASSWORD,
      nowMs: NOW + 4000,
    });
    expect(again.answer).toMatchObject({ result: 'bound', bindingId: bound.answer['bindingId'] });
    const bindings = new DirectoryBindingRepository(database, approvals);
    expect(bindings.list()).toHaveLength(1);
    expect(bindings.listActive()).toHaveLength(1);
  });
});
