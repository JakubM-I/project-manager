import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import {
  fingerprintUpdateProjectContext,
  readUpdateProjectContextCommand,
} from './context-request.js';
import { fingerprintFieldCommand, readFieldCommand } from './field-request.js';
import { ProjectRepository } from './repository.js';
import { fingerprintAddStep, readAddStepCommand } from './step-request.js';
import { ProjectStepRepository } from './step-repository.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let steps: ProjectStepRepository;

const OWNER = 'owner';
const AGENT = { type: 'agent' as const, id: 'token-1', name: 'Codex', source: 'mcp' as const };
const NOW = Date.parse('2026-12-22T12:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-context-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  steps = new ProjectStepRepository(database);
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

function createProject(): string {
  const outcome = projects.createProject(
    OWNER,
    'create-1',
    'a'.repeat(64),
    { name: 'Projekt', status: 'active', description: 'Stary opis', currentState: 'Stan' },
    NOW,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the create command was refused');
  }
  return outcome.project.id;
}

function commandOf(body: unknown) {
  const command = readUpdateProjectContextCommand(body);
  if (command === undefined) {
    throw new Error('the context command was rejected');
  }
  return command;
}

describe('context update command', () => {
  it('writes description, plan and four milestones on the same card and keeps other fields', () => {
    const id = createProject();
    const command = commandOf({
      description: { value: 'Czytelny opis.\n\nDrugi akapit.', expectedVersion: 0 },
      plan: { value: 'Cztery kamienie.', expectedVersion: 0 },
      appendSteps: {
        expectedOrderVersion: 0,
        steps: [
          { text: 'Kamień 1', state: 'done' },
          { text: 'Kamień 2', state: 'done' },
          { text: 'Kamień 3', state: 'open' },
          { text: 'Kamień 4', state: 'open' },
        ],
      },
    });
    const outcome = projects.applyContextCommand(
      AGENT.id,
      'ctx-1',
      fingerprintUpdateProjectContext(id, command),
      id,
      command,
      NOW + 1000,
      AGENT,
    );
    expect(outcome.result).toBe('applied');
    if (outcome.result !== 'applied') {
      return;
    }
    expect(outcome.card.id).toBe(id);
    expect(outcome.card.description).toBe('Czytelny opis.\n\nDrugi akapit.');
    expect(outcome.card.plan).toBe('Cztery kamienie.');
    expect(outcome.card.currentState).toBe('Stan');
    expect(outcome.card.status).toBe('active');
    expect(outcome.card.steps).toEqual({
      total: 4,
      done: 2,
      nextStep: { id: outcome.card.stepList[2]?.id, text: 'Kamień 3' },
    });
    expect(outcome.card.stepList.map((step) => [step.text, step.state, step.version])).toEqual([
      ['Kamień 1', 'done', 0],
      ['Kamień 2', 'done', 0],
      ['Kamień 3', 'open', 0],
      ['Kamień 4', 'open', 0],
    ]);
    expect(outcome.card.stepList[0]?.doneBy).toBe(AGENT.id);
    expect(outcome.card.stepList[2]?.doneAt).toBeNull();
    expect(outcome.effect.description?.version.version).toBe(1);
    expect(outcome.effect.plan?.version.version).toBe(1);
    expect(outcome.effect.stepOrder?.version).toBe(1);
    expect(outcome.effect.appendedSteps).toHaveLength(4);
    expect(outcome.card.versions.description.updatedByType).toBe('agent');
  });

  it('appends to an existing list, keeps earlier ids and replays the stored effect after a later edit', () => {
    const id = createProject();
    const added = readAddStepCommand({ text: 'Istniejący krok' });
    if (added === undefined) {
      throw new Error('the add command was rejected');
    }
    const firstStep = steps.addStep(OWNER, 'step-1', fingerprintAddStep(id, added), id, added, NOW);
    if (firstStep.result !== 'applied' || firstStep.effect.kind !== 'step') {
      throw new Error('the existing step was not added');
    }
    const existingId = firstStep.effect.step.id;
    const command = commandOf({
      appendSteps: {
        expectedOrderVersion: 1,
        steps: [{ text: 'Nowy kamień', state: 'open' }],
      },
    });
    const fingerprint = fingerprintUpdateProjectContext(id, command);
    const applied = projects.applyContextCommand(AGENT.id, 'ctx-2', fingerprint, id, command, NOW + 1000, AGENT);
    expect(applied.result).toBe('applied');
    if (applied.result !== 'applied') {
      return;
    }
    expect(applied.card.stepList[0]?.id).toBe(existingId);
    expect(applied.card.stepList[0]?.text).toBe('Istniejący krok');
    expect(applied.card.stepOrder.version).toBe(2);

    const later = readFieldCommand('plan', { value: 'Późniejszy plan', expectedVersion: 0 });
    if (later === undefined) {
      throw new Error('the later plan command was rejected');
    }
    projects.applyFieldCommand(OWNER, 'plan-later', fingerprintFieldCommand(id, later), id, later, NOW + 2000);

    const replay = projects.applyContextCommand(AGENT.id, 'ctx-2', fingerprint, id, command, NOW + 3000, AGENT);
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'replayed') {
      return;
    }
    expect(replay.effect).toEqual(applied.effect);
    expect(replay.card.plan).toBe('Późniejszy plan');

    const changed = commandOf({
      appendSteps: {
        expectedOrderVersion: 1,
        steps: [{ text: 'Inny kamień', state: 'open' }],
      },
    });
    expect(
      projects.applyContextCommand(
        AGENT.id,
        'ctx-2',
        fingerprintUpdateProjectContext(id, changed),
        id,
        changed,
        NOW + 4000,
        AGENT,
      ).result,
    ).toBe('idempotency_conflict');
  });

  it('refuses a stale version, a duplicate step and a no-op without writing', () => {
    const id = createProject();
    const stale = commandOf({
      description: { value: 'Nowy opis', expectedVersion: 3 },
    });
    expect(
      projects.applyContextCommand(
        AGENT.id,
        'ctx-stale',
        fingerprintUpdateProjectContext(id, stale),
        id,
        stale,
        NOW + 1000,
        AGENT,
      ).result,
    ).toBe('version_conflict');

    const added = readAddStepCommand({ text: 'Kamień 1' });
    if (added === undefined) {
      throw new Error('the add command was rejected');
    }
    steps.addStep(OWNER, 'step-1', fingerprintAddStep(id, added), id, added, NOW);

    const duplicate = commandOf({
      appendSteps: {
        expectedOrderVersion: 1,
        steps: [{ text: 'Kamień 1', state: 'done' }],
      },
    });
    expect(
      projects.applyContextCommand(
        AGENT.id,
        'ctx-dup',
        fingerprintUpdateProjectContext(id, duplicate),
        id,
        duplicate,
        NOW + 1000,
        AGENT,
      ).result,
    ).toBe('step_conflict');

    const noop = commandOf({
      description: { value: 'Stary opis', expectedVersion: 0 },
    });
    expect(
      projects.applyContextCommand(
        AGENT.id,
        'ctx-noop',
        fingerprintUpdateProjectContext(id, noop),
        id,
        noop,
        NOW + 1000,
        AGENT,
      ).result,
    ).toBe('no_change');

    const card = projects.findCard(id);
    expect(card?.description).toBe('Stary opis');
    expect(card?.versions.description.version).toBe(0);
    expect(card?.stepList).toHaveLength(1);
    expect(projects.findContextCommand(AGENT.id, 'ctx-stale')).toBeUndefined();
    expect(projects.findContextCommand(AGENT.id, 'ctx-dup')).toBeUndefined();
    expect(projects.findContextCommand(AGENT.id, 'ctx-noop')).toBeUndefined();
  });
});
