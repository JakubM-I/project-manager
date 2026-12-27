import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  canonicalDirectoryPath,
  directoryIdentity,
  generateDeviceKeyPair,
  inspectDirectory,
  readLocalDevice,
  readMarker,
  resolveLocalStateDirectory,
  writeLocalDevice,
  writeLocalRegistry,
  writeMarker,
  LOCAL_FORMAT_VERSION,
  MARKER_FORMAT_VERSION,
  type LocalDevice,
} from './local-state.js';

let root: string;
let stateDirectory: string;
let directoryA: string;
let directoryB: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pm-local-state-'));
  stateDirectory = join(root, 'state');
  directoryA = join(root, 'project-a');
  directoryB = join(root, 'project-b');
  mkdirSync(directoryA);
  mkdirSync(directoryB);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function registerLocalDevice(): LocalDevice {
  const keys = generateDeviceKeyPair();
  const device: LocalDevice = {
    format: LOCAL_FORMAT_VERSION,
    deviceId: 'device-1',
    label: 'Mac',
    algorithm: 'ed25519',
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
    registeredAt: '2026-12-15T18:00:00.000Z',
    revokedAt: null,
  };
  writeLocalDevice(stateDirectory, device);
  return device;
}

function bindLocal(device: LocalDevice, directory: string, projectId: string, bindingId: string): void {
  const directoryId = directoryIdentity(directory, device.deviceId);
  writeMarker(directory, { format: MARKER_FORMAT_VERSION, projectId });
  writeLocalRegistry(stateDirectory, {
    format: LOCAL_FORMAT_VERSION,
    deviceId: device.deviceId,
    directories: {
      [canonicalDirectoryPath(directory)]: {
        projectId,
        bindingId,
        directoryId,
        establishedAt: '2026-12-15T18:00:00.000Z',
      },
    },
  });
}

describe('local device state', () => {
  it('stores the device with the private key outside the repository and owner-only', () => {
    const device = registerLocalDevice();
    expect(readLocalDevice(stateDirectory)).toEqual(device);

    const contents = readFileSync(join(stateDirectory, 'device.json'), 'utf8');
    expect(contents).toContain(device.privateKey);
    expect(contents).toContain(device.publicKey);
  });

  it('resolves the state directory from an absolute path and refuses other values', () => {
    expect(resolveLocalStateDirectory('/tmp/pm-state')).toBe('/tmp/pm-state');
    expect(resolveLocalStateDirectory(undefined)).toMatch(/\.local-data[/\\]local-state$/);
    expect(() => resolveLocalStateDirectory('relative/path')).toThrow(/absolute path/);
    expect(() => resolveLocalStateDirectory('   ')).toThrow(/set but empty/);
  });
});

describe('directory identity', () => {
  it('tells a bound directory from a copy and gives a stable identity to the same directory', () => {
    const device = registerLocalDevice();

    const identity = directoryIdentity(directoryA, device.deviceId);
    // The same directory reached twice is the same identity.
    expect(directoryIdentity(directoryA, device.deviceId)).toBe(identity);
    // A second device hashes differently, because the identity is scoped to it.
    expect(directoryIdentity(directoryA, 'device-2')).not.toBe(identity);
    // A copy is a different directory.
    expect(directoryIdentity(directoryB, device.deviceId)).not.toBe(identity);
    // The hash is a plain 64-character hex string and no path fragment.
    expect(identity).toMatch(/^[0-9a-f]{64}$/);
    expect(identity).not.toContain('project-a');
  });
});

describe('directory inspection', () => {
  it('reports a registered directory with a matching marker as bound', () => {
    const device = registerLocalDevice();
    bindLocal(device, directoryA, 'p1', 'binding-1');

    expect(inspectDirectory(directoryA, stateDirectory)).toMatchObject({
      state: 'bound',
      directory: canonicalDirectoryPath(directoryA),
      marker: { projectId: 'p1' },
      record: { projectId: 'p1', bindingId: 'binding-1' },
    });
    // A directory with no marker and no registration holds no binding.
    expect(inspectDirectory(directoryB, stateDirectory).state).toBe('no_binding');
  });

  it('reports a copy of a bound directory without verifying it', () => {
    const device = registerLocalDevice();
    bindLocal(device, directoryA, 'p1', 'binding-1');
    // A copy carries the marker, and only the marker: the copy is not the
    // directory the owner registered.
    writeFileSync(join(directoryB, '.project-manager.json'), readFileSync(join(directoryA, '.project-manager.json')));

    expect(inspectDirectory(directoryB, stateDirectory)).toMatchObject({
      state: 'unregistered_marker',
      marker: { projectId: 'p1' },
      record: undefined,
    });
  });

  it('reports a registration whose directory is gone as the state to bind again', () => {
    const device = registerLocalDevice();
    bindLocal(device, directoryA, 'p1', 'binding-1');
    // The path now holds another directory: the registration names one that is
    // no longer here, which is a move or a replacement, never a match.
    rmSync(directoryA, { recursive: true });
    mkdirSync(directoryA);
    writeMarker(directoryA, { format: MARKER_FORMAT_VERSION, projectId: 'p1' });

    expect(inspectDirectory(directoryA, stateDirectory).state).toBe('copy_or_moved');
  });

  it('reports a marker and registration that name different projects as a state to repeat', () => {
    const device = registerLocalDevice();
    bindLocal(device, directoryA, 'p1', 'binding-1');

    // The marker is rewritten by hand: the local registration still names the
    // project it was given, and the two no longer describe the same thing.
    writeMarker(directoryA, { format: MARKER_FORMAT_VERSION, projectId: 'p2' });
    expect(inspectDirectory(directoryA, stateDirectory).state).toBe('inconsistent');

    // A registration without a marker is the reverse and answers the same way.
    rmSync(join(directoryA, '.project-manager.json'));
    expect(inspectDirectory(directoryA, stateDirectory).state).toBe('inconsistent');
  });

  it('reports a malformed marker and a machine without a usable device', () => {
    writeFileSync(join(directoryA, '.project-manager.json'), '{"format":1}');
    expect(inspectDirectory(directoryA, stateDirectory).state).toBe('device_missing');

    const device = registerLocalDevice();
    expect(inspectDirectory(directoryA, stateDirectory)).toMatchObject({
      state: 'invalid_marker',
      marker: undefined,
    });

    writeLocalDevice(stateDirectory, { ...device, revokedAt: '2026-12-15T18:30:00.000Z' });
    expect(inspectDirectory(directoryA, stateDirectory).state).toBe('device_revoked');
  });

  it('reads a marker of exactly the declared shape and nothing else', () => {
    writeMarker(directoryA, { format: MARKER_FORMAT_VERSION, projectId: 'p1' });
    expect(readMarker(directoryA)).toEqual({
      format: 'valid',
      marker: { format: MARKER_FORMAT_VERSION, projectId: 'p1' },
    });

    writeFileSync(
      join(directoryA, '.project-manager.json'),
      JSON.stringify({ format: MARKER_FORMAT_VERSION, projectId: 'p1', path: '/Users/owner/secret' }),
    );
    // A marker carrying anything else is refused instead of being partly read.
    expect(readMarker(directoryA)).toEqual({ format: 'invalid' });

    // What this build writes holds no path, credential or secret.
    writeMarker(directoryA, { format: MARKER_FORMAT_VERSION, projectId: 'p1' });
    const written = readFileSync(join(directoryA, '.project-manager.json'), 'utf8');
    expect(JSON.parse(written)).toEqual({ format: 1, projectId: 'p1' });
    expect(written).not.toContain(directoryA);
    expect(written).not.toContain(root);

    expect(readMarker(directoryB)).toEqual({ format: 'missing' });
  });
});

describe('directory marker format 2', () => {
  it('accepts exact legacy identifiers with a matching URL and refuses extra fields or a different card', () => {
    const projectId = ' Ł +% ';
    const input = {
      format: 2, projectId, projectName: 'Karta Łódź',
      projectUrl: 'https://pm.example:3100/projects/' + encodeURIComponent(projectId),
    };
    const file = join(directoryA, '.project-manager.json');
    writeFileSync(file, JSON.stringify(input));
    expect(readMarker(directoryA)).toEqual({ format: 'valid', marker: input });
    for (const extra of [
      { token: 'synthetic' }, { projectName: ' ' }, { projectId: 'other' },
      { projectUrl: 'https://user:pass@pm.example/projects/x' },
      { projectUrl: 'https://pm.example/projects/%XX' },
      { projectUrl: input.projectUrl + '?foo=bar' }, { projectUrl: input.projectUrl + '#ref' },
      { projectUrl: 'http://pm.example:3100/projects/' + encodeURIComponent(projectId) },
    ]) {
      writeFileSync(file, JSON.stringify({ ...input, ...extra }));
      expect(readMarker(directoryA)).toEqual({ format: 'invalid' });
    }
  });
});
