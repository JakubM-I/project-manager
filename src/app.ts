import express from 'express';

/** Readiness payload: a fixed status, no database path or project data. */
export const READINESS_PAYLOAD = { status: 'ok' } as const;

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');

  app.get('/healthz', (_request, response) => {
    response.status(200).json(READINESS_PAYLOAD);
  });

  return app;
}
