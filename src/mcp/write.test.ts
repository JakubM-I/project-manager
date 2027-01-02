import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequestStateCodec, type ServerContext } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintFieldCommand, readFieldCommand } from '../projects/field-request.js';
import { ProjectHistoryRepository } from '../projects/history-repository.js';
import { ProjectRepository } from '../projects/repository.js';
import { fingerprintAddStep, readAddStepCommand } from '../projects/step-request.js';
import { ProjectStepRepository } from '../projects/step-repository.js';
import { ATTESTATION_TTL_MS, encodeAttestation, type AttestationPayload } from './attestation.js';
import { OwnerApprovalRepository } from './approvals.js';
import { DirectoryBindingRepository } from './bindings.js';
import { BindingChallengeRepository, type ChallengePurpose } from './challenges.js';
import { McpDeviceRepository } from './devices.js';
import { generateDeviceKeyPair } from './local-state.js';
import { McpClientTokenRepository } from './tokens.js';
import { beginWrite, readWriteRequest, resumeWrite, type NormalizedWrite, type WriteDependencies } from './write.js';
import { WriteConfirmationRepository } from './write-confirmations.js';
import { handleWriteTool, type PendingWriteState } from './write-tools.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let steps: ProjectStepRepository;
let history: ProjectHistoryRepository;
let tokens: McpClientTokenRepository;
let approvals: OwnerApprovalRepository;
let devices: McpDeviceRepository;
let bindings: DirectoryBindingRepository;
let challenges: BindingChallengeRepository;
let confirmations: WriteConfirmationRepository;
let deps: WriteDependencies;

/** The clock every service reads; the R2-B case moves it forward. */
let clock: number;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-19T12:00:00.000Z');
const DIRECTORY_A = 'a'.repeat(64);
let approvalTokenId = '';
let approvalSeq = 0;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-write-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  steps = new ProjectStepRepository(database);
  history = new ProjectHistoryRepository(database);
  tokens = new McpClientTokenRepository(database);
  approvals = new OwnerApprovalRepository(database);
  devices = new McpDeviceRepository(database, approvals);
  bindings = new DirectoryBindingRepository(database, approvals);
  challenges = new BindingChallengeRepository(database);
  confirmations = new WriteConfirmationRepository(database);
  clock = NOW + 1000;
  deps = {
    database,
    projects,
    history,
    steps,
    tokens,
    devices,
    bindings,
    challenges,
    confirmations,
    now: () => clock,
  };
  approvalTokenId = tokens.issue('Owner', NOW).record.id;
  approvalSeq = 0;
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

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

function createProject(name: string, status: 'planned' | 'active' | 'paused' | 'done' = 'active'): string {
  const outcome = projects.createProject(
    OWNER,
    `create-${name}`,
    'a'.repeat(64),
    { name, status, description: null, currentState: 'Start' },
    NOW,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the create command was refused');
  }
  return outcome.project.id;
}

interface Fixture {
  readonly projectId: string;
  readonly deviceId: string;
  readonly bindingId: string;
  readonly directoryId: string;
  readonly client: { readonly tokenId: string; readonly clientName: string };
  readonly privateKey: string;
}

function prepareFixture(status: 'planned' | 'active' | 'paused' | 'done' = 'active'): Fixture {
  const projectId = createProject(`Projekt ${status}`, status);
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
    directoryId: DIRECTORY_A,
    approvalId: approve('bind_directory', {
      projectId,
      deviceId: registered.device.id,
      directoryId: DIRECTORY_A,
    }),
    nowMs: NOW,
  });
  if (established.result !== 'established') {
    throw new Error('the binding was not established');
  }
  const issued = tokens.issue('Codex', NOW);
  return {
    projectId,
    directoryId: DIRECTORY_A,
    deviceId: registered.device.id,
    bindingId: established.binding.id,
    client: { tokenId: issued.record.id, clientName: issued.record.clientName },
    privateKey: keys.privateKey,
  };
}

function attest(
  fixture: Fixture,
  purpose: ChallengePurpose,
  challenge: string,
  options: { readonly issuedAtMs?: number; readonly expiresAtMs?: number } = {},
): string {
  const payload: AttestationPayload = {
    version: 1,
    purpose,
    clientTokenId: fixture.client.tokenId,
    deviceId: fixture.deviceId,
    projectId: fixture.projectId,
    bindingId: fixture.bindingId,
    directoryId: fixture.directoryId,
    challenge,
    issuedAt: new Date(options.issuedAtMs ?? NOW).toISOString(),
    expiresAt: new Date(options.expiresAtMs ?? NOW + ATTESTATION_TTL_MS).toISOString(),
  };
  return encodeAttestation(payload, Buffer.from(fixture.privateKey, 'base64url'));
}

function issueWriteChallenge(fixture: Fixture, purpose: ChallengePurpose, nowMs = NOW): string {
  const challenge = challenges.issue({
    tokenId: fixture.client.tokenId,
    projectId: fixture.projectId,
    purpose,
    nowMs,
  });
  if (challenge === undefined) {
    throw new Error('the challenge was not issued');
  }
  return challenge.challenge;
}

function addStep(projectId: string, text: string): string {
  const command = readAddStepCommand({ text });
  if (command === undefined) {
    throw new Error('the add command was rejected');
  }
  const outcome = steps.addStep(OWNER, `add-${text}`, fingerprintAddStep(projectId, command), projectId, command, NOW);
  if (outcome.result !== 'applied' || outcome.effect.kind !== 'step') {
    throw new Error('the step was not added');
  }
  return outcome.effect.step.id;
}

function historyCount(projectId: string): number {
  return projects.findCard(projectId)?.history.length ?? 0;
}

/** One bound history write, ready to start. */
function boundHistoryWrite(
  fixture: Fixture,
  key: string,
  text: string,
): Extract<NormalizedWrite, { operation: 'append_history' }> {
  const challenge = issueWriteChallenge(fixture, 'append_history');
  const write = readWriteRequest('append_history', {
    projectId: fixture.projectId,
    idempotencyKey: key,
    text,
    attestation: attest(fixture, 'append_history', challenge),
  });
  if ('outcome' in write) {
    throw new Error('the request was rejected');
  }
  return write as Extract<NormalizedWrite, { operation: 'append_history' }>;
}

describe('MCP progress writes', () => {
  it('appends history, updates state and completes a step in a bound active project', () => {
    const fixture = prepareFixture('active');
    const stepId = addStep(fixture.projectId, 'Pierwszy');

    const historyWrite = boundHistoryWrite(fixture, 'hist-1', 'Wynik pracy');
    const historyAnswer = beginWrite(deps, fixture.client, historyWrite);
    expect(historyAnswer.outcome).toBe('applied');
    if (historyAnswer.outcome !== 'applied') {
      return;
    }
    expect(historyAnswer.author).toEqual({
      type: 'agent',
      id: fixture.client.tokenId,
      name: 'Codex',
      source: 'mcp',
    });
    expect(projects.findCard(fixture.projectId)?.history[0]).toMatchObject({
      text: 'Wynik pracy',
      author: { type: 'agent', id: fixture.client.tokenId, name: 'Codex' },
      source: 'mcp',
    });

    const stateChallenge = issueWriteChallenge(fixture, 'update_current_state');
    const stateWrite = readWriteRequest('update_current_state', {
      projectId: fixture.projectId,
      idempotencyKey: 'state-1',
      value: 'Po zapisie',
      expectedVersion: 0,
      attestation: attest(fixture, 'update_current_state', stateChallenge),
    });
    if ('outcome' in stateWrite) {
      throw new Error('the state request was rejected');
    }
    expect(beginWrite(deps, fixture.client, stateWrite).outcome).toBe('applied');
    expect(projects.findCard(fixture.projectId)?.currentState).toBe('Po zapisie');
    expect(projects.findCard(fixture.projectId)?.versions.currentState).toMatchObject({
      updatedBy: fixture.client.tokenId,
      updatedByType: 'agent',
      updatedByName: 'Codex',
    });

    const stepChallenge = issueWriteChallenge(fixture, 'complete_step');
    const stepWrite = readWriteRequest('complete_step', {
      projectId: fixture.projectId,
      idempotencyKey: 'step-1',
      stepId,
      expectedVersion: 0,
      attestation: attest(fixture, 'complete_step', stepChallenge),
    });
    if ('outcome' in stepWrite) {
      throw new Error('the step request was rejected');
    }
    expect(beginWrite(deps, fixture.client, stepWrite).outcome).toBe('applied');
    expect(projects.findCard(fixture.projectId)?.stepList[0]).toMatchObject({
      id: stepId,
      state: 'done',
      doneBy: fixture.client.tokenId,
      doneByType: 'agent',
      doneByName: 'Codex',
    });
    expect(projects.listProjects()[0]?.lastChange?.author).toMatchObject({
      type: 'agent',
      name: 'Codex',
    });
  });

  it('refuses an unbound write, a read challenge and a replayed attestation', () => {
    const fixture = prepareFixture('planned');
    const unbound = readWriteRequest('append_history', {
      projectId: fixture.projectId,
      idempotencyKey: 'hist-unbound',
      text: 'Bez powiązania',
      mode: 'bound',
    });
    if ('outcome' in unbound) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, unbound)).toMatchObject({
      outcome: 'unbound',
      reason: 'no_credential',
    });
    expect(projects.findCard(fixture.projectId)?.history).toEqual([]);

    const readChallenge = challenges.issue({
      tokenId: fixture.client.tokenId,
      projectId: fixture.projectId,
      purpose: 'read_context',
      nowMs: NOW,
    });
    if (readChallenge === undefined) {
      throw new Error('the read challenge was not issued');
    }
    const mismatched = readWriteRequest('append_history', {
      projectId: fixture.projectId,
      idempotencyKey: 'hist-read',
      text: 'Z wyzwaniem odczytu',
      attestation: attest(fixture, 'read_context', readChallenge.challenge),
    });
    if ('outcome' in mismatched) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, mismatched)).toMatchObject({
      outcome: 'unbound',
      reason: 'context_mismatch',
    });

    const first = boundHistoryWrite(fixture, 'hist-ok', 'Pierwszy wpis');
    expect(beginWrite(deps, fixture.client, first).outcome).toBe('applied');
    const replayedCredential = readWriteRequest('append_history', {
      projectId: fixture.projectId,
      idempotencyKey: 'hist-replay-cred',
      text: 'Drugi wpis',
      attestation: first.attestation,
    });
    if ('outcome' in replayedCredential) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, replayedCredential)).toMatchObject({
      outcome: 'unbound',
      reason: 'challenge_used',
    });
    expect(historyCount(fixture.projectId)).toBe(1);
  });

  it('replays the same key, refuses a changed key and reports a stale version', () => {
    const fixture = prepareFixture('active');
    const write = boundHistoryWrite(fixture, 'hist-1', 'Ten sam wpis');
    const first = beginWrite(deps, fixture.client, write);
    expect(first.outcome).toBe('applied');
    const replay = beginWrite(deps, fixture.client, write);
    expect(replay.outcome).toBe('replayed');
    expect(historyCount(fixture.projectId)).toBe(1);

    const changed = readWriteRequest('append_history', {
      projectId: fixture.projectId,
      idempotencyKey: 'hist-1',
      text: 'Inna treść',
    });
    if ('outcome' in changed) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, changed).outcome).toBe('idempotency_conflict');

    const ownerCommand = readFieldCommand('currentState', { value: 'Właściciel', expectedVersion: 0 });
    if (ownerCommand === undefined) {
      throw new Error('the owner command was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'owner-state',
      fingerprintFieldCommand(fixture.projectId, ownerCommand),
      fixture.projectId,
      ownerCommand,
      NOW + 2000,
    );
    const staleChallenge = issueWriteChallenge(fixture, 'update_current_state');
    const stale = readWriteRequest('update_current_state', {
      projectId: fixture.projectId,
      idempotencyKey: 'state-stale',
      value: 'Agent',
      expectedVersion: 0,
      attestation: attest(fixture, 'update_current_state', staleChallenge),
    });
    if ('outcome' in stale) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, stale)).toMatchObject({ outcome: 'version_conflict' });
    expect(projects.findCard(fixture.projectId)?.currentState).toBe('Właściciel');
  });

  it('requires a form for status changes and paused projects, and writes only after acceptance', () => {
    const fixture = prepareFixture('paused');
    const write = boundHistoryWrite(fixture, 'hist-paused', 'Po potwierdzeniu');
    const pending = beginWrite(deps, fixture.client, write);
    expect(pending.outcome).toBe('confirmation_required');
    expect(historyCount(fixture.projectId)).toBe(0);
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'declined').outcome).toBe('declined');
    expect(historyCount(fixture.projectId)).toBe(0);

    const second = boundHistoryWrite(fixture, 'hist-paused-2', 'Po akceptacji');
    const again = beginWrite(deps, fixture.client, second);
    if (again.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    expect(resumeWrite(deps, fixture.client, second, again.confirmationId, 'accepted').outcome).toBe('applied');
    expect(projects.findCard(fixture.projectId)?.history[0]?.text).toBe('Po akceptacji');

    const active = prepareFixture('active');
    const statusChallenge = issueWriteChallenge(active, 'set_project_status');
    const statusWrite = readWriteRequest('set_project_status', {
      projectId: active.projectId,
      idempotencyKey: 'status-1',
      status: 'paused',
      expectedVersion: 0,
      attestation: attest(active, 'set_project_status', statusChallenge),
    });
    if ('outcome' in statusWrite) {
      throw new Error('the status request was rejected');
    }
    const statusPending = beginWrite(deps, active.client, statusWrite);
    expect(statusPending.outcome).toBe('confirmation_required');
    expect(projects.findCard(active.projectId)?.status).toBe('active');
  });

  it('lets a proposed write proceed after the owner accepts the exact card, without binding', () => {
    const projectId = createProject('Wskazany', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const write = readWriteRequest('append_history', {
      projectId,
      idempotencyKey: 'propose-1',
      text: 'Wpis po wskazaniu',
      mode: 'propose',
    });
    if ('outcome' in write) {
      throw new Error('the request was rejected');
    }
    const pending = beginWrite(deps, client, write);
    expect(pending.outcome).toBe('confirmation_required');
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    expect(pending.form.mode).toBe('propose');
    expect(resumeWrite(deps, client, write, pending.confirmationId, 'accepted').outcome).toBe('applied');
    expect(projects.findCard(projectId)?.history[0]?.author).toMatchObject({ type: 'agent', name: 'Codex' });
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_directory_binding').get()).toEqual({
      count: 0,
    });
  });

  it('binds the decision to the exact proposal, including the proposed status', () => {
    const fixture = prepareFixture('active');
    const statusChallenge = issueWriteChallenge(fixture, 'set_project_status');
    const pause = readWriteRequest('set_project_status', {
      projectId: fixture.projectId,
      idempotencyKey: 'status-pause',
      status: 'paused',
      expectedVersion: 0,
      attestation: attest(fixture, 'set_project_status', statusChallenge),
    });
    if ('outcome' in pause) {
      throw new Error('the request was rejected');
    }
    const pending = beginWrite(deps, fixture.client, pause);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the status change did not ask for a form');
    }

    const finishChallenge = issueWriteChallenge(fixture, 'set_project_status');
    const finish = readWriteRequest('set_project_status', {
      projectId: fixture.projectId,
      idempotencyKey: 'status-pause',
      status: 'done',
      expectedVersion: 0,
      attestation: attest(fixture, 'set_project_status', finishChallenge),
    });
    if ('outcome' in finish) {
      throw new Error('the request was rejected');
    }
    expect(resumeWrite(deps, fixture.client, finish, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'invalid_confirmation',
    });
    expect(projects.findCard(fixture.projectId)?.status).toBe('active');
  });

  it('binds the decision to the idempotency key as well', () => {
    const fixture = prepareFixture('paused');
    const write = boundHistoryWrite(fixture, 'approved-key', 'Treść');
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    const substituted = readWriteRequest('append_history', {
      projectId: fixture.projectId,
      idempotencyKey: 'substituted-key',
      text: 'Treść',
      attestation: write.attestation,
    });
    if ('outcome' in substituted) {
      throw new Error('the request was rejected');
    }
    expect(resumeWrite(deps, fixture.client, substituted, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'invalid_confirmation',
    });
    expect(historyCount(fixture.projectId)).toBe(0);
  });

  it('refuses a decision taken after the credential it reserved expired', () => {
    const fixture = prepareFixture('paused');
    const challenge = issueWriteChallenge(fixture, 'append_history');
    const expiresAtMs = clock + 10_000;
    const write = readWriteRequest('append_history', {
      projectId: fixture.projectId,
      idempotencyKey: 'hist-expiring',
      text: 'Po wygaśnięciu',
      attestation: attest(fixture, 'append_history', challenge, {
        issuedAtMs: clock,
        expiresAtMs,
      }),
    });
    if ('outcome' in write) {
      throw new Error('the request was rejected');
    }
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }

    clock = expiresAtMs + 1000;
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'authorization_expired',
    });
    expect(historyCount(fixture.projectId)).toBe(0);

    const replay = resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted');
    expect(replay.outcome).toBe('invalid_confirmation');
    expect(historyCount(fixture.projectId)).toBe(0);
  });

  it('refuses a decision after the device or binding changed', () => {
    const fixture = prepareFixture('paused');
    const write = boundHistoryWrite(fixture, 'hist-revoked', 'Po odwołaniu');
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    devices.revoke(fixture.deviceId, clock);
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'unbound',
      reason: 'device_revoked',
    });
    expect(historyCount(fixture.projectId)).toBe(0);
  });

  it('ends the form authority at its own bound, and refuses a challenge that already expired', () => {
    const fixture = prepareFixture('paused');
    // The form's window is shorter than the challenge's, so the form bound is
    // what ends this authority; the challenge bound is checked as well.
    const write = boundHistoryWrite(fixture, 'hist-challenge-expiry', 'Po wygaśnięciu wyzwania');
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    clock = Date.parse(pending.expiresAt) + 1000;
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted').outcome).toBe('expired');
    expect(historyCount(fixture.projectId)).toBe(0);

    // A challenge that expired before the form could reserve it is refused at
    // the start, and no form is issued.
    const expiredChallenge = issueWriteChallenge(fixture, 'append_history', NOW);
    const expiredWrite = readWriteRequest('append_history', {
      projectId: fixture.projectId,
      idempotencyKey: 'hist-expired-challenge',
      text: 'Za późno',
      attestation: attest(fixture, 'append_history', expiredChallenge, {
        issuedAtMs: NOW + 5 * 60_000,
        expiresAtMs: NOW + 6 * 60_000,
      }),
    });
    if ('outcome' in expiredWrite) {
      throw new Error('the request was rejected');
    }
    // Past the challenge's own five-minute window, with the credential still
    // valid: only the challenge can refuse this one.
    clock = NOW + 5 * 60_000 + 1000;
    expect(beginWrite(deps, fixture.client, expiredWrite)).toMatchObject({
      outcome: 'unbound',
      reason: 'challenge_expired',
    });
  });

  it('refuses a decision taken after the form itself expired', () => {
    const fixture = prepareFixture('paused');
    const write = boundHistoryWrite(fixture, 'hist-form-expiry', 'Po wygaśnięciu formularza');
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    clock = Date.parse(pending.expiresAt) + 1000;
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted').outcome).toBe('expired');
    expect(historyCount(fixture.projectId)).toBe(0);
  });

  it('lets only one form claim a challenge', () => {
    const fixture = prepareFixture('paused');
    const write = boundHistoryWrite(fixture, 'hist-once', 'Raz');
    expect(beginWrite(deps, fixture.client, write).outcome).toBe('confirmation_required');
    expect(beginWrite(deps, fixture.client, write)).toMatchObject({
      outcome: 'unbound',
      reason: 'challenge_used',
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 1,
    });
  });

  it('does not duplicate history when the same accepted form is resumed twice', () => {
    const fixture = prepareFixture('paused');
    const write = boundHistoryWrite(fixture, 'hist-twice', 'Jeden wpis');
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted').outcome).toBe('applied');
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted').outcome).toBe('replayed');
    expect(historyCount(fixture.projectId)).toBe(1);
  });

  it('writes nothing when the shared service refuses inside the final transaction', () => {
    const fixture = prepareFixture('paused');
    const write = boundHistoryWrite(fixture, 'hist-failing', 'Nie zapisze');
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    // A trigger makes the shared write throw inside the final transaction,
    // which is what a storage failure at that point looks like.
    database.exec(
      `CREATE TRIGGER fail_history_insert BEFORE INSERT ON project_history_entry
       BEGIN SELECT RAISE(ABORT, 'forced failure'); END;`,
    );

    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'unavailable',
    });
    expect(historyCount(fixture.projectId)).toBe(0);
    const row = confirmations.find(pending.confirmationId);
    expect(row?.decision).toBe('invalid');
    expect(row?.consumedAt).toBeNull();
  });
});

describe('MCP write form closure', () => {
  it('closes a bound form resumed with another card, and refuses the original request afterwards', () => {
    const fixture = prepareFixture('paused');
    const otherProject = createProject('Druga karta', 'paused');
    const write = boundHistoryWrite(fixture, 'r3-id', 'Wpis A');

    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }

    const substituted = readWriteRequest('append_history', {
      projectId: otherProject,
      idempotencyKey: 'r3-id',
      text: 'Wpis A',
      attestation: write.attestation,
    });
    if ('outcome' in substituted) {
      throw new Error('the request was rejected');
    }
    expect(resumeWrite(deps, fixture.client, substituted, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'invalid_confirmation',
    });
    expect(confirmations.find(pending.confirmationId)?.decision).toBe('invalid');

    // The original request with the same form and answer is refused too.
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'invalid_confirmation',
    });
    expect(historyCount(fixture.projectId)).toBe(0);
    expect(historyCount(otherProject)).toBe(0);
  });

  it('closes a pending form when another already executed command is replayed through it', () => {
    const fixture = prepareFixture('paused');

    // One confirmed write under its own key, so the register holds an effect.
    const executed = boundHistoryWrite(fixture, 'r3-replay-1', 'Pierwszy wpis');
    const firstForm = beginWrite(deps, fixture.client, executed);
    if (firstForm.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    expect(resumeWrite(deps, fixture.client, executed, firstForm.confirmationId, 'accepted').outcome).toBe(
      'applied',
    );
    expect(historyCount(fixture.projectId)).toBe(1);

    // A second form stays pending, and the executed command is replayed through
    // it. The replay must not answer before the form is recognised as mismatched.
    const pendingWrite = boundHistoryWrite(fixture, 'r3-replay-2', 'Drugi wpis');
    const secondForm = beginWrite(deps, fixture.client, pendingWrite);
    if (secondForm.outcome !== 'confirmation_required') {
      throw new Error('the second write did not ask for a form');
    }
    expect(resumeWrite(deps, fixture.client, executed, secondForm.confirmationId, 'accepted')).toMatchObject({
      outcome: 'invalid_confirmation',
    });
    expect(confirmations.find(secondForm.confirmationId)?.decision).toBe('invalid');

    // The form it belonged to is closed as well, and no entry was added.
    expect(resumeWrite(deps, fixture.client, pendingWrite, secondForm.confirmationId, 'accepted')).toMatchObject({
      outcome: 'invalid_confirmation',
    });
    expect(historyCount(fixture.projectId)).toBe(1);

    // The executed command still replays with its own consumed form.
    expect(resumeWrite(deps, fixture.client, executed, firstForm.confirmationId, 'accepted').outcome).toBe(
      'replayed',
    );
    expect(historyCount(fixture.projectId)).toBe(1);
  });

  it('lets a new authorization and a new accepted form write exactly one entry', () => {
    const fixture = prepareFixture('paused');
    const first = boundHistoryWrite(fixture, 'r3-fresh-1', 'Pierwszy');
    const closed = beginWrite(deps, fixture.client, first);
    if (closed.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    const mismatched = readWriteRequest('append_history', {
      projectId: createProject('Obca karta', 'paused'),
      idempotencyKey: 'r3-fresh-1',
      text: 'Pierwszy',
      attestation: first.attestation,
    });
    if ('outcome' in mismatched) {
      throw new Error('the request was rejected');
    }
    expect(resumeWrite(deps, fixture.client, mismatched, closed.confirmationId, 'accepted').outcome).toBe(
      'invalid_confirmation',
    );

    const second = boundHistoryWrite(fixture, 'r3-fresh-2', 'Drugi');
    const accepted = beginWrite(deps, fixture.client, second);
    if (accepted.outcome !== 'confirmation_required') {
      throw new Error('the new write did not ask for a form');
    }
    expect(resumeWrite(deps, fixture.client, second, accepted.confirmationId, 'accepted').outcome).toBe('applied');
    expect(historyCount(fixture.projectId)).toBe(1);
    expect(projects.findCard(fixture.projectId)?.history[0]?.text).toBe('Drugi');
  });

  it('closes a proposed form resumed with another operation, then refuses the original one', () => {
    const projectId = createProject('Propozycja', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const write = readWriteRequest('append_history', {
      projectId,
      idempotencyKey: 'r3-op',
      text: 'Wpis',
      mode: 'propose',
    });
    if ('outcome' in write) {
      throw new Error('the request was rejected');
    }
    const pending = beginWrite(deps, client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the proposed write did not ask for a form');
    }

    const status = readWriteRequest('set_project_status', {
      projectId,
      idempotencyKey: 'r3-op',
      status: 'paused',
      expectedVersion: 0,
      mode: 'propose',
    });
    if ('outcome' in status) {
      throw new Error('the request was rejected');
    }
    expect(resumeWrite(deps, client, status, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'invalid_confirmation',
    });
    expect(confirmations.find(pending.confirmationId)?.decision).toBe('invalid');
    expect(projects.findCard(projectId)?.status).toBe('active');

    expect(resumeWrite(deps, client, write, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'invalid_confirmation',
    });
    expect(historyCount(projectId)).toBe(0);
  });

  it('leaves another client\'s pending form untouched and keeps its own replay', () => {
    const fixture = prepareFixture('paused');
    const write = boundHistoryWrite(fixture, 'r3-foreign', 'Wpis A');
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }

    const issued = tokens.issue('Inny klient', NOW);
    const stranger = { tokenId: issued.record.id, clientName: issued.record.clientName };
    expect(resumeWrite(deps, stranger, write, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'invalid_confirmation',
    });
    expect(confirmations.find(pending.confirmationId)?.decision).toBeNull();
    expect(historyCount(fixture.projectId)).toBe(0);

    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted').outcome).toBe('applied');
    expect(historyCount(fixture.projectId)).toBe(1);
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted').outcome).toBe('replayed');
    expect(historyCount(fixture.projectId)).toBe(1);
  });
});

describe('MCP write decision form (R5)', () => {
  function contextWith(inputResponses: Record<string, unknown>, requestState?: PendingWriteState): ServerContext {
    return {
      sessionId: 'session-1',
      mcpReq: {
        id: 1,
        method: 'tools/call',
        signal: new AbortController().signal,
        requestState: <T,>() => requestState as T | undefined,
        inputResponses,
        send: (() => Promise.resolve({})) as unknown as ServerContext['mcpReq']['send'],
        notify: () => Promise.resolve(),
        log: () => Promise.resolve(),
        elicitInput: () => Promise.reject(new Error('not used')),
        requestSampling: () => Promise.reject(new Error('not used')),
      },
      http: { authInfo: { token: '', clientId: '', scopes: [] } },
    } as ServerContext;
  }

  const codec = createRequestStateCodec<PendingWriteState>({
    key: Buffer.alloc(32, 7),
    ttlSeconds: 600,
    bind: () => '',
  });

  it('R3 write: checks dates, NUL and final UTF-8 form bytes', async () => {
    const fixture = prepareFixture();
    let index = 0;
    async function propose(text: string, occurredAt = '2024-10-27T02:30:01.001+02:00') {
      const result = await handleWriteTool({ deps, client: fixture.client, operation: 'append_history_entries', rawArguments: { projectId: fixture.projectId, mode: 'propose',
        idempotencyKey: 'r3-' + index++, history: [
          { text: 'Start', occurredAt: '2024-10-27T02:30:00+02:00' },
          { text: 'Jesień', occurredAt: '2024-10-27T02:30:00+01:00' },
          { text: 'Etap', occurredAt: '2024-10-27T02:30:01+02:00' },
          { text, occurredAt },
        ],
      }, ctx: contextWith({}), capabilities: { elicitation: {} }, requestStateCodec: codec });
      if ('inputRequests' in result) {
        expect(text).not.toContain('\u0000');
        return (result as { inputRequests: Record<string, { params: { message: string } }> }).inputRequests['confirmProjectWrite']?.params.message;
      }
      const body = JSON.parse((result as { content: { text: string }[] }).content[0]!.text);
      expect(body.outcome).toBe('invalid_input');
      return body.detail;
    }
    for (const bad of ['\u0000x', 'x\u0000y', 'x\u0000']) {
      await propose(bad);
    }
    expect(database.prepare('SELECT count(*) AS n FROM mcp_write_confirmation WHERE decision IS NULL').get()).toEqual({ n: 0 });
    const message = await propose('A\nB');
    for (const part of ['02:30:00 UTC+02:00', '02:30:00 UTC+01:00', '02:30:01 UTC+02:00', '02:30:01.001 UTC+02:00', 'A\nB']) {
      expect(message).toContain(part);
    }
    for (const [year, hour] of [['1969', '00'], ['1970', '00']] as const) {
      for (const fraction of ['', '.001', '.999']) {
        const iso = year + '-12-31T23:59:59' + fraction + 'Z';
        const rendered = await propose('Archiwum', iso);
        expect(rendered).toContain(hour + ':59:59' + fraction + ' UTC+01:00');
      }
    }
    const pad = 16384 - Buffer.byteLength(message) + 3;
    const value = '😀'.repeat(Math.floor(pad / 4)) + 'a'.repeat(pad % 4);
    expect(Buffer.byteLength(await propose(value))).toBe(16384);
    expect(await propose(value + 'a')).toContain('16385');
    expect(historyCount(fixture.projectId)).toBe(0);
  });

  function payloadOf(answer: unknown): Record<string, unknown> {
    return JSON.parse(
      (answer as { content: { text: string }[] }).content[0]?.text ?? '{}',
    ) as Record<string, unknown>;
  }

  function latestForm(projectId: string): { id: string; operation: string } {
    const row = database
      .prepare('SELECT id, operation FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string; operation: string } | undefined;
    if (row === undefined) {
      throw new Error('the form was not stored');
    }
    return row;
  }

  it('offers one explicit decision field with two readable values and no default', async () => {
    const projectId = createProject('R5 schemat', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const started = (await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: { projectId, idempotencyKey: 'r5-schema', text: 'Treść', mode: 'propose' },
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    })) as {
      inputRequests?: Record<
        string,
        {
          params?: {
            message?: string;
            requestedSchema?: {
              properties?: Record<string, Record<string, unknown>>;
              required?: string[];
            };
          };
        }
      >;
    };

    const request = started.inputRequests?.['confirmProjectWrite']?.params;
    const schema = request?.requestedSchema;
    expect(schema?.required).toEqual(['decision']);
    expect(Object.keys(schema?.properties ?? {})).toEqual(['decision']);

    const field = schema?.properties?.['decision'];
    expect(field?.['enum']).toEqual(['Zatwierdzam zapis', 'Odrzucam zapis']);
    expect(field?.['default']).toBeUndefined();
    // The legacy scope checkboxes are gone; the scope comes from the form itself.
    expect(schema?.properties?.['projectId']).toBeUndefined();
    expect(schema?.properties?.['operation']).toBeUndefined();

    const message = request?.message ?? '';
    expect(message).toContain('Dopisz wpis historii');
    expect(message).not.toContain('append_history');
    expect(message).toContain(projectId);
    expect(message).toContain('Zatwierdzam zapis');
    expect(message).toContain('Odrzucam zapis');
    expect(message).toContain('W realizacji');
  });

  it('describes each protected operation in plain words', async () => {
    const fixture = prepareFixture('active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const stepId = addStep(fixture.projectId, 'Krok do opisu');

    const messages: string[] = [];
    const requests = [
      { operation: 'append_history' as const, rawArguments: { projectId: fixture.projectId, idempotencyKey: 'r5-h', text: 'Treść', mode: 'propose' } },
      {
        operation: 'update_current_state' as const,
        rawArguments: { projectId: fixture.projectId, idempotencyKey: 'r5-s', value: 'Nowy stan', expectedVersion: 0, mode: 'propose' },
      },
      {
        operation: 'complete_step' as const,
        rawArguments: { projectId: fixture.projectId, idempotencyKey: 'r5-c', stepId, expectedVersion: 0, mode: 'propose' },
      },
      {
        operation: 'set_project_status' as const,
        rawArguments: { projectId: fixture.projectId, idempotencyKey: 'r5-st', status: 'paused', expectedVersion: 0, mode: 'propose' },
      },
    ];

    for (const request of requests) {
      const started = (await handleWriteTool({
        deps,
        client,
        operation: request.operation,
        rawArguments: request.rawArguments,
        ctx: contextWith({}),
        capabilities: { elicitation: {} },
        requestStateCodec: codec,
      })) as { inputRequests?: Record<string, { params?: { message?: string } }> };
      messages.push(started.inputRequests?.['confirmProjectWrite']?.params?.message ?? '');
    }

    expect(messages[0]).toContain('Dopisz wpis historii');
    expect(messages[1]).toContain('Zmień bieżący stan');
    expect(messages[1]).toContain('Nowy stan');
    expect(messages[2]).toContain('Oznacz krok jako wykonany');
    expect(messages[2]).toContain('Krok do opisu');
    expect(messages[3]).toContain('Zmień status projektu');
    expect(messages[3]).toContain('Wstrzymany');
  });

  it('writes with the native accept action and the explicit positive decision', async () => {
    const projectId = createProject('R5 pozytywna', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = { projectId, idempotencyKey: 'r5-ok', text: 'Zapisany wpis', mode: 'propose' };
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const form = latestForm(projectId);
    const pending: PendingWriteState = {
      confirmationId: form.id,
      operation: 'append_history',
      expiresAtMs: clock + 60_000,
    };

    const accepted = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(accepted)['outcome']).toBe('applied');
    expect(projects.findCard(projectId)?.history[0]?.text).toBe('Zapisany wpis');
    expect(historyCount(projectId)).toBe(1);

    const replay = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(replay)['outcome']).toBe('replayed');
    expect(historyCount(projectId)).toBe(1);
  });

  it('treats the explicit negative decision and native decline or cancel as refusals', async () => {
    const projectId = createProject('R5 odmowa', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };

    for (const [key, answer] of [
      ['r5-neg-1', { action: 'accept', content: { decision: 'Odrzucam zapis' } }],
      ['r5-neg-2', { action: 'decline', content: { decision: 'Zatwierdzam zapis' } }],
      ['r5-neg-3', { action: 'cancel', content: { decision: 'Zatwierdzam zapis' } }],
    ] as const) {
      const rawArguments = { projectId, idempotencyKey: key, text: 'Nie zapisywać', mode: 'propose' };
      await handleWriteTool({
        deps,
        client,
        operation: 'append_history',
        rawArguments,
        ctx: contextWith({}),
        capabilities: { elicitation: {} },
        requestStateCodec: codec,
      });
      const form = latestForm(projectId);
      const answer_ = await handleWriteTool({
        deps,
        client,
        operation: 'append_history',
        rawArguments,
        ctx: contextWith(
          { confirmProjectWrite: answer },
          { confirmationId: form.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
        ),
        capabilities: { elicitation: {} },
        requestStateCodec: codec,
      });
      const outcome = payloadOf(answer_)['outcome'];
      expect(['declined', 'cancelled']).toContain(outcome);
      expect(confirmations.find(form.id)?.decision).not.toBeNull();
      expect(confirmations.find(form.id)?.consumedAt).toBeNull();
    }

    expect(historyCount(projectId)).toBe(0);
  });

  it('blocks an accept that carries only a scope echo, no decision or an ambiguous value', async () => {
    const projectId = createProject('R5 częściowa', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };

    const answers: Record<string, unknown>[] = [
      // The recorded DL-033 log: accept with the matching id and nothing else.
      { action: 'accept', content: { projectId } },
      { action: 'accept', content: { operation: 'append_history' } },
      { action: 'accept' },
      { action: 'accept', content: {} },
      { action: 'accept', content: { decision: '' } },
      { action: 'accept', content: { decision: '   ' } },
      { action: 'accept', content: { decision: 'Zapisz' } },
      { action: 'accept', content: { decision: 'zatwierdzam zapis' } },
      { action: 'accept', content: { decision: true } },
      { action: 'accept', content: { decision: ['Zatwierdzam zapis'] } },
      { action: 'accept', content: { decision: null } },
      { action: 'accept', content: { decision: 'Zatwierdzam zapis', projectId: 'inna-karta' } },
      { action: 'accept', content: { decision: 'Zatwierdzam zapis', operation: 'set_project_status' } },
    ];

    let index = 0;
    for (const answer of answers) {
      index += 1;
      const rawArguments = {
        projectId,
        idempotencyKey: `r5-blocked-${index}`,
        text: `Próba ${index}`,
        mode: 'propose',
      };
      await handleWriteTool({
        deps,
        client,
        operation: 'append_history',
        rawArguments,
        ctx: contextWith({}),
        capabilities: { elicitation: {} },
        requestStateCodec: codec,
      });
      const form = latestForm(projectId);
      const refused = await handleWriteTool({
        deps,
        client,
        operation: 'append_history',
        rawArguments,
        ctx: contextWith(
          { confirmProjectWrite: answer },
          { confirmationId: form.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
        ),
        capabilities: { elicitation: {} },
        requestStateCodec: codec,
      });
      const outcome = payloadOf(refused)['outcome'];
      expect(['unconfirmed', 'invalid_confirmation']).toContain(outcome);

      // The form is closed, so a later positive answer through it cannot write.
      expect(confirmations.find(form.id)?.decision).not.toBeNull();
      const retry = await handleWriteTool({
        deps,
        client,
        operation: 'append_history',
        rawArguments,
        ctx: contextWith(
          { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
          { confirmationId: form.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
        ),
        capabilities: { elicitation: {} },
        requestStateCodec: codec,
      });
      expect(payloadOf(retry)['outcome']).not.toBe('applied');
      expect(payloadOf(retry)['outcome']).not.toBe('replayed');
    }

    expect(historyCount(projectId)).toBe(0);
  });

  it('requires a new form after a blocked partial answer', async () => {
    const projectId = createProject('R5 nowy formularz', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = { projectId, idempotencyKey: 'r5-new', text: 'Po nowym formularzu', mode: 'propose' };

    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const first = latestForm(projectId);
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { projectId } } },
        { confirmationId: first.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(confirmations.find(first.id)?.decision).not.toBeNull();

    // A fresh call opens a new form, and only that one can write.
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: { ...rawArguments, idempotencyKey: 'r5-new-2' },
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const second = latestForm(projectId);
    expect(second.id).not.toBe(first.id);

    const accepted = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: { ...rawArguments, idempotencyKey: 'r5-new-2' },
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        { confirmationId: second.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(accepted)['outcome']).toBe('applied');
    expect(historyCount(projectId)).toBe(1);
  });
});

describe('MCP write form answers', () => {
  function contextWith(inputResponses: Record<string, unknown>, requestState?: PendingWriteState): ServerContext {
    return {
      sessionId: 'session-1',
      mcpReq: {
        id: 1,
        method: 'tools/call',
        signal: new AbortController().signal,
        requestState: <T,>() => requestState as T | undefined,
        inputResponses,
        send: (() => Promise.resolve({})) as unknown as ServerContext['mcpReq']['send'],
        notify: () => Promise.resolve(),
        log: () => Promise.resolve(),
        elicitInput: () => Promise.reject(new Error('not used')),
        requestSampling: () => Promise.reject(new Error('not used')),
      },
      http: { authInfo: { token: '', clientId: '', scopes: [] } },
    } as ServerContext;
  }

  const codec = createRequestStateCodec<PendingWriteState>({
    key: Buffer.alloc(32, 7),
    ttlSeconds: 600,
    bind: () => '',
  });

  /** The `outcome` field of one handler answer. */
  function payloadOutcome(answer: unknown): string {
    const payload = JSON.parse(
      (answer as { content: { text: string }[] }).content[0]?.text ?? '{}',
    ) as { outcome?: string };
    return payload.outcome ?? '';
  }

  it('refuses an accepted answer that names another operation', async () => {
    const projectId = createProject('Formularz', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const write = readWriteRequest('append_history', {
      projectId,
      idempotencyKey: 'form-op',
      text: 'Wpis',
      mode: 'propose',
    });
    if ('outcome' in write) {
      throw new Error('the request was rejected');
    }
    const started = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: {
        projectId,
        idempotencyKey: 'form-op',
        text: 'Wpis',
        mode: 'propose',
      },
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(started).toHaveProperty('inputRequests');

    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }
    const pending: PendingWriteState = {
      confirmationId: pendingRow.id,
      operation: 'append_history',
      expiresAtMs: clock + 60_000,
    };

    const answer = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: {
        projectId,
        idempotencyKey: 'form-op',
        text: 'Wpis',
        mode: 'propose',
      },
      ctx: contextWith(
        {
          confirmProjectWrite: {
            action: 'accept',
            content: { decision: 'Zatwierdzam zapis', projectId, operation: 'set_project_status' },
          },
        },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const payload = JSON.parse((answer as { content: { text: string }[] }).content[0]?.text ?? '{}') as {
      outcome: string;
    };
    expect(payload.outcome).toBe('invalid_confirmation');
    expect(historyCount(projectId)).toBe(0);
  });

  it('refuses an accepted answer that names another card', async () => {
    const projectId = createProject('Formularz ID', 'active');
    const otherId = createProject('Inna karta', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: {
        projectId,
        idempotencyKey: 'form-id',
        text: 'Wpis',
        mode: 'propose',
      },
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }

    const answer = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: {
        projectId,
        idempotencyKey: 'form-id',
        text: 'Wpis',
        mode: 'propose',
      },
      ctx: contextWith(
        {
          confirmProjectWrite: {
            action: 'accept',
            content: { decision: 'Zatwierdzam zapis', projectId: otherId, operation: 'append_history' },
          },
        },
        { confirmationId: pendingRow.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const payload = JSON.parse((answer as { content: { text: string }[] }).content[0]?.text ?? '{}') as {
      outcome: string;
    };
    expect(payload.outcome).toBe('invalid_confirmation');
    expect(historyCount(projectId)).toBe(0);
    expect(historyCount(otherId)).toBe(0);
  });

  it('applies exactly the proposed write when the form is accepted', async () => {
    const projectId = createProject('Formularz OK', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = {
      projectId,
      idempotencyKey: 'form-ok',
      text: 'Wpis zaakceptowany',
      mode: 'propose',
    };
    const started = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(started).toHaveProperty('inputRequests');
    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }

    const answer = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        {
          confirmProjectWrite: {
            action: 'accept',
            content: { decision: 'Zatwierdzam zapis', projectId, operation: 'append_history' },
          },
        },
        { confirmationId: pendingRow.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const payload = JSON.parse((answer as { content: { text: string }[] }).content[0]?.text ?? '{}') as {
      outcome: string;
    };
    expect(payload.outcome).toBe('applied');
    expect(projects.findCard(projectId)?.history[0]?.text).toBe('Wpis zaakceptowany');
    expect(projects.findCard(projectId)?.history).toHaveLength(1);
  });

  it('closes a proposed form resumed by the handler with another card', async () => {
    const projectId = createProject('Handler A', 'active');
    const otherId = createProject('Handler B', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = {
      projectId,
      idempotencyKey: 'handler-id',
      text: 'Wpis',
      mode: 'propose',
    };
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }
    const pending: PendingWriteState = {
      confirmationId: pendingRow.id,
      operation: 'append_history',
      expiresAtMs: clock + 60_000,
    };

    const mismatched = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: { ...rawArguments, projectId: otherId },
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis', projectId: otherId, operation: 'append_history' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(mismatched)).toBe('invalid_confirmation');
    expect(confirmations.find(pendingRow.id)?.decision).toBe('invalid');

    const original = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis', projectId, operation: 'append_history' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(original)).toBe('invalid_confirmation');
    expect(historyCount(projectId)).toBe(0);
    expect(historyCount(otherId)).toBe(0);
  });

  it('closes a form resumed by the handler with another operation', async () => {
    const projectId = createProject('Handler operacji', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = {
      projectId,
      idempotencyKey: 'handler-op',
      text: 'Wpis',
      mode: 'propose',
    };
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }
    const pending: PendingWriteState = {
      confirmationId: pendingRow.id,
      operation: 'append_history',
      expiresAtMs: clock + 60_000,
    };

    // The signed state claims a status change, which the form never showed.
    const statusAttempt = await handleWriteTool({
      deps,
      client,
      operation: 'set_project_status',
      rawArguments: {
        projectId,
        idempotencyKey: 'handler-op',
        status: 'paused',
        expectedVersion: 0,
        mode: 'propose',
      },
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis', projectId, operation: 'set_project_status' } } },
        { ...pending, operation: 'set_project_status' },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(statusAttempt)).toBe('invalid_confirmation');
    expect(confirmations.find(pendingRow.id)?.decision).toBe('invalid');
    expect(projects.findCard(projectId)?.status).toBe('active');

    const original = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis', projectId, operation: 'append_history' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(original)).toBe('invalid_confirmation');
    expect(historyCount(projectId)).toBe(0);
  });

  it('leaves another client\'s form pending when the handler refuses it', async () => {
    const projectId = createProject('Handler obcy', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = {
      projectId,
      idempotencyKey: 'handler-foreign',
      text: 'Wpis',
      mode: 'propose',
    };
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }
    const pending: PendingWriteState = {
      confirmationId: pendingRow.id,
      operation: 'append_history',
      expiresAtMs: clock + 60_000,
    };

    const other = tokens.issue('Inny klient', NOW);
    const stranger = { tokenId: other.record.id, clientName: other.record.clientName };
    const refused = await handleWriteTool({
      deps,
      client: stranger,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis', projectId, operation: 'append_history' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(refused)).toBe('invalid_confirmation');
    expect(confirmations.find(pendingRow.id)?.decision).toBeNull();

    const accepted = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis', projectId, operation: 'append_history' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(accepted)).toBe('applied');
    expect(historyCount(projectId)).toBe(1);
  });

  it('closes a proposed form when the resumed arguments break a domain rule', async () => {
    const projectId = createProject('R4 treść', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = {
      projectId,
      idempotencyKey: 'r4-text',
      text: 'Poprawna treść',
      mode: 'propose',
    };
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }
    const pending: PendingWriteState = {
      confirmationId: pendingRow.id,
      operation: 'append_history',
      expiresAtMs: clock + 60_000,
    };

    // A blank text passes the tool schema and fails the domain rule.
    const rejected = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: { ...rawArguments, text: ' ' },
      ctx: contextWith({ confirmProjectWrite: { action: 'accept' } }, pending),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(rejected)).toBe('invalid_input');
    expect(confirmations.find(pendingRow.id)?.decision).toBe('invalid');

    const original = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis', projectId, operation: 'append_history' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(original)).toBe('invalid_confirmation');
    expect(historyCount(projectId)).toBe(0);
  });

  it('closes a bound form when the resumed key breaks a domain rule, and allows a fresh write', async () => {
    const fixture = prepareFixture('paused');
    const write = boundHistoryWrite(fixture, 'r4-key', 'Treść');
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused write did not ask for a form');
    }
    const pendingState: PendingWriteState = {
      confirmationId: pending.confirmationId,
      operation: 'append_history',
      expiresAtMs: clock + 60_000,
    };

    const rejected = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'append_history',
      rawArguments: {
        projectId: fixture.projectId,
        idempotencyKey: 'bad key',
        text: 'Treść',
        attestation: write.attestation,
      },
      ctx: contextWith({ confirmProjectWrite: { action: 'accept' } }, pendingState),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(rejected)).toBe('invalid_input');
    expect(confirmations.find(pending.confirmationId)?.decision).toBe('invalid');

    const original = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'append_history',
      rawArguments: {
        projectId: fixture.projectId,
        idempotencyKey: 'r4-key',
        text: 'Treść',
        attestation: write.attestation,
      },
      ctx: contextWith(
        {
          confirmProjectWrite: {
            action: 'accept',
            content: { decision: 'Zatwierdzam zapis', projectId: fixture.projectId, operation: 'append_history' },
          },
        },
        pendingState,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(original)).toBe('invalid_confirmation');
    expect(historyCount(fixture.projectId)).toBe(0);

    // A new authorization and a new accepted form write exactly one entry.
    const fresh = boundHistoryWrite(fixture, 'r4-key-fresh', 'Treść');
    const freshForm = beginWrite(deps, fixture.client, fresh);
    if (freshForm.outcome !== 'confirmation_required') {
      throw new Error('the fresh write did not ask for a form');
    }
    const accepted = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'append_history',
      rawArguments: {
        projectId: fixture.projectId,
        idempotencyKey: 'r4-key-fresh',
        text: 'Treść',
        attestation: fresh.attestation,
      },
      ctx: contextWith(
        {
          confirmProjectWrite: {
            action: 'accept',
            content: { decision: 'Zatwierdzam zapis', projectId: fixture.projectId, operation: 'append_history' },
          },
        },
        { confirmationId: freshForm.confirmationId, operation: 'append_history', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(accepted)).toBe('applied');
    expect(historyCount(fixture.projectId)).toBe(1);
  });

  it('keeps a plain invalid call without state from creating a form', async () => {
    const projectId = createProject('R4 bez stanu', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rejected = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: { projectId, idempotencyKey: 'bad key', text: 'Treść', mode: 'propose' },
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(rejected)).toBe('invalid_input');
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 0,
    });
    expect(historyCount(projectId)).toBe(0);
  });

  it('does not close another client\'s form or an unknown id on a domain error', async () => {
    const projectId = createProject('R4 obcy', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = {
      projectId,
      idempotencyKey: 'r4-foreign',
      text: 'Treść',
      mode: 'propose',
    };
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }

    const other = tokens.issue('Inny klient', NOW);
    const stranger = { tokenId: other.record.id, clientName: other.record.clientName };
    const refused = await handleWriteTool({
      deps,
      client: stranger,
      operation: 'append_history',
      rawArguments: { ...rawArguments, text: ' ' },
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept' } },
        { confirmationId: pendingRow.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(refused)).toBe('invalid_confirmation');
    expect(confirmations.find(pendingRow.id)?.decision).toBeNull();

    const unknown = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: { ...rawArguments, text: ' ' },
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept' } },
        { confirmationId: 'no-such-form', operation: 'append_history', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(unknown)).toBe('invalid_confirmation');
    expect(confirmations.find(pendingRow.id)?.decision).toBeNull();

    // The rightful owner still completes the form it was shown.
    const accepted = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis', projectId, operation: 'append_history' } } },
        { confirmationId: pendingRow.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(accepted)).toBe('applied');
    expect(historyCount(projectId)).toBe(1);
  });

  it('treats an unverifiable request state as a new call that cannot close a form', async () => {
    const projectId = createProject('R4 stan', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = {
      projectId,
      idempotencyKey: 'r4-state',
      text: 'Treść',
      mode: 'propose',
    };
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }

    // The SDK drops a tampered state, so the handler sees no state at all: the
    // call is a new one and leaves the stored decision exactly as it was.
    const withoutState = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments: { ...rawArguments, text: ' ' },
      ctx: contextWith({ confirmProjectWrite: { action: 'accept' } }),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOutcome(withoutState)).toBe('invalid_input');
    expect(confirmations.find(pendingRow.id)?.decision).toBeNull();
    expect(historyCount(projectId)).toBe(0);
  });

  it('keeps a declined answer from changing the card', async () => {
    const projectId = createProject('Formularz nie', 'active');
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const rawArguments = {
      projectId,
      idempotencyKey: 'form-no',
      text: 'Wpis odrzucony',
      mode: 'propose',
    };
    await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const pendingRow = database
      .prepare('SELECT id FROM mcp_write_confirmation WHERE project_id = ? ORDER BY rowid DESC LIMIT 1')
      .get(projectId) as { id: string } | undefined;
    if (pendingRow === undefined) {
      throw new Error('the form was not stored');
    }

    const answer = await handleWriteTool({
      deps,
      client,
      operation: 'append_history',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'decline' } },
        { confirmationId: pendingRow.id, operation: 'append_history', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const payload = JSON.parse((answer as { content: { text: string }[] }).content[0]?.text ?? '{}') as {
      outcome: string;
    };
    expect(payload.outcome).toBe('declined');
    expect(historyCount(projectId)).toBe(0);
  });
});

describe('M-005-TASK-007 group', () => {
  it.each([['propose', 'active'], ['bound', 'paused']] as const)('requires a single decision and replays the group in %s on a %s card', (mode, status) => {
    const fixture = prepareFixture(status);
    const operation = 'append_history_entries';
    const write = readWriteRequest(operation, {
      mode, projectId: fixture.projectId, idempotencyKey: 'group',
      history: [{ text: 'A', occurredAt: '2024-01-02' }, { text: 'B' }],
      ...(mode === 'bound' && { attestation: attest(fixture, operation, issueWriteChallenge(fixture, operation)) }),
    }, NOW);
    if ('outcome' in write) throw Error(write.outcome);
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') throw Error(pending.outcome);
    expect(historyCount(fixture.projectId)).toBe(0);
    const result = resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted');
    expect(result.outcome).toBe('applied');
    expect(historyCount(fixture.projectId)).toBe(2);
    expect(beginWrite(deps, fixture.client, write)).toMatchObject({ outcome: 'replayed' });
    expect(historyCount(fixture.projectId)).toBe(2);
  });
});

describe('M-005-TASK-007 confirmation integrity', () => {
  it('rejects a group that SQLite cannot store before showing the form', () => {
    const fixture = prepareFixture();
    const raw = {
      mode: 'propose', projectId: fixture.projectId, idempotencyKey: 'control-char',
      history: [{ text: 'Start' }, { text: '\u0000' }],
    };
    const write = readWriteRequest('append_history_entries', raw, NOW);
    expect(write).toMatchObject({ outcome: 'invalid_input' });
  });

  it.each(['planned', 'active', 'paused', 'done'] as const)('closes the group after an order change in %s', status => {
    const fixture = prepareFixture(status);
    const raw = {
      mode: 'propose', projectId: fixture.projectId, idempotencyKey: 'swap',
      history: [{ text: 'Start', occurredAt: '2024-01-01' }, { text: 'Koniec', occurredAt: '2024-02-01' }],
    };
    const read = (history: typeof raw.history) => {
      const parsed = readWriteRequest('append_history_entries', { ...raw, history }, NOW);
      if ('outcome' in parsed) throw Error(parsed.outcome);
      return parsed;
    };
    const write = read(raw.history);
    const open = beginWrite(deps, fixture.client, write);
    if (open.outcome !== 'confirmation_required') throw Error(open.outcome);
    for (const proposal of [read([...raw.history].reverse()), write]) {
      expect(resumeWrite(deps, fixture.client, proposal, open.confirmationId, 'accepted').outcome)
        .toBe('invalid_confirmation');
    }
    expect(historyCount(fixture.projectId)).toBe(0);
  });
});

describe('M-005-TASK-007 group reauthorization', () => {
  it.each(['planned', 'active', 'paused', 'done'] as const)(
    'checks the bound group purpose and live authority in %s',
    status => {
      const fixture = prepareFixture(status);
      const operation = 'append_history_entries';
      const make = (purpose: ChallengePurpose, key: string) => {
        const challenge = issueWriteChallenge(fixture, purpose, clock);
        const parsed = readWriteRequest(operation, {
          projectId: fixture.projectId, idempotencyKey: key, mode: 'bound',
          history: [{ text: 'A', occurredAt: '2024-02-29' }, { text: 'B' }],
          attestation: attest(fixture, purpose, challenge, { issuedAtMs: clock, expiresAtMs: clock + 10_000 }),
        }, clock);
        if ('outcome' in parsed) throw Error(parsed.outcome);
        return parsed;
      };
      const wrong = make('append_history', 'single-purpose');
      expect(beginWrite(deps, fixture.client, wrong).outcome).toBe('unbound');
      if (status === 'planned' || status === 'active') {
        // A verified directory writes the whole group on its own (M-005-TASK-010),
        // and a revoked device still ends that right.
        const live = make(operation, 'live');
        const revoked = make(operation, 'revoked');
        expect(beginWrite(deps, fixture.client, live).outcome).toBe('applied');
        devices.revoke(fixture.deviceId, clock);
        expect(beginWrite(deps, fixture.client, revoked)).toMatchObject({ outcome: 'unbound', reason: 'device_revoked' });
        expect(historyCount(fixture.projectId)).toBe(2);
        return;
      }
      for (const decision of ['cancelled', 'expired', 'revoked'] as const) {
        const write = make(operation, decision);
        const pending = beginWrite(deps, fixture.client, write);
        if (pending.outcome !== 'confirmation_required') throw Error(pending.outcome);
        if (decision === 'expired') clock += 11_000;
        if (decision === 'revoked') devices.revoke(fixture.deviceId, clock);
        const result = resumeWrite(deps, fixture.client, write, pending.confirmationId,
          decision === 'cancelled' ? 'cancelled' : 'accepted');
        expect(result.outcome).toBe(
          decision === 'cancelled' ? 'cancelled' : decision === 'expired' ? 'authorization_expired' : 'unbound',
        );
        expect(historyCount(fixture.projectId)).toBe(0);
        expect(deps.history.findGroupCommand(fixture.client.tokenId, decision)).toBeUndefined();
      }
    },
  );
});
