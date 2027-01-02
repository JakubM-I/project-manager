import {
  inputRequired,
  inputResponse,
  type CallToolResult,
  type ClientCapabilities,
  type ElicitRequestFormParams,
  type InputRequiredResult,
  type RequestStateCodec,
  type ServerContext,
} from '@modelcontextprotocol/server';
import type { ProjectStatus } from '../projects/project.js';
import { formatOwnerDateTime } from '../projects/event-date.js';
import type { LinkAction } from '../projects/link-request.js';
import type { WriteAnswer, WriteDependencies, WriteForm, WriteOperation } from './write.js';
import {
  beginWrite,
  closeMismatchedConfirmation,
  readWriteRequest,
  resumeWrite,
} from './write.js';
import { technologyNames } from './field-guidance.js';
import type { AuthenticatedMcpClient } from './tokens.js';
import { formMessageFits, formMessageSize, FORM_MESSAGE_MAX_BYTES } from './form-size.js';
import { closeMismatchedCreateConfirmation, type CreateDependencies } from './create.js';

export const GET_WRITE_CHALLENGE_TOOL_NAME = 'get_write_challenge';
export const APPEND_HISTORY_TOOL_NAME = 'append_history_entry';
export const APPEND_HISTORY_ENTRIES_TOOL_NAME = 'append_history_entries';
export const UPDATE_CURRENT_STATE_TOOL_NAME = 'update_current_state';
export const COMPLETE_STEP_TOOL_NAME = 'complete_project_step';
export const SET_PROJECT_STATUS_TOOL_NAME = 'set_project_status';
export const CHANGE_PROJECT_LINK_TOOL_NAME = 'change_project_link';
export const UPDATE_PROJECT_CONTEXT_TOOL_NAME = 'update_project_context';

export const WRITE_CONFIRMATION_KEY = 'confirmProjectWrite';

/**
 * The two values the owner can choose.
 *
 * They are literal Polish sentences rather than booleans or technical flags, so
 * the single choice the client renders says what it does. Only the positive one
 * authorises a write, and only together with the native `accept` action.
 */
export const WRITE_DECISION_ACCEPT = 'Zatwierdzam zapis';
export const WRITE_DECISION_DECLINE = 'Odrzucam zapis';

/** The schema field that carries the owner's choice. */
export const WRITE_DECISION_FIELD = 'decision';

export interface PendingWriteState {
  readonly confirmationId: string;
  readonly operation: WriteOperation;
  readonly expiresAtMs: number;
}

export function supportsFormElicitation(capabilities: ClientCapabilities | undefined): boolean {
  const elicitation = capabilities?.elicitation;
  if (elicitation === undefined) {
    return false;
  }
  if (elicitation.form !== undefined) {
    return true;
  }
  return elicitation.url === undefined;
}

function toolResult(answer: WriteAnswer): CallToolResult {
  // A link the list already holds is the outcome the caller wanted, so it is a
  // successful answer. A conflicting address, a target that no longer matches
  // and a stale section wrote nothing and need a fresh read or the owner's
  // decision, which stay distinguishable failures.
  const isError =
    answer.outcome !== 'applied' &&
    answer.outcome !== 'replayed' &&
    answer.outcome !== 'confirmation_required' &&
    answer.outcome !== 'already_present' &&
    answer.outcome !== 'no_change';
  return {
    ...(isError && { isError: true }),
    content: [{ type: 'text', text: JSON.stringify(answer, null, 2) }],
  };
}

const STATUS_LABELS: Record<ProjectStatus, string> = {
  planned: 'Planowany',
  active: 'W realizacji',
  paused: 'Wstrzymany',
  done: 'Zakończony',
};

/** The operation in the words the owner uses, never the tool name. */
const OPERATION_LABELS: Record<WriteOperation, string> = {
  append_history: 'Dopisz wpis historii',
  append_history_entries: 'Dopisz wpisy historii',
  update_current_state: 'Zmień bieżący stan',
  complete_step: 'Oznacz krok jako wykonany',
  set_project_status: 'Zmień status projektu',
  change_project_link: 'Zmień linki projektu',
  update_project_context: 'Uzupełnij opis, technologie, plan i kroki karty',
};

const STEP_STATE_LABELS = {
  open: 'Otwarty',
  done: 'Wykonany',
} as const;

/** The action of a link form in the words the owner uses. */
const LINK_ACTION_LABELS: Record<LinkAction, string> = {
  add: 'Dodaj link',
  update: 'Zmień link',
  remove: 'Usuń link',
};

function statusLabel(status: string): string {
  return STATUS_LABELS[status as ProjectStatus] ?? status;
}

/** One stored link, as the owner reads it: its label and its exact address. */
function linkText(value: unknown): string {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const link = value as Record<string, unknown>;
    const label = typeof link['label'] === 'string' ? link['label'] : '';
    const url = typeof link['url'] === 'string' ? link['url'] : '';
    const position = typeof link['position'] === 'number' ? `, pozycja ${link['position']}` : '';
    return `„${label}” — ${url}${position}`;
  }
  return quoted(value);
}

/** One text value, quoted and marked when it is empty. */
function quoted(value: unknown): string {
  if (value === null || value === undefined) {
    return 'brak';
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length === 0 ? 'pusty' : `„${value}”`;
  }
  return JSON.stringify(value);
}

function stepText(value: unknown): string {
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    const step = value as Record<string, unknown>;
    const text = typeof step['text'] === 'string' ? `„${step['text']}”` : 'krok';
    const id = typeof step['id'] === 'string' ? `, ID ${step['id']}` : '';
    const version = typeof step['version'] === 'number' ? `, wersja ${step['version']}` : '';
    return `${text}${id}${version}`;
  }
  return quoted(value);
}

/** The Polish plural form of one history count. */
function historyCountLabel(total: number): string {
  const lastDigit = total % 10;
  const lastTwo = total % 100;
  const few = lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14);
  return few ? 'wpisy' : 'wpisów';
}

/**
 * One entry as the owner reads it: its date in the owner's zone, then its text.
 *
 * An entry without an event date says so, so the owner is never shown a date the
 * write does not carry.
 */
function historyEntryLabel(entry: { readonly text: string; readonly occurredAt: string | null }): string {
  const when =
    entry.occurredAt === null
      ? 'czas zapisu'
      : (formatOwnerDateTime(entry.occurredAt) ?? entry.occurredAt);
  return `[${when}] ${entry.text}`;
}

/**
 * The single description of the exact write the owner is asked to decide.
 *
 * It names what will be written, the project by name and exact id, the current
 * and proposed value, the status and versions, and whether the write goes to a
 * bound directory or only to the card this form names.
 */
function confirmationMessage(form: WriteForm): string {
  const lines: string[] = [
    `Project Manager: prośba o decyzję właściciela. Operacja: ${OPERATION_LABELS[form.operation]}.`,
    `Projekt: „${form.projectName}” (ID: ${form.projectId}).`,
    `Status projektu: ${statusLabel(form.currentStatus)} (wersja ${form.statusVersion}).`,
  ];

  if (form.operation === 'append_history') {
    lines.push(`Proponowany wpis historii: ${quoted(form.proposedValue)}.`);
  } else if (form.operation === 'append_history_entries') {
    // The owner accepts the whole group at once, so the count, every entry in its
    // order and the date each one will carry are all named here.
    const entries = form.historyEntries;
    lines.push(`Proponowane wpisy historii: ${entries.length} ${historyCountLabel(entries.length)}.`);
    entries.forEach((entry, position) => {
      lines.push(`${position + 1}. ${historyEntryLabel(entry)}`);
    });
    lines.push('Zatwierdzenie obejmuje całą tę listę; żaden wpis nie jest zatwierdzany osobno.');
  } else if (form.operation === 'update_current_state') {
    lines.push(`Bieżący stan teraz: ${quoted(form.currentValue)}.`);
    lines.push(`Proponowany bieżący stan: ${quoted(form.proposedValue)}.`);
  } else if (form.operation === 'complete_step') {
    lines.push(`Krok: ${stepText(form.currentValue)}.`);
    lines.push('Proponowana zmiana: oznacz ten krok jako wykonany.');
  } else if (form.operation === 'update_project_context') {
    const context = form.context;
    if (context?.description !== null && context?.description !== undefined) {
      lines.push(`Opis teraz: ${quoted(context.description.current)}.`);
      lines.push(`Proponowany opis: ${quoted(context.description.proposed)}.`);
      lines.push(`Wymagana wersja opisu: ${context.description.expectedVersion}.`);
    }
    if (context?.technologies !== null && context?.technologies !== undefined) {
      lines.push(`Technologie teraz: ${technologyNames(context.technologies.current)}.`);
      lines.push(`Proponowane technologie: ${technologyNames(context.technologies.proposed)}.`);
      lines.push(`Wymagana wersja sekcji technologii i szczegółów: ${context.technologies.expectedVersion}.`);
    }
    if (context?.plan !== null && context?.plan !== undefined) {
      lines.push(`Plan teraz: ${quoted(context.plan.current)}.`);
      lines.push(`Proponowany plan: ${quoted(context.plan.proposed)}.`);
      lines.push(`Wymagana wersja planu: ${context.plan.expectedVersion}.`);
    }
    if (context?.appendSteps !== null && context?.appendSteps !== undefined) {
      lines.push('Dodawane kroki:');
      context.appendSteps.steps.forEach((step, offset) => {
        const number = context.appendSteps!.currentCount + offset + 1;
        lines.push(`${number}. ${STEP_STATE_LABELS[step.state]} — ${step.text}`);
      });
      lines.push(`Wymagana wersja kolejności kroków: ${context.appendSteps.expectedOrderVersion}.`);
    }
    lines.push('Nazwa, status, bieżący stan, historia, tekst szczegółów, linki i istniejące kroki pozostają bez zmian.');
  } else if (form.operation === 'change_project_link') {
    const action = form.linkAction;
    lines.push(`Akcja: ${action === null ? 'zmiana linków' : LINK_ACTION_LABELS[action]}.`);
    // The owner sees the exact stored pair and its position, then the exact new
    // pair — an addition shows only the new link, a removal only the stored one.
    if (action === 'add') {
      lines.push(`Nowy link: ${linkText(form.proposedValue)}.`);
    } else if (action === 'remove') {
      lines.push(`Usuwany link: ${linkText(form.currentValue)}.`);
    } else {
      lines.push(`Dotychczasowy link: ${linkText(form.currentValue)}.`);
      lines.push(`Nowy link: ${linkText(form.proposedValue)}.`);
    }
    lines.push(`Pozostałe linki: ${form.linkList.length}.`);
    lines.push('Technologie, tekst szczegółów i inne linki pozostają bez zmian.');
  } else {
    lines.push(`Dotychczasowy status: ${statusLabel(String(form.currentValue))}.`);
    lines.push(`Proponowany status: ${statusLabel(String(form.proposedValue))}.`);
  }

  if (form.expectedVersion !== null) {
    lines.push(`Wymagana wersja: ${form.expectedVersion}.`);
  }
  lines.push(
    form.mode === 'propose'
      ? 'Zapis dotyczy tylko tej karty i nie tworzy powiązania katalogu.'
      : 'Zapis trafia do projektu powiązanego z tym katalogiem.',
  );
  lines.push(
    `Wybierz „${WRITE_DECISION_ACCEPT}”, żeby zapisać dokładnie tę zmianę, albo „${WRITE_DECISION_DECLINE}”, żeby jej nie zapisywać. Bez jawnego wyboru nic nie zostanie zapisane.`,
  );
  return lines.join('\n');
}

/**
 * One required choice, with no default.
 *
 * The scope of the decision is carried by the request state and the stored
 * proposal, not by fields the owner could edit, so the form shows exactly one
 * question and one answer.
 */
function requestedSchema(): ElicitRequestFormParams['requestedSchema'] {
  return {
    type: 'object',
    properties: {
      [WRITE_DECISION_FIELD]: {
        type: 'string',
        title: 'Decyzja właściciela',
        description: `Wybierz „${WRITE_DECISION_ACCEPT}” albo „${WRITE_DECISION_DECLINE}”.`,
        enum: [WRITE_DECISION_ACCEPT, WRITE_DECISION_DECLINE],
      },
    },
    required: [WRITE_DECISION_FIELD],
  };
}

/** The legacy scope fields an older form could have returned. */
function legacyScopeMismatch(content: Record<string, unknown>, scope: WriteForm): boolean {
  for (const key of ['projectId', 'operation'] as const) {
    const echoed = content[key];
    if (echoed !== undefined && echoed !== scope[key]) {
      return true;
    }
  }
  return false;
}

/**
 * Maps the owner's native answer to one decision.
 *
 * A positive decision needs both the `accept` action and the exact positive
 * value: an `accept` without a choice, a partial echo or a value from the older
 * two-field form never authorises a write. Decline and cancel always block,
 * whatever content they carry.
 */
function readDecision(
  ctx: ServerContext,
  scope: WriteForm,
): 'accepted' | 'declined' | 'cancelled' | 'unconfirmed' | 'invalid' {
  const answer = inputResponse(ctx.mcpReq.inputResponses, WRITE_CONFIRMATION_KEY);
  if (answer.kind !== 'elicit') {
    return 'unconfirmed';
  }
  if (answer.action === 'decline') {
    return 'declined';
  }
  if (answer.action === 'cancel') {
    return 'cancelled';
  }
  if (answer.action !== 'accept') {
    return 'unconfirmed';
  }

  const content = answer.content;
  if (content === undefined) {
    return 'unconfirmed';
  }
  if (typeof content !== 'object' || Array.isArray(content)) {
    return 'invalid';
  }
  if (legacyScopeMismatch(content, scope)) {
    return 'invalid';
  }

  const decision = content[WRITE_DECISION_FIELD];
  if (decision === undefined) {
    return 'unconfirmed';
  }
  if (typeof decision !== 'string') {
    return 'invalid';
  }
  if (decision === WRITE_DECISION_ACCEPT) {
    return 'accepted';
  }
  if (decision === WRITE_DECISION_DECLINE) {
    return 'declined';
  }
  // A blank or unknown value is not a choice; anything else is a value this
  // form never offered.
  return decision.trim().length === 0 ? 'unconfirmed' : 'invalid';
}

export async function handleWriteTool(options: {
  readonly deps: WriteDependencies;
  readonly client: AuthenticatedMcpClient | undefined;
  readonly operation: WriteOperation;
  readonly rawArguments: unknown;
  readonly ctx: ServerContext;
  readonly capabilities: ClientCapabilities | undefined;
  readonly requestStateCodec: RequestStateCodec<PendingWriteState>;
  readonly createDeps?: CreateDependencies;
}): Promise<CallToolResult | InputRequiredResult> {
  if (options.client === undefined) {
    return toolResult({ outcome: 'unauthorized', detail: 'this request carries no authenticated client' });
  }

  // A resumed call is recognised before its arguments are validated: a domain
  // rule that refuses a changed value must still close the form it belongs to,
  // otherwise retrying the original arguments would find it pending.
  const pending = options.ctx.mcpReq.requestState<{
    readonly confirmationId: string;
    readonly operation: string;
    readonly expiresAtMs: number;
  }>();
  if (pending !== undefined) {
    if (pending.operation === 'create_project') {
      // The signed state belongs to a create form. Close that create
      // confirmation when this active client owns an open row.
      if (options.createDeps !== undefined) {
        closeMismatchedCreateConfirmation(options.createDeps, options.client, pending.confirmationId);
      }
      return toolResult({
        outcome: 'invalid_confirmation',
        detail: 'unknown confirmation for this client',
      });
    }
    const confirmation = options.deps.confirmations.find(pending.confirmationId);
    if (confirmation === undefined || confirmation.tokenId !== options.client.tokenId) {
      // An unknown form and another client's form are answered the same way;
      // neither is modified by this call.
      return toolResult({
        outcome: 'invalid_confirmation',
        detail: 'unknown confirmation for this client',
      });
    }
    if (pending.operation !== confirmation.operation || options.operation !== confirmation.operation) {
      // The signed request state or the tool disagrees with the stored form
      // about what is being decided, so this authorization can never be used.
      closeMismatchedConfirmation(options.deps, options.client, confirmation.id);
      return toolResult({
        outcome: 'invalid_confirmation',
        detail: 'the resumed write names another operation than the form that was shown',
      });
    }

    const parsed = readWriteRequest(options.operation, options.rawArguments, options.deps.now());
    if ('outcome' in parsed) {
      // The arguments break a domain rule. The form is closed first, so the
      // original proposal cannot be accepted through it afterwards.
      closeMismatchedConfirmation(options.deps, options.client, confirmation.id);
      return toolResult({
        outcome: 'invalid_input',
        detail: 'the arguments break a write rule; the confirmation was closed and a new form is required',
      });
    }

    // The scope of the decision is the stored proposal; the answer only says
    // yes or no. Nothing the client returns can widen it.
    const scope: WriteForm = {
      projectId: confirmation.projectId,
      projectName: '',
      operation: confirmation.operation as WriteOperation,
      currentValue: null,
      proposedValue: null,
      expectedVersion: null,
      currentStatus: confirmation.projectStatus as ProjectStatus,
      proposedStatus: null,
      statusVersion: confirmation.statusVersion,
      mode: confirmation.mode,
      linkAction: null,
      linkTarget: null,
      linkList: [],
      historyEntries: [],
      context: null,
    };
    const decision = readDecision(options.ctx, scope);
    return toolResult(
      resumeWrite(options.deps, options.client, parsed, pending.confirmationId, decision),
    );
  }

  const parsed = readWriteRequest(options.operation, options.rawArguments, options.deps.now());
  if ('outcome' in parsed) {
    // A new call with invalid arguments creates no form and changes nothing.
    return toolResult(parsed);
  }

  const started = beginWrite(options.deps, options.client, parsed);
  if (started.outcome !== 'confirmation_required') {
    return toolResult(started);
  }
  // A group of history entries is measured before the form opens: the whole
  // message must reach the owner, so an over-long group is refused with its size
  // instead of being truncated or split into extra decisions.
  if (started.form.historyEntries.length > 0) {
    const message = confirmationMessage(started.form);
    if (!formMessageFits(message)) {
      options.deps.confirmations.decide(started.confirmationId, 'invalid', options.deps.now());
      return toolResult({
        outcome: 'invalid_input',
        detail: `the form message would be ${formMessageSize(message)} UTF-8 bytes, above the ${FORM_MESSAGE_MAX_BYTES}-byte budget; describe the events more briefly and propose again, because nothing was opened or written`,
      });
    }
  }
  return openForm(options, started);
}

async function openForm(
  options: {
    readonly deps: WriteDependencies;
    readonly client: AuthenticatedMcpClient | undefined;
    readonly ctx: ServerContext;
    readonly capabilities: ClientCapabilities | undefined;
    readonly requestStateCodec: RequestStateCodec<PendingWriteState>;
  },
  started: Extract<WriteAnswer, { outcome: 'confirmation_required' }>,
): Promise<CallToolResult | InputRequiredResult> {
  if (!supportsFormElicitation(options.capabilities)) {
    // A client that cannot show the form must not leave an accepted-looking
    // confirmation behind: the reserved authorization is closed with the row.
    options.deps.confirmations.decide(started.confirmationId, 'unconfirmed', options.deps.now());
    return toolResult({
      outcome: 'form_unsupported',
      detail: 'the client did not declare MCP form elicitation, so the protected write stays blocked',
    });
  }

  const requestState = await options.requestStateCodec.mint(
    {
      confirmationId: started.confirmationId,
      operation: started.form.operation,
      expiresAtMs: Date.parse(started.expiresAt),
    },
    options.ctx,
  );
  return inputRequired({
    inputRequests: {
      [WRITE_CONFIRMATION_KEY]: inputRequired.elicit({
        message: confirmationMessage(started.form),
        requestedSchema: requestedSchema(),
      }),
    },
    requestState,
  });
}
