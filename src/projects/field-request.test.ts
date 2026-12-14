import { describe, expect, it } from 'vitest';
import {
  fieldCommandOperation,
  fingerprintFieldCommand,
  readFieldCommand,
  readStatusCommand,
} from './field-request.js';

describe('field command validation', () => {
  it('trims the name and refuses an empty or oversized one', () => {
    expect(readFieldCommand('name', { value: '  Projekt  ', expectedVersion: 0 })).toEqual({
      field: 'name',
      expectedVersion: 0,
      name: 'Projekt',
    });
    expect(readFieldCommand('name', { value: '   ', expectedVersion: 0 })).toBeUndefined();
    expect(
      readFieldCommand('name', { value: 'a'.repeat(201), expectedVersion: 0 }),
    ).toBeUndefined();
    // The limit is counted in code points, so a surrogate pair is one character.
    expect(readFieldCommand('name', { value: '😀'.repeat(200), expectedVersion: 0 })).toBeDefined();
  });

  it('treats an empty optional text as cleared and keeps inner newlines', () => {
    expect(readFieldCommand('plan', { value: '  ', expectedVersion: 1 })).toEqual({
      field: 'plan',
      expectedVersion: 1,
      text: null,
    });
    expect(readFieldCommand('plan', { value: null, expectedVersion: 1 })).toEqual({
      field: 'plan',
      expectedVersion: 1,
      text: null,
    });
    expect(readFieldCommand('plan', { value: 'A\nB', expectedVersion: 1 })).toEqual({
      field: 'plan',
      expectedVersion: 1,
      text: 'A\nB',
    });
    expect(
      readFieldCommand('plan', { value: 'a'.repeat(4001), expectedVersion: 0 }),
    ).toBeUndefined();
  });

  it('refuses an unknown body key and a version that is not a whole number from zero', () => {
    expect(readFieldCommand('plan', { value: 'A', expectedVersion: 0, projectId: 'x' })).toBeUndefined();
    expect(readFieldCommand('plan', { value: 'A' })).toBeUndefined();
    expect(readFieldCommand('plan', { value: 'A', expectedVersion: -1 })).toBeUndefined();
    expect(readFieldCommand('plan', { value: 'A', expectedVersion: 1.5 })).toBeUndefined();
    expect(readFieldCommand('plan', { value: 'A', expectedVersion: '0' })).toBeUndefined();
  });

  it('requires every link to carry a label and an absolute http(s) address', () => {
    expect(
      readFieldCommand('details', {
        value: { text: 'Tekst', links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }] },
        expectedVersion: 0,
      }),
    ).toEqual({
      field: 'details',
      expectedVersion: 0,
      details: { text: 'Tekst', links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }] },
    });

    const bad = [
      { label: '', url: 'https://example.com' },
      { label: 'Bez adresu', url: '' },
      { label: 'Skrypt', url: 'javascript:alert(1)' },
      { label: 'Plik', url: 'file:///etc/passwd' },
      { label: 'Względny', url: '/projects' },
      { label: 'Dane', url: 'data:text/html,hi' },
    ];
    for (const link of bad) {
      expect(
        readFieldCommand('details', { value: { text: null, links: [link] }, expectedVersion: 0 }),
      ).toBeUndefined();
    }

    expect(
      readFieldCommand('details', {
        value: { text: null, links: [{ label: 'X', url: 'https://example.com', extra: 1 }] },
        expectedVersion: 0,
      }),
    ).toBeUndefined();
    expect(
      readFieldCommand('details', { value: { text: null, links: 'brak' }, expectedVersion: 0 }),
    ).toBeUndefined();
    // A section whose text key is absent is read as cleared, like the create contract's
    // optional fields, while a link without an address is always refused.
    expect(readFieldCommand('details', { value: { links: [] }, expectedVersion: 0 })).toEqual({
      field: 'details',
      expectedVersion: 0,
      details: { text: null, links: [] },
    });
  });

  it('keeps the editor order of the links', () => {
    const command = readFieldCommand('details', {
      value: {
        text: null,
        links: [
          { label: 'Drugi', url: 'https://example.com/2' },
          { label: 'Pierwszy', url: 'https://example.com/1' },
        ],
      },
      expectedVersion: 0,
    });
    expect(command?.field).toBe('details');
    if (command?.field !== 'details') {
      return;
    }
    expect(command.details.links.map((link) => link.label)).toEqual(['Drugi', 'Pierwszy']);
  });

  it('accepts only the four stored statuses', () => {
    expect(readStatusCommand({ value: 'paused', expectedVersion: 2 })).toEqual({
      field: 'status',
      expectedVersion: 2,
      status: 'paused',
    });
    expect(readStatusCommand({ value: 'archived', expectedVersion: 0 })).toBeUndefined();
    expect(readStatusCommand({ value: 'done' })).toBeUndefined();
  });

  it('fingerprints the project, field, version and value apart', () => {
    const first = readFieldCommand('plan', { value: 'A', expectedVersion: 0 });
    const same = readFieldCommand('plan', { value: ' A ', expectedVersion: 0 });
    const otherValue = readFieldCommand('plan', { value: 'B', expectedVersion: 0 });
    const otherVersion = readFieldCommand('plan', { value: 'A', expectedVersion: 1 });
    const otherField = readFieldCommand('description', { value: 'A', expectedVersion: 0 });
    if (
      first === undefined ||
      same === undefined ||
      otherValue === undefined ||
      otherVersion === undefined ||
      otherField === undefined
    ) {
      throw new Error('a fingerprint case was rejected');
    }

    // Surrounding whitespace normalizes to the same command.
    expect(fingerprintFieldCommand('p1', same)).toBe(fingerprintFieldCommand('p1', first));
    expect(fingerprintFieldCommand('p2', first)).not.toBe(fingerprintFieldCommand('p1', first));
    expect(fingerprintFieldCommand('p1', otherValue)).not.toBe(fingerprintFieldCommand('p1', first));
    expect(fingerprintFieldCommand('p1', otherVersion)).not.toBe(fingerprintFieldCommand('p1', first));
    expect(fingerprintFieldCommand('p1', otherField)).not.toBe(fingerprintFieldCommand('p1', first));
  });

  it('names the register operation after the field', () => {
    expect(fieldCommandOperation('status')).toBe('set_project_status');
    expect(fieldCommandOperation('plan')).toBe('set_project_field:plan');
    expect(fieldCommandOperation('plan')).not.toBe(fieldCommandOperation('details'));
  });
});
