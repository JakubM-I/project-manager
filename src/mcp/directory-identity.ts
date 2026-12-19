import { createHash } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';

/**
 * The canonical path of one directory.
 *
 * Symbolic links are resolved so the value names the directory itself rather
 * than the route that reached it: a second path to the same directory is the same
 * directory, and a copy is a different one.
 */
export function canonicalDirectoryPath(directory: string): string {
  return realpathSync(directory);
}

/**
 * The opaque identity of one directory on one device.
 *
 * It mixes the canonical path with the device id and the file-system identity
 * (device and inode) of the directory, then hashes the result:
 *
 *   * a copy has another inode and therefore another identity;
 *   * a moved directory keeps the inode but changes the path, so it also becomes
 *     a different identity;
 *   * the same directory reached by another path resolves to one canonical path,
 *     so it keeps one identity.
 *
 * Neither value is reversible to a path and only the hash ever leaves this
 * machine. The server stores that hash and never the path: it has no view of
 * the owner's disk, and it does not ask the MCP client for a workspace root.
 */
export function directoryIdentity(directory: string, deviceId: string): string {
  const canonical = canonicalDirectoryPath(directory);
  const stats = statSync(canonical, { bigint: true });
  const material = [deviceId, canonical, `${stats.dev.toString()}:${stats.ino.toString()}`].join('\u0000');
  return createHash('sha256').update(material, 'utf8').digest('hex');
}

/**
 * The identity of one directory reached from a path, or `undefined` when that
 * path is not a readable directory.
 *
 * A path that no longer exists cannot be taken as the directory that was bound.
 */
export function readDirectoryIdentity(
  directory: string,
  deviceId: string,
): string | undefined {
  try {
    return directoryIdentity(directory, deviceId);
  } catch {
    return undefined;
  }
}
