import type { ProjectStepView } from '../api';

/** Up to this many completed steps before the next one stay on screen. */
const VISIBLE_LEADING_DONE = 3;

/**
 * How many steps at the start of the list fold into one row.
 *
 * Only the unbroken run of completed steps before the first open one counts. A
 * completed step further down keeps its place, because it explains the order
 * around the work that is still open.
 */
export function foldedStepCount(steps: readonly Pick<ProjectStepView, 'state'>[]): number {
  const firstOpen = steps.findIndex((step) => step.state !== 'done');
  const leading = firstOpen === -1 ? steps.length : firstOpen;
  return leading > VISIBLE_LEADING_DONE ? leading : 0;
}

/**
 * Whether a move has to unfold the list first.
 *
 * A step landing among the folded ones, or a completed one joining them, would
 * otherwise disappear at the moment the owner moved it.
 */
export function moveNeedsUnfolding(
  steps: readonly Pick<ProjectStepView, 'state'>[],
  from: number,
  to: number,
): boolean {
  const folded = foldedStepCount(steps);
  if (folded === 0) {
    return false;
  }
  return to < folded || (to === folded && steps[from]?.state === 'done');
}
