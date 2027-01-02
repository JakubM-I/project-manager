import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { readSessionToken, REQUEST_HEADER_NAME, REQUEST_HEADER_VALUE } from './cookie.js';
import type { OwnerRepository, OwnerSession } from './sessions.js';

/**
 * The exact `Host` values this application answers to on loopback.
 *
 * The server binds `127.0.0.1`, so a request naming any other host arrived
 * through something else. Below port 80 the port is mandatory. On port 80 the
 * default port is normally omitted, so the bare name and an explicit `:80` are
 * both accepted there.
 */
export function acceptedHosts(port: number): ReadonlySet<string> {
  if (port === 80) {
    return new Set(['127.0.0.1', '127.0.0.1:80']);
  }
  return new Set([`127.0.0.1:${port}`]);
}

/**
 * The exact `Origin` values a mutation from this application may carry: plain
 * `http://` plus an accepted host spelling and nothing else.
 *
 * A path, a trailing slash, a query, a fragment, credentials, a second origin or
 * `null` all fail an exact match, so none of them is admitted by construction.
 */
export function acceptedOrigins(port: number): ReadonlySet<string> {
  return new Set([...acceptedHosts(port)].map((host) => `http://${host}`));
}

function hostAllowed(options: RequestGuardOptions, header: string | undefined): boolean {
  // A host name is case-insensitive, so the comparison folds case while the
  // accepted set itself stays finite.
  const host = (header ?? '').trim().toLowerCase();
  return options.publicOrigin === undefined
    ? acceptedHosts(options.port).has(host)
    : new URL(options.publicOrigin).host.toLowerCase() === host;
}

function originAllowed(options: RequestGuardOptions, header: string): boolean {
  const origin = header.trim().toLowerCase();
  return options.publicOrigin === undefined
    ? acceptedOrigins(options.port).has(origin)
    : options.publicOrigin.toLowerCase() === origin;
}

export interface RequestGuardOptions {
  readonly port: number;
  readonly publicOrigin?: string;
}

/**
 * Rejects a request whose `Host` is not this application's loopback address.
 *
 * Runs before authorization and before any body is read, so a foreign host never
 * reaches a handler or a database write.
 */
export function guardHost(options: RequestGuardOptions): RequestHandler {
  return (request: Request, response: Response, next: NextFunction): void => {
    if (!hostAllowed(options, request.get('host'))) {
      response.status(403).json({ error: 'forbidden', reason: 'host' });
      request.resume();
      return;
    }
    next();
  };
}

/**
 * Rejects a state-changing request without the exact application `Origin` and
 * the custom request header.
 *
 * The header is what a cross-site form or a cross-origin script cannot add, and
 * `SameSite=Strict` on the cookie already keeps the credential away; requiring
 * both makes a forged mutation fail even if one of the two stops applying. This
 * middleware is mounted only on `POST` and `DELETE`.
 */
export function guardMutation(options: RequestGuardOptions): RequestHandler {
  return (request: Request, response: Response, next: NextFunction): void => {
    const origin = request.get('origin');
    if (origin === undefined || !originAllowed(options, origin)) {
      response.status(403).json({ error: 'forbidden', reason: 'origin' });
      request.resume();
      return;
    }

    const header = request.get(REQUEST_HEADER_NAME);
    if (header !== REQUEST_HEADER_VALUE) {
      response.status(403).json({ error: 'forbidden', reason: 'request-header' });
      request.resume();
      return;
    }

    next();
  };
}

/** The authenticated owner attached to a request that passed the session check. */
export interface OwnerContext {
  readonly session: OwnerSession;
  readonly token: string;
}

/** Request-local key under which the resolved owner is stored. */
const OWNER_LOCALS_KEY = 'owner';

/** Reads the owner resolved by {@link requireOwnerSession}, if any. */
export function readOwner(response: Response): OwnerContext | undefined {
  const locals = response.locals as Record<string, unknown>;
  const owner = locals[OWNER_LOCALS_KEY];
  return owner === undefined ? undefined : (owner as OwnerContext);
}

export interface SessionGuardOptions {
  readonly repository: OwnerRepository;
  readonly now?: () => number;
}

/**
 * The shared protection for every protected route: resolves the session cookie
 * to a live server-side session and answers `401` otherwise.
 *
 * A missing cookie, an unknown token, an expired row and a token already revoked
 * by logout all produce the same `401` answer, so the response cannot be used to
 * tell them apart.
 */
export function requireOwnerSession(options: SessionGuardOptions): RequestHandler {
  const now = options.now ?? Date.now;

  return (request: Request, response: Response, next: NextFunction): void => {
    const token = readSessionToken(request);
    if (token === undefined) {
      response.status(401).json({ error: 'unauthenticated' });
      request.resume();
      return;
    }

    const session = options.repository.findValidSession(token, now());
    if (session === undefined) {
      response.status(401).json({ error: 'unauthenticated' });
      request.resume();
      return;
    }

    (response.locals as Record<string, unknown>)[OWNER_LOCALS_KEY] = { session, token };
    next();
  };
}
