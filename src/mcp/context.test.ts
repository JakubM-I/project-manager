import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { ProjectRepository } from '../projects/repository.js';
import {
  ATTESTATION_PREFIX,
  ATTESTATION_TTL_MS,
  decodeAttestation,
  encodeAttestation,
  readAttestationPayload,
  verifyAttestationSignature,
  type AttestationPayload,
} from './attestation.js';
import { OwnerApprovalRepository } from './approvals.js';
import { DirectoryBindingRepository } from './bindings.js';
import { CHALLENGE_TTL_MS, BindingChallengeRepository } from './challenges.js';
import { readVerifiedContext, type ContextReadAnswer } from './context.js';
import { McpDeviceRepository } from './devices.js';
import { generateDeviceKeyPair } from './local-state.js';
import { projectCardAnswer } from './read.js';
import { McpClientTokenRepository } from './tokens.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let approvals: OwnerApprovalRepository;
let devices: McpDeviceRepository;
let bindings: DirectoryBindingRepository;
let challenges: BindingChallengeRepository;
let tokens: McpClientTokenRepository;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-15T18:00:00.000Z');
const DIRECTORY_A = 'a'.repeat(64);
const DIRECTORY_B = 'b'.repeat(64);
let approvalTokenId = '';
let approvalSeq = 0;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-context-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  approvals = new OwnerApprovalRepository(database);
  devices = new McpDeviceRepository(database, approvals);
  bindings = new DirectoryBindingRepository(database, approvals);
  challenges = new BindingChallengeRepository(database);
  tokens = new McpClientTokenRepository(database);
  approvalTokenId = tokens.issue('Owner', NOW).record.id;
  approvalSeq = 0;
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

function createProject(name: string, idempotencyKey = `create-${name}`): string {
  const outcome = projects.createProject(
    OWNER,
    idempotencyKey,
    'a'.repeat(64),
    { name, status: 'active', description: null, currentState: null },
    NOW,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the create command was refused');
  }
  return outcome.project.id;
}

/**
 * One request the owner already approved, as the local command would leave it.
 *
 * The repositories only apply an approved request, so every fixture has to create
 * the decision the owner would have made in the trusted interaction.
 */
function approve(operation: 'register_device' | 'bind_directory', payload: Record<string, unknown>): string {
  approvalSeq += 1;
  const approval = approvals.create({
    operation,
    payload,
    summary: 'Zatwierdzona zmiana w próbie.',
    nowMs: NOW,
    tokenId: approvalTokenId,
    requestKey: `request-${String(approvalSeq).padStart(4, '0')}`,
  });
  approvals.decide({
    approvalId: approval.id,
    decision: 'approved',
    expectedFingerprint: approval.fingerprint,
    nowMs: NOW,
  });
  return approval.id;
}

interface Fixture {
  readonly projectId: string;
  readonly deviceId: string;
  readonly bindingId: string;
  readonly directoryId: string;
  readonly projectName: string;
  readonly client: { readonly tokenId: string; readonly clientName: string };
  readonly privateKey: string;
}

/** One bound directory, one registered device and one authenticated client. */
function prepareFixture(directoryId = DIRECTORY_A): Fixture {
  const projectName = `Projekt ${directoryId.slice(0, 3)}`;
  const projectId = createProject(projectName);
  const keys = generateDeviceKeyPair();
  const registered = devices.register({
    label: 'Mac',
    publicKey: keys.publicKey,
    approvalId: approve('register_device', { label: 'Mac', publicKey: keys.publicKey }),
    nowMs: NOW,
  });
  if (registered.result !== 'registered') {
    throw new Error('the device was not registered');
  }
  const established = bindings.establish({
    projectId,
    deviceId: registered.device.id,
    directoryId,
    approvalId: approve('bind_directory', {
      projectId,
      deviceId: registered.device.id,
      directoryId,
    }),
    nowMs: NOW,
  });
  if (established.result !== 'established') {
    throw new Error('the binding was not established');
  }
  const issued = tokens.issue('Codex', NOW);

  return {
    projectId,
    projectName,
    directoryId,
    deviceId: registered.device.id,
    bindingId: established.binding.id,
    client: { tokenId: issued.record.id, clientName: issued.record.clientName },
    privateKey: keys.privateKey,
  };
}

function issueChallenge(fixture: Fixture, projectId = fixture.projectId, nowMs = NOW): string {
  const challenge = challenges.issue({
    tokenId: fixture.client.tokenId,
    projectId,
    purpose: 'read_context',
    nowMs,
  });
  if (challenge === undefined) {
    throw new Error('the challenge was not issued');
  }
  return challenge.challenge;
}

/** Signs one credential for the fixture, with any claim the caller overrides. */
function attest(
  fixture: Fixture,
  overrides: Partial<AttestationPayload> & { readonly challenge: string },
): string {
  const payload: AttestationPayload = {
    version: 1,
    purpose: 'read_context',
    clientTokenId: fixture.client.tokenId,
    deviceId: fixture.deviceId,
    projectId: fixture.projectId,
    bindingId: fixture.bindingId,
    directoryId: fixture.directoryId,
    issuedAt: new Date(NOW).toISOString(),
    expiresAt: new Date(NOW + ATTESTATION_TTL_MS).toISOString(),
    ...overrides,
  };
  return encodeAttestation(payload, Buffer.from(fixture.privateKey, 'base64url'));
}

/** One verification of a credential against the registry, with no host directory list. */
async function verify(
  fixture: Fixture,
  rawAttestation: string | undefined,
  options: {
    readonly projectId?: string;
    readonly nowMs?: number;
  } = {},
): Promise<ContextReadAnswer> {
  return readVerifiedContext({
    projects,
    devices,
    bindings,
    challenges,
    client: fixture.client,
    projectId: options.projectId ?? fixture.projectId,
    rawAttestation,
    nowMs: options.nowMs ?? NOW + 1000,
  });
}

describe('attestation format', () => {
  it('signs a payload the registered key can verify and no other', async () => {
    const keys = generateDeviceKeyPair();
    const payload: AttestationPayload = {
      version: 1,
      purpose: 'read_context',
      clientTokenId: 'token-1',
      deviceId: 'device-1',
      projectId: 'project-1',
      bindingId: 'binding-1',
      directoryId: DIRECTORY_A,
      challenge: 'challenge-1',
      issuedAt: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + ATTESTATION_TTL_MS).toISOString(),
    };

    const credential = encodeAttestation(payload, Buffer.from(keys.privateKey, 'base64url'));
    expect(credential.startsWith(`${ATTESTATION_PREFIX}.`)).toBe(true);

    const decoded = decodeAttestation(credential);
    expect(decoded?.payload).toEqual(payload);
    if (decoded === undefined) {
      return;
    }
    expect(verifyAttestationSignature(keys.publicKey, decoded.signingInput, decoded.signature)).toBe(true);

    // Another device's key does not verify it, and a tampered payload does not
    // verify with the original key.
    const other = generateDeviceKeyPair();
    expect(verifyAttestationSignature(other.publicKey, decoded.signingInput, decoded.signature)).toBe(false);
    expect(
      verifyAttestationSignature(keys.publicKey, `${decoded.signingInput}x`, decoded.signature),
    ).toBe(false);
    // The payload does not travel as a readable path or secret.
    expect(credential).not.toContain('project-1');
  });

  it('refuses a credential of another version, another shape and an extra claim', async () => {
    const device = generateDeviceKeyPair();
    const payload: AttestationPayload = {
      version: 1,
      purpose: 'read_context',
      clientTokenId: 'token-1',
      deviceId: 'device-1',
      projectId: 'project-1',
      bindingId: 'binding-1',
      directoryId: DIRECTORY_A,
      challenge: 'challenge-1',
      issuedAt: new Date(NOW).toISOString(),
      expiresAt: new Date(NOW + ATTESTATION_TTL_MS).toISOString(),
    };

    expect(decodeAttestation('not-a-credential')).toBeUndefined();
    expect(decodeAttestation(`${ATTESTATION_PREFIX}.only-two`)).toBeUndefined();
    expect(decodeAttestation(`${ATTESTATION_PREFIX}.${'a'.repeat(10)}.${'b'.repeat(10)}`)).toBeUndefined();
    expect(decodeAttestation('x'.repeat(9000))).toBeUndefined();

    // A credential whose version claim is not the one this build signs is
    // refused even though the signature over it would check out.
    expect(readAttestationPayload({ ...payload, version: 2 })).toBeUndefined();
    expect(readAttestationPayload({ ...payload, extraClaim: 'yes' })).toBeUndefined();
    expect(readAttestationPayload({ ...payload, challenge: '' })).toBeUndefined();
    expect(readAttestationPayload({ ...payload, issuedAt: '2026-12-15 18:00:00' })).toBeUndefined();
    expect(readAttestationPayload(null)).toBeUndefined();
    expect(readAttestationPayload([])).toBeUndefined();
    expect(readAttestationPayload('payload')).toBeUndefined();

    // The encoded form is checked with the same reader.
    const encoded = encodeAttestation({ ...payload, version: 2 } as unknown as AttestationPayload, Buffer.from(device.privateKey, 'base64url'));
    expect(decodeAttestation(encoded)).toBeUndefined();
  });
});

describe('verified context read', () => {
  it('confirms a bound directory and answers the context it proves', async () => {
    const fixture = prepareFixture();
    const challenge = issueChallenge(fixture);

    const answer = await verify(fixture, attest(fixture, { challenge }));
    const card = projects.findCard(fixture.projectId);
    if (card === undefined) {
      throw new Error('the project was not stored');
    }
    expect(answer).toEqual({
      result: 'verified',
      context: {
        // The verified read answers the same card the panel reads.
        card: projectCardAnswer(card),
        binding: {
          bindingId: fixture.bindingId,
          directoryId: fixture.directoryId,
          establishedAt: '2026-12-15T18:00:00.000Z',
        },
        device: { deviceId: fixture.deviceId, label: 'Mac' },
      },
    });
    if (answer.result === 'verified') {
      expect(answer.context.card).toMatchObject({
        id: fixture.projectId,
        name: fixture.projectName,
        status: 'active',
      });    }
  });

  it('uses a challenge once and refuses the same credential a second time', async () => {
    const fixture = prepareFixture();
    const challenge = issueChallenge(fixture);
    const credential = attest(fixture, { challenge });

    expect((await verify(fixture, credential)).result).toBe('verified');
    // The challenge that confirmed one read cannot confirm another operation.
    expect(await verify(fixture, credential)).toMatchObject({
      result: 'unverified',
      reason: 'challenge_used',
    });
  });

  it('refuses a missing credential without changing anything', async () => {
    const fixture = prepareFixture();
    const challenge = issueChallenge(fixture);

    expect(await verify(fixture, undefined)).toMatchObject({ result: 'unverified', reason: 'no_credential' });
    expect(await verify(fixture, '   ')).toMatchObject({ result: 'unverified', reason: 'no_credential' });
    // A refused read leaves the challenge for the owner's next attempt.
    expect(challenges.state(challenge, fixture.client.tokenId, NOW + 1000)).toBe('active');
  });

  it('refuses a revoked device and a device that is not registered', async () => {
    const fixture = prepareFixture();
    const challenge = issueChallenge(fixture);
    const credential = attest(fixture, { challenge });

    devices.revoke(fixture.deviceId, NOW + 500);
    expect(await verify(fixture, credential)).toMatchObject({
      result: 'unverified',
      reason: 'device_revoked',
    });

    const unknownDevice = prepareFixture(DIRECTORY_B);
    const unknownChallenge = issueChallenge(unknownDevice);
    expect(
      await verify(unknownDevice, attest(unknownDevice, { challenge: unknownChallenge, deviceId: 'no-such-device' })),
    ).toMatchObject({ result: 'unverified', reason: 'device_unknown' });
  });

  it('refuses a credential signed for another client, directory, binding or project', async () => {
    const fixture = prepareFixture();
    const other = prepareFixture(DIRECTORY_B);

    // A credential claiming another client cannot confirm this client's session.
    const forOtherClient = issueChallenge(fixture);
    expect(
      await verify(fixture, attest(fixture, { challenge: forOtherClient, clientTokenId: other.client.tokenId })),
    ).toMatchObject({ result: 'unverified', reason: 'context_mismatch' });

    // A credential claiming another directory or binding than the registry holds
    // is a disagreement the owner has to resolve by binding again.
    const forOtherDirectory = issueChallenge(fixture);
    expect(
      await verify(fixture, attest(fixture, { challenge: forOtherDirectory, directoryId: DIRECTORY_B })),
    ).toMatchObject({ result: 'unverified', reason: 'context_mismatch' });

    const forOtherBinding = issueChallenge(fixture);
    expect(
      await verify(fixture, attest(fixture, { challenge: forOtherBinding, bindingId: 'no-such-binding' })),
    ).toMatchObject({ result: 'unverified', reason: 'binding_unknown' });

    // The challenge names one project, so presenting another project is refused
    // before any card is read.
    const forOtherProject = issueChallenge(fixture);
    expect(
      await verify(fixture, attest(fixture, { challenge: forOtherProject, projectId: other.projectId }), {
        projectId: other.projectId,
      }),
    ).toMatchObject({ result: 'unverified', reason: 'context_mismatch' });
  });

  it('refuses an expired credential, an expired challenge and an unknown challenge', async () => {
    const fixture = prepareFixture();

    const expired = issueChallenge(fixture);
    expect(
      await verify(fixture, attest(fixture, { challenge: expired }), {
        nowMs: NOW + ATTESTATION_TTL_MS + 1,
      }),
    ).toMatchObject({ result: 'unverified', reason: 'expired_credential' });

    const stale = issueChallenge(fixture, fixture.projectId, NOW - CHALLENGE_TTL_MS - 1);
    expect(await verify(fixture, attest(fixture, { challenge: stale }))).toMatchObject({
      result: 'unverified',
      reason: 'challenge_expired',
    });

    expect(await verify(fixture, attest(fixture, { challenge: 'never-issued' }))).toMatchObject({
      result: 'unverified',
      reason: 'challenge_unknown',
    });
  });

  it('refuses a credential whose signature does not match the registered key', async () => {
    const fixture = prepareFixture();
    const challenge = issueChallenge(fixture);

    // The same claims, signed by another device's key.
    const impostor = generateDeviceKeyPair();
    const forged = encodeAttestation(
      {
        version: 1,
        purpose: 'read_context',
        clientTokenId: fixture.client.tokenId,
        deviceId: fixture.deviceId,
        projectId: fixture.projectId,
        bindingId: fixture.bindingId,
        directoryId: fixture.directoryId,
        challenge,
        issuedAt: new Date(NOW).toISOString(),
        expiresAt: new Date(NOW + ATTESTATION_TTL_MS).toISOString(),
      },
      Buffer.from(impostor.privateKey, 'base64url'),
    );

    expect(await verify(fixture, forged)).toMatchObject({ result: 'unverified', reason: 'invalid_signature' });
  });

  it('refuses a credential for a purpose this build does not attest', async () => {
    const fixture = prepareFixture();
    const challenge = issueChallenge(fixture);

    expect(
      await verify(fixture, attest(fixture, { challenge, purpose: 'write_progress' })),
    ).toMatchObject({ result: 'unverified', reason: 'context_mismatch' });
  });

  it('stops confirming a binding the owner replaced with another one', async () => {
    const fixture = prepareFixture(DIRECTORY_B);
    const otherProject = createProject('Inny projekt');

    // The owner explicitly binds the same directory to another card.
    bindings.establish({
      projectId: otherProject,
      deviceId: fixture.deviceId,
      directoryId: DIRECTORY_B,
      approvalId: approve('bind_directory', {
        projectId: otherProject,
        deviceId: fixture.deviceId,
        directoryId: DIRECTORY_B,
      }),
      nowMs: NOW + 1000,
    });

    const challenge = challenges.issue({
      tokenId: fixture.client.tokenId,
      projectId: fixture.projectId,
      purpose: 'read_context',
      nowMs: NOW,
    });
    if (challenge === undefined) {
      throw new Error('the challenge was not issued');
    }

    // The credential names the binding that is no longer active.
    expect(
      await verify(fixture, attest(fixture, { challenge: challenge.challenge }), { nowMs: NOW + 2000 }),
    ).toMatchObject({ result: 'unverified', reason: 'binding_superseded' });
  });

  it('does not change the card of a project it confirms', async () => {
    const fixture = prepareFixture();
    const before = projects.findCard(fixture.projectId);
    const challenge = issueChallenge(fixture);
    expect((await verify(fixture, attest(fixture, { challenge }))).result).toBe('verified');

    expect(projects.findCard(fixture.projectId)).toEqual(before);
  });
});

describe('local directory verification', () => {
  it('confirms a signed binding without a host directory list', async () => {
    const fixture = prepareFixture();
    const challenge = issueChallenge(fixture);

    const answer = await verify(fixture, attest(fixture, { challenge }));
    expect(answer.result).toBe('verified');
    if (answer.result === 'verified') {
      expect(answer.context).not.toHaveProperty('sessionRoot');
      expect(JSON.stringify(answer.context)).not.toContain('/host/');
    }
  });

  it('reads a card by exact id with no credential', async () => {
    const fixture = prepareFixture();

    expect(projects.findCard(fixture.projectId)?.id).toBe(fixture.projectId);
    expect(await verify(fixture, undefined)).toMatchObject({
      result: 'unverified',
      reason: 'no_credential',
    });
  });

  it('does not consume a challenge when the credential already failed', async () => {
    const fixture = prepareFixture();

    expect(await verify(fixture, undefined)).toMatchObject({ reason: 'no_credential' });
    expect(await verify(fixture, 'not-a-credential')).toMatchObject({
      reason: 'malformed_credential',
    });

    const challenge = issueChallenge(fixture);
    const impostor = generateDeviceKeyPair();
    const forged = encodeAttestation(
      {
        version: 1,
        purpose: 'read_context',
        clientTokenId: fixture.client.tokenId,
        deviceId: fixture.deviceId,
        projectId: fixture.projectId,
        bindingId: fixture.bindingId,
        directoryId: fixture.directoryId,
        challenge,
        issuedAt: new Date(NOW).toISOString(),
        expiresAt: new Date(NOW + ATTESTATION_TTL_MS).toISOString(),
      },
      Buffer.from(impostor.privateKey, 'base64url'),
    );
    expect(await verify(fixture, forged)).toMatchObject({ reason: 'invalid_signature' });
    expect(await verify(fixture, attest(fixture, { challenge }))).toMatchObject({
      result: 'verified',
    });
  });
});
