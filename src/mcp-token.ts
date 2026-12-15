import { pathToFileURL } from 'node:url';
import { resolveDatabasePath } from './config.js';
import { openDatabase, type SqliteDatabase } from './db/database.js';
import { prepareMigrations, resolveMigrationsDirectory, runMigrations } from './db/migrations.js';
import { McpClientTokenRepository, readClientName } from './mcp/tokens.js';

/**
 * The local administrative command for MCP client tokens.
 *
 * It runs in the installation owner's own process, against the database named by
 * `PM_DB_PATH` (or the development default), and is reachable from nowhere else:
 * no HTTP route and no MCP tool issues, lists or revokes a token. The credential
 * is printed once, by `issue`, and the store keeps only its verifier, so a later
 * `list` cannot recover it.
 *
 * Usage:
 *
 *   npm run mcp:token -- issue --name "Codex"
 *   npm run mcp:token -- list
 *   npm run mcp:token -- revoke <tokenId>
 *
 * Every answer is JSON on standard output so a caller reads fields instead of
 * parsing prose. A failure answers on standard error and sets a non-zero exit
 * code; no answer ever includes a verifier or another token's credential.
 */

export const MCP_TOKEN_COMMAND_USAGE = [
  'Usage:',
  '  npm run mcp:token -- issue --name "<client name>"',
  '  npm run mcp:token -- list',
  '  npm run mcp:token -- revoke <tokenId>',
].join('\n');

/** The three operations the command performs. */
export type McpTokenCommand =
  | { readonly kind: 'issue'; readonly clientName: string }
  | { readonly kind: 'list' }
  | { readonly kind: 'revoke'; readonly tokenId: string };

/** Longest accepted token id, counted in Unicode code points. */
const TOKEN_ID_MAX_CHARACTERS = 200;

/** Characters a token id may not contain. */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/**
 * Reads one command line.
 *
 * `issue` requires exactly one `--name` and nothing else; `list` takes no
 * argument; `revoke` requires exactly one id. Anything else is a usage error
 * rather than a guessed operation, so a mistyped command never changes a token.
 */
export function readTokenCommand(argv: readonly string[]): McpTokenCommand | undefined {
  const [operation, ...rest] = argv;
  if (operation === undefined) {
    return undefined;
  }

  switch (operation) {
    case 'issue': {
      if (rest.length === 0) {
        return undefined;
      }
      let rawName: string | undefined;
      for (let index = 0; index < rest.length; index += 2) {
        const flag = rest[index];
        const value = rest[index + 1];
        if (flag !== '--name' || value === undefined || rawName !== undefined) {
          return undefined;
        }
        rawName = value;
      }
      if (rawName === undefined) {
        return undefined;
      }
      const clientName = readClientName(rawName);
      return clientName === undefined ? undefined : { kind: 'issue', clientName };
    }
    case 'list': {
      return rest.length === 0 ? { kind: 'list' } : undefined;
    }
    case 'revoke': {
      const tokenId = rest.length === 1 ? rest[0] : undefined;
      if (tokenId === undefined || tokenId.length === 0) {
        return undefined;
      }
      if (CONTROL_CHARACTER.test(tokenId) || [...tokenId].length > TOKEN_ID_MAX_CHARACTERS) {
        return undefined;
      }
      return { kind: 'revoke', tokenId };
    }
    default:
      return undefined;
  }
}

/** Opens the database and applies the shipped migrations, as the server does. */
function openCommandDatabase(databasePath: string): SqliteDatabase {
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

export interface RunTokenCommandOptions {
  readonly databasePath: string;
  readonly now?: () => number;
  readonly stdout?: (message: string) => void;
}

export type TokenCommandOutcome =
  | { readonly result: 'ok' }
  | { readonly result: 'not_found' }
  | { readonly result: 'usage' };

/**
 * Runs one parsed command and writes its JSON answer.
 *
 * Only `issue` prints a credential, and only the one it just created; every
 * other answer is metadata. A revoke of an unknown id, and a revoke of an
 * already revoked token, are both reported as such instead of pretending a
 * change happened.
 */
export function runTokenCommand(
  command: McpTokenCommand,
  options: RunTokenCommandOptions,
): TokenCommandOutcome {
  const now = options.now ?? Date.now;
  const stdout = options.stdout ?? ((message: string) => {
    console.log(message);
  });

  const database = openCommandDatabase(options.databasePath);
  try {
    const tokens = new McpClientTokenRepository(database);

    switch (command.kind) {
      case 'issue': {
        const issued = tokens.issue(command.clientName, now());
        stdout(
          JSON.stringify(
            {
              result: 'issued',
              // The one and only time this value is printed; the store keeps a
              // verifier, not the credential.
              token: issued.token,
              id: issued.record.id,
              clientName: issued.record.clientName,
              issuedAt: issued.record.issuedAt,
              revokedAt: issued.record.revokedAt,
            },
            null,
            2,
          ),
        );
        return { result: 'ok' };
      }
      case 'list': {
        stdout(JSON.stringify({ result: 'listed', tokens: tokens.list() }, null, 2));
        return { result: 'ok' };
      }
      case 'revoke': {
        const outcome = tokens.revoke(command.tokenId, now());
        if (outcome.result === 'not_found') {
          return { result: 'not_found' };
        }
        stdout(
          JSON.stringify(
            { result: outcome.result, token: outcome.record },
            null,
            2,
          ),
        );
        return { result: 'ok' };
      }
    }
  } finally {
    database.close();
  }
}

async function main(): Promise<void> {
  const command = readTokenCommand(process.argv.slice(2));
  if (command === undefined) {
    console.error(MCP_TOKEN_COMMAND_USAGE);
    process.exitCode = 1;
    return;
  }

  const databasePath = resolveDatabasePath(process.env.PM_DB_PATH);

  let outcome: TokenCommandOutcome;
  try {
    outcome = runTokenCommand(command, { databasePath });
  } catch (error) {
    // The store's own message is enough to diagnose a bad path or a failed
    // migration; it never contains a credential.
    console.error(`[project-manager] mcp:token failed: ${(error as Error).message}`);
    process.exitCode = 1;
    return;
  }

  if (outcome.result === 'not_found') {
    console.error('[project-manager] mcp:token refused: no token has that id.');
    process.exitCode = 1;
  }
}

// Only the command entry point reads arguments and writes the answer; the
// exported helpers above stay importable without side effects.
const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) {
  await main();
}
