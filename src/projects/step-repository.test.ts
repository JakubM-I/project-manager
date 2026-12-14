import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintFieldCommand, readStatusCommand } from './field-request.js';
import { ProjectRepository } from './repository.js';
import {
  fingerprintAddStep,
  fingerprintStepOrder,
  fingerprintStepState,
  fingerprintStepText,
  readAddStepCommand,
  readStepOrderCommand,
  readStepStateCommand,
  readStepTextCommand,
} from './step-request.js';
import { ProjectStepRepository, type StepCommandOutcome } from './step-repository.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let steps: ProjectStepRepository;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-14T09:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-steps-'));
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

function createProject(name = 'Projekt'): string {
  const key = `create-${name}`;
  const outcome = projects.createProject(
    OWNER,
    key,
    'a'.repeat(64),
    { name, status: 'planned', description: null, currentState: null },
    NOW,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the create command was refused');
  }
  return outcome.project.id;
}

function addStep(projectId: string, key: string, text: string): StepCommandOutcome {
  const command = readAddStepCommand({ text });
  if (command === undefined) {
    throw new Error('the add command was rejected');
  }
  return steps.addStep(OWNER, key, fingerprintAddStep(projectId, command), projectId, command, NOW);
}

function doneCommand(expectedVersion: number) {
  const command = readStepStateCommand({ state: 'done', expectedVersion });
  if (command === undefined) {
    throw new Error('the state command was rejected');
  }
  return command;
}

function orderCommand(stepIds: readonly string[], expectedVersion: number) {
  const command = readStepOrderCommand({ stepIds, expectedVersion });
  if (command === undefined) {
    throw new Error('the order command was rejected');
  }
  return command;
}

function stepIdsOf(projectId: string): string[] {
  return projects.findCard(projectId)?.stepList.map((step) => step.id) ?? [];
}

describe('step commands', () => {
  it('starts a project with no steps and a versioned order', () => {
    const id = createProject();
    const card = projects.findCard(id);
    expect(card?.stepList).toEqual([]);
    expect(card?.steps).toEqual({ total: 0, done: 0, nextStep: null });
    expect(card?.stepOrder).toEqual({ version: 0, updatedAt: null, updatedBy: null });
  });

  it('appends a new open step at the end and advances the order version', () => {
    const id = createProject();
    const first = addStep(id, 'add-1', '  Brief projektu  ');
    expect(first.result).toBe('applied');

    const card = projects.findCard(id);
    expect(card?.stepList).toHaveLength(1);
    expect(card?.stepList[0]).toMatchObject({
      text: 'Brief projektu',
      state: 'open',
      version: 0,
      createdBy: OWNER,
      doneAt: null,
      doneBy: null,
    });
    expect(card?.stepOrder.version).toBe(1);
    expect(card?.steps).toEqual({
      total: 1,
      done: 0,
      nextStep: { id: card?.stepList[0]?.id, text: 'Brief projektu' },
    });
    // The list reads the same summary from one query, without a card per project.
    expect(projects.listProjects().find((project) => project.id === id)?.steps).toEqual(card?.steps);
  });

  it('moves the next step to the second one when the first is completed', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    addStep(id, 'add-2', 'Drugi');
    const [first, second] = stepIdsOf(id);
    if (first === undefined || second === undefined) {
      throw new Error('the steps were not stored');
    }

    const outcome = steps.setStepState(
      OWNER,
      'done-1',
      fingerprintStepState(id, first, doneCommand(0)),
      id,
      first,
      doneCommand(0),
      NOW + 1000,
    );
    expect(outcome.result).toBe('applied');

    const card = projects.findCard(id);
    expect(card?.steps).toEqual({
      total: 2,
      done: 1,
      nextStep: { id: second, text: 'Drugi' },
    });
    expect(card?.stepList[0]).toMatchObject({
      state: 'done',
      version: 1,
      doneBy: OWNER,
      doneAt: '2026-12-14T09:00:01.000Z',
      updatedBy: OWNER,
    });
    expect(projects.listProjects().find((project) => project.id === id)?.steps).toEqual(card?.steps);
  });

  it('clears the completion when the step is reopened', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Krok');
    const [stepId] = stepIdsOf(id);
    if (stepId === undefined) {
      throw new Error('the step was not stored');
    }
    steps.setStepState(OWNER, 'done-1', fingerprintStepState(id, stepId, doneCommand(0)), id, stepId, doneCommand(0), NOW);

    const reopen = readStepStateCommand({ state: 'open', expectedVersion: 1 });
    if (reopen === undefined) {
      throw new Error('the state command was rejected');
    }
    const outcome = steps.setStepState(
      OWNER,
      'reopen-1',
      fingerprintStepState(id, stepId, reopen),
      id,
      stepId,
      reopen,
      NOW + 1000,
    );
    expect(outcome.result).toBe('applied');
    const card = projects.findCard(id);
    expect(card?.stepList[0]).toMatchObject({ state: 'open', version: 2, doneAt: null, doneBy: null });
    expect(card?.steps.nextStep?.id).toBe(stepId);
    // The order version is untouched: a state change is not a reorder.
    expect(card?.stepOrder.version).toBe(1);
  });

  it('keeps the step identity across a reorder and still completes the named step', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    addStep(id, 'add-2', 'Drugi');
    addStep(id, 'add-3', 'Trzeci');
    const [first, second, third] = stepIdsOf(id);
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error('the steps were not stored');
    }

    // Read the card before the reorder, as a second session would.
    const before = projects.findCard(id);
    expect(before?.steps.nextStep?.id).toBe(first);

    // A completion read before the reorder presents the step's own version, so
    // moving the step cannot turn it into a conflict.
    const command = orderCommand([third, first, second], before?.stepOrder.version ?? 0);
    const reordered = steps.reorderSteps(
      OWNER,
      'order-1',
      fingerprintStepOrder(id, command),
      id,
      command,
      NOW + 1000,
    );
    expect(reordered.result).toBe('applied');

    const card = projects.findCard(id);
    expect(card?.stepList.map((step) => step.id)).toEqual([third, first, second]);
    // Every append advanced the order version, and the reorder advanced it once more.
    expect(card?.stepOrder.version).toBe(4);
    // Reordering alone changes neither a step's version nor its state.
    expect(card?.stepList.map((step) => step.version)).toEqual([0, 0, 0]);
    expect(card?.steps.nextStep?.id).toBe(third);

    const completion = readStepStateCommand({ state: 'done', expectedVersion: 0 });
    if (completion === undefined) {
      throw new Error('the state command was rejected');
    }
    const completed = steps.setStepState(
      OWNER,
      'done-moved',
      fingerprintStepState(id, first, completion),
      id,
      first,
      completion,
      NOW + 2000,
    );
    expect(completed.result).toBe('applied');
    const after = projects.findCard(id);
    expect(after?.stepList.find((step) => step.id === first)?.state).toBe('done');
    // The completion applied to the named step wherever it now sits; the first
    // open step in the confirmed order (third) is next.
    expect(after?.stepList.map((step) => step.id)).toEqual([third, first, second]);
    expect(after?.steps.nextStep?.id).toBe(third);
  });

  it('refuses a completion based on a version older than a reopen', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Krok');
    const [stepId] = stepIdsOf(id);
    if (stepId === undefined) {
      throw new Error('the step was not stored');
    }
    // Session A reads the open step at version 0, session B completes it.
    const readFirst = doneCommand(0);
    steps.setStepState(OWNER, 'done-b', fingerprintStepState(id, stepId, readFirst), id, stepId, readFirst, NOW);

    const reopen = readStepStateCommand({ state: 'open', expectedVersion: 1 });
    if (reopen === undefined) {
      throw new Error('the state command was rejected');
    }
    steps.setStepState(OWNER, 'reopen-b', fingerprintStepState(id, stepId, reopen), id, stepId, reopen, NOW + 1000);

    // Session A's write still presents version 0 even though the step is open
    // again; the older state must not be accepted.
    const stale = steps.setStepState(
      OWNER,
      'done-a',
      fingerprintStepState(id, stepId, readFirst),
      id,
      stepId,
      readFirst,
      NOW + 2000,
    );
    expect(stale.result).toBe('version_conflict');
    if (stale.result !== 'version_conflict') {
      return;
    }
    expect(stale.target).toBe('step');
    expect(stale.currentStep).toMatchObject({ id: stepId, state: 'open', version: 2 });
    const card = projects.findCard(id);
    expect(card?.stepList[0]).toMatchObject({ state: 'open', version: 2 });
    // The refused key left no success record behind.
    const registered = database
      .prepare('SELECT COUNT(*) AS count FROM project_step_command WHERE idempotency_key = ?')
      .get('done-a') as { count: number };
    expect(registered.count).toBe(0);
  });

  it('refuses an order based on an older order version', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    addStep(id, 'add-2', 'Drugi');
    const [first, second] = stepIdsOf(id);
    if (first === undefined || second === undefined) {
      throw new Error('the steps were not stored');
    }

    const firstOrder = orderCommand([second, first], 2);
    expect(
      steps.reorderSteps(OWNER, 'order-1', fingerprintStepOrder(id, firstOrder), id, firstOrder, NOW).result,
    ).toBe('applied');

    // The same order on the version read before the first write is stale, even
    // though it would produce the same list.
    const stale = orderCommand([second, first], 2);
    const outcome = steps.reorderSteps(OWNER, 'order-2', fingerprintStepOrder(id, stale), id, stale, NOW + 1000);
    expect(outcome.result).toBe('version_conflict');
    if (outcome.result !== 'version_conflict') {
      return;
    }
    expect(outcome.target).toBe('order');
    expect(outcome.currentOrder.version).toBe(3);
    expect(stepIdsOf(id)).toEqual([second, first]);
  });

  it('refuses an order that is not exactly the project steps', () => {
    const id = createProject();
    const other = createProject('Inny');
    addStep(id, 'add-1', 'Pierwszy');
    addStep(id, 'add-2', 'Drugi');
    addStep(other, 'add-3', 'Obcy');
    const mine = stepIdsOf(id);
    const foreign = stepIdsOf(other);
    const [first, second] = mine;
    const [stranger] = foreign;
    if (first === undefined || second === undefined || stranger === undefined) {
      throw new Error('the steps were not stored');
    }

    for (const [key, ids] of [
      ['dup', [first, first]],
      ['foreign', [first, stranger]],
      ['short', [first]],
      ['long', [first, second, first]],
    ] as const) {
      const command = orderCommand(ids, 2);
      const outcome = steps.reorderSteps(OWNER, key, fingerprintStepOrder(id, command), id, command, NOW);
      expect(outcome.result).toBe('invalid_order');
    }
    expect(stepIdsOf(id)).toEqual(mine);
    expect(stepIdsOf(other)).toEqual(foreign);
  });

  it('replays one key without appending a second step and without another order bump', () => {
    const id = createProject();
    const command = readAddStepCommand({ text: 'Krok' });
    if (command === undefined) {
      throw new Error('the add command was rejected');
    }
    const fingerprint = fingerprintAddStep(id, command);
    const first = steps.addStep(OWNER, 'add-1', fingerprint, id, command, NOW);
    const replay = steps.addStep(OWNER, 'add-1', fingerprint, id, command, NOW + 5000);

    expect(first.result).toBe('applied');
    expect(replay.result).toBe('replayed');
    if (first.result !== 'applied' || replay.result !== 'replayed') {
      return;
    }
    // The replayed answer is the recorded effect, identical to the first one.
    expect(replay.effect).toEqual(first.effect);
    const card = projects.findCard(id);
    expect(card?.stepList).toHaveLength(1);
    expect(card?.stepOrder.version).toBe(1);
  });

  it('refuses the same key with a changed command', () => {
    const id = createProject();
    const original = readAddStepCommand({ text: 'Krok' });
    const changed = readAddStepCommand({ text: 'Inny krok' });
    if (original === undefined || changed === undefined) {
      throw new Error('the add command was rejected');
    }
    steps.addStep(OWNER, 'add-1', fingerprintAddStep(id, original), id, original, NOW);
    const outcome = steps.addStep(
      OWNER,
      'add-1',
      fingerprintAddStep(id, changed),
      id,
      changed,
      NOW + 1000,
    );
    expect(outcome).toEqual({ result: 'idempotency_conflict' });
    expect(projects.findCard(id)?.stepList.map((step) => step.text)).toEqual(['Krok']);
  });

  it('keeps steps and their order through a project status change and a restart', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    addStep(id, 'add-2', 'Drugi');
    const ids = stepIdsOf(id);
    const [first, second] = ids;
    if (first === undefined || second === undefined) {
      throw new Error('the steps were not stored');
    }
    const order = orderCommand([second, first], 2);
    expect(
      steps.reorderSteps(OWNER, 'order-1', fingerprintStepOrder(id, order), id, order, NOW).result,
    ).toBe('applied');
    const done = doneCommand(0);
    steps.setStepState(OWNER, 'done-1', fingerprintStepState(id, second, done), id, second, done, NOW);

    const status = readStatusCommand({ value: 'paused', expectedVersion: 0 });
    if (status === undefined) {
      throw new Error('the status command was rejected');
    }
    const paused = projects.applyFieldCommand(OWNER, 'status-1', fingerprintFieldCommand(id, status), id, status, NOW);
    expect(paused.result).toBe('applied');

    const card = projects.findCard(id);
    expect(card?.status).toBe('paused');
    expect(card?.stepList.map((step) => step.id)).toEqual([second, first]);
    expect(card?.stepList[0]?.state).toBe('done');
    expect(card?.steps).toEqual({ total: 2, done: 1, nextStep: { id: first, text: 'Pierwszy' } });

    database.close();
    database = openDatabase(join(directory, 'test.sqlite'));
    projects = new ProjectRepository(database);
    steps = new ProjectStepRepository(database);

    const reopened = projects.findCard(id);
    expect(reopened?.stepList.map((step) => step.id)).toEqual([second, first]);
    expect(reopened?.stepList[0]).toMatchObject({ state: 'done', doneBy: OWNER });
    expect(reopened?.stepOrder.version).toBe(3);

    // The replay still answers its first result after a restart.
    const replay = steps.addStep(
      OWNER,
      'add-1',
      fingerprintAddStep(id, { text: 'Pierwszy' }),
      id,
      { text: 'Pierwszy' },
      NOW + 1000,
    );
    expect(replay.result).toBe('replayed');
    expect(projects.findCard(id)?.stepList).toHaveLength(2);
  });

  it('writes a step text edit on the step version and leaves the order untouched', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    const [stepId] = stepIdsOf(id);
    if (stepId === undefined) {
      throw new Error('the step was not stored');
    }
    const edit = readStepTextCommand({ text: '  Poprawiony krok  ', expectedVersion: 0 });
    if (edit === undefined) {
      throw new Error('the text command was rejected');
    }
    const outcome = steps.setStepText(
      OWNER,
      'text-1',
      fingerprintStepText(id, stepId, edit),
      id,
      stepId,
      edit,
      NOW,
    );
    expect(outcome.result).toBe('applied');
    const card = projects.findCard(id);
    expect(card?.stepList[0]).toMatchObject({ text: 'Poprawiony krok', version: 1 });
    expect(card?.stepOrder.version).toBe(1);
    expect(card?.steps.nextStep?.text).toBe('Poprawiony krok');
  });

  it('answers a missing project and a step of another project without writing', () => {
    const id = createProject();
    const other = createProject('Inny');
    addStep(other, 'add-1', 'Obcy');
    const [stranger] = stepIdsOf(other);
    if (stranger === undefined) {
      throw new Error('the step was not stored');
    }
    const command = doneCommand(0);

    expect(steps.setStepState(OWNER, 'k-1', fingerprintStepState('missing', stranger, command), 'missing', stranger, command, NOW)).toEqual({ result: 'not_found' });
    expect(
      steps.setStepState(
        OWNER,
        'k-2',
        fingerprintStepState(id, stranger, command),
        id,
        stranger,
        command,
        NOW,
      ),
    ).toEqual({ result: 'step_not_found' });
    expect(projects.findCard(other)?.stepList[0]?.state).toBe('open');
  });
});

/**
 * Revision 2: the recorded result of a confirmed command is the command's own
 * effect, not a later read of the project. The checks below replay each command
 * after a second session has changed the data and after a restart, and compare
 * the recorded effect with the current card read separately.
 */
describe('step command results', () => {
  function closeAndReopen(): void {
    database.close();
    database = openDatabase(join(directory, 'test.sqlite'));
    projects = new ProjectRepository(database);
    steps = new ProjectStepRepository(database);
  }

  it('replays an append with the effect and order version it recorded, not the later order', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    const [first] = stepIdsOf(id);
    if (first === undefined) {
      throw new Error('the step was not stored');
    }
    addStep(id, 'add-2', 'Drugi');
    const third = addStep(id, 'add-3', 'Trzeci');
    if (third.result !== 'applied') {
      throw new Error('the append was refused');
    }
    const added = third.effect;
    if (added.kind !== 'step') {
      throw new Error('the append did not name its step');
    }
    const thirdId = added.step.id;
    const [storedFirst, storedSecond, storedThird] = stepIdsOf(id);
    if (storedFirst === undefined || storedSecond === undefined || storedThird === undefined) {
      throw new Error('the steps were not stored');
    }

    // A second session moves the appended step to the front.
    const order = orderCommand([storedThird, storedFirst, storedSecond], 3);
    expect(
      steps.reorderSteps(OWNER, 'order-1', fingerprintStepOrder(id, order), id, order, NOW + 1000).result,
    ).toBe('applied');
    closeAndReopen();

    const replay = steps.addStep(
      OWNER,
      'add-3',
      fingerprintAddStep(id, { text: 'Trzeci' }),
      id,
      { text: 'Trzeci' },
      NOW + 5000,
    );
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'applied' && replay.result !== 'replayed') {
      return;
    }
    // The replayed effect is the one the append recorded: its step and the order
    // version it produced, before the other session moved anything.
    expect(replay.effect).toEqual(added);
    expect(replay.effect.kind).toBe('step');
    if (replay.effect.kind !== 'step') {
      return;
    }
    expect(replay.effect.step.id).toBe(thirdId);
    expect(replay.effect.step.text).toBe('Trzeci');
    expect(replay.effect.step.version).toBe(0);
    expect(replay.effect.orderVersion.version).toBe(3);

    // The current card is a separate read and shows the newer order and version.
    const card = projects.findCard(id);
    expect(card?.stepList.map((step) => step.id)).toEqual([storedThird, storedFirst, storedSecond]);
    expect(card?.stepOrder.version).toBe(4);
    // The replay changed nothing: no step was appended and no version advanced.
    expect(card?.stepList).toHaveLength(3);
  });

  it('replays a text edit with the version it wrote, after a later edit and a restart', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    const [stepId] = stepIdsOf(id);
    if (stepId === undefined) {
      throw new Error('the step was not stored');
    }
    const first = readStepTextCommand({ text: 'Pierwsza wersja', expectedVersion: 0 });
    if (first === undefined) {
      throw new Error('the text command was rejected');
    }
    const applied = steps.setStepText(
      OWNER,
      'text-1',
      fingerprintStepText(id, stepId, first),
      id,
      stepId,
      first,
      NOW,
    );
    if (applied.result !== 'applied') {
      throw new Error('the edit was refused');
    }

    // A second session edits the same step again, on the version the first edit
    // produced, and reorders the list.
    const second = readStepTextCommand({ text: 'Druga wersja', expectedVersion: 1 });
    if (second === undefined) {
      throw new Error('the text command was rejected');
    }
    steps.setStepText(OWNER, 'text-2', fingerprintStepText(id, stepId, second), id, stepId, second, NOW + 1000);
    closeAndReopen();

    const replay = steps.setStepText(
      OWNER,
      'text-1',
      fingerprintStepText(id, stepId, first),
      id,
      stepId,
      first,
      NOW + 5000,
    );
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'applied' && replay.result !== 'replayed') {
      return;
    }
    expect(replay.effect).toEqual(applied.effect);
    if (replay.effect.kind !== 'step') {
      throw new Error('the edit effect is not a step');
    }
    expect(replay.effect.step.text).toBe('Pierwsza wersja');
    expect(replay.effect.step.version).toBe(1);

    const card = projects.findCard(id);
    expect(card?.stepList[0]?.text).toBe('Druga wersja');
    expect(card?.stepList[0]?.version).toBe(2);
  });

  it('replays a state change with the recorded state and completion metadata', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    const [stepId] = stepIdsOf(id);
    if (stepId === undefined) {
      throw new Error('the step was not stored');
    }
    const done = doneCommand(0);
    const completed = steps.setStepState(
      OWNER,
      'done-1',
      fingerprintStepState(id, stepId, done),
      id,
      stepId,
      done,
      NOW,
    );
    if (completed.result !== 'applied') {
      throw new Error('the completion was refused');
    }

    // A second session reopens the step.
    const reopen = readStepStateCommand({ state: 'open', expectedVersion: 1 });
    if (reopen === undefined) {
      throw new Error('the state command was rejected');
    }
    steps.setStepState(OWNER, 'open-1', fingerprintStepState(id, stepId, reopen), id, stepId, reopen, NOW + 1000);
    closeAndReopen();

    const replay = steps.setStepState(
      OWNER,
      'done-1',
      fingerprintStepState(id, stepId, done),
      id,
      stepId,
      done,
      NOW + 5000,
    );
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'applied' && replay.result !== 'replayed') {
      return;
    }
    expect(replay.effect).toEqual(completed.effect);
    if (replay.effect.kind !== 'step') {
      throw new Error('the state effect is not a step');
    }
    expect(replay.effect.step.state).toBe('done');
    expect(replay.effect.step.doneAt).toBe('2026-12-14T09:00:00.000Z');
    expect(replay.effect.step.doneBy).toBe(OWNER);

    // The current card shows the reopened step, not the recorded completion.
    const card = projects.findCard(id);
    expect(card?.stepList[0]).toMatchObject({ state: 'open', version: 2, doneAt: null, doneBy: null });
  });

  it('replays a reorder with the order it wrote, after a later reorder and a restart', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    addStep(id, 'add-2', 'Drugi');
    const [first, second] = stepIdsOf(id);
    if (first === undefined || second === undefined) {
      throw new Error('the steps were not stored');
    }
    const firstOrder = orderCommand([second, first], 2);
    const applied = steps.reorderSteps(
      OWNER,
      'order-1',
      fingerprintStepOrder(id, firstOrder),
      id,
      firstOrder,
      NOW,
    );
    if (applied.result !== 'applied') {
      throw new Error('the reorder was refused');
    }

    // A second session reorders again, back to the original order.
    const secondOrder = orderCommand([first, second], 3);
    steps.reorderSteps(OWNER, 'order-2', fingerprintStepOrder(id, secondOrder), id, secondOrder, NOW + 1000);
    closeAndReopen();

    const replay = steps.reorderSteps(
      OWNER,
      'order-1',
      fingerprintStepOrder(id, firstOrder),
      id,
      firstOrder,
      NOW + 5000,
    );
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'applied' && replay.result !== 'replayed') {
      return;
    }
    expect(replay.effect).toEqual(applied.effect);
    expect(replay.effect).toMatchObject({
      kind: 'order',
      stepIds: [second, first],
      orderVersion: { version: 3, updatedBy: OWNER },
    });

    const card = projects.findCard(id);
    expect(card?.stepList.map((step) => step.id)).toEqual([first, second]);
    expect(card?.stepOrder.version).toBe(4);
  });

  it('keeps the key conflict separate from the version conflict for every command', () => {
    const id = createProject();
    addStep(id, 'add-1', 'Pierwszy');
    const [stepId] = stepIdsOf(id);
    if (stepId === undefined) {
      throw new Error('the step was not stored');
    }
    const done = doneCommand(0);
    steps.setStepState(OWNER, 'state-1', fingerprintStepState(id, stepId, done), id, stepId, done, NOW);

    const other = doneCommand(1);
    expect(
      steps.setStepState(OWNER, 'state-1', fingerprintStepState(id, stepId, other), id, stepId, other, NOW + 1000),
    ).toEqual({ result: 'idempotency_conflict' });
    // A stale version under a fresh key is still a version conflict.
    const stale = doneCommand(0);
    const staleOutcome = steps.setStepState(
      OWNER,
      'state-2',
      fingerprintStepState(id, stepId, stale),
      id,
      stepId,
      stale,
      NOW + 2000,
    );
    expect(staleOutcome.result).toBe('version_conflict');
  });
});
