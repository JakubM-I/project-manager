import express from 'express';
import { createSessionRouter } from './auth/routes.js';
import type { OwnerRepository } from './auth/sessions.js';
import { createProjectRouter } from './projects/routes.js';
import type { ProjectRepository } from './projects/repository.js';

/** Readiness payload: a fixed status, no database path or project data. */
export const READINESS_PAYLOAD = { status: 'ok' } as const;

export interface CreateAppOptions {
  /** The owner account and session store, mounted under `/api/session`. */
  readonly owners: OwnerRepository;
  /** The project records, mounted under `/api/projects`. */
  readonly projects: ProjectRepository;
  /** The port the process actually listens on, used by the Host and Origin rules. */
  readonly port: number;
  /** Clock override for deterministic checks. */
  readonly now?: () => number;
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
      ...(options.now !== undefined && { now: options.now }),
    }),
  );

  app.use(
    '/api/projects',
    createProjectRouter({
      projects: options.projects,
      owners: options.owners,
      port: options.port,
      ...(options.now !== undefined && { now: options.now }),
    }),
  );

  // The internal API stays JSON for anything it does not serve, so a caller never
  // receives an HTML error page from a route it did not match.
  app.use('/api', (_request, response) => {
    response.status(404).json({ error: 'not_found' });
  });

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
