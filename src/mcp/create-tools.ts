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
import type { AuthenticatedMcpClient } from './tokens.js';
import { closeMismatchedConfirmation, type WriteDependencies } from './write.js';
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
      readonly operation:
        | 'append_history'
        | 'update_current_state'
        | 'complete_step'
        | 'set_project_status'
        | 'change_project_link'
        | 'update_project_context';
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

function confirmationMessage(form: CreateForm): string {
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

  // The plan is shown as the stored text, so its line breaks reach the owner the
  // same way the card will show them.
  if (form.plan !== null) {
    lines.push('Plan nowej karty:');
    lines.push(form.plan);
  } else {
    lines.push('Plan nowej karty: brak.');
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

  lines.push('Nowa karta nie istnieje jeszcze i nie ma własnego ID.');
  lines.push('Powiązanie katalogu jest osobnym etapem i nie nastąpi przy tym zapisie.');
  lines.push(
    `Wybierz „${WRITE_DECISION_ACCEPT}”, żeby utworzyć dokładnie tę kartę, albo „${WRITE_DECISION_DECLINE}”, żeby jej nie tworzyć. Bez jawnego wyboru nic nie zostanie zapisane.`,
  );
  return lines.join('\n');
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

    const parsed = readCreateRequest(options.rawArguments);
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

  const parsed = readCreateRequest(options.rawArguments);
  if ('outcome' in parsed) {
    return toolResult(parsed);
  }

  const started = beginCreate(options.deps, options.client, parsed);
  if (started.outcome !== 'confirmation_required') {
    return toolResult(started);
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
        message: confirmationMessage(started.form),
        requestedSchema: requestedSchema(),
      }),
    },
    requestState,
  });
}
