import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AuthenticatedMcpClient, McpClientTokenRepository } from './tokens.js';

/**
 * The exact `Host` values this endpoint answers to.
 *
 * The process binds loopback, so a request naming any other host arrived
 * through something else. Below port 80 the port is mandatory, because that is
 * what the process listens on; on port 80 clients omit the default port, so the
 * bare name and the explicit `:80` form are both accepted there.
 */
export function acceptedHosts(port: number): ReadonlySet<string> {
  const names = ['127.0.0.1', 'localhost'] as const;
  if (port === 80) {
    return new Set(names.flatMap((name) => [name, `${name}:80`]));
  }
  return new Set(names.map((name) => `${name}:${port}`));
}

/**
 * The exact `Origin` values this endpoint accepts: plain `http://` plus one of
 * the accepted `Host` spellings and nothing else.
 *
 * A path, a trailing slash, a query, a fragment, credentials, a second origin or
 * `null` all fail an exact match, so none of them is admitted by construction.
 */
export function acceptedOrigins(port: number): ReadonlySet<string> {
  return new Set([...acceptedHosts(port)].map((host) => `http://${host}`));
}

function hostAllowed(hosts: ReadonlySet<string>, hostHeader: string | undefined): boolean {
  // A host name is case-insensitive, so the comparison folds case while the
  // accepted set itself stays finite.
  return hosts.has((hostHeader ?? '').trim().toLowerCase());
}

function originAllowed(origins: ReadonlySet<string>, originHeader: string): boolean {
  return origins.has(originHeader.trim().toLowerCase());
}

/**
 * Evaluates one request's `Host` and `Origin`.
 *
 * A missing `Origin` is allowed: non-browser MCP clients do not send one. A
 * present `Origin` must equal one accepted origin exactly, after the same case
 * folding a browser applies when it serializes a scheme and host.
 *
 * Exported so the port-80 forms can be checked directly without listening on a
 * privileged port.
 */
export function isMcpRequestOriginAllowed(
  hostHeader: string | undefined,
  originHeader: string | undefined,
  port: number,
): boolean {
  if (!hostAllowed(acceptedHosts(port), hostHeader)) {
    return false;
  }
  return originHeader === undefined || originAllowed(acceptedOrigins(port), originHeader);
}

/**
 * Reads the single Bearer credential of one request.
 *
 * Only the `Bearer` scheme with exactly one non-empty value is a credential.
 * Anything else — another scheme, an empty value, a second space-separated
 * part, no header at all — answers `undefined` and is refused as an
 * unauthenticated request, before any body is read and before the SDK sees it.
 */
export function readBearerToken(authorization: string | undefined): string | undefined {
  if (authorization === undefined) {
    return undefined;
  }
  const [scheme, value, ...rest] = authorization.trim().split(/\s+/);
  if (scheme === undefined || value === undefined || rest.length > 0) {
    return undefined;
  }
  if (scheme.toLowerCase() !== 'bearer' || value.length === 0) {
    return undefined;
  }
  return value;
}

/** Request-local key under which the authenticated client is stored. */
const CLIENT_LOCALS_KEY = 'mcpClient';

/** Reads the client the guard authenticated on this request, if any. */
export function readAuthenticatedClient(response: Response): AuthenticatedMcpClient | undefined {
  const locals = response.locals as Record<string, unknown>;
  const client = locals[CLIENT_LOCALS_KEY];
  return client === undefined ? undefined : (client as AuthenticatedMcpClient);
}

function reject(request: Request, response: Response, reason: 'host' | 'origin' | 'authorization'): void {
  // The reason names the failed check only; it never echoes the presented
  // credential or the expected one.
  response.status(403).json({ error: 'forbidden', reason });
  // The body is not read for a rejected request; draining it keeps the
  // connection usable so the client still reads the JSON answer.
  request.resume();
}

/**
 * Guards every request to the MCP endpoint before it reaches the MCP SDK: a
 * Host naming this process's loopback address and port, an absent Origin or an
 * Origin of exactly that address and port, and one live Bearer credential.
 *
 * The credential is resolved on every request, including one that carries an
 * existing MCP session id, so revoking it closes access to a session that is
 * already open without restarting the process. A browser session of the owner
 * plays no part here: this endpoint reads no cookie, so a logged-in panel alone
 * never authorizes a call.
 */
export function createMcpGuard(options: {
  readonly port: number;
  readonly publicOrigin?: string;
  readonly tokens: McpClientTokenRepository;
}): RequestHandler {
  const hosts = options.publicOrigin === undefined
    ? acceptedHosts(options.port)
    : new Set([new URL(options.publicOrigin).host.toLowerCase()]);
  const origins = options.publicOrigin === undefined
    ? acceptedOrigins(options.port)
    : new Set([options.publicOrigin.toLowerCase()]);

  return (request: Request, response: Response, next: NextFunction): void => {
    const origin = request.get('origin');

    // A foreign Host, a wrong port, a foreign scheme or a malformed Origin all
    // end here, before any body parsing or SDK handling.
    if (!hostAllowed(hosts, request.get('host'))) {
      reject(request, response, 'host');
      return;
    }

    if (origin !== undefined && !originAllowed(origins, origin)) {
      reject(request, response, 'origin');
      return;
    }

    const presented = readBearerToken(request.get('authorization'));
    if (presented === undefined) {
      reject(request, response, 'authorization');
      return;
    }

    const client = options.tokens.authenticate(presented);
    if (client === undefined) {
      // An unknown credential and a revoked one answer identically, so the
      // endpoint cannot be used to learn whether a token ever existed.
      reject(request, response, 'authorization');
      return;
    }

    (response.locals as Record<string, unknown>)[CLIENT_LOCALS_KEY] = client;
    next();
  };
}
