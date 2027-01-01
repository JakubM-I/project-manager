import { describe, expect, it } from 'vitest';
import type { ProjectCardView, ProjectStatus, ProjectStepView, ProjectTasksView, TaskState, TaskView } from '../api';
import { applyCard, applyStep, columnTasks, selectTasks } from './taskBoard';

const at = (hour: number): string => `2026-12-31T${String(hour).padStart(2, '0')}:00:00.000Z`;

function task(id: string, projectId: string, state: TaskState, hour = 0, version = 0): TaskView {
  return {
    id, projectId, text: `Zadanie ${id}`, state, position: 1, version,
    startedAt: state === 'in_progress' ? at(hour) : null, startedBy: null, startedByType: null, startedByName: null,
    doneAt: state === 'done' ? at(hour) : null, doneBy: null, doneByType: null, doneByName: null,
  };
}

const project = (id: string, name: string, status: ProjectStatus, nextStepId: string | null) =>
  ({ id, name, status, stepCount: 2, nextStepId });

const VIEW: ProjectTasksView = {
  projects: [
    project('a', 'Łódź', 'active', 'a2'),
    project('b', 'Plan', 'planned', 'b1'),
    project('c', 'Wstrzymany', 'paused', 'c1'),
  ],
  tasks: [
    task('a1', 'a', 'done', 1), task('a2', 'a', 'in_progress', 3), task('a3', 'a', 'planned'),
    task('b1', 'b', 'planned'), task('b2', 'b', 'in_progress', 5), task('c1', 'c', 'planned'),
  ],
};

const step = (id: string, version: number, extra: Partial<ProjectStepView> = {}): ProjectStepView => ({
  id, text: `Krok ${id}`, state: 'open', version, createdAt: at(0), createdBy: 'owner',
  updatedAt: null, updatedBy: null, doneAt: null, doneBy: null, ...extra,
});

const ids = (items: readonly { task: TaskView }[]) => items.map((item) => item.task.id);

describe('the task board', () => {
  it('covers planned and active projects unless asked for more', () => {
    expect(ids(selectTasks(VIEW, { kind: 'open' }, ''))).toEqual(['a1', 'a2', 'a3', 'b1', 'b2']);
    expect(ids(selectTasks(VIEW, { kind: 'all' }, ''))).toHaveLength(6);
    expect(ids(selectTasks(VIEW, { kind: 'project', projectId: 'c' }, ''))).toEqual(['c1']);
  });

  it('searches the task and its project with Polish letters, and keeps a task with a message', () => {
    expect(ids(selectTasks(VIEW, { kind: 'open' }, '  łÓDŹ '))).toEqual(['a1', 'a2', 'a3']);
    expect(ids(selectTasks(VIEW, { kind: 'open' }, 'zadanie B1'))).toEqual(['b1']);
    expect(ids(selectTasks(VIEW, { kind: 'open' }, 'b1', new Set(['c1'])))).toEqual(['b1', 'c1']);
  });

  it('keeps the read order in planned and puts the newest first elsewhere', () => {
    const all = selectTasks(VIEW, { kind: 'open' }, '');
    expect(ids(columnTasks(all, 'planned'))).toEqual(['a3', 'b1']);
    expect(ids(columnTasks(all, 'in_progress'))).toEqual(['b2', 'a2']);
    expect(all.filter((item) => item.isNext).map((item) => item.task.id)).toEqual(['a2', 'b1']);
  });

  it('takes a confirmed card without going back to an older step', () => {
    const held = { ...VIEW, tasks: VIEW.tasks.map((entry) => (entry.id === 'a3' ? { ...entry, version: 4 } : entry)) };
    const card = {
      id: 'a', name: 'Nowa nazwa', status: 'paused',
      stepList: [
        step('a2', 2, { state: 'done', doneAt: at(9), doneBy: 'owner' }),
        step('a3', 3, { startedAt: at(8) }), step('a1', 1), step('a4', 0),
      ],
    } as unknown as ProjectCardView;
    const next = applyCard(held, card);
    expect(next.projects[0]).toEqual({ id: 'a', name: 'Nowa nazwa', status: 'paused', stepCount: 4, nextStepId: 'a3' });
    expect(next.tasks.slice(0, 4).map((entry) => [entry.id, entry.state, entry.position, entry.version])).toEqual([
      ['a2', 'done', 1, 2], ['a3', 'planned', 2, 4], ['a1', 'planned', 3, 1], ['a4', 'planned', 4, 0],
    ]);
    expect(next.tasks.slice(4)).toEqual(VIEW.tasks.slice(3));
    expect(next.projects.slice(1)).toEqual(VIEW.projects.slice(1));
  });

  it('takes the current step of a conflict', () => {
    const next = applyStep(VIEW, 'b', step('b1', 1, { startedAt: at(7), startedBy: 'x' }));
    expect(next.tasks.find((entry) => entry.id === 'b1')).toMatchObject({ state: 'in_progress', version: 1, startedAt: at(7) });
    expect(next.projects[1]?.nextStepId).toBe('b1');
    expect(next.tasks).toHaveLength(6);
  });
});
