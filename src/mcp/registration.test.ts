import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintMcpCreateProjectInput } from '../projects/create-request.js';
import { ProjectHistoryRepository } from '../projects/history-repository.js';
import { ProjectRepository } from '../projects/repository.js';
import { ProjectStepRepository } from '../projects/step-repository.js';
import { OwnerApprovalRepository } from './approvals.js';
import { DirectoryBindingRepository } from './bindings.js';
import { BindingChallengeRepository } from './challenges.js';
import { CreateConfirmationRepository } from './create-confirmations.js';
import { createConfirmationMessage } from './create-tools.js';
import { beginCreate, readCreateRequest, resumeCreate, type CreateDependencies } from './create.js';
import { McpDeviceRepository } from './devices.js';
import { planStepsDifference } from './plan-steps.js';
import { McpClientTokenRepository } from './tokens.js';
import { beginWrite, readWriteRequest, resumeWrite, type WriteDependencies } from './write.js';
import { WriteConfirmationRepository } from './write-confirmations.js';

/** M-008-TASK-001: a registration carries the whole card, and its two lists agree. */

const NOW = Date.parse('2026-12-27T20:00:00.000Z');
const MILESTONES = ['Fundament', 'Pierwszy zapis', 'Panel', 'Zapisy MCP', 'Rejestracja', 'Próba odtworzenia', 'Odbiór'];
const PLAN = MILESTONES.map((name) => `${name}\nEfekt etapu: ${name.toLowerCase()} działa.`).join('\n\n');
const STEPS = MILESTONES.map((text) => ({ text, state: 'open' }));
const COMPLETE = {
  idempotencyKey: 'register',
  name: 'Rejestr',
  kind: 'ongoing',
  status: 'active',
  currentState: 'Etap: 1 z 7.',
  description: 'Rejestr projektów.\n\nTechnologie: TypeScript i SQLite.',
  plan: PLAN,
  steps: STEPS,
  history: [{ text: 'Start prac' }],
};

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let deps: CreateDependencies;
let client: { tokenId: string; clientName: string };

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-registration-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  const tokens = new McpClientTokenRepository(database);
  const issued = tokens.issue('Codex', NOW);
  client = { tokenId: issued.record.id, clientName: issued.record.clientName };
  deps = { database, projects, tokens, confirmations: new CreateConfirmationRepository(database), now: () => NOW };
});

afterEach(() => {
  database.close();
  rmSync(directory, { recursive: true, force: true });
});

function parse(raw: Record<string, unknown>) {
  const parsed = readCreateRequest(raw, NOW);
  if ('outcome' in parsed) throw new Error(JSON.stringify(parsed));
  return parsed;
}

const begin = (changed: Record<string, unknown> = {}) => beginCreate(deps, client, parse({ ...COMPLETE, ...changed }));

function rows(table: 'projects' | 'mcp_create_confirmation'): number {
  return (database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get() as { count: number }).count;
}

function expectNothingOpened(): void {
  expect(rows('projects')).toBe(0);
  expect(rows('mcp_create_confirmation')).toBe(0);
}

describe('registration completeness', () => {
  it('names every missing part at once without opening a form (T1-3)', () => {
    const answer = begin({ description: undefined, plan: undefined, steps: undefined, history: undefined });
    expect(answer).toMatchObject({
      outcome: 'needs_clarification',
      reason: 'incomplete_registration',
      missing: ['description', 'plan', 'steps', 'history'],
      next: expect.stringContaining('planUnavailableReason'),
    });
    expect(begin({ description: '  ' })).toMatchObject({ missing: ['description'] });
    expect(begin({ plan: null })).toMatchObject({ missing: ['plan'] });
    expect(begin({ steps: [] })).toMatchObject({ missing: ['steps'] });
    expect(begin({ history: [] })).toMatchObject({ reason: 'missing_history' });
    expectNothingOpened();
  });

  it('shows the stated reason for a card without a plan and binds the decision to it (T1-4)', () => {
    const without = { plan: undefined, steps: undefined, planUnavailableReason: 'Projekt nie ma planu' };
    const pending = begin(without);
    if (pending.outcome !== 'confirmation_required') throw new Error(pending.outcome);
    expect(createConfirmationMessage(pending.form)).toContain('Powód braku planu i kroków: „Projekt nie ma planu”.');

    const other = parse({ ...COMPLETE, ...without, planUnavailableReason: 'Inny powód' });
    expect(resumeCreate(deps, client, other, pending.confirmationId, 'accepted').outcome).toBe('invalid_confirmation');
    expect(rows('projects')).toBe(0);
  });

  it('refuses a reason that contradicts the card (T1-4)', () => {
    const reason = { planUnavailableReason: 'Brak planu' };
    for (const broken of [
      reason,
      { ...reason, plan: undefined },
      { ...reason, steps: undefined },
      { plan: undefined, steps: undefined, planUnavailableReason: '  ' },
      { plan: undefined, steps: undefined, planUnavailableReason: 'x'.repeat(501) },
      { ...reason, kind: 'idea', plan: undefined, steps: undefined },
    ]) {
      expect(readCreateRequest({ ...COMPLETE, ...broken }, NOW)).toMatchObject({ outcome: 'invalid_input' });
    }
  });

  it('keeps an idea free of these rules (T1-8)', () => {
    expect(beginCreate(deps, client, parse({ idempotencyKey: 'idea', name: 'Pomysł', kind: 'idea' })).outcome).toBe(
      'confirmation_required',
    );
  });

  it('replays an incomplete card registered before the rules, and refuses the same gap under a new key (T1-9)', () => {
    const old = parse({ ...COMPLETE, description: undefined, plan: 'Jeden skrót planu', history: undefined, historyUnavailableReason: 'Brak' });
    const stored = projects.createProject(
      client.tokenId,
      old.idempotencyKey,
      fingerprintMcpCreateProjectInput(old.input),
      old.input,
      NOW,
      { steps: old.input.steps, plan: old.input.plan },
    );
    if (stored.result === 'conflict') throw new Error('the card was not stored');
    expect(beginCreate(deps, client, old)).toMatchObject({ outcome: 'replayed', projectId: stored.project.id });
    expect(beginCreate(deps, client, { ...old, idempotencyKey: 'new' })).toMatchObject({ reason: 'incomplete_registration' });
  });
});

describe('plan and steps agreement', () => {
  it('opens a form for seven described milestones, also with decorated names (T1-5)', () => {
    expect(begin().outcome).toBe('confirmation_required');
    const decorated = MILESTONES.map((name, index) => `**${index + 1}. ${name}:**\r\nOpis etapu.`).join('\r\n \r\n');
    expect(planStepsDifference(decorated, MILESTONES)).toBeUndefined();
    expect(planStepsDifference('## Fundament\nOpis.\n\n- Panel\nOpis.', ['1) Fundament', '•  Panel'])).toBeUndefined();
    expect(planStepsDifference('Fundament', ['fundament'])).toBeDefined();
  });

  const replaced = (index: number, text: string) =>
    STEPS.map((step, position) => (position === index ? { ...step, text } : step));

  it.each([
    ['a step outside the plan', { steps: [...STEPS, { text: 'Dodatkowy', state: 'open' }] }, 'step 8 "Dodatkowy" is not a milestone'],
    ['a renamed step', { steps: replaced(2, 'Panel właściciela') }, 'step 3 "Panel właściciela" is not a milestone of the plan; the plan has "Panel"'],
    ['a reversed order', { steps: [...STEPS].reverse() }, 'the order differs at position 1'],
    ['a step equal to a description line', { steps: replaced(0, 'Efekt etapu: fundament działa.') }, 'step 1 "Efekt etapu: fundament działa." is not a milestone'],
    ['seven milestones and six steps', { steps: STEPS.slice(0, 6) }, 'milestone 7 "Odbiór" of the plan has no step'],
    ['a milestone skipped in the middle', { steps: STEPS.filter((_, index) => index !== 3) }, 'milestone 4 "Zapisy MCP" of the plan has no step'],
    ['a repeated step', { steps: [...STEPS, STEPS[6]] }, 'a name is repeated'],
  ])('refuses %s and says where (T1-6)', (_name, changed, detail) => {
    expect(begin(changed)).toMatchObject({
      outcome: 'needs_clarification',
      reason: 'plan_steps_mismatch',
      detail: expect.stringContaining(detail),
    });
    expectNothingOpened();
  });

  it('lets a later update append a step the plan does not name (T1-7)', () => {
    const create = parse(COMPLETE);
    const pending = beginCreate(deps, client, create);
    if (pending.outcome !== 'confirmation_required') throw new Error(pending.outcome);
    const created = resumeCreate(deps, client, create, pending.confirmationId, 'accepted');
    if (created.outcome !== 'created') throw new Error(created.outcome);

    const approvals = new OwnerApprovalRepository(database);
    const writeDeps: WriteDependencies = {
      database,
      projects,
      tokens: deps.tokens,
      devices: new McpDeviceRepository(database, approvals),
      bindings: new DirectoryBindingRepository(database, approvals),
      challenges: new BindingChallengeRepository(database),
      history: new ProjectHistoryRepository(database),
      steps: new ProjectStepRepository(database),
      confirmations: new WriteConfirmationRepository(database),
      now: () => NOW,
    };
    const write = readWriteRequest('update_project_context', {
      projectId: created.projectId,
      projectName: 'Rejestr',
      idempotencyKey: 'extra-step',
      appendSteps: { expectedOrderVersion: 0, steps: [{ text: 'Krok właściciela', state: 'open' }] },
    });
    if ('outcome' in write) throw new Error(JSON.stringify(write));
    const form = beginWrite(writeDeps, client, write);
    if (form.outcome !== 'confirmation_required') throw new Error(JSON.stringify(form));
    expect(resumeWrite(writeDeps, client, write, form.confirmationId, 'accepted').outcome).toBe('applied');
    const card = projects.findCard(created.projectId);
    expect(card?.stepList.map((step) => step.text)).toEqual([...MILESTONES, 'Krok właściciela']);
    expect(card?.plan).toBe(PLAN);
  });
});
