import type { Server } from 'node:http';
import { createApp } from './app.js';
import { OwnerRepository } from './auth/sessions.js';
import { loadConfig } from './config.js';
import { openDatabase, type SqliteDatabase } from './db/database.js';
import {
  prepareMigrations,
  resolveMigrationsDirectory,
  runMigrations,
} from './db/migrations.js';
import { ProjectRepository } from './projects/repository.js';
import { ProjectHistoryRepository } from './projects/history-repository.js';
import { ProjectStepRepository } from './projects/step-repository.js';
import { createMcpApp, type McpApp } from './mcp/app.js';
import { createHelperRouter } from './mcp/helper-routes.js';
import { OwnerApprovalRepository } from './mcp/approvals.js';
import { DirectoryBindingRepository } from './mcp/bindings.js';
import { BindingChallengeRepository } from './mcp/challenges.js';
import { McpDeviceRepository } from './mcp/devices.js';
import { McpClientTokenRepository } from './mcp/tokens.js';

interface RunningServer {
  readonly server: Server;
  readonly database: SqliteDatabase;
  readonly mcp: McpApp | undefined;
}

/**
 * Opens the configured SQLite database, applies pending migrations, and only
 * then starts listening. Any failure before `listen` leaves no readiness signal.
 */
function startServer(): RunningServer {
  const config = loadConfig();

  // Resolved and verified first: an incomplete build must fail before any
  // database file is created or opened.
  const migrations = prepareMigrations(resolveMigrationsDirectory());

  const database = openDatabase(config.databasePath);
  try {
    const applied = runMigrations(database, migrations);
    if (applied.length > 0) {
      console.info(`[project-manager] applied migrations: ${applied.join(', ')}`);
    }
  } catch (error) {
    database.close();
    throw error;
  }

  const owners = new OwnerRepository(database);
  const projects = new ProjectRepository(database);
  const steps = new ProjectStepRepository(database);
  const history = new ProjectHistoryRepository(database);
  const tokens = new McpClientTokenRepository(database);
  // Every device and binding is the application of an owner approval.
  const approvals = new OwnerApprovalRepository(database);
  const devices = new McpDeviceRepository(database, approvals);
  const bindings = new DirectoryBindingRepository(database, approvals);
  const challenges = new BindingChallengeRepository(database);
  const helper = config.mcpEnabled
    ? createHelperRouter({
        projects,
        tokens,
        approvals,
        devices,
        bindings,
        challenges,
        port: config.port,
        publicOrigin: config.publicOrigin,
      })
    : undefined;
  const mcp = config.mcpEnabled
    ? createMcpApp({
        projects,
        tokens,
        devices,
        bindings,
        challenges,
        history,
        steps,
        database,
        port: config.port,
        publicOrigin: config.publicOrigin,
      })
    : undefined;
  const server = createApp({
    owners,
    projects,
    steps,
    history,
    mcp,
    ...(helper !== undefined && { helper }),
    port: config.port,
    publicOrigin: config.publicOrigin,
  }).listen(
    config.port,
    config.host,
  );

  server.on('error', (error) => {
    database.close();
    fail(error);
  });

  server.on('listening', () => {
    console.info(
      `[project-manager] listening on http://${config.host}:${config.port} (database: ${config.databasePath})`,
    );
  });

  return { server, database, mcp };
}

let shuttingDown = false;

/**
 * Releases MCP sessions, the port and the SQLite connection. A second signal is
 * ignored so an interrupted shutdown cannot leave the process half-closed.
 *
 * MCP sessions close first: an open SSE exchange would otherwise keep the HTTP
 * server from finishing its close.
 */
function shutdown(
  signal: NodeJS.Signals,
  server: Server,
  database: SqliteDatabase,
  mcp: McpApp | undefined,
): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;

  console.info(`[project-manager] received ${signal}, shutting down.`);

  void mcp?.close().catch((error: unknown) => {
    console.error('[project-manager] failed to close MCP sessions cleanly.', error);
    process.exitCode = 1;
  });

  server.close((closeError) => {
    try {
      if (database.open) {
        database.close();
      }
    } catch (error) {
      console.error('[project-manager] failed to close the database cleanly.', error);
      process.exitCode = 1;
    }

    if (closeError !== undefined) {
      console.error('[project-manager] failed to close the server cleanly.', closeError);
      process.exitCode = 1;
    }
  });
  server.closeIdleConnections();
}

function fail(error: unknown): never {
  console.error('[project-manager] startup failed.', error);
  process.exit(1);
}

try {
  const { server, database, mcp } = startServer();

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      shutdown(signal, server, database, mcp);
    });
  }
} catch (error) {
  fail(error);
}
