/**
 * The step model every reader of a project uses.
 *
 * A step is either open or done, and the card and the list derive the same next
 * step and the same progress from one ordered list by {@link summarizeSteps},
 * so the two views cannot disagree about what comes next.
 */

/** The two stored step states. A command always names one of them explicitly. */
export const STEP_STATES = ['open', 'done'] as const;

export type StepState = (typeof STEP_STATES)[number];

/**
 * The states a command can ask for.
 *
 * `in_progress` is not a stored state: it is an open step with a recorded start,
 * so the next step and the progress keep counting it as open.
 */
export const STEP_TARGET_STATES = ['open', 'in_progress', 'done'] as const;

export type StepTargetState = (typeof STEP_TARGET_STATES)[number];

/** Upper bound on a step's text, counted in Unicode code points. */
export const STEP_TEXT_MAX_CHARACTERS = 4000;

export function isStepState(value: unknown): value is StepState {
  return typeof value === 'string' && (STEP_STATES as readonly string[]).includes(value);
}

export function isStepTargetState(value: unknown): value is StepTargetState {
  return typeof value === 'string' && (STEP_TARGET_STATES as readonly string[]).includes(value);
}

/** The step the card shows as next: enough to name it and to act on that id. */
export interface ProjectStepReference {
  readonly id: string;
  readonly text: string;
}

/**
 * What both the card and the list show about the steps of one project.
 *
 * `nextStep` is the first open step in the confirmed order; `null` means there
 * is no open step, which covers both "no steps at all" (`total` is 0) and
 * "every step is done" (`total` equals `done`).
 */
export interface ProjectStepSummary {
  readonly total: number;
  readonly done: number;
  readonly nextStep: ProjectStepReference | null;
}

/**
 * The version of one project's step order.
 *
 * Version `0` with no author and no time means no command has changed the order
 * yet: the steps are in the order they were added.
 */
export interface ProjectStepVersion {
  readonly version: number;
  readonly updatedAt: string | null;
  readonly updatedBy: string | null;
}

/**
 * One step as the card reads it.
 *
 * The list arrives in the confirmed order, so the position is the index; the
 * independent `version` is what an edit or a state change must present.
 */
export interface ProjectStepView {
  readonly id: string;
  readonly text: string;
  readonly state: StepState;
  readonly version: number;
  /** Creation time as an ISO 8601 UTC string. */
  readonly createdAt: string;
  /** The author recorded with the creation. */
  readonly createdBy: string;
  /** Time of the last content or state change, or `null` when never changed. */
  readonly updatedAt: string | null;
  /** Author of the last content or state change, or `null` when never changed. */
  readonly updatedBy: string | null;
  /** Stored author type of the last change, or `null` when the record names none. */
  readonly updatedByType: 'owner' | 'agent' | null;
  /** Agent client name of the last change, or `null` for the owner and older rows. */
  readonly updatedByName: string | null;
  /**
   * When the step was last started, or `null` when it has not been.
   *
   * An open step with a start is in progress. A done step keeps the start it had.
   */
  readonly startedAt: string | null;
  /** Who recorded that start, or `null` when there is none. */
  readonly startedBy: string | null;
  /** Stored author type of the start, or `null` when there is none. */
  readonly startedByType: 'owner' | 'agent' | null;
  /** Agent client name of the start, or `null` for the owner. */
  readonly startedByName: string | null;
  /** When the current execution was recorded, or `null` while the step is open. */
  readonly doneAt: string | null;
  /** Who recorded the current execution, or `null` while the step is open. */
  readonly doneBy: string | null;
  /** Stored author type of the current execution, or `null` while the step is open. */
  readonly doneByType: 'owner' | 'agent' | null;
  /** Agent client name of the current execution, or `null` for the owner. */
  readonly doneByName: string | null;
}

/**
 * One step as a create recorded it.
 *
 * It names exactly what the create wrote — the stable id, the text and the
 * state — and nothing a later command produced. The create's stored result keeps
 * this list, so a replay repeats the steps the owner accepted even after the
 * card's steps were edited, reordered or completed since.
 */
export interface ProjectStepSnapshot {
  readonly id: string;
  readonly text: string;
  readonly state: StepState;
}

/**
 * What one confirmed step command produced, in the terms the register stores.
 *
 * This is the durable result of the command itself, not a later read of the
 * project: a text edit or a state change answers with the step as that command
 * left it, a reorder answers with the order it wrote, and an append answers with
 * the step it inserted together with the order version it produced. A replay of
 * the same command under the same key therefore answers exactly this effect, even
 * after another session has moved the step or changed it again.
 *
 * The order version travels with every step effect because every step write is
 * ordered data too: an append advances it, while a text edit or a state change
 * leaves it as it was. The card's current steps are a separate read.
 */
export type ProjectStepCommandEffect =
  | {
      readonly kind: 'step';
      readonly step: ProjectStepView;
      readonly orderVersion: ProjectStepVersion;
    }
  | {
      readonly kind: 'order';
      /** The complete order the command wrote, in position order. */
      readonly stepIds: readonly string[];
      readonly orderVersion: ProjectStepVersion;
    };

/** The order version of a project no reorder has written yet. */
export function initialStepVersion(): ProjectStepVersion {
  return { version: 0, updatedAt: null, updatedBy: null };
}

/**
 * The next step and the progress of one ordered list.
 *
 * This is the only place the rule is written: the first open step in the given
 * order is next, and the progress counts done steps against all steps. An empty
 * list and a list whose every step is done both answer no next step, but their
 * counters stay distinct (`0/0` versus `n/n`), so the views can tell the two
 * situations apart.
 */
export function summarizeSteps(
  steps: readonly { readonly id: string; readonly text: string; readonly state: StepState }[],
): ProjectStepSummary {
  let done = 0;
  let next: { readonly id: string; readonly text: string } | null = null;
  for (const step of steps) {
    if (step.state === 'done') {
      done += 1;
    } else if (next === null) {
      next = { id: step.id, text: step.text };
    }
  }
  return { total: steps.length, done, nextStep: next };
}

/** A step as a stored result holds it: one written before migration 015 has no start. */
export type StoredProjectStepView = Omit<
  ProjectStepView,
  'startedAt' | 'startedBy' | 'startedByType' | 'startedByName'
> &
  Partial<ProjectStepView>;

/** Restores a stored step, reading an absent start as "not started". */
export function restoreStepView(step: StoredProjectStepView): ProjectStepView {
  return {
    ...step,
    startedAt: step.startedAt ?? null,
    startedBy: step.startedBy ?? null,
    startedByType: step.startedByType ?? null,
    startedByName: step.startedByName ?? null,
  };
}

/** The empty summary of a project with no steps at all. */
export function emptyStepSummary(): ProjectStepSummary {
  return { total: 0, done: 0, nextStep: null };
}
