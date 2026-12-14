import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

export type SqliteDatabase = Database.Database;

/** Bounded, positive lock wait used by every connection this process opens. */
export const BUSY_TIMEOUT_MS = 5000;

/**
 * Opens a file-backed SQLite database and verifies the connection settings the
 * application depends on. The parent directory is created when missing so a
 * fresh explicit `PM_DB_PATH` can start cleanly.
 *
 * The busy timeout is applied before the journal-mode switch so a concurrent
 * start waits for the bounded interval instead of failing immediately.
 */
export function openDatabase(databasePath: string): SqliteDatabase {
  mkdirSync(dirname(databasePath), { recursive: true });

  const database = new Database(databasePath, { timeout: BUSY_TIMEOUT_MS });

  try {
    database.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
    const busyTimeout = Number(database.pragma('busy_timeout', { simple: true }));
    if (busyTimeout !== BUSY_TIMEOUT_MS) {
      throw new Error(
        `SQLite busy timeout is ${busyTimeout} instead of ${BUSY_TIMEOUT_MS} for "${databasePath}".`,
      );
    }

    const journalMode = String(database.pragma('journal_mode = WAL', { simple: true }));
    if (journalMode.toLowerCase() !== 'wal') {
      throw new Error(
        `SQLite journal mode is "${journalMode}" instead of WAL for "${databasePath}".`,
      );
    }

    database.pragma('foreign_keys = ON');
    const foreignKeys = Number(database.pragma('foreign_keys', { simple: true }));
    if (foreignKeys !== 1) {
      throw new Error(`SQLite foreign keys are disabled for "${databasePath}".`);
    }

    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}
