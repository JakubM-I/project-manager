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
import { formatOwnerDateTime } from '../projects/event-date.js';
import type { CreateProjectHistoryEntry } from '../projects/create-request.js';
import type { ProjectStatus } from '../projects/project.js';
import type { StepState } from '../projects/step.js';
import {
  beginCreate,
  closeMismatchedCreateConfirmation,
  readCreateRequest,
  resumeCreate,
  type CreateAnswer,
  type CreateDependencies,
  type CreateForm,
} from './create.js';
import { technologyNames } from './field-guidance.js';
import type { AuthenticatedMcpClient } from './tokens.js';
import { formMessageFits, formMessageSize, FORM_MESSAGE_MAX_BYTES } from './form-size.js';
import { closeMismatchedConfirmation, type WriteDependencies } from './write.js';
import type { WriteOperation } from './write.js';
import {
  WRITE_DECISION_ACCEPT,
  WRITE_DECISION_DECLINE,
  WRITE_DECISION_FIELD,
  supportsFormElicitation,
} from './write-tools.js';

export const CREATE_PROJECT_TOOL_NAME = 'create_project';
export const CREATE_CONFIRMATION_KEY = 'confirmProjectCreate';

export interface PendingCreateState {
  readonly confirmationId: string;
  readonly operation: 'create_project';
  readonly expiresAtMs: number;
}

export type PendingDecisionState =
  | PendingCreateState
  | {
      readonly confirmationId: string;
      readonly operation: WriteOperation;
      readonly expiresAtMs: number;
    };

function toolResult(answer: CreateAnswer): CallToolResult {
  const isError =
    answer.outcome !== 'created' &&
    answer.outcome !== 'replayed' &&
    answer.outcome !== 'confirmation_required';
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

function statusLabel(status: string): string {
  return STATUS_LABELS[status as ProjectStatus] ?? status;
}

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

function kindLabel(kind: CreateForm['kind']): string {
  return kind === 'idea' ? 'nowy pomysł' : 'już prowadzony projekt';
}

/** The two step states in the words the owner uses on the card. */
const STEP_STATE_LABELS: Record<StepState, string> = {
  open: 'Otwarty',
  done: 'Wykonany',
};

function stepLabel(state: StepState): string {
  return STEP_STATE_LABELS[state];
}

/**
 * The form message of one create proposal.
 *
 * The owner decides the whole card from this text, so every stored value is
 * named exactly as it will be stored, in the order the card will keep. The
 * history entries are listed one by one with their own date in the owner's zone,
 * or with the sentence that the entry carries no date, because the decision
 * covers the entries as a group.
 */
export function createConfirmationMessage(form: CreateForm): string {
  const lines: string[] = [
    form.distinct
      ? 'Project Manager: prośba o decyzję właściciela. Operacja: Utwórz odrębny projekt.'
      : 'Project Manager: prośba o decyzję właściciela. Operacja: Utwórz nową kartę.',
    `Rodzaj: ${kindLabel(form.kind)}.`,
    `Nazwa: ${quoted(form.name)}.`,
    `Status: ${statusLabel(form.status)}.`,
    `Opis: ${quoted(form.description)}.`,
    `Bieżący stan: ${quoted(form.currentState)}.`,
  ];

  if (form.source !== null) {
    lines.push(`Źródło: „${form.source.name}” (ID: ${form.source.id}).`);
    lines.push('Karta źródłowa pozostaje odrębna i nie zmienia statusu ani treści.');
  } else {
    lines.push('Źródło: brak.');
  }

  if (form.consideredCandidates.length > 0) {
    lines.push('Rozpatrzeni kandydaci:');
    for (const candidate of form.consideredCandidates) {
      lines.push(`- „${candidate.name}” (${statusLabel(candidate.status)}, ID: ${candidate.id})`);
    }
  }

  // Every link is named exactly as it will be stored, in the order the card
  // will show, so the owner decides on the whole proposal rather than a summary.
  if (form.links.length > 0) {
    lines.push('Linki nowej karty:');
    form.links.forEach((link, position) => {
      lines.push(`${position + 1}. „${link.label}” — ${link.url}`);
    });
  } else {
    lines.push('Linki nowej karty: brak.');
  }

  // `null` means the proposal did not name technologies, which only an idea may do.
  lines.push(`Technologie nowej karty: ${technologyNames(form.technologies ?? [])}.`);

  // The plan is shown as the stored text, so its line breaks reach the owner the
  // same way the card will show them.
  if (form.plan !== null) {
    lines.push('Plan nowej karty:');
    lines.push(form.plan);
  } else {
    lines.push('Plan nowej karty: brak.');
    if (form.planUnavailableReason !== null) {
      lines.push(`Powód braku planu i kroków: ${quoted(form.planUnavailableReason)}.`);
    }
  }

  // Every milestone is shown in the order the card will keep, with its state
  // spelled out, so an accepted form always describes the exact step list.
  if (form.steps.length > 0) {
    lines.push('Kroki nowej karty:');
    form.steps.forEach((step, position) => {
      lines.push(`${position + 1}. ${stepLabel(step.state)} — ${step.text}`);
    });
  } else {
    lines.push('Kroki nowej karty: brak.');
  }

  // The history is the part the owner accepts as a group: the count, then every
  // entry numbered with its own date. An entry without a date says so instead of
  // inventing one, and a registration without sources names the reason.
  if (form.history.length > 0) {
    lines.push(`Historia nowej karty: ${form.history.length} ${historyCountLabel(form.history.length)}.`);
    form.history.forEach((entry, position) => {
      lines.push(`${position + 1}. ${historyEntryLabel(entry)}`);
    });
  } else if (form.historyUnavailableReason !== null) {
    lines.push('Historia nowej karty: brak wpisów.');
    lines.push(`Powód braku historii: ${quoted(form.historyUnavailableReason)}.`);
  } else {
    lines.push('Historia nowej karty: brak.');
  }

  lines.push('Nowa karta nie istnieje jeszcze i nie ma własnego ID.');
  lines.push('Powiązanie katalogu jest osobnym etapem i nie nastąpi przy tym zapisie.');
  lines.push(
    `Wybierz „${WRITE_DECISION_ACCEPT}”, żeby utworzyć dokładnie tę kartę, albo „${WRITE_DECISION_DECLINE}”, żeby jej nie tworzyć. Bez jawnego wyboru nic nie zostanie zapisane.`,
  );
  return lines.join('\n');
}

/** The Polish plural form of one history count. */
function historyCountLabel(total: number): string {
  const lastDigit = total % 10;
  const lastTwo = total % 100;
  const few = lastDigit >= 2 && lastDigit <= 4 && (lastTwo < 12 || lastTwo > 14);
  return few ? 'wpisy' : 'wpisów';
}

/** One entry as the owner reads it: its date in the owner's zone, then its text. */
function historyEntryLabel(entry: CreateProjectHistoryEntry): string {
  const when =
    entry.occurredAt === null
      ? 'czas zapisu'
      : (formatOwnerDateTime(entry.occurredAt) ?? entry.occurredAt);
  return `[${when}] ${entry.text}`;
}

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

function readDecision(
  ctx: ServerContext,
): 'accepted' | 'declined' | 'cancelled' | 'unconfirmed' | 'invalid' {
  const answer = inputResponse(ctx.mcpReq.inputResponses, CREATE_CONFIRMATION_KEY);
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
  return decision.trim().length === 0 ? 'unconfirmed' : 'invalid';
}

export async function handleCreateTool(options: {
  readonly deps: CreateDependencies;
  readonly writeDeps?: WriteDependencies;
  readonly client: AuthenticatedMcpClient | undefined;
  readonly rawArguments: unknown;
  readonly ctx: ServerContext;
  readonly capabilities: ClientCapabilities | undefined;
  readonly requestStateCodec: RequestStateCodec<PendingDecisionState>;
}): Promise<CallToolResult | InputRequiredResult> {
  if (options.client === undefined) {
    return toolResult({ outcome: 'unauthorized', detail: 'this request carries no authenticated client' });
  }

  const pending = options.ctx.mcpReq.requestState<PendingDecisionState>();
  if (pending !== undefined) {
    if (pending.operation !== 'create_project') {
      // The signed state belongs to a write form. Close that write confirmation
      // when this active client owns an open row; never write a create decision
      // for a write form, and never touch another client's row.
      if (options.writeDeps !== undefined) {
        closeMismatchedConfirmation(options.writeDeps, options.client, pending.confirmationId);
      }
      return toolResult({
        outcome: 'invalid_confirmation',
        detail: 'unknown confirmation for this client',
      });
    }
    const confirmation = options.deps.confirmations.find(pending.confirmationId);
    if (confirmation === undefined || confirmation.tokenId !== options.client.tokenId) {
      return toolResult({
        outcome: 'invalid_confirmation',
        detail: 'unknown confirmation for this client',
      });
    }
    if (pending.operation !== confirmation.operation) {
      closeMismatchedCreateConfirmation(options.deps, options.client, confirmation.id);
      return toolResult({
        outcome: 'invalid_confirmation',
        detail: 'the resumed create names another operation than the form that was shown',
      });
    }

    const parsed = readCreateRequest(options.rawArguments, options.deps.now());
    if ('outcome' in parsed) {
      closeMismatchedCreateConfirmation(options.deps, options.client, confirmation.id);
      return toolResult({
        outcome: 'invalid_input',
        detail: 'the arguments break a create rule; the confirmation was closed and a new form is required',
      });
    }

    const decision = readDecision(options.ctx);
    return toolResult(
      resumeCreate(options.deps, options.client, parsed, pending.confirmationId, decision),
    );
  }

  const parsed = readCreateRequest(options.rawArguments, options.deps.now());
  if ('outcome' in parsed) {
    return toolResult(parsed);
  }

  const started = beginCreate(options.deps, options.client, parsed);
  if (started.outcome !== 'confirmation_required') {
    return toolResult(started);
  }
  // A proposal that carries a history is measured before the form opens: the
  // whole message must reach the owner, so an over-long one is refused with its
  // size instead of being truncated or split into extra decisions.
  if (started.form.history.length > 0) {
    const message = createConfirmationMessage(started.form);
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
    readonly deps: CreateDependencies;
    readonly ctx: ServerContext;
    readonly capabilities: ClientCapabilities | undefined;
    readonly requestStateCodec: RequestStateCodec<PendingDecisionState>;
  },
  started: Extract<CreateAnswer, { outcome: 'confirmation_required' }>,
): Promise<CallToolResult | InputRequiredResult> {
  if (!supportsFormElicitation(options.capabilities)) {
    options.deps.confirmations.decide(started.confirmationId, 'unconfirmed', options.deps.now());
    return toolResult({
      outcome: 'form_unsupported',
      detail: 'the client did not declare MCP form elicitation, so the protected create stays blocked',
    });
  }

  const requestState = await options.requestStateCodec.mint(
    {
      confirmationId: started.confirmationId,
      operation: 'create_project',
      expiresAtMs: Date.parse(started.expiresAt),
    },
    options.ctx,
  );
  return inputRequired({
    inputRequests: {
      [CREATE_CONFIRMATION_KEY]: inputRequired.elicit({
        message: createConfirmationMessage(started.form),
        requestedSchema: requestedSchema(),
      }),
    },
    requestState,
  });
}
