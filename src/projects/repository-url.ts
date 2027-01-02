/**
 * Canonical comparison of repository addresses.
 *
 * HTTPS, HTTP, SSH Git and the SCP form share one key: lowercase host, a
 * non-default port when present, and the exact path. The published form is
 * always HTTPS. Nothing here opens a network connection, resolves DNS or runs
 * Git.
 */

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
const ENCODED_SEPARATOR = /%(?:2f|5c|2e)/i;

export interface CanonicalRepository {
  readonly key: string;
  readonly httpsUrl: string;
}

function defaultPort(protocol: 'http:' | 'https:' | 'ssh:'): string {
  if (protocol === 'http:') {
    return '80';
  }
  if (protocol === 'https:') {
    return '443';
  }
  return '22';
}

function isEncodedDotSegment(segment: string): boolean {
  try {
    const decoded = decodeURIComponent(segment);
    return decoded === '.' || decoded === '..';
  } catch {
    return true;
  }
}

function hasForbiddenPath(path: string): boolean {
  if (path.length === 0 || path.includes('\\') || CONTROL_CHARACTER.test(path) || ENCODED_SEPARATOR.test(path)) {
    return true;
  }
  const segments = path.split('/');
  if (
    segments.some(
      (segment) =>
        segment.length === 0 || segment === '.' || segment === '..' || isEncodedDotSegment(segment),
    )
  ) {
    return true;
  }
  return false;
}

function rawPathSegments(rawPath: string): string[] | undefined {
  let path = rawPath.startsWith('/') ? rawPath.slice(1) : rawPath;
  if (path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  if (hasForbiddenPath(path)) {
    return undefined;
  }
  return path.split('/');
}

function normalizePath(rawPath: string): string | undefined {
  const segments = rawPathSegments(rawPath);
  if (segments === undefined || segments.length === 0) {
    return undefined;
  }
  const last = segments[segments.length - 1];
  if (last === undefined) {
    return undefined;
  }
  const name = last.endsWith('.git') ? last.slice(0, -4) : last;
  if (name.length === 0) {
    return undefined;
  }
  const path = [...segments.slice(0, -1), name].join('/');
  if (hasForbiddenPath(path)) {
    return undefined;
  }
  return path;
}

function isValidHostname(host: string): boolean {
  if (host.length === 0 || host.length > 253) {
    return false;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return host.split('.').every((octet) => {
      const value = Number(octet);
      return Number.isInteger(value) && value >= 0 && value <= 255 && String(value) === octet;
    });
  }
  return host.split('.').every(
    (label) =>
      label.length > 0 &&
      label.length <= 63 &&
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label),
  );
}

function publishedHttpsUrl(host: string, port: string | undefined, path: string): string | undefined {
  const authority = port === undefined ? host : `${host}:${port}`;
  const httpsUrl = `https://${authority}/${path}`;
  try {
    const parsed = new URL(httpsUrl);
    if (
      parsed.protocol !== 'https:' ||
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.search !== '' ||
      parsed.hash !== '' ||
      parsed.hostname !== host ||
      !publishedHttpsPortMatches(parsed.port, port)
    ) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  return httpsUrl;
}

/**
 * HTTPS parser hides the default port 443. A published address may still name
 * that port when the source protocol treated 443 as non-default.
 */
function publishedHttpsPortMatches(parsedPort: string, port: string | undefined): boolean {
  if (port === undefined) {
    return parsedPort === '';
  }
  if (port === '443') {
    return parsedPort === '' || parsedPort === '443';
  }
  return parsedPort === port;
}

function canonicalOf(host: string, port: string | undefined, path: string): CanonicalRepository | undefined {
  if (!isValidHostname(host)) {
    return undefined;
  }
  const httpsUrl = publishedHttpsUrl(host, port, path);
  if (httpsUrl === undefined) {
    return undefined;
  }
  return {
    key: `${host}\0${port ?? ''}\0${path}`,
    httpsUrl,
  };
}

function readHost(raw: string): string | undefined {
  if (
    raw.length === 0 ||
    CONTROL_CHARACTER.test(raw) ||
    raw.includes('/') ||
    raw.includes('\\') ||
    raw.includes('@') ||
    raw.includes('%')
  ) {
    return undefined;
  }
  const host = raw.toLowerCase();
  return isValidHostname(host) ? host : undefined;
}

function readPort(raw: string, protocol: 'http:' | 'https:' | 'ssh:'): string | undefined | null {
  if (raw === '') {
    return undefined;
  }
  if (!/^\d+$/.test(raw)) {
    return null;
  }
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  return raw === defaultPort(protocol) ? undefined : raw;
}

function rawAuthorityAndPath(value: string): { readonly authority: string; readonly path: string } | undefined {
  const scheme = value.indexOf('://');
  if (scheme <= 0) {
    return undefined;
  }
  const rest = value.slice(scheme + 3);
  const slash = rest.indexOf('/');
  if (slash <= 0) {
    return undefined;
  }
  return { authority: rest.slice(0, slash), path: rest.slice(slash) };
}

function rawHostOf(authority: string, protocol: 'http:' | 'https:' | 'ssh:'): string | undefined {
  let hostPort = authority;
  if (protocol === 'ssh:') {
    if (!authority.startsWith('git@')) {
      return undefined;
    }
    hostPort = authority.slice(4);
  } else if (authority.includes('@')) {
    return undefined;
  }
  const colon = hostPort.lastIndexOf(':');
  const host = colon === -1 ? hostPort : hostPort.slice(0, colon);
  return readHost(host);
}

/**
 * Reads one repository address into its comparison key and HTTPS form.
 *
 * Ambiguous or unsafe variants are refused rather than guessed. Forbidden
 * characters and path segments are checked on the raw input before trimming
 * or the URL parser can hide them. The rejected input is not part of the result.
 */
export function readRepositoryUrl(raw: unknown): CanonicalRepository | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  if (
    raw.length === 0 ||
    CONTROL_CHARACTER.test(raw) ||
    raw.includes('\\') ||
    raw.includes(' ') ||
    raw.includes('?') ||
    raw.includes('#')
  ) {
    return undefined;
  }

  if (!raw.includes('://')) {
    return readScpRepository(raw);
  }

  const rawParts = rawAuthorityAndPath(raw);
  if (rawParts === undefined || normalizePath(rawParts.path) === undefined) {
    return undefined;
  }

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.search !== '' || url.hash !== '') {
    return undefined;
  }

  if (url.protocol === 'http:' || url.protocol === 'https:') {
    if (url.username !== '' || url.password !== '') {
      return undefined;
    }
    if (rawHostOf(rawParts.authority, url.protocol) === undefined) {
      return undefined;
    }
    const host = readHost(url.hostname);
    const port = readPort(url.port, url.protocol);
    const path = normalizePath(rawParts.path);
    if (host === undefined || port === null || path === undefined) {
      return undefined;
    }
    return canonicalOf(host, port, path);
  }

  if (url.protocol === 'ssh:') {
    if (url.username !== 'git' || url.password !== '') {
      return undefined;
    }
    if (rawHostOf(rawParts.authority, 'ssh:') === undefined) {
      return undefined;
    }
    const host = readHost(url.hostname);
    const port = readPort(url.port, 'ssh:');
    const path = normalizePath(rawParts.path);
    if (host === undefined || port === null || path === undefined) {
      return undefined;
    }
    return canonicalOf(host, port, path);
  }

  return undefined;
}

function readScpRepository(value: string): CanonicalRepository | undefined {
  if (!value.startsWith('git@')) {
    return undefined;
  }
  const rest = value.slice(4);
  const colon = rest.indexOf(':');
  if (colon <= 0) {
    return undefined;
  }
  const host = readHost(rest.slice(0, colon));
  const path = normalizePath(rest.slice(colon + 1));
  if (host === undefined || path === undefined) {
    return undefined;
  }
  if (host.includes(':')) {
    return undefined;
  }
  return canonicalOf(host, undefined, path);
}

/** Whether two repository addresses name the same host, port and path. */
export function sameRepositoryUrl(left: unknown, right: unknown): boolean {
  const first = readRepositoryUrl(left);
  const second = readRepositoryUrl(right);
  return first !== undefined && second !== undefined && first.key === second.key;
}
