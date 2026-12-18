import express from 'express';
import { guardHost, guardMutation, readOwner, requireOwnerSession } from '../auth/guard.js';
import type { OwnerRepository } from '../auth/sessions.js';
import {
  TEXT_PROJECT_FIELDS,
  fingerprintFieldCommand,
  readFieldCommand,
  readStatusCommand,
  type ProjectFieldCommand,
  type TextProjectField,
} from './field-request.js';
import type { ProjectRepository } from './repository.js';
// The header that carries one command's key is defined once, by the create route.
import { IDEMPOTENCY_KEY_HEADER } from './routes.js';

/**
 * The card editing routes: one card read carrying the field versions, one route
 * for a text field and one for the status.
 *
 * They are a module of their own so the create, list and read routes stay as they
 * are. Every route answers `no-store` and runs the host check before anything
 * else; a write additionally requires the application `Origin` and request header
 * before the body is parsed and an owner session before a value is stored, which
 * is the same protection the create route uses.
 */

/** Body limit for one field command. */
export const FIELD_COMMAND_BODY_LIMIT = '128kb';

/** Longest accepted key. */
const IDEMPOTENCY_KEY_MAX_LENGTH = 128;

/** Any character outside the key alphabet, matched without an end anchor. */
const IDEMPOTENCY_KEY_FOREIGN_CHARACTER = /[^A-Za-z0-9_-]/;

/** The field names the text route accepts. */
const TEXT_FIELDS: ReadonlySet<string> = new Set(TEXT_PROJECT_FIELDS);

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

/** The response body and status for one body-parser failure. */
const BODY_FAILURE_RESPONSES = {
  400: { status: 400, body: { error: 'invalid_request' } },
  413: { status: 413, body: { error: 'payload_too_large' } },
  415: { status: 415, body: { error: 'unsupported_media_type' } },
} as const;

/**
 * Maps a body-parser failure to the status the create contract already uses:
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
 * Reads one route parameter as a single string.
 *
 * Express types a parameter as `string | string[] | undefined` for repeated
 * names; both writes need exactly one project id, so anything else is treated as
 * malformed input rather than being coerced.
 */
function readParam(params: express.Request['params'], name: string): string | undefined {
  const value = params[name];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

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

export interface ProjectFieldRoutesOptions {
  readonly projects: ProjectRepository;
  readonly owners: OwnerRepository;
  readonly port: number;
  readonly publicOrigin?: string;
  readonly now?: () => number;
}

export function createProjectFieldRouter(options: ProjectFieldRoutesOptions): express.Router {
  const now = options.now ?? Date.now;
  const session = requireOwnerSession({ repository: options.owners, now });
  const mutation = guardMutation(options);
  const router = express.Router();

  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.use(guardHost(options));

  // The card read carries the version of every field, so one read opens any
  // editor; it answers the same list fields plus the card-only ones.
  router.get('/:projectId/card', session, (request, response) => {
    const card = options.projects.findCard(request.params.projectId);
    if (card === undefined) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    response.status(200).json(card);
  });

  /**
   * The shared tail of both writes: an absent body or a non-JSON body is refused
   * before parsing, then the body is parsed, the command is validated, the owner
   * is read and the domain operation runs in one transaction.
   */
  const writeRoute = (
    readCommand: (body: unknown, params: express.Request['params']) => ProjectFieldCommand | undefined,
  ): express.RequestHandler[] => [
    mutation,
    session,
    (request, response, next) => {
      if (!hasBody(request)) {
        response.status(400).json(BODY_FAILURE_RESPONSES[400].body);
        request.resume();
        return;
      }
      if (!isJsonContentType(request.get('content-type'))) {
        response.status(415).json(BODY_FAILURE_RESPONSES[415].body);
        request.resume();
        return;
      }
      next();
    },
    express.json({ limit: FIELD_COMMAND_BODY_LIMIT, type: ['application/json'] }),
    (request, response) => {
      const idempotencyKey = readIdempotencyKey(request);
      const command = readCommand(request.body, request.params);
      if (idempotencyKey === undefined || command === undefined) {
        response.status(400).json(BODY_FAILURE_RESPONSES[400].body);
        return;
      }

      const owner = readOwner(response);
      if (owner === undefined) {
        // The session guard above always sets this; a missing owner would mean a
        // route was wired without it, and no write may be attributed to no one.
        response.status(401).json({ error: 'unauthenticated' });
        return;
      }

      const projectId = readParam(request.params, 'projectId');
      if (projectId === undefined) {
        response.status(400).json(BODY_FAILURE_RESPONSES[400].body);
        return;
      }
      const outcome = options.projects.applyFieldCommand(
        owner.session.ownerId,
        idempotencyKey,
        fingerprintFieldCommand(projectId, command),
        projectId,
        command,
        now(),
      );

      switch (outcome.result) {
        case 'applied':
        case 'replayed':
          response.status(200).json({
            result: outcome.result,
            field: outcome.field,
            value: outcome.value,
            version: outcome.version,
            card: outcome.card,
          });
          return;
        case 'version_conflict':
          // The answer names the field and the server's current value, so the
          // panel compares both versions without reading the card again.
          response.status(409).json({
            error: 'version_conflict',
            field: outcome.field,
            expectedVersion: outcome.expectedVersion,
            current: outcome.current,
          });
          return;
        case 'idempotency_conflict':
          response.status(409).json({ error: 'idempotency_conflict' });
          return;
        case 'not_found':
          response.status(404).json({ error: 'not_found' });
          return;
      }
    },
  ];

  // A field name the contract does not know is not a card field at all, so it
  // answers `404` before the body is looked at — under the same protection as an
  // ordinary write, so an unauthenticated caller learns nothing from the path.
  router.post(
    '/:projectId/fields/:field',
    (request, response, next) => {
      const field = request.params.field;
      if (!TEXT_FIELDS.has(field)) {
        mutation(request, response, () => {
          session(request, response, () => {
            request.resume();
            response.status(404).json({ error: 'not_found' });
          });
        });
        return;
      }
      next();
    },
    ...writeRoute((body, params) =>
      readFieldCommand(params['field'] as TextProjectField, body),
    ),
  );

  router.post(
    '/:projectId/status',
    ...writeRoute((body) => readStatusCommand(body)),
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
        // A path this router cannot even decode is malformed input from the
        // client, not an application fault. The failure happens while the router
        // matches the route, before the route's own guards run, so they are
        // applied here in the same order as on a real write: mutation headers,
        // then the session.
        if (error instanceof URIError) {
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
