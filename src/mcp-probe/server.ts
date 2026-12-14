import {
  fromJsonSchema,
  inputRequired,
  inputResponse,
  McpServer,
  type CallToolResult,
  type ClientCapabilities,
  type ElicitRequestFormParams,
  type InputRequiredResult,
  type RequestStateCodec,
  type ServerContext,
} from '@modelcontextprotocol/server';
import type { ConfirmationStore, PendingConsentState } from './confirmations.js';
import {
  CONFIRMATION_KEY,
  confirmationMessage,
  probeResult,
  PROBE_ID_PATTERN,
  TOOL_INPUT_SCHEMA,
} from './consent.js';
import type { ProbeRepository } from './repository.js';

export const PROBE_TOOL_NAME = 'confirm_probe_write';

export interface ProbeDependencies {
  readonly repository: ProbeRepository;
  readonly confirmations: ConfirmationStore;
  readonly requestStateCodec: RequestStateCodec<PendingConsentState>;
  /** Lifetime of one confirmation; also bounds how long a form round may run. */
  readonly confirmationTtlMs: number;
  readonly now: () => number;
}

/**
 * A client supports the confirmation form when it declares elicitation in any
 * form. A bare `elicitation: {}` counts as form support, which is the same
 * lenient reading the SDK applies to embedded input requests.
 */
function supportsFormElicitation(capabilities: ClientCapabilities | undefined): boolean {
  const elicitation = capabilities?.elicitation;
  if (elicitation === undefined) {
    return false;
  }
  if (elicitation.form !== undefined) {
    return true;
  }
  return elicitation.url === undefined;
}

function readProbeId(rawArguments: unknown): string | undefined {
  if (rawArguments === null || typeof rawArguments !== 'object') {
    return undefined;
  }
  const { probeId } = rawArguments as { probeId?: unknown };
  return typeof probeId === 'string' && PROBE_ID_PATTERN.test(probeId) ? probeId : undefined;
}

/** The authenticated client a confirmation is bound to. */
function readClientId(ctx: ServerContext): string {
  return ctx.http?.authInfo?.clientId ?? 'unauthenticated';
}

/**
 * Returns the marker identifier the owner accepted in the form. An absent field
 * means the client did not echo the form content, which still counts as
 * confirmation of the request that was shown. A different value is refused.
 */
function readAcceptedProbeId(content: Record<string, unknown> | undefined, probeId: string): string | undefined {
  const accepted = content?.['probeId'];
  if (accepted === undefined) {
    return probeId;
  }
  return typeof accepted === 'string' && accepted === probeId ? probeId : undefined;
}

/** Writes the marker once and reports the stored timestamp. */
function writeMarker(deps: ProbeDependencies, probeId: string): CallToolResult {
  const marker = deps.repository.recordMarker(probeId);
  return probeResult('written', probeId, { writtenAt: marker.writtenAt, repeated: false });
}

/**
 * The resume round: the client echoed a signed pending confirmation. The answer
 * is honoured only for the same authenticated client, the same marker
 * identifier and a still-pending, unexpired confirmation.
 */
function resumeConfirmation(
  deps: ProbeDependencies,
  ctx: ServerContext,
  probeId: string,
  consent: PendingConsentState,
): CallToolResult {
  const nowMs = deps.now();
  const record = deps.confirmations.get(consent.confirmationId);

  if (record === undefined || record.probeId !== probeId || record.probeId !== consent.probeId) {
    return probeResult('invalid', probeId, { detail: 'unknown confirmation for this marker' });
  }

  if (record.clientId !== readClientId(ctx)) {
    return probeResult('invalid', probeId, { detail: 'confirmation belongs to another client' });
  }

  // A confirmation authorises at most one write. A repeated or replayed answer
  // reports the previous outcome and never records another marker.
  if (record.status !== 'pending') {
    switch (record.status) {
      case 'accepted': {
        const marker = deps.repository.findMarker(probeId);
        return marker === undefined
          ? probeResult('invalid', probeId, { detail: 'confirmation was already used' })
          : probeResult('written', probeId, { writtenAt: marker.writtenAt, repeated: true });
      }
      case 'declined':
        return probeResult('declined', probeId);
      case 'cancelled':
        return probeResult('cancelled', probeId);
      case 'expired':
        return probeResult('expired', probeId);
      case 'unconfirmed':
        return probeResult('unconfirmed', probeId, { detail: 'no confirmation answer was returned' });
      case 'invalid':
        return probeResult('invalid', probeId, { detail: 'confirmation was already rejected' });
    }
  }

  if (deps.confirmations.isExpired(record, nowMs) || nowMs >= consent.expiresAtMs) {
    deps.confirmations.settle(record, 'expired');
    return probeResult('expired', probeId);
  }

  const answer = inputResponse(ctx.mcpReq.inputResponses, CONFIRMATION_KEY);
  if (answer.kind !== 'elicit') {
    deps.confirmations.settle(record, 'unconfirmed');
    return probeResult('unconfirmed', probeId, { detail: 'no confirmation answer was returned' });
  }

  if (answer.action === 'decline') {
    deps.confirmations.settle(record, 'declined');
    return probeResult('declined', probeId);
  }

  if (answer.action === 'cancel') {
    deps.confirmations.settle(record, 'cancelled');
    return probeResult('cancelled', probeId);
  }

  if (answer.action !== 'accept') {
    deps.confirmations.settle(record, 'unconfirmed');
    return probeResult('unconfirmed', probeId, { detail: 'the form was not accepted' });
  }

  const acceptedProbeId = readAcceptedProbeId(answer.content, probeId);
  if (acceptedProbeId === undefined) {
    deps.confirmations.settle(record, 'invalid');
    return probeResult('invalid', probeId, { detail: 'the accepted content names another marker' });
  }

  if (!deps.confirmations.settle(record, 'accepted')) {
    return probeResult('invalid', probeId, { detail: 'confirmation was already used' });
  }

  return writeMarker(deps, probeId);
}

/**
 * The single probe tool.
 *
 * A first call with an identifier that has no marker sends one MCP form and
 * returns an `input_required` result; the SDK turns that into an
 * `elicitation/create` request on 2025-era sessions and into a multi-round-trip
 * result on the 2026-07-28 revision. The write happens only in the resume round
 * and only for an accepted, bound, unexpired answer.
 */
function handleConfirmProbeWrite(
  deps: ProbeDependencies,
  server: McpServer,
  rawArguments: unknown,
  ctx: ServerContext,
): Promise<CallToolResult | InputRequiredResult> {
  const probeId = readProbeId(rawArguments);
  if (probeId === undefined) {
    // The tool's input schema already rejects this; the guard keeps the handler
    // safe if the schema and the pattern ever drift apart.
    return Promise.resolve(
      probeResult('invalid', undefined, { detail: 'probeId must match probe-[a-z0-9]{1,24}' }),
    );
  }

  // A completed call is answered from the stored marker: no new dialog, no
  // second mutation.
  const existing = deps.repository.findMarker(probeId);
  if (existing !== undefined) {
    return Promise.resolve(
      probeResult('written', probeId, { writtenAt: existing.writtenAt, repeated: true }),
    );
  }

  const consent = ctx.mcpReq.requestState<PendingConsentState>();
  if (consent !== undefined) {
    return Promise.resolve(resumeConfirmation(deps, ctx, probeId, consent));
  }

  if (!supportsFormElicitation(server.server.getClientCapabilities())) {
    return Promise.resolve(
      probeResult('form_unsupported', probeId, {
        detail: 'the client did not declare MCP form elicitation',
      }),
    );
  }

  const nowMs = deps.now();
  deps.confirmations.prune(nowMs);

  const record = deps.confirmations.open(probeId, readClientId(ctx), nowMs);
  // The identifier is stated in the message; the field repeats it so a client
  // that renders form fields shows what will be written. It is optional, so a
  // client that only returns the action still confirms the request that was
  // shown, and a different value is refused by the resume round.
  const requestedSchema: ElicitRequestFormParams['requestedSchema'] = {
    type: 'object',
    properties: {
      probeId: {
        type: 'string',
        title: 'Identyfikator znacznika próby',
        description: 'Identyfikator próby pokazany w żądaniu potwierdzenia.',
        default: probeId,
      },
    },
  };

  return deps.requestStateCodec
    .mint({ confirmationId: record.id, probeId, expiresAtMs: record.expiresAtMs }, ctx)
    .then(
      (requestState): InputRequiredResult =>
        inputRequired({
          inputRequests: {
            [CONFIRMATION_KEY]: inputRequired.elicit({
              message: confirmationMessage(probeId),
              requestedSchema,
            }),
          },
          requestState,
        }),
    );
}

/** Builds one probe MCP server instance with its single tool. */
export function createProbeServer(deps: ProbeDependencies): McpServer {
  const server = new McpServer(
    { name: 'project-manager-mcp-probe', version: '0.1.0' },
    {
      instructions:
        'Próba wykonalności Project Manager. Jedyne narzędzie zapisuje syntetyczny znacznik w tymczasowej bazie próby po zaakceptowaniu przez właściciela formularza potwierdzenia MCP.',
      requestState: { verify: deps.requestStateCodec.verify },
      // An unanswered form ends with the consent window instead of outliving it,
      // but the transport round stays open well past that window on purpose: a
      // late answer then reaches the handler, which reports its own `expired`
      // outcome instead of failing the round first.
      inputRequired: { roundTimeoutMs: deps.confirmationTtlMs + 300_000 },
    },
  );

  server.registerTool(
    PROBE_TOOL_NAME,
    {
      title: 'Potwierdź zapis próby',
      description:
        'Prosi właściciela o zaakceptowanie lub odrzucenie zapisu jednego syntetycznego znacznika o podanym probeId w tymczasowej bazie próby. Nic nie zostanie zapisane bez zaakceptowanego i nieprzeterminowanego potwierdzenia.',
      inputSchema: fromJsonSchema(TOOL_INPUT_SCHEMA),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async (rawArguments, ctx) => handleConfirmProbeWrite(deps, server, rawArguments, ctx),
  );

  return server;
}
