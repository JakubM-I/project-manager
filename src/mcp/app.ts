import { randomBytes, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import express from 'express';
import {
  createMcpHandler,
  createRequestStateCodec,
  isInitializeRequest,
  isLegacyRequest,
  WebStandardStreamableHTTPServerTransport,
  type AuthInfo,
  type McpServer,
} from '@modelcontextprotocol/server';
import { toWebRequest } from '@modelcontextprotocol/node';
import type { SqliteDatabase } from '../db/database.js';
import type { ProjectHistoryRepository } from '../projects/history-repository.js';
import type { ProjectRepository } from '../projects/repository.js';
import type { ProjectStepRepository } from '../projects/step-repository.js';
import { createMcpGuard, readAuthenticatedClient } from './guard.js';
import { createProjectManagerMcpServer } from './server.js';
import type { DirectoryBindingRepository } from './bindings.js';
import type { BindingChallengeRepository } from './challenges.js';
import type { McpDeviceRepository } from './devices.js';
import type { AuthenticatedMcpClient, McpClientTokenRepository } from './tokens.js';
import { WriteConfirmationRepository, WRITE_CONFIRMATION_TTL_MS } from './write-confirmations.js';
import { CreateConfirmationRepository } from './create-confirmations.js';
import type { PendingDecisionState } from './create-tools.js';

/** Path this endpoint answers on, inside the ordinary application process. */
export const MCP_ENDPOINT_PATH = '/mcp';

/** Body limit for one MCP request, matching the probe's measured traffic. */
const MCP_BODY_LIMIT = '64kb';

/** Headers this application's HTTP server must own rather than copy from the SDK response. */
const HOP_BY_HOP_HEADERS = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade']);

/**
 * One open 2025-era session, bound to the client whose credential opened it.
 *
 * The binding is what keeps a second client's credential from continuing
 * someone else's session: the stored client is compared with the one the guard
 * authenticated on this request, and only the same client continues it. The
 * credential itself is never stored with the session.
 */
interface LegacySession {
  readonly server: McpServer;
  readonly transport: WebStandardStreamableHTTPServerTransport;
  readonly client: AuthenticatedMcpClient;
}

/** Writes one web-standard response, streaming SSE bodies without buffering them. */
async function writeWebResponse(response: Response, target: express.Response): Promise<void> {
  target.status(response.status);
  response.headers.forEach((value, name) => {
    if (!HOP_BY_HOP_HEADERS.has(name.toLowerCase())) {
      target.setHeader(name, value);
    }
  });

  if (response.body === null) {
    target.end();
    return;
  }

  const body = Readable.fromWeb(response.body as unknown as NodeReadableStream);
  target.on('close', () => {
    body.destroy();
  });
  body.on('error', () => {
    target.destroy();
  });
  body.pipe(target);
}

function jsonRpcError(message: string): {
  jsonrpc: '2.0';
  error: { code: number; message: string };
  id: null;
} {
  return { jsonrpc: '2.0', error: { code: -32000, message }, id: null };
}

/**
 * The identity the SDK sees for one authenticated call.
 *
 * It names the stored token row and its client name, never the credential, so
 * a handler or a log can attribute the call without holding a secret.
 */
function authInfoOf(client: AuthenticatedMcpClient): AuthInfo {
  return { token: client.tokenId, clientId: client.tokenId, scopes: [] };
}

export interface McpAppOptions {
  readonly projects: ProjectRepository;
  readonly tokens: McpClientTokenRepository;
  /**
   * Device, binding and challenge registries.
   *
   * Absent in a composition that serves only the card reads, which keeps the
   * MCP transport out of a build or a check that does not need bindings.
   */
  readonly devices?: McpDeviceRepository;
  readonly bindings?: DirectoryBindingRepository;
  readonly challenges?: BindingChallengeRepository;
  readonly history?: ProjectHistoryRepository;
  readonly steps?: ProjectStepRepository;
  readonly database?: SqliteDatabase;
  readonly port: number;
  readonly publicOrigin?: string;
  /** Clock override for deterministic checks. */
  readonly now?: () => number;
}

export interface McpApp {
  readonly router: express.Router;
  /** Closes every legacy session and the modern per-request handler. */
  close(): Promise<void>;
}

/**
 * Builds the read-only MCP endpoint that runs inside the ordinary application.
 *
 * The 2026-07-28 leg is the SDK entry with its per-request envelope. The 2025 leg
 * is a sessionful transport held here, because a 2025 client expects a session id
 * across the calls of one conversation. Both legs serve the same read tools (the
 * two card reads, and the challenge and context pair whenever the binding
 * registries are composed) from the same factory, so the two eras cannot describe
 * a project or a binding differently.
 *
 * Every `/mcp` request passes the Host, Origin and Bearer guard before its body is
 * parsed and before the SDK sees it, and the legacy leg repeats the client check
 * against the session's owner.
 */
export function createMcpApp(options: McpAppOptions): McpApp {
  const writesEnabled =
    options.history !== undefined &&
    options.steps !== undefined &&
    options.database !== undefined &&
    options.devices !== undefined &&
    options.bindings !== undefined &&
    options.challenges !== undefined;
  const confirmations =
    writesEnabled && options.database !== undefined
      ? new WriteConfirmationRepository(options.database)
      : undefined;
  const createConfirmations =
    writesEnabled && options.database !== undefined
      ? new CreateConfirmationRepository(options.database)
      : undefined;
  const requestStateCodec = writesEnabled
    ? createRequestStateCodec<PendingDecisionState>({
        key: randomBytes(32),
        ttlSeconds: Math.ceil(WRITE_CONFIRMATION_TTL_MS / 1000) + 300,
        bind: (ctx) => ctx.http?.authInfo?.clientId ?? '',
      })
    : undefined;
  const dependencies: Parameters<typeof createProjectManagerMcpServer>[0] = {
    projects: options.projects,
    tokens: options.tokens,
    ...(options.devices !== undefined && { devices: options.devices }),
    ...(options.bindings !== undefined && { bindings: options.bindings }),
    ...(options.challenges !== undefined && { challenges: options.challenges }),
    ...(options.history !== undefined && { history: options.history }),
    ...(options.steps !== undefined && { steps: options.steps }),
    ...(options.database !== undefined && { database: options.database }),
    ...(confirmations !== undefined && { confirmations }),
    ...(createConfirmations !== undefined && { createConfirmations }),
    ...(requestStateCodec !== undefined && { requestStateCodec }),
    ...(options.now !== undefined && { now: options.now }),
    port: options.port,
    ...(options.publicOrigin !== undefined && { publicOrigin: options.publicOrigin }),
  };
  const sessions = new Map<string, LegacySession>();

  const modernHandler = createMcpHandler(() => createProjectManagerMcpServer(dependencies), {
    legacy: 'reject',
    onerror: (error) => {
      // The message names the failure only; the credential and request content
      // are never part of it.
      console.error(`[mcp] request failed: ${error.message}`);
    },
  });

  async function createLegacySession(client: AuthenticatedMcpClient): Promise<LegacySession> {
    const server = createProjectManagerMcpServer(dependencies);
    let session: LegacySession | undefined;

    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: () => randomUUID(),
      onsessioninitialized: (sessionId) => {
        if (session !== undefined) {
          sessions.set(sessionId, session);
        }
      },
      onsessionclosed: (sessionId) => {
        sessions.delete(sessionId);
      },
    });

    session = { server, transport, client };
    transport.onclose = () => {
      const sessionId = transport.sessionId;
      if (sessionId !== undefined) {
        sessions.delete(sessionId);
      }
    };

    // Awaited so the initialize request that opens the session is served by an
    // already-connected transport.
    await server.connect(transport);
    return session;
  }

  const router = express.Router();

  router.use((_request, response, next) => {
    // A tool answer describes the registry as it is now, so no intermediary and
    // no client cache may hold it.
    response.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.all(
    '/',
    createMcpGuard(options),
    express.json({ limit: MCP_BODY_LIMIT, type: ['application/json'] }),
    (request, response) => {
      // A disconnect cancels the in-flight exchange so an abandoned call does
      // not keep a session busy after the client is gone.
      const abort = new AbortController();
      response.on('close', () => {
        abort.abort();
      });

      void (async () => {
        const client = readAuthenticatedClient(response);
        if (client === undefined) {
          // The guard above always sets this; a missing client would mean the
          // route was wired without it, and no read may be served to no one.
          response.status(403).json({ error: 'forbidden', reason: 'authorization' });
          return;
        }

        // Body parser output exists only for POST bodies; GET (the SSE channel)
        // and DELETE must stay body-less on the wire.
        const parsedBody = request.method === 'POST' ? request.body : undefined;
        const webRequest = await toWebRequest(request, parsedBody, { signal: abort.signal });
        const legacy = await isLegacyRequest(webRequest, parsedBody);
        const authInfo = authInfoOf(client);

        if (!legacy) {
          const modernResponse = await modernHandler.fetch(webRequest, { authInfo });
          await writeWebResponse(modernResponse, response);
          return;
        }

        const sessionId = request.get('mcp-session-id');
        if (sessionId !== undefined) {
          const session = sessions.get(sessionId);
          // An unknown session and a session another client opened answer the
          // same way, so the endpoint cannot be used to learn whether a session
          // exists or to continue someone else's conversation.
          if (session === undefined || session.client.tokenId !== client.tokenId) {
            response.status(404).json(jsonRpcError('Unknown or expired MCP session.'));
            return;
          }
          const sessionResponse = await session.transport.handleRequest(webRequest, {
            parsedBody,
            authInfo,
          });
          await writeWebResponse(sessionResponse, response);
          return;
        }

        // Only a POST initialize may open a session on this endpoint.
        if (request.method !== 'POST' || !isInitializeRequest(parsedBody)) {
          response.status(400).json(jsonRpcError('Bad Request: an MCP session id is required.'));
          return;
        }

        const session = await createLegacySession(client);
        const initialized = await session.transport.handleRequest(webRequest, {
          parsedBody,
          authInfo,
        });
        await writeWebResponse(initialized, response);
      })().catch((error: unknown) => {
        // The message names the failure only; the credential and request content
        // are never part of it.
        console.error('[mcp] request failed.', (error as Error).message);
        if (!response.headersSent) {
          response.status(500).json(jsonRpcError('Internal MCP error.'));
        } else {
          response.destroy();
        }
      });
    },
  );

  // Anything else under `/mcp` keeps the endpoint's own guard and answers JSON,
  // so an unauthenticated caller learns nothing from a path and a client never
  // receives an HTML error page from the MCP address.
  router.use(
    createMcpGuard(options),
    (_request, response) => {
      response.status(404).json(jsonRpcError('Not Found: the MCP endpoint answers /mcp.'));
    },
  );

  // Body-parser failures stay JSON so the endpoint never answers with HTML.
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
      const parseError = (error as { type?: string }).type === 'entity.parse.failed';
      const tooLarge = (error as { type?: string }).type === 'entity.too.large';
      request.resume();
      response
        .status(parseError ? 400 : tooLarge ? 413 : 500)
        .json(
          parseError
            ? { jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }
            : jsonRpcError(tooLarge ? 'Request body too large.' : 'Internal MCP error.'),
        );
    },
  );

  async function close(): Promise<void> {
    const openSessions = [...sessions.values()];
    sessions.clear();
    for (const session of openSessions) {
      await session.transport.close().catch(() => {});
      await session.server.close().catch(() => {});
    }
    await modernHandler.close();
  }

  return { router, close };
}
