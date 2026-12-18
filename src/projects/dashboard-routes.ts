import express from 'express';
import { guardHost, requireOwnerSession } from '../auth/guard.js';
import type { OwnerRepository } from '../auth/sessions.js';
import type { ProjectRepository } from './repository.js';

/**
 * The dashboard read, as a module of its own so the create, list, read, field,
 * step, history and card routes stay exactly as they are.
 *
 * It answers `no-store` and runs the host check and the owner session before any
 * project data is read, which is the same protection the list route uses. The
 * address sits beside `/api/projects` rather than under it, so no project id can
 * ever be shadowed by this read.
 */

/**
 * How many distinct projects "Ostatnia aktywność" shows, matching the activity
 * list of the approved dashboard mock-up.
 */
export const DASHBOARD_ACTIVITY_LIMIT = 5;

export interface ProjectDashboardRoutesOptions {
  readonly projects: ProjectRepository;
  readonly owners: OwnerRepository;
  readonly port: number;
  readonly publicOrigin?: string;
  readonly now?: () => number;
}

export function createProjectDashboardRouter(options: ProjectDashboardRoutesOptions): express.Router {
  const now = options.now ?? Date.now;
  const session = requireOwnerSession({ repository: options.owners, now });
  const host = guardHost(options);
  const router = express.Router();

  /**
   * The protection every summary read shares, applied per route so an address
   * this module does not serve keeps the answer of the router that owns it.
   */
  const guard = (_request: express.Request, response: express.Response, next: express.NextFunction): void => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  };

  // The S-001 projection. Everything the dashboard needs travels in one answer:
  // the registry size, the active projects with their last change and the newest
  // distinct changes, so the panel never reads a card per project.
  router.get('/', guard, host, session, (_request, response) => {
    response.status(200).json(options.projects.readDashboard(DASHBOARD_ACTIVITY_LIMIT));
  });

  return router;
}
