import express from 'express';
import { guardHost, guardMutation, readOwner, requireOwnerSession } from '../auth/guard.js';
import type { OwnerRepository } from '../auth/sessions.js';
import {
  fingerprintCreateProjectInput,
  readCreateProjectInput,
} from './create-request.js';
import type { ProjectRepository } from './repository.js';

/**
 * The internal project routes: create, full list and read by id.
 *
 * Every route answers `no-store` and runs the host check before anything else,
 * so a request from another host never reads a card or reaches a handler. The
 * create route additionally requires the application `Origin` and request
 * header before the body is parsed, and an owner session before a project is
 * written.
 */

/** Body limit for one create request. */
export const CREATE_PROJECT_BODY_LIMIT = '128kb';

/** Header carrying the client-generated id of one create command. */
export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Longest accepted key. */
const IDEMPOTENCY_KEY_MAX_LENGTH = 128;

/** Any character outside the key alphabet, matched without an end anchor. */
const IDEMPOTENCY_KEY_FOREIGN_CHARACTER = /[^A-Za-z0-9_-]/;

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
 * Maps a body-parser failure to the status the session contract already uses:
 * `415` for an unsupported charset or content encoding, `413` for a body over
 * the limit and `400` for anything else wrong with the body. A value without a
 * client-error status is left to the application's general `500` handling.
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

/**
 * Whether the failure is a route parameter that could not be URL-decoded.
 *
 * The router reports a malformed escape such as `%zz` as a `URIError` carrying
 * `400` but no `expose` flag, so it matches neither the body-parser rule above
 * nor an application fault. The request path itself is malformed, and the
 * failure happens while the router matches the route — before the route's own
 * session guard runs.
 */
function isMalformedPathParameter(error: unknown): boolean {
  return error instanceof URIError && 'status' in error && error.status === 400;
}

/** The response body and status for one body-parser failure. */
const BODY_FAILURE_RESPONSES = {
  400: { status: 400, body: { error: 'invalid_request' } },
  413: { status: 413, body: { error: 'payload_too_large' } },
  415: { status: 415, body: { error: 'unsupported_media_type' } },
} as const;

/** Reads the single idempotency header, or `undefined` when it breaks a rule. */
function readIdempotencyKey(request: express.Request): string | undefined {
  const value = request.get(IDEMPOTENCY_KEY_HEADER);
  if (value === undefined) {
    return undefined;
  }
  // The alphabet is checked character by character rather than with an anchored
  // pattern, because JavaScript's `$` would also accept a trailing newline.
  if (value.length < 1 || value.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
    return undefined;
  }
  return IDEMPOTENCY_KEY_FOREIGN_CHARACTER.test(value) ? undefined : value;
}

export interface ProjectRoutesOptions {
  readonly projects: ProjectRepository;
  readonly owners: OwnerRepository;
  readonly port: number;
  readonly publicOrigin?: string;
  readonly now?: () => number;
}

export function createProjectRouter(options: ProjectRoutesOptions): express.Router {
  const now = options.now ?? Date.now;
  const session = requireOwnerSession({ repository: options.owners, now });
  const mutation = guardMutation(options);
  const router = express.Router();

  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.use(guardHost(options));

  router.get('/', session, (_request, response) => {
    response.status(200).json({ projects: options.projects.listProjects() });
  });

  router.get('/:id', session, (request, response) => {
    const project = options.projects.findProject(request.params.id);
    if (project === undefined) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    response.status(200).json(project);
  });

  router.post(
    '/',
    mutation,
    session,
    (request, response, next) => {
      // A missing body is malformed input; a body of another media type is an
      // unsupported format. Both are refused before parsing, so a form post or a
      // plain-text body never reaches the project write.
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
    express.json({ limit: CREATE_PROJECT_BODY_LIMIT, type: ['application/json'] }),
    (request, response) => {
      const idempotencyKey = readIdempotencyKey(request);
      const input = readCreateProjectInput(request.body);
      if (idempotencyKey === undefined || input === undefined) {
        response.status(400).json({ error: 'invalid_request' });
        return;
      }

      const owner = readOwner(response);
      if (owner === undefined) {
        // The session guard above always sets this; a missing owner would mean a
        // route was wired without it, and no write may be attributed to no one.
        response.status(401).json({ error: 'unauthenticated' });
        return;
      }

      const outcome = options.projects.createProject(
        owner.session.ownerId,
        idempotencyKey,
        fingerprintCreateProjectInput(input),
        input,
        now(),
      );

      if (outcome.result === 'conflict') {
        response.status(409).json({ error: 'idempotency_conflict' });
        return;
      }

      response.location(`/api/projects/${outcome.project.id}`);
      response
        .status(outcome.result === 'created' ? 201 : 200)
        .json(outcome.project);
    },
  );

  // Failures raised while matching a route or by the body parser stay JSON and
  // get their documented status.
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

      // A path this router cannot even decode is malformed input from the
      // client, not an application fault, so it answers `400` instead of
      // reaching the generic `500`. The failure happens while the router matches
      // `/:id`, so it can arrive before that route's own guards ran. They are
      // therefore applied here in the same order as on a real route — mutation
      // headers, then the session — so a caller cannot use a malformed path to
      // learn something without the same protection as an ordinary request.
      if (isMalformedPathParameter(error)) {
        const answer = (): void => {
          session(request, response, () => {
            request.resume();
            response.status(400).json(BODY_FAILURE_RESPONSES[400].body);
          });
        };

        if (request.method === 'GET' || request.method === 'HEAD') {
          answer();
        } else {
          mutation(request, response, answer);
        }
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
