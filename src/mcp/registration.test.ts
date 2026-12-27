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
  description: 'Rejestr projektów.',
  technologies: ['TypeScript', 'SQLite'],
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

function writeDependencies(): WriteDependencies {
  const approvals = new OwnerApprovalRepository(database);
  return {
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
}

describe('registration completeness', () => {
  it('names every missing part at once without opening a form (T1-3)', () => {
    const answer = begin({ description: undefined, technologies: undefined, plan: undefined, steps: undefined, history: undefined });
    expect(answer).toMatchObject({
      outcome: 'needs_clarification',
      reason: 'incomplete_registration',
      missing: ['description', 'technologies', 'plan', 'steps', 'history'],
      next: expect.stringContaining('planUnavailableReason'),
    });
    expect(begin({ description: '  ' })).toMatchObject({ missing: ['description'] });
    expect(begin({ technologies: undefined })).toMatchObject({ missing: ['technologies'] });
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
    const old = parse({ ...COMPLETE, description: undefined, technologies: undefined, plan: 'Jeden skrót planu', history: undefined, historyUnavailableReason: 'Brak' });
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

    const writeDeps = writeDependencies();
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

/** M-008-TASK-002: technologies are their own list, written with the owner's consent. */
describe('technologies through MCP', () => {
  function register(technologies: string[]): string {
    const create = parse({ ...COMPLETE, technologies });
    const pending = beginCreate(deps, client, create);
    if (pending.outcome !== 'confirmation_required') throw new Error(pending.outcome);
    const created = resumeCreate(deps, client, create, pending.confirmationId, 'accepted');
    if (created.outcome !== 'created') throw new Error(created.outcome);
    return created.projectId;
  }

  function context(projectId: string, key: string, parts: Record<string, unknown>) {
    const write = readWriteRequest('update_project_context', {
      projectId,
      projectName: 'Rejestr',
      idempotencyKey: key,
      ...parts,
    });
    if ('outcome' in write) throw new Error(JSON.stringify(write));
    return write;
  }

  const both = (value: string[], expectedVersion = 0) => ({
    description: { value: 'Nowy opis.', expectedVersion: 0 },
    technologies: { value, expectedVersion },
  });

  it('shows the exact list on the form, stores it and binds the decision to it (T2-6, T2-7)', () => {
    const create = parse(COMPLETE);
    const pending = beginCreate(deps, client, create);
    if (pending.outcome !== 'confirmation_required') throw new Error(pending.outcome);
    expect(createConfirmationMessage(pending.form)).toContain('Technologie nowej karty: TypeScript, SQLite.');
    const other = parse({ ...COMPLETE, technologies: ['SQLite', 'TypeScript'] });
    expect(resumeCreate(deps, client, other, pending.confirmationId, 'accepted').outcome).toBe('invalid_confirmation');
    expect(rows('projects')).toBe(0);

    const empty = begin({ technologies: [], idempotencyKey: 'none' });
    if (empty.outcome !== 'confirmation_required') throw new Error(empty.outcome);
    expect(createConfirmationMessage(empty.form)).toContain('Technologie nowej karty: brak.');
    expect(readCreateRequest({ ...COMPLETE, technologies: ['React', 'react'] }, NOW)).toMatchObject({
      outcome: 'invalid_input',
    });
  });

  it('writes the description and the list once, in the same order everywhere (T2-8)', () => {
    const id = register(['TypeScript']);
    const writeDeps = writeDependencies();
    const write = context(id, 'both', both(['React', 'SQLite', 'Docker']));
    const pending = beginWrite(writeDeps, client, write);
    if (pending.outcome !== 'confirmation_required') throw new Error(pending.outcome);
    expect(pending.form.context?.technologies).toEqual({
      current: ['TypeScript'],
      proposed: ['React', 'SQLite', 'Docker'],
      expectedVersion: 0,
    });
    const applied = resumeWrite(writeDeps, client, write, pending.confirmationId, 'accepted');
    expect(applied).toMatchObject({
      outcome: 'applied',
      effect: { technologies: { value: ['React', 'SQLite', 'Docker'], version: { version: 1 } } },
      currentCard: { details: { technologies: ['React', 'SQLite', 'Docker'] }, versions: { details: 1, description: 1 } },
    });
    const card = projects.findCard(id);
    expect(card?.details.technologies).toEqual(['React', 'SQLite', 'Docker']);

    expect(beginWrite(writeDeps, client, write)).toMatchObject({
      outcome: 'replayed',
      effect: { technologies: { value: ['React', 'SQLite', 'Docker'] } },
    });
    expect(projects.findCard(id)?.versions).toEqual(card?.versions);
  });

  it('writes no part on a refusal, a changed list or a stale version (T2-7, T2-8)', () => {
    const id = register(['TypeScript']);
    const writeDeps = writeDependencies();
    const before = projects.findCard(id);
    const write = context(id, 'refused', both(['React']));
    const pending = beginWrite(writeDeps, client, write);
    if (pending.outcome !== 'confirmation_required') throw new Error(pending.outcome);
    const swapped = context(id, 'refused', both(['Vite']));
    expect(resumeWrite(writeDeps, client, swapped, pending.confirmationId, 'accepted').outcome).not.toBe('applied');
    expect(resumeWrite(writeDeps, client, write, pending.confirmationId, 'declined').outcome).not.toBe('applied');
    expect(beginWrite(writeDeps, client, context(id, 'stale', both(['React'], 3)))).toMatchObject({
      outcome: 'version_conflict',
      current: { technologies: { value: ['TypeScript'], version: { version: 0 } } },
    });
    expect(
      beginWrite(writeDeps, client, context(id, 'same', { technologies: { value: ['TypeScript'], expectedVersion: 0 } })),
    ).toMatchObject({ outcome: 'no_change' });
    expect(projects.findCard(id)).toEqual(before);
  });
});
