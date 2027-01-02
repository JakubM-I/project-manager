import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequestStateCodec, type ServerContext } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintCreateProjectInput, fingerprintMcpCreateProjectInput } from '../projects/create-request.js';
import { fingerprintFieldCommand, readFieldCommand } from '../projects/field-request.js';
import { fingerprintLinkCommand, type LinkCommand } from '../projects/link-request.js';
import { ProjectHistoryRepository } from '../projects/history-repository.js';
import { ProjectRepository } from '../projects/repository.js';
import { ProjectStepRepository } from '../projects/step-repository.js';
import { ATTESTATION_TTL_MS, encodeAttestation, type AttestationPayload } from './attestation.js';
import { OwnerApprovalRepository } from './approvals.js';
import { DirectoryBindingRepository } from './bindings.js';
import { BindingChallengeRepository, type ChallengePurpose } from './challenges.js';
import { beginCreate, readCreateRequest, resumeCreate, type CreateDependencies } from './create.js';
import { CreateConfirmationRepository } from './create-confirmations.js';
import { handleCreateTool, type PendingDecisionState } from './create-tools.js';
import { McpDeviceRepository } from './devices.js';
import { generateDeviceKeyPair } from './local-state.js';
import { projectCardAnswer } from './read.js';
import { McpClientTokenRepository } from './tokens.js';
import {
  beginWrite,
  readWriteRequest,
  resumeWrite,
  type NormalizedWrite,
  type WriteAnswer,
  type WriteDependencies,
} from './write.js';
import { WriteConfirmationRepository } from './write-confirmations.js';
import {
  CHANGE_PROJECT_LINK_TOOL_NAME,
  GET_WRITE_CHALLENGE_TOOL_NAME,
  handleWriteTool,
  type PendingWriteState,
} from './write-tools.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let tokens: McpClientTokenRepository;
let confirmations: WriteConfirmationRepository;
let deps: WriteDependencies;
let createDeps: CreateDependencies;
let clock: number;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-20T12:00:00.000Z');
const DIRECTORY_A = 'a'.repeat(64);
let approvalTokenId = '';
let approvalSeq = 0;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-links-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  tokens = new McpClientTokenRepository(database);
  confirmations = new WriteConfirmationRepository(database);
  clock = NOW + 1000;
  const approvals = new OwnerApprovalRepository(database);
  deps = {
    database,
    projects,
    history: new ProjectHistoryRepository(database),
    steps: new ProjectStepRepository(database),
    tokens,
    devices: new McpDeviceRepository(database, approvals),
    bindings: new DirectoryBindingRepository(database, approvals),
    challenges: new BindingChallengeRepository(database),
    confirmations,
    now: () => clock,
  };
  createDeps = {
    database,
    projects,
    tokens,
    confirmations: new CreateConfirmationRepository(database),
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
  const approvals = new OwnerApprovalRepository(database);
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

function issueClient(name = 'Codex') {
  const issued = tokens.issue(name, NOW);
  return { tokenId: issued.record.id, clientName: issued.record.clientName };
}

function createProject(
  name: string,
  status: 'planned' | 'active' | 'paused' | 'done' = 'active',
  links: readonly { label: string; url: string }[] = [],
): string {
  const outcome = projects.createProject(
    OWNER,
    `create-${name}`,
    'a'.repeat(64),
    { name, status, description: null, currentState: 'Start' },
    NOW,
    { links },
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

function prepareFixture(
  status: 'planned' | 'active' | 'paused' | 'done' = 'active',
  links: readonly { label: string; url: string }[] = [],
): Fixture {
  const projectId = createProject(`Projekt ${status}`, status, links);
  const keys = generateDeviceKeyPair();
  const approvals = new OwnerApprovalRepository(database);
  const devices = new McpDeviceRepository(database, approvals);
  const bindings = new DirectoryBindingRepository(database, approvals);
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
  return {
    projectId,
    directoryId: DIRECTORY_A,
    deviceId: registered.device.id,
    bindingId: established.binding.id,
    client: issueClient(),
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

function issueLinkChallenge(fixture: Fixture): string {
  const challenge = deps.challenges.issue({
    tokenId: fixture.client.tokenId,
    projectId: fixture.projectId,
    purpose: 'change_project_link',
    nowMs: NOW,
  });
  if (challenge === undefined) {
    throw new Error('the challenge was not issued');
  }
  return challenge.challenge;
}

function linkArguments(
  fixture: Fixture,
  key: string,
  command: Omit<LinkCommand, 'expectedVersion'> & {
    readonly expectedVersion: number;
    /** The write mode this call asks for; absent means the bound default. */
    readonly mode?: 'bound' | 'propose';
  },
  options: { readonly attestation?: string } = {},
): Record<string, unknown> {
  return {
    projectId: fixture.projectId,
    idempotencyKey: key,
    action: command.action,
    expectedVersion: command.expectedVersion,
    ...(command.mode !== undefined && { mode: command.mode }),
    ...(command.link !== null && { link: command.link }),
    ...(command.target !== null && { target: command.target }),
    ...(options.attestation !== undefined && { attestation: options.attestation }),
  };
}

function boundLinkWrite(
  fixture: Fixture,
  key: string,
  command: Omit<LinkCommand, 'expectedVersion'> & { readonly expectedVersion: number },
): NormalizedWrite {
  const challenge = issueLinkChallenge(fixture);
  const write = readWriteRequest('change_project_link', {
    ...linkArguments(fixture, key, command),
    attestation: attest(fixture, 'change_project_link', challenge),
  });
  if ('outcome' in write) {
    throw new Error(`the link request was rejected: ${JSON.stringify(write)}`);
  }
  return write;
}

function detailsVersion(projectId: string): number {
  return projects.findCard(projectId)?.versions.details.version ?? -1;
}

describe('MCP link command', () => {
  it('adds a link on its own in a verified planned project without a form', () => {
    const fixture = prepareFixture('planned');
    const write = boundLinkWrite(fixture, 'add-1', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
      target: null,
    });

    const answer = beginWrite(deps, fixture.client, write);
    expect(answer.outcome).toBe('applied');
    if (answer.outcome !== 'applied') {
      return;
    }
    expect(answer.effect).toMatchObject({
      field: 'details',
      action: 'add',
      links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }],
      version: { version: 1, updatedBy: fixture.client.tokenId, updatedByType: 'agent', updatedByName: 'Codex' },
    });
    expect(answer.currentCard.details.links).toEqual([
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    expect(answer.currentCard.versions.details).toBe(1);
    // The section text is untouched and the change is the shared activity change.
    expect(projects.findCard(fixture.projectId)?.details.text).toBeNull();
    expect(projects.listProjects()[0]?.lastChange).toMatchObject({
      kind: 'field',
      field: 'details',
      author: { type: 'agent', id: fixture.client.tokenId, name: 'Codex' },
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 0,
    });
  });

  it('keeps the section text and the other links, in order, on add, update and remove', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
      { label: 'Dokumentacja', url: 'https://example.com/docs' },
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    // The owner writes the section text, so the link commands must keep it.
    const text = readFieldCommand('details', {
      value: {
        text: 'Tekst sekcji',
        links: [
          { label: 'Repozytorium', url: 'https://github.com/a/b' },
          { label: 'Dokumentacja', url: 'https://example.com/docs' },
          { label: 'Repozytorium', url: 'https://github.com/a/b' },
        ],
      },
      expectedVersion: 0,
    });
    if (text === undefined) {
      throw new Error('the section text was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'owner-details-text',
      fingerprintFieldCommand(fixture.projectId, text),
      fixture.projectId,
      text,
      NOW + 500,
    );

    const add = boundLinkWrite(fixture, 'add-2', {
      action: 'add',
      expectedVersion: 1,
      link: { label: 'Zadania', url: 'https://example.com/tasks' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, add).outcome).toBe('applied');

    // An update of the third element (a duplicate address) needs the owner form.
    const update = boundLinkWrite(fixture, 'update-1', {
      action: 'update',
      expectedVersion: 2,
      target: { position: 2, label: 'Repozytorium', url: 'https://github.com/a/b' },
      link: { label: 'Stare repozytorium', url: 'https://github.com/a/old' },
    });
    const pendingUpdate = beginWrite(deps, fixture.client, update);
    expect(pendingUpdate.outcome).toBe('confirmation_required');
    if (pendingUpdate.outcome !== 'confirmation_required') {
      return;
    }
    expect(pendingUpdate.form).toMatchObject({
      operation: 'change_project_link',
      linkAction: 'update',
      linkTarget: { position: 2, label: 'Repozytorium', url: 'https://github.com/a/b' },
      currentValue: { position: 2, label: 'Repozytorium', url: 'https://github.com/a/b' },
      proposedValue: { label: 'Stare repozytorium', url: 'https://github.com/a/old' },
      expectedVersion: 2,
    });
    expect(resumeWrite(deps, fixture.client, update, pendingUpdate.confirmationId, 'accepted').outcome).toBe(
      'applied',
    );

    const remove = boundLinkWrite(fixture, 'remove-1', {
      action: 'remove',
      expectedVersion: 3,
      link: null,
      target: { position: 1, label: 'Dokumentacja', url: 'https://example.com/docs' },
    });
    const pendingRemove = beginWrite(deps, fixture.client, remove);
    if (pendingRemove.outcome !== 'confirmation_required') {
      throw new Error('the removal did not ask for a form');
    }
    expect(pendingRemove.form).toMatchObject({
      linkAction: 'remove',
      currentValue: { position: 1, label: 'Dokumentacja', url: 'https://example.com/docs' },
      proposedValue: null,
    });
    expect(resumeWrite(deps, fixture.client, remove, pendingRemove.confirmationId, 'accepted').outcome).toBe(
      'applied',
    );

    const card = projects.findCard(fixture.projectId);
    expect(card?.details).toEqual({
      text: 'Tekst sekcji',
      links: [
        { label: 'Repozytorium', url: 'https://github.com/a/b' },
        { label: 'Stare repozytorium', url: 'https://github.com/a/old' },
        { label: 'Zadania', url: 'https://example.com/tasks' },
      ],
      technologies: [],
    });
    expect(card?.versions.details.version).toBe(4);
    expect(card?.versions.details.updatedByType).toBe('agent');
    // The panel keeps showing the same text and links it stores.
    expect(projectCardAnswer(card as NonNullable<typeof card>).details).toEqual(card?.details);
  });

  it('always requires the owner form for an update or a removal, even in a verified active project', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    for (const [key, command] of [
      [
        'needs-form-update',
        {
          action: 'update' as const,
          expectedVersion: 0,
          target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
          link: { label: 'Nowe', url: 'https://example.com/new' },
        },
      ],
      [
        'needs-form-remove',
        {
          action: 'remove' as const,
          expectedVersion: 0,
          target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
          link: null,
        },
      ],
    ] as const) {
      const write = boundLinkWrite(fixture, key, command);
      const pending = beginWrite(deps, fixture.client, write);
      expect(pending.outcome).toBe('confirmation_required');
      expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
        { label: 'Repozytorium', url: 'https://github.com/a/b' },
      ]);
    }
  });

  it('requires the form for an addition to a paused or done project', () => {
    for (const status of ['paused', 'done'] as const) {
      const fixture = prepareFixture(status);
      const write = boundLinkWrite(fixture, `add-${status}`, {
        action: 'add',
        expectedVersion: 0,
        link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
        target: null,
      });
      const pending = beginWrite(deps, fixture.client, write);
      expect(pending.outcome).toBe('confirmation_required');
      expect(projects.findCard(fixture.projectId)?.details.links).toEqual([]);
      if (pending.outcome !== 'confirmation_required') {
        return;
      }
      expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'declined').outcome).toBe('declined');
      expect(projects.findCard(fixture.projectId)?.details.links).toEqual([]);
    }
  });

  it('refuses an unbound automatic addition and requires the form in propose mode', () => {
    const projectId = createProject('Bez powiązania', 'active');
    const client = issueClient('Cursor');
    const unbound = readWriteRequest('change_project_link', {
      projectId,
      idempotencyKey: 'add-unbound',
      mode: 'bound',
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
    });
    if ('outcome' in unbound) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, client, unbound)).toMatchObject({ outcome: 'unbound', reason: 'no_credential' });
    expect(projects.findCard(projectId)?.details.links).toEqual([]);

    const proposed = readWriteRequest('change_project_link', {
      projectId,
      idempotencyKey: 'add-proposed',
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
      mode: 'propose',
    });
    if ('outcome' in proposed) {
      throw new Error('the request was rejected');
    }
    const pending = beginWrite(deps, client, proposed);
    expect(pending.outcome).toBe('confirmation_required');
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    expect(pending.form.mode).toBe('propose');
    expect(pending.form.linkAction).toBe('add');
    expect(resumeWrite(deps, client, proposed, pending.confirmationId, 'accepted').outcome).toBe('applied');
    expect(projects.findCard(projectId)?.details.links).toEqual([
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_directory_binding').get()).toEqual({
      count: 0,
    });
  });

  it('reports the exact pair already present without writing or bumping the version', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    const write = boundLinkWrite(fixture, 'add-present', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
      target: null,
    });
    const answer = beginWrite(deps, fixture.client, write);
    expect(answer).toMatchObject({
      outcome: 'already_present',
      links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }],
    });
    expect(detailsVersion(fixture.projectId)).toBe(0);
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 0,
    });

    // The same address under another label is not a second link: it is a
    // conflict that names the stored element, so the agent must ask the owner
    // instead of relabelling it on its own.
    const relabelled = boundLinkWrite(fixture, 'add-relabelled', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'GitHub', url: 'https://github.com/a/b' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, relabelled)).toMatchObject({
      outcome: 'url_conflict',
      links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }],
      conflicts: [{ position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' }],
    });
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    expect(detailsVersion(fixture.projectId)).toBe(0);
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 0,
    });

    // Another address is appended as the agent's own work.
    const other = boundLinkWrite(fixture, 'add-other', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Dokumentacja', url: 'https://example.com/docs' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, other).outcome).toBe('applied');
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
      { label: 'Dokumentacja', url: 'https://example.com/docs' },
    ]);
  });

  it('lets the owner point at the stored element when an address conflicts', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const relabelled = boundLinkWrite(fixture, 'conflict-then-update', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'New label', url: 'https://example.com/repo' },
      target: null,
    });
    const conflict = beginWrite(deps, fixture.client, relabelled);
    expect(conflict).toMatchObject({
      outcome: 'url_conflict',
      conflicts: [{ position: 0, label: 'Repository', url: 'https://example.com/repo' }],
    });
    expect(detailsVersion(fixture.projectId)).toBe(0);

    // The owner then decides on a real change of the stored element, which is
    // the form the contract requires for an update.
    const update = boundLinkWrite(fixture, 'conflict-owner-update', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
      link: { label: 'New label', url: 'https://example.com/repo' },
    });
    const pending = beginWrite(deps, fixture.client, update);
    expect(pending.outcome).toBe('confirmation_required');
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    expect(resumeWrite(deps, fixture.client, update, pending.confirmationId, 'accepted').outcome).toBe(
      'applied',
    );
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
      { label: 'New label', url: 'https://example.com/repo' },
    ]);
    expect(detailsVersion(fixture.projectId)).toBe(1);
  });

  it('answers a conflicting address in propose mode and on a paused card too', () => {
    for (const [status, mode] of [
      ['active', 'propose'],
      ['paused', 'bound'],
      ['done', 'propose'],
    ] as const) {
      const fixture = prepareFixture(status, [
        { label: 'Repository', url: 'https://example.com/repo' },
      ]);
      const relabelled =
        mode === 'bound'
          ? boundLinkWrite(fixture, `conflict-${status}`, {
              action: 'add',
              expectedVersion: 0,
              link: { label: 'New label', url: 'https://example.com/repo' },
              target: null,
            })
          : (() => {
              const parsed = readWriteRequest('change_project_link', {
                ...linkArguments(fixture, `conflict-${status}`, {
                  action: 'add',
                  expectedVersion: 0,
                  link: { label: 'New label', url: 'https://example.com/repo' },
                  target: null,
                }),
                mode: 'propose',
              });
              if ('outcome' in parsed) {
                throw new Error('the request was rejected');
              }
              return parsed;
            })();
      expect(beginWrite(deps, fixture.client, relabelled)).toMatchObject({
        outcome: 'url_conflict',
        conflicts: [{ position: 0, label: 'Repository', url: 'https://example.com/repo' }],
      });
      expect(detailsVersion(fixture.projectId)).toBe(0);
      expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
    }
  });

  it('answers a stale details version before a duplicate, a conflict or a mismatched target', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    // The owner writes only the section text, so the version moves to 1 while the
    // list is unchanged.
    const text = readFieldCommand('details', {
      value: {
        text: 'Owner text',
        links: [{ label: 'Repository', url: 'https://example.com/repo' }],
      },
      expectedVersion: 0,
    });
    if (text === undefined) {
      throw new Error('the owner edit was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'owner-text-only',
      fingerprintFieldCommand(fixture.projectId, text),
      fixture.projectId,
      text,
      NOW + 500,
    );

    // Every link answer that a stale request could reach must be a version
    // conflict with the current full section, not a no-op or a mismatch.
    const cases = [
      {
        key: 'stale-duplicate',
        command: {
          action: 'add' as const,
          expectedVersion: 0,
          link: { label: 'Repository', url: 'https://example.com/repo' },
          target: null,
        },
      },
      {
        key: 'stale-conflict',
        command: {
          action: 'add' as const,
          expectedVersion: 0,
          link: { label: 'New label', url: 'https://example.com/repo' },
          target: null,
        },
      },
      {
        key: 'stale-target',
        command: {
          action: 'remove' as const,
          expectedVersion: 0,
          link: null,
          target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
        },
      },
      {
        key: 'stale-past-end',
        command: {
          action: 'update' as const,
          expectedVersion: 0,
          link: { label: 'Other', url: 'https://example.com/other' },
          target: { position: 9, label: 'Repository', url: 'https://example.com/repo' },
        },
      },
    ];

    for (const entry of cases) {
      const write = boundLinkWrite(fixture, entry.key, entry.command);
      const answer = beginWrite(deps, fixture.client, write);
      expect(answer).toMatchObject({
        outcome: 'version_conflict',
        current: {
          value: {
            text: 'Owner text',
            links: [{ label: 'Repository', url: 'https://example.com/repo' }],
            technologies: [],
          },
          version: { version: 1, updatedBy: OWNER, updatedByType: 'owner' },
        },
      });
      expect(detailsVersion(fixture.projectId)).toBe(1);
    }
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
    // A stale request never opens a form or writes a command.
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 0,
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 1,
    });
  });

  it('answers a stale version in propose mode as well', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const text = readFieldCommand('details', {
      value: {
        text: 'Owner text',
        links: [{ label: 'Repository', url: 'https://example.com/repo' }],
      },
      expectedVersion: 0,
    });
    if (text === undefined) {
      throw new Error('the owner edit was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'owner-text-only-propose',
      fingerprintFieldCommand(fixture.projectId, text),
      fixture.projectId,
      text,
      NOW + 500,
    );

    const proposed = readWriteRequest('change_project_link', {
      ...linkArguments(fixture, 'stale-propose', {
        action: 'add',
        expectedVersion: 0,
        link: { label: 'New label', url: 'https://example.com/repo' },
        target: null,
      }),
      mode: 'propose',
    });
    if ('outcome' in proposed) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, proposed)).toMatchObject({
      outcome: 'version_conflict',
      current: { version: { version: 1 } },
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 0,
    });
  });

  it('keeps a replayed command valid after the card changed later', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const write = boundLinkWrite(fixture, 'replay-after-change', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Docs', url: 'https://example.com/docs' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, write).outcome).toBe('applied');

    // The owner edits the section afterwards; the identical retry still answers
    // its stored effect instead of being refused as stale.
    const edit = readFieldCommand('details', {
      value: {
        text: 'Later owner text',
        links: [{ label: 'Only', url: 'https://example.com/only' }],
      },
      expectedVersion: 1,
    });
    if (edit === undefined) {
      throw new Error('the owner edit was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'owner-after-link',
      fingerprintFieldCommand(fixture.projectId, edit),
      fixture.projectId,
      edit,
      NOW + 900,
    );

    const replay = beginWrite(deps, fixture.client, write);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      return;
    }
    expect(replay.effect).toMatchObject({
      field: 'details',
      action: 'add',
      value: {
        text: null,
        links: [
          { label: 'Repository', url: 'https://example.com/repo' },
          { label: 'Docs', url: 'https://example.com/docs' },
        ],
        technologies: [],
      },
      version: { version: 1 },
    });
    // The card beside the effect is the fresh read of the later edit.
    expect(replay.currentCard.details).toEqual({
      text: 'Later owner text',
      links: [{ label: 'Only', url: 'https://example.com/only' }],
      technologies: [],
    });
    expect(replay.currentCard.versions.details).toBe(2);
    expect(detailsVersion(fixture.projectId)).toBe(2);
  });

  it('reports a target that no longer holds that exact pair, without writing or opening a form', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    // A removal that names another label at the same position, and one that names
    // a position past the end, are the same distinguishable answer. Neither asks
    // the owner to decide a change the list cannot answer.
    for (const [key, target] of [
      ['remove-wrong-label', { position: 0, label: 'Inna', url: 'https://github.com/a/b' }],
      ['remove-past-end', { position: 4, label: 'Repozytorium', url: 'https://github.com/a/b' }],
    ] as const) {
      const write = boundLinkWrite(fixture, key, {
        action: 'remove',
        expectedVersion: 0,
        link: null,
        target,
      });
      expect(beginWrite(deps, fixture.client, write)).toMatchObject({
        outcome: 'target_mismatch',
        links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }],
      });
      expect(detailsVersion(fixture.projectId)).toBe(0);
      expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
    }
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 0,
    });
  });

  it('reports a stale details version with the current section', () => {
    const fixture = prepareFixture('active');
    const first = boundLinkWrite(fixture, 'add-first', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, first).outcome).toBe('applied');

    // A second addition that still presents version 0 is stale: the owner wrote
    // the section between the read and this command.
    const stale = boundLinkWrite(fixture, 'add-stale', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Dokumentacja', url: 'https://example.com/docs' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, stale)).toMatchObject({
      outcome: 'version_conflict',
      current: {
        value: { text: null, links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }] },
        version: { version: 1 },
      },
    });
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
  });

  it('replays the same key and refuses a changed command under it', () => {
    const fixture = prepareFixture('active');
    const write = boundLinkWrite(fixture, 'add-replay', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, write).outcome).toBe('applied');
    const replay = beginWrite(deps, fixture.client, write);
    expect(replay.outcome).toBe('replayed');
    expect(detailsVersion(fixture.projectId)).toBe(1);
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);

    const changed = readWriteRequest('change_project_link', {
      projectId: fixture.projectId,
      idempotencyKey: 'add-replay',
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Dokumentacja', url: 'https://example.com/docs' },
      attestation: write.attestation,
    });
    if ('outcome' in changed) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, changed).outcome).toBe('idempotency_conflict');
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
  });

  it('refuses an attestation for another purpose and another directory', () => {
    const fixture = prepareFixture('active');
    const wrongPurpose = deps.challenges.issue({
      tokenId: fixture.client.tokenId,
      projectId: fixture.projectId,
      purpose: 'append_history',
      nowMs: NOW,
    });
    if (wrongPurpose === undefined) {
      throw new Error('the challenge was not issued');
    }
    const wrong = readWriteRequest('change_project_link', {
      ...linkArguments(
        fixture,
        'add-wrong-purpose',
        {
          action: 'add',
          expectedVersion: 0,
          link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
          target: null,
        },
      ),
      attestation: attest(fixture, 'append_history', wrongPurpose.challenge),
    });
    if ('outcome' in wrong) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, wrong)).toMatchObject({
      outcome: 'unbound',
      reason: 'context_mismatch',
    });
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([]);
  });

  it('refuses a revoked token and keeps the stored author after the revoke', () => {
    const fixture = prepareFixture('active');
    const write = boundLinkWrite(fixture, 'add-revoked', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Repozytorium', url: 'https://github.com/a/b' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, write).outcome).toBe('applied');
    tokens.revoke(fixture.client.tokenId, clock);
    const second = readWriteRequest('change_project_link', {
      projectId: fixture.projectId,
      idempotencyKey: 'add-after-revoke',
      action: 'add',
      expectedVersion: 1,
      link: { label: 'Dokumentacja', url: 'https://example.com/docs' },
      mode: 'propose',
    });
    if ('outcome' in second) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, second).outcome).toBe('unauthorized');
    expect(projects.findCard(fixture.projectId)?.versions.details.updatedByName).toBe('Codex');
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
  });

  it('rolls the list back when the write fails inside its transaction', () => {
    const fixture = prepareFixture('paused', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    // An update rewrites the list, so the forced failure hits the link write.
    const write = boundLinkWrite(fixture, 'add-failing', {
      action: 'update',
      expectedVersion: 0,
      link: { label: 'Nowe repozytorium', url: 'https://github.com/a/new' },
      target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
    });
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the paused update did not ask for a form');
    }
    database.exec(
      `CREATE TRIGGER fail_link_insert BEFORE INSERT ON project_link
       BEGIN SELECT RAISE(ABORT, 'forced failure'); END;`,
    );
    const answer = resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted');
    expect(answer.outcome).toBe('unavailable');
    // The update and the version bump rolled back together with the register row.
    expect(detailsVersion(fixture.projectId)).toBe(0);
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 0,
    });
  });
});

describe('MCP link replay effect', () => {
  /**
   * One accepted command, then a later owner edit of the same section.
   *
   * The replay must answer exactly the effect the first success answered — the
   * whole stored section, its version, its author and its action — while the
   * card beside it shows the later edit.
   */
  function replayAfterOwnerEdit(options: {
    readonly status: 'active' | 'paused';
    readonly initialLinks: readonly { label: string; url: string }[];
    readonly command: {
      readonly action: 'add' | 'update' | 'remove';
      readonly link: { label: string; url: string } | null;
      readonly target: { position: number; label: string; url: string } | null;
    };
  }): { first: Record<string, unknown>; replay: Record<string, unknown> } {
    const fixture = prepareFixture(options.status, options.initialLinks);
    const key = `replay-${options.command.action}`;
    const write = boundLinkWrite(fixture, key, { ...options.command, expectedVersion: 0 });

    const started = beginWrite(deps, fixture.client, write);
    let first: WriteAnswer;
    if (started.outcome === 'confirmation_required') {
      first = resumeWrite(deps, fixture.client, write, started.confirmationId, 'accepted');
    } else {
      first = started;
    }
    expect(first.outcome).toBe('applied');
    if (first.outcome !== 'applied') {
      throw new Error('the first write was not applied');
    }
    const firstEffect = JSON.parse(JSON.stringify(first.effect)) as Record<string, unknown>;

    // The owner writes the whole section afterwards, including its text.
    const edit = readFieldCommand('details', {
      value: {
        text: 'Later owner text',
        links: [{ label: 'Only', url: 'https://example.com/only' }],
      },
      expectedVersion: detailsVersion(fixture.projectId),
    });
    if (edit === undefined) {
      throw new Error('the owner edit was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      `owner-after-${key}`,
      fingerprintFieldCommand(fixture.projectId, edit),
      fixture.projectId,
      edit,
      clock,
    );

    const replay = beginWrite(deps, fixture.client, write);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      throw new Error('the replay was not answered from the register');
    }
    // The first effect and the replay are the same document, whatever the card
    // holds now; the fresh card is the separate, current read.
    expect(JSON.parse(JSON.stringify(replay.effect))).toEqual(firstEffect);
    expect(replay.currentCard.details).toEqual({
      text: 'Later owner text',
      links: [{ label: 'Only', url: 'https://example.com/only' }],
      technologies: [],
    });
    expect(replay.currentCard.versions.details).toBe(detailsVersion(fixture.projectId));
    expect(detailsVersion(fixture.projectId)).toBe(2);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 2,
    });
    return { first: firstEffect, replay: replay.effect as Record<string, unknown> };
  }

  it('answers the whole stored section on a replayed addition', () => {
    const { first } = replayAfterOwnerEdit({
      status: 'active',
      initialLinks: [{ label: 'Repository', url: 'https://example.com/repo' }],
      command: {
        action: 'add',
        link: { label: 'Docs', url: 'https://example.com/docs' },
        target: null,
      },
    });
    expect(first).toMatchObject({
      field: 'details',
      action: 'add',
      value: {
        text: null,
        links: [
          { label: 'Repository', url: 'https://example.com/repo' },
          { label: 'Docs', url: 'https://example.com/docs' },
        ],
        technologies: [],
      },
      version: { version: 1, updatedByType: 'agent', updatedByName: 'Codex' },
    });
  });

  it('answers the whole stored section on a replayed change', () => {
    const { first } = replayAfterOwnerEdit({
      status: 'paused',
      initialLinks: [{ label: 'Repository', url: 'https://example.com/repo' }],
      command: {
        action: 'update',
        link: { label: 'Renamed', url: 'https://example.com/repo' },
        target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
      },
    });
    expect(first).toMatchObject({
      field: 'details',
      action: 'update',
      value: {
        text: null,
        links: [{ label: 'Renamed', url: 'https://example.com/repo' }],
        technologies: [],
      },
      version: { version: 1 },
    });
  });

  it('answers the whole stored section on a replayed removal', () => {
    const { first } = replayAfterOwnerEdit({
      status: 'paused',
      initialLinks: [
        { label: 'Repository', url: 'https://example.com/repo' },
        { label: 'Docs', url: 'https://example.com/docs' },
      ],
      command: {
        action: 'remove',
        link: null,
        target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
      },
    });
    expect(first).toMatchObject({
      field: 'details',
      action: 'remove',
      value: {
        text: null,
        links: [{ label: 'Docs', url: 'https://example.com/docs' }],
        technologies: [],
      },
      version: { version: 1 },
    });
  });

  it('refuses a different command under the same key after the first effect', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const write = boundLinkWrite(fixture, 'replay-conflict-key', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Docs', url: 'https://example.com/docs' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, write).outcome).toBe('applied');

    const changed = readWriteRequest('change_project_link', {
      ...linkArguments(fixture, 'replay-conflict-key', {
        action: 'add',
        expectedVersion: 0,
        link: { label: 'Other', url: 'https://example.com/other' },
        target: null,
      }),
      attestation: write.attestation,
    });
    if ('outcome' in changed) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, changed).outcome).toBe('idempotency_conflict');
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(2);
  });

  it('answers an unreadable stored result as a failure instead of a success', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const write = boundLinkWrite(fixture, 'replay-corrupt', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Docs', url: 'https://example.com/docs' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, write).outcome).toBe('applied');

    // A register row whose value is not a section can never answer a success.
    database
      .prepare(
        `UPDATE project_field_command
         SET result_snapshot = ?
         WHERE operation = 'change_project_link' AND idempotency_key = 'replay-corrupt'`,
      )
      .run(JSON.stringify({ projectId: fixture.projectId, field: 'details', value: 'brak', version: { version: 1 } }));

    const replay = beginWrite(deps, fixture.client, write);
    expect(replay).toMatchObject({ outcome: 'unavailable' });
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(2);
    expect(detailsVersion(fixture.projectId)).toBe(1);
  });
});

describe('DL-041 correction scenarios', () => {
  it('R1-A: a verified agent cannot add an existing address under a new label', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const write = boundLinkWrite(fixture, 'dl041-a', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'New label', url: 'https://example.com/repo' },
      target: null,
    });
    const answer = beginWrite(deps, fixture.client, write);
    expect(answer.outcome).toBe('url_conflict');
    if (answer.outcome !== 'url_conflict') {
      return;
    }
    // The explanation names the one stored element and nothing was written.
    expect(answer.conflicts).toEqual([
      { position: 0, label: 'Repository', url: 'https://example.com/repo' },
    ]);
    expect(answer.detail).toContain('already stored under another label');
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    expect(detailsVersion(fixture.projectId)).toBe(0);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 0,
    });
  });

  it('R1-B: a stale version is answered as a version conflict, not a no-op', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    // Only the text changes, so the list still holds the same pair at version 1.
    const text = readFieldCommand('details', {
      value: {
        text: 'Owner text',
        links: [{ label: 'Repository', url: 'https://example.com/repo' }],
      },
      expectedVersion: 0,
    });
    if (text === undefined) {
      throw new Error('the owner edit was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'dl041-b-text',
      fingerprintFieldCommand(fixture.projectId, text),
      fixture.projectId,
      text,
      NOW + 500,
    );

    const write = boundLinkWrite(fixture, 'dl041-b', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Repository', url: 'https://example.com/repo' },
      target: null,
    });
    const answer = beginWrite(deps, fixture.client, write);
    expect(answer).toMatchObject({
      outcome: 'version_conflict',
      current: {
        value: {
          text: 'Owner text',
          links: [{ label: 'Repository', url: 'https://example.com/repo' }],
          technologies: [],
        },
        version: { version: 1, updatedBy: OWNER },
      },
    });
    expect(detailsVersion(fixture.projectId)).toBe(1);
  });

  it('R1-C: a replay answers the whole original effect after a later owner edit', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const write = boundLinkWrite(fixture, 'dl041-c', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Docs', url: 'https://example.com/docs' },
      target: null,
    });
    const first = beginWrite(deps, fixture.client, write);
    expect(first.outcome).toBe('applied');
    if (first.outcome !== 'applied') {
      return;
    }
    expect(first.effect).toMatchObject({
      field: 'details',
      action: 'add',
      value: {
        text: null,
        links: [
          { label: 'Repository', url: 'https://example.com/repo' },
          { label: 'Docs', url: 'https://example.com/docs' },
        ],
        technologies: [],
      },
      version: { version: 1 },
    });
    const firstEffect = JSON.parse(JSON.stringify(first.effect)) as unknown;

    const edit = readFieldCommand('details', {
      value: {
        text: 'Later owner text',
        links: [{ label: 'Only', url: 'https://example.com/only' }],
      },
      expectedVersion: 1,
    });
    if (edit === undefined) {
      throw new Error('the owner edit was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'dl041-c-text',
      fingerprintFieldCommand(fixture.projectId, edit),
      fixture.projectId,
      edit,
      NOW + 500,
    );

    const replay = beginWrite(deps, fixture.client, write);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      return;
    }
    expect(JSON.parse(JSON.stringify(replay.effect))).toEqual(firstEffect);
    expect(replay.currentCard.details).toEqual({
      text: 'Later owner text',
      links: [{ label: 'Only', url: 'https://example.com/only' }],
      technologies: [],
    });
    expect(detailsVersion(fixture.projectId)).toBe(2);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 2,
    });
  });
});

describe('DL-043 correction scenarios', () => {
  const codec = createRequestStateCodec<PendingWriteState>({
    key: Buffer.alloc(32, 19),
    ttlSeconds: 600,
    bind: () => '',
  });

  function contextWith(inputResponses: Record<string, unknown>): ServerContext {
    return {
      sessionId: 'session-1',
      mcpReq: {
        id: 1,
        method: 'tools/call',
        signal: new AbortController().signal,
        requestState: <T,>() => undefined as T | undefined,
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

  /**
   * The exact R3-A acceptance case: an active card with two links the owner
   * stored by hand, both holding the same address, at version 0.
   */
  function repeatedFixture(status: 'active' | 'paused' = 'active'): Fixture {
    return prepareFixture(status, [
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Secondary', url: 'https://example.com/repo' },
    ]);
  }

  it('offers the exact old and new element when relabelling the second occurrence', () => {
    const fixture = repeatedFixture();
    const write = boundLinkWrite(fixture, 'dl043-form', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
    });
    const pending = beginWrite(deps, fixture.client, write);
    expect(pending.outcome).toBe('confirmation_required');
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    // The form names exactly the stored element and exactly the new one.
    expect(pending.form).toMatchObject({
      operation: 'change_project_link',
      linkAction: 'update',
      linkTarget: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      currentValue: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      proposedValue: { label: 'Renamed secondary', url: 'https://example.com/repo' },
      expectedVersion: 0,
    });
    expect(pending.form.linkList).toEqual([
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Secondary', url: 'https://example.com/repo' },
    ]);
    // Nothing was written while the decision is pending.
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(2);
    expect(detailsVersion(fixture.projectId)).toBe(0);
  });

  it('shows the exact position and both pairs on the relabel form', async () => {
    const fixture = repeatedFixture();
    const rawArguments = linkArguments(fixture, 'dl043-message', {
      mode: 'propose',
      action: 'update',
      expectedVersion: 0,
      target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
    });
    const started = (await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    })) as { inputRequests?: Record<string, { params?: { message?: string } }> };
    const message = started.inputRequests?.['confirmProjectWrite']?.params?.message ?? '';
    expect(message).toContain('Zmień link');
    expect(message).toContain('„Secondary” — https://example.com/repo, pozycja 1');
    expect(message).toContain('„Renamed secondary” — https://example.com/repo');
    expect(message).toContain('Pozostałe linki: 2');
    expect(message).toContain('Technologie, tekst szczegółów i inne linki pozostają bez zmian');
    expect(message).toContain(fixture.projectId);
    expect(message).toContain('Zatwierdzam zapis');
  });

  it('keeps both links and version 0 when the owner declines the relabel', () => {
    const fixture = repeatedFixture();
    const write = boundLinkWrite(fixture, 'dl043-decline', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
    });
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the relabel did not ask for a form');
    }
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'declined').outcome).toBe(
      'declined',
    );
    expect(projects.findCard(fixture.projectId)?.details).toEqual({
      text: null,
      links: [
        { label: 'Primary', url: 'https://example.com/repo' },
        { label: 'Secondary', url: 'https://example.com/repo' },
      ],
      technologies: [],
    });
    expect(detailsVersion(fixture.projectId)).toBe(0);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 0,
    });
  });

  it('writes only the second label and one version on an accepted relabel', () => {
    const fixture = repeatedFixture();
    const write = boundLinkWrite(fixture, 'dl043-accept', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
    });
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the relabel did not ask for a form');
    }
    const applied = resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted');
    expect(applied.outcome).toBe('applied');
    if (applied.outcome !== 'applied') {
      return;
    }

    const card = projects.findCard(fixture.projectId);
    expect(card?.details).toEqual({
      text: null,
      links: [
        { label: 'Primary', url: 'https://example.com/repo' },
        { label: 'Renamed secondary', url: 'https://example.com/repo' },
      ],
      technologies: [],
    });
    expect(card?.versions.details.version).toBe(1);
    // The effect is the section the command stored, with the same address twice.
    expect(applied.effect).toMatchObject({
      field: 'details',
      action: 'update',
      value: {
        text: null,
        links: [
          { label: 'Primary', url: 'https://example.com/repo' },
          { label: 'Renamed secondary', url: 'https://example.com/repo' },
        ],
        technologies: [],
      },
      version: { version: 1, updatedByType: 'agent', updatedByName: 'Codex' },
    });
    // The rest of the card is untouched.
    expect(card?.status).toBe('active');
    expect(card?.name).toBe('Projekt active');
    expect(card?.currentState).toBe('Start');
  });

  it('answers the original effect on a replay without bumping the version again', () => {
    const fixture = repeatedFixture();
    const write = boundLinkWrite(fixture, 'dl043-replay', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
    });
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the relabel did not ask for a form');
    }
    const first = resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted');
    expect(first.outcome).toBe('applied');
    if (first.outcome !== 'applied') {
      return;
    }

    const replay = beginWrite(deps, fixture.client, write);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      return;
    }
    expect(replay.effect).toEqual(first.effect);
    expect(detailsVersion(fixture.projectId)).toBe(1);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 1,
    });
  });

  it('offers the same relabel in propose mode and on a paused card', () => {
    for (const [status, key] of [
      ['active', 'dl043-propose'],
      ['paused', 'dl043-paused'],
    ] as const) {
      const fixture = repeatedFixture(status);
      const mode = status === 'active' ? 'propose' : 'bound';
      const write =
        mode === 'bound'
          ? boundLinkWrite(fixture, key, {
              action: 'update',
              expectedVersion: 0,
              target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
              link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
            })
          : (() => {
              const parsed = readWriteRequest('change_project_link', {
                ...linkArguments(fixture, key, {
                  action: 'update',
                  expectedVersion: 0,
                  target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
                  link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
                }),
                mode: 'propose',
              });
              if ('outcome' in parsed) {
                throw new Error('the request was rejected');
              }
              return parsed;
            })();

      const pending = beginWrite(deps, fixture.client, write);
      expect(pending.outcome).toBe('confirmation_required');
      if (pending.outcome !== 'confirmation_required') {
        return;
      }
      expect(pending.form.mode).toBe(mode);
      expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted').outcome).toBe(
        'applied',
      );
      expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
        { label: 'Primary', url: 'https://example.com/repo' },
        { label: 'Renamed secondary', url: 'https://example.com/repo' },
      ]);
      expect(detailsVersion(fixture.projectId)).toBe(1);
    }
  });

  it('applies the relabel for an equivalent normalized address and a longer old list', () => {
    const fixture = prepareFixture('active', [
      { label: 'A', url: 'https://example.com/repo' },
      { label: 'B', url: 'https://example.com/other' },
      { label: 'C', url: 'https://example.com/repo' },
    ]);
    // The shared reader normalizes the proposal before it reaches the command, so
    // an equivalent spelling of the element's own address is still its own.
    const write = boundLinkWrite(fixture, 'dl043-normalized', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 2, label: 'C', url: 'https://example.com/repo' },
      link: { label: 'C renamed', url: 'HTTPS://Example.com/repo/../repo' },
    });
    const pending = beginWrite(deps, fixture.client, write);
    expect(pending.outcome).toBe('confirmation_required');
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    expect(pending.form.proposedValue).toEqual({ label: 'C renamed', url: 'https://example.com/repo' });
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted').outcome).toBe(
      'applied',
    );
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
      { label: 'A', url: 'https://example.com/repo' },
      { label: 'B', url: 'https://example.com/other' },
      { label: 'C renamed', url: 'https://example.com/repo' },
    ]);
  });

  it('still refuses a change onto another element address and a new duplicate', () => {
    const fixture = prepareFixture('active', [
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Docs', url: 'https://example.com/docs' },
    ]);
    // Moving the first element onto the second element's address stays blocked.
    const move = boundLinkWrite(fixture, 'dl043-move', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 0, label: 'Primary', url: 'https://example.com/repo' },
      link: { label: 'Docs copy', url: 'https://example.com/docs' },
    });
    expect(beginWrite(deps, fixture.client, move)).toMatchObject({
      outcome: 'url_conflict',
      conflicts: [{ position: 1, label: 'Docs', url: 'https://example.com/docs' }],
    });
    // Adding the same address under another label stays blocked too.
    const duplicate = boundLinkWrite(fixture, 'dl043-add', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Third', url: 'https://example.com/repo' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, duplicate)).toMatchObject({
      outcome: 'url_conflict',
      conflicts: [{ position: 0, label: 'Primary', url: 'https://example.com/repo' }],
    });
    expect(detailsVersion(fixture.projectId)).toBe(0);
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(2);
  });

  it('still removes one occurrence and keeps the other', () => {
    const fixture = repeatedFixture();
    const write = boundLinkWrite(fixture, 'dl043-remove', {
      action: 'remove',
      expectedVersion: 0,
      link: null,
      target: { position: 0, label: 'Primary', url: 'https://example.com/repo' },
    });
    const pending = beginWrite(deps, fixture.client, write);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the removal did not ask for a form');
    }
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'accepted').outcome).toBe(
      'applied',
    );
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
      { label: 'Secondary', url: 'https://example.com/repo' },
    ]);
    expect(detailsVersion(fixture.projectId)).toBe(1);
  });
});

describe('DL-045 correction scenarios', () => {
  /**
   * The exact R4-A acceptance case: one link, version 0, an update whose new
   * pair is the stored element's own pair.
   */
  function unchangedWrite(fixture: Fixture, key: string): NormalizedWrite {
    return boundLinkWrite(fixture, key, {
      action: 'update',
      expectedVersion: 0,
      target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
      link: { label: 'Repository', url: 'https://example.com/repo' },
    });
  }

  it('answers an unchanged pair as already_present without a form or a write', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const answer = beginWrite(deps, fixture.client, unchangedWrite(fixture, 'dl045-noop'));
    expect(answer).toMatchObject({
      outcome: 'already_present',
      links: [{ label: 'Repository', url: 'https://example.com/repo' }],
    });
    expect(detailsVersion(fixture.projectId)).toBe(0);
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
    // No form was reserved and no command was registered.
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 0,
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 0,
    });
  });

  it('answers the same no-op in propose mode and on a paused card', () => {
    for (const [status, key] of [
      ['active', 'dl045-propose'],
      ['paused', 'dl045-paused'],
    ] as const) {
      const fixture = prepareFixture(status, [
        { label: 'Repository', url: 'https://example.com/repo' },
      ]);
      const write =
        status === 'active'
          ? (() => {
              const parsed = readWriteRequest('change_project_link', {
                ...linkArguments(fixture, key, {
                  action: 'update',
                  expectedVersion: 0,
                  target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
                  link: { label: 'Repository', url: 'https://example.com/repo' },
                }),
                mode: 'propose',
              });
              if ('outcome' in parsed) {
                throw new Error('the request was rejected');
              }
              return parsed;
            })()
          : unchangedWrite(fixture, key);

      expect(beginWrite(deps, fixture.client, write)).toMatchObject({ outcome: 'already_present' });
      expect(detailsVersion(fixture.projectId)).toBe(0);
      expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
        count: 0,
      });
    }
  });

  it('answers an unchanged pair on a repeated address too', () => {
    const fixture = prepareFixture('active', [
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Secondary', url: 'https://example.com/repo' },
    ]);
    const answer = beginWrite(
      deps,
      fixture.client,
      boundLinkWrite(fixture, 'dl045-repeated', {
        action: 'update',
        expectedVersion: 0,
        target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
        link: { label: 'Secondary', url: 'https://example.com/repo' },
      }),
    );
    expect(answer).toMatchObject({ outcome: 'already_present' });
    expect(detailsVersion(fixture.projectId)).toBe(0);
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(2);
  });

  it('answers an unchanged pair after the new address was normalized', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const answer = beginWrite(
      deps,
      fixture.client,
      boundLinkWrite(fixture, 'dl045-normalized', {
        action: 'update',
        expectedVersion: 0,
        target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
        link: { label: ' Repository ', url: 'HTTPS://Example.com/repo/../repo' },
      }),
    );
    expect(answer).toMatchObject({ outcome: 'already_present' });
    expect(detailsVersion(fixture.projectId)).toBe(0);
  });

  it('still answers a stale version and a missing bound credential as before', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    // A stale version wins over the no-op answer.
    const stale = boundLinkWrite(fixture, 'dl045-stale', {
      action: 'update',
      expectedVersion: 3,
      target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
      link: { label: 'Repository', url: 'https://example.com/repo' },
    });
    expect(beginWrite(deps, fixture.client, stale)).toMatchObject({
      outcome: 'version_conflict',
      current: {
        value: { text: null, links: [{ label: 'Repository', url: 'https://example.com/repo' }] },
        version: { version: 0 },
      },
    });

    // An unbound automatic write is refused before the no-op is considered.
    const unbound = readWriteRequest('change_project_link', {
      ...linkArguments(fixture, 'dl045-unbound', {
        action: 'update',
        expectedVersion: 0,
        target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
        link: { label: 'Repository', url: 'https://example.com/repo' },
      }),
      mode: 'bound',
    });
    if ('outcome' in unbound) {
      throw new Error('the request was rejected');
    }
    expect(beginWrite(deps, fixture.client, unbound)).toMatchObject({
      outcome: 'unbound',
      reason: 'no_credential',
    });
    expect(detailsVersion(fixture.projectId)).toBe(0);
  });

  it('keeps a real label change, its decline, its acceptance and its replay', () => {
    const fixture = prepareFixture('active', [
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Secondary', url: 'https://example.com/repo' },
    ]);
    const write = boundLinkWrite(fixture, 'dl045-relabel', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
    });

    // The unchanged-pair no-op does not swallow a real label change.
    const pending = beginWrite(deps, fixture.client, write);
    expect(pending.outcome).toBe('confirmation_required');
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    expect(resumeWrite(deps, fixture.client, write, pending.confirmationId, 'declined').outcome).toBe(
      'declined',
    );
    expect(detailsVersion(fixture.projectId)).toBe(0);

    const second = boundLinkWrite(fixture, 'dl045-relabel-2', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 1, label: 'Secondary', url: 'https://example.com/repo' },
      link: { label: 'Renamed secondary', url: 'https://example.com/repo' },
    });
    const accepted = beginWrite(deps, fixture.client, second);
    if (accepted.outcome !== 'confirmation_required') {
      throw new Error('the relabel did not ask for a form');
    }
    const applied = resumeWrite(deps, fixture.client, second, accepted.confirmationId, 'accepted');
    expect(applied.outcome).toBe('applied');
    if (applied.outcome !== 'applied') {
      return;
    }
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Renamed secondary', url: 'https://example.com/repo' },
    ]);
    expect(detailsVersion(fixture.projectId)).toBe(1);

    const replay = beginWrite(deps, fixture.client, second);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      return;
    }
    expect(replay.effect).toEqual(applied.effect);
    expect(detailsVersion(fixture.projectId)).toBe(1);
  });

  it('still refuses a change onto another element address and a new duplicate', () => {
    const fixture = prepareFixture('active', [
      { label: 'Primary', url: 'https://example.com/repo' },
      { label: 'Docs', url: 'https://example.com/docs' },
    ]);
    const move = boundLinkWrite(fixture, 'dl045-move', {
      action: 'update',
      expectedVersion: 0,
      target: { position: 0, label: 'Primary', url: 'https://example.com/repo' },
      link: { label: 'Docs copy', url: 'https://example.com/docs' },
    });
    expect(beginWrite(deps, fixture.client, move)).toMatchObject({ outcome: 'url_conflict' });
    const duplicate = boundLinkWrite(fixture, 'dl045-add', {
      action: 'add',
      expectedVersion: 0,
      link: { label: 'Third', url: 'https://example.com/repo' },
      target: null,
    });
    expect(beginWrite(deps, fixture.client, duplicate)).toMatchObject({ outcome: 'url_conflict' });
    expect(detailsVersion(fixture.projectId)).toBe(0);
  });
});

describe('MCP link form', () => {
  function contextWith(
    inputResponses: Record<string, unknown>,
    requestState?: PendingWriteState | PendingDecisionState,
  ): ServerContext {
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
    key: Buffer.alloc(32, 13),
    ttlSeconds: 600,
    bind: () => '',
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

  it('describes the exact stored and new link in plain words with one decision field', async () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    const rawArguments = linkArguments(fixture, 'form-update', {
      mode: 'propose',
      action: 'update',
      expectedVersion: 0,
      target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
      link: { label: 'Nowe repozytorium', url: 'https://github.com/a/new' },
    });
    const started = (await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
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
    expect(request?.requestedSchema?.required).toEqual(['decision']);
    expect(Object.keys(request?.requestedSchema?.properties ?? {})).toEqual(['decision']);
    expect(request?.requestedSchema?.properties?.['decision']?.['enum']).toEqual([
      'Zatwierdzam zapis',
      'Odrzucam zapis',
    ]);
    expect(request?.requestedSchema?.properties?.['decision']?.['default']).toBeUndefined();

    const message = request?.message ?? '';
    expect(message).toContain('Zmień link');
    expect(message).toContain('„Repozytorium” — https://github.com/a/b');
    expect(message).toContain('„Nowe repozytorium” — https://github.com/a/new');
    expect(message).toContain(fixture.projectId);
    expect(message).toContain('Zatwierdzam zapis');
    expect(message).toContain('Odrzucam zapis');
    expect(message).not.toContain('change_project_link');
  });

  it('names the new link on an addition form and the stored one on a removal form', async () => {
    const fixture = prepareFixture('paused', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    const cases = [
      {
        key: 'form-add',
        rawArguments: linkArguments(fixture, 'form-add', {
      mode: 'propose',
          action: 'add',
          expectedVersion: 0,
          link: { label: 'Dokumentacja', url: 'https://example.com/docs' },
          target: null,
        }),
        expected: 'Dodaj link',
        shown: '„Dokumentacja” — https://example.com/docs',
      },
      {
        key: 'form-remove',
        rawArguments: linkArguments(fixture, 'form-remove', {
      mode: 'propose',
          action: 'remove',
          expectedVersion: 0,
          link: null,
          target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
        }),
        expected: 'Usuń link',
        shown: '„Repozytorium” — https://github.com/a/b',
      },
    ];

    for (const entry of cases) {
      const started = (await handleWriteTool({
        deps,
        client: fixture.client,
        operation: 'change_project_link',
        rawArguments: entry.rawArguments,
        ctx: contextWith({}),
        capabilities: { elicitation: {} },
        requestStateCodec: codec,
      })) as { inputRequests?: Record<string, { params?: { message?: string } }> };
      const message = started.inputRequests?.['confirmProjectWrite']?.params?.message ?? '';
      expect(message).toContain(entry.expected);
      expect(message).toContain(entry.shown);
    }
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
  });

  it('refuses an accepted form when the owner edited the section after it was shown', async () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    const rawArguments = linkArguments(fixture, 'form-race', {
      mode: 'propose',
      action: 'remove',
      expectedVersion: 0,
      link: null,
      target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
    });
    await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const form = latestForm(fixture.projectId);

    // The owner writes the whole section from the panel before deciding.
    const edit = readFieldCommand('details', {
      value: {
        text: 'Tekst właściciela',
        links: [{ label: 'Dokumentacja', url: 'https://example.com/docs' }],
      },
      expectedVersion: 0,
    });
    if (edit === undefined) {
      throw new Error('the owner edit was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'owner-race-edit',
      fingerprintFieldCommand(fixture.projectId, edit),
      fixture.projectId,
      edit,
      clock,
    );

    const accepted = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        { confirmationId: form.id, operation: 'change_project_link', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const payload = payloadOf(accepted);
    expect(payload['outcome']).toBe('version_conflict');
    // The newer owner value is answered back and nothing of it was overwritten.
    expect(payload['current']).toMatchObject({
      value: {
        text: 'Tekst właściciela',
        links: [{ label: 'Dokumentacja', url: 'https://example.com/docs' }],
        technologies: [],
      },
      version: { version: 1, updatedBy: OWNER },
    });
    expect(confirmations.find(form.id)?.decision).toBe('invalid');
    expect(projects.findCard(fixture.projectId)?.details).toEqual({
      text: 'Tekst właściciela',
      links: [{ label: 'Dokumentacja', url: 'https://example.com/docs' }],
      technologies: [],
    });
  });

  it('refuses to open a form when the section changed before it was reserved', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    // The write is prepared against version 0, then the owner edits the section.
    const write = boundLinkWrite(fixture, 'form-precheck', {
      action: 'remove',
      expectedVersion: 0,
      link: null,
      target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
    });
    const edit = readFieldCommand('details', {
      value: {
        text: 'Owner text',
        links: [{ label: 'Repository', url: 'https://example.com/repo' }],
      },
      expectedVersion: 0,
    });
    if (edit === undefined) {
      throw new Error('the owner edit was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'owner-before-form',
      fingerprintFieldCommand(fixture.projectId, edit),
      fixture.projectId,
      edit,
      clock,
    );

    expect(beginWrite(deps, fixture.client, write)).toMatchObject({
      outcome: 'version_conflict',
      current: { value: { text: 'Owner text' }, version: { version: 1 } },
    });
    // No form was reserved for a proposal the owner can no longer accept.
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 0,
    });
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
  });

  it('re-checks the section inside the transaction that opens the form', () => {
    const fixture = prepareFixture('active', [
      { label: 'Repository', url: 'https://example.com/repo' },
    ]);
    const write = boundLinkWrite(fixture, 'form-open-race', {
      action: 'remove',
      expectedVersion: 0,
      link: null,
      target: { position: 0, label: 'Repository', url: 'https://example.com/repo' },
    });
    // The first read sees version 0 and the transaction then sees version 1.
    const original = deps.projects.findCard.bind(deps.projects);
    let reads = 0;
    deps.projects.findCard = (id: string) => {
      reads += 1;
      if (reads === 2) {
        const edit = readFieldCommand('details', {
          value: {
            text: 'Owner text',
            links: [{ label: 'Repository', url: 'https://example.com/repo' }],
          },
          expectedVersion: 0,
        });
        if (edit === undefined) {
          throw new Error('the owner edit was rejected');
        }
        projects.applyFieldCommand(
          OWNER,
          'owner-open-race',
          fingerprintFieldCommand(id, edit),
          id,
          edit,
          clock,
        );
      }
      return original(id);
    };

    try {
      expect(beginWrite(deps, fixture.client, write)).toMatchObject({
        outcome: 'version_conflict',
        current: { version: { version: 1 } },
      });
    } finally {
      deps.projects.findCard = original;
    }
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({
      count: 0,
    });
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
  });

  it('writes with the native accept action and the explicit positive decision', async () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    const rawArguments = linkArguments(fixture, 'form-accept', {
      mode: 'propose',
      action: 'remove',
      expectedVersion: 0,
      link: null,
      target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
    });
    await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const form = latestForm(fixture.projectId);
    const pending: PendingWriteState = {
      confirmationId: form.id,
      operation: 'change_project_link',
      expiresAtMs: clock + 60_000,
    };

    const accepted = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(accepted)['outcome']).toBe('applied');
    expect(projects.findCard(fixture.projectId)?.details.links).toEqual([]);

    const replay = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(replay)['outcome']).toBe('replayed');
    expect(projects.findCard(fixture.projectId)?.versions.details.version).toBe(1);
  });

  it('writes nothing on a negative, cancelled or unconfirmed answer', async () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    for (const [key, answer] of [
      ['form-neg-1', { action: 'accept', content: { decision: 'Odrzucam zapis' } }],
      ['form-neg-2', { action: 'decline' }],
      ['form-neg-3', { action: 'cancel' }],
      ['form-neg-4', { action: 'accept', content: {} }],
    ] as const) {
      const rawArguments = linkArguments(fixture, key, {
        mode: 'propose',
        action: 'remove',
        expectedVersion: 0,
        link: null,
        target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
      });
      await handleWriteTool({
        deps,
        client: fixture.client,
        operation: 'change_project_link',
        rawArguments,
        ctx: contextWith({}),
        capabilities: { elicitation: {} },
        requestStateCodec: codec,
      });
      const form = latestForm(fixture.projectId);
      const result = await handleWriteTool({
        deps,
        client: fixture.client,
        operation: 'change_project_link',
        rawArguments,
        ctx: contextWith(
          { confirmProjectWrite: answer },
          { confirmationId: form.id, operation: 'change_project_link', expiresAtMs: clock + 60_000 },
        ),
        capabilities: { elicitation: {} },
        requestStateCodec: codec,
      });
      expect(['declined', 'cancelled', 'unconfirmed']).toContain(payloadOf(result)['outcome']);
      expect(confirmations.find(form.id)?.consumedAt).toBeNull();
    }
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
    expect(detailsVersion(fixture.projectId)).toBe(0);
  });

  it('closes a pending link form resumed with another action or another target', async () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
      { label: 'Dokumentacja', url: 'https://example.com/docs' },
    ]);
    const rawArguments = linkArguments(fixture, 'form-mismatch', {
      mode: 'propose',
      action: 'remove',
      expectedVersion: 0,
      link: null,
      target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
    });
    await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const form = latestForm(fixture.projectId);
    const pending: PendingWriteState = {
      confirmationId: form.id,
      operation: 'change_project_link',
      expiresAtMs: clock + 60_000,
    };

    // Another target under the same key and form is a mismatch, not a write.
    const substituted = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments: {
        ...rawArguments,
        target: { position: 1, label: 'Dokumentacja', url: 'https://example.com/docs' },
      },
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(substituted)['outcome']).toBe('invalid_confirmation');
    expect(confirmations.find(form.id)?.decision).toBe('invalid');
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(2);

    const original = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(original)['outcome']).toBe('invalid_confirmation');
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(2);
  });

  it('closes a link form when the resumed arguments break a domain rule', async () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    const rawArguments = linkArguments(fixture, 'form-domain', {
      mode: 'propose',
      action: 'remove',
      expectedVersion: 0,
      link: null,
      target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
    });
    await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const form = latestForm(fixture.projectId);
    const pending: PendingWriteState = {
      confirmationId: form.id,
      operation: 'change_project_link',
      expiresAtMs: clock + 60_000,
    };

    // A relative address passes the tool schema and fails the shared link rule.
    const rejected = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments: {
        ...rawArguments,
        target: { position: 0, label: 'Repozytorium', url: '/projects' },
      },
      ctx: contextWith({ confirmProjectWrite: { action: 'accept' } }, pending),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(rejected)['outcome']).toBe('invalid_input');
    expect(confirmations.find(form.id)?.decision).toBe('invalid');

    const original = await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(original)['outcome']).toBe('invalid_confirmation');
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
  });

  it('closes a link form resumed by the create tool and leaves another client\'s form pending', async () => {
    const fixture = prepareFixture('active', [
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
    ]);
    const rawArguments = linkArguments(fixture, 'form-cross', {
      mode: 'propose',
      action: 'remove',
      expectedVersion: 0,
      link: null,
      target: { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' },
    });
    await handleWriteTool({
      deps,
      client: fixture.client,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const form = latestForm(fixture.projectId);
    const pending: PendingWriteState = {
      confirmationId: form.id,
      operation: 'change_project_link',
      expiresAtMs: clock + 60_000,
    };

    const stranger = issueClient('Cursor');
    const foreign = await handleWriteTool({
      deps,
      client: stranger,
      operation: 'change_project_link',
      rawArguments,
      ctx: contextWith(
        { confirmProjectWrite: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        pending,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(foreign)['outcome']).toBe('invalid_confirmation');
    expect(confirmations.find(form.id)?.decision).toBeNull();

    // A create call carrying this write state closes the write form it names.
    const decisionCodec = createRequestStateCodec<PendingDecisionState>({
      key: Buffer.alloc(32, 13),
      ttlSeconds: 600,
      bind: () => '',
    });
    const crossed = await handleCreateTool({
      deps: createDeps,
      writeDeps: deps,
      client: fixture.client,
      rawArguments: { name: '' },
      ctx: contextWith(
        { confirmProjectCreate: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        pending as unknown as PendingWriteState,
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: decisionCodec,
    });
    expect(payloadOf(crossed)['outcome']).toBe('invalid_confirmation');
    expect(confirmations.find(form.id)?.decision).toBe('invalid');
    expect(projects.findCard(fixture.projectId)?.details.links).toHaveLength(1);
  });
});

describe('MCP create form with links', () => {
  const codec = createRequestStateCodec<PendingDecisionState>({
    key: Buffer.alloc(32, 17),
    ttlSeconds: 600,
    bind: () => '',
  });

  function contextWith(inputResponses: Record<string, unknown>): ServerContext {
    return {
      sessionId: 'session-1',
      mcpReq: {
        id: 1,
        method: 'tools/call',
        signal: new AbortController().signal,
        requestState: <T,>() => undefined as T | undefined,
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

  it('shows every exact link of the proposal in its order', async () => {
    const client = issueClient();
    const started = (await handleCreateTool({
      deps: createDeps,
      client,
      rawArguments: {
        idempotencyKey: 'create-form-links',
        name: 'Projekt z linkami',
        kind: 'idea',
        links: [
          { label: 'Repozytorium', url: 'https://github.com/a/b' },
          { label: 'Dokumentacja', url: 'https://example.com/docs' },
        ],
      },
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    })) as { inputRequests?: Record<string, { params?: { message?: string } }> };
    const message = started.inputRequests?.['confirmProjectCreate']?.params?.message ?? '';
    expect(message).toContain('Linki nowej karty:');
    expect(message).toContain('1. „Repozytorium” — https://github.com/a/b');
    expect(message).toContain('2. „Dokumentacja” — https://example.com/docs');
    expect(message.indexOf('Repozytorium')).toBeLessThan(message.indexOf('Dokumentacja'));

    // A proposal without links says so, and the form still appears.
    const empty = (await handleCreateTool({
      deps: createDeps,
      client,
      rawArguments: { idempotencyKey: 'create-form-no-links', name: 'Bez linków', kind: 'idea' },
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    })) as { inputRequests?: Record<string, { params?: { message?: string } }> };
    expect(empty.inputRequests?.['confirmProjectCreate']?.params?.message ?? '').toContain(
      'Linki nowej karty: brak.',
    );
    expect(database.prepare('SELECT COUNT(*) AS count FROM projects').get()).toEqual({ count: 0 });
  });
});

describe('MCP create with initial links', () => {
  it('creates the card with exactly the accepted links and keeps version 0', () => {
    const client = issueClient();
    const create = readCreateRequest({
      idempotencyKey: 'links-create-1',
      name: 'Projekt z linkami',
      kind: 'idea',
      links: [
        { label: 'Repozytorium', url: 'https://github.com/a/b' },
        { label: 'Dokumentacja', url: 'https://example.com/docs' },
      ],
    });
    if ('outcome' in create) {
      throw new Error('the create request was rejected');
    }
    const pending = beginCreate(createDeps, client, create);
    expect(pending.outcome).toBe('confirmation_required');
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    expect(pending.form.links).toEqual([
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
      { label: 'Dokumentacja', url: 'https://example.com/docs' },
    ]);
    expect(database.prepare('SELECT COUNT(*) AS count FROM projects').get()).toEqual({ count: 0 });

    const created = resumeCreate(createDeps, client, create, pending.confirmationId, 'accepted');
    expect(created.outcome).toBe('created');
    if (created.outcome !== 'created') {
      return;
    }
    const card = projects.findCard(created.projectId);
    expect(card?.details.links).toEqual([
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
      { label: 'Dokumentacja', url: 'https://example.com/docs' },
    ]);
    // The links belong to the creation: the section stays at version 0 and the
    // creation author and time describe it.
    expect(card?.versions.details.version).toBe(0);
    expect(projectCardAnswer(card as NonNullable<typeof card>).detailsMeta).toEqual({
      version: 0,
      updatedAt: card?.createdAt,
      updatedBy: client.tokenId,
      updatedByType: 'agent',
      updatedByName: 'Codex',
    });
    // No synthetic history entry and no separate initial-update event.
    expect(card?.history).toEqual([]);
    expect(projects.readDashboard(5).activity[0]?.change).toMatchObject({ kind: 'created' });
  });

  it('refuses an invalid link before a form exists and creates no card', () => {
    const client = issueClient();
    for (const links of [
      [{ label: '', url: 'https://example.com' }],
      [{ label: 'Skrypt', url: 'javascript:alert(1)' }],
      [{ label: 'Względny', url: '/projects' }],
      [{ label: 'X', url: 'https://example.com', extra: 1 }],
      'not-a-list',
    ]) {
      const parsed = readCreateRequest({
        idempotencyKey: 'links-invalid',
        name: 'Zły link',
        kind: 'idea',
        links,
      });
      expect(parsed).toMatchObject({ outcome: 'invalid_input' });
    }
    expect(database.prepare('SELECT COUNT(*) AS count FROM projects').get()).toEqual({ count: 0 });
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_create_confirmation').get()).toEqual({
      count: 0,
    });
    // Nothing was reserved, so a corrected proposal is still accepted normally.
    const corrected = readCreateRequest({
      idempotencyKey: 'links-corrected',
      name: 'Zły link',
      kind: 'idea',
      links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }],
    });
    if ('outcome' in corrected) {
      throw new Error('the corrected request was rejected');
    }
    expect(beginCreate(createDeps, client, corrected).outcome).toBe('confirmation_required');
  });

  it('replays the original links in the snapshot after the section was edited later', () => {
    const client = issueClient();
    const create = readCreateRequest({
      idempotencyKey: 'links-snapshot',
      name: 'Projekt migawki',
      kind: 'idea',
      links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }],
    });
    if ('outcome' in create) {
      throw new Error('the create request was rejected');
    }
    const pending = beginCreate(createDeps, client, create);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    const created = resumeCreate(createDeps, client, create, pending.confirmationId, 'accepted');
    expect(created.outcome).toBe('created');
    if (created.outcome !== 'created') {
      return;
    }

    // A later owner edit replaces the section entirely.
    const edit = readFieldCommand('details', {
      value: {
        text: 'Nowy tekst',
        links: [{ label: 'Dokumentacja', url: 'https://example.com/docs' }],
      },
      expectedVersion: 0,
    });
    if (edit === undefined) {
      throw new Error('the section edit was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'owner-later-edit',
      fingerprintFieldCommand(created.projectId, edit),
      created.projectId,
      edit,
      NOW + 2000,
    );

    const replay = beginCreate(createDeps, client, create);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      return;
    }
    expect(replay.projectId).toBe(created.projectId);
    expect(replay.snapshot).toEqual(created.snapshot);
    expect(replay.snapshot).toMatchObject({
      links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }],
    });
    // The current card keeps the later edit.
    expect(replay.currentCard.details).toEqual({
      text: 'Nowy tekst',
      links: [{ label: 'Dokumentacja', url: 'https://example.com/docs' }],
      technologies: [],
    });
    expect(replay.currentCard.versions.details).toBe(1);

    // A different proposal under the same key is still a conflict.
    const changed = readCreateRequest({
      idempotencyKey: 'links-snapshot',
      name: 'Projekt migawki',
      kind: 'idea',
      links: [{ label: 'Inny', url: 'https://example.com/other' }],
    });
    if ('outcome' in changed) {
      throw new Error('the changed request was rejected');
    }
    expect(beginCreate(createDeps, client, changed).outcome).toBe('idempotency_conflict');
  });

  it('replays a create stored before links existed under the same key and fingerprint', () => {
    const client = issueClient();
    const create = readCreateRequest({
      idempotencyKey: 'legacy-links-key',
      name: 'Starsze utworzenie',
      kind: 'idea',
    });
    if ('outcome' in create) {
      throw new Error('the create request was rejected');
    }
    // The stored row is what the earlier build wrote: the same fingerprint the
    // current build computes for a proposal without links, and a snapshot
    // without a link key.
    const fingerprint = fingerprintMcpCreateProjectInput(create.input);
    const projectId = 'legacy-create-1';
    database
      .prepare('INSERT INTO projects (id, name, status, created_at, created_by, created_by_type) VALUES (?, ?, ?, ?, ?, ?)')
      .run(projectId, 'Starsze utworzenie', 'planned', new Date(NOW).toISOString(), OWNER, 'owner');
    database
      .prepare(
        `INSERT INTO project_create_command
           (owner_id, operation, idempotency_key, request_fingerprint, project_id, result_snapshot, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        client.tokenId,
        'create_project',
        'legacy-links-key',
        fingerprint,
        projectId,
        JSON.stringify({
          id: projectId,
          name: 'Starsze utworzenie',
          status: 'planned',
          description: null,
          currentState: null,
          createdAt: new Date(NOW).toISOString(),
          createdBy: client.tokenId,
          createdByType: 'agent',
          createdByName: 'Codex',
          source: null,
          steps: { total: 0, done: 0, nextStep: null },
        }),
        new Date(NOW).toISOString(),
      );

    const replay = beginCreate(createDeps, client, create);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      return;
    }
    expect(replay.projectId).toBe(projectId);
    // The older snapshot has no link key: it describes a create with no links.
    expect(replay.snapshot).toMatchObject({ links: [] });
    expect(replay.currentCard.details.links).toEqual([]);
    expect(database.prepare('SELECT COUNT(*) AS count FROM projects').get()).toEqual({ count: 1 });
  });

  it('keeps the older create fingerprint for a proposal without links', () => {
    const withLinks = readCreateRequest({
      idempotencyKey: 'fingerprint-1',
      name: 'Projekt',
      kind: 'idea',
      links: [],
    });
    const withoutLinks = readCreateRequest({
      idempotencyKey: 'fingerprint-2',
      name: 'Projekt',
      kind: 'idea',
    });
    if ('outcome' in withLinks || 'outcome' in withoutLinks) {
      throw new Error('the create request was rejected');
    }
    expect(withLinks.input).toEqual(withoutLinks.input);
    expect(fingerprintCreateProjectInput(withoutLinks.input)).toHaveLength(64);
  });
});

describe('MCP link tool surface', () => {
  it('publishes change_project_link and accepts its purpose in get_write_challenge', async () => {
    const { InMemoryTransport, LATEST_PROTOCOL_VERSION } = await import('@modelcontextprotocol/server');
    const { createProjectManagerMcpServer } = await import('./server.js');
    const server = createProjectManagerMcpServer({
      projects,
      tokens,
      devices: deps.devices,
      bindings: deps.bindings,
      challenges: deps.challenges,
      history: deps.history,
      steps: deps.steps,
      database,
      confirmations,
      createConfirmations: createDeps.confirmations,
      now: () => clock,
    });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    await clientSide.start();

    const pending = new Map<number, (message: unknown) => void>();
    let nextId = 1;
    clientSide.onmessage = (message: unknown) => {
      const candidate = message as { id?: number; method?: string };
      if (candidate.method === undefined && typeof candidate.id === 'number') {
        pending.get(candidate.id)?.(message);
        pending.delete(candidate.id);
      }
    };
    const send = (
      method: string,
      params?: Record<string, unknown>,
      authInfo?: { tokenId: string },
    ): Promise<Record<string, unknown>> =>
      new Promise((settle) => {
        const id = nextId++;
        pending.set(id, (message) => settle(message as Record<string, unknown>));
        void clientSide.send(
          { jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) } as never,
          authInfo === undefined
            ? undefined
            : { authInfo: { token: authInfo.tokenId, clientId: authInfo.tokenId, scopes: [] } },
        );
      });

    try {
      await send('initialize', {
        protocolVersion: LATEST_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'link-surface', version: '0.0.0' },
      });
      await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' } as never);

      const listed = (await send('tools/list')) as unknown as {
        result: { tools: { name: string; inputSchema?: { properties?: Record<string, unknown> } }[] };
      };
      const tools = listed.result.tools;
      const link = tools.find((tool) => tool.name === CHANGE_PROJECT_LINK_TOOL_NAME);
      expect(link).toBeDefined();
      expect(Object.keys(link?.inputSchema?.properties ?? {}).sort()).toEqual([
        'action',
        'attestation',
        'expectedVersion',
        'idempotencyKey',
        'link',
        'mode',
        'projectId',
        'projectName',
        'target',
      ]);

      const create = tools.find((tool) => tool.name === 'create_project');
      expect(create?.inputSchema?.properties).toHaveProperty('links');

      const projectId = createProject('Powierzchnia narzędzi', 'active');
      const client = issueClient('Codex');
      const challenge = (await send(
        'tools/call',
        { name: GET_WRITE_CHALLENGE_TOOL_NAME, arguments: { projectId, purpose: 'change_project_link' } },
        client,
      )) as unknown as { result: { content: { text: string }[] } };
      const answer = JSON.parse(challenge.result.content[0]?.text ?? '{}') as Record<string, unknown>;
      expect(answer).toMatchObject({ outcome: 'ok', purpose: 'change_project_link', projectId });
    } finally {
      await clientSide.close();
      await server.close();
    }
  });
});
