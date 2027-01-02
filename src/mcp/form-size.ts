/**
 * The size budget of one native MCP form message.
 *
 * A client renders the form's message as one string, and the measured clients
 * truncate or drop a message that grows too large before the owner can read it.
 * The transport itself allows more, so this budget is about the owner actually
 * seeing every entry of a proposal, not about what the server can carry.
 *
 * The rule belongs to the new proposals that carry a history: their form is the
 * only one that grows with the number of entries, so the check refuses an
 * over-long proposal before the form opens instead of silently shortening it.
 */

/** The documented transport limit of one MCP request, kept as it is. */
export const MCP_TRANSPORT_LIMIT_BYTES = 64 * 1024;

/**
 * The initial budget of one form message that carries a history.
 *
 * It is the measured starting point for the clients, not a limit of the
 * transport: a proposal above it is refused with its measured size so the agent
 * describes the events more briefly instead of losing the last entry.
 */
export const FORM_MESSAGE_MAX_BYTES = 16 * 1024;

/** The UTF-8 size of one string, in bytes. */
export function formMessageSize(message: string): number {
  return Buffer.byteLength(message, 'utf8');
}

/** Whether one form message fits the budget. */
export function formMessageFits(message: string): boolean {
  return formMessageSize(message) <= FORM_MESSAGE_MAX_BYTES;
}
