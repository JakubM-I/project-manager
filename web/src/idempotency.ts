/**
 * A fresh idempotency key for one command.
 *
 * The contract admits `[A-Za-z0-9_-]` up to 128 characters; a UUID or a hex
 * string both fit. The key is generated in the browser so a retry after a lost
 * answer presents the same command.
 */
export function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
