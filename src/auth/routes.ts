import express from 'express';
import {
  clearedSessionCookieOptions,
  readSessionToken,
  SESSION_COOKIE_NAME,
  sessionCookieOptions,
} from './cookie.js';
import { guardHost, guardMutation, readOwner, requireOwnerSession } from './guard.js';
import { spendMissingAccountWork, verifyPassword } from './password.js';
import type { OwnerRepository } from './sessions.js';

/** Body limit for the login request. A single password never needs more. */
export const LOGIN_BODY_LIMIT = '4kb';

/** Upper bound on the accepted password length inside the request body. */
const PASSWORD_FIELD_MAX_BYTES = 256;

interface LoginBody {
  readonly password: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates the login body.
 *
 * Only a JSON object with a single string `password` field is accepted; any other
 * shape, an unknown field or a non-string value is a malformed request rather
 * than a failed login.
 */
function readLoginBody(body: unknown): LoginBody | undefined {
  if (!isPlainObject(body)) {
    return undefined;
  }

  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== 'password') {
    return undefined;
  }

  const { password } = body;
  if (typeof password !== 'string' || password.length === 0) {
    return undefined;
  }

  if (Buffer.byteLength(password, 'utf8') > PASSWORD_FIELD_MAX_BYTES) {
    return undefined;
  }

  return { password };
}

/** Whether a request announces a JSON body. */
function isJsonContentType(header: string | undefined): boolean {
  if (header === undefined) {
    return false;
  }
  const [mediaType] = header.split(';');
  return mediaType?.trim().toLowerCase() === 'application/json';
}

/** Whether the request carries a body at all. */
function hasBody(request: express.Request): boolean {
  const contentLength = Number(request.get('content-length') ?? '0');
  return contentLength > 0 || request.get('transfer-encoding') !== undefined;
}

/**
 * Maps a body-parser failure to the documented answer.
 *
 * body-parser marks every client error with `status`, `statusCode` and
 * `expose: true`, so the mapping follows the status instead of matching message
 * text or library-specific type strings:
 *
 * - `415` — unsupported charset or content encoding (`charset.unsupported`,
 *   `encoding.unsupported`);
 * - `413` — body over the limit;
 * - `400` — anything else wrong with the body, including a broken gzip stream or
 *   invalid JSON syntax.
 *
 * A value without a client-error status is not a body problem and is left to the
 * application's general `500` handling.
 */
function readBodyFailureStatus(error: unknown): 400 | 413 | 415 | undefined {
  const candidate = error as { status?: unknown; statusCode?: unknown; expose?: unknown };
  const status = typeof candidate.status === 'number' ? candidate.status : candidate.statusCode;
  if (typeof status !== 'number' || candidate.expose !== true) {
    return undefined;
  }
  if (status === 415) {
    return 415;
  }
  if (status === 413) {
    return 413;
  }
  if (status >= 400 && status < 500) {
    return 400;
  }
  return undefined;
}

/** The response body and status for one body-parser failure. */
const BODY_FAILURE_RESPONSES = {
  400: { status: 400, body: { error: 'invalid_request' } },
  413: { status: 413, body: { error: 'payload_too_large' } },
  415: { status: 415, body: { error: 'unsupported_media_type' } },
} as const;

export interface SessionRoutesOptions {
  readonly repository: OwnerRepository;
  readonly port: number;
  readonly publicOrigin?: string;
  readonly now?: () => number;
}

/**
 * Builds the session contract under `/api/session`.
 *
 * Login, session read and logout share one guard chain, so a change to the host,
 * origin or request-header rule applies to all three at once. Every answer is
 * marked `no-store` and no CORS header is ever granted.
 */
export function createSessionRouter(options: SessionRoutesOptions): express.Router {
  const now = options.now ?? Date.now;
  const router = express.Router();

  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.use(guardHost(options));

  router.post(
    '/',
    guardMutation(options),
    (request, response, next) => {
      // A missing body is malformed input; a body of another media type is an
      // unsupported format. Both are refused before parsing, so a form post or a
      // plain-text body never reaches the password check.
      if (!hasBody(request)) {
        response.status(400).json({ error: 'invalid_request' });
        request.resume();
        return;
      }
      if (!isJsonContentType(request.get('content-type'))) {
        response.status(415).json({ error: 'unsupported_media_type' });
        request.resume();
        return;
      }
      next();
    },
    express.json({ limit: LOGIN_BODY_LIMIT, type: ['application/json'] }),
    (request, response, next) => {
      void (async () => {
        const body = readLoginBody(request.body);
        if (body === undefined) {
          response.status(400).json({ error: 'invalid_request' });
          return;
        }

        const account = options.repository.findAccount();
        if (account === undefined) {
          // One derivation still happens, so a missing account and a wrong
          // password answer identically and in comparable time.
          await spendMissingAccountWork(body.password);
          response.status(401).json({ error: 'unauthenticated' });
          return;
        }

        const matches = await verifyPassword(body.password, account);
        if (!matches) {
          response.status(401).json({ error: 'unauthenticated' });
          return;
        }

        const nowMs = now();
        const presentedToken = readSessionToken(request);
        const current =
          presentedToken === undefined
            ? undefined
            : options.repository.findValidSession(presentedToken, nowMs);

        // One transaction replaces this browser's session, if it had a valid one.
        const issued = options.repository.issueSession(current?.tokenHash, nowMs);
        response.cookie(
          SESSION_COOKIE_NAME,
          issued.token,
          sessionCookieOptions(issued.session.expiresAtMs, nowMs, options.publicOrigin !== undefined),
        );
        response.status(200).json({ authenticated: true });
      })().catch(next);
    },
  );

  router.get(
    '/',
    requireOwnerSession({ repository: options.repository, now }),
    (_request, response) => {
      response.status(200).json({ authenticated: true });
    },
  );

  router.delete(
    '/',
    guardMutation(options),
    requireOwnerSession({ repository: options.repository, now }),
    (_request, response) => {
      const owner = readOwner(response);
      if (owner !== undefined) {
        options.repository.revokeSession(owner.token);
      }
      response.clearCookie(SESSION_COOKIE_NAME, clearedSessionCookieOptions(options.publicOrigin !== undefined));
      response.status(204).end();
    },
  );

  // Body-parser failures stay JSON and get their documented status.
  router.use(
    (
      error: unknown,
      request: express.Request,
      response: express.Response,
      next: express.NextFunction,
    ) => {
      if (response.headersSent) {
        next(error);
        return;
      }

      const status = readBodyFailureStatus(error);
      if (status === undefined) {
        next(error);
        return;
      }

      // The 415 paths stop before the body is read, so the remaining bytes are
      // drained. Otherwise a keep-alive connection would stall the next request.
      // The body-parser 400 and 413 paths drain the request themselves.
      request.resume();

      const { status: responseStatus, body } = BODY_FAILURE_RESPONSES[status];
      // `Cache-Control: no-store` was already set by this router's first
      // middleware, so a failed body read never leaves a cacheable answer.
      response.status(responseStatus).json(body);
    },
  );

  return router;
}
