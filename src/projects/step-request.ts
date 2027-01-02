import { createHash } from 'node:crypto';
import { STEP_TEXT_MAX_CHARACTERS, isStepTargetState, type StepTargetState } from './step.js';

/**
 * The normal form of one step command.
 *
 * Reading the body here is the only place that decides what a valid step command
 * is, so the route, the fingerprint and the stored record all agree on which
 * values count as the same command. A later MCP adapter reuses these rules
 * instead of writing the table on its own.
 *
 * A state command always names the state it wants (`open`, `in_progress` or `done`) rather than
 * a toggle, so repeating a lost answer asks for the same result and a replay can
 * never flip a step twice.
 */

/** Body fields one step write accepts; anything else is a malformed request. */
const ACCEPTED_ADD_KEYS = new Set(['text']);
const ACCEPTED_TEXT_KEYS = new Set(['text', 'expectedVersion']);
const ACCEPTED_STATE_KEYS = new Set(['state', 'expectedVersion']);
const ACCEPTED_ORDER_KEYS = new Set(['stepIds', 'expectedVersion']);

/** Marks a field that is present but breaks its rule. Absent fields use `null`. */
const INVALID = Symbol('invalid');

/** Upper bound on a step id sent back in a reorder, counted in code points. */
const STEP_ID_MAX_CHARACTERS = 200;

/** The operation names the idempotency register stores per step command. */
export const ADD_STEP_OPERATION = 'add_project_step';
export const STEP_TEXT_OPERATION = 'set_project_step_text';
export const STEP_STATE_OPERATION = 'set_project_step_state';
export const STEP_ORDER_OPERATION = 'reorder_project_steps';

/** A new step's text, already trimmed. */
export type AddStepCommand = { readonly text: string };

/** A change of one step's text based on the version it was read from. */
export interface StepTextCommand {
  readonly text: string;
  readonly expectedVersion: number;
}

/** The explicit state one step is set to, based on the version it was read from. */
export interface StepStateCommand {
  readonly state: StepTargetState;
  readonly expectedVersion: number;
}

/** The complete order one project's steps are set to. */
export interface StepOrderCommand {
  readonly stepIds: readonly string[];
  readonly expectedVersion: number;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether the text is well-formed UTF-16, for the same reason as the create body. */
function isWellFormedText(value: string): boolean {
  return value.isWellFormed();
}

/** Counts Unicode code points, so a surrogate pair is one character. */
function characterCount(value: string): number {
  return [...value].length;
}

/**
 * Reads one step's text.
 *
 * The text is treated as plain text: it is trimmed, may not be empty and may not
 * exceed the shared optional-text limit. Newlines and inner characters survive,
 * so a step may carry a short multi-line note.
 */
function readStepText(value: unknown): string | typeof INVALID {
  if (typeof value !== 'string' || !isWellFormedText(value)) {
    return INVALID;
  }
  const trimmed = value.trim();
  const characters = characterCount(trimmed);
  if (characters < 1 || characters > STEP_TEXT_MAX_CHARACTERS) {
    return INVALID;
  }
  return trimmed;
}

/**
 * One step's text under the shared rules, or `undefined` when it breaks them.
 *
 * The create proposal and the add command both read a milestone through this
 * function, so a step the card accepts from the owner is exactly the step a
 * create may store, with the same trimming, code-point count and Unicode rule.
 */
export function readStepTextValue(value: unknown): string | undefined {
  const text = readStepText(value);
  return text === INVALID ? undefined : text;
}

/**
 * Reads the expected version a draft was based on.
 *
 * A version is a whole number from zero upwards; zero means no command has
 * changed the step or the order yet.
 */
function readExpectedVersion(value: unknown): number | typeof INVALID {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    return INVALID;
  }
  return value;
}

/** Reads one listed step id; membership is verified against the project later. */
function readStepId(value: unknown): string | typeof INVALID {
  if (typeof value !== 'string' || !isWellFormedText(value)) {
    return INVALID;
  }
  if (value.length < 1 || characterCount(value) > STEP_ID_MAX_CHARACTERS) {
    return INVALID;
  }
  return value;
}

/**
 * Validates one add body.
 *
 * A step is appended, so the command carries no order version: an append cannot
 * contradict a newer order, and the answer states the order version it produced.
 */
export function readAddStepCommand(body: unknown): AddStepCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_ADD_KEYS.has(key))) {
    return undefined;
  }
  const text = readStepText(body['text']);
  return text === INVALID ? undefined : { text };
}

/** Validates one text body. */
export function readStepTextCommand(body: unknown): StepTextCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_TEXT_KEYS.has(key))) {
    return undefined;
  }
  const expectedVersion = readExpectedVersion(body['expectedVersion']);
  if (expectedVersion === INVALID) {
    return undefined;
  }
  const text = readStepText(body['text']);
  return text === INVALID ? undefined : { text, expectedVersion };
}

/** Validates one explicit state body. */
export function readStepStateCommand(body: unknown): StepStateCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_STATE_KEYS.has(key))) {
    return undefined;
  }
  const expectedVersion = readExpectedVersion(body['expectedVersion']);
  if (expectedVersion === INVALID) {
    return undefined;
  }
  const state = body['state'];
  if (!isStepTargetState(state)) {
    return undefined;
  }
  return { state, expectedVersion };
}

/**
 * Validates one reorder body.
 *
 * The list must name at least one step and may not repeat one; whether it is
 * exactly the project's steps is checked against the stored rows in the same
 * transaction that writes the order, because only the database knows the set.
 */
export function readStepOrderCommand(body: unknown): StepOrderCommand | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }
  if (Object.keys(body).some((key) => !ACCEPTED_ORDER_KEYS.has(key))) {
    return undefined;
  }
  const expectedVersion = readExpectedVersion(body['expectedVersion']);
  if (expectedVersion === INVALID) {
    return undefined;
  }
  const rawIds = body['stepIds'];
  if (!Array.isArray(rawIds) || rawIds.length < 1) {
    return undefined;
  }
  const stepIds: string[] = [];
  for (const rawId of rawIds) {
    const stepId = readStepId(rawId);
    if (stepId === INVALID) {
      return undefined;
    }
    stepIds.push(stepId);
  }
  return { stepIds, expectedVersion };
}

/** Stable digest of the normalized add command. */
export function fingerprintAddStep(projectId: string, command: AddStepCommand): string {
  return digest([projectId, command.text]);
}

/** Stable digest of the normalized text command. */
export function fingerprintStepText(
  projectId: string,
  stepId: string,
  command: StepTextCommand,
): string {
  return digest([projectId, stepId, command.expectedVersion, command.text]);
}

/** Stable digest of the normalized state command. */
export function fingerprintStepState(
  projectId: string,
  stepId: string,
  command: StepStateCommand,
): string {
  return digest([projectId, stepId, command.expectedVersion, command.state]);
}

/** Stable digest of the normalized order command. */
export function fingerprintStepOrder(projectId: string, command: StepOrderCommand): string {
  return digest([projectId, command.expectedVersion, command.stepIds]);
}

/**
 * Stable digest of one normalized command.
 *
 * Two requests share a command when their project, step, expected version and
 * value are equal, so a retry after a lost answer replays instead of conflicting,
 * while a changed value or a newer base version is a different command under the
 * same key and is refused.
 */
function digest(parts: readonly unknown[]): string {
  return createHash('sha256').update(JSON.stringify(parts), 'utf8').digest('hex');
}
