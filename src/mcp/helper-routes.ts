import express from 'express';
import type { ProjectRepository } from '../projects/repository.js';
import type { OwnerApproval, OwnerApprovalRepository } from './approvals.js';
import { verifyBindingRequest } from './binding-signature.js';
import type { DirectoryBindingRepository } from './bindings.js';
import { DIRECTORY_ID_LENGTH } from './bindings.js';
import type { BindingChallengeRepository } from './challenges.js';
import type { McpDeviceRepository } from './devices.js';
import { isEd25519PublicKey, readDeviceLabel } from './devices.js';
import { createMcpGuard, readAuthenticatedClient } from './guard.js';
import type {
  HelperApproval,
  HelperBindingEffect,
  HelperDeviceEffect,
} from './helper-api.js';
import type { McpClientTokenRepository } from './tokens.js';
import { panelOrigin, projectCardUrl } from './project-url.js';

/** How long a request key may be. It matches the column that stores it. */
const REQUEST_KEY_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;

const DIRECTORY_ID_PATTERN = /^[a-f0-9]{64}$/;

export interface HelperRouterOptions {
  readonly projects: ProjectRepository;
  readonly tokens: McpClientTokenRepository;
  readonly approvals: OwnerApprovalRepository;
  readonly devices: McpDeviceRepository;
  readonly bindings: DirectoryBindingRepository;
  readonly challenges: BindingChallengeRepository;
  readonly port: number;
  readonly publicOrigin?: string;
  readonly now?: () => number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function readRequestKey(value: unknown): string | undefined {
  return typeof value === 'string' && REQUEST_KEY_PATTERN.test(value) ? value : undefined;
}

function deviceEffect(device: {
  id: string;
  label: string;
  publicKey: string;
  registeredAt: string;
  revokedAt: string | null;
}): HelperDeviceEffect {
  return {
    id: device.id,
    label: device.label,
    publicKey: device.publicKey,
    registeredAt: device.registeredAt,
    revokedAt: device.revokedAt,
  };
}

function bindingEffect(
  binding: {
    id: string;
    projectId: string;
    deviceId: string;
    directoryId: string;
    establishedAt: string;
    supersededAt: string | null;
  },
  identity?: { readonly projectName: string; readonly projectUrl: string | null },
): HelperBindingEffect {
  return {
    id: binding.id,
    projectId: binding.projectId,
    deviceId: binding.deviceId,
    directoryId: binding.directoryId,
    establishedAt: binding.establishedAt,
    supersededAt: binding.supersededAt,
    ...(identity !== undefined && {
      projectName: identity.projectName,
      projectUrl: identity.projectUrl,
    }),
  };
}

function activeBindingIdentity(
  binding: {
    id: string;
    projectId: string;
    deviceId: string;
    directoryId: string;
    supersededAt: string | null;
  },
  options: HelperRouterOptions,
): { readonly projectName: string; readonly projectUrl: string | null } | undefined {
  if (binding.supersededAt !== null) {
    return undefined;
  }
  const active = options.bindings.findActive(binding.deviceId, binding.directoryId);
  if (active === undefined || active.id !== binding.id || active.projectId !== binding.projectId) {
    return undefined;
  }
  const device = options.devices.find(binding.deviceId);
  if (device === undefined || device.revokedAt !== null) {
    return undefined;
  }
  const project = options.projects.findProject(binding.projectId);
  if (project === undefined) {
    return undefined;
  }
  return {
    projectName: project.name,
    projectUrl: projectCardUrl(project.id, panelOrigin(options)),
  };
}

/**
 * One approval as the helper reads it.
 *
 * The effect is present only after the owner decision has been applied. A
 * request that is still waiting, declined, or approved but not yet applied
 * names no device and no binding, so the helper does not write local state
 * from a half-finished decision.
 */
function approvalBody(
  approval: OwnerApproval,
  devices: McpDeviceRepository,
  bindings: DirectoryBindingRepository,
  identity?: { readonly projectName: string; readonly projectUrl: string | null },
): HelperApproval {
  const device =
    approval.decision === 'approved' && approval.operation === 'register_device'
      ? devices.findByApproval(approval.id)
      : undefined;
  const binding =
    approval.decision === 'approved' && approval.operation === 'bind_directory'
      ? bindings.findByApproval(approval.id)
      : undefined;
  return {
    approvalId: approval.id,
    operation: approval.operation,
    summary: approval.summary,
    fingerprint: approval.fingerprint,
    createdAt: approval.createdAt,
    expiresAt: approval.expiresAt,
    decision: approval.decision,
    effectRefusal: approval.effectRefusal,
    device: device === undefined ? null : deviceEffect(device),
    binding: binding === undefined ? null : bindingEffect(binding, identity),
  };
}

/**
 * The helper's HTTP entry: registration, binding, request status and challenge
 * read.
 *
 * Every route uses the MCP guard, so a request needs the same Host, Origin and
 * Bearer rules as a tool call. The handler then keeps the request to the client
 * that submitted it. Nothing here applies an owner decision; that stays on the
 * server's administrative command.
 */
export function createHelperRouter(options: HelperRouterOptions): express.Router {
  const router = express.Router();
  const now = options.now ?? Date.now;

  router.use((_request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  router.use(createMcpGuard(options));
  router.use(express.json({ limit: '16kb', type: ['application/json'] }));

  router.post('/registrations', (request, response) => {
    const client = readAuthenticatedClient(response);
    if (client === undefined) {
      response.status(403).json({ error: 'forbidden', reason: 'authorization' });
      return;
    }
    if (!isRecord(request.body)) {
      response.status(400).json({ error: 'invalid', reason: 'body' });
      return;
    }
    const requestKey = readRequestKey(request.body['requestKey']);
    const label = typeof request.body['label'] === 'string' ? readDeviceLabel(request.body['label']) : undefined;
    const publicKey = typeof request.body['publicKey'] === 'string' ? request.body['publicKey'] : undefined;
    if (requestKey === undefined) {
      response.status(400).json({ error: 'invalid', reason: 'request_key' });
      return;
    }
    if (label === undefined) {
      response.status(400).json({ error: 'invalid', reason: 'label' });
      return;
    }
    if (publicKey === undefined || !isEd25519PublicKey(publicKey)) {
      response.status(400).json({ error: 'invalid', reason: 'public_key' });
      return;
    }

    const submitted = options.approvals.submit({
      operation: 'register_device',
      payload: { label, publicKey },
      summary: `Zarejestruj urządzenie „${label}” do podpisywania poświadczeń katalogu.`,
      nowMs: now(),
      tokenId: client.tokenId,
      requestKey,
    });
    if (submitted.result === 'conflict') {
      response.status(409).json({ error: 'conflict', reason: 'request_key_reused' });
      return;
    }
    response.status(200).json({
      result: 'requested',
      replayed: submitted.replayed,
      ...approvalBody(submitted.approval, options.devices, options.bindings),
    });
  });

  router.post('/bindings', (request, response) => {
    const client = readAuthenticatedClient(response);
    if (client === undefined) {
      response.status(403).json({ error: 'forbidden', reason: 'authorization' });
      return;
    }
    if (!isRecord(request.body)) {
      response.status(400).json({ error: 'invalid', reason: 'body' });
      return;
    }
    const requestKey = readRequestKey(request.body['requestKey']);
    // Ids are opaque: the exact string the helper signed and the exact id the
    // store holds. Trimming here would bind a directory to a different project
    // than the one the owner named, including a legacy id with spaces.
    const deviceId = typeof request.body['deviceId'] === 'string' ? request.body['deviceId'] : '';
    const projectId = typeof request.body['projectId'] === 'string' ? request.body['projectId'] : '';
    const directoryId = typeof request.body['directoryId'] === 'string' ? request.body['directoryId'] : '';
    const signature = typeof request.body['signature'] === 'string' ? request.body['signature'] : '';
    if (
      requestKey === undefined ||
      deviceId.trim().length === 0 ||
      projectId.trim().length === 0 ||
      signature.length === 0
    ) {
      response.status(400).json({ error: 'invalid', reason: 'body' });
      return;
    }
    if (!DIRECTORY_ID_PATTERN.test(directoryId) || directoryId.length !== DIRECTORY_ID_LENGTH) {
      response.status(400).json({ error: 'invalid', reason: 'directory_id' });
      return;
    }

    const device = options.devices.find(deviceId);
    if (device === undefined) {
      response.status(404).json({ error: 'not_found', reason: 'device' });
      return;
    }
    if (device.revokedAt !== null) {
      response.status(403).json({ error: 'forbidden', reason: 'device_revoked' });
      return;
    }
    const claims = { deviceId, projectId, directoryId };
    if (!verifyBindingRequest(device.publicKey, claims, signature)) {
      response.status(403).json({ error: 'forbidden', reason: 'signature' });
      return;
    }
    const project = options.projects.findProject(projectId);
    if (project === undefined) {
      response.status(404).json({ error: 'not_found', reason: 'project' });
      return;
    }

    const submitted = options.approvals.submit({
      operation: 'bind_directory',
      payload: claims,
      summary: `Powiąż katalog urządzenia „${device.label}” z projektem „${project.name}” (${project.id}).`,
      nowMs: now(),
      tokenId: client.tokenId,
      requestKey,
    });    if (submitted.result === 'conflict') {
      response.status(409).json({ error: 'conflict', reason: 'request_key_reused' });
      return;
    }
    response.status(200).json({
      result: 'requested',
      replayed: submitted.replayed,
      ...approvalBody(submitted.approval, options.devices, options.bindings),
    });
  });

  router.get('/requests/:approvalId', (request, response) => {
    const client = readAuthenticatedClient(response);
    if (client === undefined) {
      response.status(403).json({ error: 'forbidden', reason: 'authorization' });
      return;
    }
    const approval = options.approvals.find(request.params['approvalId'] ?? '');
    // A missing request and another client's request answer the same way, so
    // this route cannot be used to learn whether some other client asked.
    if (approval === undefined || approval.tokenId !== client.tokenId) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    const binding =
      approval.decision === 'approved' && approval.operation === 'bind_directory'
        ? options.bindings.findByApproval(approval.id)
        : undefined;
    const identity =
      binding === undefined || approval.effectRefusal !== null
        ? undefined
        : activeBindingIdentity(binding, options);
    response.status(200).json({
      result: 'status',
      ...approvalBody(approval, options.devices, options.bindings, identity),
    });
  });

  router.get('/challenges/:nonce', (request, response) => {
    const client = readAuthenticatedClient(response);
    if (client === undefined) {
      response.status(403).json({ error: 'forbidden', reason: 'authorization' });
      return;
    }
    const nonce = request.params['nonce'] ?? '';
    const challenge = options.challenges.find(nonce);
    if (challenge === undefined || challenge.tokenId !== client.tokenId) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    response.status(200).json({
      tokenId: challenge.tokenId,
      projectId: challenge.projectId,
      purpose: challenge.purpose,
      issuedAt: challenge.issuedAt,
      expiresAt: challenge.expiresAt,
      consumed: challenge.consumedAt !== null,
    });
  });

  /**
   * The device this client registered, including its revocation.
   *
   * The helper reads this before it reuses a local key and before it writes a
   * marker, so a server-side revoke is distinguished from an unreachable
   * server. Another client's device answers like one that does not exist.
   */
  router.get('/devices/:deviceId', (request, response) => {
    const client = readAuthenticatedClient(response);
    if (client === undefined) {
      response.status(403).json({ error: 'forbidden', reason: 'authorization' });
      return;
    }
    const device = options.devices.find(request.params['deviceId'] ?? '');
    if (device === undefined) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    const approval = options.approvals.find(device.approvalId);
    if (approval === undefined || approval.tokenId !== client.tokenId) {
      response.status(404).json({ error: 'not_found' });
      return;
    }
    response.status(200).json({ device: deviceEffect(device) });
  });

  router.use((_request, response) => {
    response.status(404).json({ error: 'not_found' });
  });

  router.use(
    (
      error: unknown,
      request: express.Request,
      response: express.Response,
      next: express.NextFunction,
    ) => {
      if (response.headersSent) {
        next(error);
        return;
      }
      const kind = (error as { type?: string }).type;
      request.resume();
      response.status(kind === 'entity.parse.failed' ? 400 : kind === 'entity.too.large' ? 413 : 500).json({
        error: kind === 'entity.parse.failed' ? 'invalid' : kind === 'entity.too.large' ? 'too_large' : 'unavailable',
      });
    },
  );

  return router;
}
