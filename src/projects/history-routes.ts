import express from 'express';
import { guardHost, guardMutation, readOwner, requireOwnerSession } from '../auth/guard.js';
import type { OwnerRepository } from '../auth/sessions.js';
import type { HistoryActor, HistoryAuthor } from './history.js';
import type {
  HistoryCommandOutcome,
  HistoryDeletionOutcome,
  ProjectHistoryRepository,
} from './history-repository.js';
import {
  fingerprintAddHistoryEntry,
  fingerprintCorrectHistoryEntry,
  fingerprintDeleteHistoryEntry,
  readAddHistoryCommand,
  readCorrectHistoryCommand,
  readDeleteHistoryCommand,
  readEntryId,
} from './history-request.js';
import type { ProjectRepository } from './repository.js';
// The header that carries one command's key is defined once, by the create route.
import { IDEMPOTENCY_KEY_HEADER } from './routes.js';

/**
 * The history routes: one protected read of the history and three writes — an
 * append, a correction of one entry and a deletion of one entry, on a project
 * whose id and entry id travel in the path.
 *
 * They are a module of their own so the create, list, read, field, card and step
 * routes stay as they are. Every route answers `no-store` and runs the host check
 * before anything else; a write additionally requires the application `Origin` and
 * request header before the body is parsed and an owner session before an entry is
 * stored, which is the same protection the field and step routes use.
 */

/** Body limit for one history command. */
export const HISTORY_COMMAND_BODY_LIMIT = '128kb';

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

/** Reads one route parameter as a single non-empty string. */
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

export interface ProjectHistoryRoutesOptions {
  readonly projects: ProjectRepository;
  readonly history: ProjectHistoryRepository;
  readonly owners: OwnerRepository;
  readonly port: number;
  readonly publicOrigin?: string;
  readonly now?: () => number;
}

export function createProjectHistoryRouter(options: ProjectHistoryRoutesOptions): express.Router {
  const now = options.now ?? Date.now;
  const session = requireOwnerSession({ repository: options.owners, now });
  const mutation = guardMutation(options);
  const router = express.Router();

  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.use(guardHost(options));

  /**
   * The author one panel command is recorded with.
   *
   * The identity and the source come from the authenticated session and from this
   * module alone, never from the request body, so the panel can never record
   * itself as an agent. The type is `owner` because this transport serves the
   * owner's session; the agent variant belongs to the MCP transport of M-004.
   */
  const actorOf = (ownerId: string): HistoryActor => {
    const author: HistoryAuthor = { type: 'owner', id: ownerId, name: null };
    return { ...author, source: 'panel' };
  };

  /**
   * Answers one history command with the recorded effect and the current card.
   *
   * Success and a replay both answer `200`. The two parts are kept apart on
   * purpose: `effect` is the entry the command recorded when it ran, so a replay
   * after a lost answer hands back exactly what the first answer gave; `currentCard`
   * is a fresh read of the project, which may already carry a newer correction from
   * another session. Neither is presented as the other.
   */
  const answer = (
    response: express.Response,
    outcome: HistoryCommandOutcome | HistoryDeletionOutcome,
    projectId: string,
  ): void => {
    switch (outcome.result) {
      case 'applied':
      case 'replayed': {
        const currentCard = options.projects.findCard(projectId);
        if (currentCard === undefined) {
          response.status(404).json({ error: 'not_found' });
          return;
        }
        response
          .status(200)
          .json({ result: outcome.result, effect: outcome.effect, currentCard });
        return;
      }
      case 'version_conflict':
        // The answer names the expected version and the server's current entry, so
        // the panel compares both without inventing anything.
        response.status(409).json({
          error: 'version_conflict',
          expectedVersion: outcome.expectedVersion,
          current: outcome.current,
        });
        return;
      case 'idempotency_conflict':
        response.status(409).json({ error: 'idempotency_conflict' });
        return;
      case 'entry_not_found':
        response.status(404).json({ error: 'entry_not_found' });
        return;
      case 'not_found':
        response.status(404).json({ error: 'not_found' });
        return;
    }
  };

  /**
   * The shared tail of the two writes: an absent body or a non-JSON body is
   * refused before parsing, then the body is parsed, the command is validated,
   * the owner is read and the domain operation runs in one transaction.
   */
  const writeRoute = (
    readCommand: (body: unknown, params: express.Request['params']) => ((
      ownerId: string,
      key: string,
      projectId: string,
    ) => HistoryCommandOutcome | HistoryDeletionOutcome) | undefined,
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
    express.json({ limit: HISTORY_COMMAND_BODY_LIMIT, type: ['application/json'] }),
    (request, response) => {
      const idempotencyKey = readIdempotencyKey(request);
      const run = readCommand(request.body, request.params);
      if (idempotencyKey === undefined || run === undefined) {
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

      answer(response, run(owner.session.ownerId, idempotencyKey, projectId), projectId);
    },
  ];

  // The history read carries the corrected entry together with its newest
  // correction, so one read opens the list without a second call per entry.
  router.get('/:projectId/history', session, (request, response) => {
    const projectId = readParam(request.params, 'projectId');
    if (projectId === undefined) {
      response.status(400).json(BODY_FAILURE_RESPONSES[400].body);
      return;
    }
    if (!options.history.hasProject(projectId)) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    response.status(200).json({ entries: options.history.listEntries(projectId) });
  });

  // Appending an entry needs no expected version: an append cannot contradict a
  // newer correction, and the answer states the entry version it produced.
  router.post(
    '/:projectId/history',
    ...writeRoute((body, params) => {
      const command = readAddHistoryCommand(body);
      const projectId = readParam(params, 'projectId');
      if (command === undefined || projectId === undefined) {
        return undefined;
      }
      return (ownerId, key, id) =>
        options.history.addEntry(
          ownerId,
          key,
          fingerprintAddHistoryEntry(id, command),
          id,
          command,
          actorOf(ownerId),
          now(),
        );
    }),
  );

  // A correction names the entry and the version the editor was read from, so a
  // stale draft is answered with the server's entry instead of overwriting it.
  router.post(
    '/:projectId/history/:entryId/correct',
    ...writeRoute((body, params) => {
      const command = readCorrectHistoryCommand(body);
      const projectId = readParam(params, 'projectId');
      const entryId = readEntryId(params['entryId']);
      if (command === undefined || projectId === undefined || entryId === undefined) {
        return undefined;
      }
      return (ownerId, key, id) =>
        options.history.correctEntry(
          ownerId,
          key,
          fingerprintCorrectHistoryEntry(id, entryId, command),
          id,
          entryId,
          command,
          actorOf(ownerId),
          now(),
        );
    }),
  );

  // Deletion names the entry and the version the confirmation was shown from, so
  // a stale confirmation is answered with the server's entry instead of deleting
  // a newer correction. The owner session is required; an agent bearer is not
  // enough.
  router.post(
    '/:projectId/history/:entryId/delete',
    ...writeRoute((body, params) => {
      const command = readDeleteHistoryCommand(body);
      const projectId = readParam(params, 'projectId');
      const entryId = readEntryId(params['entryId']);
      if (command === undefined || projectId === undefined || entryId === undefined) {
        return undefined;
      }
      return (ownerId, key, id) =>
        options.history.deleteEntry(
          ownerId,
          key,
          fingerprintDeleteHistoryEntry(id, entryId, command),
          id,
          entryId,
          command,
          now(),
        );
    }),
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
          const refuse = (): void => {
            session(request, response, () => {
              request.resume();
              response.status(400).json(BODY_FAILURE_RESPONSES[400].body);
            });
          };

          if (request.method === 'GET' || request.method === 'HEAD') {
            refuse();
          } else {
            mutation(request, response, refuse);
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
