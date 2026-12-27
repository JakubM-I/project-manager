import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { CHANGE_LOG_RETENTION_MS } from '../projects/change-log.js';
import { fingerprintFieldCommand, readFieldCommand, readStatusCommand } from '../projects/field-request.js';
import { ProjectHistoryRepository } from '../projects/history-repository.js';
import type { ProjectStatus } from '../projects/project.js';
import { ProjectRepository } from '../projects/repository.js';
import { fingerprintAddStep } from '../projects/step-request.js';
import { ProjectStepRepository } from '../projects/step-repository.js';
import { OwnerApprovalRepository } from './approvals.js';
import { DirectoryBindingRepository } from './bindings.js';
import { BindingChallengeRepository } from './challenges.js';
import { McpDeviceRepository } from './devices.js';
import { McpClientTokenRepository } from './tokens.js';
import {
  beginWrite,
  readWriteRequest,
  resumeWrite,
  type NormalizedWrite,
  type WriteAnswer,
  type WriteDependencies,
  type WriteOperation,
} from './write.js';
import { WriteConfirmationRepository } from './write-confirmations.js';

/** M-005-TASK-010: writes authorised by the token, the card id and its name. */

const NOW = Date.parse('2026-12-27T12:00:00.000Z');
const NAME = 'Projekt próbny';
const LINK = { label: 'Dokumentacja', url: 'https://example.com/docs' };

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let steps: ProjectStepRepository;
let tokens: McpClientTokenRepository;
let deps: WriteDependencies;
let clock: number;
let client: { readonly tokenId: string; readonly clientName: string };
let keys = 0;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-direct-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  steps = new ProjectStepRepository(database);
  tokens = new McpClientTokenRepository(database);
  const approvals = new OwnerApprovalRepository(database);
  clock = NOW;
  deps = {
    database,
    projects,
    steps,
    tokens,
    history: new ProjectHistoryRepository(database),
    devices: new McpDeviceRepository(database, approvals),
    bindings: new DirectoryBindingRepository(database, approvals),
    challenges: new BindingChallengeRepository(database),
    confirmations: new WriteConfirmationRepository(database),
    now: () => clock,
  };
  const issued = tokens.issue('Claude Code', NOW);
  client = { tokenId: issued.record.id, clientName: issued.record.clientName };
});

afterEach(() => {
  vi.restoreAllMocks();
  database.close();
  rmSync(directory, { recursive: true, force: true });
});

function createProject(status: ProjectStatus, name = NAME): string {
  const outcome = projects.createProject(
    'owner',
    `create-${++keys}`,
    'a'.repeat(64),
    { name, status, description: null, currentState: 'Start' },
    NOW,
  );
  if (outcome.result === 'conflict') throw new Error('the create command was refused');
  return outcome.project.id;
}

function addStep(projectId: string): string {
  const command = { text: 'Krok' };
  const outcome = steps.addStep('owner', `step-${++keys}`, fingerprintAddStep(projectId, command), projectId, command, NOW);
  if (outcome.result !== 'applied' || outcome.effect.kind !== 'step') throw new Error('the step was not added');
  return outcome.effect.step.id;
}

function ownerSets(projectId: string, field: 'name' | 'status', value: string, expectedVersion = 0): void {
  const command = field === 'status'
    ? readStatusCommand({ value, expectedVersion })
    : readFieldCommand(field, { value, expectedVersion });
  if (command === undefined) throw new Error('the owner command was rejected');
  const outcome = projects.applyFieldCommand(
    'owner', `owner-${++keys}`, fingerprintFieldCommand(projectId, command), projectId, command, clock,
  );
  expect(outcome.result).toBe('applied');
}

function read(operation: WriteOperation, projectId: string, args: Record<string, unknown>): NormalizedWrite {
  const write = readWriteRequest(
    operation,
    { projectId, projectName: NAME, idempotencyKey: `key-${++keys}`, ...args },
    clock,
  );
  if ('outcome' in write) throw new Error(JSON.stringify(write));
  return write;
}

function append(projectId: string, args: Record<string, unknown> = {}): NormalizedWrite {
  return read('append_history', projectId, { text: 'Postęp', ...args });
}

function count(table: string): number {
  return (database.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
}

function pendingOf(answer: WriteAnswer): Extract<WriteAnswer, { outcome: 'confirmation_required' }> {
  if (answer.outcome !== 'confirmation_required') throw new Error(answer.outcome);
  return answer;
}

/** The five writes an agent takes on its own in planned and active projects. */
function progressWrites(projectId: string, stepId: string): NormalizedWrite[] {
  return [
    append(projectId),
    read('append_history_entries', projectId, { history: [{ text: 'A', occurredAt: '2026-01-02' }, { text: 'B' }] }),
    read('update_current_state', projectId, { value: 'Nowy stan', expectedVersion: 0 }),
    read('complete_step', projectId, { stepId, expectedVersion: 0 }),
    read('change_project_link', projectId, { action: 'add', expectedVersion: 0, link: LINK }),
  ];
}

describe('direct writes', () => {
  it.each(['planned', 'active'] as const)('writes every progress operation without a form or a binding in %s', (status) => {
    const projectId = createProject(status);
    const stepId = addStep(projectId);
    for (const write of progressWrites(projectId, stepId)) {
      expect(write.mode).toBe('direct');
      expect(beginWrite(deps, client, write)).toMatchObject({ outcome: 'applied', author: { name: 'Claude Code' } });
    }
    const card = projects.findCard(projectId);
    expect(card).toMatchObject({ currentState: 'Nowy stan', details: { links: [LINK] } });
    expect(card?.history.map((entry) => entry.text).sort()).toEqual(['A', 'B', 'Postęp']);
    expect(card?.stepList[0]?.state).toBe('done');
    for (const table of ['mcp_write_confirmation', 'mcp_device', 'project_directory_binding']) {
      expect(count(table)).toBe(0);
    }
  });

  it.each(['paused', 'done'] as const)('asks the owner before every progress operation in %s', (status) => {
    const projectId = createProject(status);
    const stepId = addStep(projectId);
    const before = projects.findCard(projectId);
    const writes = progressWrites(projectId, stepId);
    for (const write of writes) {
      const pending = pendingOf(beginWrite(deps, client, write));
      expect(pending.form).toMatchObject({ mode: 'propose', projectName: NAME });
      expect(resumeWrite(deps, client, write, pending.confirmationId, 'declined').outcome).toBe('declined');
    }
    expect(projects.findCard(projectId)).toEqual(before);
    const accepted = pendingOf(beginWrite(deps, client, writes[0]!));
    expect(resumeWrite(deps, client, writes[0]!, accepted.confirmationId, 'accepted').outcome).toBe('applied');
    expect(projects.findCard(projectId)?.history).toHaveLength(1);
  });

  it('keeps status, context and stored links behind the form in an active project', () => {
    const projectId = createProject('active');
    beginWrite(deps, client, read('change_project_link', projectId, { action: 'add', expectedVersion: 0, link: LINK }));
    const target = { position: 0, ...LINK };
    for (const write of [
      read('set_project_status', projectId, { status: 'done', expectedVersion: 0 }),
      read('update_project_context', projectId, { plan: { value: 'Plan', expectedVersion: 0 } }),
      read('change_project_link', projectId, { action: 'update', expectedVersion: 1, target, link: { ...LINK, label: 'Inna' } }),
      read('change_project_link', projectId, { action: 'remove', expectedVersion: 1, target }),
      append(projectId, { mode: 'propose' }),
    ]) {
      expect(beginWrite(deps, client, write).outcome).toBe('confirmation_required');
    }
    expect(projects.findCard(projectId)).toMatchObject({ status: 'active', plan: null, history: [], details: { links: [LINK] } });
  });

  it('refuses a missing, previous or unknown name and writes with the current one', () => {
    const projectId = createProject('active');
    expect(beginWrite(deps, client, append(projectId, { projectName: undefined }))).toMatchObject({ outcome: 'invalid_input' });
    ownerSets(projectId, 'name', 'Nowa nazwa');
    expect(beginWrite(deps, client, append(projectId))).toMatchObject({
      outcome: 'name_mismatch', nameMatch: 'previous', currentName: 'Nowa nazwa',
    });
    const unknown = beginWrite(deps, client, append(projectId, { projectName: 'Obca' }));
    expect(unknown).toMatchObject({ outcome: 'name_mismatch', nameMatch: 'unknown' });
    expect(JSON.stringify(unknown)).not.toContain('Nowa nazwa');
    expect(beginWrite(deps, client, append(projectId, { projectName: 'Obca', mode: 'propose' })).outcome).toBe('name_mismatch');
    expect(count('mcp_write_confirmation')).toBe(0);
    expect(projects.findCard(projectId)?.history).toEqual([]);
    expect(beginWrite(deps, client, append(projectId, { projectName: 'Nowa nazwa' })).outcome).toBe('applied');
    // Once the evidence leaves the retention window the old name needs the owner.
    clock += CHANGE_LOG_RETENTION_MS + 1;
    expect(beginWrite(deps, client, append(projectId))).toMatchObject({ outcome: 'name_mismatch', nameMatch: 'unknown' });
  });

  it('replays after a rename and a pause, logs one change, and stops with the token', () => {
    const projectId = createProject('active');
    const write = append(projectId);
    const logged = count('project_change_log');
    expect(beginWrite(deps, client, write).outcome).toBe('applied');
    expect(count('project_change_log')).toBe(logged + 1);
    expect(database.prepare('SELECT * FROM project_change_log ORDER BY rowid DESC LIMIT 1').get()).toMatchObject({
      project_id: projectId, source: 'mcp', author_name: 'Claude Code',
    });
    ownerSets(projectId, 'name', 'Nowa nazwa');
    ownerSets(projectId, 'status', 'paused');
    const after = count('project_change_log');
    expect(beginWrite(deps, client, write).outcome).toBe('replayed');
    expect(beginWrite(deps, client, { ...write, text: 'Inny' } as NormalizedWrite).outcome).toBe('idempotency_conflict');
    tokens.revoke(client.tokenId, clock);
    expect(beginWrite(deps, client, write).outcome).toBe('unauthorized');
    expect(beginWrite(deps, client, append(projectId, { projectName: 'Nowa nazwa' })).outcome).toBe('unauthorized');
    expect(count('project_change_log')).toBe(after);
    expect(projects.findCard(projectId)?.history).toHaveLength(1);
  });

  it('closes a direct form resumed under another name or after a rename', () => {
    const projectId = createProject('paused');
    const first = append(projectId);
    const one = pendingOf(beginWrite(deps, client, first));
    const renamed = { ...first, projectName: 'Obca' } as NormalizedWrite;
    expect(resumeWrite(deps, client, renamed, one.confirmationId, 'accepted').outcome).toBe('invalid_confirmation');
    expect(resumeWrite(deps, client, first, one.confirmationId, 'accepted').outcome).toBe('invalid_confirmation');

    const second = append(projectId);
    const two = pendingOf(beginWrite(deps, client, second));
    ownerSets(projectId, 'name', 'Nowa nazwa');
    expect(resumeWrite(deps, client, second, two.confirmationId, 'accepted')).toMatchObject({
      outcome: 'name_mismatch', nameMatch: 'previous',
    });
    expect(deps.confirmations.find(two.confirmationId)?.decision).toBe('invalid');
    expect(projects.findCard(projectId)?.history).toEqual([]);
  });

  it('re-checks the status and the name inside the write transaction', () => {
    const projectId = createProject('active');
    const findCard = projects.findCard.bind(projects);
    const changeAfterFirstRead = (change: () => void): void => {
      let reads = 0;
      vi.spyOn(projects, 'findCard').mockImplementation((id) => {
        const card = findCard(id);
        // The second read ends the checks made before the transaction starts.
        if (++reads === 2) change();
        return card;
      });
    };
    changeAfterFirstRead(() => ownerSets(projectId, 'status', 'paused'));
    expect(beginWrite(deps, client, append(projectId)).outcome).toBe('confirmation_required');
    vi.restoreAllMocks();
    ownerSets(projectId, 'status', 'active', 1);
    changeAfterFirstRead(() => ownerSets(projectId, 'name', 'Nowa nazwa'));
    expect(beginWrite(deps, client, append(projectId)).outcome).toBe('name_mismatch');
    vi.restoreAllMocks();
    expect(projects.findCard(projectId)?.history).toEqual([]);
  });

  it('rolls back the write when its change log row fails, without exposing the error', () => {
    const projectId = createProject('active');
    database.exec(`CREATE TRIGGER fail_log BEFORE INSERT ON project_change_log
      BEGIN SELECT RAISE(ABORT, 'forced secret'); END;`);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const write = read('append_history_entries', projectId, { history: [{ text: 'A' }, { text: 'B' }] });
    const answer = beginWrite(deps, client, write);
    expect(answer.outcome).toBe('unavailable');
    expect(JSON.stringify(answer)).not.toContain('forced secret');
    expect(projects.findCard(projectId)?.history).toEqual([]);
    database.exec('DROP TRIGGER fail_log');
    expect(beginWrite(deps, client, write).outcome).toBe('applied');
  });

  it('keeps a credential without a mode bound, and refuses one in direct', () => {
    const projectId = createProject('active');
    expect(beginWrite(deps, client, append(projectId, { attestation: 'x' }))).toMatchObject({ outcome: 'unbound' });
    const raw = { projectId, projectName: NAME, idempotencyKey: 'k', text: 'A' };
    for (const bad of [{ mode: 'direct', attestation: 'x' }, { mode: 'auto' }, { projectName: ' ' }, { projectName: null }]) {
      expect(readWriteRequest('append_history', { ...raw, ...bad }, clock)).toMatchObject({ outcome: 'invalid_input' });
    }
  });
});
