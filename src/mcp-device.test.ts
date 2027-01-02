import { symlinkSync, writeFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi, afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HelperApproval, HelperChallenge, HelperDeviceEffect, HelperDeviceState } from './mcp/helper-api.js';
import type { HelperCall, HelperClient } from './mcp/helper-client.js';
import {
  MARKER_FILE_NAME,
  readLocalDevice,
  readMarker,
  readPendingBinding,
  readPendingRegistration,
} from './mcp/local-state.js';
import {
  MCP_DEVICE_COMMAND_USAGE,
  readDeviceCommand,
  runDeviceCommand,
  type DeviceCommandOutcome,
} from './mcp-device.js';

let root: string;
let stateDirectory: string;
let directoryA: string;
let directoryB: string;
let remote: FakeRemote;

const NOW = Date.parse('2026-12-15T18:00:00.000Z');

class FakeRemote implements HelperClient {
  readonly calls: { readonly kind: string; readonly body: Record<string, unknown> }[] = [];
  private readonly requests = new Map<string, HelperApproval>();
  private readonly publicKeys = new Map<string, string>();
  private readonly bindClaims = new Map<string, { projectId: string; deviceId: string; directoryId: string }>();
  readonly challenges = new Map<string, HelperChallenge>();
  readonly devices = new Map<string, HelperDeviceEffect>();
  private sequence = 0;

  async submitRegistration(body: {
    requestKey: string;
    label: string;
    publicKey: string;
  }): Promise<HelperCall<HelperApproval>> {
    this.calls.push({ kind: 'registration', body: { ...body } });
    const existing = this.requests.get(body.requestKey);
    if (existing !== undefined) {
      return { ok: true, value: existing, replayed: true };
    }
    this.publicKeys.set(body.requestKey, body.publicKey);
    return { ok: true, value: this.remember(body.requestKey, 'register_device'), replayed: false };
  }

  async submitBinding(body: {
    requestKey: string;
    deviceId: string;
    projectId: string;
    directoryId: string;
    signature: string;
  }): Promise<HelperCall<HelperApproval>> {
    this.calls.push({ kind: 'binding', body: { ...body } });
    const existing = this.requests.get(body.requestKey);
    if (existing !== undefined) {
      return { ok: true, value: existing, replayed: true };
    }
    this.bindClaims.set(body.requestKey, {
      projectId: body.projectId,
      deviceId: body.deviceId,
      directoryId: body.directoryId,
    });
    return { ok: true, value: this.remember(body.requestKey, 'bind_directory'), replayed: false };
  }

  async readRequest(approvalId: string): Promise<HelperCall<HelperApproval>> {
    const found = [...this.requests.values()].find((request) => request.approvalId === approvalId);
    if (found === undefined) {
      return { ok: false, status: 404, error: 'not_found', reason: undefined };
    }
    return { ok: true, value: found, replayed: false };
  }

  async readChallenge(nonce: string): Promise<HelperCall<HelperChallenge>> {
    const challenge = this.challenges.get(nonce);
    if (challenge === undefined) {
      return { ok: false, status: 404, error: 'not_found', reason: undefined };
    }
    return { ok: true, value: challenge, replayed: false };
  }

  async readDevice(deviceId: string): Promise<HelperCall<HelperDeviceState>> {
    const device = this.devices.get(deviceId);
    if (device === undefined) {
      return { ok: false, status: 404, error: 'not_found', reason: undefined };
    }
    return { ok: true, value: { device }, replayed: false };
  }

  revokeDevice(deviceId: string): void {
    const device = this.devices.get(deviceId);
    if (device === undefined) {
      throw new Error('no such device');
    }
    this.devices.set(deviceId, { ...device, revokedAt: new Date(NOW + 60_000).toISOString() });
  }

  approveRegistration(requestKey: string, deviceId: string): void {
    const request = this.requests.get(requestKey);
    const publicKey = this.publicKeys.get(requestKey);
    if (request === undefined || publicKey === undefined) {
      throw new Error('no registration is waiting');
    }
    const device: HelperDeviceEffect = {
      id: deviceId,
      label: 'Mac',
      publicKey,
      registeredAt: new Date(NOW).toISOString(),
      revokedAt: null,
    };
    this.devices.set(deviceId, device);
    this.requests.set(requestKey, {
      ...request,
      decision: 'approved',
      device,
    });
  }

  approveBinding(requestKey: string, bindingId: string, legacy = false): void {
    const request = this.requests.get(requestKey);
    const claims = this.bindClaims.get(requestKey);
    if (request === undefined || claims === undefined) {
      throw new Error('no bind is waiting');
    }
    this.requests.set(requestKey, {
      ...request,
      decision: 'approved',
      binding: {
        id: bindingId,
        projectId: claims.projectId,
        ...(!legacy && {
          projectName: 'Karta Łódź',
          projectUrl: 'https://zima.example/projects/' + encodeURIComponent(claims.projectId),
        }),
        deviceId: claims.deviceId,
        directoryId: claims.directoryId,
        establishedAt: new Date(NOW).toISOString(),
        supersededAt: null,
      },
    });
  }

  supersedeBinding(requestKey: string): void {
    const request = this.requests.get(requestKey);
    if (request?.binding === null || request?.binding === undefined) {
      throw new Error('no applied binding');
    }
    this.requests.set(requestKey, {
      ...request,
      binding: { ...request.binding, supersededAt: new Date(NOW + 60_000).toISOString() },
    });
  }

  refuseEffect(requestKey: string, reason: 'device_revoked' | 'device_unknown'): void {
    const request = this.requests.get(requestKey);
    if (request === undefined) {
      throw new Error('no such request');
    }
    this.requests.set(requestKey, {
      ...request,
      decision: 'approved',
      effectRefusal: reason,
      device: null,
      binding: null,
    });
  }

  private remember(requestKey: string, operation: HelperApproval['operation']): HelperApproval {
    this.sequence += 1;
    const approval: HelperApproval = {
      approvalId: `approval-${this.sequence}`,
      operation,
      summary: `Wniosek ${requestKey}`,
      fingerprint: 'f'.repeat(64),
      createdAt: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 30 * 60_000).toISOString(),
      decision: null,
      effectRefusal: null,
      device: null,
      binding: null,
    };
    this.requests.set(requestKey, approval);
    return approval;
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pm-mcp-device-'));
  stateDirectory = join(root, 'state');
  directoryA = join(root, 'project-a');
  directoryB = join(root, 'project-b');
  mkdirSync(directoryA);
  mkdirSync(directoryB);
  remote = new FakeRemote();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

async function run(
  argv: readonly string[],
  options: { readonly launchDirectory?: string; readonly nowMs?: number; readonly readToken?: () => Promise<string> } = {},
): Promise<{ outcome: DeviceCommandOutcome; answer: Record<string, unknown> }> {
  const command = readDeviceCommand(argv);
  if (command === undefined) {
    throw new Error(`the command line was refused: ${argv.join(' ')}`);
  }
  const lines: string[] = [];
  const outcome = await runDeviceCommand(command, {
    stateDirectory,
    launchDirectory: options.launchDirectory ?? directoryA,
    client: remote,
    now: () => options.nowMs ?? NOW,
    stdout: (message) => lines.push(message),
    requestKey: () => `request-${remote.calls.length + 1}`,
    ...(options.readToken !== undefined && { readToken: options.readToken }),
  });
  return { outcome, answer: lines.length === 0 ? {} : (JSON.parse(lines.join('')) as Record<string, unknown>) };
}

function registrationKey(): string {
  const call = remote.calls.find((entry) => entry.kind === 'registration');
  return String(call?.body['requestKey']);
}

describe('local mcp:device helper', () => {
  it('stores a device locally only after the server reports the owner approval', async () => {
    const requested = await run(['request-register', '--label', 'Mac']);
    expect(requested.outcome).toEqual({ result: 'ok' });
    expect(readLocalDevice(stateDirectory)).toBeUndefined();
    expect(readPendingRegistration(stateDirectory)?.approvalId).toBe(requested.answer['approvalId']);
    expect(JSON.stringify(remote.calls)).not.toContain('privateKey');

    const retried = await run(['request-register', '--label', 'Mac']);
    expect(retried.answer['approvalId']).toBe(requested.answer['approvalId']);
    expect(retried.answer['replayed']).toBe(true);
    expect(remote.calls[0]?.body['requestKey']).toBe(remote.calls[1]?.body['requestKey']);

    const waiting = await run(['complete']);
    expect(waiting.answer['registration']).toMatchObject({ result: 'waiting' });
    expect(readLocalDevice(stateDirectory)).toBeUndefined();

    remote.approveRegistration(registrationKey(), 'device-1');
    const completed = await run(['complete']);
    expect(completed.answer['registration']).toMatchObject({ result: 'registered', deviceId: 'device-1' });
    const device = readLocalDevice(stateDirectory);
    expect(device?.deviceId).toBe('device-1');
    expect(device?.privateKey.length).toBeGreaterThan(0);
    expect(readPendingRegistration(stateDirectory)).toBeUndefined();
    expect(JSON.stringify(remote.calls)).not.toContain(device?.privateKey);
  });

  it('binds a directory only after approval and does not send the path', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);

    const requested = await run(['request-bind', '--project', 'p1', '--directory', directoryA]);
    expect(requested.outcome).toEqual({ result: 'ok' });
    const body = remote.calls.find((call) => call.kind === 'binding')?.body;
    expect(body?.['projectId']).toBe('p1');
    expect(body?.['deviceId']).toBe('device-1');
    expect(typeof body?.['directoryId']).toBe('string');
    expect(typeof body?.['signature']).toBe('string');
    expect(body?.['directory']).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(directoryA);
    expect(readMarker(directoryA).format).toBe('missing');

    remote.approveBinding(String(body?.['requestKey']), 'binding-1');
    const completed = await run(['complete']);
    expect(completed.answer['binding']).toMatchObject({ result: 'bound', bindingId: 'binding-1', projectId: 'p1' });
    expect(readMarker(directoryA)).toMatchObject({ format: 'valid', marker: { projectId: 'p1' } });
    expect(readPendingBinding(stateDirectory)).toBeUndefined();
  });

  it('keeps a second directory when the first is bound again, and a copy cannot attest', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);

    const bind = async (projectId: string, directory: string, bindingId: string): Promise<void> => {
      const requested = await run(['request-bind', '--project', projectId, '--directory', directory]);
      expect(requested.outcome).toEqual({ result: 'ok' });
      remote.approveBinding(String(remote.calls.at(-1)?.body['requestKey']), bindingId);
      const completed = await run(['complete']);
      expect(completed.answer['binding']).toMatchObject({ result: 'bound', projectId });
    };

    await bind('p1', directoryA, 'binding-a');
    await bind('p1', directoryB, 'binding-b');
    await bind('p2', directoryA, 'binding-a2');

    expect(readMarker(directoryA)).toMatchObject({ format: 'valid', marker: { projectId: 'p2' } });
    expect(readMarker(directoryB)).toMatchObject({ format: 'valid', marker: { projectId: 'p1' } });

    remote.challenges.set('challenge-1', {
      tokenId: 'token-1',
      projectId: 'p2',
      purpose: 'read_context',
      issuedAt: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 60_000).toISOString(),
      consumed: false,
    });
    const previous = process.env['INIT_CWD'];
    process.env['INIT_CWD'] = directoryB;
    try {
      const attested = await run(['attest', '--challenge', 'challenge-1'], { launchDirectory: directoryA });
      expect(attested.outcome).toEqual({ result: 'ok' });
      expect(attested.answer['projectId']).toBe('p2');
      expect(JSON.stringify(attested.answer)).not.toContain(directoryA);

      const copy = join(root, 'copy');
      cpSync(directoryA, copy, { recursive: true });
      const refused = await run(['attest', '--challenge', 'challenge-1'], { launchDirectory: copy });
      expect(refused.outcome.result).toBe('refused');
    } finally {
      if (previous === undefined) {
        delete process.env['INIT_CWD'];
      } else {
        process.env['INIT_CWD'] = previous;
      }
    }
  });

  it('stores the server address without echoing the token', async () => {
    const lines: string[] = [];
    const outcome = await runDeviceCommand(
      { kind: 'configure', origin: 'https://zima.example', token: 'pmc_secret-token' },
      { stateDirectory, stdout: (message) => lines.push(message) },
    );
    expect(outcome).toEqual({ result: 'ok' });
    expect(lines.join('')).not.toContain('pmc_secret-token');
    expect(lines.join('')).toContain('https://zima.example');
    expect(statSync(join(stateDirectory, 'remote.json')).mode & 0o777).toBe(0o600);
  });

  it('reads the token from standard input so it is not part of the command line', async () => {
    const command = readDeviceCommand(['configure', '--origin', 'https://zima.example', '--token-stdin']);
    expect(command).toMatchObject({ kind: 'configure', origin: 'https://zima.example', readTokenFromStdin: true });
    expect(command?.kind === 'configure' ? command.token : 'unexpected').toBeUndefined();

    const lines: string[] = [];
    let reads = 0;
    const outcome = await runDeviceCommand(command as NonNullable<typeof command>, {
      stateDirectory,
      stdout: (message) => lines.push(message),
      readToken: async () => {
        reads += 1;
        return 'pmc_from_stdin\n';
      },
    });
    expect(outcome).toEqual({ result: 'ok' });
    expect(reads).toBe(1);
    expect(lines.join('')).not.toContain('pmc_from_stdin');
    const stored = JSON.parse(readFileSync(join(stateDirectory, 'remote.json'), 'utf8')) as Record<string, unknown>;
    // The single line terminator is dropped; the value itself is not rewritten.
    expect(stored['token']).toBe('pmc_from_stdin');
    expect(statSync(join(stateDirectory, 'remote.json')).mode & 0o777).toBe(0o600);
  });

  it('keeps the stored token when configure changes only the origin', async () => {
    await runDeviceCommand(
      { kind: 'configure', origin: 'https://first.example', token: 'pmc_kept-token' },
      { stateDirectory, stdout: () => {} },
    );
    const outcome = await runDeviceCommand(
      { kind: 'configure', origin: 'https://second.example', token: undefined },
      { stateDirectory, stdout: () => {} },
    );
    expect(outcome).toEqual({ result: 'ok' });
    const stored = JSON.parse(readFileSync(join(stateDirectory, 'remote.json'), 'utf8')) as Record<string, unknown>;
    expect(stored).toEqual({ origin: 'https://second.example', token: 'pmc_kept-token' });
  });

  it('refuses configure when no token is stored or given', async () => {
    const outcome = await runDeviceCommand(
      { kind: 'configure', origin: 'https://zima.example', token: undefined },
      { stateDirectory, stdout: () => {} },
    );
    expect(outcome.result).toBe('refused');
  });

  it('keeps the exact legacy project id through the request, the signature and the marker', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);

    const legacy = ' exact-legacy-id ';
    const requested = await run(['request-bind', '--project', legacy, '--directory', directoryA]);
    expect(requested.outcome).toEqual({ result: 'ok' });
    expect(requested.answer['projectId']).toBe(legacy);
    const body = remote.calls.find((call) => call.kind === 'binding')?.body;
    expect(body?.['projectId']).toBe(legacy);
    // The signature covers the exact value, so a trimmed id would not verify.
    expect(readPendingBinding(stateDirectory)?.projectId).toBe(legacy);

    remote.approveBinding(String(body?.['requestKey']), 'binding-legacy');
    const completed = await run(['complete']);
    expect(completed.answer['binding']).toMatchObject({ result: 'bound', projectId: legacy });
    expect(readMarker(directoryA)).toMatchObject({ format: 'valid', marker: { projectId: legacy } });
  });

  it('abandons a pending bind whose directory moved, then binds the directory that exists', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);

    const requested = await run(['request-bind', '--project', 'p1', '--directory', directoryA]);
    expect(requested.outcome).toEqual({ result: 'ok' });
    const key = String(remote.calls.at(-1)?.body['requestKey']);
    remote.approveBinding(key, 'binding-moved');

    // The directory is replaced after the approval and before `complete`.
    rmSync(directoryA, { recursive: true, force: true });
    mkdirSync(directoryA);
    const refused = await run(['complete']);
    expect(refused.outcome.result).toBe('refused');
    expect(readMarker(directoryA).format).toBe('missing');
    expect(readPendingBinding(stateDirectory)).toBeDefined();

    // A new request is refused while the old one waits.
    expect((await run(['request-bind', '--project', 'p1', '--directory', directoryB])).outcome.result).toBe('refused');

    const abandoned = await run(['abandon', '--binding']);
    expect(abandoned.answer).toMatchObject({ result: 'abandoned', operation: 'binding' });
    expect(readPendingBinding(stateDirectory)).toBeUndefined();
    // Abandoning is local only: no binding and no marker was written anywhere.
    expect(readMarker(directoryA).format).toBe('missing');
    expect(readMarker(directoryB).format).toBe('missing');

    const rebound = await run(['request-bind', '--project', 'p1', '--directory', directoryB]);
    expect(rebound.outcome).toEqual({ result: 'ok' });
    const secondKey = String(remote.calls.at(-1)?.body['requestKey']);
    expect(secondKey).not.toBe(key);
    remote.approveBinding(secondKey, 'binding-actual');
    const completed = await run(['complete']);
    expect(completed.answer['binding']).toMatchObject({ result: 'bound', bindingId: 'binding-actual' });
    expect(readMarker(directoryB)).toMatchObject({ format: 'valid', marker: { projectId: 'p1' } });
  });

  it('writes no marker when the owner revoked the device before approving the bind', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);

    const requested = await run(['request-bind', '--project', 'p1', '--directory', directoryA]);
    expect(requested.outcome).toEqual({ result: 'ok' });
    const key = String(remote.calls.at(-1)?.body['requestKey']);

    // The server records the decision with a refused effect.
    remote.refuseEffect(key, 'device_revoked');
    const completed = await run(['complete']);
    expect(completed.answer['binding']).toMatchObject({ result: 'refused', reason: 'device_revoked' });
    expect(readMarker(directoryA).format).toBe('missing');
    expect(readPendingBinding(stateDirectory)).toBeUndefined();
  });

  it('writes no marker when the device is revoked between the approval and complete', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);

    await run(['request-bind', '--project', 'p1', '--directory', directoryA]);
    const key = String(remote.calls.at(-1)?.body['requestKey']);
    remote.approveBinding(key, 'binding-after-revoke');

    // The owner revokes after the approval landed on the server but before the
    // helper stored it locally.
    remote.revokeDevice('device-1');
    const completed = await run(['complete']);
    expect(completed.answer['binding']).toMatchObject({ result: 'refused', reason: 'device_revoked' });
    expect(readMarker(directoryA).format).toBe('missing');
    expect(readPendingBinding(stateDirectory)).toBeUndefined();
  });

  it('refuses to store a superseded binding as the current marker', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);

    await run(['request-bind', '--project', 'p1', '--directory', directoryA]);
    const key = String(remote.calls.at(-1)?.body['requestKey']);
    remote.approveBinding(key, 'binding-old');
    remote.supersedeBinding(key);

    const completed = await run(['complete']);
    expect(completed.answer['binding']).toMatchObject({ result: 'superseded' });
    expect(readMarker(directoryA).format).toBe('missing');
  });

  it('forgets a revoked device only after the server confirms the revocation', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);
    expect(readLocalDevice(stateDirectory)?.deviceId).toBe('device-1');

    // Still active: the local key is kept, because it still works.
    const active = await run(['re-register']);
    expect(active.outcome.result).toBe('refused');
    expect(readLocalDevice(stateDirectory)).toBeDefined();

    remote.revokeDevice('device-1');
    const forgotten = await run(['re-register']);
    expect(forgotten.answer).toMatchObject({ result: 'forgotten', deviceId: 'device-1' });
    expect(readLocalDevice(stateDirectory)).toBeUndefined();

    // A fresh registration is now accepted and needs its own approval.
    const requested = await run(['request-register', '--label', 'Mac']);
    expect(requested.outcome).toEqual({ result: 'ok' });
    expect(requested.answer['operation']).toBe('register_device');
    expect(readLocalDevice(stateDirectory)).toBeUndefined();
  });

  it('keeps the key when the device read fails with a network error', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);

    const failing: HelperClient = {
      submitRegistration: remote.submitRegistration.bind(remote),
      submitBinding: remote.submitBinding.bind(remote),
      readRequest: remote.readRequest.bind(remote),
      readChallenge: remote.readChallenge.bind(remote),
      readDevice: async () => ({ ok: false, status: 0, error: 'unavailable', reason: undefined }),
    };
    const command = readDeviceCommand(['re-register']);
    const outcome = await runDeviceCommand(command as NonNullable<typeof command>, {
      stateDirectory,
      launchDirectory: directoryA,
      client: failing,
      now: () => NOW,
      stdout: () => {},
    });
    expect(outcome.result).toBe('refused');
    expect(readLocalDevice(stateDirectory)?.deviceId).toBe('device-1');
  });

  it('abandons a pending registration without touching a device', async () => {
    await run(['request-register', '--label', 'Mac']);
    expect(readPendingRegistration(stateDirectory)).toBeDefined();

    const abandoned = await run(['abandon', '--registration']);
    expect(abandoned.answer).toMatchObject({ result: 'abandoned', operation: 'registration' });
    expect(readPendingRegistration(stateDirectory)).toBeUndefined();
    expect(readLocalDevice(stateDirectory)).toBeUndefined();

    // Nothing waiting answers the same way and changes nothing.
    const again = await run(['abandon', '--registration']);
    expect(again.answer).toMatchObject({ result: 'nothing_waiting' });
  });

  it('signs the link-change purpose the server now issues', async () => {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);

    const requested = await run(['request-bind', '--project', 'p1', '--directory', directoryA]);
    expect(requested.outcome).toEqual({ result: 'ok' });
    remote.approveBinding(String(remote.calls.at(-1)?.body['requestKey']), 'binding-a');
    const completed = await run(['complete']);
    expect(completed.answer['binding']).toMatchObject({ result: 'bound', projectId: 'p1' });

    remote.challenges.set('challenge-link', {
      tokenId: 'token-1',
      projectId: 'p1',
      purpose: 'change_project_link',
      issuedAt: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 60_000).toISOString(),
      consumed: false,
    });
    const attested = await run(['attest', '--challenge', 'challenge-link'], { launchDirectory: directoryA });
    expect(attested.outcome).toEqual({ result: 'ok' });
    expect(attested.answer['purpose']).toBe('change_project_link');
    expect(typeof attested.answer['attestation']).toBe('string');

    // A purpose this build does not sign is still refused.
    remote.challenges.set('challenge-unknown', {
      tokenId: 'token-1',
      projectId: 'p1',
      purpose: 'delete_project',
      issuedAt: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + 60_000).toISOString(),
      consumed: false,
    });
    const refused = await run(['attest', '--challenge', 'challenge-unknown'], { launchDirectory: directoryA });
    expect(refused.outcome.result).toBe('refused');
  });

  it('refuses a command line it cannot act on', () => {    expect(readDeviceCommand(['attest'])).toBeUndefined();
    expect(readDeviceCommand(['attest', '--challenge', 'c', '--directory', directoryA])).toBeUndefined();
    expect(readDeviceCommand(['approve', 'x'])).toBeUndefined();
    expect(readDeviceCommand(['configure', '--origin', 'http://zima.example', '--token', 'pmc_token'])).toBeUndefined();
    expect(readDeviceCommand(['configure', '--token-stdin'])).toBeUndefined();
    expect(
      readDeviceCommand(['configure', '--origin', 'https://zima.example', '--token', 'pmc_token', '--token-stdin']),
    ).toBeUndefined();
    expect(readDeviceCommand(['abandon'])).toBeUndefined();
    expect(readDeviceCommand(['abandon', '--registration', '--binding'])).toBeUndefined();
    expect(readDeviceCommand(['re-register', 'extra'])).toBeUndefined();
    expect(MCP_DEVICE_COMMAND_USAGE).toContain('attest --challenge');
    expect(MCP_DEVICE_COMMAND_USAGE).toContain('--use-system-ca');
    expect(MARKER_FILE_NAME).toBe('.project-manager.json');
  });
});

describe('approved marker upgrade', () => {
  async function submit() {
    await run(['request-register', '--label', 'Mac']);
    remote.approveRegistration(registrationKey(), 'device-1');
    await run(['complete']);
    await run(['request-bind', '--project', 'p1', '--directory', directoryA]);
    return String(remote.calls.at(-1)?.body['requestKey']);
  }

  it('preserves a marker created after initial validation during completion', async () => {
    const key = await submit();
    remote.approveBinding(key, 'binding-1');
    const file = join(directoryA, MARKER_FILE_NAME);
    const appeared = JSON.stringify({ format: 1, projectId: 'p1' });
    const state = await import('./mcp/local-state.js');
    const original = state.readLocalRegistry;
    const registry = vi.spyOn(state, 'readLocalRegistry').mockImplementationOnce((...args) => {
      const records = original(...args);
      writeFileSync(file, appeared, { flag: 'wx' });
      return records;
    });
    try {
      const completion = await run(['complete']);
      expect(readFileSync(file, 'utf8')).toBe(appeared);
      expect(completion.outcome.result).toBe('refused');
    } finally {
      registry.mockRestore();
    }
  });

  it('keeps the pending approval when the old server has no metadata and retries after upgrade', async () => {
    const key = await submit();
    remote.approveBinding(key, 'binding-1', true);
    expect((await run(['complete'])).outcome).toMatchObject({ result: 'refused' });
    expect(readPendingBinding(stateDirectory)?.projectId).toBe('p1');
    expect(readMarker(directoryA).format).toBe('missing');
    remote.approveBinding(key, 'binding-1');
    expect((await run(['complete'])).answer['binding']).toMatchObject({ result: 'bound' });
    expect(JSON.parse(readFileSync(join(directoryA, MARKER_FILE_NAME), 'utf8'))).toEqual({
      format: 2, projectId: 'p1', projectName: 'Karta Łódź', projectUrl: 'https://zima.example/projects/p1',
    });
  });

  it('refuses symlinks and damaged markers and allows retry after repair', async () => {
    const key = await submit();
    remote.approveBinding(key, 'binding-1');
    const file = join(directoryA, MARKER_FILE_NAME);
    const target = join(directoryB, MARKER_FILE_NAME);
    writeFileSync(target, 'untouched');
    symlinkSync(target, file);
    expect((await run(['complete'])).outcome.result).toBe('refused');
    expect(readFileSync(target, 'utf8')).toBe('untouched');
    rmSync(file);
    writeFileSync(file, '{');
    expect((await run(['complete'])).outcome.result).toBe('refused');
    expect(readFileSync(file, 'utf8')).toBe('{');
    const appeared = JSON.stringify({ format: 1, projectId: 'p1' });
    writeFileSync(file, appeared);
    await run(['request-bind', '--project', 'p1', '--directory', directoryA]);
    expect((await run(['complete'])).outcome.result).toBe('refused');
    expect(readFileSync(file, 'utf8')).toBe(appeared);
    rmSync(file);
    expect((await run(['complete'])).answer['binding']).toMatchObject({ result: 'bound' });
    expect(readMarker(directoryA)).toMatchObject({ marker: { format: 2 } });
  });
});
