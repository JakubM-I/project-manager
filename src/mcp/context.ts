import type { ProjectRepository } from '../projects/repository.js';
import { decodeAttestation, verifyAttestationSignature, type AttestationPayload } from './attestation.js';
import type { DirectoryBindingRecord, DirectoryBindingRepository } from './bindings.js';
import { CHALLENGE_PURPOSES, type BindingChallengeRepository } from './challenges.js';
import type { McpDeviceRepository, McpDeviceRecord } from './devices.js';
import { projectCardAnswer, type McpProjectCardAnswer } from './read.js';
import type { AuthenticatedMcpClient } from './tokens.js';

/**
 * How a verified context was established.
 *
 * `local_directory` means the credential was signed for an owner-approved
 * directory identity. It is not a cryptographic binding to a conversation id,
 * and it does not depend on the client declaring MCP roots.
 */
export const LOCAL_DIRECTORY_VERIFICATION = 'local_directory' as const;

/**
 * Why a context read could not be verified.
 *
 * Each value is a different next step for the caller, so none of them is folded
 * into another: a missing credential means the owner has to run the local tool,
 * a used challenge means a new one must be requested, a revoked device means the
 * owner has to register the device again, and a registry disagreement means the
 * directory has to be bound again.
 */
export const CONTEXT_FAILURES = [
  'no_credential',
  'malformed_credential',
  'expired_credential',
  'challenge_unknown',
  'challenge_used',
  'challenge_expired',
  'device_unknown',
  'device_revoked',
  'invalid_signature',
  'binding_unknown',
  'binding_superseded',
  'context_mismatch',
  'project_unknown',
] as const;

export type ContextFailure = (typeof CONTEXT_FAILURES)[number];

/** One verified context: the project identified and the binding that proves it. */
export interface VerifiedProjectContext {
  readonly card: McpProjectCardAnswer;
  readonly binding: {
    readonly bindingId: string;
    /** Opaque hash of the directory identity; never a path. */
    readonly directoryId: string;
    readonly establishedAt: string;
  };
  readonly device: {
    readonly deviceId: string;
    readonly label: string;
  };
}

/** The answer of one context read. */
export type ContextReadAnswer =
  | { readonly result: 'verified'; readonly context: VerifiedProjectContext }
  | { readonly result: 'unverified'; readonly reason: ContextFailure; readonly detail: string };

/** The detail text of each failure: what the caller should do next. */
const FAILURE_DETAILS: Record<ContextFailure, string> = {
  no_credential:
    'this session holds no verified directory binding; run the local tool that signs a context credential for this directory and pass its value as `attestation`. Reading a project by its exact id stays available.',
  malformed_credential: 'the attestation is not a credential this server can read.',
  expired_credential: 'the attestation has expired; sign a new one for a fresh challenge.',
  challenge_unknown:
    'the challenge in the attestation was never issued to this client; request a new challenge.',
  challenge_used: 'the challenge in the attestation was already used for a verification; request a new challenge.',
  challenge_expired: 'the challenge in the attestation has expired; request a new challenge.',
  device_unknown: 'the device named in the attestation is not registered on this server.',
  device_revoked: 'the device named in the attestation has been revoked on this server.',
  invalid_signature: 'the attestation signature does not match the registered device key.',
  binding_unknown: 'the binding named in the attestation is not in this registry.',
  binding_superseded: 'the binding named in the attestation has been replaced; bind the directory again.',
  context_mismatch:
    'the attestation does not agree with the registry it names; bind the directory again from the owner machine.',
  project_unknown: 'the project named in the attestation is not in this registry.',
};

function unverified(reason: ContextFailure): ContextReadAnswer {
  return { result: 'unverified', reason, detail: FAILURE_DETAILS[reason] };
}

/**
 * Verifies one attestation and answers the context it proves.
 *
 * Every fact the credential claims is checked against the registry as it is now,
 * not as it was when the credential was signed: the challenge must still be
 * unused and unexpired, the device must still be registered, the binding must
 * still be active and the three of them plus the authenticated client and the
 * requested project must name the same thing.
 *
 * The credential is a signature over an owner-approved directory identity. The
 * server does not ask the client which directories the session has open, and it
 * does not learn a path: the check is the signature, the challenge, the client,
 * the device and the binding as they stand now.
 *
 * Only a fully verified attestation consumes its challenge. A refused
 * verification leaves it unused, so a transient failure (a mistyped argument, a
 * stale registry read) does not cost the caller a fresh challenge, while the
 * successful verification can never be replayed for a second operation.
 */
export async function readVerifiedContext(options: {
  readonly projects: ProjectRepository;
  readonly devices: McpDeviceRepository;
  readonly bindings: DirectoryBindingRepository;
  readonly challenges: BindingChallengeRepository;
  readonly client: AuthenticatedMcpClient;
  readonly projectId: string;
  readonly rawAttestation: string | undefined;
  readonly nowMs: number;
}): Promise<ContextReadAnswer> {
  if (options.rawAttestation === undefined || options.rawAttestation.trim().length === 0) {
    return unverified('no_credential');
  }

  const decoded = decodeAttestation(options.rawAttestation.trim());
  if (decoded === undefined) {
    return unverified('malformed_credential');
  }
  const payload = decoded.payload;

  // The credential's own lifetime is checked before any registry read, so an
  // expired value costs nothing and never reveals whether its device exists.
  const expiresAt = Date.parse(payload.expiresAt);
  if (Number.isNaN(expiresAt) || expiresAt <= options.nowMs) {
    return unverified('expired_credential');
  }

  const challenge = options.challenges.state(
    payload.challenge,
    options.client.tokenId,
    options.nowMs,
  );
  if (challenge !== 'active') {
    return unverified(
      challenge === 'used'
        ? 'challenge_used'
        : challenge === 'expired'
          ? 'challenge_expired'
          : 'challenge_unknown',
    );
  }

  // The challenge is the one piece of state the server issued itself, so it is
  // the reference the signed claims have to agree with.
  const challengeRow = options.challenges.find(payload.challenge);
  if (
    challengeRow === undefined ||
    challengeRow.projectId !== payload.projectId ||
    challengeRow.projectId !== options.projectId ||
    payload.clientTokenId !== options.client.tokenId ||
    !CHALLENGE_PURPOSES.includes(challengeRow.purpose as (typeof CHALLENGE_PURPOSES)[number]) ||
    challengeRow.purpose !== payload.purpose
  ) {
    return unverified('context_mismatch');
  }

  const device = options.devices.find(payload.deviceId);
  if (device === undefined) {
    return unverified('device_unknown');
  }
  if (device.revokedAt !== null) {
    return unverified('device_revoked');
  }

  if (!verifyAttestationSignature(device.publicKey, decoded.signingInput, decoded.signature)) {
    return unverified('invalid_signature');
  }

  const binding = options.bindings.find(payload.bindingId);
  if (binding === undefined) {
    return unverified('binding_unknown');
  }
  if (binding.supersededAt !== null) {
    return unverified('binding_superseded');
  }
  if (!bindingAgrees(binding, payload, device, options.projectId)) {
    return unverified('context_mismatch');
  }

  const project = options.projects.findCard(payload.projectId);
  if (project === undefined) {
    return unverified('project_unknown');
  }

  // The challenge is spent by this answer and by nothing else: a second call
  // with the same credential finds it used and is refused.
  if (!options.challenges.consume(payload.challenge, options.nowMs)) {
    return unverified('challenge_used');
  }

  return {
    result: 'verified',
    context: {
      // The card is the owner's context, in the same shape the panel received
      // it, read after every fact the credential claims has been checked.
      card: projectCardAnswer(project),
      binding: {
        bindingId: binding.id,
        directoryId: binding.directoryId,
        establishedAt: binding.establishedAt,
      },
      device: { deviceId: device.id, label: device.label },
    },
  };
}

/** Whether one stored binding names exactly the facts the credential claims. */
function bindingAgrees(
  binding: DirectoryBindingRecord,
  payload: AttestationPayload,
  device: McpDeviceRecord,
  projectId: string,
): boolean {
  return (
    binding.id === payload.bindingId &&
    binding.projectId === payload.projectId &&
    binding.projectId === projectId &&
    binding.deviceId === device.id &&
    binding.deviceId === payload.deviceId &&
    binding.directoryId === payload.directoryId
  );
}
