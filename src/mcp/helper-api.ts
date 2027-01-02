import { readProjectCardUrl } from './project-url.js';

/**
 * The narrow HTTP surface the local helper uses.
 *
 * Every path sits under the MCP guard. The bodies carry a label, a public key,
 * an opaque directory identity or a signature. They never carry a path, a
 * private key or the owner's password.
 */
export const HELPER_MOUNT_PATH = '/mcp/helper';

export const HELPER_REGISTRATIONS_PATH = '/registrations';
export const HELPER_BINDINGS_PATH = '/bindings';
export const HELPER_REQUESTS_PATH = '/requests';
export const HELPER_CHALLENGES_PATH = '/challenges';
export const HELPER_DEVICES_PATH = '/devices';

/** One device, as the helper may store it after the owner approved the registration. */
export interface HelperDeviceEffect {
  readonly id: string;
  readonly label: string;
  readonly publicKey: string;
  readonly registeredAt: string;
  readonly revokedAt: string | null;
}

/** One binding, as the helper may store it after the owner approved the bind. */
export interface HelperBindingEffect {
  readonly id: string;
  readonly projectId: string;
  readonly deviceId: string;
  readonly directoryId: string;
  readonly establishedAt: string;
  /**
   * Set when a later approval replaced this binding.
   *
   * The helper still reads the historical effect, but a superseded binding can
   * never be stored as the directory's current marker.
   */
  readonly supersededAt: string | null;
  /** Current card name, present only on an active approved binding status read. */
  readonly projectName?: string;
  /** Current card address, or `null` when the id cannot be reversed. */
  readonly projectUrl?: string | null;
}

/** One owner request, whether it is still waiting or already decided. */
export interface HelperApproval {
  readonly approvalId: string;
  readonly operation: 'register_device' | 'bind_directory';
  readonly summary: string;
  readonly fingerprint: string;
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly decision: 'approved' | 'declined' | null;
  /**
   * Why an approved request has no effect to store.
   *
   * A revoke between the request and the owner decision refuses the effect with
   * `device_revoked`; the decision stays on record, but nothing was applied. The
   * helper must not write a marker from such a request.
   */
  readonly effectRefusal: 'device_revoked' | 'device_unknown' | null;
  readonly device: HelperDeviceEffect | null;
  readonly binding: HelperBindingEffect | null;
}

/** The registered device of one client, as the helper reads its own state. */
export interface HelperDeviceState {
  readonly device: HelperDeviceEffect | null;
}

/**
 * One challenge, as the helper reads it before it signs.
 *
 * `tokenId` is the stored client row, not the credential. The helper puts it in
 * the attestation so the server can check that the signature names the client
 * the challenge was issued to.
 */
export interface HelperChallenge {
  readonly tokenId: string;
  readonly projectId: string;
  readonly purpose: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly consumed: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readDevice(value: unknown): HelperDeviceEffect | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (
    typeof value['id'] !== 'string' ||
    typeof value['label'] !== 'string' ||
    typeof value['publicKey'] !== 'string' ||
    typeof value['registeredAt'] !== 'string' ||
    (value['revokedAt'] !== null && typeof value['revokedAt'] !== 'string')
  ) {
    return undefined;
  }
  return {
    id: value['id'],
    label: value['label'],
    publicKey: value['publicKey'],
    registeredAt: value['registeredAt'],
    revokedAt: value['revokedAt'] as string | null,
  };
}

function readBinding(value: unknown): HelperBindingEffect | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  if (
    typeof value['id'] !== 'string' ||
    typeof value['projectId'] !== 'string' ||
    typeof value['deviceId'] !== 'string' ||
    typeof value['directoryId'] !== 'string' ||
    typeof value['establishedAt'] !== 'string' ||
    (value['supersededAt'] !== null && typeof value['supersededAt'] !== 'string')
  ) {
    return undefined;
  }
  const hasName = Object.prototype.hasOwnProperty.call(value, 'projectName');
  const hasUrl = Object.prototype.hasOwnProperty.call(value, 'projectUrl');
  if (hasName !== hasUrl) {
    return undefined;
  }
  const binding: HelperBindingEffect = {
    id: value['id'],
    projectId: value['projectId'],
    deviceId: value['deviceId'],
    directoryId: value['directoryId'],
    establishedAt: value['establishedAt'],
    supersededAt: value['supersededAt'] as string | null,
  };
  if (!hasName) {
    return binding;
  }
  if (typeof value['projectName'] !== 'string' || value['projectName'].trim().length === 0) {
    return undefined;
  }
  if (value['projectUrl'] === null) {
    return { ...binding, projectName: value['projectName'], projectUrl: null };
  }
  if (typeof value['projectUrl'] !== 'string') {
    return undefined;
  }
  const cardUrl = readProjectCardUrl(value['projectUrl'], value['projectId']);
  if (cardUrl === undefined) {
    return undefined;
  }
  return { ...binding, projectName: value['projectName'], projectUrl: cardUrl.projectUrl };
}

/** Reads one approval answer, or `undefined` when the body is not one. */
export function readHelperApproval(body: unknown): HelperApproval | undefined {
  if (!isRecord(body)) {
    return undefined;
  }
  const decision = body['decision'];
  const effectRefusal = body['effectRefusal'];
  if (
    typeof body['approvalId'] !== 'string' ||
    (body['operation'] !== 'register_device' && body['operation'] !== 'bind_directory') ||
    typeof body['summary'] !== 'string' ||
    typeof body['fingerprint'] !== 'string' ||
    typeof body['createdAt'] !== 'string' ||
    typeof body['expiresAt'] !== 'string' ||
    (decision !== null && decision !== 'approved' && decision !== 'declined') ||
    (effectRefusal !== null && effectRefusal !== 'device_revoked' && effectRefusal !== 'device_unknown')
  ) {
    return undefined;
  }
  let device: HelperDeviceEffect | null = null;
  if (body['device'] !== null) {
    const read = readDevice(body['device']);
    if (read === undefined) {
      return undefined;
    }
    device = read;
  }
  let binding: HelperBindingEffect | null = null;
  if (body['binding'] !== null) {
    const read = readBinding(body['binding']);
    if (read === undefined) {
      return undefined;
    }
    binding = read;
  }
  return {
    approvalId: body['approvalId'],
    operation: body['operation'],
    summary: body['summary'],
    fingerprint: body['fingerprint'],
    createdAt: body['createdAt'],
    expiresAt: body['expiresAt'],
    decision,
    effectRefusal,
    device,
    binding,
  };
}

/** Reads the registered device of this client, or `undefined` when the body is not one. */
export function readHelperDeviceState(body: unknown): HelperDeviceState | undefined {
  if (!isRecord(body)) {
    return undefined;
  }
  if (body['device'] === null) {
    return { device: null };
  }
  const device = readDevice(body['device']);
  return device === undefined ? undefined : { device };
}

/** Reads one challenge answer, or `undefined` when the body is not one. */
export function readHelperChallenge(body: unknown): HelperChallenge | undefined {
  if (!isRecord(body)) {
    return undefined;
  }
  if (
    typeof body['tokenId'] !== 'string' ||
    typeof body['projectId'] !== 'string' ||
    typeof body['purpose'] !== 'string' ||
    typeof body['issuedAt'] !== 'string' ||
    typeof body['expiresAt'] !== 'string' ||
    typeof body['consumed'] !== 'boolean'
  ) {
    return undefined;
  }
  return {
    tokenId: body['tokenId'],
    projectId: body['projectId'],
    purpose: body['purpose'],
    issuedAt: body['issuedAt'],
    expiresAt: body['expiresAt'],
    consumed: body['consumed'],
  };
}
