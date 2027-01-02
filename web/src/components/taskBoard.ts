import type { ProjectCardView, ProjectStepView, ProjectTasksView, TaskProject, TaskState, TaskView } from '../api';
import { foldForSearch } from './text';

/**
 * The rules of the task board, apart from React: which tasks a filter leaves, how
 * each column orders them and how a confirmed answer changes the loaded board.
 */

export const TASK_COLUMNS: readonly { readonly state: TaskState; readonly label: string }[] = [
  { state: 'planned', label: 'Planowane' },
  { state: 'in_progress', label: 'W realizacji' },
  { state: 'done', label: 'Zakończone' },
];

export function taskColumnLabel(state: TaskState): string {
  return TASK_COLUMNS.find((column) => column.state === state)?.label ?? '';
}

/** How many finished tasks the board shows before "Pokaż starsze". */
export const DONE_LIMIT = 10;

/** The projects the board covers: the planned and active ones, all, or one. */
export type TaskScope =
  | { readonly kind: 'open' }
  | { readonly kind: 'all' }
  | { readonly kind: 'project'; readonly projectId: string };

/** One task with the project it belongs to. */
export interface BoardTask {
  readonly task: TaskView;
  readonly project: TaskProject;
  /** The project's next step, exactly as its card names it. */
  readonly isNext: boolean;
}

/**
 * The tasks the scope and the query leave, in the order the server read them.
 *
 * A task in `keep` stays whatever the criteria say, so a message about it is never
 * filtered away together with the task.
 */
export function selectTasks(
  view: ProjectTasksView,
  scope: TaskScope,
  query: string,
  keep: ReadonlySet<string> = new Set(),
): BoardTask[] {
  const projects = new Map(view.projects.map((project) => [project.id, project]));
  const needle = foldForSearch(query.trim());
  return view.tasks.flatMap((task) => {
    const project = projects.get(task.projectId);
    if (project === undefined) {
      return [];
    }
    const inScope =
      scope.kind === 'all' ||
      (scope.kind === 'project'
        ? scope.projectId === project.id
        : project.status === 'active' || project.status === 'planned');
    const matches =
      foldForSearch(task.text).includes(needle) || foldForSearch(project.name).includes(needle);
    return (inScope && matches) || keep.has(task.id)
      ? [{ task, project, isNext: project.nextStepId === task.id }]
      : [];
  });
}

/** One column's tasks: planned in the read order, the others by their newest change. */
export function columnTasks(tasks: readonly BoardTask[], state: TaskState): BoardTask[] {
  const column = tasks.filter((item) => item.task.state === state);
  if (state === 'planned') {
    return column;
  }
  const at = ({ task }: BoardTask): string => (state === 'done' ? task.doneAt : task.startedAt) ?? '';
  return column.sort((left, right) => (at(left) === at(right) ? 0 : at(left) > at(right) ? -1 : 1));
}

function taskOf(projectId: string, step: ProjectStepView, position: number): TaskView {
  const startedAt = step.startedAt ?? null;
  return {
    id: step.id,
    projectId,
    text: step.text,
    state: step.state === 'done' ? 'done' : startedAt === null ? 'planned' : 'in_progress',
    position,
    version: step.version,
    startedAt,
    startedBy: step.startedBy ?? null,
    startedByType: step.startedByType ?? null,
    startedByName: step.startedByName ?? null,
    doneAt: step.doneAt,
    doneBy: step.doneBy,
    doneByType: step.doneByType ?? null,
    doneByName: step.doneByName ?? null,
  };
}

/** Puts the steps of one project in place of the ones shown, never an older version of a step. */
function replaceProjectTasks(
  view: ProjectTasksView,
  project: TaskProject,
  incoming: readonly TaskView[],
): ProjectTasksView {
  const shown = new Map(view.tasks.map((task) => [task.id, task]));
  const merged = incoming.map((task) => {
    const held = shown.get(task.id);
    return held !== undefined && held.version > task.version ? { ...held, position: task.position } : task;
  });
  return {
    projects: view.projects.map((entry) =>
      entry.id === project.id
        ? {
            ...project,
            stepCount: merged.length,
            nextStepId: merged.find((task) => task.state !== 'done')?.id ?? null,
          }
        : entry,
    ),
    tasks: view.projects.flatMap((entry) =>
      entry.id === project.id ? merged : view.tasks.filter((task) => task.projectId === entry.id),
    ),
  };
}

/** Takes the project's current card, which every confirmed step command answers with. */
export function applyCard(view: ProjectTasksView, card: ProjectCardView): ProjectTasksView {
  const project = view.projects.find((entry) => entry.id === card.id);
  return project === undefined
    ? view
    : replaceProjectTasks(
        view,
        { ...project, name: card.name, status: card.status },
        card.stepList.map((step, index) => taskOf(card.id, step, index + 1)),
      );
}

/** Takes the current version of one step, which a conflict answers with. */
export function applyStep(view: ProjectTasksView, projectId: string, step: ProjectStepView): ProjectTasksView {
  const project = view.projects.find((entry) => entry.id === projectId);
  return project === undefined
    ? view
    : replaceProjectTasks(
        view,
        project,
        view.tasks
          .filter((task) => task.projectId === projectId)
          .map((task) => (task.id === step.id ? taskOf(projectId, step, task.position) : task)),
      );
}
