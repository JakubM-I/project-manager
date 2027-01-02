import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

/**
 * The credential a trusted local tool signs and the server verifies.
 *
 * The envelope carries a version prefix, the base64url JSON payload and a
 * detached Ed25519 signature over the prefix and the payload exactly as they
 * are written. Covering the prefix means a value cannot be relabelled as another
 * format version without breaking the signature.
 *
 * The payload names every fact the server must agree with before it accepts the
 * attestation: which client asked, which device signed, which project and
 * directory binding the owner established, which purpose the credential is good
 * for, which server challenge it answers and how long it is valid. None of these
 * values is a secret, and none of them is a path.
 */
export const ATTESTATION_PREFIX = 'pmb1';

/** The only credential format version this build signs or accepts. */
export const ATTESTATION_VERSION = 1;

/**
 * How long a signed credential stays valid.
 *
 * It is shorter than the challenge window on purpose: the credential authorises
 * one verification that happens right after the local tool ran, not a session.
 */
export const ATTESTATION_TTL_MS = 2 * 60_000;

/** Longest accepted encoded credential, bounded so a request cannot carry a huge value. */
export const ATTESTATION_MAX_CHARACTERS = 8192;

/** The fixed purposes a credential can be signed for. */
export const ATTESTATION_PURPOSES = [
  'read_context',
  'append_history',
  'append_history_entries',
  'update_current_state',
  'complete_step',
  'set_project_status',
  'change_project_link',
  'update_project_context',
] as const;

export type AttestationPurpose = (typeof ATTESTATION_PURPOSES)[number];

/** One decoded credential payload. */
export interface AttestationPayload {
  readonly version: number;
  readonly purpose: string;
  readonly clientTokenId: string;
  readonly deviceId: string;
  readonly projectId: string;
  readonly bindingId: string;
  readonly directoryId: string;
  readonly challenge: string;
  readonly issuedAt: string;
  readonly expiresAt: string;
}

/** What one decode produced: the payload and the exact bytes the signature covers. */
export interface DecodedAttestation {
  readonly payload: AttestationPayload;
  readonly signingInput: string;
  readonly signature: Buffer;
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Whether the value is a non-blank string of at most the accepted length. */
function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 1024;
}

/**
 * Reads one payload object.
 *
 * Every field is required and must be the right kind of value. An extra field is
 * refused rather than ignored, so a credential cannot carry a claim the server
 * does not check.
 */
export function readAttestationPayload(raw: unknown): AttestationPayload | undefined {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const record = raw as Record<string, unknown>;

  const expected = [
    'version',
    'purpose',
    'clientTokenId',
    'deviceId',
    'projectId',
    'bindingId',
    'directoryId',
    'challenge',
    'issuedAt',
    'expiresAt',
  ];
  if (Object.keys(record).length !== expected.length) {
    return undefined;
  }
  for (const key of expected) {
    if (!(key in record)) {
      return undefined;
    }
  }

  if (record['version'] !== ATTESTATION_VERSION) {
    return undefined;
  }
  for (const key of [
    'purpose',
    'clientTokenId',
    'deviceId',
    'projectId',
    'bindingId',
    'directoryId',
    'challenge',
    'issuedAt',
    'expiresAt',
  ]) {
    if (!isText(record[key])) {
      return undefined;
    }
  }

  const issuedAt = record['issuedAt'] as string;
  const expiresAt = record['expiresAt'] as string;
  if (!ISO_INSTANT.test(issuedAt) || !ISO_INSTANT.test(expiresAt)) {
    return undefined;
  }

  return {
    version: ATTESTATION_VERSION,
    purpose: record['purpose'] as string,
    clientTokenId: record['clientTokenId'] as string,
    deviceId: record['deviceId'] as string,
    projectId: record['projectId'] as string,
    bindingId: record['bindingId'] as string,
    directoryId: record['directoryId'] as string,
    challenge: record['challenge'] as string,
    issuedAt,
    expiresAt,
  };
}

/**
 * Signs one payload with a device's Ed25519 private key.
 *
 * The key is the PKCS#8 DER produced by the local registration command. It is
 * accepted as a buffer, so the caller decides how long it is held; nothing here
 * writes it anywhere.
 */
export function encodeAttestation(payload: AttestationPayload, privateKey: Buffer): string {
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${ATTESTATION_PREFIX}.${encodedPayload}`;
  const key = createPrivateKey({ key: privateKey, format: 'der', type: 'pkcs8' });
  const signature = sign(null, Buffer.from(signingInput, 'utf8'), key).toString('base64url');
  return `${signingInput}.${signature}`;
}

/**
 * Splits and decodes one credential without trusting it.
 *
 * The signature is not checked here: the caller decides whether the device is
 * still registered before it asks for a verification, and only a registered
 * device's stored public key can check the signature.
 */
export function decodeAttestation(raw: string): DecodedAttestation | undefined {
  if (raw.length === 0 || raw.length > ATTESTATION_MAX_CHARACTERS) {
    return undefined;
  }
  const parts = raw.split('.');
  if (parts.length !== 3) {
    return undefined;
  }
  const [prefix, encodedPayload, encodedSignature] = parts as [string, string, string];
  if (prefix !== ATTESTATION_PREFIX || !BASE64URL.test(encodedPayload) || !BASE64URL.test(encodedSignature)) {
    return undefined;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const payload = readAttestationPayload(parsed);
  if (payload === undefined) {
    return undefined;
  }

  return {
    payload,
    signingInput: `${prefix}.${encodedPayload}`,
    signature: Buffer.from(encodedSignature, 'base64url'),
  };
}

/**
 * Verifies one decoded credential against a stored Ed25519 public key.
 *
 * A key that no longer parses, a signature of the wrong length and a signature
 * over different bytes all answer `false` instead of throwing, so a malformed
 * credential is a refused attestation rather than a request failure.
 */
export function verifyAttestationSignature(
  publicKey: string,
  signingInput: string,
  signature: Buffer,
): boolean {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64url'), format: 'der', type: 'spki' });
    return verify(null, Buffer.from(signingInput, 'utf8'), key, signature);
  } catch {
    return false;
  }
}
