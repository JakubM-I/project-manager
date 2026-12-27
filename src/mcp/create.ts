import { createHash } from 'node:crypto';
import type { SqliteDatabase } from '../db/database.js';
import {
  fingerprintMcpCreateProjectInput,
  readMcpCreateProjectInput,
  type CreateProjectHistoryEntry,
  type CreateProjectStep,
  type McpCreateKind,
  type McpCreateProjectInput,
} from '../projects/create-request.js';
import type { HistoryActor } from '../projects/history.js';
import type { ProjectLink, ProjectStatus } from '../projects/project.js';
import type { ProjectRepository } from '../projects/repository.js';
import { PROJECT_SEARCH_LIMIT, type ProjectSearchMatch } from '../projects/search.js';
import { canonicalPayload } from './approvals.js';
import {
  CreateConfirmationRepository,
  type CreateConfirmationRecord,
} from './create-confirmations.js';
import { formMessageSize, FORM_MESSAGE_MAX_BYTES } from './form-size.js';
import { planStepsDifference } from './plan-steps.js';
import { projectCardAnswer, type McpProjectCardAnswer } from './read.js';
import { panelOrigin, projectCardUrl, UNROUTABLE_PROJECT_URL_DETAIL } from './project-url.js';
import type { AuthenticatedMcpClient, McpClientTokenRepository } from './tokens.js';

export const CREATE_PROJECT_MCP_OPERATION = 'create_project';

const IDEMPOTENCY_KEY_MAX_LENGTH = 128;
const IDEMPOTENCY_KEY_FOREIGN_CHARACTER = /[^A-Za-z0-9_-]/;

export interface CreateDependencies {
  readonly database: SqliteDatabase;
  readonly projects: ProjectRepository;
  readonly tokens: McpClientTokenRepository;
  readonly confirmations: CreateConfirmationRepository;
  readonly now: () => number;
  readonly port?: number;
  readonly publicOrigin?: string;
}

export interface NormalizedCreate {
  readonly operation: typeof CREATE_PROJECT_MCP_OPERATION;
  readonly idempotencyKey: string;
  readonly input: McpCreateProjectInput;
}

export interface CreateForm {
  readonly operation: typeof CREATE_PROJECT_MCP_OPERATION;
  readonly kind: McpCreateKind;
  readonly name: string;
  readonly status: ProjectStatus;
  readonly description: string | null;
  readonly currentState: string | null;
  readonly source: { readonly id: string; readonly name: string } | null;
  readonly consideredCandidates: readonly ProjectSearchMatch[];
  readonly distinct: boolean;
  /** The exact ordered links the new card will start with. */
  readonly links: readonly ProjectLink[];
  /** The exact ordered technologies, or `null` when the proposal did not name them. */
  readonly technologies: readonly string[] | null;
  /** The exact plan the new card will start with, or `null` when it has none. */
  readonly plan: string | null;
  /** Every milestone the new card will start with, in the order it will show. */
  readonly steps: readonly CreateProjectStep[];
  /** The stated reason for a registration without plan and steps, or `null`. */
  readonly planUnavailableReason: string | null;
  /** Every history entry the new card will start with, in the order it will keep. */
  readonly history: readonly CreateProjectHistoryEntry[];
  /** The owner's stated reason for a registration without history, or `null`. */
  readonly historyUnavailableReason: string | null;
}

/** One part an ongoing registration must carry before the owner sees a form. */
export type RegistrationPart = 'description' | 'technologies' | 'plan' | 'steps' | 'history';

export type CreateAnswer =
  | {
      readonly outcome: 'created' | 'replayed';
      readonly operation: typeof CREATE_PROJECT_MCP_OPERATION;
      readonly projectId: string;
      readonly name: string;
      readonly status: ProjectStatus;
      readonly source: { readonly id: string; readonly name: string } | null;
      readonly snapshot: unknown;
      readonly currentCard: McpProjectCardAnswer & { readonly projectUrl: string | null };
      readonly projectUrl: string | null;
      readonly projectUrlDetail?: string;
      /** The history entries this create wrote, in the order it wrote them. */
      readonly historyEntryIds: readonly string[];
      readonly author: HistoryActor | { readonly type: 'owner' | 'agent' | null; readonly id: string; readonly name: string | null };
      readonly binding: {
        readonly state: 'not_bound';
        readonly detail: string;
      };
    }
  | { readonly outcome: 'invalid_input'; readonly detail: string }
  | {
      readonly outcome: 'needs_clarification';
      readonly reason:
        | 'missing_name'
        | 'missing_kind'
        | 'missing_status'
        | 'missing_current_state'
        | 'missing_history'
        | 'incomplete_registration'
        | 'plan_steps_mismatch'
        | 'possible_duplicate'
        | 'truncated_candidates'
        | 'unknown_source'
        | 'candidates_changed';
      readonly detail: string;
      /**
       * What the caller does next, in one sentence.
       *
       * A clarification that names no action leaves the agent guessing, so a
       * missing part of the registration always carries the concrete next step
       * that settles it — for the history that is the source check and the two
       * accepted ways of answering it.
       */
      readonly next?: string;
      /** Every part an incomplete registration still lacks. */
      readonly missing?: readonly RegistrationPart[];
      readonly candidates?: readonly ProjectSearchMatch[];
      readonly truncated?: boolean;
      readonly totalMatches?: number;
    }
  | { readonly outcome: 'not_found'; readonly detail: string }
  | {
      readonly outcome: 'confirmation_required';
      readonly detail: string;
      readonly confirmationId: string;
      readonly expiresAt: string;
      readonly form: CreateForm;
    }
  | {
      readonly outcome: 'declined' | 'cancelled' | 'expired' | 'unconfirmed' | 'form_unsupported';
      readonly detail: string;
    }
  | { readonly outcome: 'invalid_confirmation'; readonly detail: string }
  | { readonly outcome: 'idempotency_conflict'; readonly detail: string }
  | { readonly outcome: 'unauthorized'; readonly detail: string }
  | { readonly outcome: 'unavailable'; readonly detail: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readIdempotencyKey(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.length < 1 || raw.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    return undefined;
  }
  return IDEMPOTENCY_KEY_FOREIGN_CHARACTER.test(raw) ? undefined : raw;
}

function decisionFingerprint(payload: Record<string, unknown>): string {
  return createHash('sha256').update(canonicalPayload(payload), 'utf8').digest('hex');
}

function actorOf(client: AuthenticatedMcpClient): HistoryActor {
  return { type: 'agent', id: client.tokenId, name: client.clientName, source: 'mcp' };
}

function liveClient(
  deps: CreateDependencies,
  client: AuthenticatedMcpClient,
): AuthenticatedMcpClient | undefined {
  return deps.tokens.find(client.tokenId);
}

function sameIds(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const expected = [...left].sort();
  const actual = [...right].sort();
  return expected.every((id, index) => id === actual[index]);
}

function candidateSearch(deps: CreateDependencies, name: string) {
  return deps.projects.searchProjects(name, PROJECT_SEARCH_LIMIT);
}

function decisionPayload(
  client: AuthenticatedMcpClient,
  create: NormalizedCreate,
): Record<string, unknown> {
  return {
    clientId: client.tokenId,
    operation: create.operation,
    idempotencyKey: create.idempotencyKey,
    name: create.input.name,
    kind: create.input.kind,
    status: create.input.status,
    description: create.input.description,
    currentState: create.input.currentState,
    sourceProjectId: create.input.sourceProjectId,
    consideredCandidateIds:
      create.input.consideredCandidateIds === null
        ? null
        : [...create.input.consideredCandidateIds].sort(),
    // The links are part of the proposal in their exact order: a form that
    // showed one list can never create a card with another.
    links: create.input.links.map((link) => [link.label, link.url] as const),
    // The plan and the milestones are part of the same decision. A proposal
    // without them keeps the payload it had before they existed, so an older
    // stored confirmation still matches the request that opened it.
    ...(create.input.plan === null ? {} : { plan: create.input.plan }),
    ...(create.input.steps.length === 0
      ? {}
      : {
          steps: create.input.steps.map((step) => [step.text, step.state] as const),
        }),
    ...(create.input.planUnavailableReason === null
      ? {}
      : { planUnavailableReason: create.input.planUnavailableReason }),
    // The history and the reason for its absence are part of the same decision:
    // the form that showed the entries can never create a card with other ones.
    // A proposal without either keeps the payload it had before they existed.
    ...(create.input.history.length === 0
      ? {}
      : {
          history: create.input.history.map(
            (entry) => [entry.text, entry.occurredAt] as const,
          ),
        }),
    ...(create.input.historyUnavailableReason === null
      ? {}
      : { historyUnavailableReason: create.input.historyUnavailableReason }),
    ...(create.input.technologies === null ? {} : { technologies: create.input.technologies }),
  };
}

function formOf(
  create: NormalizedCreate,
  source: { readonly id: string; readonly name: string } | null,
  candidates: readonly ProjectSearchMatch[],
): CreateForm {
  return {
    operation: CREATE_PROJECT_MCP_OPERATION,
    kind: create.input.kind,
    name: create.input.name,
    status: create.input.status,
    description: create.input.description,
    currentState: create.input.currentState,
    source,
    consideredCandidates: candidates,
    distinct: candidates.length > 0,
    links: [...create.input.links],
    technologies: create.input.technologies,
    plan: create.input.plan,
    steps: create.input.steps.map((step) => ({ text: step.text, state: step.state })),
    planUnavailableReason: create.input.planUnavailableReason,
    history: create.input.history.map((entry) => ({
      text: entry.text,
      occurredAt: entry.occurredAt,
    })),
    historyUnavailableReason: create.input.historyUnavailableReason,
  };
}

function bindingNotice(): {
  readonly state: 'not_bound';
  readonly detail: string;
} {
  return {
    state: 'not_bound',
    detail:
      'directory binding is a separate stage; on an explicit owner instruction use the local helper request-bind with this exact project id',
  };
}

function createdAnswer(
  deps: CreateDependencies,
  client: AuthenticatedMcpClient,
  outcome: 'created' | 'replayed',
  projectId: string,
  snapshot: unknown,
): CreateAnswer {
  const card = deps.projects.findCard(projectId);
  if (card === undefined) {
    return { outcome: 'not_found', detail: `no project has the id "${projectId}"` };
  }
  const projectUrl = projectCardUrl(card.id, panelOrigin(deps));
  return {
    outcome,
    operation: CREATE_PROJECT_MCP_OPERATION,
    projectId: card.id,
    name: card.name,
    status: card.status,
    source: card.source,
    snapshot,
    currentCard: { ...projectCardAnswer(card), projectUrl },
    projectUrl,
    ...(projectUrl === null && { projectUrlDetail: UNROUTABLE_PROJECT_URL_DETAIL }),
    historyEntryIds: storedHistoryEntryIds(snapshot),
    author: actorOf(client),
    binding: bindingNotice(),
  };
}

/**
 * The ordered entry ids the stored create wrote.
 *
 * The answer names the entries this create stored, never the entries the card
 * holds later: a replay after a correction or a deletion still answers the ids the
 * first call produced. A snapshot written before the create carried history has no
 * key, and the answer states the empty list that create stored, because the answer
 * always names the ids this create wrote.
 */
function storedHistoryEntryIds(snapshot: unknown): readonly string[] {
  if (typeof snapshot !== 'object' || snapshot === null) {
    return [];
  }
  const raw = (snapshot as Record<string, unknown>)['historyEntryIds'];
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((id): id is string => typeof id === 'string' && id.length > 0);
}

function replayIfStored(
  deps: CreateDependencies,
  client: AuthenticatedMcpClient,
  create: NormalizedCreate,
): CreateAnswer | undefined {
  const existing = deps.projects.findCreateCommand(client.tokenId, create.idempotencyKey);
  if (existing === undefined) {
    return undefined;
  }
  if (existing.fingerprint !== fingerprintMcpCreateProjectInput(create.input)) {
    return { outcome: 'idempotency_conflict', detail: 'this key already names a different create' };
  }
  return createdAnswer(deps, client, 'replayed', existing.projectId, existing.snapshot);
}

function inspectProposal(
  deps: CreateDependencies,
  create: NormalizedCreate,
): CreateAnswer | { readonly source: { readonly id: string; readonly name: string } | null; readonly candidates: readonly ProjectSearchMatch[] } {
  let source: { readonly id: string; readonly name: string } | null = null;
  if (create.input.sourceProjectId !== null) {
    const card = deps.projects.findProject(create.input.sourceProjectId);
    if (card === undefined) {
      return {
        outcome: 'needs_clarification',
        reason: 'unknown_source',
        detail: `no project has the source id "${create.input.sourceProjectId}"`,
      };
    }
    source = { id: card.id, name: card.name };
  }

  const search = candidateSearch(deps, create.input.name);
  if (search.truncated) {
    return {
      outcome: 'needs_clarification',
      reason: 'truncated_candidates',
      detail: 'the candidate list is incomplete; narrow the name before proposing a new card',
      candidates: search.matches,
      truncated: true,
      totalMatches: search.totalMatches,
    };
  }

  const candidateIds = search.matches.map((match) => match.id);
  if (candidateIds.length === 0) {
    if (create.input.consideredCandidateIds !== null && create.input.consideredCandidateIds.length > 0) {
      return {
        outcome: 'needs_clarification',
        reason: 'candidates_changed',
        detail: 'the agreed candidate list no longer matches the registry; present a new proposal',
        candidates: search.matches,
        truncated: false,
        totalMatches: 0,
      };
    }
    return { source, candidates: [] };
  }

  if (create.input.consideredCandidateIds === null) {
    return {
      outcome: 'needs_clarification',
      reason: 'possible_duplicate',
      detail:
        'possible existing cards match this name; ask whether to use one of them or to create a distinct project',
      candidates: search.matches,
      truncated: false,
      totalMatches: search.totalMatches,
    };
  }

  if (!sameIds(create.input.consideredCandidateIds, candidateIds)) {
    return {
      outcome: 'needs_clarification',
      reason: 'candidates_changed',
      detail: 'the considered candidates changed; present the current list and ask again',
      candidates: search.matches,
      truncated: false,
      totalMatches: search.totalMatches,
    };
  }

  return { source, candidates: search.matches };
}

export function readCreateRequest(
  raw: unknown,
  nowMs: number = Date.now(),
): NormalizedCreate | CreateAnswer {
  if (!isPlainObject(raw)) {
    return { outcome: 'invalid_input', detail: 'the create arguments must be an object' };
  }
  const idempotencyKey = readIdempotencyKey(raw['idempotencyKey']);
  if (idempotencyKey === undefined) {
    return {
      outcome: 'invalid_input',
      detail: 'idempotencyKey must be 1 to 128 characters of letters, digits, "_" or "-"',
    };
  }
  const parsed = readMcpCreateProjectInput(raw, nowMs);
  if (!parsed.ok) {
    if (
      parsed.gap === 'missing_name' ||
      parsed.gap === 'missing_kind' ||
      parsed.gap === 'missing_status' ||
      parsed.gap === 'missing_current_state'
    ) {
      return { outcome: 'needs_clarification', reason: parsed.gap, detail: parsed.detail };
    }
    return { outcome: 'invalid_input', detail: parsed.detail };
  }
  return { operation: CREATE_PROJECT_MCP_OPERATION, idempotencyKey, input: parsed.input };
}

/**
 * What a registration of an ongoing project still lacks, or `undefined`.
 *
 * The owner accepts the card as a whole, so a gap the agent left is never put on
 * the form: the answer asks for the missing parts first. All of them are named at
 * once, so one more call can settle them. The description has no exception,
 * because the project itself is always a source for it, and technologies accept
 * an empty list as the answer that there are none. The plan with its steps
 * and the history each accept an explicit reason instead. An idea keeps every
 * part optional.
 *
 * Once nothing is missing, the steps must name exactly the plan's milestones.
 * This is a rule of registration only: a later update and the panel may hold
 * steps the owner added on purpose.
 */
export function registrationGap(create: NormalizedCreate): CreateAnswer | undefined {
  const input = create.input;
  if (input.kind !== 'ongoing') {
    return undefined;
  }

  const missing: RegistrationPart[] = [];
  if (input.description === null) {
    missing.push('description');
  }
  if (input.technologies === null) {
    missing.push('technologies');
  }
  if (input.planUnavailableReason === null) {
    if (input.plan === null) {
      missing.push('plan');
    }
    if (input.steps.length === 0) {
      missing.push('steps');
    }
  }
  if (input.history.length === 0 && input.historyUnavailableReason === null) {
    missing.push('history');
  }

  if (missing.length === 1 && missing[0] === 'history') {
    return {
      outcome: 'needs_clarification',
      reason: 'missing_history',
      detail:
        'registering an ongoing project needs its history: pass history entries ordered from the oldest, or historyUnavailableReason when there are no sources the owner accepts',
      next: `Check the available local sources (README, documentation, plan, status, Git history and real results) and call create_project again with ${MISSING_PART_ACTIONS.history}. Do not open a form until one of the two is supplied.`,
    };
  }
  if (missing.length > 0) {
    return {
      outcome: 'needs_clarification',
      reason: 'incomplete_registration',
      detail: `registering an ongoing project still needs: ${missing.join(', ')}`,
      missing,
      next: `Check the available local sources (README, documentation, implementation plan, status, configuration, code and Git history) and call create_project again with every missing part: ${missing.map((part) => MISSING_PART_ACTIONS[part]).join('; ')}. Nothing was opened or written.`,
    };
  }

  if (input.plan === null) {
    return undefined;
  }
  const difference = planStepsDifference(
    input.plan,
    input.steps.map((step) => step.text),
  );
  if (difference === undefined) {
    return undefined;
  }
  return {
    outcome: 'needs_clarification',
    reason: 'plan_steps_mismatch',
    detail: difference,
    next: 'Compare both fields with the project\'s implementation plan and call create_project again. In the plan the milestone name is the first line of its block, its description follows directly below, and an empty line only separates milestones. The steps repeat exactly those names in the same order. Nothing was opened or written.',
  };
}

const MISSING_PART_ACTIONS: Record<RegistrationPart, string> = {
  description: 'description written from the project itself',
  technologies:
    'technologies read from the configuration and code, or an empty list when the project has none',
  plan: 'plan with every milestone, or planUnavailableReason instead of plan and steps when there is no reliable plan',
  steps: 'steps with one entry for each milestone of the plan',
  history:
    'history entries ordered from the oldest, each with its occurredAt when the date is known; when there are no usable sources, send historyUnavailableReason with the owner\'s stated reason instead',
};

export function beginCreate(
  deps: CreateDependencies,
  client: AuthenticatedMcpClient,
  create: NormalizedCreate,
): CreateAnswer {
  const live = liveClient(deps, client);
  if (live === undefined) {
    return { outcome: 'unauthorized', detail: 'this token is no longer active' };
  }

  const replayed = replayIfStored(deps, live, create);
  if (replayed !== undefined) {
    return replayed;
  }

  // A durable replay is answered first, so an ongoing registration stored before
  // this version still answers with its card. Only a new command must be complete.
  const gap = registrationGap(create);
  if (gap !== undefined) {
    return gap;
  }

  const inspected = inspectProposal(deps, create);
  if ('outcome' in inspected) {
    return inspected;
  }

  const open = deps.database.transaction(() => {
    const again = inspectProposal(deps, create);
    if ('outcome' in again) {
      return again;
    }
    const payload = decisionPayload(live, create);
    const id = CreateConfirmationRepository.newId();
    deps.confirmations.insert({
      id,
      tokenId: live.tokenId,
      operation: CREATE_PROJECT_MCP_OPERATION,
      fingerprint: decisionFingerprint(payload),
      payload,
      nowMs: deps.now(),
    });
    const confirmation = deps.confirmations.find(id);
    if (confirmation === undefined) {
      throw new Error('The create confirmation disappeared inside its own transaction.');
    }
    return { confirmation, form: formOf(create, again.source, again.candidates) };
  });

  const opened = open.immediate();
  if ('outcome' in opened) {
    return opened;
  }
  return {
    outcome: 'confirmation_required',
    detail: 'the owner must accept this exact new card in the MCP form before anything is written',
    confirmationId: opened.confirmation.id,
    expiresAt: opened.confirmation.expiresAt,
    form: opened.form,
  };
}

function outcomeOfDecision(
  decision: 'declined' | 'cancelled' | 'expired' | 'unconfirmed' | 'invalid',
): CreateAnswer {
  switch (decision) {
    case 'declined':
      return { outcome: 'declined', detail: 'the owner declined this create' };
    case 'cancelled':
      return { outcome: 'cancelled', detail: 'the owner cancelled this create' };
    case 'expired':
      return { outcome: 'expired', detail: 'the confirmation expired before it was answered' };
    case 'unconfirmed':
      return { outcome: 'unconfirmed', detail: 'no confirmation answer was returned' };
    default:
      return { outcome: 'invalid_confirmation', detail: 'the accepted content does not match the form that was shown' };
  }
}

export function closeMismatchedCreateConfirmation(
  deps: CreateDependencies,
  client: AuthenticatedMcpClient,
  confirmationId: string,
): boolean {
  const close = deps.database.transaction((): boolean => {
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

function settleRefusal(
  deps: CreateDependencies,
  client: AuthenticatedMcpClient,
  confirmation: CreateConfirmationRecord,
  decision: 'declined' | 'cancelled' | 'unconfirmed' | 'invalid',
): CreateAnswer {
  const settle = deps.database.transaction((): CreateAnswer => {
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
      return outcomeOfDecision(current.decision === 'invalid' ? 'invalid' : current.decision);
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

function closeConfirmation(
  deps: CreateDependencies,
  confirmation: CreateConfirmationRecord,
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

function commitConfirmed(
  deps: CreateDependencies,
  client: AuthenticatedMcpClient,
  create: NormalizedCreate,
  confirmationId: string,
): CreateAnswer {
  const commit = deps.database.transaction((): CreateAnswer => {
    const live = liveClient(deps, client);
    if (live === undefined) {
      return { outcome: 'unauthorized', detail: 'this token is no longer active' };
    }
    const replayed = replayIfStored(deps, live, create);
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
    if (confirmation.operation !== create.operation) {
      if (confirmation.decision === null && confirmation.consumedAt === null) {
        deps.confirmations.decideRaw(confirmation.id, 'invalid', deps.now());
      }
      return {
        outcome: 'invalid_confirmation',
        detail: 'the resumed create names another operation than the form that was shown',
      };
    }
    if (confirmation.decision !== null && confirmation.decision !== 'accepted') {
      return outcomeOfDecision(confirmation.decision);
    }
    if (confirmation.decision === 'accepted' && confirmation.consumedAt !== null) {
      return { outcome: 'invalid_confirmation', detail: 'this confirmation was already used' };
    }
    if (confirmation.decision === 'accepted') {
      return { outcome: 'invalid_confirmation', detail: 'this confirmation can no longer authorise a create' };
    }

    const nowMs = deps.now();
    if (Date.parse(confirmation.expiresAt) <= nowMs) {
      closeConfirmation(deps, confirmation, 'expired', nowMs);
      return outcomeOfDecision('expired');
    }

    if (confirmation.fingerprint !== decisionFingerprint(decisionPayload(live, create))) {
      closeConfirmation(deps, confirmation, 'invalid', nowMs);
      return {
        outcome: 'invalid_confirmation',
        detail: 'the resumed create does not match the form that was shown',
      };
    }

    // A form opened before a rule existed can never commit a card that breaks it.
    const gap = registrationGap(create);
    if (gap !== undefined) {
      closeConfirmation(deps, confirmation, 'invalid', nowMs);
      return gap;
    }

    const inspected = inspectProposal(deps, create);
    if ('outcome' in inspected) {
      closeConfirmation(deps, confirmation, 'invalid', nowMs);
      return inspected;
    }

    const written = deps.projects.createProjectInTransaction(
      live.tokenId,
      create.idempotencyKey,
      fingerprintMcpCreateProjectInput(create.input),
      create.input,
      nowMs,
      {
        author: actorOf(live),
        sourceProjectId: create.input.sourceProjectId,
        links: create.input.links,
        ...(create.input.technologies !== null && { technologies: create.input.technologies }),
        plan: create.input.plan,
        steps: create.input.steps,
        history: create.input.history,
      },
    );
    if (written.result === 'conflict') {
      closeConfirmation(deps, confirmation, 'invalid', nowMs);
      return { outcome: 'idempotency_conflict', detail: 'this key already names a different create' };
    }

    if (confirmation.decision === null) {
      deps.confirmations.decideRaw(confirmation.id, 'accepted', nowMs);
    }
    if (!deps.confirmations.consumeRaw(confirmation.id, nowMs)) {
      throw new Error('The accepted confirmation could not be consumed with the effect.');
    }
    const stored = deps.projects.findCreateCommand(live.tokenId, create.idempotencyKey);
    return createdAnswer(
      deps,
      live,
      written.result === 'replayed' ? 'replayed' : 'created',
      written.project.id,
      stored?.snapshot ?? written.project,
    );
  });
  return commit.immediate();
}

export function resumeCreate(
  deps: CreateDependencies,
  client: AuthenticatedMcpClient,
  create: NormalizedCreate,
  confirmationId: string,
  decision: 'accepted' | 'declined' | 'cancelled' | 'unconfirmed' | 'invalid',
): CreateAnswer {
  const live = liveClient(deps, client);
  if (live === undefined) {
    return { outcome: 'unauthorized', detail: 'this token is no longer active' };
  }

  const confirmation = deps.confirmations.find(confirmationId);
  if (confirmation === undefined || confirmation.tokenId !== live.tokenId) {
    return { outcome: 'invalid_confirmation', detail: 'unknown confirmation for this client' };
  }
  if (confirmation.operation !== create.operation) {
    closeMismatchedCreateConfirmation(deps, live, confirmation.id);
    return {
      outcome: 'invalid_confirmation',
      detail: 'the resumed create names another operation than the form that was shown',
    };
  }

  if (confirmation.fingerprint !== decisionFingerprint(decisionPayload(live, create))) {
    closeMismatchedCreateConfirmation(deps, live, confirmation.id);
    return {
      outcome: 'invalid_confirmation',
      detail: 'the resumed create does not match the proposal that was shown',
    };
  }

  const replayed = replayIfStored(deps, live, create);
  if (replayed !== undefined) {
    return replayed;
  }

  try {
    if (decision !== 'accepted') {
      return settleRefusal(deps, live, confirmation, decision);
    }
    return commitConfirmed(deps, live, create, confirmation.id);
  } catch (error) {
    try {
      deps.confirmations.decide(confirmation.id, 'invalid', deps.now());
    } catch {
      // A store that failed once may fail again; the answer still states that
      // nothing was confirmed.
    }
    console.error(`[mcp] create failed: ${(error as Error).message}`);
    return { outcome: 'unavailable', detail: 'the create could not be confirmed; nothing was changed' };
  }
}
