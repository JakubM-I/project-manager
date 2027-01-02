import { createHash } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import { canonicalPayload } from './approvals.js';
import {
  contextProposalHasNoChange,
  technologiesChange,
  contextVersionConflict,
  findStepConflicts,
  fingerprintUpdateProjectContext,
  readUpdateProjectContextCommand,
  type StepConflict,
  type UpdateProjectContextCommand,
} from '../projects/context-request.js';
import {
  fieldCommandOperation,
  fingerprintFieldCommand,
  readFieldCommand,
  readProjectLink,
  readProjectVersion,
  readStatusCommand,
} from '../projects/field-request.js';
import type { HistoryActor } from '../projects/history.js';
import type { ProjectHistoryEntryView } from '../projects/history.js';
import {
  fingerprintAddHistoryEntry,
  fingerprintAppendHistoryEntries,
  readAddHistoryCommand,
  readAppendHistoryEntriesCommand,
  type AppendHistoryEntriesCommand,
} from '../projects/history-request.js';
import type { HistoryGroupEffect, ProjectHistoryRepository } from '../projects/history-repository.js';
import {
  computeLinkChange,
  fingerprintLinkCommand,
  isLinkAction,
  type LinkAction,
  type LinkCommand,
  type LinkTarget,
} from '../projects/link-request.js';
import type { ProjectCardView, ProjectDetails, ProjectLink, ProjectStatus } from '../projects/project.js';
import type { ProjectRepository } from '../projects/repository.js';
import { fingerprintStepState, readStepStateCommand } from '../projects/step-request.js';
import type { ProjectStepRepository } from '../projects/step-repository.js';
import type { ProjectStepView } from '../projects/step.js';
import { decodeAttestation, verifyAttestationSignature } from './attestation.js';
import type { DirectoryBindingRepository } from './bindings.js';
import type { BindingChallengeRepository } from './challenges.js';
import type { McpDeviceRepository } from './devices.js';
import { projectCardAnswer, readProjectId, readProjectName, type McpProjectCardAnswer } from './read.js';
import type { AuthenticatedMcpClient, McpClientTokenRepository } from './tokens.js';
import {
  WriteConfirmationRepository,
  type WriteConfirmationMode,
  type WriteConfirmationRecord,
} from './write-confirmations.js';

export const WRITE_OPERATIONS = [
  'append_history',
  'append_history_entries',
  'update_current_state',
  'complete_step',
  'set_project_status',
  'change_project_link',
  'update_project_context',
] as const;

export type WriteOperation = (typeof WRITE_OPERATIONS)[number];

const IDEMPOTENCY_KEY_MAX_LENGTH = 128;
const IDEMPOTENCY_KEY_FOREIGN_CHARACTER = /[^A-Za-z0-9_-]/;
const STEP_ID_MAX_CHARACTERS = 200;
const AUTOMATIC_STATUSES: ReadonlySet<ProjectStatus> = new Set(['planned', 'active']);

/**
 * How a write is authorised.
 *
 * `direct` is the default: an active client token names the card by its exact id
 * and current name. `bound` adds a signed directory credential, and `propose`
 * always asks the owner. Only the last two are ever stored with a form; a direct
 * write that needs a decision is a proposal, because no directory backs it.
 */
export type WriteMode = 'direct' | WriteConfirmationMode;

function confirmationMode(mode: WriteMode): WriteConfirmationMode {
  return mode === 'bound' ? 'bound' : 'propose';
}

/** One normalized write the MCP tools accept. */
export type NormalizedWrite =
  | {
      readonly operation: 'append_history';
      readonly projectId: string;
      readonly idempotencyKey: string;
      readonly text: string;
      readonly projectName: string | undefined;
      readonly mode: WriteMode;
      readonly attestation: string | undefined;
    }
  | {
      readonly operation: 'append_history_entries';
      readonly projectId: string;
      readonly idempotencyKey: string;
      readonly history: AppendHistoryEntriesCommand;
      readonly projectName: string | undefined;
      readonly mode: WriteMode;
      readonly attestation: string | undefined;
    }
  | {
      readonly operation: 'update_current_state';
      readonly projectId: string;
      readonly idempotencyKey: string;
      readonly text: string | null;
      readonly expectedVersion: number;
      readonly projectName: string | undefined;
      readonly mode: WriteMode;
      readonly attestation: string | undefined;
    }
  | {
      readonly operation: 'complete_step';
      readonly projectId: string;
      readonly idempotencyKey: string;
      readonly stepId: string;
      readonly expectedVersion: number;
      readonly projectName: string | undefined;
      readonly mode: WriteMode;
      readonly attestation: string | undefined;
    }
  | {
      readonly operation: 'set_project_status';
      readonly projectId: string;
      readonly idempotencyKey: string;
      readonly status: ProjectStatus;
      readonly expectedVersion: number;
      readonly projectName: string | undefined;
      readonly mode: WriteMode;
      readonly attestation: string | undefined;
    }
  | {
      readonly operation: 'change_project_link';
      readonly projectId: string;
      readonly idempotencyKey: string;
      readonly command: LinkCommand;
      readonly projectName: string | undefined;
      readonly mode: WriteMode;
      readonly attestation: string | undefined;
    }
  | {
      readonly operation: 'update_project_context';
      readonly projectId: string;
      readonly idempotencyKey: string;
      readonly command: UpdateProjectContextCommand;
      readonly projectName: string | undefined;
      readonly mode: WriteMode;
      readonly attestation: string | undefined;
    };

export interface WriteDependencies {
  readonly database: SqliteDatabase;
  readonly projects: ProjectRepository;
  readonly history: ProjectHistoryRepository;
  readonly steps: ProjectStepRepository;
  readonly tokens: McpClientTokenRepository;
  readonly devices: McpDeviceRepository;
  readonly bindings: DirectoryBindingRepository;
  readonly challenges: BindingChallengeRepository;
  readonly confirmations: WriteConfirmationRepository;
  readonly now: () => number;
}

export type WriteBindingFailure =
  | 'no_credential'
  | 'malformed_credential'
  | 'expired_credential'
  | 'challenge_unknown'
  | 'challenge_used'
  | 'challenge_expired'
  | 'device_unknown'
  | 'device_revoked'
  | 'invalid_signature'
  | 'binding_unknown'
  | 'binding_superseded'
  | 'context_mismatch'
  | 'project_unknown';

export type WriteAnswer =
  | {
      readonly outcome: 'applied' | 'replayed';
      readonly operation: WriteOperation;
      readonly projectId: string;
      readonly effect: unknown;
      readonly currentCard: McpProjectCardAnswer;
      readonly author: HistoryActor;
    }
  /**
   * A group of history entries was written as one decision.
   *
   * The recorded effect names the ordered ids the command wrote; the current card
   * is a separate fresh read, so a replay repeats the first answer without
   * describing a later correction or deletion of those entries.
   */
  | {
      readonly outcome: 'applied' | 'replayed';
      readonly operation: 'append_history_entries';
      readonly projectId: string;
      readonly effect: HistoryGroupEffect;
      readonly entries: readonly ProjectHistoryEntryView[];
      readonly currentCard: McpProjectCardAnswer;
      readonly author: HistoryActor;
    }
  | { readonly outcome: 'invalid_input'; readonly detail: string }
  | { readonly outcome: 'not_found'; readonly detail: string }
  | { readonly outcome: 'unbound'; readonly reason: WriteBindingFailure; readonly detail: string }
  /**
   * The presented name is not the card's current name, so nothing was written.
   *
   * A `previous` name is confirmed by the retained change log and only needs the
   * project file refreshed. An `unknown` one may mean another card, so the answer
   * withholds the current name and sends the caller to the owner.
   */
  | {
      readonly outcome: 'name_mismatch';
      readonly nameMatch: 'previous';
      readonly currentName: string;
      readonly detail: string;
    }
  | { readonly outcome: 'name_mismatch'; readonly nameMatch: 'unknown'; readonly detail: string }
  | {
      readonly outcome: 'confirmation_required';
      readonly detail: string;
      readonly confirmationId: string;
      readonly expiresAt: string;
      readonly form: WriteForm;
    }
  | {
      readonly outcome: 'declined' | 'cancelled' | 'expired' | 'unconfirmed' | 'form_unsupported';
      readonly detail: string;
    }
  | { readonly outcome: 'invalid_confirmation'; readonly detail: string }
  /** The credential or challenge the form reserved is no longer valid. */
  | { readonly outcome: 'authorization_expired'; readonly detail: string }
  | {
      readonly outcome: 'version_conflict';
      readonly detail: string;
      readonly current: unknown;
    }
  | { readonly outcome: 'idempotency_conflict'; readonly detail: string }
  | {
      readonly outcome: 'status_conflict';
      readonly detail: string;
      readonly currentStatus: ProjectStatus;
      readonly statusVersion: number;
    }
  /**
   * The exact link is already in the list, so nothing was written.
   *
   * It is an answer about the list, not a failure: the caller has the current
   * links and does not need to add a duplicate or bump the section version.
   */
  | {
      readonly outcome: 'already_present';
      readonly detail: string;
      readonly links: readonly ProjectLink[];
    }
  /**
   * The same address is already stored under another label.
   *
   * Adding it would put one location on the card twice, and relabelling the
   * stored link is not the agent's decision to make, so nothing was written. The
   * answer names every stored element that holds the address; the owner can point
   * at one of them in a separate `update` proposal.
   */
  | {
      readonly outcome: 'url_conflict';
      readonly detail: string;
      readonly links: readonly ProjectLink[];
      readonly conflicts: readonly LinkTarget[];
    }
  /**
   * No element at the named position holds exactly that pair.
   *
   * The list may have changed since the caller read it. Nothing was written, and
   * the answer names the current links so the caller asks the owner for a fresh
   * target instead of guessing one.
   */
  | {
      readonly outcome: 'target_mismatch';
      readonly detail: string;
      readonly links: readonly ProjectLink[];
    }
  | { readonly outcome: 'unauthorized'; readonly detail: string }
  | { readonly outcome: 'unavailable'; readonly detail: string }
  /**
   * The named description, plan, details section or step order is no longer the version the
   * proposal presented. Nothing was written.
   */
  | {
      readonly outcome: 'no_change';
      readonly detail: string;
      readonly currentCard: McpProjectCardAnswer;
    }
  /**
   * A proposed milestone repeats an existing step or another proposed step.
   * Nothing was written.
   */
  | {
      readonly outcome: 'step_conflict';
      readonly detail: string;
      readonly conflicts: readonly StepConflict[];
      readonly stepList: readonly ProjectStepView[];
    };

/** Everything the owner is shown, and everything the decision is bound to. */
export interface WriteForm {
  readonly projectId: string;
  readonly projectName: string;
  readonly operation: WriteOperation;
  readonly currentValue: unknown;
  readonly proposedValue: unknown;
  readonly expectedVersion: number | null;
  readonly currentStatus: ProjectStatus;
  readonly proposedStatus: ProjectStatus | null;
  readonly statusVersion: number;
  readonly mode: WriteConfirmationMode;
  /** The link action of a `change_project_link` form; `null` for every other operation. */
  readonly linkAction: LinkAction | null;
  /** The exact stored link a change or removal names; `null` for an addition. */
  readonly linkTarget: LinkTarget | null;
  /** The exact stored link list at the time of the form. */
  readonly linkList: readonly ProjectLink[];
  /** The ordered history entries the owner is asked to decide as one group. */
  readonly historyEntries: readonly {
    readonly text: string;
    readonly occurredAt: string | null;
  }[];
  /** The context parts the owner is asked to decide; `null` for every other operation. */
  readonly context: {
    readonly description: {
      readonly current: string | null;
      readonly proposed: string | null;
      readonly expectedVersion: number;
    } | null;
    /** The whole current and proposed lists, in their order. */
    readonly technologies: {
      readonly current: readonly string[];
      readonly proposed: readonly string[];
      readonly expectedVersion: number;
    } | null;
    readonly plan: {
      readonly current: string | null;
      readonly proposed: string | null;
      readonly expectedVersion: number;
    } | null;
    readonly appendSteps: {
      readonly expectedOrderVersion: number;
      readonly currentCount: number;
      readonly steps: readonly { readonly text: string; readonly state: 'open' | 'done' }[];
    } | null;
  } | null;
}

/** The verified authorization one bound form reserved for itself. */
interface ReservedAuthorization {
  readonly bindingId: string;
  readonly deviceId: string;
  readonly directoryId: string;
  readonly challenge: string;
  readonly attestationExpiresAt: string;
  readonly challengeExpiresAt: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readIdempotencyKey(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length < 1 || raw.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    return undefined;
  }
  return IDEMPOTENCY_KEY_FOREIGN_CHARACTER.test(raw) ? undefined : raw;
}

/**
 * Reads the mode, defaulting to `direct`.
 *
 * A call that names no mode but carries a credential stays `bound`: that is what
 * such a call meant before `direct` existed, and its credential must be checked
 * rather than ignored.
 */
function readMode(raw: unknown, hasAttestation: boolean): WriteMode | undefined {
  if (raw === undefined) {
    return hasAttestation ? 'bound' : 'direct';
  }
  return raw === 'direct' || raw === 'bound' || raw === 'propose' ? raw : undefined;
}

function readAttestation(raw: unknown): string | undefined | 'invalid' {
  if (raw === undefined) {
    return undefined;
  }
  return typeof raw === 'string' ? raw : 'invalid';
}

function readStepId(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length < 1 || [...raw].length > STEP_ID_MAX_CHARACTERS) {
    return undefined;
  }
  return raw;
}

/** The command fingerprint the shared register stores; it names the content. */
function fingerprintOf(write: NormalizedWrite): string {
  switch (write.operation) {
    case 'append_history':
      return fingerprintAddHistoryEntry(write.projectId, { text: write.text });
    case 'append_history_entries':
      return fingerprintAppendHistoryEntries(write.projectId, write.history);
    case 'update_current_state':
      return fingerprintFieldCommand(write.projectId, {
        field: 'currentState',
        expectedVersion: write.expectedVersion,
        text: write.text,
      });
    case 'complete_step':
      return fingerprintStepState(write.projectId, write.stepId, {
        state: 'done',
        expectedVersion: write.expectedVersion,
      });
    case 'set_project_status':
      return fingerprintFieldCommand(write.projectId, {
        field: 'status',
        expectedVersion: write.expectedVersion,
        status: write.status,
      });
    case 'change_project_link':
      return fingerprintLinkCommand(write.projectId, write.command);
    case 'update_project_context':
      return fingerprintUpdateProjectContext(write.projectId, write.command);
  }
}

/**
 * The exact proposal one owner decision authorises.
 *
 * It names the client, the project, the operation, the mode and the idempotency
 * key together with the normalized content, the expected version, and both the
 * current status and the status the write proposes. The proposed and current
 * status are separate keys on purpose: a form that proposes `paused` on an
 * `active` card can never be replayed as `done`.
 */
function decisionPayload(
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
  card: ProjectCardView,
): Record<string, unknown> {
  const base = {
    clientId: client.tokenId,
    projectId: write.projectId,
    operation: write.operation,
    mode: confirmationMode(write.mode),
    idempotencyKey: write.idempotencyKey,
    // The name the caller presented is part of what the form was opened for.
    ...(write.projectName !== undefined && { projectName: write.projectName }),
    currentStatus: card.status,
    statusVersion: card.versions.status.version,
  };
  switch (write.operation) {
    case 'append_history':
      return { ...base, text: write.text };
    case 'append_history_entries':
      // The whole accepted group, in its exact order, with every event date: the
      // form that showed these entries can never write other ones, in another
      // order or with another date.
      return {
        ...base,
        history: write.history.map((entry) => [entry.text, entry.occurredAt] as const),
      };
    case 'update_current_state':
      return { ...base, value: write.text, expectedVersion: write.expectedVersion };
    case 'complete_step':
      return { ...base, stepId: write.stepId, expectedVersion: write.expectedVersion };
    case 'set_project_status':
      return {
        ...base,
        proposedStatus: write.status,
        expectedVersion: write.expectedVersion,
      };
    case 'change_project_link':
      return {
        ...base,
        action: write.command.action,
        expectedVersion: write.command.expectedVersion,
        // The target and the new element are both part of what the owner
        // decides: a form that showed one position can never authorise a change
        // to another, whatever the resumed arguments name.
        target:
          write.command.target === null
            ? null
            : [write.command.target.position, write.command.target.label, write.command.target.url],
        link:
          write.command.link === null
            ? null
            : [write.command.link.label, write.command.link.url],
      };
    case 'update_project_context':
      return {
        ...base,
        description:
          write.command.description === undefined
            ? null
            : [write.command.description.value, write.command.description.expectedVersion],
        plan:
          write.command.plan === undefined
            ? null
            : [write.command.plan.value, write.command.plan.expectedVersion],
        appendSteps:
          write.command.appendSteps === undefined
            ? null
            : [
                write.command.appendSteps.expectedOrderVersion,
                write.command.appendSteps.steps.map((step) => [step.text, step.state]),
              ],
        // A proposal without technologies keeps the payload it had before they
        // existed, so an open confirmation still matches its own request.
        ...(write.command.technologies === undefined
          ? {}
          : {
              technologies: [
                write.command.technologies.value,
                write.command.technologies.expectedVersion,
              ],
            }),
      };
  }
}

function decisionFingerprint(payload: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalPayload(payload), 'utf8').digest('hex');
}

/** The keys that describe the card as it stood, not the proposal itself. */
const CARD_STATE_KEYS: ReadonlySet<string> = new Set(['currentStatus', 'statusVersion']);

/**
 * The fingerprint of the proposal alone, without the card state it was read
 * from.
 *
 * A status change after the form is a conflict, not a different proposal, so it
 * is checked separately. Everything the owner decided — client, project,
 * operation, mode, key, content and expected version — is in this fingerprint,
 * which is what lets a mismatched resume be recognised before any replay.
 */
function proposalFingerprint(payload: Record<string, unknown>): string {
  const proposal = Object.fromEntries(
    Object.entries(payload).filter(([key]) => !CARD_STATE_KEYS.has(key)),
  );
  return decisionFingerprint(proposal);
}

function actorOf(client: AuthenticatedMcpClient): HistoryActor {
  return { type: 'agent', id: client.tokenId, name: client.clientName, source: 'mcp' };
}

function cardOf(projects: ProjectRepository, projectId: string): McpProjectCardAnswer | undefined {
  const card = projects.findCard(projectId);
  return card === undefined ? undefined : projectCardAnswer(card);
}

/**
 * Whether the owner must decide this exact write in the MCP form.
 *
 * A link change is the one operation whose rule depends on its action: adding a
 * link is an agent's own work in a planned or active project, while
 * changing or removing a stored link is always the owner's explicit instruction,
 * which only the form can evidence. A proposal, a status change and every write
 * to a paused or done card need the form as well.
 *
 * The rule is the same for `direct` and `bound`: a verified directory never has
 * fewer rights than the token alone.
 */
function needsConfirmation(write: NormalizedWrite, status: ProjectStatus): boolean {
  if (
    write.mode === 'propose' ||
    write.operation === 'set_project_status' ||
    write.operation === 'update_project_context'
  ) {
    return true;
  }
  if (write.operation === 'change_project_link') {
    return write.command.action !== 'add' || !AUTOMATIC_STATUSES.has(status);
  }
  return !AUTOMATIC_STATUSES.has(status);
}

function existingCommand(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
): { readonly fingerprint: string } | undefined {
  switch (write.operation) {
    case 'append_history':
      return deps.history.findAddCommand(client.tokenId, write.idempotencyKey);
    case 'append_history_entries':
      return deps.history.findGroupCommand(client.tokenId, write.idempotencyKey);
    case 'update_current_state':
      return deps.projects.findFieldCommand(
        client.tokenId,
        fieldCommandOperation('currentState'),
        write.idempotencyKey,
      );
    case 'complete_step':
      return deps.steps.findStateCommand(client.tokenId, write.idempotencyKey);
    case 'set_project_status':
      return deps.projects.findFieldCommand(client.tokenId, fieldCommandOperation('status'), write.idempotencyKey);
    case 'change_project_link':
      return deps.projects.findLinkCommand(client.tokenId, write.idempotencyKey);
    case 'update_project_context':
      return deps.projects.findContextCommand(client.tokenId, write.idempotencyKey);
  }
}

/** Refuses a write whose presented name is not the card's current name. */
function checkProjectName(
  deps: WriteDependencies,
  write: NormalizedWrite,
  nowMs: number,
): WriteAnswer | undefined {
  if (write.projectName === undefined) {
    return undefined;
  }
  const matched = deps.projects.findCardWithNameMatch(write.projectId, write.projectName, nowMs);
  if (matched === undefined) {
    return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
  }
  if (matched.nameMatch === 'current') {
    return undefined;
  }
  if (matched.nameMatch === 'previous') {
    return {
      outcome: 'name_mismatch',
      nameMatch: 'previous',
      currentName: matched.card.name,
      detail:
        'the card was renamed and nothing was written; update projectName in .project-manager.json, read the card with the current name and send the write again',
    };
  }
  return {
    outcome: 'name_mismatch',
    nameMatch: 'unknown',
    detail:
      'this name is not known for the card and nothing was written; ask the owner which project is meant before writing again',
  };
}

function applyWrite(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
  nowMs: number,
): WriteAnswer {
  const actor = actorOf(client);
  const fingerprint = fingerprintOf(write);

  if (write.operation === 'append_history') {
    const outcome = deps.history.addEntry(
      client.tokenId,
      write.idempotencyKey,
      fingerprint,
      write.projectId,
      { text: write.text },
      actor,
      nowMs,
    );
    if (outcome.result === 'idempotency_conflict') {
      return { outcome: 'idempotency_conflict', detail: 'this key already names a different history entry' };
    }
    if (outcome.result === 'not_found') {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    if (outcome.result !== 'applied' && outcome.result !== 'replayed') {
      return { outcome: 'unavailable', detail: 'the history write could not be served' };
    }
    const currentCard = cardOf(deps.projects, write.projectId);
    if (currentCard === undefined) {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    return {
      outcome: outcome.result,
      operation: write.operation,
      projectId: write.projectId,
      effect: outcome.effect,
      currentCard,
      author: actor,
    };
  }

  if (write.operation === 'append_history_entries') {
    // The whole group, its ordered result and its register row share the caller's
    // transaction: a failure on any entry leaves neither that entry nor a success
    // record behind, and an identical retry replays the stored ids.
    const outcome = deps.history.appendEntriesInTransaction(
      client.tokenId,
      write.idempotencyKey,
      fingerprint,
      write.projectId,
      write.history,
      actor,
      nowMs,
    );
    if (outcome.result === 'idempotency_conflict') {
      return { outcome: 'idempotency_conflict', detail: 'this key already names a different history group' };
    }
    if (outcome.result === 'not_found') {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    const card = deps.projects.findCard(write.projectId);
    if (card === undefined) {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    // The entries this command wrote, read back from the stored rows by their
    // recorded ids, so the answer names exactly what was stored even on a replay.
    const written = new Set(outcome.effect.entryIds);
    return {
      outcome: outcome.result,
      operation: write.operation,
      projectId: write.projectId,
      effect: outcome.effect,
      entries: card.history.filter((entry) => written.has(entry.id)),
      currentCard: projectCardAnswer(card),
      author: actor,
    };
  }

  if (write.operation === 'complete_step') {
    const outcome = deps.steps.setStepState(
      client.tokenId,
      write.idempotencyKey,
      fingerprint,
      write.projectId,
      write.stepId,
      { state: 'done', expectedVersion: write.expectedVersion },
      nowMs,
      actor,
    );
    if (outcome.result === 'idempotency_conflict') {
      return { outcome: 'idempotency_conflict', detail: 'this key already names a different step write' };
    }
    if (outcome.result === 'not_found' || outcome.result === 'step_not_found') {
      return { outcome: 'not_found', detail: 'the project or the named step is not in the registry' };
    }
    if (outcome.result === 'version_conflict') {
      return {
        outcome: 'version_conflict',
        detail: 'the step changed after the presented version; refresh the card before writing again',
        current: { step: outcome.currentStep, expectedVersion: outcome.expectedVersion },
      };
    }
    if (outcome.result !== 'applied' && outcome.result !== 'replayed') {
      return { outcome: 'unavailable', detail: 'the step write could not be served' };
    }
    const currentCard = cardOf(deps.projects, write.projectId);
    if (currentCard === undefined) {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    return {
      outcome: outcome.result,
      operation: write.operation,
      projectId: write.projectId,
      effect: outcome.effect,
      currentCard,
      author: actor,
    };
  }

  if (write.operation === 'update_project_context') {
    const outcome = deps.projects.applyContextCommand(
      client.tokenId,
      write.idempotencyKey,
      fingerprint,
      write.projectId,
      write.command,
      nowMs,
      actor,
    );
    if (outcome.result === 'idempotency_conflict') {
      return { outcome: 'idempotency_conflict', detail: 'this key already names a different context update' };
    }
    if (outcome.result === 'not_found') {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    if (outcome.result === 'version_conflict') {
      return {
        outcome: 'version_conflict',
        detail:
          'a named description, plan, details section or step order changed after the presented version; refresh the card before writing again',
        current: outcome.current,
      };
    }
    if (outcome.result === 'step_conflict') {
      return {
        outcome: 'step_conflict',
        detail:
          'a proposed milestone repeats an existing step or another proposed step; refresh the card and use the existing step id when the work is already listed',
        conflicts: outcome.conflicts,
        stepList: outcome.stepList,
      };
    }
    if (outcome.result === 'no_change') {
      return {
        outcome: 'no_change',
        detail: 'the proposal matches the current card; nothing was written',
        currentCard: projectCardAnswer(outcome.card),
      };
    }
    if (outcome.result === 'unreadable_register') {
      return {
        outcome: 'unavailable',
        detail: 'the stored result of this context update cannot be read; nothing was answered from it',
      };
    }
    return {
      outcome: outcome.result,
      operation: write.operation,
      projectId: write.projectId,
      effect: outcome.effect,
      currentCard: projectCardAnswer(outcome.card),
      author: actor,
    };
  }

  if (write.operation === 'change_project_link') {
    const outcome = deps.projects.applyLinkCommand(
      client.tokenId,
      write.idempotencyKey,
      fingerprint,
      write.projectId,
      write.command,
      nowMs,
      actor,
    );
    if (outcome.result === 'idempotency_conflict') {
      return { outcome: 'idempotency_conflict', detail: 'this key already names a different link command' };
    }
    if (outcome.result === 'not_found') {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    if (outcome.result === 'version_conflict') {
      return {
        outcome: 'version_conflict',
        detail: 'the details section changed after the presented version; refresh the card before writing again',
        current: outcome.current,
      };
    }
    if (outcome.result === 'already_present') {
      return {
        outcome: 'already_present',
        detail: 'the exact link is already in the list; nothing was written',
        links: outcome.links,
      };
    }
    if (outcome.result === 'url_conflict') {
      return {
        outcome: 'url_conflict',
        detail:
          'that address is already stored under another label; nothing was written. Read the card and ask the owner whether one of the named links should be changed instead of adding a second entry for the same location',
        links: outcome.links,
        conflicts: outcome.conflicts,
      };
    }
    if (outcome.result === 'target_mismatch') {
      return {
        outcome: 'target_mismatch',
        detail:
          'no element at the named position holds exactly that label and address; read the card again and name the element again',
        links: outcome.links,
      };
    }
    if (outcome.result === 'unreadable_register') {
      return {
        outcome: 'unavailable',
        detail: 'the stored result of this link command cannot be read; nothing was answered from it',
      };
    }
    // The effect is the section the command stored, read from the register on a
    // replay, so it never picks up a later edit of the same card.
    return {
      outcome: outcome.result,
      operation: write.operation,
      projectId: write.projectId,
      effect: {
        field: 'details' as const,
        value: outcome.details,
        version: outcome.version,
        action: write.command.action,
        links: outcome.details.links,
      },
      currentCard: projectCardAnswer(outcome.card),
      author: actor,
    };
  }

  const command =
    write.operation === 'update_current_state'
      ? { field: 'currentState' as const, expectedVersion: write.expectedVersion, text: write.text }
      : { field: 'status' as const, expectedVersion: write.expectedVersion, status: write.status };
  const outcome = deps.projects.applyFieldCommand(
    client.tokenId,
    write.idempotencyKey,
    fingerprint,
    write.projectId,
    command,
    nowMs,
    actor,
  );
  if (outcome.result === 'idempotency_conflict') {
    return { outcome: 'idempotency_conflict', detail: 'this key already names a different field write' };
  }
  if (outcome.result === 'not_found') {
    return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
  }
  if (outcome.result === 'version_conflict') {
    return {
      outcome: 'version_conflict',
      detail: 'the field changed after the presented version; refresh the card before writing again',
      current: outcome.current,
    };
  }
  const currentCard = cardOf(deps.projects, write.projectId);
  if (currentCard === undefined) {
    return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
  }
  return {
    outcome: outcome.result,
    operation: write.operation,
    projectId: write.projectId,
    effect: { field: outcome.field, value: outcome.value, version: outcome.version },
    currentCard,
    author: actor,
  };
}

/** Verifies one presented credential for a write and returns its reservation. */
function inspectBinding(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
  nowMs: number,
): ReservedAuthorization | WriteAnswer {
  if (write.attestation === undefined || write.attestation.trim().length === 0) {
    return {
      outcome: 'unbound',
      reason: 'no_credential',
      detail:
        'this write needs a verified directory binding; request a write challenge, sign it with the local helper, or ask the owner to propose this exact card and change',
    };
  }
  const decoded = decodeAttestation(write.attestation.trim());
  if (decoded === undefined) {
    return {
      outcome: 'unbound',
      reason: 'malformed_credential',
      detail: 'the attestation is not a credential this server can read',
    };
  }
  const payload = decoded.payload;
  const expiresAt = Date.parse(payload.expiresAt);
  if (Number.isNaN(expiresAt) || expiresAt <= nowMs) {
    return {
      outcome: 'unbound',
      reason: 'expired_credential',
      detail: 'the attestation has expired; sign a new one for a fresh write challenge',
    };
  }
  const challenge = deps.challenges.state(payload.challenge, client.tokenId, nowMs);
  if (challenge !== 'active') {
    return {
      outcome: 'unbound',
      reason:
        challenge === 'used'
          ? 'challenge_used'
          : challenge === 'expired'
            ? 'challenge_expired'
            : 'challenge_unknown',
      detail: 'the write challenge is not usable; request a new challenge for this operation',
    };
  }
  const challengeRow = deps.challenges.find(payload.challenge);
  if (
    challengeRow === undefined ||
    challengeRow.projectId !== payload.projectId ||
    challengeRow.projectId !== write.projectId ||
    payload.clientTokenId !== client.tokenId ||
    challengeRow.purpose !== write.operation ||
    payload.purpose !== write.operation
  ) {
    return {
      outcome: 'unbound',
      reason: 'context_mismatch',
      detail: 'the attestation does not name this client, project and write purpose',
    };
  }
  const device = deps.devices.find(payload.deviceId);
  if (device === undefined) {
    return { outcome: 'unbound', reason: 'device_unknown', detail: 'the device named in the attestation is not registered' };
  }
  if (device.revokedAt !== null) {
    return { outcome: 'unbound', reason: 'device_revoked', detail: 'the device named in the attestation has been revoked' };
  }
  if (!verifyAttestationSignature(device.publicKey, decoded.signingInput, decoded.signature)) {
    return {
      outcome: 'unbound',
      reason: 'invalid_signature',
      detail: 'the attestation signature does not match the registered device key',
    };
  }
  const binding = deps.bindings.find(payload.bindingId);
  if (binding === undefined) {
    return { outcome: 'unbound', reason: 'binding_unknown', detail: 'the binding named in the attestation is not in this registry' };
  }
  if (binding.supersededAt !== null) {
    return { outcome: 'unbound', reason: 'binding_superseded', detail: 'the binding named in the attestation has been replaced' };
  }
  if (
    binding.projectId !== write.projectId ||
    binding.deviceId !== device.id ||
    binding.directoryId !== payload.directoryId
  ) {
    return { outcome: 'unbound', reason: 'context_mismatch', detail: 'the attestation does not agree with the current binding' };
  }
  if (deps.projects.findCard(write.projectId) === undefined) {
    return { outcome: 'unbound', reason: 'project_unknown', detail: 'the project named in the attestation is not in this registry' };
  }
  return {
    bindingId: binding.id,
    deviceId: device.id,
    directoryId: binding.directoryId,
    challenge: payload.challenge,
    attestationExpiresAt: payload.expiresAt,
    challengeExpiresAt: challengeRow.expiresAt,
  };
}

/**
 * Re-checks the authorization a form reserved, at the moment of the write.
 *
 * The credential's and the challenge's own validity bounds are read from the
 * form, never extended: a decision taken after either bound has passed is
 * refused and needs a fresh credential and a fresh proposal. The device, the
 * binding and the directory must still be the ones the form reserved.
 */
function checkReservedAuthorization(
  deps: WriteDependencies,
  confirmation: WriteConfirmationRecord,
  nowMs: number,
): WriteAnswer | undefined {
  if (confirmation.mode === 'propose') {
    return undefined;
  }
  if (
    confirmation.attestationExpiresAt === null ||
    Date.parse(confirmation.attestationExpiresAt) <= nowMs
  ) {
    return {
      outcome: 'authorization_expired',
      detail:
        'the signed credential expired before this decision; request a new write challenge and propose the change again',
    };
  }
  if (
    confirmation.challengeExpiresAt === null ||
    Date.parse(confirmation.challengeExpiresAt) <= nowMs
  ) {
    return {
      outcome: 'authorization_expired',
      detail: 'the write challenge expired before this decision; request a new one and propose the change again',
    };
  }
  if (confirmation.challengeNonce === null) {
    return { outcome: 'unbound', reason: 'context_mismatch', detail: 'the form reserved no challenge' };
  }
  const challenge = deps.challenges.find(confirmation.challengeNonce);
  if (challenge === undefined) {
    return { outcome: 'unbound', reason: 'challenge_unknown', detail: 'the challenge of this form is no longer stored' };
  }
  if (
    challenge.tokenId !== confirmation.tokenId ||
    challenge.projectId !== confirmation.projectId ||
    challenge.purpose !== confirmation.operation ||
    // The reservation is what the form holds; a challenge that was never
    // claimed (or was released) does not authorise this write.
    challenge.consumedAt === null
  ) {
    return {
      outcome: 'unbound',
      reason: 'context_mismatch',
      detail: 'the challenge of this form does not authorise this client, project and operation',
    };
  }
  if (confirmation.bindingId === null || confirmation.deviceId === null) {
    return { outcome: 'unbound', reason: 'context_mismatch', detail: 'the form reserved no binding' };
  }
  const device = deps.devices.find(confirmation.deviceId);
  if (device === undefined) {
    return { outcome: 'unbound', reason: 'device_unknown', detail: 'the device of this form is not registered' };
  }
  if (device.revokedAt !== null) {
    return { outcome: 'unbound', reason: 'device_revoked', detail: 'the device of this form has been revoked' };
  }
  const binding = deps.bindings.find(confirmation.bindingId);
  if (binding === undefined) {
    return { outcome: 'unbound', reason: 'binding_unknown', detail: 'the binding of this form is not in this registry' };
  }
  if (binding.supersededAt !== null) {
    return { outcome: 'unbound', reason: 'binding_superseded', detail: 'the binding of this form has been replaced' };
  }
  if (
    binding.projectId !== confirmation.projectId ||
    binding.deviceId !== confirmation.deviceId ||
    binding.directoryId !== confirmation.directoryId
  ) {
    return {
      outcome: 'unbound',
      reason: 'context_mismatch',
      detail: 'the binding of this form no longer names this device, project and directory',
    };
  }
  return undefined;
}

/**
 * Re-checks the credential the resumed request still carries, when it carries
 * one. The signature and every claim must agree with the reservation; a
 * credential that expired meanwhile is refused.
 */
function checkPresentedAttestation(
  deps: WriteDependencies,
  write: NormalizedWrite,
  confirmation: WriteConfirmationRecord,
  nowMs: number,
): WriteAnswer | undefined {
  if (confirmation.mode === 'propose' || write.attestation === undefined) {
    return undefined;
  }
  const decoded = decodeAttestation(write.attestation.trim());
  if (decoded === undefined) {
    return { outcome: 'unbound', reason: 'malformed_credential', detail: 'the attestation is not a credential this server can read' };
  }
  const payload = decoded.payload;
  if (Date.parse(payload.expiresAt) <= nowMs) {
    return {
      outcome: 'authorization_expired',
      detail: 'the signed credential expired before this decision; sign a new one and propose the change again',
    };
  }
  if (
    payload.clientTokenId !== confirmation.tokenId ||
    payload.projectId !== confirmation.projectId ||
    payload.purpose !== confirmation.operation ||
    payload.challenge !== confirmation.challengeNonce ||
    payload.deviceId !== confirmation.deviceId ||
    payload.bindingId !== confirmation.bindingId ||
    payload.directoryId !== confirmation.directoryId
  ) {
    return {
      outcome: 'unbound',
      reason: 'context_mismatch',
      detail: 'the attestation does not name the authorization this form reserved',
    };
  }
  const device = deps.devices.find(payload.deviceId);
  if (device === undefined || device.revokedAt !== null) {
    return {
      outcome: 'unbound',
      reason: device === undefined ? 'device_unknown' : 'device_revoked',
      detail: 'the device named in the attestation is not active',
    };
  }
  if (!verifyAttestationSignature(device.publicKey, decoded.signingInput, decoded.signature)) {
    return {
      outcome: 'unbound',
      reason: 'invalid_signature',
      detail: 'the attestation signature does not match the registered device key',
    };
  }
  return undefined;
}

function formOf(write: NormalizedWrite, card: ProjectCardView): WriteForm {
  let currentValue: unknown = null;
  let proposedValue: unknown = null;
  let expectedVersion: number | null = null;
  let linkAction: LinkAction | null = null;
  let linkTarget: LinkTarget | null = null;
  let linkList: readonly ProjectLink[] = [];
  let historyEntries: WriteForm['historyEntries'] = [];
  let context: WriteForm['context'] = null;
  if (write.operation === 'append_history') {
    proposedValue = write.text;
  } else if (write.operation === 'append_history_entries') {
    historyEntries = write.history.map((entry) => ({
      text: entry.text,
      occurredAt: entry.occurredAt,
    }));
    proposedValue = historyEntries;
  } else if (write.operation === 'update_current_state') {
    currentValue = card.currentState;
    proposedValue = write.text;
    expectedVersion = write.expectedVersion;
  } else if (write.operation === 'complete_step') {
    const step = card.stepList.find((entry) => entry.id === write.stepId);
    currentValue = step === undefined ? null : { id: step.id, text: step.text, state: step.state, version: step.version };
    proposedValue = { id: write.stepId, state: 'done' };
    expectedVersion = write.expectedVersion;
  } else if (write.operation === 'change_project_link') {
    const command = write.command;
    linkAction = command.action;
    linkTarget = command.target;
    linkList = [...card.details.links];
    // The form names exactly the pair that will be stored or removed: the
    // current element for an update or a removal, the new one for an addition.
    currentValue = command.action === 'add' ? null : command.target;
    proposedValue = command.action === 'remove' ? null : command.link;
    expectedVersion = command.expectedVersion;
  } else if (write.operation === 'update_project_context') {
    const descriptionChanged =
      write.command.description !== undefined && write.command.description.value !== card.description;
    const planChanged = write.command.plan !== undefined && write.command.plan.value !== card.plan;
    context = {
      description:
        write.command.description === undefined || !descriptionChanged
          ? null
          : {
              current: card.description,
              proposed: write.command.description.value,
              expectedVersion: write.command.description.expectedVersion,
            },
      plan:
        write.command.plan === undefined || !planChanged
          ? null
          : {
              current: card.plan,
              proposed: write.command.plan.value,
              expectedVersion: write.command.plan.expectedVersion,
            },
      technologies:
        write.command.technologies === undefined || !technologiesChange(card, write.command)
          ? null
          : {
              current: card.details.technologies,
              proposed: write.command.technologies.value,
              expectedVersion: write.command.technologies.expectedVersion,
            },
      appendSteps:
        write.command.appendSteps === undefined
          ? null
          : {
              expectedOrderVersion: write.command.appendSteps.expectedOrderVersion,
              currentCount: card.stepList.length,
              steps: write.command.appendSteps.steps,
            },
    };
    currentValue = {
      description: card.description,
      plan: card.plan,
      technologies: card.details.technologies,
      stepCount: card.stepList.length,
    };
    proposedValue = context;
  } else {
    currentValue = card.status;
    proposedValue = write.status;
    expectedVersion = write.expectedVersion;
  }
  return {
    projectId: card.id,
    projectName: card.name,
    operation: write.operation,
    currentValue,
    proposedValue,
    expectedVersion,
    currentStatus: card.status,
    proposedStatus: write.operation === 'set_project_status' ? write.status : null,
    statusVersion: card.versions.status.version,
    mode: confirmationMode(write.mode),
    linkAction,
    linkTarget,
    linkList,
    historyEntries,
    context,
  };
}

function liveClient(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
): AuthenticatedMcpClient | undefined {
  return deps.tokens.find(client.tokenId);
}

/**
 * Reads one exact element of the stored list.
 *
 * A target names the position and the exact pair, because a stored address may
 * appear twice and only the position then tells the elements apart. A blank
 * label, a missing address or a negative position is not a target at all; whether
 * the element is still there is checked against the stored list inside the write.
 */
function readLinkTarget(raw: unknown): LinkTarget | undefined {
  if (!isPlainObject(raw)) {
    return undefined;
  }
  const accepted = new Set(['position', 'label', 'url']);
  if (Object.keys(raw).some((key) => !accepted.has(key))) {
    return undefined;
  }
  const position = raw['position'];
  if (typeof position !== 'number' || !Number.isSafeInteger(position) || position < 0) {
    return undefined;
  }
  const link = readProjectLink({ label: raw['label'], url: raw['url'] });
  if (link === undefined) {
    return undefined;
  }
  return { position, label: link.label, url: link.url };
}

/**
 * Reads one link command out of tool arguments.
 *
 * The action decides which fields the command carries: `add` names one link,
 * `update` names a target and the new link, `remove` names only the target. A
 * field the action does not use, a missing one it does, or a link that breaks the
 * shared label and address rule refuses the whole command, so no combination the
 * stored list could not answer is ever attempted.
 */
export function readLinkCommand(raw: unknown): LinkCommand | 'invalid' {
  if (!isPlainObject(raw)) {
    return 'invalid';
  }
  const accepted = new Set(['action', 'expectedVersion', 'link', 'target']);
  if (Object.keys(raw).some((key) => !accepted.has(key))) {
    return 'invalid';
  }
  const action = raw['action'];
  if (!isLinkAction(action)) {
    return 'invalid';
  }
  const expectedVersion = readProjectVersion(raw['expectedVersion']);
  if (expectedVersion === undefined) {
    return 'invalid';
  }

  switch (action) {
    case 'add': {
      if (raw['target'] !== undefined) {
        return 'invalid';
      }
      const link = readProjectLink(raw['link']);
      return link === undefined
        ? 'invalid'
        : { action, expectedVersion, link, target: null };
    }
    case 'update': {
      const target = readLinkTarget(raw['target']);
      const link = readProjectLink(raw['link']);
      return target === undefined || link === undefined
        ? 'invalid'
        : { action, expectedVersion, link, target };
    }
    case 'remove': {
      if (raw['link'] !== undefined) {
        return 'invalid';
      }
      const target = readLinkTarget(raw['target']);
      return target === undefined
        ? 'invalid'
        : { action, expectedVersion, link: null, target };
    }
  }
}

/**
 * Reads one write request from tool arguments.
 *
 * The project id is kept exactly as given. A blank id, a missing key or a value
 * that breaks the shared field rules is invalid input. `nowMs` is the server's
 * clock, used only to refuse an event date in the future.
 */
export function readWriteRequest(
  operation: WriteOperation,
  raw: unknown,
  nowMs: number = Date.now(),
): NormalizedWrite | WriteAnswer {
  if (!isPlainObject(raw)) {
    return { outcome: 'invalid_input', detail: 'the write arguments must be an object' };
  }
  const projectId = readProjectId(raw['projectId']);
  const idempotencyKey = readIdempotencyKey(raw['idempotencyKey']);
  const attestation = readAttestation(raw['attestation']);
  const mode = readMode(raw['mode'], attestation !== undefined);
  const projectName = raw['projectName'] === undefined ? undefined : readProjectName(raw['projectName']);
  if (projectId === undefined) {
    return { outcome: 'invalid_input', detail: 'projectId must be the exact stored id as a non-blank string' };
  }
  if (idempotencyKey === undefined) {
    return {
      outcome: 'invalid_input',
      detail: 'idempotencyKey must be 1 to 128 characters of letters, digits, "_" or "-"',
    };
  }
  if (mode === undefined) {
    return { outcome: 'invalid_input', detail: 'mode must be "direct", "bound" or "propose"' };
  }
  if (raw['projectName'] !== undefined && projectName === undefined) {
    return { outcome: 'invalid_input', detail: 'projectName must be a non-empty name without control characters' };
  }
  if (attestation === 'invalid') {
    return { outcome: 'invalid_input', detail: 'attestation must be the value the local tool printed, as a string' };
  }
  if (mode === 'direct' && attestation !== undefined) {
    return { outcome: 'invalid_input', detail: 'a direct write takes no attestation; use mode "bound" with a credential' };
  }

  if (operation === 'append_history') {
    const command = readAddHistoryCommand({ text: raw['text'] });
    if (command === undefined) {
      return { outcome: 'invalid_input', detail: 'text must be a non-empty history entry within the shared length limit' };
    }
    return { operation, projectId, projectName, idempotencyKey, text: command.text, mode, attestation };
  }
  if (operation === 'append_history_entries') {
    const accepted = new Set(['projectId', 'projectName', 'idempotencyKey', 'mode', 'attestation', 'history']);
    if (Object.keys(raw).some((key) => !accepted.has(key))) {
      return { outcome: 'invalid_input', detail: 'the group append contains an unknown field' };
    }
    // The whole list is checked here, before any form: one malformed entry refuses
    // the group instead of writing the rest.
    const read = readAppendHistoryEntriesCommand(raw['history'], nowMs);
    if (!read.ok) {
      return {
        outcome: 'invalid_input',
        detail: read.reason === 'empty_list' ? read.detail : `history[${read.index}]: ${read.detail}`,
      };
    }
    return { operation, projectId, projectName, idempotencyKey, history: read.command, mode, attestation };
  }
  if (operation === 'update_current_state') {
    const command = readFieldCommand('currentState', { value: raw['value'], expectedVersion: raw['expectedVersion'] });
    if (command === undefined || command.field !== 'currentState') {
      return { outcome: 'invalid_input', detail: 'value and expectedVersion must match the current-state field rules' };
    }
    return {
      operation,
      projectId,
      projectName,
      idempotencyKey,
      text: command.text,
      expectedVersion: command.expectedVersion,
      mode,
      attestation,
    };
  }
  if (operation === 'complete_step') {
    const stepId = readStepId(raw['stepId']);
    const command = readStepStateCommand({ state: 'done', expectedVersion: raw['expectedVersion'] });
    if (stepId === undefined || command === undefined) {
      return { outcome: 'invalid_input', detail: 'stepId and expectedVersion must name one existing step version' };
    }
    return { operation, projectId, projectName, idempotencyKey, stepId, expectedVersion: command.expectedVersion, mode, attestation };
  }
  if (operation === 'update_project_context') {
    const accepted = new Set([
      'projectId',
      'projectName',
      'idempotencyKey',
      'mode',
      'attestation',
      'description',
      'plan',
      'technologies',
      'appendSteps',
    ]);
    if (Object.keys(raw).some((key) => !accepted.has(key))) {
      return { outcome: 'invalid_input', detail: 'the context update contains an unknown field' };
    }
    const command = readUpdateProjectContextCommand({
      ...(raw['description'] !== undefined && { description: raw['description'] }),
      ...(raw['plan'] !== undefined && { plan: raw['plan'] }),
      ...(raw['technologies'] !== undefined && { technologies: raw['technologies'] }),
      ...(raw['appendSteps'] !== undefined && { appendSteps: raw['appendSteps'] }),
    });
    if (command === undefined) {
      return {
        outcome: 'invalid_input',
        detail:
          'at least one of description, plan, technologies or appendSteps is required; each present part must name every key, follow the shared text, technology and step rules, and appendSteps.steps must hold at least one milestone',
      };
    }
    return { operation, projectId, projectName, idempotencyKey, command, mode, attestation };
  }
  if (operation === 'change_project_link') {
    const command = readLinkCommand({
      action: raw['action'],
      expectedVersion: raw['expectedVersion'],
      ...(raw['link'] !== undefined && { link: raw['link'] }),
      ...(raw['target'] !== undefined && { target: raw['target'] }),
    });
    if (command === 'invalid') {
      return {
        outcome: 'invalid_input',
        detail:
          'action must be "add", "update" or "remove"; add needs link, update needs target and link, remove needs target; the label and the absolute http or https address follow the shared rules and expectedVersion must be the details version',
      };
    }
    return { operation, projectId, projectName, idempotencyKey, command, mode, attestation };
  }
  const command = readStatusCommand({ value: raw['status'], expectedVersion: raw['expectedVersion'] });
  if (command === undefined || command.field !== 'status') {
    return { outcome: 'invalid_input', detail: 'status and expectedVersion must match the status field rules' };
  }
  return {
    operation: 'set_project_status',
    projectId,
    projectName,
    idempotencyKey,
    status: command.status,
    expectedVersion: command.expectedVersion,
    mode,
    attestation,
  };
}

/**
 * Answers a write that already ran, without a new decision or credential.
 *
 * The register is keyed by the authenticated client and the idempotency key, so
 * an identical retry after a lost answer reads the effect that was stored. A
 * different command under the same key is refused here.
 */
function replayIfStored(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
): WriteAnswer | undefined {
  const existing = existingCommand(deps, client, write);
  if (existing === undefined) {
    return undefined;
  }
  if (existing.fingerprint !== fingerprintOf(write)) {
    return { outcome: 'idempotency_conflict', detail: 'this key already names a different write' };
  }
  return applyWrite(deps, client, write, deps.now());
}

interface OpenedConfirmation {
  readonly confirmation: WriteConfirmationRecord;
  readonly card: ProjectCardView;
}

/**
 * Opens one form and reserves its authorization in the same transaction.
 *
 * The challenge is claimed with a conditional update that only matches an
 * unused, unexpired row, so two concurrent forms cannot both win it. If the
 * claim fails, no confirmation row is stored and no form is returned. The
 * fingerprint and the stored status are computed from the card read inside the
 * transaction, so the proposal the owner sees is exactly what the decision
 * binds.
 */
function openConfirmation(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
  authorization: ReservedAuthorization | undefined,
): OpenedConfirmation | WriteAnswer {
  const open = deps.database.transaction((): OpenedConfirmation | WriteAnswer => {
    const card = deps.projects.findCard(write.projectId);
    if (card === undefined) {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    if (write.operation === 'complete_step' && card.stepList.every((step) => step.id !== write.stepId)) {
      return { outcome: 'not_found', detail: 'the named step is not in this project' };
    }
    const misnamed = checkProjectName(deps, write, deps.now());
    if (misnamed !== undefined) {
      return misnamed;
    }
    // The card is read again inside this transaction, so a change that landed
    // between the first read and this form is answered here instead of being
    // reserved for a proposal the owner can no longer accept.
    const prechecked = writePrecheck(write, card);
    if (prechecked !== undefined) {
      return prechecked;
    }
    if (authorization !== undefined) {
      // The claim only matches an unused, unexpired challenge, so a second form
      // can never be issued for the same authorization. A failed claim leaves
      // no confirmation row behind: the transaction rolls back.
      if (!deps.challenges.reserve(authorization.challenge, deps.now())) {
        const state = deps.challenges.state(authorization.challenge, client.tokenId, deps.now());
        return {
          outcome: 'unbound',
          reason: state === 'expired' ? 'challenge_expired' : 'challenge_used',
          detail:
            state === 'expired'
              ? 'the write challenge expired before the form could reserve it; request a new one'
              : 'the write challenge was already claimed; request a new one',
        };
      }
    }
    const payload = decisionPayload(client, write, card);
    const id = WriteConfirmationRepository.newId();
    deps.confirmations.insert({
      id,
      tokenId: client.tokenId,
      projectId: write.projectId,
      operation: write.operation,
      fingerprint: decisionFingerprint(payload),
      payload,
      projectStatus: card.status,
      statusVersion: card.versions.status.version,
      mode: confirmationMode(write.mode),
      bindingId: authorization?.bindingId ?? null,
      deviceId: authorization?.deviceId ?? null,
      directoryId: authorization?.directoryId ?? null,
      challengeNonce: authorization?.challenge ?? null,
      attestationExpiresAt: authorization?.attestationExpiresAt ?? null,
      challengeExpiresAt: authorization?.challengeExpiresAt ?? null,
      nowMs: deps.now(),
    });
    const confirmation = deps.confirmations.find(id);
    if (confirmation === undefined) {
      throw new Error('The write confirmation disappeared inside its own transaction.');
    }
    return { confirmation, card };
  });

  return open.immediate();
}

/**
 * The section as the write is about to present it, or the reason it cannot.
 *
 * A link command names one version of the whole "Technologie i szczegóły" section, so
 * a stale version is answered first: the caller gets the current text, the
 * ordered list and the version with its author and time, and decides again from
 * a fresh read. Only a current version lets the exact pair, the address conflict
 * or the target be resolved, and only then can a form be opened.
 *
 * It runs before a form is opened so the owner is never asked to decide a change
 * the stored list cannot answer. The write itself repeats the same checks inside
 * its transaction, which is what makes the answer durable against a change that
 * lands in between.
 */
function linkPrecheck(write: NormalizedWrite, card: ProjectCardView): WriteAnswer | undefined {
  if (write.operation !== 'change_project_link') {
    return undefined;
  }
  const command = write.command;
  const detailsVersion = card.versions.details;
  if (detailsVersion.version !== command.expectedVersion) {
    return {
      outcome: 'version_conflict',
      detail: 'the details section changed after the presented version; refresh the card before writing again',
      current: { value: card.details, version: detailsVersion },
    };
  }

  const computed = computeLinkChange(card.details.links, command);
  if (computed.result === 'already_present') {
    return {
      outcome: 'already_present',
      detail: 'the exact link is already in the list; nothing was written',
      links: card.details.links,
    };
  }
  if (computed.result === 'url_conflict') {
    return {
      outcome: 'url_conflict',
      detail:
        'that address is already stored under another label; nothing was written. Read the card and ask the owner whether one of the named links should be changed instead of adding a second entry for the same location',
      links: card.details.links,
      conflicts: computed.conflicts,
    };
  }
  if (computed.result === 'target_mismatch') {
    return {
      outcome: 'target_mismatch',
      detail:
        'no element at the named position holds exactly that label and address; read the card again and name the element again',
      links: card.details.links,
    };
  }
  return undefined;
}

/**
 * The named context parts as the write is about to present them, or the reason
 * it cannot.
 *
 * A stale version of any named field or of the step order is answered first.
 * Duplicate milestones are answered next. A proposal that would change nothing
 * is a no-op. None of these answers opens a form or writes a register row.
 */
function contextPrecheck(write: NormalizedWrite, card: ProjectCardView): WriteAnswer | undefined {
  if (write.operation !== 'update_project_context') {
    return undefined;
  }
  const stale = contextVersionConflict(card, write.command);
  if (stale !== undefined) {
    return {
      outcome: 'version_conflict',
      detail:
        'a named description, plan, details section or step order changed after the presented version; refresh the card before writing again',
      current: stale,
    };
  }
  if (write.command.appendSteps !== undefined) {
    const conflicts = findStepConflicts(card.stepList, write.command.appendSteps.steps);
    if (conflicts.length > 0) {
      return {
        outcome: 'step_conflict',
        detail:
          'a proposed milestone repeats an existing step or another proposed step; refresh the card and use the existing step id when the work is already listed',
        conflicts,
        stepList: card.stepList,
      };
    }
  }
  if (contextProposalHasNoChange(card, write.command)) {
    return {
      outcome: 'no_change',
      detail: 'the proposal matches the current card; nothing was written',
      currentCard: projectCardAnswer(card),
    };
  }
  return undefined;
}

function writePrecheck(write: NormalizedWrite, card: ProjectCardView): WriteAnswer | undefined {
  return linkPrecheck(write, card) ?? contextPrecheck(write, card);
}

/**
 * Starts one write: replay, refuse a card or credential that does not match,
 * apply an allowed automatic write, or open a confirmation without changing the
 * project.
 */
export function beginWrite(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
): WriteAnswer {
  const live = liveClient(deps, client);
  if (live === undefined) {
    return { outcome: 'unauthorized', detail: 'this token is no longer active' };
  }

  const replayed = replayIfStored(deps, live, write);
  if (replayed !== undefined) {
    return replayed;
  }

  if (write.mode === 'direct' && write.projectName === undefined) {
    return {
      outcome: 'invalid_input',
      detail:
        'a direct write needs projectName: pass the name from .project-manager.json, or the exact name read_project_card returned for the card the owner means',
    };
  }

  let card = deps.projects.findCard(write.projectId);
  if (card === undefined) {
    return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
  }
  const misnamed = checkProjectName(deps, write, deps.now());
  if (misnamed !== undefined) {
    return misnamed;
  }

  let authorization: ReservedAuthorization | undefined;
  if (write.mode === 'bound') {
    // The credential is checked before any answer about the list: an unbound
    // automatic write must never look like a successful no-op.
    const inspected = inspectBinding(deps, live, write, deps.now());
    if ('outcome' in inspected) {
      return inspected;
    }
    authorization = inspected;
  }

  // A stale version, an exact pair that is already present, an address stored
  // under another label and a target that no longer matches are answered only
  // once the authorization is settled, and always before a form is opened.
  const prechecked = writePrecheck(write, card);
  if (prechecked !== undefined) {
    return prechecked;
  }

  if (!needsConfirmation(write, card.status)) {
    let written: WriteAnswer;
    try {
      written = commitAutomatic(deps, live, write, authorization);
    } catch (error) {
      // The transaction rolled back as a whole; the store's message stays here.
      console.error(`[mcp] write failed: ${(error as Error).message}`);
      return { outcome: 'unavailable', detail: 'the write could not be served; nothing was changed' };
    }
    if (written.outcome !== 'status_conflict') {
      return written;
    }
    // The project became paused or done after the first status read. Nothing
    // was written; the owner now has to confirm this exact change.
    const latest = deps.projects.findCard(write.projectId);
    if (latest === undefined) {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    card = latest;
  }

  const opened = openConfirmation(deps, live, write, authorization);
  if ('outcome' in opened) {
    return opened;
  }
  return {
    outcome: 'confirmation_required',
    detail: 'the owner must accept this exact change in the MCP form before anything is written',
    confirmationId: opened.confirmation.id,
    expiresAt: opened.confirmation.expiresAt,
    form: formOf(write, opened.card),
  };
}

/**
 * The automatic path: one transaction re-checks the token, the name, the status
 * and, for a bound write, the credential, whose challenge is consumed with the
 * effect.
 */
function commitAutomatic(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
  inspected: ReservedAuthorization | undefined,
): WriteAnswer {
  const commit = deps.database.transaction((): WriteAnswer => {
    const live = liveClient(deps, client);
    if (live === undefined) {
      return { outcome: 'unauthorized', detail: 'this token is no longer active' };
    }
    const replayed = replayIfStored(deps, live, write);
    if (replayed !== undefined) {
      return replayed;
    }
    if (inspected !== undefined) {
      const rebound = inspectBinding(deps, live, write, deps.now());
      if ('outcome' in rebound) {
        return rebound;
      }
    }
    const card = deps.projects.findCard(write.projectId);
    if (card === undefined) {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    const misnamed = checkProjectName(deps, write, deps.now());
    if (misnamed !== undefined) {
      return misnamed;
    }
    if (!AUTOMATIC_STATUSES.has(card.status)) {
      return {
        outcome: 'status_conflict',
        detail: 'the project became paused or done before the automatic write; retry so the owner can confirm',
        currentStatus: card.status,
        statusVersion: card.versions.status.version,
      };
    }
    // The version and the list are re-checked inside the transaction that
    // writes, so a concurrent edit can never be overwritten by this command.
    const prechecked = writePrecheck(write, card);
    if (prechecked !== undefined) {
      return prechecked;
    }
    const written = applyWrite(deps, live, write, deps.now());
    if (written.outcome === 'applied' && inspected !== undefined) {
      if (!deps.challenges.consume(inspected.challenge, deps.now())) {
        throw new Error('The write challenge could not be consumed with the effect.');
      }
    }
    return written;
  });
  return commit.immediate();
}

function outcomeOfDecision(
  decision: 'declined' | 'cancelled' | 'expired' | 'unconfirmed' | 'invalid',
): WriteAnswer {
  switch (decision) {
    case 'declined':
      return { outcome: 'declined', detail: 'the owner declined this write' };
    case 'cancelled':
      return { outcome: 'cancelled', detail: 'the owner cancelled this write' };
    case 'expired':
      return { outcome: 'expired', detail: 'the confirmation expired before it was answered' };
    case 'unconfirmed':
      return { outcome: 'unconfirmed', detail: 'no confirmation answer was returned' };
    default:
      return { outcome: 'invalid_confirmation', detail: 'the accepted content does not match the form that was shown' };
  }
}

/**
 * Closes one pending confirmation that was used with a mismatched proposal.
 *
 * Only a form that belongs to this active client and is still pending can be
 * closed. Another client's form, an unknown id and an already settled decision
 * are left exactly as they are, so a foreign token can never cancel someone
 * else's authorization. The closing runs in one transaction, which is what makes
 * the refusal durable: a later resume of the original request finds the form
 * `invalid` instead of an unused authorization.
 */
export function closeMismatchedConfirmation(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  confirmationId: string,
): boolean {
  const close = deps.database.transaction((): boolean => {
    // A token revoked after the form opened cannot close it: only the client
    // that still owns the authorization may end it.
    const live = liveClient(deps, client);
    if (live === undefined) {
      return false;
    }
    const current = deps.confirmations.find(confirmationId);
    if (current === undefined || current.tokenId !== live.tokenId) {
      return false;
    }
    if (current.decision !== null || current.consumedAt !== null) {
      return false;
    }
    deps.confirmations.decideRaw(current.id, 'invalid', deps.now());
    return true;
  });
  return close.immediate();
}

/**
 * Settles one confirmation and, only after an accepted decision, writes.
 *
 * A declined, cancelled, expired or mismatched answer leaves the project
 * unchanged and closes the authorization the form reserved, so the same
 * challenge or decision can never be used again.
 *
 * A resume whose exact project id, operation or proposal differs from the form
 * is a mismatch, not an unknown form: the pending authorization is closed with
 * `invalid` before the answer, so retrying the original request with the same
 * form and answer is refused too. The replay of an identical, already executed
 * command is checked after that, so it can never hide a mismatched use — in
 * particular, replaying another already executed command through this form does
 * not leave the form pending.
 */
export function resumeWrite(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
  confirmationId: string,
  decision: 'accepted' | 'declined' | 'cancelled' | 'unconfirmed' | 'invalid',
): WriteAnswer {
  const live = liveClient(deps, client);
  if (live === undefined) {
    return { outcome: 'unauthorized', detail: 'this token is no longer active' };
  }

  const confirmation = deps.confirmations.find(confirmationId);
  if (confirmation === undefined || confirmation.tokenId !== live.tokenId) {
    // An unknown id and another client's form are answered the same way and
    // are never modified by this call.
    return { outcome: 'invalid_confirmation', detail: 'unknown confirmation for this client' };
  }
  if (confirmation.projectId !== write.projectId || confirmation.operation !== write.operation) {
    closeMismatchedConfirmation(deps, live, confirmation.id);
    return {
      outcome: 'invalid_confirmation',
      detail: 'the resumed write names another project or operation than the form that was shown',
    };
  }

  const card = deps.projects.findCard(write.projectId);
  if (card === undefined) {
    return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
  }
  if (proposalFingerprint(decisionPayload(live, write, card)) !== proposalFingerprint(confirmation.payload)) {
    closeMismatchedConfirmation(deps, live, confirmation.id);
    return {
      outcome: 'invalid_confirmation',
      detail: 'the resumed write does not match the proposal that was shown',
    };
  }

  const replayed = replayIfStored(deps, live, write);
  if (replayed !== undefined) {
    return replayed;
  }

  try {
    if (decision !== 'accepted') {
      return settleRefusal(deps, live, confirmation, decision);
    }
    return commitConfirmed(deps, live, write, confirmation.id);
  } catch (error) {
    // A failed final transaction rolls back entirely. The form is closed
    // afterwards so the same decision cannot be replayed for another attempt.
    try {
      deps.confirmations.decide(confirmation.id, 'invalid', deps.now());
    } catch {
      // A store that failed once may fail again; the answer below still states
      // that nothing was confirmed.
    }
    console.error(`[mcp] write failed: ${(error as Error).message}`);
    return { outcome: 'unavailable', detail: 'the write could not be confirmed; nothing was changed' };
  }
}

/** Records a refusal once and closes the authorization the form reserved. */
function settleRefusal(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  confirmation: WriteConfirmationRecord,
  decision: 'declined' | 'cancelled' | 'unconfirmed' | 'invalid',
): WriteAnswer {
  const settle = deps.database.transaction((): WriteAnswer => {
    const live = liveClient(deps, client);
    if (live === undefined) {
      return { outcome: 'unauthorized', detail: 'this token is no longer active' };
    }
    const current = deps.confirmations.find(confirmation.id);
    if (current === undefined) {
      return { outcome: 'invalid_confirmation', detail: 'unknown confirmation for this client' };
    }
    if (current.decision === 'accepted') {
      return current.consumedAt !== null
        ? { outcome: 'invalid_confirmation', detail: 'this confirmation was already used' }
        : { outcome: 'invalid_confirmation', detail: 'this confirmation was already accepted' };
    }
    if (current.decision !== null) {
      return outcomeOfDecision(
        current.decision === 'invalid' ? 'invalid' : current.decision,
      );
    }
    if (Date.parse(current.expiresAt) <= deps.now()) {
      deps.confirmations.decideRaw(current.id, 'expired', deps.now());
      return outcomeOfDecision('expired');
    }
    deps.confirmations.decideRaw(current.id, decision, deps.now());
    return outcomeOfDecision(decision);
  });
  return settle.immediate();
}

/**
 * The final transaction of one accepted form.
 *
 * It starts only after the decision was taken, and inside it re-checks the
 * token, the decision's validity, the authorization's validity and scope, the
 * project status and version, and the exact proposal. The effect, the decision
 * and the consumption of the authorization commit together; any refusal closes
 * the form so it cannot be replayed, and any thrown error rolls everything back.
 */
function commitConfirmed(
  deps: WriteDependencies,
  client: AuthenticatedMcpClient,
  write: NormalizedWrite,
  confirmationId: string,
): WriteAnswer {
  const commit = deps.database.transaction((): WriteAnswer => {
    const live = liveClient(deps, client);
    if (live === undefined) {
      return { outcome: 'unauthorized', detail: 'this token is no longer active' };
    }
    const replayed = replayIfStored(deps, live, write);
    if (replayed !== undefined) {
      if (deps.confirmations.find(confirmationId)?.decision === 'accepted') {
        deps.confirmations.consumeRaw(confirmationId, deps.now());
      }
      return replayed;
    }

    const confirmation = deps.confirmations.find(confirmationId);
    if (confirmation === undefined || confirmation.tokenId !== live.tokenId) {
      return { outcome: 'invalid_confirmation', detail: 'unknown confirmation for this client' };
    }
    if (confirmation.projectId !== write.projectId || confirmation.operation !== write.operation) {
      // Defence in depth: the resume path already closes this, and the same
      // rule inside the final transaction keeps the answer durable.
      if (confirmation.decision === null && confirmation.consumedAt === null) {
        deps.confirmations.decideRaw(confirmation.id, 'invalid', deps.now());
      }
      return {
        outcome: 'invalid_confirmation',
        detail: 'the resumed write names another project or operation than the form that was shown',
      };
    }
    if (confirmation.decision !== null && confirmation.decision !== 'accepted') {
      return outcomeOfDecision(confirmation.decision);
    }
    if (confirmation.decision === 'accepted' && confirmation.consumedAt !== null) {
      return { outcome: 'invalid_confirmation', detail: 'this confirmation was already used' };
    }
    if (confirmation.decision === 'accepted') {
      // An acceptance only ever commits together with its effect, so this is a
      // row that can no longer authorise anything.
      return { outcome: 'invalid_confirmation', detail: 'this confirmation can no longer authorise a write' };
    }

    const nowMs = deps.now();
    if (Date.parse(confirmation.expiresAt) <= nowMs) {
      closeConfirmation(deps, confirmation, 'expired', nowMs);
      return outcomeOfDecision('expired');
    }

    const authorizationFailure = checkReservedAuthorization(deps, confirmation, nowMs);
    if (authorizationFailure !== undefined) {
      closeConfirmation(deps, confirmation, 'invalid', nowMs);
      return authorizationFailure;
    }

    const card = deps.projects.findCard(write.projectId);
    if (card === undefined) {
      return { outcome: 'not_found', detail: `no project has the id "${write.projectId}"` };
    }
    if (card.status !== confirmation.projectStatus || card.versions.status.version !== confirmation.statusVersion) {
      closeConfirmation(deps, confirmation, 'invalid', nowMs);
      return {
        outcome: 'status_conflict',
        detail: 'the project status changed after the form; present a new proposal',
        currentStatus: card.status,
        statusVersion: card.versions.status.version,
      };
    }
    // The exact proposal comes before the presented credential: a changed
    // request can never borrow the form's authority, whatever it carries.
    if (confirmation.fingerprint !== decisionFingerprint(decisionPayload(live, write, card))) {
      closeConfirmation(deps, confirmation, 'invalid', nowMs);
      return {
        outcome: 'invalid_confirmation',
        detail: 'the resumed write does not match the form that was shown',
      };
    }
    const misnamed = checkProjectName(deps, write, nowMs);
    if (misnamed !== undefined) {
      closeConfirmation(deps, confirmation, 'invalid', nowMs);
      return misnamed;
    }
    const attestationFailure = checkPresentedAttestation(deps, write, confirmation, nowMs);
    if (attestationFailure !== undefined) {
      closeConfirmation(deps, confirmation, 'invalid', nowMs);
      return attestationFailure;
    }

    const written = applyWrite(deps, live, write, nowMs);
    if (written.outcome === 'applied' || written.outcome === 'replayed') {
      if (confirmation.decision === null) {
        deps.confirmations.decideRaw(confirmation.id, 'accepted', nowMs);
      }
      if (!deps.confirmations.consumeRaw(confirmation.id, nowMs)) {
        throw new Error('The accepted confirmation could not be consumed with the effect.');
      }
      return written;
    }
    // The shared service refused inside this transaction: nothing was written,
    // so the form is closed rather than left available for another attempt.
    closeConfirmation(deps, confirmation, 'invalid', nowMs);
    return written;
  });
  return commit.immediate();
}

/**
 * Closes one form so it cannot authorise a write again.
 *
 * An undecided form records the reason it can no longer be used. A form that
 * was already accepted is burned by consuming it, which keeps the accepted
 * decision on record while ending its authority.
 */
function closeConfirmation(
  deps: WriteDependencies,
  confirmation: WriteConfirmationRecord,
  reason: 'expired' | 'invalid',
  nowMs: number,
): void {
  const current = deps.confirmations.find(confirmation.id);
  if (current === undefined || current.consumedAt !== null) {
    return;
  }
  if (current.decision === null) {
    deps.confirmations.decideRaw(current.id, reason, nowMs);
    return;
  }
  if (current.decision === 'accepted') {
    deps.confirmations.consumeRaw(current.id, nowMs);
  }
}

export function writeChallengePurpose(raw: unknown): WriteOperation | undefined {
  return typeof raw === 'string' && (WRITE_OPERATIONS as readonly string[]).includes(raw)
    ? (raw as WriteOperation)
    : undefined;
}
