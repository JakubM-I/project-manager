import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { hashPassword } from '../auth/password.js';
import { OwnerRepository } from '../auth/sessions.js';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import type { HistoryActor } from './history.js';
import { ProjectHistoryRepository } from './history-repository.js';
import { ProjectRepository } from './repository.js';
import { ProjectStepRepository } from './step-repository.js';
import { fingerprintStepState, readStepStateCommand } from './step-request.js';
import type { ProjectStatus } from './project.js';

const OWNER = 'owner';
const NOW = Date.parse('2026-12-31T09:00:00.000Z');
const at = (minutes: number): number => NOW + minutes * 60_000;
const iso = (minutes: number): string => new Date(at(minutes)).toISOString();
const HASH = 'a'.repeat(64);
const AGENT: HistoryActor = { type: 'agent', id: 'token-1', name: 'Codex', source: 'mcp' };

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let steps: ProjectStepRepository;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-tasks-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  steps = new ProjectStepRepository(database);
});

afterEach(() => {
  database.close();
  rmSync(directory, { recursive: true, force: true });
});

function createProject(name: string, status: ProjectStatus = 'active', minute = 0): string {
  const outcome = projects.createProject(
    OWNER, `create-${name}`, HASH, { name, status, description: null, currentState: null }, at(minute),
  );
  if (outcome.result !== 'created') throw new Error('the project was not created');
  return outcome.project.id;
}

function addStep(projectId: string, text: string, minute = 0): string {
  const outcome = steps.addStep(OWNER, `add-${projectId}-${text}`, HASH, projectId, { text }, at(minute));
  if (outcome.result !== 'applied' || outcome.effect.kind !== 'step') throw new Error('the step was not added');
  return outcome.effect.step.id;
}

function setState(
  projectId: string, stepId: string, state: string, expectedVersion: number, minute: number,
  options: { key?: string; actor?: HistoryActor } = {},
) {
  const command = readStepStateCommand({ state, expectedVersion });
  if (command === undefined) throw new Error('the state command was rejected');
  return steps.setStepState(
    OWNER, options.key ?? `state-${stepId}-${minute}`, fingerprintStepState(projectId, stepId, command),
    projectId, stepId, command, at(minute), options.actor,
  );
}

const stepOf = (projectId: string, stepId: string) =>
  projects.findCard(projectId)?.stepList.find((step) => step.id === stepId);
const logRows = () =>
  database
    .prepare("SELECT before_json, after_json, author_id FROM project_change_log WHERE operation = 'set_project_step_state' ORDER BY id")
    .all();

const NO_START = { startedAt: null, startedBy: null, startedByType: null, startedByName: null };
const NO_EXECUTION = { doneAt: null, doneBy: null, doneByType: null, doneByName: null };
const START = (minute: number) => ({ startedAt: iso(minute), startedBy: OWNER, startedByType: 'owner', startedByName: null });

describe('starting a step', () => {
  it('records the start without changing the next step, the progress or the project (T1-2)', () => {
    const id = createProject('Projekt', 'planned');
    addStep(id, 'Pierwszy');
    const second = addStep(id, 'Drugi');
    const before = projects.findCard(id);

    expect(setState(id, second, 'in_progress', 0, 1, { actor: AGENT }).result).toBe('applied');

    const after = projects.findCard(id);
    expect(stepOf(id, second)).toMatchObject({
      state: 'open', version: 1, ...NO_EXECUTION,
      startedAt: iso(1), startedBy: 'token-1', startedByType: 'agent', startedByName: 'Codex',
    });
    expect(after?.steps).toEqual(before?.steps);
    expect(after?.status).toBe('planned');
    expect(after?.stepOrder).toEqual(before?.stepOrder);
  });

  it('moves through every state and keeps or clears the start and the execution (T1-3)', () => {
    const id = createProject('Projekt');
    const step = addStep(id, 'Krok');

    setState(id, step, 'in_progress', 0, 1);
    setState(id, step, 'done', 1, 2);
    expect(stepOf(id, step)).toMatchObject({ state: 'done', version: 2, ...START(1), doneAt: iso(2), doneBy: OWNER });

    setState(id, step, 'in_progress', 2, 3);
    expect(stepOf(id, step)).toMatchObject({ state: 'open', version: 3, ...START(3), ...NO_EXECUTION });

    setState(id, step, 'open', 3, 4);
    expect(stepOf(id, step)).toMatchObject({ state: 'open', version: 4, ...NO_START, ...NO_EXECUTION });

    setState(id, step, 'done', 4, 5);
    expect(stepOf(id, step)).toMatchObject({ state: 'done', ...NO_START, doneAt: iso(5) });
  });

  it('keeps the start when the text or the order changes', () => {
    const id = createProject('Projekt');
    const step = addStep(id, 'Krok');
    const other = addStep(id, 'Inny');
    setState(id, step, 'in_progress', 0, 1);
    steps.setStepText(OWNER, 'text', HASH, id, step, { text: 'Nowa treść', expectedVersion: 1 }, at(2));
    steps.reorderSteps(OWNER, 'order', HASH, id, { stepIds: [other, step], expectedVersion: 2 }, at(3));
    expect(stepOf(id, step)).toMatchObject({ text: 'Nowa treść', state: 'open', ...START(1) });
  });

  it('refuses a completion read before the start and writes nothing (T1-4)', () => {
    const id = createProject('Projekt');
    const step = addStep(id, 'Krok');
    setState(id, step, 'in_progress', 0, 1);
    const stored = stepOf(id, step);

    expect(setState(id, step, 'done', 0, 2)).toMatchObject({
      result: 'version_conflict', target: 'step', expectedVersion: 0,
      currentStep: { version: 1, state: 'open', startedAt: iso(1) },
    });
    expect(stepOf(id, step)).toEqual(stored);
    expect(logRows()).toHaveLength(1);
  });

  it('replays the first result and refuses another state under the same key (T1-5)', () => {
    const id = createProject('Projekt');
    const step = addStep(id, 'Krok');
    const first = setState(id, step, 'in_progress', 0, 1, { key: 'k' });
    setState(id, step, 'done', 1, 2);

    const replay = setState(id, step, 'in_progress', 0, 3, { key: 'k' });
    if (first.result !== 'applied' || replay.result !== 'replayed') throw new Error('expected a replay');
    expect(replay.effect).toEqual(first.effect);
    expect(stepOf(id, step)).toMatchObject({ state: 'done', version: 2 });
    expect(logRows()).toHaveLength(2);
    expect(setState(id, step, 'open', 0, 3, { key: 'k' })).toEqual({ result: 'idempotency_conflict' });
  });

  it('replays a result stored before the start existed (T1-6)', () => {
    const id = createProject('Projekt');
    const step = addStep(id, 'Krok');
    setState(id, step, 'done', 0, 1, { key: 'old' });
    const removed = database
      .prepare(
        `UPDATE project_step_command
         SET result_snapshot = json_remove(result_snapshot, '$.effect.step.startedAt', '$.effect.step.startedBy',
           '$.effect.step.startedByType', '$.effect.step.startedByName')
         WHERE idempotency_key = 'old'`,
      )
      .run();
    expect(removed.changes).toBe(1);
    expect(setState(id, step, 'done', 0, 2, { key: 'old' })).toMatchObject({
      result: 'replayed', effect: { step: { state: 'done', version: 1, ...NO_START } },
    });
  });

  it('accepts only the three documented states', () => {
    for (const state of ['planned', 'started', 'toString', null, 1]) {
      expect(readStepStateCommand({ state, expectedVersion: 0 })).toBeUndefined();
    }
  });
});

describe('the traces of a start', () => {
  it('names the start and its author in the latest activity (T1-8)', () => {
    const id = createProject('Projekt');
    const step = addStep(id, 'Krok');
    setState(id, step, 'in_progress', 0, 1, { actor: AGENT });
    const change = () => projects.readDashboard(5).activity[0]?.change;
    expect(change()).toMatchObject({
      at: iso(1), kind: 'stepStarted', stepText: 'Krok', author: { type: 'agent', id: 'token-1', name: 'Codex' },
    });

    steps.setStepText(OWNER, 'text', HASH, id, step, { text: 'Krok 2', expectedVersion: 1 }, at(2));
    expect(change()).toMatchObject({ at: iso(2), kind: 'stepUpdated', author: { type: 'owner' } });

    setState(id, step, 'done', 2, 3);
    expect(change()).toMatchObject({ at: iso(3), kind: 'stepDone' });
  });

  it('logs only what changed and rolls the step back when the log fails (T1-9)', () => {
    const id = createProject('Projekt');
    const step = addStep(id, 'Krok');
    setState(id, step, 'in_progress', 0, 1);
    setState(id, step, 'done', 1, 2);
    setState(id, step, 'open', 2, 3);
    expect(logRows()).toEqual([
      { before_json: '{"startedAt":null}', after_json: `{"startedAt":"${iso(1)}"}`, author_id: OWNER },
      { before_json: '{"state":"open"}', after_json: '{"state":"done"}', author_id: OWNER },
      { before_json: `{"state":"done","startedAt":"${iso(1)}"}`, after_json: '{"state":"open","startedAt":null}', author_id: OWNER },
    ]);

    const stored = stepOf(id, step);
    database.exec(
      "CREATE TRIGGER reject_log BEFORE INSERT ON project_change_log BEGIN SELECT RAISE(ABORT, 'log failed'); END",
    );
    expect(() => setState(id, step, 'in_progress', 3, 4, { key: 'failed' })).toThrow('log failed');
    expect(stepOf(id, step)).toEqual(stored);
    database.exec('DROP TRIGGER reject_log');
    expect(setState(id, step, 'in_progress', 3, 4, { key: 'failed' }).result).toBe('applied');
  });
});

describe('the tasks read (T1-7)', () => {
  it('lists every project by its latest change and its steps in order', () => {
    const older = createProject('Starszy', 'paused', 0);
    const empty = createProject('Bez kroków', 'planned', 5);
    const finished = createProject('Zakończony', 'done', 6);
    // Two rows without a stored time have no change; they keep the list order at the end.
    for (const id of ['b-legacy', 'a-legacy']) {
      database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run(id, id, 'planned');
    }
    const first = addStep(older, 'Pierwszy', 1);
    const second = addStep(older, 'Drugi', 2);
    const third = addStep(older, 'Trzeci', 3);
    const last = addStep(finished, 'Ostatni', 7);
    setState(finished, last, 'done', 0, 8);
    setState(older, first, 'done', 0, 9);
    setState(older, third, 'in_progress', 0, 10);

    const view = projects.readTasks();
    expect(view.projects).toEqual([
      { id: older, name: 'Starszy', status: 'paused', stepCount: 3, nextStepId: second },
      { id: finished, name: 'Zakończony', status: 'done', stepCount: 1, nextStepId: null },
      { id: empty, name: 'Bez kroków', status: 'planned', stepCount: 0, nextStepId: null },
      { id: 'a-legacy', name: 'a-legacy', status: 'planned', stepCount: 0, nextStepId: null },
      { id: 'b-legacy', name: 'b-legacy', status: 'planned', stepCount: 0, nextStepId: null },
    ]);
    expect(view.tasks.map((task) => [task.id, task.projectId, task.state, task.position, task.version])).toEqual([
      [first, older, 'done', 1, 1],
      [second, older, 'planned', 2, 0],
      [third, older, 'in_progress', 3, 1],
      [last, finished, 'done', 1, 1],
    ]);
    expect(view.tasks[2]).toEqual({
      id: third, projectId: older, text: 'Trzeci', state: 'in_progress', position: 3, version: 1,
      ...START(10), ...NO_EXECUTION,
    });
  });

  it('answers only a signed-in owner and moves a task over HTTP', async () => {
    const id = createProject('Projekt');
    const step = addStep(id, 'Krok');
    const owners = new OwnerRepository(database);
    owners.createAccount(await hashPassword('Synthetic owner password'));

    // The Host rule compares with the configured port, so the port is known first.
    let handler: ReturnType<typeof createApp> | undefined;
    const server: Server = createServer((request, response) => handler?.(request, response));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const { port } = server.address() as AddressInfo;
    handler = createApp({
      owners, projects, steps, history: new ProjectHistoryRepository(database), port,
      now: () => at(1), panelDirectory: join(directory, 'no-panel'),
    });
    const base = `http://127.0.0.1:${port}`;
    const write = { 'content-type': 'application/json', origin: base, 'x-project-manager-request': '1' };

    try {
      const anonymous = await fetch(`${base}/api/tasks`);
      expect(anonymous.status).toBe(401);
      expect(anonymous.headers.get('cache-control')).toBe('no-store');
      expect(await anonymous.text()).not.toContain('Projekt');

      const login = await fetch(`${base}/api/session`, {
        method: 'POST', headers: write, body: JSON.stringify({ password: 'Synthetic owner password' }),
      });
      const cookie = login.headers.get('set-cookie')?.split(';')[0] ?? '';

      const moved = await fetch(`${base}/api/projects/${id}/steps/${step}/state`, {
        method: 'POST',
        headers: { ...write, cookie, 'idempotency-key': 'move-1' },
        body: JSON.stringify({ state: 'in_progress', expectedVersion: 0 }),
      });
      expect(moved.status).toBe(200);
      expect(await moved.json()).toMatchObject({
        result: 'applied', effect: { step: { state: 'open', version: 1, startedAt: iso(1) } },
      });

      const answer = await fetch(`${base}/api/tasks`, { headers: { cookie } });
      expect(answer.status).toBe(200);
      expect(answer.headers.get('cache-control')).toBe('no-store');
      expect(await answer.json()).toEqual(projects.readTasks());
      expect(projects.readTasks().tasks[0]?.state).toBe('in_progress');
      expect((await fetch(`${base}/api/tasks/unknown`, { headers: { cookie } })).status).toBe(404);
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });
});
