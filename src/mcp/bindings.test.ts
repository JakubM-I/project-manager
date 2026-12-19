import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { OwnerApprovalRepository, approvalFingerprint, canonicalPayload } from './approvals.js';
import { DirectoryBindingRepository } from './bindings.js';
import { CHALLENGE_TTL_MS, BindingChallengeRepository } from './challenges.js';
import {
  McpDeviceRepository,
  isEd25519PublicKey,
  readDeviceLabel,
  DEVICE_LABEL_MAX_CHARACTERS,
} from './devices.js';
import { generateDeviceKeyPair } from './local-state.js';
import { McpClientTokenRepository } from './tokens.js';

let directory: string;
let database: SqliteDatabase;
let approvals: OwnerApprovalRepository;
let devices: McpDeviceRepository;
let bindings: DirectoryBindingRepository;
let challenges: BindingChallengeRepository;
let tokens: McpClientTokenRepository;

const NOW = Date.parse('2026-12-15T18:00:00.000Z');
let approvalTokenId = '';
let approvalSeq = 0;

function createApproval(input: {
  readonly operation: 'register_device' | 'bind_directory';
  readonly payload: Record<string, unknown>;
  readonly summary: string;
  readonly nowMs: number;
}): ReturnType<OwnerApprovalRepository['create']> {
  approvalSeq += 1;
  return approvals.create({
    ...input,
    tokenId: approvalTokenId,
    requestKey: `request-${String(approvalSeq).padStart(4, '0')}`,
  });
}
const DIRECTORY_A = 'a'.repeat(64);
const DIRECTORY_B = 'b'.repeat(64);

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-bindings-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  approvals = new OwnerApprovalRepository(database);
  devices = new McpDeviceRepository(database, approvals);
  bindings = new DirectoryBindingRepository(database, approvals);
  challenges = new BindingChallengeRepository(database);
  tokens = new McpClientTokenRepository(database);
  approvalTokenId = tokens.issue('Codex', NOW).record.id;
  approvalSeq = 0;
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

function createProject(id: string): void {
  database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run(id, `Projekt ${id}`, 'active');
}

/** One request the owner has already approved, as the local command would leave it. */
function approvedRegister(label: string, publicKey: string): string {
  const approval = createApproval({
    operation: 'register_device',
    payload: { label, publicKey },
    summary: `Zarejestruj urządzenie „${label}”.`,
    nowMs: NOW,
  });
  approvals.decide({
    approvalId: approval.id,
    decision: 'approved',
    expectedFingerprint: approval.fingerprint,
    nowMs: NOW,
  });
  return approval.id;
}

function approvedBind(input: {
  projectId: string;
  deviceId: string;
  directoryId: string;
}): string {
  const approval = createApproval({
    operation: 'bind_directory',
    payload: input,
    summary: 'Powiąż katalog z projektem.',
    nowMs: NOW,
  });
  approvals.decide({
    approvalId: approval.id,
    decision: 'approved',
    expectedFingerprint: approval.fingerprint,
    nowMs: NOW,
  });
  return approval.id;
}

function registerDevice(label = 'Mac'): { deviceId: string; publicKey: string; privateKey: string } {
  const keys = generateDeviceKeyPair();
  const approvalId = approvedRegister(label, keys.publicKey);
  const outcome = devices.register({ label, publicKey: keys.publicKey, approvalId, nowMs: NOW });
  if (outcome.result !== 'registered') {
    throw new Error(`the device was not registered: ${outcome.result}`);
  }
  return { deviceId: outcome.device.id, ...keys };
}

describe('owner approvals', () => {
  it('serializes the same facts to the same fingerprint whatever the key order', () => {
    expect(canonicalPayload({ b: 2, a: 1 })).toBe(canonicalPayload({ a: 1, b: 2 }));
    expect(approvalFingerprint({ a: 1, b: 2 })).toBe(approvalFingerprint({ b: 2, a: 1 }));
    expect(approvalFingerprint({ a: 1 })).not.toBe(approvalFingerprint({ a: 2 }));
  });

  it('records a request without applying anything and decides it once', () => {
    const approval = createApproval({
      operation: 'register_device',
      payload: { label: 'Mac', publicKey: 'k'.repeat(44) },
      summary: 'Zarejestruj urządzenie „Mac”.',
      nowMs: NOW,
    });

    // Asking changes nothing: there is no device and nothing is approved yet.
    expect(devices.list()).toEqual([]);
    expect(approvals.isApproved(approval.id)).toBe(false);
    expect(approvals.listPending(NOW)).toHaveLength(1);

    const approved = approvals.decide({
      approvalId: approval.id,
      decision: 'approved',
      expectedFingerprint: approval.fingerprint,
      nowMs: NOW + 1000,
    });
    expect(approved).toMatchObject({ result: 'approved', approval: { decision: 'approved' } });
    expect(approvals.isApproved(approval.id)).toBe(true);
    expect(approvals.listPending(NOW + 1000)).toEqual([]);

    // A second decision cannot change the first one.
    expect(
      approvals.decide({
        approvalId: approval.id,
        decision: 'declined',
        expectedFingerprint: approval.fingerprint,
        nowMs: NOW + 2000,
      }),
    ).toMatchObject({ result: 'already_decided', approval: { decision: 'approved' } });
  });

  it('refuses a decision on changed content and on an expired request', () => {
    const approval = createApproval({
      operation: 'register_device',
      payload: { label: 'Mac', publicKey: 'k'.repeat(44) },
      summary: 'Zarejestruj urządzenie „Mac”.',
      nowMs: NOW,
    });

    // The owner must decide what was shown: another fingerprint cannot approve it.
    expect(
      approvals.decide({
        approvalId: approval.id,
        decision: 'approved',
        expectedFingerprint: 'f'.repeat(64),
        nowMs: NOW + 1000,
      }),
    ).toMatchObject({ result: 'content_changed' });
    expect(approvals.isApproved(approval.id)).toBe(false);

    // A request that waited past its window is not decidable either.
    expect(
      approvals.decide({
        approvalId: approval.id,
        decision: 'approved',
        expectedFingerprint: approval.fingerprint,
        nowMs: NOW + 31 * 60_000,
      }),
    ).toMatchObject({ result: 'expired' });
    expect(approvals.decide({
      approvalId: 'no-such-approval',
      decision: 'approved',
      expectedFingerprint: approval.fingerprint,
      nowMs: NOW,
    })).toEqual({ result: 'not_found' });
  });

  it('does not count a row whose payload was changed after the decision', () => {
    const approval = createApproval({
      operation: 'register_device',
      payload: { label: 'Mac', publicKey: 'k'.repeat(44) },
      summary: 'Zarejestruj urządzenie „Mac”.',
      nowMs: NOW,
    });
    approvals.decide({
      approvalId: approval.id,
      decision: 'approved',
      expectedFingerprint: approval.fingerprint,
      nowMs: NOW,
    });
    expect(approvals.isApproved(approval.id)).toBe(true);

    // The approved content is what counts, not merely the word "approved".
    database
      .prepare('UPDATE mcp_owner_approval SET payload = ? WHERE id = ?')
      .run(JSON.stringify({ label: 'Mac', publicKey: 'x'.repeat(44) }), approval.id);
    expect(approvals.isApproved(approval.id)).toBe(false);
  });
});

describe('MCP devices', () => {
  it('registers a public key only after the owner approved it, and never a private one', () => {
    const keys = generateDeviceKeyPair();
    const approvalId = approvedRegister('Mac', keys.publicKey);
    const outcome = devices.register({ label: 'Mac', publicKey: keys.publicKey, approvalId, nowMs: NOW });
    expect(outcome).toMatchObject({
      result: 'registered',
      device: {
        label: 'Mac',
        algorithm: 'ed25519',
        publicKey: keys.publicKey,
        registeredAt: '2026-12-15T18:00:00.000Z',
        approvalId,
        revokedAt: null,
      },
    });

    const row = database.prepare('SELECT * FROM mcp_device').get() as Record<string, unknown>;
    expect(row['public_key']).toBe(keys.publicKey);
    // The private half exists only in the caller's state directory.
    expect(JSON.stringify(row)).not.toContain(keys.privateKey);
    expect(Object.keys(row).sort()).toEqual([
      'approval_id',
      'id',
      'key_algorithm',
      'label',
      'public_key',
      'registered_at',
      'revoked_at',
    ]);
  });

  it('refuses a registration nobody approved, or one approved for another key', () => {
    const keys = generateDeviceKeyPair();
    const other = generateDeviceKeyPair();

    // No approval at all: access to the command is not a confirmation.
    expect(
      devices.register({ label: 'Mac', publicKey: keys.publicKey, approvalId: 'no-such', nowMs: NOW }),
    ).toEqual({ result: 'not_approved' });

    // A request that is still undecided creates nothing.
    const pending = createApproval({
      operation: 'register_device',
      payload: { label: 'Mac', publicKey: keys.publicKey },
      summary: 'Zarejestruj urządzenie „Mac”.',
      nowMs: NOW,
    });
    expect(
      devices.register({ label: 'Mac', publicKey: keys.publicKey, approvalId: pending.id, nowMs: NOW }),
    ).toEqual({ result: 'not_approved' });

    // An approval for another key does not register this one.
    const forOther = approvedRegister('Mac', other.publicKey);
    expect(
      devices.register({ label: 'Mac', publicKey: keys.publicKey, approvalId: forOther, nowMs: NOW }),
    ).toEqual({ result: 'not_approved' });

    // A declined request creates nothing either.
    const declined = createApproval({
      operation: 'register_device',
      payload: { label: 'Mac', publicKey: keys.publicKey },
      summary: 'Zarejestruj urządzenie „Mac”.',
      nowMs: NOW,
    });
    approvals.decide({
      approvalId: declined.id,
      decision: 'declined',
      expectedFingerprint: declined.fingerprint,
      nowMs: NOW,
    });
    expect(
      devices.register({ label: 'Mac', publicKey: keys.publicKey, approvalId: declined.id, nowMs: NOW }),
    ).toEqual({ result: 'not_approved' });

    expect(devices.list()).toEqual([]);
  });

  it('refuses a key that is not one Ed25519 public key and a key already registered', () => {
    expect(devices.register({ label: 'Mac', publicKey: 'not-a-key', approvalId: 'x', nowMs: NOW })).toEqual({
      result: 'invalid_key',
    });
    expect(
      devices.register({ label: 'Mac', publicKey: 'a'.repeat(44), approvalId: 'x', nowMs: NOW }),
    ).toEqual({ result: 'invalid_key' });

    const registered = registerDevice('Mac');
    const duplicate = approvedRegister('Other', registered.publicKey);
    expect(
      devices.register({ label: 'Other', publicKey: registered.publicKey, approvalId: duplicate, nowMs: NOW }),
    ).toEqual({ result: 'duplicate_key' });
  });

  it('revokes a device once and keeps the time access ended', () => {
    const device = registerDevice();

    expect(devices.revoke('no-such-device', NOW)).toEqual({ result: 'not_found' });
    expect(devices.revoke(device.deviceId, NOW + 60_000)).toMatchObject({
      result: 'revoked',
      device: { id: device.deviceId, revokedAt: '2026-12-15T18:01:00.000Z' },
    });
    // A repeated revoke reports the stored time instead of moving it.
    expect(devices.revoke(device.deviceId, NOW + 120_000)).toMatchObject({
      result: 'already_revoked',
      device: { revokedAt: '2026-12-15T18:01:00.000Z' },
    });
  });

  it('lists metadata only and reads a label trimmed, bounded and without control characters', () => {
    registerDevice('Mac');
    const listed = devices.list();
    expect(listed.map((device) => device.label)).toEqual(['Mac']);
    expect(Object.keys(listed[0] ?? {}).sort()).toEqual([
      'algorithm',
      'approvalId',
      'id',
      'label',
      'publicKey',
      'registeredAt',
      'revokedAt',
    ]);

    expect(readDeviceLabel('  MacBook  ')).toBe('MacBook');
    expect(readDeviceLabel('   ')).toBeUndefined();
    expect(readDeviceLabel('Ma\nc')).toBeUndefined();
    expect(readDeviceLabel('a'.repeat(DEVICE_LABEL_MAX_CHARACTERS + 1))).toBeUndefined();
    expect(isEd25519PublicKey(generateDeviceKeyPair().publicKey)).toBe(true);
  });
});

describe('directory bindings', () => {
  it('keeps two directories on the same project and rewires only the one named', () => {
    createProject('p1');
    createProject('p2');
    const device = registerDevice();

    const first = bindings.establish({
      projectId: 'p1',
      deviceId: device.deviceId,
      directoryId: DIRECTORY_A,
      approvalId: approvedBind({ projectId: 'p1', deviceId: device.deviceId, directoryId: DIRECTORY_A }),
      nowMs: NOW,
    });
    const second = bindings.establish({
      projectId: 'p1',
      deviceId: device.deviceId,
      directoryId: DIRECTORY_B,
      approvalId: approvedBind({ projectId: 'p1', deviceId: device.deviceId, directoryId: DIRECTORY_B }),
      nowMs: NOW + 1000,
    });
    if (first.result !== 'established' || second.result !== 'established') {
      throw new Error('the bindings were not established');
    }

    // Both directories name the same card, each with its own binding.
    expect(bindings.findActive(device.deviceId, DIRECTORY_A)?.projectId).toBe('p1');
    expect(bindings.findActive(device.deviceId, DIRECTORY_B)?.projectId).toBe('p1');
    expect(bindings.listActive()).toHaveLength(2);

    const rewired = bindings.establish({
      projectId: 'p2',
      deviceId: device.deviceId,
      directoryId: DIRECTORY_A,
      approvalId: approvedBind({ projectId: 'p2', deviceId: device.deviceId, directoryId: DIRECTORY_A }),
      nowMs: NOW + 2000,
    });
    if (rewired.result !== 'established') {
      throw new Error('the binding was not re-established');
    }

    // The rewired directory names the new card; the other one is untouched.
    expect(bindings.findActive(device.deviceId, DIRECTORY_A)?.projectId).toBe('p2');
    expect(bindings.findActive(device.deviceId, DIRECTORY_B)?.projectId).toBe('p1');
    // The superseded row stays as history and no longer confirms anything.
    expect(bindings.find(first.binding.id)?.supersededAt).toBe('2026-12-15T18:00:02.000Z');
    expect(bindings.find(second.binding.id)?.supersededAt).toBeNull();
    expect(bindings.list()).toHaveLength(3);
    expect(bindings.listActive()).toHaveLength(2);

    // The project cards are exactly what they were: binding never writes a card.
    expect(database.prepare('SELECT id, name, status FROM projects ORDER BY id').all()).toEqual([
      { id: 'p1', name: 'Projekt p1', status: 'active' },
      { id: 'p2', name: 'Projekt p2', status: 'active' },
    ]);
  });

  it('refuses a binding an owner did not approve and one for an unknown project', () => {
    createProject('p1');
    const device = registerDevice();

    // An undecided request establishes nothing.
    const pending = createApproval({
      operation: 'bind_directory',
      payload: { projectId: 'p1', deviceId: device.deviceId, directoryId: DIRECTORY_A },
      summary: 'Powiąż katalog.',
      nowMs: NOW,
    });
    expect(
      bindings.establish({
        projectId: 'p1',
        deviceId: device.deviceId,
        directoryId: DIRECTORY_A,
        approvalId: pending.id,
        nowMs: NOW,
      }),
    ).toEqual({ result: 'not_approved' });

    // An approval for one directory does not bind another.
    const forB = approvedBind({ projectId: 'p1', deviceId: device.deviceId, directoryId: DIRECTORY_B });
    expect(
      bindings.establish({
        projectId: 'p1',
        deviceId: device.deviceId,
        directoryId: DIRECTORY_A,
        approvalId: forB,
        nowMs: NOW,
      }),
    ).toEqual({ result: 'not_approved' });

    expect(
      bindings.establish({
        projectId: 'no-such-project',
        deviceId: device.deviceId,
        directoryId: DIRECTORY_A,
        approvalId: approvedBind({
          projectId: 'no-such-project',
          deviceId: device.deviceId,
          directoryId: DIRECTORY_A,
        }),
        nowMs: NOW,
      }),
    ).toEqual({ result: 'unknown_project' });
    expect(bindings.list()).toEqual([]);
  });

  it('answers the directory binding of one device only', () => {
    createProject('p1');
    const first = registerDevice('Mac');
    const second = registerDevice('Zima');

    bindings.establish({
      projectId: 'p1',
      deviceId: first.deviceId,
      directoryId: DIRECTORY_A,
      approvalId: approvedBind({ projectId: 'p1', deviceId: first.deviceId, directoryId: DIRECTORY_A }),
      nowMs: NOW,
    });

    // The same identity hash from another device is another binding, because the
    // hash is derived from that device.
    expect(bindings.findActive(second.deviceId, DIRECTORY_A)).toBeUndefined();
  });

  it('refuses a new binding for a device revoked before the effect landed', () => {
    createProject('p1');
    const device = registerDevice();

    // The request was submitted, then the owner revoked the device, then the
    // approval arrives: no binding may become active.
    devices.revoke(device.deviceId, NOW + 500);
    const approvalId = approvedBind({ projectId: 'p1', deviceId: device.deviceId, directoryId: DIRECTORY_A });

    expect(
      bindings.establish({
        projectId: 'p1',
        deviceId: device.deviceId,
        directoryId: DIRECTORY_A,
        approvalId,
        nowMs: NOW + 1000,
      }),
    ).toEqual({ result: 'device_revoked' });
    expect(bindings.list()).toEqual([]);
    expect(bindings.listActive()).toEqual([]);

    expect(
      bindings.establish({
        projectId: 'p1',
        deviceId: 'no-such-device',
        directoryId: DIRECTORY_A,
        approvalId: approvedBind({ projectId: 'p1', deviceId: 'no-such-device', directoryId: DIRECTORY_A }),
        nowMs: NOW + 1000,
      }),
    ).toEqual({ result: 'device_unknown' });
    expect(bindings.list()).toEqual([]);
  });

  it('keeps a legacy id with surrounding spaces distinct from the same id without them', () => {
    const spaced = ' exact-legacy-id ';
    const plain = 'exact-legacy-id';
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run(spaced, 'Spaced', 'active');
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run(plain, 'Plain', 'active');
    const device = registerDevice();

    const bound = bindings.establish({
      projectId: spaced,
      deviceId: device.deviceId,
      directoryId: DIRECTORY_A,
      approvalId: approvedBind({ projectId: spaced, deviceId: device.deviceId, directoryId: DIRECTORY_A }),
      nowMs: NOW,
    });
    expect(bound).toMatchObject({ result: 'established', binding: { projectId: spaced } });
    expect(bindings.findActive(device.deviceId, DIRECTORY_A)?.projectId).toBe(spaced);
    expect(bindings.findActive(device.deviceId, DIRECTORY_A)?.projectId).not.toBe(plain);
  });
});

describe('binding challenges', () => {
  it('issues a challenge to one client and answers it once', () => {
    createProject('p1');
    const issued = tokens.issue('Codex', NOW);

    const challenge = challenges.issue({
      tokenId: issued.record.id,
      projectId: 'p1',
      purpose: 'read_context',
      nowMs: NOW,
    });
    expect(challenge).toMatchObject({
      projectId: 'p1',
      purpose: 'read_context',
      issuedAt: '2026-12-15T18:00:00.000Z',
      expiresAt: new Date(NOW + CHALLENGE_TTL_MS).toISOString(),
    });
    if (challenge === undefined) {
      return;
    }

    expect(challenges.state(challenge.challenge, issued.record.id, NOW)).toBe('active');
    // Another client's read of the same value learns nothing about it.
    const other = tokens.issue('Cursor', NOW);
    expect(challenges.state(challenge.challenge, other.record.id, NOW)).toBe('unknown');

    expect(challenges.consume(challenge.challenge, NOW + 1000)).toBe(true);
    expect(challenges.state(challenge.challenge, issued.record.id, NOW + 1000)).toBe('used');
    // The second verification can never claim the same challenge.
    expect(challenges.consume(challenge.challenge, NOW + 2000)).toBe(false);
  });

  it('expires a challenge and refuses one for a project it cannot bind', () => {
    createProject('p1');
    const issued = tokens.issue('Codex', NOW);

    const challenge = challenges.issue({
      tokenId: issued.record.id,
      projectId: 'p1',
      purpose: 'read_context',
      nowMs: NOW,
    });
    if (challenge === undefined) {
      throw new Error('the challenge was not issued');
    }
    expect(challenges.state(challenge.challenge, issued.record.id, NOW + CHALLENGE_TTL_MS)).toBe(
      'expired',
    );

    expect(
      challenges.issue({
        tokenId: issued.record.id,
        projectId: 'no-such-project',
        purpose: 'read_context',
        nowMs: NOW,
      }),
    ).toBeUndefined();
    expect(challenges.state('never-issued', issued.record.id, NOW)).toBe('unknown');
  });

  it('goes away with the token it was issued to', () => {
    createProject('p1');
    const issued = tokens.issue('Codex', NOW);
    const challenge = challenges.issue({
      tokenId: issued.record.id,
      projectId: 'p1',
      purpose: 'read_context',
      nowMs: NOW,
    });
    if (challenge === undefined) {
      throw new Error('the challenge was not issued');
    }

    database.prepare('DELETE FROM mcp_client_token WHERE id = ?').run(issued.record.id);
    expect(challenges.find(challenge.challenge)).toBeUndefined();
  });
});
