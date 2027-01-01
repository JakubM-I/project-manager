import type {
  ProjectCardView,
  ProjectStepCommandEffect,
  ProjectStepView,
  StepState,
} from '../api';

/**
 * The step model of the card.
 *
 * A step keeps its own version and the project keeps an independent order
 * version, so the panel sends exactly the version the command it runs is based
 * on: a text edit or a state change presents the step's version and a reorder
 * presents the order's. When two answers arrive out of order, the newer version
 * wins, so a replayed answer can never roll the panel back.
 */

/** Upper bound on a step's text, matching the server contract. */
export const STEP_TEXT_MAX_CHARACTERS = 4000;

/** One idempotency key and the command it was minted for. */
export interface StepCommandKey {
  readonly key: string;
  readonly fingerprint: string;
}

/** Counts Unicode code points the way the server's limits do. */
export function countCharacters(value: string): number {
  return [...value].length;
}

/** Trims one step's text exactly as the server normalizes it. */
export function normalizeStepText(value: string): string {
  return value.trim();
}

/** Why one step's text may not be saved, or `null` when it may. */
export function stepTextError(value: string): string | null {
  const trimmed = normalizeStepText(value);
  if (trimmed.length === 0) {
    return 'Podaj treść kroku, żeby go zapisać.';
  }
  if (countCharacters(trimmed) > STEP_TEXT_MAX_CHARACTERS) {
    return `Treść kroku może mieć najwyżej ${STEP_TEXT_MAX_CHARACTERS} znaków.`;
  }
  return null;
}

/** The command fingerprint of one append: its normalized text. */
export function addStepFingerprint(text: string): string {
  return JSON.stringify(['add', normalizeStepText(text)]);
}

/** The command fingerprint of one text edit. */
export function stepTextFingerprint(stepId: string, text: string, baseVersion: number): string {
  return JSON.stringify(['text', stepId, normalizeStepText(text), baseVersion]);
}

/**
 * Folds one recorded command effect into the card on screen.
 *
 * The effect describes the command, so it is applied only where it is at least as
 * new as what the card already shows: a step effect replaces that step when its
 * version is not older, and an order effect replaces the order when its version is
 * not older. A replayed effect from an earlier command therefore never rolls back
 * a step or an order that another session has already changed.
 */
export function applyStepEffect(
  card: ProjectCardView,
  effect: ProjectStepCommandEffect,
): ProjectCardView {
  if (effect.kind === 'step') {
    const incoming = effect.step;
    const existing = card.stepList.find((step) => step.id === incoming.id);
    // A step the card already shows at a newer version stays as it is; the
    // recorded effect describes an earlier command and must not overwrite it.
    if (existing !== undefined && existing.version > incoming.version) {
      return effect.orderVersion.version > card.stepOrder.version
        ? { ...card, stepOrder: effect.orderVersion }
        : card;
    }
    const list =
      existing === undefined
        ? [...card.stepList, incoming]
        : card.stepList.map((step) => (step.id === incoming.id ? incoming : step));
    return {
      ...card,
      stepList: list,
      stepOrder: effect.orderVersion.version > card.stepOrder.version ? effect.orderVersion : card.stepOrder,
      steps: summarizeCardSteps(list),
    };
  }

  if (effect.orderVersion.version < card.stepOrder.version) {
    return card;
  }
  const byId = new Map(card.stepList.map((step) => [step.id, step]));
  const list: ProjectStepView[] = [];
  for (const id of effect.stepIds) {
    const step = byId.get(id);
    if (step !== undefined) {
      list.push(step);
    }
  }
  // A step the effect does not list was appended by another session after this
  // command ran; it keeps its place at the end instead of disappearing.
  for (const step of card.stepList) {
    if (!effect.stepIds.includes(step.id)) {
      list.push(step);
    }
  }
  return {
    ...card,
    stepList: list,
    stepOrder: effect.orderVersion,
    steps: summarizeCardSteps(list),
  };
}

/**
 * The step list with one step moved to another position.
 *
 * `targetIndex` is the position in the list as the owner sees it; moving to the
 * same index, or outside the list, changes nothing and answers the same array.
 */
export function moveStepIds(
  stepIds: readonly string[],
  stepId: string,
  targetIndex: number,
): readonly string[] {
  const from = stepIds.indexOf(stepId);
  if (from < 0 || targetIndex < 0 || targetIndex >= stepIds.length || targetIndex === from) {
    return stepIds;
  }
  const next = [...stepIds];
  next.splice(from, 1);
  next.splice(targetIndex, 0, stepId);
  return next;
}

/** Whether a step may move in one direction; the ends of the list cannot. */
export function canMove(stepIds: readonly string[], stepId: string, delta: -1 | 1): boolean {
  const from = stepIds.indexOf(stepId);
  const target = from + delta;
  return from >= 0 && target >= 0 && target < stepIds.length;
}

/** The next step's sentence for the live region, in one place for both views. */
export function nextStepAnnouncement(card: ProjectCardView): string {
  if (card.steps.nextStep !== null) {
    return `Następny krok: ${card.steps.nextStep.text}.`;
  }
  if (card.steps.total > 0) {
    return 'Wszystkie kroki wykonane.';
  }
  return 'Brak zapisanych kroków.';
}

/** The progress of the list column: a count, or the approved empty wording. */
export function progressText(total: number, done: number): string {
  return total === 0 ? 'Brak kroków' : `${done}/${total}`;
}

/** What the dashboard and the list say about the next step. */
export function nextStepText(next: { readonly text: string } | null, total: number): string {
  if (next !== null) {
    return next.text;
  }
  return total > 0 ? 'Wszystkie kroki wykonane' : 'Brak zaplanowanego kroku';
}

/**
 * Folds a fresh card's steps into the one on screen.
 *
 * Each step is taken from the answer only when its version is at least the one
 * already shown, and the order comes from whichever card carries the newer order
 * version. A stale answer therefore keeps every newer step and the newer order,
 * while a fresh read still brings in a step this session had not seen.
 */
export function mergeCardSteps(
  current: ProjectCardView,
  incoming: ProjectCardView,
): ProjectCardView {
  const byId = new Map<string, ProjectStepView>();
  for (const step of current.stepList) {
    byId.set(step.id, step);
  }
  for (const step of incoming.stepList) {
    const existing = byId.get(step.id);
    if (existing === undefined || step.version >= existing.version) {
      byId.set(step.id, step);
    }
  }

  const incomingIsNewer = incoming.stepOrder.version >= current.stepOrder.version;
  // The newer order leads; ids the other answer alone knows keep their place at
  // the end, so a step another session appended is never dropped from the list.
  const orderSource = incomingIsNewer
    ? [...incoming.stepList, ...current.stepList]
    : [...current.stepList, ...incoming.stepList];

  const list: ProjectStepView[] = [];
  const seen = new Set<string>();
  for (const step of orderSource) {
    if (seen.has(step.id)) {
      continue;
    }
    seen.add(step.id);
    const merged = byId.get(step.id);
    if (merged !== undefined) {
      list.push(merged);
    }
  }

  return {
    ...current,
    stepList: list,
    stepOrder: incomingIsNewer ? incoming.stepOrder : current.stepOrder,
    steps: summarizeCardSteps(list),
  };
}

/**
 * The next step and the progress of one list, computed by the same rule the
 * server uses: the first open step in the confirmed order and a count of done
 * steps against all steps.
 */
export function summarizeCardSteps(
  steps: readonly { readonly id: string; readonly text: string; readonly state: StepState }[],
): ProjectCardView['steps'] {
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

/** The new next step compared with the one before a command, for the announcement. */
export function nextStepChanged(before: ProjectCardView, after: ProjectCardView): boolean {
  const previous = before.steps.nextStep;
  const next = after.steps.nextStep;
  if (previous === null || next === null) {
    return previous !== next;
  }
  return previous.id !== next.id || previous.text !== next.text;
}
