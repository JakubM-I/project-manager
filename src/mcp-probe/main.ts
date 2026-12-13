import { randomBytes } from 'node:crypto';
import type { Server } from 'node:http';
import { createRequestStateCodec } from '@modelcontextprotocol/server';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { createProbeApp, type ProbeApp } from './app.js';
import { loadProbeConfig, type ProbeConfig } from './config.js';
import { ConfirmationStore, type PendingConsentState } from './confirmations.js';
import { ProbeRepository } from './repository.js';

interface RunningProbe {
  readonly server: Server;
  readonly database: SqliteDatabase;
  readonly probeApp: ProbeApp;
  readonly config: ProbeConfig;
}

/**
 * Starts the confirmation probe.
 *
 * Order matters and matches the task contract: configuration (including the
 * bearer token) resolves first, then the probe's own temporary database is
 * opened and its schema created, and only then does the process listen. A
 * missing token therefore stops the process before any file exists.
 */
async function startProbe(): Promise<RunningProbe> {
  const config = loadProbeConfig();

  const database = openDatabase(config.databasePath);
  try {
    const repository = new ProbeRepository(database);
    repository.prepareSchema();

    const confirmations = new ConfirmationStore(config.confirmationTtlMs);
    // A per-process key: the probe serves both rounds of a confirmation from
    // this single process, and the key never leaves it. The codec's own lifetime
    // is longer than the confirmation window on purpose, so a late answer is
    // reported as an expired confirmation instead of a cryptographic failure.
    // The binding ties a state to the authenticated client that received it.
    const requestStateCodec = createRequestStateCodec<PendingConsentState>({
      key: randomBytes(32),
      ttlSeconds: Math.ceil(config.confirmationTtlMs / 1000) + 300,
      bind: (ctx) => ctx.http?.authInfo?.clientId ?? '',
    });

    const probeApp = createProbeApp({ config, repository, confirmations, requestStateCodec });

    const server = await new Promise<Server>((resolve, reject) => {
      const listening = probeApp.app.listen(config.port, config.host, () => {
        resolve(listening);
      });
      listening.once('error', reject);
    });

    return { server, database, probeApp, config };
  } catch (error) {
    database.close();
    throw error;
  }
}

let shuttingDown = false;

/**
 * Releases MCP sessions, the port and the SQLite connection. The temporary
 * directory and its database stay on disk on purpose: Codex reads the marker
 * rows independently and removes the files after collecting evidence.
 */
async function shutdown(signal: NodeJS.Signals, probe: RunningProbe): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  console.info(`[mcp-probe] received ${signal}, shutting down.`);

  // Sessions close first: an open SSE exchange would otherwise keep the HTTP
  // server from finishing its close.
  try {
    await probe.probeApp.close();
  } catch (error) {
    console.error('[mcp-probe] failed to close MCP sessions cleanly.', error);
    process.exitCode = 1;
  }

  try {
    await new Promise<void>((resolve) => {
      probe.server.close(() => {
        resolve();
      });
      // The probe is a throwaway process, so remaining keep-alive sockets are
      // dropped instead of delaying the exit.
      probe.server.closeAllConnections();
    });
  } catch (error) {
    console.error('[mcp-probe] failed to close the server cleanly.', error);
    process.exitCode = 1;
  }

  try {
    if (probe.database.open) {
      probe.database.close();
    }
  } catch (error) {
    console.error('[mcp-probe] failed to close the database cleanly.', error);
    process.exitCode = 1;
  }
}

function fail(error: unknown): never {
  console.error('[mcp-probe] startup failed.', error);
  process.exit(1);
}

try {
  const probe = await startProbe();

  console.info(
    [
      `[mcp-probe] listening on http://${probe.config.host}:${probe.config.port}/mcp`,
      `[mcp-probe] probe database: ${probe.config.databasePath}`,
      `[mcp-probe] confirmation window: ${Math.round(probe.config.confirmationTtlMs / 1000)}s`,
    ].join('\n'),
  );

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      void shutdown(signal, probe);
    });
  }
} catch (error) {
  fail(error);
}
