import { createHash, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** Constant-time comparison that does not leak the secret's length through timing. */
function safeEquals(a: string, b: string): boolean {
  const digest = (value: string): Buffer => createHash('sha256').update(value, 'utf8').digest();
  return timingSafeEqual(digest(a), digest(b));
}

function rejectForbidden(request: Request, response: Response, reason: string): void {
  // The reason names the failed check only; it never echoes the secret, the
  // presented header value or the expected one.
  response.status(403).json({ error: 'forbidden', reason });
  // The body is not read for a rejected request; draining it keeps the
  // connection usable so the client still reads the JSON answer.
  request.resume();
}

/**
 * The exact `Host` values this probe run answers to.
 *
 * Below port 80 the port is mandatory, because that is what the probe actually
 * listens on. On port 80 clients omit the default port, so both the bare name
 * and the explicit `:80` form are accepted.
 */
export function acceptedHosts(port: number): ReadonlySet<string> {
  const names = ['127.0.0.1', 'localhost'] as const;
  if (port === 80) {
    return new Set(names.flatMap((name) => [name, `${name}:80`]));
  }
  return new Set(names.map((name) => `${name}:${port}`));
}

/**
 * The exact `Origin` values this probe run accepts: plain `http://` plus one of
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
export function isProbeRequestOriginAllowed(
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
 * Guards every request to the probe endpoint before it reaches the MCP SDK: a
 * Host naming this probe's loopback address and port, an absent Origin or an
 * Origin of exactly that address and port, and the one Bearer token issued for
 * this run.
 */
export function createProbeGuard(options: {
  readonly port: number;
  readonly token: string;
}): RequestHandler {
  const hosts = acceptedHosts(options.port);
  const origins = acceptedOrigins(options.port);
  const expectedAuthorization = `Bearer ${options.token}`;

  return (request: Request, response: Response, next: NextFunction): void => {
    const origin = request.get('origin');

    // A foreign Host, a wrong port, a foreign scheme or a malformed Origin all
    // end here, before any body parsing or SDK handling.
    if (!hostAllowed(hosts, request.get('host'))) {
      rejectForbidden(request, response, 'host');
      return;
    }

    if (origin !== undefined && !originAllowed(origins, origin)) {
      rejectForbidden(request, response, 'origin');
      return;
    }

    const authorization = request.get('authorization');
    if (authorization === undefined || !safeEquals(authorization, expectedAuthorization)) {
      rejectForbidden(request, response, 'authorization');
      return;
    }

    next();
  };
}
