import {
  HELPER_BINDINGS_PATH,
  HELPER_CHALLENGES_PATH,
  HELPER_DEVICES_PATH,
  HELPER_MOUNT_PATH,
  HELPER_REGISTRATIONS_PATH,
  HELPER_REQUESTS_PATH,
  readHelperApproval,
  readHelperChallenge,
  readHelperDeviceState,
  type HelperApproval,
  type HelperChallenge,
  type HelperDeviceState,
} from './helper-api.js';
import type { RemoteAccess } from './local-state.js';

/**
 * One answer from the helper's server.
 *
 * A transport failure is reported as `unavailable` rather than thrown into the
 * command's JSON, so the caller can retry the same local request.
 */
export type HelperCall<T> =
  | { readonly ok: true; readonly value: T; readonly replayed: boolean }
  | { readonly ok: false; readonly status: number; readonly error: string; readonly reason: string | undefined };

/** The calls the local helper makes. Tests substitute their own. */
export interface HelperClient {
  submitRegistration(body: {
    readonly requestKey: string;
    readonly label: string;
    readonly publicKey: string;
  }): Promise<HelperCall<HelperApproval>>;
  submitBinding(body: {
    readonly requestKey: string;
    readonly deviceId: string;
    readonly projectId: string;
    readonly directoryId: string;
    readonly signature: string;
  }): Promise<HelperCall<HelperApproval>>;
  readRequest(approvalId: string): Promise<HelperCall<HelperApproval>>;
  readChallenge(nonce: string): Promise<HelperCall<HelperChallenge>>;
  /** Reads the registered device of this client, including its revocation. */
  readDevice(deviceId: string): Promise<HelperCall<HelperDeviceState>>;
}

interface ErrorBody {
  readonly error: string;
  readonly reason: string | undefined;
}

function readError(body: unknown, status: number): ErrorBody {
  if (body !== null && typeof body === 'object' && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    return {
      error: typeof record['error'] === 'string' ? record['error'] : 'unavailable',
      reason: typeof record['reason'] === 'string' ? record['reason'] : undefined,
    };
  }
  return { error: status === 0 ? 'unavailable' : 'unavailable', reason: undefined };
}

/**
 * Talks to one Project Manager over HTTPS.
 *
 * `fetch` verifies the server certificate with the platform trust store. This
 * client does not install a custom agent and does not disable that check. The
 * token travels only in the Authorization header.
 */
export function createRemoteHelperClient(access: RemoteAccess, fetchImpl: typeof fetch = fetch): HelperClient {
  async function send(method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
    const headers: Record<string, string> = {
      accept: 'application/json',
      authorization: `Bearer ${access.token}`,
    };
    let payload: string | undefined;
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const response = await fetchImpl(new URL(`${HELPER_MOUNT_PATH}${path}`, `${access.origin}/`), {
      method,
      headers,
      ...(payload !== undefined && { body: payload }),
    });
    const text = await response.text();
    if (text.length === 0) {
      return { status: response.status, body: undefined };
    }
    try {
      return { status: response.status, body: JSON.parse(text) as unknown };
    } catch {
      return { status: response.status, body: undefined };
    }
  }

  async function postApproval(path: string, body: unknown): Promise<HelperCall<HelperApproval>> {
    let response: { status: number; body: unknown };
    try {
      response = await send('POST', path, body);
    } catch {
      return { ok: false, status: 0, error: 'unavailable', reason: undefined };
    }
    if (response.status !== 200) {
      const error = readError(response.body, response.status);
      return { ok: false, status: response.status, error: error.error, reason: error.reason };
    }
    const approval = readHelperApproval(response.body);
    if (approval === undefined) {
      return { ok: false, status: response.status, error: 'unavailable', reason: undefined };
    }
    const replayed =
      response.body !== null &&
      typeof response.body === 'object' &&
      !Array.isArray(response.body) &&
      (response.body as Record<string, unknown>)['replayed'] === true;
    return { ok: true, value: approval, replayed };
  }

  return {
    submitRegistration: (body) => postApproval(HELPER_REGISTRATIONS_PATH, body),
    submitBinding: (body) => postApproval(HELPER_BINDINGS_PATH, body),
    async readRequest(approvalId) {
      let response: { status: number; body: unknown };
      try {
        response = await send('GET', `${HELPER_REQUESTS_PATH}/${encodeURIComponent(approvalId)}`);
      } catch {
        return { ok: false, status: 0, error: 'unavailable', reason: undefined };
      }
      if (response.status !== 200) {
        const error = readError(response.body, response.status);
        return { ok: false, status: response.status, error: error.error, reason: error.reason };
      }
      const approval = readHelperApproval(response.body);
      if (approval === undefined) {
        return { ok: false, status: response.status, error: 'unavailable', reason: undefined };
      }
      return { ok: true, value: approval, replayed: false };
    },
    async readChallenge(nonce) {
      let response: { status: number; body: unknown };
      try {
        response = await send('GET', `${HELPER_CHALLENGES_PATH}/${encodeURIComponent(nonce)}`);
      } catch {
        return { ok: false, status: 0, error: 'unavailable', reason: undefined };
      }
      if (response.status !== 200) {
        const error = readError(response.body, response.status);
        return { ok: false, status: response.status, error: error.error, reason: error.reason };
      }
      const challenge = readHelperChallenge(response.body);
      if (challenge === undefined) {
        return { ok: false, status: response.status, error: 'unavailable', reason: undefined };
      }
      return { ok: true, value: challenge, replayed: false };
    },
    async readDevice(deviceId) {
      let response: { status: number; body: unknown };
      try {
        response = await send('GET', `${HELPER_DEVICES_PATH}/${encodeURIComponent(deviceId)}`);
      } catch {
        return { ok: false, status: 0, error: 'unavailable', reason: undefined };
      }
      if (response.status !== 200) {
        const error = readError(response.body, response.status);
        return { ok: false, status: response.status, error: error.error, reason: error.reason };
      }
      const state = readHelperDeviceState(response.body);
      if (state === undefined) {
        return { ok: false, status: response.status, error: 'unavailable', reason: undefined };
      }
      return { ok: true, value: state, replayed: false };
    },
  };
}
