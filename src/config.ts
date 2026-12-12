import { dirname, isAbsolute, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Project root derived from this module location.
 *
 * The module lives in `<root>/src` in source form and in `<root>/dist` after a
 * build, so one level up is the repository root in both cases.
 */
export const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** Loopback address only: the local server never binds a public interface. */
export const LOCAL_HOST = '127.0.0.1' as const;

export const DEFAULT_PORT = 3100;

export const DEFAULT_DATABASE_RELATIVE_PATH = '.local-data/dev/project-manager.sqlite';

export interface AppConfig {
  readonly host: typeof LOCAL_HOST;
  readonly port: number;
  readonly databasePath: string;
}

const PORT_PATTERN = /^\d+$/;

/**
 * Resolves `PM_PORT`. An unset variable keeps the default; anything set but not
 * an integer in 1-65535 stops startup instead of silently falling back.
 */
export function parsePort(rawValue: string | undefined): number {
  if (rawValue === undefined) {
    return DEFAULT_PORT;
  }

  const value = rawValue.trim();
  if (!PORT_PATTERN.test(value)) {
    throw new Error(`PM_PORT must be an integer between 1 and 65535, received "${rawValue}".`);
  }

  const port = Number(value);
  if (port < 1 || port > 65535) {
    throw new Error(`PM_PORT must be an integer between 1 and 65535, received "${rawValue}".`);
  }

  return port;
}

/**
 * Resolves `PM_DB_PATH`. The development default lives under the project root;
 * an explicitly set variable must be an absolute path and never falls back to
 * the default database.
 */
export function resolveDatabasePath(rawValue: string | undefined, root: string = projectRoot): string {
  if (rawValue === undefined) {
    return resolve(root, DEFAULT_DATABASE_RELATIVE_PATH);
  }

  const value = rawValue.trim();
  if (value.length === 0) {
    throw new Error('PM_DB_PATH is set but empty; use an absolute path or leave it unset.');
  }

  if (!isAbsolute(value)) {
    throw new Error(`PM_DB_PATH must be an absolute path, received "${rawValue}".`);
  }

  return normalize(value);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, root: string = projectRoot): AppConfig {
  return {
    host: LOCAL_HOST,
    port: parsePort(env.PM_PORT),
    databasePath: resolveDatabasePath(env.PM_DB_PATH, root),
  };
}
