import { createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';

/**
 * The text a device signs when it asks to bind a directory.
 *
 * It names the device, the project and the opaque directory identity, and
 * nothing that would reveal a path. The server checks the signature with the
 * registered public key before it even records the request, so a client token
 * alone cannot ask for a binding the device key did not sign.
 */
export const BINDING_REQUEST_PREFIX = 'pm-bind-v1';

export interface BindingRequestClaims {
  readonly deviceId: string;
  readonly projectId: string;
  readonly directoryId: string;
}

/** The exact bytes the signature covers. */
export function bindingSigningInput(claims: BindingRequestClaims): string {
  return [BINDING_REQUEST_PREFIX, claims.deviceId, claims.projectId, claims.directoryId].join('\n');
}

/** Signs one binding request with the device's PKCS#8 Ed25519 private key. */
export function signBindingRequest(claims: BindingRequestClaims, privateKey: Buffer): string {
  const key = createPrivateKey({ key: privateKey, format: 'der', type: 'pkcs8' });
  return sign(null, Buffer.from(bindingSigningInput(claims), 'utf8'), key).toString('base64url');
}

/**
 * Checks one binding signature against a registered public key.
 *
 * A malformed key or a malformed signature is a failed check, not an error the
 * caller has to distinguish: both mean the request was not signed by that device.
 */
export function verifyBindingRequest(
  publicKey: string,
  claims: BindingRequestClaims,
  signature: string,
): boolean {
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64url'), format: 'der', type: 'spki' });
    return verify(
      null,
      Buffer.from(bindingSigningInput(claims), 'utf8'),
      key,
      Buffer.from(signature, 'base64url'),
    );
  } catch {
    return false;
  }
}
