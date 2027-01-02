import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { isAbsolute, join, normalize, resolve } from 'node:path';
import { projectRoot } from '../config.js';
import { canonicalDirectoryPath, directoryIdentity } from './directory-identity.js';
import { readProjectCardUrl } from './project-url.js';
import { readProjectId, readProjectName } from './read.js';

export { canonicalDirectoryPath, directoryIdentity };

/**
 * The marker a bound directory carries.
 *
 * It holds the format version and the exact project id, and nothing else: no
 * path, no credential and no secret. That is what a copy of the directory should
 * carry — the source project's id, which is exactly what makes the source card
 * readable from a copy.
 *
 * The binding that proves the directory, with its identity and the established
 * time, lives in the local registration instead. The marker therefore names the
 * card the directory reads, and a bind to its own card replaces that one value.
 */
export const MARKER_FILE_NAME = '.project-manager.json';

/** Format 1 remains readable. New helper writes use {@link MARKER_FORMAT_VERSION_CURRENT}. */
export const MARKER_FORMAT_VERSION = 1;

/** The marker format written after an approved bind against a current server. */
export const MARKER_FORMAT_VERSION_CURRENT = 2;

/** The only local device and registry format this build writes or accepts. */
export const LOCAL_FORMAT_VERSION = 1;

/** Environment variable naming the local state directory. */
export const LOCAL_STATE_DIRECTORY_VARIABLE = 'PM_LOCAL_STATE_DIR';

/** Default local state directory, inside the ignored development data folder. */
const DEFAULT_LOCAL_STATE_DIRECTORY = resolve(projectRoot, '.local-data', 'local-state');

export interface DirectoryMarker {
  readonly format: number;
  readonly projectId: string;
  readonly projectName?: string;
  readonly projectUrl?: string;
}

/** One binding this machine established, keyed by its canonical path. */
export interface LocalBindingRecord {
  readonly projectId: string;
  readonly bindingId: string;
  readonly directoryId: string;
  readonly establishedAt: string;
}

/** The device this machine registered, including the private key it keeps. */
export interface LocalDevice {
  readonly format: number;
  readonly deviceId: string;
  readonly label: string;
  readonly algorithm: 'ed25519';
  readonly publicKey: string;
  readonly privateKey: string;
  readonly registeredAt: string;
  readonly revokedAt: string | null;
}

/** The local registry: which directory holds which binding on this device. */
export interface LocalRegistry {
  readonly format: number;
  readonly deviceId: string;
  readonly directories: Record<string, LocalBindingRecord>;
}

/**
 * What a directory looks like to the local tool right now.
 *
 * Every value names the one next step it needs. `bound` can attest. `no_binding`
 * needs an explicit bind. `unregistered_marker` is a copy of a bound directory, or
 * a marker whose registration never landed; `copy_or_moved` is a path whose
 * registration names a directory that is no longer there. `inconsistent` is a
 * marker and a registration that disagree, including after an interrupted write.
 * All of them are resolved by the same explicit bind, and none of them confirms a
 * binding on its own. A missing or revoked device needs registration instead.
 */
export type LocalDirectoryState =
  | 'bound'
  | 'no_binding'
  | 'invalid_marker'
  | 'unregistered_marker'
  | 'copy_or_moved'
  | 'inconsistent'
  | 'device_missing'
  | 'device_revoked';

/** One inspection of a directory on this machine. */
export interface LocalDirectoryInspection {
  readonly state: LocalDirectoryState;
  readonly directory: string;
  readonly marker: DirectoryMarker | undefined;
  readonly record: LocalBindingRecord | undefined;
  readonly device: LocalDevice | undefined;
}

/** The file that holds the helper's server address and client token. */
export const REMOTE_ACCESS_FILE_NAME = 'remote.json';

/**
 * Where the helper reaches the server, and the client token it sends.
 *
 * Both stay in the owner-only state directory. The token is a secret of the
 * same kind as the device's private key: it is written with owner-only
 * permissions and never printed back.
 */
export interface RemoteAccess {
  readonly origin: string;
  readonly token: string;
}

/**
 * Reads one server origin.
 *
 * Only an `https` origin with no user, password, path, query or fragment is a
 * destination. The helper then uses the platform TLS trust store and does not
 * accept a switch that turns verification off.
 */
export function readRemoteOrigin(raw: string): string | undefined {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:') {
    return undefined;
  }
  if (url.username !== '' || url.password !== '') {
    return undefined;
  }
  if (url.search !== '' || url.hash !== '') {
    return undefined;
  }
  if (url.pathname !== '' && url.pathname !== '/') {
    return undefined;
  }
  return url.origin;
}

/** A token the helper may store: non-empty, without spaces or control characters. */
export function readRemoteToken(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 512 || /[\s\u0000-\u001f\u007f]/.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function remoteAccessPath(stateDirectory: string): string {
  return join(stateDirectory, REMOTE_ACCESS_FILE_NAME);
}

/** Reads the stored server address and token, or `undefined` when neither is configured. */
export function readRemoteAccess(stateDirectory: string): RemoteAccess | undefined {
  const raw = readJsonFile(remoteAccessPath(stateDirectory));
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  if (typeof record['origin'] !== 'string' || typeof record['token'] !== 'string') {
    return undefined;
  }
  const origin = readRemoteOrigin(record['origin']);
  const token = readRemoteToken(record['token']);
  if (origin === undefined || token === undefined) {
    return undefined;
  }
  return { origin, token };
}

/** Stores the server address and token where only the owner can read them. */
export function writeRemoteAccess(stateDirectory: string, access: RemoteAccess): void {
  const origin = readRemoteOrigin(access.origin);
  const token = readRemoteToken(access.token);
  if (origin === undefined || token === undefined) {
    throw new Error('the remote access is not a usable https origin and token');
  }
  mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
  chmodSync(stateDirectory, 0o700);
  writeJsonFile(remoteAccessPath(stateDirectory), { origin, token }, { secret: true });
}

/** Resolves the local state directory, which holds keys and the registry. */
export function resolveLocalStateDirectory(rawValue: string | undefined): string {
  if (rawValue === undefined) {
    return DEFAULT_LOCAL_STATE_DIRECTORY;
  }
  const value = rawValue.trim();
  if (value.length === 0) {
    throw new Error(
      `${LOCAL_STATE_DIRECTORY_VARIABLE} is set but empty; use an absolute path or leave it unset.`,
    );
  }
  if (!isAbsolute(value)) {
    throw new Error(`${LOCAL_STATE_DIRECTORY_VARIABLE} must be an absolute path, received "${rawValue}".`);
  }
  return normalize(value);
}

function deviceFilePath(stateDirectory: string): string {
  return join(stateDirectory, 'device.json');
}

function registryFilePath(stateDirectory: string): string {
  return join(stateDirectory, 'directories.json');
}

function pendingDirectory(stateDirectory: string): string {
  return join(stateDirectory, 'pending');
}

/** Writes one JSON file atomically and, for a secret file, owner-only. */
function writeJsonFile(filePath: string, value: unknown, options: { readonly secret?: boolean } = {}): void {
  const temporary = `${filePath}.${process.pid}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  if (options.secret === true) {
    chmodSync(temporary, 0o600);
  }
  renameSync(temporary, filePath);
}

function readJsonFile(filePath: string): unknown {
  if (!existsSync(filePath)) {
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as unknown;
  } catch {
    return undefined;
  }
}

/** Reads the stored device, or `undefined` when this machine has not registered one. */
export function readLocalDevice(stateDirectory: string): LocalDevice | undefined {
  const raw = readJsonFile(deviceFilePath(stateDirectory));
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  if (
    record['format'] !== LOCAL_FORMAT_VERSION ||
    typeof record['deviceId'] !== 'string' ||
    typeof record['label'] !== 'string' ||
    record['algorithm'] !== 'ed25519' ||
    typeof record['publicKey'] !== 'string' ||
    typeof record['privateKey'] !== 'string' ||
    typeof record['registeredAt'] !== 'string' ||
    (record['revokedAt'] !== null && typeof record['revokedAt'] !== 'string')
  ) {
    return undefined;
  }
  return {
    format: LOCAL_FORMAT_VERSION,
    deviceId: record['deviceId'],
    label: record['label'],
    algorithm: 'ed25519',
    publicKey: record['publicKey'],
    privateKey: record['privateKey'],
    registeredAt: record['registeredAt'],
    revokedAt: record['revokedAt'] as string | null,
  };
}

/** Stores the device and its private key in the owner-only state directory. */
export function writeLocalDevice(stateDirectory: string, device: LocalDevice): void {
  mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
  writeJsonFile(deviceFilePath(stateDirectory), device, { secret: true });
}

/**
 * Forgets the stored device and its key.
 *
 * It is the explicit local step after the server has confirmed a revocation, and
 * the only thing it does: the registry and the markers are not rewritten, so an
 * existing binding keeps its record until the owner binds again. A directory
 * whose marker stays behind reports `device_missing`, which is exactly the state
 * a new registration resolves.
 */
export function forgetLocalDevice(stateDirectory: string): void {
  const filePath = deviceFilePath(stateDirectory);
  if (existsSync(filePath)) {
    unlinkSync(filePath);
  }
}

/**
 * One registration that has been asked for and not yet stored locally.
 *
 * The key pair is written here before the helper talks to the server, so a lost
 * response retries the same key and the same request. The approval id is filled
 * in once the server has accepted that request. The private key never leaves
 * this file.
 */
export interface PendingRegistration {
  readonly requestKey: string;
  readonly label: string;
  readonly publicKey: string;
  readonly privateKey: string;
  readonly createdAt: string;
  readonly approvalId: string | null;
}

/**
 * One bind that has been asked for and not yet stored locally.
 *
 * The path stays in this file. The request the server sees is the opaque
 * identity and the signature, which are stored here so a retry sends the same
 * bytes rather than a directory that has since changed. The marker proof is
 * kept here and is never sent to the server.
 */
/** Proof of the marker bytes, or of their absence, captured before request-bind. */
export type MarkerProof =
  | { readonly state: 'absent' }
  | { readonly state: 'present'; readonly sha256: string };

/** One inspection of the marker path that does not follow a symlink. */
export type MarkerFileState =
  | { readonly status: 'absent' }
  | { readonly status: 'symlink' }
  | { readonly status: 'unreadable' }
  | { readonly status: 'present'; readonly bytes: Buffer };

export interface PendingBinding {
  readonly requestKey: string;
  readonly projectId: string;
  readonly directoryId: string;
  readonly directory: string;
  readonly signature: string;
  readonly createdAt: string;
  readonly approvalId: string | null;
  /** `null` marks a waiting request written before the snapshot existed. */
  readonly markerProof: MarkerProof | null;
}

function pendingRegistrationPath(stateDirectory: string): string {
  return join(pendingDirectory(stateDirectory), 'registration.json');
}

function pendingBindingPath(stateDirectory: string): string {
  return join(pendingDirectory(stateDirectory), 'binding.json');
}

function ensurePendingDirectory(stateDirectory: string): void {
  const directory = pendingDirectory(stateDirectory);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
}

/** Stores the one registration that is waiting to be finished locally. */
export function writePendingRegistration(stateDirectory: string, pending: PendingRegistration): void {
  ensurePendingDirectory(stateDirectory);
  writeJsonFile(pendingRegistrationPath(stateDirectory), pending, { secret: true });
}

/** Reads the waiting registration, if this machine has asked for one. */
export function readPendingRegistration(stateDirectory: string): PendingRegistration | undefined {
  const raw = readJsonFile(pendingRegistrationPath(stateDirectory));
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  if (
    typeof record['requestKey'] !== 'string' ||
    typeof record['label'] !== 'string' ||
    typeof record['publicKey'] !== 'string' ||
    typeof record['privateKey'] !== 'string' ||
    typeof record['createdAt'] !== 'string' ||
    (record['approvalId'] !== null && typeof record['approvalId'] !== 'string')
  ) {
    return undefined;
  }
  return {
    requestKey: record['requestKey'],
    label: record['label'],
    publicKey: record['publicKey'],
    privateKey: record['privateKey'],
    createdAt: record['createdAt'],
    approvalId: record['approvalId'] as string | null,
  };
}

/** Drops the waiting registration once it has been stored or abandoned. */
export function clearPendingRegistration(stateDirectory: string): void {
  const filePath = pendingRegistrationPath(stateDirectory);
  if (existsSync(filePath)) {
    unlinkSync(filePath);
  }
}

/** Stores the one bind that is waiting to be finished locally. */
export function writePendingBinding(stateDirectory: string, pending: PendingBinding): void {
  ensurePendingDirectory(stateDirectory);
  writeJsonFile(pendingBindingPath(stateDirectory), pending, { secret: true });
}

/** Reads the waiting bind, if this machine has asked for one. */
export function readPendingBinding(stateDirectory: string): PendingBinding | undefined {
  const raw = readJsonFile(pendingBindingPath(stateDirectory));
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;
  if (
    typeof record['requestKey'] !== 'string' ||
    typeof record['projectId'] !== 'string' ||
    typeof record['directoryId'] !== 'string' ||
    typeof record['directory'] !== 'string' ||
    typeof record['signature'] !== 'string' ||
    typeof record['createdAt'] !== 'string' ||
    (record['approvalId'] !== null && typeof record['approvalId'] !== 'string')
  ) {
    return undefined;
  }
  return {
    requestKey: record['requestKey'],
    projectId: record['projectId'],
    directoryId: record['directoryId'],
    directory: record['directory'],
    signature: record['signature'],
    createdAt: record['createdAt'],
    approvalId: record['approvalId'] as string | null,
    markerProof: readMarkerProof(record['markerProof']),
  };
}

function readMarkerProof(raw: unknown): MarkerProof | null {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  if (record['state'] === 'absent') {
    return { state: 'absent' };
  }
  if (record['state'] === 'present' && typeof record['sha256'] === 'string' && /^[0-9a-f]{64}$/.test(record['sha256'])) {
    return { state: 'present', sha256: record['sha256'] };
  }
  return null;
}

/** SHA-256 of the exact marker bytes, used only in the private pending state. */
export function markerBytesDigest(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Drops the waiting bind once it has been stored or abandoned. */
export function clearPendingBinding(stateDirectory: string): void {
  const filePath = pendingBindingPath(stateDirectory);
  if (existsSync(filePath)) {
    unlinkSync(filePath);
  }
}

/**
 * Generates one Ed25519 key pair.
 *
 * The private key stays in the returned value until the caller stores it in the
 * local state directory. Nothing in this module writes it anywhere else, and no
 * caller prints it.
 */
export function generateDeviceKeyPair(): { readonly publicKey: string; readonly privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64url'),
    privateKey: privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64url'),
  };
}

/** Reads the private key back as the PKCS#8 DER buffer the signer expects. */
export function privateKeyBuffer(device: LocalDevice): Buffer {
  return Buffer.from(device.privateKey, 'base64url');
}

/** Checks that a stored pair still belongs together, so a damaged file is caught early. */
export function deviceKeyPairMatches(device: LocalDevice): boolean {
  try {
    const privateKey = createPrivateKey({
      key: Buffer.from(device.privateKey, 'base64url'),
      format: 'der',
      type: 'pkcs8',
    });
    const publicKey = createPublicKey(privateKey);
    const exported = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    return exported === device.publicKey;
  } catch {
    return false;
  }
}

/** Reads the local registry, or an empty one naming the given device. */
export function readLocalRegistry(stateDirectory: string, deviceId: string): LocalRegistry {
  const raw = readJsonFile(registryFilePath(stateDirectory));
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { format: LOCAL_FORMAT_VERSION, deviceId, directories: {} };
  }
  const record = raw as Record<string, unknown>;
  if (
    record['format'] !== LOCAL_FORMAT_VERSION ||
    record['deviceId'] !== deviceId ||
    record['directories'] === null ||
    typeof record['directories'] !== 'object' ||
    Array.isArray(record['directories'])
  ) {
    return { format: LOCAL_FORMAT_VERSION, deviceId, directories: {} };
  }

  const directories: Record<string, LocalBindingRecord> = {};
  for (const [path, value] of Object.entries(record['directories'] as Record<string, unknown>)) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      continue;
    }
    const binding = value as Record<string, unknown>;
    if (
      typeof binding['projectId'] !== 'string' ||
      typeof binding['bindingId'] !== 'string' ||
      typeof binding['directoryId'] !== 'string' ||
      typeof binding['establishedAt'] !== 'string'
    ) {
      continue;
    }
    directories[path] = {
      projectId: binding['projectId'],
      bindingId: binding['bindingId'],
      directoryId: binding['directoryId'],
      establishedAt: binding['establishedAt'],
    };
  }

  return { format: LOCAL_FORMAT_VERSION, deviceId, directories };
}

/** Stores the local registry, replacing the one on disk atomically. */
export function writeLocalRegistry(stateDirectory: string, registry: LocalRegistry): void {
  mkdirSync(stateDirectory, { recursive: true, mode: 0o700 });
  writeJsonFile(registryFilePath(stateDirectory), registry, { secret: true });
}

function markerPath(directory: string): string {
  return join(directory, MARKER_FILE_NAME);
}

/** Whether the marker path is a symlink. A symlink is never followed. */
export function markerIsSymlink(directory: string): boolean {
  try {
    return lstatSync(markerPath(directory)).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Reads the marker path without following a symlink.
 *
 * Absence, a symlink and a read error stay distinct, so a bind cannot treat a
 * damaged or vanished file as an empty directory.
 */
export function inspectMarkerFile(directory: string): MarkerFileState {
  const filePath = markerPath(directory);
  let stat;
  try {
    stat = lstatSync(filePath);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? { status: 'absent' } : { status: 'unreadable' };
  }
  if (stat.isSymbolicLink()) {
    return { status: 'symlink' };
  }
  if (!stat.isFile()) {
    return { status: 'unreadable' };
  }
  try {
    return { status: 'present', bytes: readFileSync(filePath) };
  } catch {
    return { status: 'unreadable' };
  }
}

/** Snapshot of the marker taken before the first bind request. */
export function markerProofOf(directory: string): MarkerProof | undefined {
  const current = inspectMarkerFile(directory);
  if (current.status === 'absent') {
    return { state: 'absent' };
  }
  if (current.status === 'present') {
    return { state: 'present', sha256: markerBytesDigest(current.bytes) };
  }
  return undefined;
}

function keysMatch(record: Record<string, unknown>, expected: readonly string[]): boolean {
  const keys = Object.keys(record).sort();
  return keys.length === expected.length && keys.every((key, index) => key === expected[index]);
}

/**
 * Reads and validates the marker of one directory.
 *
 * Format 1 accepts exactly `format` and `projectId`. Format 2 also requires
 * `projectName` and `projectUrl`. Extra fields are refused rather than partly
 * read. The address in the file is never opened.
 */
export function readMarker(
  directory: string,
): { readonly format: 'valid'; readonly marker: DirectoryMarker } | { readonly format: 'missing' } | { readonly format: 'invalid' } {
  if (markerIsSymlink(directory)) {
    return { format: 'invalid' };
  }
  const filePath = markerPath(directory);
  if (!existsSync(filePath)) {
    return { format: 'missing' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filePath).toString('utf8')) as unknown;
  } catch {
    return { format: 'invalid' };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { format: 'invalid' };
  }
  const record = parsed as Record<string, unknown>;
  const projectId = readProjectId(record['projectId']);
  if (projectId === undefined) {
    return { format: 'invalid' };
  }

  if (record['format'] === MARKER_FORMAT_VERSION) {
    if (!keysMatch(record, ['format', 'projectId'])) {
      return { format: 'invalid' };
    }
    return {
      format: 'valid',
      marker: {
        format: MARKER_FORMAT_VERSION,
        projectId,
      },
    };
  }

  if (record['format'] === MARKER_FORMAT_VERSION_CURRENT) {
    if (!keysMatch(record, ['format', 'projectId', 'projectName', 'projectUrl'])) {
      return { format: 'invalid' };
    }
    const projectName = readProjectName(record['projectName']);
    const cardUrl =
      typeof record['projectUrl'] === 'string' ? readProjectCardUrl(record['projectUrl'], projectId) : undefined;
    if (projectName === undefined || cardUrl === undefined) {
      return { format: 'invalid' };
    }
    return {
      format: 'valid',
      marker: {
        format: MARKER_FORMAT_VERSION_CURRENT,
        projectId,
        projectName,
        projectUrl: cardUrl.projectUrl,
      },
    };
  }

  return { format: 'invalid' };
}

/** Writes the marker atomically, so a reader never sees a partial file. */
export function writeMarker(directory: string, marker: DirectoryMarker): void {
  if (markerIsSymlink(directory)) {
    throw new Error('the marker path is a symlink');
  }
  if (marker.format === MARKER_FORMAT_VERSION_CURRENT) {
    if (marker.projectName === undefined || marker.projectUrl === undefined) {
      throw new Error('format 2 requires projectName and projectUrl');
    }
    writeJsonFile(markerPath(directory), {
      format: MARKER_FORMAT_VERSION_CURRENT,
      projectId: marker.projectId,
      projectName: marker.projectName,
      projectUrl: marker.projectUrl,
    });
    return;
  }
  writeJsonFile(markerPath(directory), {
    format: MARKER_FORMAT_VERSION,
    projectId: marker.projectId,
  });
}

/**
 * Inspects one directory against the marker, the local registration and the device.
 *
 * The checks run in the order a failure needs to be explained in: is this machine
 * registered and allowed to sign, does the directory carry a marker, does the
 * marker name the project the registration holds for this path, and is the
 * directory at this path still the one that was registered. A directory that fails
 * one of them still reports everything it found, so the answer names exactly which
 * fact disagreed.
 *
 * Nothing here verifies a binding by itself: the directory identity is recomputed
 * from the device, the canonical path and the file-system identity, so a copy, a
 * moved directory and a path whose registration disappeared all land on a state
 * the owner resolves with an explicit bind.
 */
export function inspectDirectory(directory: string, stateDirectory: string): LocalDirectoryInspection {
  const canonical = canonicalDirectoryPath(directory);
  const device = readLocalDevice(stateDirectory);
  const read = readMarker(canonical);
  const marker = read.format === 'valid' ? read.marker : undefined;
  const record =
    device === undefined
      ? undefined
      : readLocalRegistry(stateDirectory, device.deviceId).directories[canonical];

  const inspection = (state: LocalDirectoryState): LocalDirectoryInspection => ({
    state,
    directory: canonical,
    marker,
    record,
    device,
  });

  if (device === undefined) {
    return inspection('device_missing');
  }
  if (device.revokedAt !== null) {
    return inspection('device_revoked');
  }
  if (read.format === 'invalid') {
    return inspection('invalid_marker');
  }

  // A marker with no registration for this path is a copy of a bound directory, a
  // directory that moved, or a bind whose local write never landed. A registration
  // with no marker is the reverse. Neither confirms anything.
  if (read.format === 'missing') {
    return inspection(record === undefined ? 'no_binding' : 'inconsistent');
  }
  if (record === undefined) {
    return inspection('unregistered_marker');
  }

  // The registration names the directory it was established for. A path that now
  // holds another directory is not that one, and is never taken as its own.
  if (record.directoryId !== directoryIdentity(canonical, device.deviceId)) {
    return inspection('copy_or_moved');
  }
  // The marker is the project the owner may read; a marker naming another project
  // is the disagreement an interrupted or hand-edited bind leaves behind.
  if (record.projectId !== marker?.projectId) {
    return inspection('inconsistent');
  }

  return inspection('bound');
}
