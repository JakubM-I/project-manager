import type { ProjectStatus, ProjectSummaryView } from './project.js';
import type { ProjectStepView } from './step.js';

/**
 * The tasks of every project.
 *
 * A task is not a record of its own: it is a project step read together with the
 * project it belongs to, so a step added on the card, by an agent or at
 * registration is a task from its first moment.
 */

/** Where a task stands, derived from the step's stored state and start. */
export type TaskState = 'planned' | 'in_progress' | 'done';

export interface TaskView {
  /** The step's id; every step command takes it together with `projectId`. */
  readonly id: string;
  readonly projectId: string;
  readonly text: string;
  readonly state: TaskState;
  /** The place in the project's confirmed step order, counted from 1. */
  readonly position: number;
  /** The version the next command on this step must present. */
  readonly version: number;
  readonly startedAt: string | null;
  readonly startedBy: string | null;
  readonly startedByType: 'owner' | 'agent' | null;
  readonly startedByName: string | null;
  readonly doneAt: string | null;
  readonly doneBy: string | null;
  readonly doneByType: 'owner' | 'agent' | null;
  readonly doneByName: string | null;
}

export interface TaskProject {
  readonly id: string;
  readonly name: string;
  readonly status: ProjectStatus;
  readonly stepCount: number;
  /** The same next step the card shows, or `null` when no step is open. */
  readonly nextStepId: string | null;
}

export interface ProjectTasksView {
  readonly projects: readonly TaskProject[];
  readonly tasks: readonly TaskView[];
}

export function taskStateOf(step: Pick<ProjectStepView, 'state' | 'startedAt'>): TaskState {
  if (step.state === 'done') {
    return 'done';
  }
  return step.startedAt === null ? 'planned' : 'in_progress';
}

/** Joins the project list with the steps: projects in list order, steps in their confirmed order. */
export function buildProjectTasks(
  summaries: readonly ProjectSummaryView[],
  stepsByProject: ReadonlyMap<string, readonly ProjectStepView[]>,
): ProjectTasksView {
  return {
    projects: summaries.map((project) => ({
      id: project.id,
      name: project.name,
      status: project.status,
      stepCount: project.steps.total,
      nextStepId: project.steps.nextStep?.id ?? null,
    })),
    tasks: summaries.flatMap((project) =>
      (stepsByProject.get(project.id) ?? []).map((step, index) => ({
        id: step.id,
        projectId: project.id,
        text: step.text,
        state: taskStateOf(step),
        position: index + 1,
        version: step.version,
        startedAt: step.startedAt,
        startedBy: step.startedBy,
        startedByType: step.startedByType,
        startedByName: step.startedByName,
        doneAt: step.doneAt,
        doneBy: step.doneBy,
        doneByType: step.doneByType,
        doneByName: step.doneByName,
      })),
    ),
  };
}
