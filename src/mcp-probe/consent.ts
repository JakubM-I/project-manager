import type { CallToolResult } from '@modelcontextprotocol/server';

/** Marker identifier accepted by the probe tool. */
export const PROBE_ID_PATTERN = /^probe-[a-z0-9]{1,24}$/;

/** Key of the one embedded form request in the `input_required` result. */
export const CONFIRMATION_KEY = 'confirmProbeWrite';

/**
 * Every result the probe tool can return. `written` is the only outcome with a
 * row in the probe database; the others stay distinguishable so the client can
 * tell a refusal from a missing form, an expiry and a rejected answer.
 */
export type ProbeOutcome =
  | 'written'
  | 'declined'
  | 'cancelled'
  | 'form_unsupported'
  | 'expired'
  | 'invalid'
  | 'unconfirmed';

/** Message shown in the owner's dialog. It names the identifier and the one effect. */
export function confirmationMessage(probeId: string): string {
  return [
    `Project Manager, próba MCP: potwierdź zapis syntetycznego znacznika "${probeId}".`,
    'Akceptacja zapisze ten jeden znacznik wyłącznie w tymczasowej bazie próby.',
    'Nie zmienia to danych projektów, bazy aplikacji ani żadnego katalogu projektu.',
  ].join(' ');
}

/** Tool input schema: one identifier, no other field. */
export const TOOL_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    probeId: {
      type: 'string',
      pattern: PROBE_ID_PATTERN.source,
      description: 'Synthetic probe marker identifier, for example probe-accept1.',
    },
  },
  required: ['probeId'],
  additionalProperties: false,
} as const;

export interface ProbeResultDetails {
  readonly writtenAt?: string;
  readonly repeated?: boolean;
  readonly detail?: string;
}

/** Builds the tool result that reports one distinguishable outcome. */
export function probeResult(
  outcome: ProbeOutcome,
  probeId: string | undefined,
  details: ProbeResultDetails = {},
): CallToolResult {
  const payload = {
    outcome,
    ...(probeId !== undefined && { probeId }),
    ...(details.writtenAt !== undefined && { writtenAt: details.writtenAt }),
    ...(details.repeated !== undefined && { repeated: details.repeated }),
    ...(details.detail !== undefined && { detail: details.detail }),
  };

  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}
