import { createHash } from 'node:crypto';
import { readFieldCommand, readProjectVersion } from './field-request.js';
import type { ProjectCardView, ProjectFieldVersion } from './project.js';
import { isStepState, type ProjectStepView, type StepState } from './step.js';
import { readStepTextValue } from './step-request.js';
import { readTechnologies, sameTechnologies } from './technologies.js';

/**
 * The normal form of one MCP update of an existing card's description, plan,
 * technologies and missing milestones.
 *
 * Reading the arguments here is the only place that decides what a valid
 * proposal is, so the tool, the fingerprint and the stored record all agree on
 * which values count as the same command. Each of the four parts is optional;
 * a proposal that names none of them is refused before any write.
 */

/** The operation name the shared field-command register stores. */
export const UPDATE_PROJECT_CONTEXT_OPERATION = 'update_project_context';

const ACCEPTED_KEYS = new Set(['description', 'plan', 'technologies', 'appendSteps']);
const ACCEPTED_TEXT_KEYS = new Set(['value', 'expectedVersion']);
const ACCEPTED_APPEND_KEYS = new Set(['expectedOrderVersion', 'steps']);
const ACCEPTED_STEP_KEYS = new Set(['text', 'state']);

/** One optional text part: the value to store and the version it was read from. */
export interface ContextTextPart {
  readonly value: string | null;
  readonly expectedVersion: number;
}

/** The whole new list and the version of the details section it was read from. */
export interface ContextTechnologiesPart {
  readonly value: readonly string[];
  readonly expectedVersion: number;
}

/** One milestone the proposal appends, already normalized. */
export interface ContextAppendStep {
  readonly text: string;
  readonly state: StepState;
}

/** The ordered milestones to append and the order version they were read from. */
export interface ContextAppendSteps {
  readonly expectedOrderVersion: number;
  readonly steps: readonly ContextAppendStep[];
}

/** One normalized update of an existing card. At least one part is present. */
export interface UpdateProjectContextCommand {
  readonly description?: ContextTextPart;
  readonly plan?: ContextTextPart;
  readonly technologies?: ContextTechnologiesPart;
  readonly appendSteps?: ContextAppendSteps;
}

/** Why one proposed milestone cannot be appended. */
export interface StepConflict {
  readonly proposedIndex: number;
  readonly text: string;
  readonly existingId: string | null;
  readonly existingPosition: number | null;
  readonly duplicateProposedIndex: number | null;
}

/** The current values a stale proposal is answered with. */
export interface ContextVersionConflict {
  readonly description?: { readonly value: string | null; readonly version: ProjectFieldVersion };
  readonly plan?: { readonly value: string | null; readonly version: ProjectFieldVersion };
  /** The current list with the version of the details section. */
  readonly technologies?: { readonly value: readonly string[]; readonly version: ProjectFieldVersion };
  readonly stepOrder?: { readonly version: number; readonly updatedAt: string | null; readonly updatedBy: string | null };
  readonly stepList: readonly ProjectStepView[];
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Reads one optional text part.
 *
 * The nested object must name both keys. `null` and a blank text are the same
 * intentional clear, using the shared optional-text rules of the field.
 */
function readTextPart(
  field: 'description' | 'plan',
  value: unknown,
): ContextTextPart | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  if (Object.keys(value).some((key) => !ACCEPTED_TEXT_KEYS.has(key))) {
    return undefined;
  }
  if (!Object.hasOwn(value, 'value') || !Object.hasOwn(value, 'expectedVersion')) {
    return undefined;
  }
  const command = readFieldCommand(field, { value: value['value'], expectedVersion: value['expectedVersion'] });
  if (command === undefined || (command.field !== 'description' && command.field !== 'plan')) {
    return undefined;
  }
  return { value: command.text, expectedVersion: command.expectedVersion };
}

/** Reads the technologies part: a whole list, where an empty one clears it. */
function readTechnologiesPart(value: unknown): ContextTechnologiesPart | undefined {
  if (!isPlainObject(value) || Object.keys(value).some((key) => !ACCEPTED_TEXT_KEYS.has(key))) {
    return undefined;
  }
  const technologies = readTechnologies(value['value']);
  const expectedVersion = readProjectVersion(value['expectedVersion']);
  if (technologies === undefined || expectedVersion === undefined) {
    return undefined;
  }
  return { value: technologies, expectedVersion };
}

/** Reads one proposed milestone with the shared step text and state rules. */
function readAppendStep(value: unknown): ContextAppendStep | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  if (Object.keys(value).some((key) => !ACCEPTED_STEP_KEYS.has(key))) {
    return undefined;
  }
  if (!Object.hasOwn(value, 'text') || !Object.hasOwn(value, 'state')) {
    return undefined;
  }
  const text = readStepTextValue(value['text']);
  if (text === undefined || !isStepState(value['state'])) {
    return undefined;
  }
  return { text, state: value['state'] };
}

/**
 * Reads the append-steps part.
 *
 * The list must hold at least one milestone. Order is kept exactly as written,
 * including real line breaks inside a milestone's text.
 */
function readAppendSteps(value: unknown): ContextAppendSteps | undefined {
  if (!isPlainObject(value)) {
    return undefined;
  }
  if (Object.keys(value).some((key) => !ACCEPTED_APPEND_KEYS.has(key))) {
    return undefined;
  }
  if (!Object.hasOwn(value, 'expectedOrderVersion') || !Object.hasOwn(value, 'steps')) {
    return undefined;
  }
  const expectedOrderVersion = readProjectVersion(value['expectedOrderVersion']);
  if (expectedOrderVersion === undefined) {
    return undefined;
  }
  const rawSteps = value['steps'];
  if (!Array.isArray(rawSteps) || rawSteps.length < 1) {
    return undefined;
  }
  const steps: ContextAppendStep[] = [];
  for (const entry of rawSteps) {
    const step = readAppendStep(entry);
    if (step === undefined) {
      return undefined;
    }
    steps.push(step);
  }
  return { expectedOrderVersion, steps };
}

/**
 * Validates one update proposal and returns its normalized form, or
 * `undefined` when it is malformed.
 *
 * An unknown key, a missing key inside a present part, a part that breaks the
 * shared text or step rules, an empty step list or a proposal that names none
 * of the four parts all refuse the whole command.
 */
export function readUpdateProjectContextCommand(body: unknown): UpdateProjectContextCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_KEYS.has(key))) {
    return undefined;
  }

  const command: {
    description?: ContextTextPart;
    plan?: ContextTextPart;
    technologies?: ContextTechnologiesPart;
    appendSteps?: ContextAppendSteps;
  } = {};

  if (Object.hasOwn(body, 'description')) {
    const description = readTextPart('description', body['description']);
    if (description === undefined) {
      return undefined;
    }
    command.description = description;
  }
  if (Object.hasOwn(body, 'plan')) {
    const plan = readTextPart('plan', body['plan']);
    if (plan === undefined) {
      return undefined;
    }
    command.plan = plan;
  }
  if (Object.hasOwn(body, 'technologies')) {
    const technologies = readTechnologiesPart(body['technologies']);
    if (technologies === undefined) {
      return undefined;
    }
    command.technologies = technologies;
  }
  if (Object.hasOwn(body, 'appendSteps')) {
    const appendSteps = readAppendSteps(body['appendSteps']);
    if (appendSteps === undefined) {
      return undefined;
    }
    command.appendSteps = appendSteps;
  }

  if (
    command.description === undefined &&
    command.plan === undefined &&
    command.technologies === undefined &&
    command.appendSteps === undefined
  ) {
    return undefined;
  }
  return command;
}

/**
 * Stable digest of the normalized command.
 *
 * Two requests share a command when their project, named parts, values,
 * versions and step order are equal, so a retry after a lost answer replays
 * instead of conflicting. An omitted part is distinct from a present one, and
 * a command without technologies keeps the digest it had before they existed.
 */
export function fingerprintUpdateProjectContext(
  projectId: string,
  command: UpdateProjectContextCommand,
): string {
  const canonical = JSON.stringify([
    projectId,
    UPDATE_PROJECT_CONTEXT_OPERATION,
    command.description === undefined
      ? null
      : [command.description.value, command.description.expectedVersion],
    command.plan === undefined ? null : [command.plan.value, command.plan.expectedVersion],
    command.appendSteps === undefined
      ? null
      : [
          command.appendSteps.expectedOrderVersion,
          command.appendSteps.steps.map((step) => [step.text, step.state] as const),
        ],
    ...(command.technologies === undefined
      ? []
      : [
          [
            'technologies',
            command.technologies.value,
            command.technologies.expectedVersion,
          ] as const,
        ]),
  ]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Finds proposed milestones whose normalized text already exists on the card
 * or repeats inside the proposal.
 *
 * Comparison is exact after the shared trim. Approximate matching is never
 * used, and existing steps are never rewritten to make room for a duplicate.
 */
export function findStepConflicts(
  existing: readonly ProjectStepView[],
  proposed: readonly ContextAppendStep[],
): readonly StepConflict[] {
  const conflicts: StepConflict[] = [];
  for (const [proposedIndex, step] of proposed.entries()) {
    for (const [existingPosition, stored] of existing.entries()) {
      if (stored.text === step.text) {
        conflicts.push({
          proposedIndex,
          text: step.text,
          existingId: stored.id,
          existingPosition,
          duplicateProposedIndex: null,
        });
      }
    }
    for (let earlier = 0; earlier < proposedIndex; earlier += 1) {
      if (proposed[earlier]?.text === step.text) {
        conflicts.push({
          proposedIndex,
          text: step.text,
          existingId: null,
          existingPosition: null,
          duplicateProposedIndex: earlier,
        });
      }
    }
  }
  return conflicts;
}

/** Whether any named version of the proposal is no longer the card's current one. */
export function contextVersionConflict(
  card: ProjectCardView,
  command: UpdateProjectContextCommand,
): ContextVersionConflict | undefined {
  const conflict: {
    description?: { value: string | null; version: ProjectFieldVersion };
    plan?: { value: string | null; version: ProjectFieldVersion };
    technologies?: { value: readonly string[]; version: ProjectFieldVersion };
    stepOrder?: { version: number; updatedAt: string | null; updatedBy: string | null };
    stepList: readonly ProjectStepView[];
  } = { stepList: card.stepList };

  let stale = false;
  if (command.description !== undefined && card.versions.description.version !== command.description.expectedVersion) {
    stale = true;
    conflict.description = { value: card.description, version: card.versions.description };
  }
  if (command.plan !== undefined && card.versions.plan.version !== command.plan.expectedVersion) {
    stale = true;
    conflict.plan = { value: card.plan, version: card.versions.plan };
  }
  if (
    command.technologies !== undefined &&
    card.versions.details.version !== command.technologies.expectedVersion
  ) {
    stale = true;
    conflict.technologies = {
      value: card.details.technologies,
      version: card.versions.details,
    };
  }
  if (
    command.appendSteps !== undefined &&
    card.stepOrder.version !== command.appendSteps.expectedOrderVersion
  ) {
    stale = true;
    conflict.stepOrder = {
      version: card.stepOrder.version,
      updatedAt: card.stepOrder.updatedAt,
      updatedBy: card.stepOrder.updatedBy,
    };
  }
  return stale ? conflict : undefined;
}

/** Whether a named text part would store a different value from the card. */
export function textPartChanges(current: string | null, part: ContextTextPart | undefined): boolean {
  return part !== undefined && part.value !== current;
}

/** Whether a named list differs from the stored one in its names or their order. */
export function technologiesChange(
  card: ProjectCardView,
  command: UpdateProjectContextCommand,
): boolean {
  return (
    command.technologies !== undefined &&
    !sameTechnologies(card.details.technologies, command.technologies.value)
  );
}

/**
 * Whether the whole valid proposal would leave the card unchanged.
 *
 * An identical description, plan or list of technologies is no effect. Appending at least one new
 * milestone is always a change; a duplicate is a conflict, not a no-op.
 */
export function contextProposalHasNoChange(
  card: ProjectCardView,
  command: UpdateProjectContextCommand,
): boolean {
  if (textPartChanges(card.description, command.description)) {
    return false;
  }
  if (textPartChanges(card.plan, command.plan)) {
    return false;
  }
  if (technologiesChange(card, command)) {
    return false;
  }
  return command.appendSteps === undefined;
}
