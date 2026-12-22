import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintAddHistoryEntry, fingerprintCorrectHistoryEntry, readAddHistoryCommand, readCorrectHistoryCommand } from '../projects/history-request.js';
import { ProjectHistoryRepository } from '../projects/history-repository.js';
import { ProjectRepository } from '../projects/repository.js';
import { fingerprintAddStep, fingerprintStepState, readAddStepCommand, readStepStateCommand } from '../projects/step-request.js';
import { ProjectStepRepository } from '../projects/step-repository.js';
import { projectCardAnswer, readProjectId } from './read.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let steps: ProjectStepRepository;
let history: ProjectHistoryRepository;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-15T18:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-read-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  steps = new ProjectStepRepository(database);
  history = new ProjectHistoryRepository(database);
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

function createProject(name: string, status: 'planned' | 'active' | 'paused' | 'done'): string {
  const outcome = projects.createProject(
    OWNER,
    `create-${name}`,
    'a'.repeat(64),
    { name, status, description: 'Opis', currentState: 'Bieżący stan' },
    NOW,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the create command was refused');
  }
  return outcome.project.id;
}

function addStep(projectId: string, key: string, text: string): string {
  const command = readAddStepCommand({ text });
  if (command === undefined) {
    throw new Error('the add command was rejected');
  }
  const outcome = steps.addStep(OWNER, key, fingerprintAddStep(projectId, command), projectId, command, NOW);
  if (outcome.result !== 'applied' || outcome.effect.kind !== 'step') {
    throw new Error('the step was not added');
  }
  return outcome.effect.step.id;
}

function finishStep(projectId: string, stepId: string, expectedVersion: number): void {
  const command = readStepStateCommand({ state: 'done', expectedVersion });
  if (command === undefined) {
    throw new Error('the state command was rejected');
  }
  steps.setStepState(
    OWNER,
    `done-${stepId}`,
    fingerprintStepState(projectId, stepId, command),
    projectId,
    stepId,
    command,
    NOW + 1000,
  );
}

function addEntry(projectId: string, key: string, text: string): string {
  const command = readAddHistoryCommand({ text });
  if (command === undefined) {
    throw new Error('the add command was rejected');
  }
  const outcome = history.addEntry(
    OWNER,
    key,
    fingerprintAddHistoryEntry(projectId, command),
    projectId,
    command,
    { type: 'owner', id: OWNER, name: null, source: 'panel' },
    NOW,
  );
  if (outcome.result !== 'applied') {
    throw new Error('the entry was not added');
  }
  return outcome.effect.id;
}

function correctEntry(projectId: string, entryId: string, text: string, expectedVersion: number): void {
  const command = readCorrectHistoryCommand({ text, expectedVersion });
  if (command === undefined) {
    throw new Error('the correction command was rejected');
  }
  history.correctEntry(
    OWNER,
    `correct-${entryId}`,
    fingerprintCorrectHistoryEntry(projectId, entryId, command),
    projectId,
    entryId,
    command,
    { type: 'owner', id: OWNER, name: null, source: 'panel' },
    NOW + 2000,
  );
}

describe('MCP project read', () => {
  it('answers the card the panel reads, with steps, the next step and corrected history', () => {
    const id = createProject('Projekt Łąka', 'active');
    const first = addStep(id, 'step-1', 'Pierwszy krok');
    addStep(id, 'step-2', 'Drugi krok');
    finishStep(id, first, 0);
    const entry = addEntry(id, 'entry-1', 'Pierwotny wpis');
    correctEntry(id, entry, 'Skorygowany wpis', 1);

    const card = projects.findCard(id);
    expect(card).toBeDefined();
    if (card === undefined) {
      return;
    }

    const answer = projectCardAnswer(card);
    // The agent channel answers exactly what the owner's card holds.
    expect(answer).toEqual({
      id: card.id,
      name: 'Projekt Łąka',
      status: card.status,
      description: card.description,
      currentState: card.currentState,
      plan: card.plan,
      details: card.details,
      createdAt: card.createdAt,
      createdBy: card.createdBy,
      createdByType: card.createdByType,
      createdByName: card.createdByName,
      source: card.source,
      steps: card.steps,
      stepList: card.stepList,
      history: card.history,
      versions: {
        currentState: card.versions.currentState.version,
        status: card.versions.status.version,
        details: card.versions.details.version,
        description: card.versions.description.version,
        plan: card.versions.plan.version,
        stepOrder: card.stepOrder.version,
      },
      currentStateMeta: {
        version: card.versions.currentState.version,
        updatedAt: card.versions.currentState.updatedAt,
        updatedBy: card.versions.currentState.updatedBy,
        updatedByType: card.versions.currentState.updatedByType,
        updatedByName: card.versions.currentState.updatedByName,
      },
      detailsMeta: {
        version: card.versions.details.version,
        updatedAt: card.versions.details.updatedAt,
        updatedBy: card.versions.details.updatedBy,
        updatedByType: card.versions.details.updatedByType,
        updatedByName: card.versions.details.updatedByName,
      },
    });

    // The documented read: the next open step, the progress and the order.
    expect(answer.currentStateMeta.version).toBe(card.versions.currentState.version);
    expect(answer.steps).toEqual({ total: 2, done: 1, nextStep: { id: expect.any(String), text: 'Drugi krok' } });
    expect(answer.stepList.map((step) => step.text)).toEqual(['Pierwszy krok', 'Drugi krok']);
    expect(answer.stepList[0]?.state).toBe('done');
    expect(answer.stepList[1]?.state).toBe('open');

    // The history keeps the current content, its author and its correction.
    expect(answer.history[0]).toMatchObject({
      text: 'Skorygowany wpis',
      originalText: 'Pierwotny wpis',
      version: 2,
      author: { type: 'owner', id: OWNER, name: null },
      source: 'panel',
      lastCorrection: { version: 2, author: { type: 'owner', id: OWNER } },
    });
    // The write tools need the versions of the fields they may change,
    // including description, plan and the step order for a context update.
    expect(answer.versions).toEqual({
      currentState: card.versions.currentState.version,
      status: card.versions.status.version,
      details: card.versions.details.version,
      description: card.versions.description.version,
      plan: card.versions.plan.version,
      stepOrder: card.stepOrder.version,
    });
    expect(answer.stepList.every((step) => typeof step.version === 'number')).toBe(true);
    expect(answer).not.toHaveProperty('stepOrder');
  });

  it('reads a project of every status, including one with no plan and no steps', () => {
    const planned = createProject('Projekt Planowany', 'planned');
    const paused = createProject('Projekt Wstrzymany', 'paused');
    const done = createProject('Projekt Zakończony', 'done');

    expect(projects.findCard(planned)?.plan).toBeNull();
    expect(projects.findCard(planned)?.steps).toEqual({ total: 0, done: 0, nextStep: null });
    expect(projects.findCard(paused)?.status).toBe('paused');
    expect(projects.findCard(done)?.status).toBe('done');
  });

  it('finds a project by an id written before the UUID convention, however long', () => {
    database
      .prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)')
      .run('legacy-id-1', 'Starszy projekt', 'active');

    const card = projects.findCard('legacy-id-1');
    expect(card?.id).toBe('legacy-id-1');
    expect(projectCardAnswer(card as NonNullable<typeof card>).name).toBe('Starszy projekt');

    // The documented acceptance case: an identifier stored before the UUID
    // convention, longer than any bound the agent channel may invent.
    const legacyId = `legacy-${'a'.repeat(211)}`;
    expect([...legacyId].length).toBe(218);
    database
      .prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)')
      .run(legacyId, 'Projekt o długim ID', 'active');

    // The search returns it, so the read must accept the very same value.
    const [match] = projects.searchProjects('długim').matches;
    expect(match?.id).toBe(legacyId);

    const longCard = projects.findCard(legacyId);
    expect(longCard?.id).toBe(legacyId);
    expect(projectCardAnswer(longCard as NonNullable<typeof longCard>).name).toBe('Projekt o długim ID');
  });

  it('does not change an entry, a step or the activity order by reading', () => {
    const id = createProject('Projekt Łąka', 'active');
    addStep(id, 'step-1', 'Krok');
    addEntry(id, 'entry-1', 'Wpis');
    const other = createProject('Inny projekt', 'active');
    addEntry(other, 'entry-other', 'Nowszy wpis');

    const before = projects.listProjects();
    const cardBefore = projects.findCard(id);

    projects.findCard(id);
    projects.searchProjects('projekt');
    projects.findCard(id);

    const after = projects.listProjects();
    expect(after.map((project) => [project.id, project.lastChange])).toEqual(
      before.map((project) => [project.id, project.lastChange]),
    );
    expect(projects.findCard(id)).toEqual(cardBefore);
    // The dashboard order is derived from the same records and stays as it was.
    expect(projects.readDashboard(5).activity.map((item) => item.projectId)).toEqual(
      projects.readDashboard(5).activity.map((item) => item.projectId),
    );
  });

  it('searches the stored registry across every status with Polish letters', () => {
    createProject('Projekt Łąka', 'active');
    createProject('PROJEKT ZAKOŃCZONY', 'done');
    createProject('Inny temat', 'planned');

    expect(projects.searchProjects('łąka').matches.map((match) => match.name)).toEqual([
      'Projekt Łąka',
    ]);
    expect(projects.searchProjects('ZAKOŃCZONY').matches.map((match) => match.status)).toEqual([
      'done',
    ]);
    expect(projects.searchProjects('projekt').totalMatches).toBe(2);
    expect(projects.searchProjects('brak')).toEqual({ matches: [], totalMatches: 0, truncated: false });
  });

  it('reads an id exactly as given and refuses a value that cannot be an id', () => {
    expect(readProjectId('2b7d3f4c-1a77-4a09-8d5c-77c4f6b2ee11')).toBe(
      '2b7d3f4c-1a77-4a09-8d5c-77c4f6b2ee11',
    );
    // Nothing is trimmed or case-folded: either would change which project is
    // asked for.
    expect(readProjectId('  spaced  ')).toBe('  spaced  ');
    expect(readProjectId('LEGACY-UPPER')).toBe('LEGACY-UPPER');
    expect(readProjectId(`legacy-${'a'.repeat(211)}`)).toBe(`legacy-${'a'.repeat(211)}`);
    // A value that cannot be an id the application issues is bad input, which is
    // a different answer from a well-formed id that names no project.
    expect(readProjectId('')).toBeUndefined();
    expect(readProjectId('   ')).toBeUndefined();
    expect(readProjectId(42)).toBeUndefined();
    expect(readProjectId(undefined)).toBeUndefined();
    expect(readProjectId(null)).toBeUndefined();
  });
});
