import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OWNER_ID } from '../auth/sessions.js';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintFieldCommand, readStatusCommand } from './field-request.js';
import type { HistoryActor } from './history.js';
import { ProjectHistoryRepository } from './history-repository.js';
import {
  fingerprintAddHistoryEntry,
  fingerprintCorrectHistoryEntry,
  readAddHistoryCommand,
  readCorrectHistoryCommand,
} from './history-request.js';
import { ProjectRepository } from './repository.js';
import {
  fingerprintAddStep,
  fingerprintStepState,
  readAddStepCommand,
  readStepStateCommand,
} from './step-request.js';
import { ProjectStepRepository } from './step-repository.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let steps: ProjectStepRepository;
let history: ProjectHistoryRepository;

const OWNER = OWNER_ID;
const NOW = Date.parse('2026-12-14T09:00:00.000Z');
const MINUTE = 60_000;

const PANEL_ACTOR: HistoryActor = { type: 'owner', id: OWNER, name: null, source: 'panel' };

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-dashboard-'));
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

function createProject(name: string, nowMs = NOW, status: 'planned' | 'active' = 'planned'): string {
  const outcome = projects.createProject(
    OWNER,
    `create-${name}`,
    'a'.repeat(64),
    { name, status, description: null, currentState: null },
    nowMs,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the create command was refused');
  }
  return outcome.project.id;
}

function setStatus(
  projectId: string,
  key: string,
  value: 'planned' | 'active' | 'paused' | 'done',
  expectedVersion: number,
  nowMs: number,
): 'applied' | 'replayed' | 'version_conflict' {
  const command = readStatusCommand({ value, expectedVersion });
  if (command === undefined) {
    throw new Error('the status command was rejected');
  }
  const outcome = projects.applyFieldCommand(
    OWNER,
    key,
    fingerprintFieldCommand(projectId, command),
    projectId,
    command,
    nowMs,
  );
  if (outcome.result === 'applied' || outcome.result === 'replayed' || outcome.result === 'version_conflict') {
    return outcome.result;
  }
  throw new Error(`the status command answered ${outcome.result}`);
}

function addEntry(projectId: string, key: string, text: string, nowMs: number): string {
  const command = readAddHistoryCommand({ text });
  if (command === undefined) {
    throw new Error('the history command was rejected');
  }
  const outcome = history.addEntry(
    OWNER,
    key,
    fingerprintAddHistoryEntry(projectId, command),
    projectId,
    command,
    PANEL_ACTOR,
    nowMs,
  );
  if (outcome.result !== 'applied') {
    throw new Error(`the history command answered ${outcome.result}`);
  }
  return outcome.effect.id;
}

function correctEntry(
  projectId: string,
  entryId: string,
  key: string,
  text: string,
  expectedVersion: number,
  actor: HistoryActor,
  nowMs: number,
): void {
  const command = readCorrectHistoryCommand({ text, expectedVersion });
  if (command === undefined) {
    throw new Error('the correction command was rejected');
  }
  const outcome = history.correctEntry(
    OWNER,
    key,
    fingerprintCorrectHistoryEntry(projectId, entryId, command),
    projectId,
    entryId,
    command,
    actor,
    nowMs,
  );
  if (outcome.result !== 'applied') {
    throw new Error(`the correction command answered ${outcome.result}`);
  }
}

function addStep(projectId: string, key: string, text: string, nowMs: number) {
  const command = readAddStepCommand({ text });
  if (command === undefined) {
    throw new Error('the step command was rejected');
  }
  const outcome = steps.addStep(
    OWNER,
    key,
    fingerprintAddStep(projectId, command),
    projectId,
    command,
    nowMs,
  );
  if (outcome.result !== 'applied' && outcome.result !== 'replayed') {
    throw new Error(`the step command answered ${outcome.result}`);
  }
  return outcome.effect;
}

function completeStep(projectId: string, key: string, stepId: string, nowMs: number): void {
  const command = readStepStateCommand({ state: 'done', expectedVersion: 0 });
  if (command === undefined) {
    throw new Error('the state command was rejected');
  }
  const outcome = steps.setStepState(
    OWNER,
    key,
    fingerprintStepState(projectId, stepId, command),
    projectId,
    stepId,
    command,
    nowMs,
  );
  if (outcome.result !== 'applied') {
    throw new Error(`the state command answered ${outcome.result}`);
  }
}

describe('dashboard projection', () => {
  it('names the creation as the newest change of a project nobody has written since', () => {
    const id = createProject('Projekt');
    const dashboard = projects.readDashboard(5);

    expect(dashboard.registryCount).toBe(1);
    expect(dashboard.activity).toHaveLength(1);
    const [item] = dashboard.activity;
    expect(item?.projectId).toBe(id);
    expect(item?.change.kind).toBe('created');
    expect(item?.change.at).toBe('2026-12-14T09:00:00.000Z');
    expect(item?.change.author).toEqual({ type: 'owner', id: OWNER, name: null });
  });

  it('names the agent that created a card, including after the token is gone from later writes', () => {
    const outcome = projects.createProject(
      'token-1',
      'create-agent',
      'b'.repeat(64),
      { name: 'Karta agenta', status: 'planned', description: null, currentState: null },
      NOW,
      { author: { type: 'agent', id: 'token-1', name: 'Codex', source: 'mcp' } },
    );
    if (outcome.result === 'conflict') {
      throw new Error('the create command was refused');
    }
    const dashboard = projects.readDashboard(5);
    expect(dashboard.activity[0]?.change.author).toEqual({
      type: 'agent',
      id: 'token-1',
      name: 'Codex',
    });
    expect(projects.findCard(outcome.project.id)?.createdByName).toBe('Codex');
  });

  it('keeps only active projects in the active section and all statuses in the registry count', () => {
    createProject('Aktywny', NOW, 'active');
    createProject('Planowany', NOW + MINUTE, 'planned');
    const paused = createProject('Wstrzymany', NOW + 2 * MINUTE, 'planned');
    setStatus(paused, 'status-1', 'paused', 0, NOW + 3 * MINUTE);

    const dashboard = projects.readDashboard(5);
    expect(dashboard.registryCount).toBe(3);
    expect(dashboard.active.map((project) => project.name)).toEqual(['Aktywny']);
    // The paused project keeps its change in the activity list.
    expect(dashboard.activity.map((item) => item.projectName)).toEqual([
      'Wstrzymany',
      'Planowany',
      'Aktywny',
    ]);
  });

  it('orders the activity by the stored change time, most recent first', () => {
    createProject('Starszy', NOW);
    const newer = createProject('Nowszy', NOW - MINUTE);
    setStatus(newer, 'status-1', 'active', 0, NOW + MINUTE);

    const dashboard = projects.readDashboard(5);
    expect(dashboard.activity.map((item) => item.projectName)).toEqual(['Nowszy', 'Starszy']);
  });

  it('resolves a tie between two projects deterministically', () => {
    const first = createProject('B', NOW);
    const second = createProject('A', NOW);

    const one = projects.readDashboard(5);
    const two = projects.readDashboard(5);
    expect(one.activity.map((item) => item.projectId)).toEqual(two.activity.map((item) => item.projectId));
    // Equal times fall back to the project id, so the answer never depends on the
    // order SQLite happened to return the rows in.
    expect(one.activity.map((item) => item.projectId)).toEqual([first, second].sort());
  });

  it('shows at most five distinct projects and names the newest change of each', () => {
    for (let index = 0; index < 7; index += 1) {
      createProject(`Projekt ${index}`, NOW + index * MINUTE);
    }

    const dashboard = projects.readDashboard(5);
    expect(dashboard.registryCount).toBe(7);
    expect(dashboard.activity).toHaveLength(5);
    expect(dashboard.activity.map((item) => item.projectName)).toEqual([
      'Projekt 6',
      'Projekt 5',
      'Projekt 4',
      'Projekt 3',
      'Projekt 2',
    ]);
  });

  it('keeps the activity unchanged by a read, a refused write and a confirmed replay', () => {
    const id = createProject('Projekt');
    setStatus(id, 'status-1', 'active', 0, NOW + MINUTE);
    const before = projects.readDashboard(5);

    // A read of the list and of a card is not an event.
    projects.listProjects();
    projects.findCard(id);
    expect(projects.readDashboard(5)).toEqual(before);

    // A stale draft writes nothing and leaves the stored change as it was.
    expect(setStatus(id, 'status-2', 'paused', 0, NOW + 5 * MINUTE)).toBe('version_conflict');
    expect(projects.readDashboard(5)).toEqual(before);

    // A confirmed command replayed under its own key answers its stored result
    // without advancing the recorded change.
    expect(setStatus(id, 'status-1', 'active', 0, NOW + 9 * MINUTE)).toBe('replayed');
    expect(projects.readDashboard(5)).toEqual(before);
  });

  it('reports the newest change of a project whose earlier write is also stored', () => {
    const id = createProject('Projekt');
    addEntry(id, 'entry-1', 'Rozpoczęto analizę', NOW + MINUTE);
    setStatus(id, 'status-1', 'active', 0, NOW + 2 * MINUTE);

    const summary = projects.listProjects().find((project) => project.id === id);
    expect(summary?.lastChange).toEqual({
      at: '2026-12-14T09:02:00.000Z',
      author: { type: 'owner', id: OWNER, name: null },
      kind: 'field',
      field: 'status',
      fieldValue: 'active',
      stepText: null,
      text: null,
    });
  });

  it('keeps a project without a stored date in the registry, without inventing a change', () => {
    // A project stored before the metadata migration: schema defaults only.
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('legacy-1', 'Starszy wpis', 'active');

    const dashboard = projects.readDashboard(5);
    expect(dashboard.registryCount).toBe(1);
    expect(dashboard.active.map((project) => project.id)).toEqual(['legacy-1']);
    expect(dashboard.activity).toEqual([]);
    expect(projects.listProjects()[0]?.lastChange).toBeNull();
  });

  it('keeps the list fields, the order and the step summary the earlier contract carried', () => {
    const id = createProject('Projekt', NOW);
    const [summary] = projects.listProjects();
    const project = projects.findProject(id);

    // The earlier contract is unchanged: the same names, order and null rules,
    // with the change as the only field added at the end.
    expect(Object.keys(summary ?? {})).toEqual([...Object.keys(project ?? {}), 'lastChange']);
    expect(summary).toMatchObject({ ...project });
    expect(summary?.steps).toEqual(project?.steps);
  });

  it('names an appended step and a completed step as what the stored row still evidences', () => {
    const id = createProject('Projekt', NOW);
    const effect = addStep(id, 'step-1', 'Specyfikacja', NOW + MINUTE);
    if (effect.kind !== 'step') {
      throw new Error('the append did not answer a step');
    }

    // Appending advances the order version at the same instant; the step row is
    // the more specific record of that instant.
    const afterAppend = projects.listProjects()[0]?.lastChange;
    expect(afterAppend).toEqual({
      at: '2026-12-14T09:01:00.000Z',
      author: { type: 'owner', id: OWNER, name: null },
      kind: 'stepAdded',
      field: null,
      fieldValue: null,
      stepText: 'Specyfikacja',
      text: null,
    });

    completeStep(id, 'step-1-state', effect.step.id, NOW + 2 * MINUTE);
    expect(projects.listProjects()[0]?.lastChange).toEqual({
      at: '2026-12-14T09:02:00.000Z',
      author: { type: 'owner', id: OWNER, name: null },
      kind: 'stepDone',
      field: null,
      fieldValue: null,
      stepText: 'Specyfikacja',
      text: null,
    });
  });

  it('lists projects by their latest change on every read (M-008 T3-1, T3-2)', () => {
    const oldest = createProject('Projekt pierwszy', NOW, 'active');
    const middle = createProject('Projekt drugi', NOW + MINUTE, 'active');
    const newest = createProject('Projekt trzeci', NOW + 2 * MINUTE);
    for (const id of ['b-legacy', 'a-legacy']) {
      database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run(id, id, 'active');
    }
    const search = () => projects.searchProjects('projekt').matches.map((match) => match.id);
    const searched = search();
    addEntry(oldest, 'entry-1', 'Najnowszy wpis', NOW + 3 * MINUTE);

    const expected = [oldest, newest, middle, 'a-legacy', 'b-legacy'];
    const order = () => projects.listProjects().map((project) => project.id);
    expect(order()).toEqual(expected);
    projects.findCard(middle);
    expect(order()).toEqual(expected);
    expect(projects.readDashboard(5).active.map((project) => project.id)).toEqual(
      expected.filter((id) => id !== newest),
    );
    expect(searched).toEqual([newest, middle, oldest]);
    expect(search()).toEqual(searched);
  });

  it('keeps the activity of a paused project while leaving the active section to active ones', () => {
    const id = createProject('Projekt', NOW, 'active');
    setStatus(id, 'status-1', 'paused', 0, NOW + MINUTE);

    const dashboard = projects.readDashboard(5);
    expect(dashboard.active).toEqual([]);
    expect(dashboard.activity.map((item) => `${item.projectName}:${item.change.fieldValue}`)).toEqual([
      'Projekt:paused',
    ]);
    expect(projects.listProjects().map((project) => project.status)).toEqual(['paused']);
  });

  it('answers the stored status a field write recorded, and no value for a section with links', () => {
    const id = createProject('Projekt', NOW);
    setStatus(id, 'status-1', 'active', 0, NOW + MINUTE);
    expect(projects.listProjects()[0]?.lastChange?.fieldValue).toBe('active');

    // A section whose value is a text plus links stores JSON; the projection keeps
    // the operation and leaves the content out instead of quoting it.
    const outcome = projects.applyFieldCommand(
      OWNER,
      'details-1',
      fingerprintFieldCommand(id, {
        field: 'details',
        expectedVersion: 0,
        details: { text: 'Repozytorium', links: [{ label: 'Repo', url: 'https://example.com/repo' }] },
      }),
      id,
      {
        field: 'details',
        expectedVersion: 0,
        details: { text: 'Repozytorium', links: [{ label: 'Repo', url: 'https://example.com/repo' }] },
      },
      NOW + 2 * MINUTE,
    );
    expect(outcome.result).toBe('applied');
    expect(projects.listProjects()[0]?.lastChange).toEqual({
      at: '2026-12-14T09:02:00.000Z',
      author: { type: 'owner', id: OWNER, name: null },
      kind: 'field',
      field: 'details',
      fieldValue: null,
      stepText: null,
      text: null,
    });
  });

  it('takes the text, author and time of the newest correction of one entry at an equal instant', () => {
    const id = createProject('Projekt', NOW);
    const entryId = addEntry(id, 'entry-1', 'Pierwsza treść', NOW + MINUTE);

    // Two corrections of the same entry carrying the same stored time: version 2 by
    // an agent and version 3 by the owner. The later version is the newer record and
    // is also the one the card shows, so the projection must name it in full.
    const agent: HistoryActor = { type: 'agent', id: 'agent-test', name: 'Test Agent', source: 'panel' };
    const sameInstant = NOW + 2 * MINUTE;
    correctEntry(id, entryId, 'correct-1', 'Pierwsza korekta', 1, agent, sameInstant);
    correctEntry(id, entryId, 'correct-2', 'Druga korekta', 2, PANEL_ACTOR, sameInstant);

    const [summary] = projects.listProjects();
    expect(summary?.lastChange).toEqual({
      at: '2026-12-14T09:02:00.000Z',
      // The author, the time and the text all describe version 3, the record the
      // card answers for this entry.
      author: { type: 'owner', id: OWNER, name: null },
      kind: 'historyCorrection',
      field: null,
      fieldValue: null,
      stepText: null,
      text: 'Druga korekta',
    });

    // The same one record serves the dashboard, so the list row and its activity
    // entry can never name different authors or different content.
    const dashboard = projects.readDashboard(5);
    expect(dashboard.activity[0]?.change).toEqual(summary?.lastChange);

    // And it is the record the card shows for that entry: the text the entry now
    // holds, together with the newest correction's author and time.
    const newestEntry = projects.findCard(id)?.history[0];
    expect(newestEntry?.text).toBe('Druga korekta');
    expect(summary?.lastChange?.text).toBe(newestEntry?.text);
    expect(summary?.lastChange?.author).toEqual(newestEntry?.lastCorrection?.author);
    expect(summary?.lastChange?.at).toBe(newestEntry?.lastCorrection?.createdAt);
  });

  it('names the earlier correction with its own author and the content it produced', () => {
    const id = createProject('Projekt', NOW);
    const entryId = addEntry(id, 'entry-1', 'Pierwsza treść', NOW + MINUTE);
    const agent: HistoryActor = { type: 'agent', id: 'agent-test', name: 'Test Agent', source: 'panel' };

    // The agent's correction is the only stored change after the entry, so it must
    // keep its own identity and the content that correction produced.
    correctEntry(id, entryId, 'correct-1', 'Treść od agenta', 1, agent, NOW + 2 * MINUTE);

    expect(projects.listProjects()[0]?.lastChange).toEqual({
      at: '2026-12-14T09:02:00.000Z',
      author: { type: 'agent', id: 'agent-test', name: 'Test Agent' },
      kind: 'historyCorrection',
      field: null,
      fieldValue: null,
      stepText: null,
      text: 'Treść od agenta',
    });

    // A later correction at a later instant becomes the newest change in full.
    correctEntry(id, entryId, 'correct-2', 'Treść od właściciela', 2, PANEL_ACTOR, NOW + 3 * MINUTE);
    expect(projects.listProjects()[0]?.lastChange).toEqual({
      at: '2026-12-14T09:03:00.000Z',
      author: { type: 'owner', id: OWNER, name: null },
      kind: 'historyCorrection',
      field: null,
      fieldValue: null,
      stepText: null,
      text: 'Treść od właściciela',
    });
  });

  it('keeps an entry event with the text its own author wrote, not the corrected content', () => {
    const id = createProject('Projekt', NOW);
    const entryId = addEntry(id, 'entry-1', 'Pierwotny wpis', NOW + MINUTE);
    correctEntry(id, entryId, 'correct-1', 'Poprawiony wpis', 1, PANEL_ACTOR, NOW + 2 * MINUTE);

    // Removing the correction leaves the entry as the newest stored event, and it
    // must describe itself: the original author, the creation time and that text.
    database.prepare('DELETE FROM project_history_correction WHERE entry_id = ?').run(entryId);
    expect(projects.listProjects()[0]?.lastChange).toEqual({
      at: '2026-12-14T09:01:00.000Z',
      author: { type: 'owner', id: OWNER, name: null },
      kind: 'historyEntry',
      field: null,
      fieldValue: null,
      stepText: null,
      text: 'Pierwotny wpis',
    });
  });

  it('describes an older correction with the content it produced when timestamps run backwards', () => {
    const id = createProject('Projekt', NOW);
    const entryId = addEntry(id, 'entry-1', 'Pierwotny wpis', NOW + MINUTE);
    correctEntry(id, entryId, 'correct-1', 'Treść wersji 2', 1, PANEL_ACTOR, NOW + 2 * MINUTE);
    correctEntry(id, entryId, 'correct-2', 'Treść wersji 3', 2, PANEL_ACTOR, NOW + 3 * MINUTE);

    // No constraint keeps one entry's correction times monotonic, so a clock that
    // moved backwards can leave version 2 as the newest record. The projection then
    // still names that version's own content — what version 3 replaced — instead of
    // the entry's current text, which belongs to version 3.
    database
      .prepare('UPDATE project_history_correction SET created_at = ? WHERE entry_id = ? AND version = 2')
      .run(new Date(NOW + 9 * MINUTE).toISOString(), entryId);

    expect(projects.listProjects()[0]?.lastChange).toEqual({
      at: '2026-12-14T09:09:00.000Z',
      author: { type: 'owner', id: OWNER, name: null },
      kind: 'historyCorrection',
      field: null,
      fieldValue: null,
      stepText: null,
      text: 'Treść wersji 2',
    });
  });
});
