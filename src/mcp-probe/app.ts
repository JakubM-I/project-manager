import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import express from 'express';
import {
  createMcpHandler,
  isInitializeRequest,
  isLegacyRequest,
  WebStandardStreamableHTTPServerTransport,
  type AuthInfo,
  type McpServer,
  type RequestStateCodec,
} from '@modelcontextprotocol/server';
import { toWebRequest } from '@modelcontextprotocol/node';
import type { ConfirmationStore, PendingConsentState } from './confirmations.js';
import { createProbeGuard } from './guard.js';
import { createProbeServer, PROBE_TOOL_NAME } from './server.js';
import type { ProbeConfig } from './config.js';
import type { ProbeRepository } from './repository.js';

/**
 * The authenticated owner of this probe run. The single bearer token is already
 * verified by the HTTP guard, so the SDK sees a fixed identity instead of the
 * secret itself.
 */
const PROBE_AUTH_INFO: AuthInfo = {
  token: 'probe-session',
  clientId: 'probe-owner',
  scopes: [],
};

interface LegacySession {
  readonly server: McpServer;
  readonly transport: WebStandardStreamableHTTPServerTransport;
}

/** Headers the probe's own HTTP server must own rather than copy from the SDK response. */
const HOP_BY_HOP_HEADERS = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade']);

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

export interface ProbeAppOptions {
  readonly config: ProbeConfig;
  readonly repository: ProbeRepository;
  readonly confirmations: ConfirmationStore;
  readonly requestStateCodec: RequestStateCodec<PendingConsentState>;
}

export interface ProbeApp {
  readonly app: express.Express;
  /** Closes every legacy session and the modern per-request handler. */
  close(): Promise<void>;
}

/**
 * Builds the probe HTTP application: one guarded Streamable HTTP endpoint that
 * serves the probe tool to both protocol eras.
 *
 * The 2026-07-28 leg is the SDK entry with its per-request envelope and
 * multi-round-trip `input_required`. The 2025 leg is a sessionful transport
 * wired here, because only a session keeps the SSE channel that carries
 * `elicitation/create` during a tool call; stateless JSON responses cannot.
 *
 * Every `/mcp` request passes the Host, Origin and Authorization guard before
 * its body is parsed and before the SDK sees it.
 */
export function createProbeApp(options: ProbeAppOptions): ProbeApp {
  const { config } = options;
  const dependencies = {
    repository: options.repository,
    confirmations: options.confirmations,
    requestStateCodec: options.requestStateCodec,
    confirmationTtlMs: config.confirmationTtlMs,
    now: () => Date.now(),
  };

  const sessions = new Map<string, LegacySession>();

  const modernHandler = createMcpHandler(() => createProbeServer(dependencies), {
    legacy: 'reject',
    onerror: (error) => {
      console.error(`[mcp-probe] ${PROBE_TOOL_NAME} request failed: ${error.message}`);
    },
  });

  async function createLegacySession(): Promise<LegacySession> {
    const server = createProbeServer(dependencies);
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

    session = { server, transport };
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

  const app = express();
  app.disable('x-powered-by');

  app.all(
    '/mcp',
    createProbeGuard({ port: config.port, token: config.token }),
    express.json({ limit: '64kb', type: ['application/json'] }),
    (request, response) => {
      // A disconnect cancels the in-flight exchange so an abandoned call does
      // not keep a confirmation alive after the client is gone.
      const abort = new AbortController();
      response.on('close', () => {
        abort.abort();
      });

      void (async () => {
        // Body parser output exists only for POST bodies; GET (the SSE channel)
        // and DELETE must stay body-less on the wire.
        const parsedBody = request.method === 'POST' ? request.body : undefined;
        const webRequest = await toWebRequest(request, parsedBody, { signal: abort.signal });
        const legacy = await isLegacyRequest(webRequest, parsedBody);

        if (!legacy) {
          const modernResponse = await modernHandler.fetch(webRequest, {
            authInfo: PROBE_AUTH_INFO,
          });
          await writeWebResponse(modernResponse, response);
          return;
        }

        const sessionId = request.get('mcp-session-id');
        if (sessionId !== undefined) {
          const session = sessions.get(sessionId);
          if (session === undefined) {
            response.status(404).json(jsonRpcError('Unknown or expired MCP session.'));
            return;
          }
          const sessionResponse = await session.transport.handleRequest(webRequest, {
            parsedBody,
            authInfo: PROBE_AUTH_INFO,
          });
          await writeWebResponse(sessionResponse, response);
          return;
        }

        // Only a POST initialize may open a session on this endpoint.
        if (request.method !== 'POST' || !isInitializeRequest(parsedBody)) {
          response.status(400).json(jsonRpcError('Bad Request: an MCP session id is required.'));
          return;
        }

        const session = await createLegacySession();
        const initialized = await session.transport.handleRequest(webRequest, {
          parsedBody,
          authInfo: PROBE_AUTH_INFO,
        });
        await writeWebResponse(initialized, response);
      })().catch((error: unknown) => {
        // The message names the failure only; the token and request content are
        // never part of it.
        console.error('[mcp-probe] request failed.', (error as Error).message);
        if (!response.headersSent) {
          response.status(500).json(jsonRpcError('Internal probe error.'));
        } else {
          response.destroy();
        }
      });
    },
  );

  // The probe serves no other route.
  app.use((_request, response) => {
    response.status(404).json({ error: 'not_found' });
  });

  // Body-parser failures stay JSON so the probe never answers with HTML.
  app.use(
    (
      error: unknown,
      _request: express.Request,
      response: express.Response,
      next: express.NextFunction,
    ) => {
      if (response.headersSent) {
        next(error);
        return;
      }
      const parseError = (error as { type?: string }).type === 'entity.parse.failed';
      const tooLarge = (error as { type?: string }).type === 'entity.too.large';
      response
        .status(parseError ? 400 : tooLarge ? 413 : 500)
        .json(
          parseError
            ? { jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }
            : jsonRpcError(tooLarge ? 'Request body too large.' : 'Internal probe error.'),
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

  return { app, close };
}
