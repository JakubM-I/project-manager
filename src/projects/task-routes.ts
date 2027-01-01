import express from 'express';
import { guardHost, requireOwnerSession } from '../auth/guard.js';
import type { OwnerRepository } from '../auth/sessions.js';
import type { ProjectRepository } from './repository.js';

/**
 * The tasks read: the steps of every project in one answer.
 *
 * It only reads, and it runs the same host check and owner session as the
 * dashboard before any project data is read. Moving a task is the existing step
 * state command, so this module has no write.
 */

export interface ProjectTaskRoutesOptions {
  readonly projects: ProjectRepository;
  readonly owners: OwnerRepository;
  readonly port: number;
  readonly publicOrigin?: string;
  readonly now?: () => number;
}

export function createProjectTaskRouter(options: ProjectTaskRoutesOptions): express.Router {
  const now = options.now ?? Date.now;
  const session = requireOwnerSession({ repository: options.owners, now });
  const router = express.Router();

  const noStore: express.RequestHandler = (_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  };

  router.get('/', noStore, guardHost(options), session, (_request, response) => {
    response.status(200).json(options.projects.readTasks());
  });

  return router;
}
