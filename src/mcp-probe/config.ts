import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LOCAL_HOST, parsePort } from '../config.js';

/**
 * Consent window for one probe marker. The form is sent once, and the pending
 * confirmation stops authorising a write this many milliseconds after it was
 * sent, whatever the client answers later.
 */
export const CONFIRMATION_TTL_MS = 120_000;

/** Relative name of the probe database inside the per-run temporary directory. */
const PROBE_DATABASE_FILE_NAME = 'probe.sqlite';

export interface ProbeConfig {
  readonly host: typeof LOCAL_HOST;
  readonly port: number;
  readonly token: string;
  readonly dataDirectory: string;
  readonly databasePath: string;
  readonly confirmationTtlMs: number;
}

/**
 * Resolves the probe's own configuration.
 *
 * `PM_DB_PATH` is deliberately not read: the probe never opens the application
 * database, even when a value points at an existing file. Every run creates a
 * new private temporary directory and keeps its SQLite file there.
 *
 * A missing or blank `PM_MCP_PROBE_TOKEN` stops the process before it creates
 * the data directory, opens a database or starts listening.
 */
export function loadProbeConfig(env: NodeJS.ProcessEnv = process.env): ProbeConfig {
  const token = (env.PM_MCP_PROBE_TOKEN ?? '').trim();
  if (token.length === 0) {
    throw new Error(
      'PM_MCP_PROBE_TOKEN is required; the MCP probe refuses to start without a bearer token.',
    );
  }

  // Resolved before any directory exists so a bad port leaves no files behind.
  const port = parsePort(env.PM_PORT);
  const dataDirectory = mkdtempSync(join(tmpdir(), 'pm-mcp-probe-'));

  return {
    host: LOCAL_HOST,
    port,
    token,
    dataDirectory,
    databasePath: join(dataDirectory, PROBE_DATABASE_FILE_NAME),
    confirmationTtlMs: CONFIRMATION_TTL_MS,
  };
}
