import { pathToFileURL } from 'node:url';
import { resolveDatabasePath } from './config.js';
import { openDatabase, type SqliteDatabase } from './db/database.js';
import {
  prepareMigrations,
  resolveMigrationsDirectory,
  runMigrations,
} from './db/migrations.js';
import { describePasswordProblem, hashPassword, inspectPassword } from './auth/password.js';
import { OwnerRepository } from './auth/sessions.js';

/** Hard cap on the bytes read from standard input. */
const MAX_STDIN_BYTES = 4096;

/** A single trailing `\n` or `\r\n` is a line terminator; everything else is data. */
function stripOneLineTerminator(input: string): string {
  if (input.endsWith('\r\n')) {
    return input.slice(0, -2);
  }
  if (input.endsWith('\n')) {
    return input.slice(0, -1);
  }
  return input;
}

/**
 * Releases the standard-input handle from the event loop when the runtime
 * supports it. Returns whether the handle could be unreferenced.
 */
function unrefIfPossible(stdin: NodeJS.ReadStream): boolean {
  const unref = (stdin as { unref?: () => void }).unref;
  if (typeof unref !== 'function') {
    return false;
  }
  unref.call(stdin);
  return true;
}

/**
 * Reads one line or a single EOF-terminated value from standard input.
 *
 * Nothing else is normalized: spaces, tabs and any other characters are kept as
 * they arrived, so the password that is hashed is exactly the password the owner
 * typed. The read stops at the first line terminator and is capped, so a stray
 * stream of input cannot be read indefinitely.
 */
export async function readPasswordFromStdin(
  stdin: NodeJS.ReadStream = process.stdin,
): Promise<string> {
  // A pipe that already ended (for example an empty redirect) would never emit
  // 'end' again, so the read resolves with whatever is still buffered.
  if (stdin.readableEnded === true) {
    const remaining = stdin.readableLength > 0 ? stdin.read() : null;
    if (remaining === null) {
      return '';
    }
    const buffered = typeof remaining === 'string' ? Buffer.from(remaining, 'utf8') : remaining;
    return stripOneLineTerminator(buffered.toString('utf8'));
  }

  const chunks: Buffer[] = [];
  let size = 0;
  let finished = false;

  return await new Promise<string>((resolve, reject) => {
    const cleanup = (reachedEnd: boolean): void => {
      stdin.off('data', onData);
      stdin.off('end', onEnd);
      stdin.off('error', onError);
      stdin.pause();

      if (reachedEnd || stdin.isTTY === true) {
        // A TTY stays open after Enter and would otherwise keep the process
        // alive until the terminal is closed.
        unrefIfPossible(stdin);
        return;
      }

      // The line was complete before the pipe closed. Unreference it so the
      // remaining bytes cannot hold the event loop, while leaving the pipe open
      // so the writer never sees a broken stream. A stream without `unref`
      // (a regular file) is simply left to end on its own.
      if (!unrefIfPossible(stdin)) {
        stdin.resume();
      }
    };

    const finish = (value: string, reachedEnd: boolean): void => {
      if (finished) {
        return;
      }
      finished = true;
      cleanup(reachedEnd);
      resolve(value);
    };

    const failRead = (error: Error): void => {
      if (finished) {
        return;
      }
      finished = true;
      cleanup(stdin.readableEnded === true);
      reject(error);
    };

    const onData = (chunk: Buffer | string): void => {
      const buffer = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
      const room = MAX_STDIN_BYTES - size;
      if (buffer.length > room) {
        failRead(new Error(`the password input exceeds ${MAX_STDIN_BYTES} bytes`));
        return;
      }

      chunks.push(buffer);
      size += buffer.length;

      const collected = Buffer.concat(chunks, size);
      const newline = collected.indexOf(0x0a);
      if (newline === -1) {
        return;
      }

      // The line terminator itself is not part of the password; the bytes before
      // it are kept exactly, including trailing spaces.
      finish(stripOneLineTerminator(collected.subarray(0, newline + 1).toString('utf8')), false);
    };

    const onEnd = (): void => {
      finish(stripOneLineTerminator(Buffer.concat(chunks, size).toString('utf8')), true);
    };

    const onError = (error: Error): void => {
      failRead(error);
    };

    stdin.on('data', onData);
    stdin.once('end', onEnd);
    stdin.once('error', onError);
  });
}

/** Applies the shipped migrations to one database, including `002`. */
export function prepareOwnerDatabase(databasePath: string): SqliteDatabase {
  const migrations = prepareMigrations(resolveMigrationsDirectory());
  const database = openDatabase(databasePath);
  try {
    runMigrations(database, migrations);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

export interface InitOwnerOptions {
  readonly databasePath: string;
  readonly password: string;
  readonly stdout?: (message: string) => void;
}

export type InitOwnerResult = 'created' | 'already-initialized';

/**
 * Creates the single owner account.
 *
 * An existing account is never overwritten, and the write itself is refused by
 * the schema's singleton index, so a concurrent second run leaves exactly one
 * account. Neither the password nor the derived hash is ever printed.
 */
export async function initOwner(options: InitOwnerOptions): Promise<InitOwnerResult> {
  const stdout = options.stdout ?? ((message: string) => {
    console.info(message);
  });

  const database = prepareOwnerDatabase(options.databasePath);
  try {
    const owners = new OwnerRepository(database);
    if (owners.hasAccount()) {
      return 'already-initialized';
    }

    const stored = await hashPassword(options.password);
    const created = owners.createAccount(stored);
    if (!created) {
      return 'already-initialized';
    }

    stdout(`[project-manager] owner account created in ${options.databasePath}`);
    return 'created';
  } finally {
    database.close();
  }
}

async function main(): Promise<void> {
  const databasePath = resolveDatabasePath(process.env.PM_DB_PATH);

  let password: string;
  try {
    password = await readPasswordFromStdin();
  } catch (error) {
    console.error(`[project-manager] owner:init failed: ${(error as Error).message}`);
    process.exitCode = 1;
    return;
  }

  const problem = inspectPassword(password);
  if (problem !== undefined) {
    // The message describes the rule only; it never includes the password.
    console.error(`[project-manager] owner:init failed: ${describePasswordProblem(problem)}.`);
    process.exitCode = 1;
    return;
  }

  try {
    const result = await initOwner({ databasePath, password });
    if (result === 'already-initialized') {
      console.error('[project-manager] owner:init refused: an owner account already exists.');
      process.exitCode = 1;
    }
  } catch (error) {
    console.error('[project-manager] owner:init failed.', error);
    process.exitCode = 1;
  }
}

// Only the command entry point reads standard input and writes the status; the
// exported helpers above stay importable without side effects.
const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) {
  await main();
}
