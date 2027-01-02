import type { CookieOptions, Request } from 'express';

/** Name of the session cookie. It is the only credential the panel presents. */
export const SESSION_COOKIE_NAME = 'pm_session';

/** Header a same-origin mutation must add. A cross-site form cannot set it. */
export const REQUEST_HEADER_NAME = 'X-Project-Manager-Request';

/** Value the request header must carry. */
export const REQUEST_HEADER_VALUE = '1';

/**
 * Reads the single session cookie.
 *
 * A repeated cookie with different values is ambiguous, so it is treated as no
 * credential instead of picking one at random.
 */
export function readSessionToken(request: Request): string | undefined {
  const cookieHeader = request.get('cookie');
  if (cookieHeader === undefined) {
    return undefined;
  }

  const values = new Set<string>();
  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1) {
      continue;
    }
    if (part.slice(0, separator).trim() !== SESSION_COOKIE_NAME) {
      continue;
    }
    values.add(part.slice(separator + 1).trim());
  }

  if (values.size !== 1) {
    return undefined;
  }

  const token = [...values][0];
  return token === undefined || token.length === 0 ? undefined : token;
}

/**
 * Attributes of the session cookie.
 *
 * `HttpOnly` keeps the token away from scripts, `SameSite=Strict` keeps it out of
 * cross-site requests, and `Path=/` makes it available to `/api`. No `Domain` is
 * set, so the cookie stays on the exact loopback host that issued it. `Secure` is
 * deliberately omitted because the local mode runs over plain HTTP on loopback;
 * enabling it belongs to the HTTPS deployment in M-006.
 */
export function sessionCookieOptions(expiresAtMs: number, nowMs: number, secure = false): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'strict',
    ...(secure && { secure: true }),
    path: '/',
    expires: new Date(expiresAtMs),
    // Express emits both Max-Age and Expires, so the client drops the cookie at
    // the same instant the server stops accepting it.
    maxAge: Math.max(0, expiresAtMs - nowMs),
  };
}

/** Attributes used to remove the cookie; they must match the ones it was set with. */
export function clearedSessionCookieOptions(secure = false): CookieOptions {
  return { httpOnly: true, sameSite: 'strict', path: '/', ...(secure && { secure: true }) };
}
