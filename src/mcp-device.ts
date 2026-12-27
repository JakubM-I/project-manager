import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { pathToFileURL } from 'node:url';
import { ATTESTATION_PURPOSES, ATTESTATION_TTL_MS, encodeAttestation } from './mcp/attestation.js';
import { signBindingRequest } from './mcp/binding-signature.js';
import { createRemoteHelperClient, type HelperCall, type HelperClient } from './mcp/helper-client.js';
import type { HelperApproval } from './mcp/helper-api.js';
import { readDeviceLabel } from './mcp/devices.js';
import {
  canonicalDirectoryPath,
  clearPendingBinding,
  clearPendingRegistration,
  deviceKeyPairMatches,
  directoryIdentity,
  forgetLocalDevice,
  generateDeviceKeyPair,
  inspectDirectory,
  inspectMarkerFile,
  LOCAL_FORMAT_VERSION,
  LOCAL_STATE_DIRECTORY_VARIABLE,
  MARKER_FORMAT_VERSION_CURRENT,
  markerBytesDigest,
  markerIsSymlink,
  markerProofOf,
  privateKeyBuffer,
  readLocalDevice,
  readLocalRegistry,
  readMarker,
  readPendingBinding,
  readPendingRegistration,
  readRemoteAccess,
  readRemoteOrigin,
  readRemoteToken,
  resolveLocalStateDirectory,
  writeLocalDevice,
  writeLocalRegistry,
  writeMarker,
  writePendingBinding,
  writePendingRegistration,
  writeRemoteAccess,
  type LocalBindingRecord,
  type LocalDevice,
  type MarkerProof,
  type PendingBinding,
  type PendingRegistration,
} from './mcp/local-state.js';
import { cardUrlMatchesOrigin, readProjectCardUrl } from './mcp/project-url.js';

/**
 * The local helper for one owner machine.
 *
 * It holds the private key, the pending requests, the directory registry and
 * the marker. It never opens the server database. Registration and binding are
 * requests sent over HTTPS with the client token; the helper writes the local
 * registry and the marker only after the server reports that the owner approved
 * that request. `attest` signs the directory the process was started in.
 *
 * The server address and the client token live in the state directory, outside
 * the repository, with owner-only permissions. The token can be read from
 * standard input, so configuring a machine does not put the secret into the
 * shell history or the process arguments.
 *
 * Usage:
 *
 *   node --use-system-ca dist/mcp-device.js configure --origin https://host
 *   node dist/mcp-device.js request-register --label "<device label>"
 *   node dist/mcp-device.js request-bind --project <projectId> --directory "<path>"
 *   node dist/mcp-device.js complete
 *   node dist/mcp-device.js status --directory "<path>"
 *   node dist/mcp-device.js attest --challenge <nonce>
 *   node dist/mcp-device.js abandon --registration|--binding
 *   node dist/mcp-device.js re-register
 *
 * Run `attest` with the working directory set to the conversation directory.
 * This command does not read `INIT_CWD`: `npm run` would point it at the
 * package, which is not the directory the agent is in.
 *
 * A server that uses a private CA (the Zima test instance) is trusted through
 * Node's own system-CA switch, `node --use-system-ca`. Verification is never
 * turned off.
 */

export const MCP_DEVICE_COMMAND_USAGE = [
  'Usage:',
  '  node --use-system-ca dist/mcp-device.js configure --origin https://<host> [--token-stdin]',
  '  node dist/mcp-device.js request-register --label "<device label>"',
  '  node dist/mcp-device.js request-bind --project <projectId> --directory "<path>"',
  '  node dist/mcp-device.js complete',
  '  node dist/mcp-device.js status --directory "<path>"',
  '  node dist/mcp-device.js attest --challenge <nonce>   (working directory is the conversation directory)',
  '  node dist/mcp-device.js abandon --registration|--binding',
  '  node dist/mcp-device.js re-register',
].join('\n');

/** The operations the local helper performs. */
export type McpDeviceCommand =
  | {
      readonly kind: 'configure';
      readonly origin: string;
      /** A token given directly; absent when it is read from stdin or kept. */
      readonly token: string | undefined;
      /** Whether `configure` must read the token from standard input. */
      readonly readTokenFromStdin?: boolean;
    }
  | { readonly kind: 'request-register'; readonly label: string }
  | { readonly kind: 'request-bind'; readonly projectId: string; readonly directory: string }
  | { readonly kind: 'complete' }
  | { readonly kind: 'status'; readonly directory: string }
  | { readonly kind: 'attest'; readonly challenge: string }
  /** Drops one waiting local request whose effect cannot be stored any more. */
  | { readonly kind: 'abandon'; readonly operation: 'registration' | 'binding' }
  /** Forgets a revoked device locally so a new registration can be requested. */
  | { readonly kind: 're-register' };

const IDENTIFIER_MAX_CHARACTERS = 1024;
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

function readFlags(rest: readonly string[], allowed: readonly string[]): Record<string, string> | undefined {
  const values: Record<string, string> = {};
  for (let index = 0; index < rest.length; index += 2) {
    const flag = rest[index];
    const value = rest[index + 1];
    if (flag === undefined || value === undefined || !allowed.includes(flag)) {
      return undefined;
    }
    if (values[flag] !== undefined) {
      return undefined;
    }
    values[flag] = value;
  }
  return values;
}

/**
 * Reads one identifier exactly as it was given.
 *
 * The project id is opaque: the value travels from the command line through the
 * request, the signature and the approval to the registry and the read. Nothing
 * is trimmed or case-folded, because either would name a different project for a
 * legacy id that itself carries spaces. Only a value that cannot be an
 * identifier at all is refused.
 */
function readIdentifier(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (raw.trim().length === 0 || CONTROL_CHARACTER.test(raw) || [...raw].length > IDENTIFIER_MAX_CHARACTERS) {
    return undefined;
  }
  return raw;
}

/** Reads one filesystem path argument exactly as given, after a blank check. */
function readPathArgument(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim().length === 0) {
    return undefined;
  }
  return raw;
}

/**
 * Reads the `configure` arguments.
 *
 * `--origin` always takes a value. The token is either `--token <value>` (kept
 * for scripted use) or the value-free `--token-stdin`, which reads it from
 * standard input so it never lands in the shell history. The two token forms are
 * mutually exclusive.
 */
function readConfigureArguments(
  rest: readonly string[],
): { readonly origin: string; readonly token: string | undefined; readonly tokenFromStdin: boolean } | undefined {
  let origin: string | undefined;
  let token: string | undefined;
  let tokenFromStdin = false;
  for (let index = 0; index < rest.length; index += 1) {
    const flag = rest[index];
    if (flag === '--token-stdin') {
      if (tokenFromStdin || token !== undefined) {
        return undefined;
      }
      tokenFromStdin = true;
      continue;
    }
    const value = rest[index + 1];
    if (flag === '--origin' && origin === undefined && value !== undefined) {
      origin = value;
      index += 1;
      continue;
    }
    if (flag === '--token' && token === undefined && value !== undefined) {
      token = value;
      index += 1;
      continue;
    }
    return undefined;
  }
  return origin === undefined ? undefined : { origin, token, tokenFromStdin };
}

/** Resolves a directory argument against the process working directory. */
export function resolveDirectoryArgument(directory: string, launchDirectory: string): string {
  return isAbsolute(directory) ? directory : resolve(launchDirectory, directory);
}

/** Reads one local command line. */
export function readDeviceCommand(argv: readonly string[]): McpDeviceCommand | undefined {
  const [operation, ...rest] = argv;
  if (operation === undefined) {
    return undefined;
  }

  switch (operation) {
    case 'configure': {
      const read = readConfigureArguments(rest);
      if (read === undefined) {
        return undefined;
      }
      const readOrigin = readRemoteOrigin(read.origin);
      if (readOrigin === undefined) {
        return undefined;
      }
      if (read.token !== undefined) {
        const readToken = readRemoteToken(read.token);
        return readToken === undefined ? undefined : { kind: 'configure', origin: readOrigin, token: readToken };
      }
      if (read.tokenFromStdin) {
        return { kind: 'configure', origin: readOrigin, token: undefined, readTokenFromStdin: true };
      }
      return { kind: 'configure', origin: readOrigin, token: undefined };
    }
    case 'request-register': {
      const flags = readFlags(rest, ['--label']);
      const label = flags?.['--label'];
      if (label === undefined) {
        return undefined;
      }
      const read = readDeviceLabel(label);
      return read === undefined ? undefined : { kind: 'request-register', label: read };
    }
    case 'request-bind': {
      const flags = readFlags(rest, ['--project', '--directory']);
      const projectId = readIdentifier(flags?.['--project']);
      const directory = readPathArgument(flags?.['--directory']);
      if (projectId === undefined || directory === undefined) {
        return undefined;
      }
      return { kind: 'request-bind', projectId, directory };
    }
    case 'complete': {
      return rest.length === 0 ? { kind: 'complete' } : undefined;
    }
    case 'status': {
      const flags = readFlags(rest, ['--directory']);
      const directory = readPathArgument(flags?.['--directory']);
      return directory === undefined ? undefined : { kind: 'status', directory };
    }
    case 'attest': {
      const flags = readFlags(rest, ['--challenge']);
      const challenge = readIdentifier(flags?.['--challenge']);
      return challenge === undefined ? undefined : { kind: 'attest', challenge };
    }
    case 'abandon': {
      if (rest.length !== 1) {
        return undefined;
      }
      if (rest[0] === '--registration') {
        return { kind: 'abandon', operation: 'registration' };
      }
      if (rest[0] === '--binding') {
        return { kind: 'abandon', operation: 'binding' };
      }
      return undefined;
    }
    case 're-register': {
      return rest.length === 0 ? { kind: 're-register' } : undefined;
    }
    default:
      return undefined;
  }
}

export interface RunDeviceCommandOptions {
  readonly stateDirectory: string;
  /**
   * The process working directory.
   *
   * `attest` uses only this value. A caller that omits it gets `process.cwd()`.
   * `INIT_CWD` is not consulted.
   */
  readonly launchDirectory?: string;
  /** Supplies the HTTPS client. Absent means the client stored by `configure`. */
  readonly client?: HelperClient;
  readonly now?: () => number;
  readonly stdout?: (message: string) => void;
  /** Supplies a fresh request key. Tests pin it; the command defaults to a UUID. */
  readonly requestKey?: () => string;
  /**
   * Reads the token for `configure --token-stdin`.
   *
   * It defaults to a hidden read of one line from standard input. Tests supply
   * their own value, so no test depends on a terminal.
   */
  readonly readToken?: () => Promise<string>;
}

export type DeviceCommandOutcome =
  | { readonly result: 'ok' }
  | { readonly result: 'unknown_project' }
  | { readonly result: 'unknown_challenge' }
  | { readonly result: 'refused'; readonly reason: string }
  | { readonly result: 'usage' };

function refuse(reason: string): DeviceCommandOutcome {
  return { result: 'refused', reason };
}

function approvalAnswer(approval: HelperApproval): Record<string, unknown> {
  return {
    approvalId: approval.approvalId,
    operation: approval.operation,
    summary: approval.summary,
    fingerprint: approval.fingerprint,
    createdAt: approval.createdAt,
    expiresAt: approval.expiresAt,
    decision: approval.decision,
  };
}

function callFailed(call: Extract<HelperCall<unknown>, { ok: false }>): DeviceCommandOutcome {
  if (call.status === 0 || call.error === 'unavailable') {
    return refuse('the server could not be reached; run the same command again to finish this request.');
  }
  if (call.status === 404 && call.reason === 'project') {
    return { result: 'unknown_project' };
  }
  if (call.status === 404 && (call.reason === undefined || call.reason === 'device')) {
    return call.reason === 'device'
      ? refuse('the server has no active device with that id.')
      : refuse('the server has no such request for this client.');
  }
  if (call.reason === 'device_revoked') {
    return refuse('the device has been revoked on the server.');
  }
  if (call.reason === 'signature') {
    return refuse('the server rejected the directory signature.');
  }
  if (call.error === 'conflict') {
    return refuse('this request key was already used for different content; request it again.');
  }
  return refuse(`the server refused the request (${call.error}${call.reason === undefined ? '' : `: ${call.reason}`}).`);
}

/**
 * Runs one local command and writes its JSON answer.
 *
 * Network commands send no path, no private key and no password. Local files
 * change only after a status read says the owner approved the same request.
 */
export async function runDeviceCommand(
  command: McpDeviceCommand,
  options: RunDeviceCommandOptions,
): Promise<DeviceCommandOutcome> {
  const now = options.now ?? Date.now;
  const stdout = options.stdout ?? ((message: string) => {
    console.log(message);
  });
  const print = (value: unknown): void => {
    stdout(JSON.stringify(value, null, 2));
  };
  const launchDirectory = options.launchDirectory ?? process.cwd();
  const nextRequestKey = options.requestKey ?? randomUUID;

  if (command.kind === 'configure') {
    let token = command.token;
    if (token === undefined && command.readTokenFromStdin === true) {
      const read = options.readToken ?? readSecretFromStdin;
      let presented: string;
      try {
        presented = await read();
      } catch {
        return refuse('the client token could not be read from standard input.');
      }
      const readToken = readRemoteToken(presented);
      if (readToken === undefined) {
        return refuse('the value read from standard input is not a usable client token.');
      }
      token = readToken;
    }
    if (token === undefined) {
      // Keeping the token already stored lets an owner change only the origin.
      const existing = readRemoteAccess(options.stateDirectory);
      if (existing === undefined) {
        return refuse('configure needs the client token: pass --token-stdin and pipe the value, or --token.');
      }
      token = existing.token;
    }
    writeRemoteAccess(options.stateDirectory, { origin: command.origin, token });
    // The answer names the destination only; the token is never echoed.
    print({ result: 'configured', origin: command.origin });
    return { result: 'ok' };
  }

  if (command.kind === 'abandon') {
    const pending =
      command.operation === 'registration'
        ? readPendingRegistration(options.stateDirectory)
        : readPendingBinding(options.stateDirectory);
    if (pending === undefined) {
      print({ result: 'nothing_waiting', operation: command.operation });
      return { result: 'ok' };
    }
    if (command.operation === 'registration') {
      clearPendingRegistration(options.stateDirectory);
    } else {
      clearPendingBinding(options.stateDirectory);
    }
    // The pending file holds the request key, the local path and, for a
    // registration, a private key. Dropping it only forgets a request that was
    // never applied; the server rows and any active binding are untouched.
    print({
      result: 'abandoned',
      operation: command.operation,
      approvalId: pending.approvalId,
      detail:
        'the local request was dropped; no device, binding or marker was changed. Submit a new request for the directory you actually have.',
    });
    return { result: 'ok' };
  }

  if (command.kind === 're-register') {
    const device = readLocalDevice(options.stateDirectory);
    if (device === undefined) {
      return refuse('this machine has no stored device; request a registration instead.');
    }
    const client = options.client ?? clientFromState(options.stateDirectory);
    if (client === undefined) {
      return refuse('this machine has no server address; run configure with the https origin and the client token.');
    }
    const state = await client.readDevice(device.deviceId);
    if (!state.ok) {
      if (state.status === 404) {
        return refuse(
          'the server has no record of this device for the configured client token. Check that the token is the one that registered it; the local key is kept.',
        );
      }
      // A network failure is not a revocation: the local key stays usable.
      return callFailed(state);
    }
    if (state.value.device === null || state.value.device.revokedAt === null) {
      return refuse('the server still has this device active; re-registering it would discard a working key.');
    }
    // The server confirmed the revocation, so the old key can never verify
    // again. Forgetting it locally is the explicit step that allows a fresh
    // registration; nothing else is moved or reactivated.
    forgetLocalDevice(options.stateDirectory);
    const waitingBinding = readPendingBinding(options.stateDirectory);
    print({
      result: 'forgotten',
      deviceId: device.deviceId,
      ...(waitingBinding !== undefined && {
        pendingBinding:
          'a bind request for the old device is still waiting locally; it can never be stored. Run `node dist/mcp-device.js abandon --binding` before binding a directory again.',
      }),
      detail:
        'the revoked device and its key were removed from this machine. Run request-register for a new key and wait for the owner to approve it.',
    });
    return { result: 'ok' };
  }

  if (command.kind === 'status') {
    const inspection = inspectDirectory(
      resolveDirectoryArgument(command.directory, launchDirectory),
      options.stateDirectory,
    );
    print({
      result: 'inspected',
      state: inspection.state,
      projectId: inspection.record?.projectId ?? inspection.marker?.projectId ?? null,
      bindingId: inspection.record?.bindingId ?? null,
      deviceId: inspection.device?.deviceId ?? null,
    });
    return { result: 'ok' };
  }

  const client = options.client ?? clientFromState(options.stateDirectory);
  if (client === undefined) {
    return refuse('this machine has no server address; run configure with the https origin and the client token.');
  }

  switch (command.kind) {
    case 'request-register':
      return requestRegistration(command.label, {
        stateDirectory: options.stateDirectory,
        client,
        now,
        print,
        nextRequestKey,
      });
    case 'request-bind':
      return requestBinding(command, {
        stateDirectory: options.stateDirectory,
        launchDirectory,
        client,
        now,
        print,
        nextRequestKey,
      });
    case 'complete':
      return completePending({ stateDirectory: options.stateDirectory, client, now, print });
    case 'attest':
      return attestDirectory(command.challenge, {
        stateDirectory: options.stateDirectory,
        launchDirectory,
        client,
        now,
        print,
      });
    default:
      return { result: 'usage' };
  }
}

function clientFromState(stateDirectory: string): HelperClient | undefined {
  const access = readRemoteAccess(stateDirectory);
  return access === undefined ? undefined : createRemoteHelperClient(access);
}

async function requestRegistration(
  label: string,
  options: {
    readonly stateDirectory: string;
    readonly client: HelperClient;
    readonly now: () => number;
    readonly print: (value: unknown) => void;
    readonly nextRequestKey: () => string;
  },
): Promise<DeviceCommandOutcome> {
  const existing = readLocalDevice(options.stateDirectory);
  if (existing !== undefined && existing.revokedAt === null) {
    return refuse(
      'this state directory already holds a registered device. If the server revoked it, run `node dist/mcp-device.js re-register` first; otherwise keep using it.',
    );
  }

  let pending = readPendingRegistration(options.stateDirectory);
  if (pending !== undefined && pending.label !== label) {
    return refuse('a registration request is already waiting; run complete after the owner decides it.');
  }
  if (pending === undefined) {
    const keys = generateDeviceKeyPair();
    pending = {
      requestKey: options.nextRequestKey(),
      label,
      publicKey: keys.publicKey,
      privateKey: keys.privateKey,
      createdAt: new Date(options.now()).toISOString(),
      approvalId: null,
    };
    writePendingRegistration(options.stateDirectory, pending);
  }

  const submitted = await options.client.submitRegistration({
    requestKey: pending.requestKey,
    label: pending.label,
    publicKey: pending.publicKey,
  });
  if (!submitted.ok) {
    return callFailed(submitted);
  }
  writePendingRegistration(options.stateDirectory, { ...pending, approvalId: submitted.value.approvalId });
  options.print({
    result: 'requested',
    replayed: submitted.replayed,
    ...approvalAnswer(submitted.value),
    next: 'Approve this request on the server, then run `node dist/mcp-device.js complete`. Nothing is stored locally until then.',
  });
  return { result: 'ok' };
}

async function requestBinding(
  command: { readonly projectId: string; readonly directory: string },
  options: {
    readonly stateDirectory: string;
    readonly launchDirectory: string;
    readonly client: HelperClient;
    readonly now: () => number;
    readonly print: (value: unknown) => void;
    readonly nextRequestKey: () => string;
  },
): Promise<DeviceCommandOutcome> {
  const device = readLocalDevice(options.stateDirectory);
  if (device === undefined) {
    return refuse('this machine has no registered device; request and complete a registration first.');
  }
  if (device.revokedAt !== null) {
    return refuse('this machine\'s device has been revoked; register it again before binding.');
  }
  if (!deviceKeyPairMatches(device)) {
    return refuse('the stored device key pair no longer matches.');
  }

  let target: string;
  try {
    target = canonicalDirectoryPath(resolveDirectoryArgument(command.directory, options.launchDirectory));
  } catch {
    return refuse('the directory cannot be read.');
  }

  let pending = readPendingBinding(options.stateDirectory);
  if (pending !== undefined && (pending.projectId !== command.projectId || pending.directory !== target)) {
    return refuse('a bind request is already waiting; run complete after the owner decides it.');
  }
  if (pending === undefined) {
    let identity: string;
    try {
      identity = directoryIdentity(target, device.deviceId);
    } catch {
      return refuse('the directory cannot be read.');
    }
    const markerProof = markerProofOf(target);
    if (markerProof === undefined) {
      return refuse(
        'the marker cannot be read, so this bind cannot start. Repair a symlink or an unreadable file, then request the bind again.',
      );
    }
    pending = {
      requestKey: options.nextRequestKey(),
      projectId: command.projectId,
      directoryId: identity,
      directory: target,
      signature: signBindingRequest(
        { deviceId: device.deviceId, projectId: command.projectId, directoryId: identity },
        privateKeyBuffer(device),
      ),
      createdAt: new Date(options.now()).toISOString(),
      approvalId: null,
      markerProof,
    };
    writePendingBinding(options.stateDirectory, pending);
  }

  const submitted = await options.client.submitBinding({
    requestKey: pending.requestKey,
    deviceId: device.deviceId,
    projectId: pending.projectId,
    directoryId: pending.directoryId,
    signature: pending.signature,
  });
  if (!submitted.ok) {
    return callFailed(submitted);
  }
  writePendingBinding(options.stateDirectory, { ...pending, approvalId: submitted.value.approvalId });
  options.print({
    result: 'requested',
    replayed: submitted.replayed,
    ...approvalAnswer(submitted.value),
    projectId: pending.projectId,
    next: 'Approve this request on the server, then run `node dist/mcp-device.js complete`. Nothing is stored locally until then. If the directory is gone or changed, run `node dist/mcp-device.js abandon --binding` and request it again.',
  });
  return { result: 'ok' };
}

async function completePending(options: {
  readonly stateDirectory: string;
  readonly client: HelperClient;
  readonly now: () => number;
  readonly print: (value: unknown) => void;
}): Promise<DeviceCommandOutcome> {
  const registration = await finishRegistration(options);
  if (!registration.ok) {
    return registration.outcome;
  }
  const binding = await finishBinding(options);
  if (!binding.ok) {
    return binding.outcome;
  }
  options.print({
    result: 'completed',
    registration: registration.detail,
    binding: binding.detail,
  });
  return { result: 'ok' };
}

type FinishStep =
  | { readonly ok: true; readonly detail: Record<string, unknown> }
  | { readonly ok: false; readonly outcome: DeviceCommandOutcome };

function failedStep(outcome: DeviceCommandOutcome): FinishStep {
  return { ok: false, outcome };
}

async function finishRegistration(options: {
  readonly stateDirectory: string;
  readonly client: HelperClient;
  readonly now: () => number;
}): Promise<FinishStep> {
  let pending = readPendingRegistration(options.stateDirectory);
  if (pending === undefined) {
    return { ok: true, detail: { result: 'none' } };
  }
  if (pending.approvalId === null) {
    const submitted = await options.client.submitRegistration({
      requestKey: pending.requestKey,
      label: pending.label,
      publicKey: pending.publicKey,
    });
    if (!submitted.ok) {
      return failedStep(callFailed(submitted));
    }
    pending = { ...pending, approvalId: submitted.value.approvalId };
    writePendingRegistration(options.stateDirectory, pending);
  }
  if (pending.approvalId === null) {
    return failedStep(refuse('the registration request has no server id yet.'));
  }

  const status = await options.client.readRequest(pending.approvalId);
  if (!status.ok) {
    return failedStep(callFailed(status));
  }
  const approval = status.value;
  if (approval.decision === 'declined') {
    clearPendingRegistration(options.stateDirectory);
    return { ok: true, detail: { result: 'declined', approvalId: approval.approvalId } };
  }
  if (approval.effectRefusal !== null) {
    clearPendingRegistration(options.stateDirectory);
    return { ok: true, detail: { result: 'refused', reason: approval.effectRefusal, approvalId: approval.approvalId } };
  }
  if (approval.decision !== 'approved') {
    // Expiry only ends a request the owner has not decided. An approval that
    // already landed can still be stored locally after that window.
    if (Date.parse(approval.expiresAt) <= options.now()) {
      clearPendingRegistration(options.stateDirectory);
      return { ok: true, detail: { result: 'expired', approvalId: approval.approvalId } };
    }
    return { ok: true, detail: { result: 'waiting', approvalId: approval.approvalId } };
  }
  if (approval.device === null) {
    return { ok: true, detail: { result: 'waiting', approvalId: approval.approvalId } };
  }
  if (approval.device.revokedAt !== null) {
    // The owner approved this registration and then revoked the device before
    // it was stored here. Keeping the key would only leave a device that can
    // never attest; a fresh registration is the explicit next step.
    clearPendingRegistration(options.stateDirectory);
    return { ok: true, detail: { result: 'refused', reason: 'device_revoked', approvalId: approval.approvalId } };
  }
  if (approval.device.publicKey !== pending.publicKey || approval.device.label !== pending.label) {
    return failedStep(refuse('the approved device does not match the key waiting on this machine.'));
  }

  const device: LocalDevice = {
    format: LOCAL_FORMAT_VERSION,
    deviceId: approval.device.id,
    label: approval.device.label,
    algorithm: 'ed25519',
    publicKey: approval.device.publicKey,
    privateKey: pending.privateKey,
    registeredAt: approval.device.registeredAt,
    revokedAt: approval.device.revokedAt,
  };
  writeLocalDevice(options.stateDirectory, device);
  clearPendingRegistration(options.stateDirectory);
  return { ok: true, detail: { result: 'registered', deviceId: device.deviceId, label: device.label } };
}

async function finishBinding(options: {
  readonly stateDirectory: string;
  readonly client: HelperClient;
  readonly now: () => number;
}): Promise<FinishStep> {
  const device = readLocalDevice(options.stateDirectory);
  let pending = readPendingBinding(options.stateDirectory);
  if (pending === undefined) {
    return { ok: true, detail: { result: 'none' } };
  }
  if (device === undefined) {
    return failedStep(refuse('this machine has no registered device, so the waiting bind cannot be stored.'));
  }
  if (pending.approvalId === null) {
    const submitted = await options.client.submitBinding({
      requestKey: pending.requestKey,
      deviceId: device.deviceId,
      projectId: pending.projectId,
      directoryId: pending.directoryId,
      signature: pending.signature,
    });
    if (!submitted.ok) {
      return failedStep(callFailed(submitted));
    }
    pending = { ...pending, approvalId: submitted.value.approvalId };
    writePendingBinding(options.stateDirectory, pending);
  }
  if (pending.approvalId === null) {
    return failedStep(refuse('the bind request has no server id yet.'));
  }

  const status = await options.client.readRequest(pending.approvalId);
  if (!status.ok) {
    return failedStep(callFailed(status));
  }
  const approval = status.value;
  if (approval.decision === 'declined') {
    clearPendingBinding(options.stateDirectory);
    return { ok: true, detail: { result: 'declined', approvalId: approval.approvalId } };
  }
  if (approval.effectRefusal !== null) {
    clearPendingBinding(options.stateDirectory);
    return { ok: true, detail: { result: 'refused', reason: approval.effectRefusal, approvalId: approval.approvalId } };
  }
  if (approval.decision !== 'approved') {
    if (Date.parse(approval.expiresAt) <= options.now()) {
      clearPendingBinding(options.stateDirectory);
      return { ok: true, detail: { result: 'expired', approvalId: approval.approvalId } };
    }
    return { ok: true, detail: { result: 'waiting', approvalId: approval.approvalId } };
  }
  if (approval.binding === null) {
    return { ok: true, detail: { result: 'waiting', approvalId: approval.approvalId } };
  }
  if (approval.binding.supersededAt !== null) {
    // A later owner approval already replaced this binding. The request keeps
    // its historical result, but this machine must not write a marker from it.
    clearPendingBinding(options.stateDirectory);
    return { ok: true, detail: { result: 'superseded', approvalId: approval.approvalId } };
  }
  if (
    approval.binding.projectId !== pending.projectId ||
    approval.binding.directoryId !== pending.directoryId ||
    approval.binding.deviceId !== device.deviceId
  ) {
    return failedStep(refuse('the approved binding does not match the directory waiting on this machine.'));
  }

  // A revoke between the server-side approval and this local write must not
  // produce a marker. The device state is read from the server, so a network
  // failure stays a retry while a confirmed revocation ends this request.
  const serverDevice = await options.client.readDevice(device.deviceId);
  if (!serverDevice.ok) {
    if (serverDevice.status === 404) {
      clearPendingBinding(options.stateDirectory);
      return { ok: true, detail: { result: 'refused', reason: 'device_unknown', approvalId: approval.approvalId } };
    }
    return failedStep(callFailed(serverDevice));
  }
  if (serverDevice.value.device === null || serverDevice.value.device.revokedAt !== null) {
    clearPendingBinding(options.stateDirectory);
    return { ok: true, detail: { result: 'refused', reason: 'device_revoked', approvalId: approval.approvalId } };
  }

  let identity: string;
  try {
    identity = directoryIdentity(pending.directory, device.deviceId);
  } catch {
    return failedStep(
      refuse(
        'the directory for this request can no longer be read, so this approval can never be stored here. Run `node dist/mcp-device.js abandon --binding`, then request a bind for the directory you actually have; the owner approves the new request separately.',
      ),
    );
  }
  if (identity !== pending.directoryId) {
    return failedStep(
      refuse(
        'the directory changed after the request, so this approval can never be stored here. Run `node dist/mcp-device.js abandon --binding`, then request a bind for the directory you actually have; the owner approves the new request separately.',
      ),
    );
  }

  const markerReady = prepareApprovedMarker(
    options.stateDirectory,
    pending.directory,
    approval.binding,
    pending.markerProof,
  );
  if (!markerReady.ok) {
    return failedStep(markerReady.outcome);
  }

  try {
    storeBinding(
      options.stateDirectory,
      device.deviceId,
      pending.directory,
      {
        projectId: approval.binding.projectId,
        bindingId: approval.binding.id,
        directoryId: approval.binding.directoryId,
        establishedAt: approval.binding.establishedAt,
      },
      markerReady.marker,
      pending.markerProof,
    );
  } catch (error) {
    return failedStep(
      refuse(
        `the approved marker could not be stored (${(error as Error).message}); run complete again after the file can be written. The directory is not bound.`,
      ),
    );
  }
  clearPendingBinding(options.stateDirectory);
  return {
    ok: true,
    detail: {
      result: 'bound',
      projectId: approval.binding.projectId,
      bindingId: approval.binding.id,
      deviceId: device.deviceId,
    },
  };
}

function markerStillMatchesProof(directory: string, proof: MarkerProof): boolean {
  const current = inspectMarkerFile(directory);
  if (current.status === 'symlink' || current.status === 'unreadable') {
    return false;
  }
  if (proof.state === 'absent') {
    return current.status === 'absent';
  }
  return current.status === 'present' && markerBytesDigest(current.bytes) === proof.sha256;
}

function prepareApprovedMarker(
  stateDirectory: string,
  directory: string,
  binding: NonNullable<HelperApproval['binding']>,
  markerProof: MarkerProof | null,
):
  | {
      readonly ok: true;
      readonly marker: {
        readonly format: typeof MARKER_FORMAT_VERSION_CURRENT;
        readonly projectId: string;
        readonly projectName: string;
        readonly projectUrl: string;
      };
      readonly markerProof: MarkerProof;
    }
  | { readonly ok: false; readonly outcome: DeviceCommandOutcome } {
  if (binding.projectName === undefined || binding.projectUrl === undefined) {
    return {
      ok: false,
      outcome: refuse(
        'the server did not return the card name and address needed to write marker format 2; update the server and run complete again.',
      ),
    };
  }
  if (binding.projectUrl === null) {
    return {
      ok: false,
      outcome: refuse(
        'the approved card has no reversible panel address, so marker format 2 cannot be written; the directory is not bound.',
      ),
    };
  }
  const cardUrl = readProjectCardUrl(binding.projectUrl, binding.projectId);
  if (cardUrl === undefined) {
    return {
      ok: false,
      outcome: refuse('the approved card address does not match the bound project id.'),
    };
  }
  const remote = readRemoteAccess(stateDirectory);
  if (remote !== undefined && !cardUrlMatchesOrigin(cardUrl.projectUrl, remote.origin)) {
    return {
      ok: false,
      outcome: refuse('the approved card address does not match the configured server.'),
    };
  }
  if (markerProof === null) {
    return {
      ok: false,
      outcome: refuse(
        'this waiting bind has no marker snapshot, so the file cannot be replaced blindly. Run `node dist/mcp-device.js abandon --binding`, resolve any directory conflict by hand, and submit a new request.',
      ),
    };
  }
  if (markerIsSymlink(directory)) {
    return { ok: false, outcome: refuse('the marker path is a symlink; the directory is not bound.') };
  }
  if (!markerStillMatchesProof(directory, markerProof)) {
    return {
      ok: false,
      outcome: refuse(
        'the marker changed after the bind was requested; the file was kept and the directory is not bound. Restore the original absence or bytes, or abandon this bind, resolve the conflict by hand and request it again.',
      ),
    };
  }
  const existing = readMarker(directory);
  if (existing.format === 'invalid') {
    return { ok: false, outcome: refuse('the existing marker is damaged; it was not overwritten.') };
  }
  const registryRecord = (() => {
    const device = readLocalDevice(stateDirectory);
    if (device === undefined) {
      return undefined;
    }
    return readLocalRegistry(stateDirectory, device.deviceId).directories[canonicalDirectoryPath(directory)];
  })();
  if (
    existing.format === 'valid' &&
    registryRecord !== undefined &&
    existing.marker.projectId !== registryRecord.projectId
  ) {
    return {
      ok: false,
      outcome: refuse(
        'the marker and the registered binding of this directory disagree; resolve the conflict by hand before completing the bind.',
      ),
    };
  }
  if (registryRecord !== undefined && registryRecord.projectId !== binding.projectId) {
    if (existing.format !== 'valid' || existing.marker.projectId !== registryRecord.projectId) {
      return {
        ok: false,
        outcome: refuse(
          'rebinding this directory requires the current marker id to match the registered binding. Resolve the conflict by hand or submit a new request.',
        ),
      };
    }
  }
  if (existing.format === 'valid' && existing.marker.projectId !== binding.projectId) {
    if (registryRecord === undefined || registryRecord.projectId !== existing.marker.projectId) {
      return {
        ok: false,
        outcome: refuse(
          'a marker for another card cannot be replaced without a matching registered binding. Resolve the conflict by hand.',
        ),
      };
    }
  }
  if (!markerStillMatchesProof(directory, markerProof)) {
    return {
      ok: false,
      outcome: refuse(
        'the marker changed after the bind was requested; the file was kept and the directory is not bound. Restore the original absence or bytes, or abandon this bind, resolve the conflict by hand and request it again.',
      ),
    };
  }
  return {
    ok: true,
    marker: {
      format: MARKER_FORMAT_VERSION_CURRENT,
      projectId: binding.projectId,
      projectName: binding.projectName,
      projectUrl: cardUrl.projectUrl,
    },
    markerProof,
  };
}

function storeBinding(
  stateDirectory: string,
  deviceId: string,
  directory: string,
  record: LocalBindingRecord,
  marker: {
    readonly format: typeof MARKER_FORMAT_VERSION_CURRENT;
    readonly projectId: string;
    readonly projectName: string;
    readonly projectUrl: string;
  },
  markerProof: MarkerProof | null,
): void {
  if (markerProof === null || !markerStillMatchesProof(directory, markerProof)) {
    throw new Error('the marker changed while the bind was being completed');
  }
  writeMarker(directory, marker);
  const registry = readLocalRegistry(stateDirectory, deviceId);
  writeLocalRegistry(stateDirectory, {
    ...registry,
    directories: {
      ...registry.directories,
      [canonicalDirectoryPath(directory)]: record,
    },
  });
}

async function attestDirectory(
  challenge: string,
  options: {
    readonly stateDirectory: string;
    readonly launchDirectory: string;
    readonly client: HelperClient;
    readonly now: () => number;
    readonly print: (value: unknown) => void;
  },
): Promise<DeviceCommandOutcome> {
  const device = readLocalDevice(options.stateDirectory);
  if (device === undefined) {
    return refuse('this machine has no registered device; request and complete a registration first.');
  }
  if (device.revokedAt !== null) {
    return refuse('this machine\'s device has been revoked; register it again before attesting.');
  }
  if (!deviceKeyPairMatches(device)) {
    return refuse('the stored device key pair no longer matches.');
  }

  let inspection;
  try {
    inspection = inspectDirectory(resolve(options.launchDirectory), options.stateDirectory);
  } catch {
    return refuse('the working directory cannot be read, so no binding can be checked.');
  }
  if (inspection.state !== 'bound' || inspection.record === undefined) {
    return refuse(
      `this directory does not hold a verified binding (state: ${inspection.state}); request and complete a bind for the intended project.`,
    );
  }

  const fetched = await options.client.readChallenge(challenge);
  if (!fetched.ok) {
    if (fetched.status === 404) {
      return { result: 'unknown_challenge' };
    }
    return callFailed(fetched);
  }
  const remote = fetched.value;
  if (!ATTESTATION_PURPOSES.includes(remote.purpose as (typeof ATTESTATION_PURPOSES)[number])) {
    return refuse('the challenge names a purpose this build cannot attest.');
  }
  if (Date.parse(remote.expiresAt) <= options.now()) {
    return refuse('the challenge has expired; request a new one.');
  }
  if (remote.consumed) {
    return refuse('the challenge has already been used; request a new one.');
  }
  if (inspection.record.projectId !== remote.projectId) {
    return refuse(
      'this directory is bound to another project than the challenge names; bind it explicitly before attesting.',
    );
  }

  const issuedAt = new Date(options.now()).toISOString();
  const expiresAt = new Date(options.now() + ATTESTATION_TTL_MS).toISOString();
  const credential = encodeAttestation(
    {
      version: 1,
      purpose: remote.purpose as (typeof ATTESTATION_PURPOSES)[number],
      clientTokenId: remote.tokenId,
      deviceId: device.deviceId,
      projectId: inspection.record.projectId,
      bindingId: inspection.record.bindingId,
      directoryId: inspection.record.directoryId,
      challenge,
      issuedAt,
      expiresAt,
    },
    privateKeyBuffer(device),
  );

  options.print({
    result: 'attested',
    projectId: inspection.record.projectId,
    purpose: remote.purpose,
    expiresAt,
    attestation: credential,
  });
  return { result: 'ok' };
}

async function main(): Promise<void> {
  const command = readDeviceCommand(process.argv.slice(2));
  if (command === undefined) {
    console.error(MCP_DEVICE_COMMAND_USAGE);
    process.exitCode = 1;
    return;
  }

  let outcome: DeviceCommandOutcome;
  try {
    const stateDirectory = resolveLocalStateDirectory(process.env[LOCAL_STATE_DIRECTORY_VARIABLE]);
    outcome = await runDeviceCommand(command, {
      stateDirectory,
      launchDirectory: process.cwd(),
      ...(command.kind === 'configure' && command.readTokenFromStdin === true && {
        readToken: () => readSecretFromStdin(),
      }),
    });
  } catch (error) {
    console.error(`[project-manager] mcp:device failed: ${(error as Error).message}`);
    process.exitCode = 1;
    return;
  }

  reportOutcome(outcome);
}

/**
 * Reads one line from standard input without echoing it.
 *
 * It is the `--token-stdin` path. The value is not trimmed beyond the single
 * line terminator, so a token with meaningful characters is stored exactly as
 * presented and rejected by `readRemoteToken` if it is not usable.
 */
async function readSecretFromStdin(): Promise<string> {
  const input = process.stdin;
  const output = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });
  const lines = createInterface({ input, output, terminal: input.isTTY === true });
  try {
    const answer = await new Promise<string>((settle, fail) => {
      let settled = false;
      const finish = (value: string): void => {
        if (!settled) {
          settled = true;
          settle(value);
        }
      };
      lines.once('line', finish);
      lines.once('close', () => finish(''));
      input.once('error', fail);
    });
    return answer;
  } finally {
    lines.close();
  }
}

function reportOutcome(outcome: DeviceCommandOutcome): void {
  switch (outcome.result) {
    case 'ok':
      return;
    case 'unknown_project':
      console.error('[project-manager] mcp:device refused: no project has that id.');
      process.exitCode = 1;
      return;
    case 'unknown_challenge':
      console.error('[project-manager] mcp:device refused: no challenge has that value for this client.');
      process.exitCode = 1;
      return;
    case 'refused':
      console.error(`[project-manager] mcp:device refused: ${outcome.reason}`);
      process.exitCode = 1;
      return;
    case 'usage':
      console.error(MCP_DEVICE_COMMAND_USAGE);
      process.exitCode = 1;
      return;
  }
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) {
  await main();
}
