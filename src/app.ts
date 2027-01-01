import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import express from 'express';
import { createSessionRouter } from './auth/routes.js';
import type { OwnerRepository } from './auth/sessions.js';
import { projectRoot } from './config.js';
import { createProjectFieldRouter } from './projects/field-routes.js';
import { createProjectHistoryRouter } from './projects/history-routes.js';
import type { ProjectHistoryRepository } from './projects/history-repository.js';
import { createProjectRouter } from './projects/routes.js';
import type { ProjectRepository } from './projects/repository.js';
import { createProjectStepRouter } from './projects/step-routes.js';
import type { ProjectStepRepository } from './projects/step-repository.js';
import { createProjectDashboardRouter } from './projects/dashboard-routes.js';
import { createProjectTaskRouter } from './projects/task-routes.js';
import { MCP_ENDPOINT_PATH, type McpApp } from './mcp/app.js';
import { HELPER_MOUNT_PATH } from './mcp/helper-api.js';

/** Readiness payload: a fixed status, no database path or project data. */
export const READINESS_PAYLOAD = { status: 'ok' } as const;

/**
 * Where the panel build lands: `vite.config.ts` writes into `dist/web` next to
 * the compiled server, so one `npm run build` produces both from the same tree.
 */
export const DEFAULT_PANEL_DIRECTORY = resolve(projectRoot, 'dist', 'web');

/** Panel entry file the client routes fall back to. */
const PANEL_INDEX = 'index.html';

export interface CreateAppOptions {
  /** The owner account and session store, mounted under `/api/session`. */
  readonly owners: OwnerRepository;
  /** The project records, mounted under `/api/projects`. */
  readonly projects: ProjectRepository;
  /** The project steps, mounted under `/api/projects/:projectId/steps`. */
  readonly steps: ProjectStepRepository;
  /** The project history, mounted under `/api/projects/:projectId/history`. */
  readonly history: ProjectHistoryRepository;
  /**
   * The read-only MCP endpoint, mounted at `/mcp`.
   *
   * Absent in a composition that serves only the panel, which is what keeps the
   * MCP transport out of a build or a check that does not need it.
   */
  readonly mcp?: McpApp;
  /**
   * The helper's narrow HTTPS entry, mounted at `/mcp/helper`.
   *
   * It uses the same Host, Origin and Bearer rules as MCP. It is mounted before
   * `/mcp` so those paths are not swallowed by the MCP router's own fallback.
   */
  readonly helper?: express.Router;
  /** The port the process actually listens on, used by the Host and Origin rules. */
  readonly port: number;
  readonly publicOrigin?: string;
  /** Clock override for deterministic checks. */
  readonly now?: () => number;
  /** Directory holding the built panel; absent means the panel was not built. */
  readonly panelDirectory?: string;
}

/**
 * Serves the built panel from the same origin as the API.
 *
 * Hashed bundles under `/assets` are immutable; the entry document is always
 * revalidated, so a rebuild is picked up by the next page load. Every panel
 * address answers the entry document too, which is what makes them work when
 * opened directly or refreshed. Other paths keep their previous answer: the API
 * stays JSON, and any other address is a plain `404` rather than the panel.
 *
 * A build without the panel keeps the server running: the panel addresses answer
 * a plain `404` and the API keeps its contract.
 */
function mountPanel(app: express.Express, directory: string): void {
  const indexFile = resolve(directory, PANEL_INDEX);

  app.use(
    '/assets',
    express.static(resolve(directory, 'assets'), {
      index: false,
      fallthrough: true,
      immutable: true,
      maxAge: '1y',
    }),
  );

  app.use(
    express.static(directory, {
      index: false,
      fallthrough: true,
      setHeaders: (response) => {
        response.setHeader('Cache-Control', 'no-cache');
      },
    }),
  );

  const sendPanel = (_request: express.Request, response: express.Response): void => {
    if (!existsSync(indexFile)) {
      response.status(404).type('text/plain').send('The panel has not been built.');
      return;
    }
    response.setHeader('Cache-Control', 'no-cache');
    response.sendFile(indexFile);
  };

  // The documented panel entry addresses; `strict routing` is off, so a trailing
  // slash answers the same document.
  app.get('/', sendPanel);
  app.get('/projects', sendPanel);
  app.get('/tasks', sendPanel);
  app.get('/projects/:projectId', sendPanel);
}

export function createApp(options: CreateAppOptions): express.Express {
  const app = express();
  app.disable('x-powered-by');

  app.get('/healthz', (_request, response) => {
    response.status(200).json(READINESS_PAYLOAD);
  });

  app.use(
    '/api/session',
    createSessionRouter({
      repository: options.owners,
      port: options.port,
      publicOrigin: options.publicOrigin,
      ...(options.now !== undefined && { now: options.now }),
    }),
  );

  app.use(
    '/api/projects',
    createProjectFieldRouter({
      projects: options.projects,
      owners: options.owners,
      port: options.port,
      publicOrigin: options.publicOrigin,
      ...(options.now !== undefined && { now: options.now }),
    }),
  );

  // The step writes live beside the field writes: they share the card read, so a
  // confirmed step change can answer with the same card shape the field routes
  // answer with, and neither router touches the create, list or read contracts.
  app.use(
    '/api/projects',
    createProjectStepRouter({
      projects: options.projects,
      steps: options.steps,
      owners: options.owners,
      port: options.port,
      publicOrigin: options.publicOrigin,
      ...(options.now !== undefined && { now: options.now }),
    }),
  );

  // The history writes sit beside the step and field writes: they answer the same
  // way — the recorded effect plus a fresh card read — and neither router touches
  // the create, list or read contracts.
  app.use(
    '/api/projects',
    createProjectHistoryRouter({
      projects: options.projects,
      history: options.history,
      owners: options.owners,
      port: options.port,
      publicOrigin: options.publicOrigin,
      ...(options.now !== undefined && { now: options.now }),
    }),
  );

  // The dashboard read lives beside `/api/projects` rather than under it, so no
  // project id can ever be shadowed by it and every project address keeps the
  // answer of the route that already owns it.
  app.use(
    '/api/dashboard',
    createProjectDashboardRouter({
      projects: options.projects,
      owners: options.owners,
      port: options.port,
      publicOrigin: options.publicOrigin,
      ...(options.now !== undefined && { now: options.now }),
    }),
  );

  // The tasks read sits beside `/api/projects` for the same reason.
  app.use(
    '/api/tasks',
    createProjectTaskRouter({
      projects: options.projects,
      owners: options.owners,
      port: options.port,
      publicOrigin: options.publicOrigin,
      ...(options.now !== undefined && { now: options.now }),
    }),
  );

  app.use(
    '/api/projects',
    createProjectRouter({
      projects: options.projects,
      owners: options.owners,
      port: options.port,
      publicOrigin: options.publicOrigin,
      ...(options.now !== undefined && { now: options.now }),
    }),
  );

  // The internal API stays JSON for anything it does not serve, so a caller never
  // receives an HTML error page from a route it did not match.
  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'not_found' });
  });

  // The MCP endpoint shares the process, the database and the loopback address
  // with the panel, and owns its own Host, Origin and Bearer rules. It is
  // mounted after the JSON API so no `/api` address changes meaning, and before
  // the panel so a panel address can never answer it.
  if (options.helper !== undefined) {
    app.use(HELPER_MOUNT_PATH, options.helper);
  }

  if (options.mcp !== undefined) {
    app.use(MCP_ENDPOINT_PATH, options.mcp.router);
  }

  mountPanel(app, options.panelDirectory ?? DEFAULT_PANEL_DIRECTORY);

  // The last resort stays generic: no message, path, stack or request content is
  // written to the client, so a failure cannot disclose a password or a token.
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
      console.error('[project-manager] request failed.', (error as Error).message);
      response.status(500).json({ error: 'internal_error' });
    },
  );

  return app;
}
