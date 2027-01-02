import { DEFAULT_PORT } from '../config.js';
import { readProjectId } from './read.js';

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;
const LOCAL_HTTP_HOSTS = new Set(['127.0.0.1', 'localhost']);

/**
 * The panel origin used to build a card address.
 *
 * A configured public origin wins. Local mode uses the process port on
 * loopback. A standalone SDK server without a port uses {@link DEFAULT_PORT}.
 * Request headers and client data never choose the host.
 */
export function panelOrigin(options: {
  readonly publicOrigin?: string;
  readonly port?: number;
}): string {
  if (options.publicOrigin !== undefined && options.publicOrigin.length > 0) {
    return options.publicOrigin;
  }
  const port = options.port ?? DEFAULT_PORT;
  return `http://127.0.0.1:${port}`;
}

/**
 * The id the existing panel route would read from one encoded path segment.
 *
 * React Router decodes the segment, then restores a slash that arrived as
 * `%2F`. A literal `%2F` in the stored id therefore collapses to `/`.
 */
function panelRouteProjectId(projectId: string): string | undefined {
  let encoded: string;
  try {
    encoded = encodeURIComponent(projectId);
  } catch {
    return undefined;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
  return decoded.replace(/\//g, '%2F').replace(/%2F/g, '/');
}

/**
 * Whether the existing panel route can reverse this id from one path segment.
 *
 * The id stays exact, including edge spaces. A single dot or two dots stay
 * without an address, because the route would collapse them. Reserved
 * characters that survive one encode and the panel decode keep their address.
 */
export function isRoutableProjectId(projectId: string): boolean {
  if (projectId === '.' || projectId === '..') {
    return false;
  }
  if (CONTROL_CHARACTER.test(projectId)) {
    return false;
  }
  return panelRouteProjectId(projectId) === projectId;
}

/**
 * The panel address of one card, or `null` when the id cannot be reversed.
 *
 * The id is encoded once as a single path segment. The stored value is not
 * trimmed or rewritten.
 */
export function projectCardUrl(projectId: string, origin: string): string | null {
  if (!isRoutableProjectId(projectId)) {
    return null;
  }
  return `${origin}/projects/${encodeURIComponent(projectId)}`;
}

/** Instruction when a successful read or create cannot publish a card address. */
export const UNROUTABLE_PROJECT_URL_DETAIL =
  'this project id cannot be reversed by the panel route; keep reading the card by the exact id and do not guess or write a projectUrl';

interface RawCardAddress {
  readonly protocol: 'http:' | 'https:';
  readonly host: string;
  readonly port: string;
  readonly origin: string;
  readonly segment: string;
}

/**
 * Reads the raw card address before the URL parser can drop delimiters,
 * resolve extra segments or hide control characters.
 */
function readRawCardAddress(raw: string): RawCardAddress | undefined {
  if (CONTROL_CHARACTER.test(raw) || raw.includes('?') || raw.includes('#') || raw.includes('\\') || raw.includes(' ')) {
    return undefined;
  }
  const matched = /^(https?):\/\/([^/?#]+)\/projects\/([^/?#]+)$/.exec(raw);
  if (matched === null) {
    return undefined;
  }
  const protocol = matched[1] === 'https' ? 'https:' : 'http:';
  const authority = matched[2];
  const segment = matched[3];
  if (authority === undefined || segment === undefined || authority.includes('@')) {
    return undefined;
  }

  let host = authority;
  let port = '';
  if (authority.startsWith('[')) {
    const close = authority.indexOf(']');
    if (close <= 1) {
      return undefined;
    }
    host = authority.slice(0, close + 1);
    const rest = authority.slice(close + 1);
    if (rest !== '') {
      if (!rest.startsWith(':') || !/^\d+$/.test(rest.slice(1))) {
        return undefined;
      }
      port = rest.slice(1);
    }
  } else {
    const colon = authority.lastIndexOf(':');
    if (colon !== -1) {
      host = authority.slice(0, colon);
      port = authority.slice(colon + 1);
      if (host.length === 0 || !/^\d+$/.test(port)) {
        return undefined;
      }
    }
  }
  if (host.length === 0 || CONTROL_CHARACTER.test(host) || host.includes('%') || !isValidCardHost(host)) {
    return undefined;
  }
  if (port !== '') {
    const portNumber = Number(port);
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      return undefined;
    }
  }
  const hostname = host.toLowerCase();
  if (protocol === 'http:' && (!LOCAL_HTTP_HOSTS.has(hostname) || port === '')) {
    return undefined;
  }

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== protocol || parsed.username !== '' || parsed.password !== '') {
      return undefined;
    }
  } catch {
    return undefined;
  }

  const origin = port === '' ? `${protocol}//${hostname}` : `${protocol}//${hostname}:${port}`;
  return { protocol, host: hostname, port, origin, segment };
}

function isValidCardHost(host: string): boolean {
  if (host.startsWith('[') && host.endsWith(']')) {
    const inner = host.slice(1, -1);
    return inner.length > 0 && /^[0-9a-fA-F:.]+$/.test(inner) && inner.includes(':');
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
      /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(label),
  );
}

/**
 * Reads one absolute card address from a marker or helper answer.
 *
 * HTTPS is accepted. HTTP is accepted only for loopback hosts that name a port.
 * Credentials, query, fragment, extra segments and a mismatched id after one
 * decode are refused. The address is never opened.
 */
export function readProjectCardUrl(
  raw: unknown,
  expectedProjectId?: string,
): { readonly projectId: string; readonly projectUrl: string } | undefined {
  if (typeof raw !== 'string' || raw.length === 0) {
    return undefined;
  }
  const parsed = readRawCardAddress(raw);
  if (parsed === undefined) {
    return undefined;
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(parsed.segment);
  } catch {
    return undefined;
  }
  const projectId = readProjectId(decoded);
  if (projectId === undefined || !isRoutableProjectId(projectId)) {
    return undefined;
  }
  if (expectedProjectId !== undefined && projectId !== expectedProjectId) {
    return undefined;
  }
  if (parsed.segment !== encodeURIComponent(projectId) && parsed.segment !== projectId) {
    return undefined;
  }
  const rebuilt = projectCardUrl(projectId, parsed.origin);
  if (rebuilt === null) {
    return undefined;
  }
  return { projectId, projectUrl: rebuilt };
}

/** Whether a card address belongs to the helper's configured server origin. */
export function cardUrlMatchesOrigin(projectUrl: string, origin: string): boolean {
  const read = readProjectCardUrl(projectUrl);
  if (read === undefined) {
    return false;
  }
  try {
    return new URL(read.projectUrl).origin === new URL(origin).origin;
  } catch {
    return false;
  }
}
