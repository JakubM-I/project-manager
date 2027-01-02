import { pathToFileURL } from 'node:url';
import { OwnerRepository } from './auth/sessions.js';
import { spendMissingAccountWork, verifyPassword } from './auth/password.js';
import { resolveDatabasePath } from './config.js';
import { openDatabase, type SqliteDatabase } from './db/database.js';
import { prepareMigrations, resolveMigrationsDirectory, runMigrations } from './db/migrations.js';
import { OwnerApprovalRepository, type OwnerApproval } from './mcp/approvals.js';
import { DirectoryBindingRepository } from './mcp/bindings.js';
import { McpDeviceRepository } from './mcp/devices.js';
import { approveAndApply, type ApproveApplyOutcome } from './mcp/owner-effect.js';
import { McpClientTokenRepository } from './mcp/tokens.js';
import { readPasswordFromStdin } from './owner-init.js';

/**
 * The server-side administrative command for device requests.
 *
 * It runs on the machine that holds the database. It lists the requests a
 * helper submitted, and `approve` checks the owner password before it applies
 * that one request. Registration and binding are separate requests. This
 * command never sees a private key, a local path or the helper's client token.
 *
 * Usage:
 *
 *   npm run mcp:device:admin -- pending
 *   npm run mcp:device:admin -- approve <approvalId>
 *   npm run mcp:device:admin -- decline <approvalId>
 *   npm run mcp:device:admin -- list
 *   npm run mcp:device:admin -- revoke <deviceId>
 */

export const MCP_DEVICE_ADMIN_USAGE = [
  'Usage:',
  '  npm run mcp:device:admin -- pending',
  '  npm run mcp:device:admin -- approve <approvalId>   (owner password on stdin)',
  '  npm run mcp:device:admin -- decline <approvalId>',
  '  npm run mcp:device:admin -- list',
  '  npm run mcp:device:admin -- revoke <deviceId>',
].join('\n');

export type McpDeviceAdminCommand =
  | { readonly kind: 'pending' }
  | { readonly kind: 'approve'; readonly approvalId: string }
  | { readonly kind: 'decline'; readonly approvalId: string }
  | { readonly kind: 'list' }
  | { readonly kind: 'revoke'; readonly deviceId: string };

const IDENTIFIER_MAX_CHARACTERS = 1024;
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

function readIdentifier(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || CONTROL_CHARACTER.test(trimmed) || [...trimmed].length > IDENTIFIER_MAX_CHARACTERS) {
    return undefined;
  }
  return trimmed;
}

/** Reads one administrative command line. */
export function readDeviceAdminCommand(argv: readonly string[]): McpDeviceAdminCommand | undefined {
  const [operation, ...rest] = argv;
  switch (operation) {
    case 'pending':
      return rest.length === 0 ? { kind: 'pending' } : undefined;
    case 'approve': {
      const approvalId = readIdentifier(rest.length === 1 ? rest[0] : undefined);
      return approvalId === undefined ? undefined : { kind: 'approve', approvalId };
    }
    case 'decline': {
      const approvalId = readIdentifier(rest.length === 1 ? rest[0] : undefined);
      return approvalId === undefined ? undefined : { kind: 'decline', approvalId };
    }
    case 'list':
      return rest.length === 0 ? { kind: 'list' } : undefined;
    case 'revoke': {
      const deviceId = readIdentifier(rest.length === 1 ? rest[0] : undefined);
      return deviceId === undefined ? undefined : { kind: 'revoke', deviceId };
    }
    default:
      return undefined;
  }
}

export interface RunDeviceAdminOptions {
  readonly databasePath: string;
  readonly readOwnerPassword?: () => Promise<string>;
  readonly now?: () => number;
  readonly stdout?: (message: string) => void;
}

export type DeviceAdminOutcome =
  | { readonly result: 'ok' }
  | { readonly result: 'unknown_device' }
  | { readonly result: 'unknown_project' }
  | { readonly result: 'unknown_approval' }
  | { readonly result: 'refused'; readonly reason: string }
  | { readonly result: 'usage' };

function refuse(reason: string): DeviceAdminOutcome {
  return { result: 'refused', reason };
}

function approvalAnswer(approval: OwnerApproval, clientName: string | null): Record<string, unknown> {
  return {
    approvalId: approval.id,
    operation: approval.operation,
    summary: approval.summary,
    fingerprint: approval.fingerprint,
    clientName,
    createdAt: approval.createdAt,
    expiresAt: approval.expiresAt,
    decision: approval.decision,
  };
}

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

/**
 * Runs one administrative command against the server database.
 *
 * `approve` is the only command that reads the owner password, and it applies
 * the decision and its effect together. A wrong password changes nothing.
 */
export async function runDeviceAdminCommand(
  command: McpDeviceAdminCommand,
  options: RunDeviceAdminOptions,
): Promise<DeviceAdminOutcome> {
  const now = options.now ?? Date.now;
  const stdout = options.stdout ?? ((message: string) => {
    console.log(message);
  });
  const print = (value: unknown): void => {
    stdout(JSON.stringify(value, null, 2));
  };

  const database = openCommandDatabase(options.databasePath);
  try {
    const approvals = new OwnerApprovalRepository(database);
    const devices = new McpDeviceRepository(database, approvals);
    const bindings = new DirectoryBindingRepository(database, approvals);
    const tokens = new McpClientTokenRepository(database);

    const named = (approval: OwnerApproval): Record<string, unknown> =>
      approvalAnswer(approval, tokens.find(approval.tokenId)?.clientName ?? null);

    switch (command.kind) {
      case 'pending': {
        print({ result: 'listed', pending: approvals.listPending(now()).map(named) });
        return { result: 'ok' };
      }
      case 'list': {
        print({ result: 'listed', devices: devices.list() });
        return { result: 'ok' };
      }
      case 'decline': {
        const approval = approvals.find(command.approvalId);
        if (approval === undefined) {
          return { result: 'unknown_approval' };
        }
        const decided = approvals.decide({
          approvalId: command.approvalId,
          decision: 'declined',
          expectedFingerprint: approval.fingerprint,
          nowMs: now(),
        });
        if (decided.result !== 'declined') {
          return refuse(`the request could not be declined: ${decided.result}.`);
        }
        print({ result: 'declined', ...named(decided.approval) });
        return { result: 'ok' };
      }
      case 'revoke': {
        const outcome = devices.revoke(command.deviceId, now());
        if (outcome.result === 'not_found') {
          return { result: 'unknown_device' };
        }
        print({ result: outcome.result, device: outcome.device });
        return { result: 'ok' };
      }
      case 'approve': {
        const approval = approvals.find(command.approvalId);
        if (approval === undefined) {
          return { result: 'unknown_approval' };
        }
        if (options.readOwnerPassword === undefined) {
          return refuse('approving a request requires the owner password on standard input.');
        }
        let password: string;
        try {
          password = await options.readOwnerPassword();
        } catch {
          return refuse('the owner password could not be read.');
        }
        const account = new OwnerRepository(database).findAccount();
        if (account === undefined) {
          return refuse('this installation has no owner account; create it with `npm run owner:init` first.');
        }
        if (!(await verifyPassword(password, account))) {
          // The same work is spent for a missing account, so a wrong password and
          // a missing account cannot be told apart by timing.
          await spendMissingAccountWork(password);
          return refuse('the owner password does not match.');
        }

        const applied = approveAndApply({
          database,
          approvals,
          devices,
          bindings,
          approvalId: command.approvalId,
          nowMs: now(),
        });
        return printApplied(applied, print);
      }
      default:
        return { result: 'usage' };
    }
  } finally {
    database.close();
  }
}

function printApplied(
  applied: ApproveApplyOutcome,
  print: (value: unknown) => void,
): DeviceAdminOutcome {
  switch (applied.result) {
    case 'registered':
      print({
        result: 'registered',
        approvalId: applied.approval.id,
        deviceId: applied.device.id,
        label: applied.device.label,
        algorithm: applied.device.algorithm,
        publicKey: applied.device.publicKey,
        registeredAt: applied.device.registeredAt,
      });
      return { result: 'ok' };
    case 'bound':
      print({
        result: 'bound',
        approvalId: applied.approval.id,
        projectId: applied.binding.projectId,
        bindingId: applied.binding.id,
        deviceId: applied.binding.deviceId,
      });
      return { result: 'ok' };
    case 'not_found':
      return { result: 'unknown_approval' };
    case 'unknown_project':
      return { result: 'unknown_project' };
    case 'already_decided':
      return refuse(`the request is already ${applied.approval.decision ?? 'decided'}.`);
    case 'expired':
      return refuse('the request has expired; submit it again.');
    case 'content_changed':
      return refuse('the request content no longer matches what was submitted.');
    case 'not_applied':
      return refuse(`the request was not applied: ${applied.reason}.`);
    case 'refused':
      // The decision is on record and the effect was refused; the helper reads
      // the same refusal from the request status and writes no local state.
      print({
        result: 'refused',
        approvalId: applied.approval.id,
        reason: applied.reason,
        decision: applied.approval.decision,
      });
      return refuse(
        applied.reason === 'device_revoked'
          ? 'the device was revoked before this request was approved; no binding was created.'
          : 'the device named in this request is no longer registered; no binding was created.',
      );
  }
}

async function main(): Promise<void> {
  const command = readDeviceAdminCommand(process.argv.slice(2));
  if (command === undefined) {
    console.error(MCP_DEVICE_ADMIN_USAGE);
    process.exitCode = 1;
    return;
  }

  let outcome: DeviceAdminOutcome;
  try {
    outcome = await runDeviceAdminCommand(command, {
      databasePath: resolveDatabasePath(process.env.PM_DB_PATH),
      ...(command.kind === 'approve' && { readOwnerPassword: () => readPasswordFromStdin() }),
    });
  } catch (error) {
    console.error(`[project-manager] mcp:device:admin failed: ${(error as Error).message}`);
    process.exitCode = 1;
    return;
  }

  switch (outcome.result) {
    case 'ok':
      return;
    case 'unknown_device':
      console.error('[project-manager] mcp:device:admin refused: no device has that id.');
      process.exitCode = 1;
      return;
    case 'unknown_project':
      console.error('[project-manager] mcp:device:admin refused: no project has that id.');
      process.exitCode = 1;
      return;
    case 'unknown_approval':
      console.error('[project-manager] mcp:device:admin refused: no request has that id.');
      process.exitCode = 1;
      return;
    case 'refused':
      console.error(`[project-manager] mcp:device:admin refused: ${outcome.reason}`);
      process.exitCode = 1;
      return;
    case 'usage':
      console.error(MCP_DEVICE_ADMIN_USAGE);
      process.exitCode = 1;
      return;
  }
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) {
  await main();
}
