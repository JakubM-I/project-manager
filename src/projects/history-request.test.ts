import { describe, expect, it } from 'vitest';
import {
  fingerprintAddHistoryEntry,
  fingerprintCorrectHistoryEntry,
  fingerprintDeleteHistoryEntry,
  readAddHistoryCommand,
  readCorrectHistoryCommand,
  readDeleteHistoryCommand,
  readEntryId,
} from './history-request.js';

describe('history command validation', () => {
  it('trims an entry text and refuses an empty or oversized one', () => {
    expect(readAddHistoryCommand({ text: '  Wynik pracy  ' })).toEqual({ text: 'Wynik pracy' });
    expect(readAddHistoryCommand({ text: 'A\nB' })).toEqual({ text: 'A\nB' });
    expect(readAddHistoryCommand({ text: '   ' })).toBeUndefined();
    expect(readAddHistoryCommand({ text: '' })).toBeUndefined();
    expect(readAddHistoryCommand({ text: 'a'.repeat(4001) })).toBeUndefined();
    // The limit is counted in code points, so a surrogate pair is one character.
    expect(readAddHistoryCommand({ text: '😀'.repeat(4000) })).toEqual({ text: '😀'.repeat(4000) });
  });

  it('refuses an entry text that is not well-formed Unicode', () => {
    expect(readAddHistoryCommand({ text: '\uD800' })).toBeUndefined();
    expect(readCorrectHistoryCommand({ text: '\uDC00', expectedVersion: 1 })).toBeUndefined();
  });

  it('refuses an unknown body key and a missing text', () => {
    expect(readAddHistoryCommand({ text: 'A', expectedVersion: 0 })).toBeUndefined();
    expect(readAddHistoryCommand({ text: 'A', projectId: 'x' })).toBeUndefined();
    expect(readAddHistoryCommand({})).toBeUndefined();
    expect(readAddHistoryCommand(null)).toBeUndefined();
    expect(readAddHistoryCommand([])).toBeUndefined();
    expect(readAddHistoryCommand('A')).toBeUndefined();
  });

  it('requires a version from one upwards for a correction', () => {
    expect(readCorrectHistoryCommand({ text: 'Poprawa', expectedVersion: 1 })).toEqual({
      text: 'Poprawa',
      expectedVersion: 1,
    });
    expect(readCorrectHistoryCommand({ text: 'Poprawa', expectedVersion: 0 })).toBeUndefined();
    expect(readCorrectHistoryCommand({ text: 'Poprawa', expectedVersion: -1 })).toBeUndefined();
    expect(readCorrectHistoryCommand({ text: 'Poprawa', expectedVersion: 1.5 })).toBeUndefined();
    expect(readCorrectHistoryCommand({ text: 'Poprawa', expectedVersion: '1' })).toBeUndefined();
    expect(readCorrectHistoryCommand({ text: 'Poprawa' })).toBeUndefined();
    expect(readCorrectHistoryCommand({ text: 'Poprawa', expectedVersion: 1, field: 'plan' })).toBeUndefined();
  });

  it('accepts an entry id as an opaque string and rejects a broken one', () => {
    expect(readEntryId('6a9d1e0f-0000-4000-8000-000000000000')).toBe(
      '6a9d1e0f-0000-4000-8000-000000000000',
    );
    expect(readEntryId('')).toBeUndefined();
    expect(readEntryId('x'.repeat(201))).toBeUndefined();
    expect(readEntryId('\uD800')).toBeUndefined();
    expect(readEntryId(42)).toBeUndefined();
  });

  it('digests the normalized command so a retry shares it and a change does not', () => {
    const add = readAddHistoryCommand({ text: 'Wpis' });
    const same = readAddHistoryCommand({ text: '  Wpis  ' });
    const changed = readAddHistoryCommand({ text: 'Inny wpis' });
    if (add === undefined || same === undefined || changed === undefined) {
      throw new Error('the add command was rejected');
    }
    expect(fingerprintAddHistoryEntry('p1', add)).toBe(fingerprintAddHistoryEntry('p1', same));
    expect(fingerprintAddHistoryEntry('p1', add)).not.toBe(fingerprintAddHistoryEntry('p2', add));
    expect(fingerprintAddHistoryEntry('p1', add)).not.toBe(fingerprintAddHistoryEntry('p1', changed));

    const correct = readCorrectHistoryCommand({ text: 'Poprawa', expectedVersion: 1 });
    const newerBase = readCorrectHistoryCommand({ text: 'Poprawa', expectedVersion: 2 });
    if (correct === undefined || newerBase === undefined) {
      throw new Error('the correction command was rejected');
    }
    const first = fingerprintCorrectHistoryEntry('p1', 'e1', correct);
    expect(first).toBe(fingerprintCorrectHistoryEntry('p1', 'e1', correct));
    expect(first).not.toBe(fingerprintCorrectHistoryEntry('p1', 'e2', correct));
    expect(first).not.toBe(fingerprintCorrectHistoryEntry('p1', 'e1', newerBase));
  });

  it('accepts only an expected version for a deletion and fingerprints that exact command', () => {
    expect(readDeleteHistoryCommand({ expectedVersion: 1 })).toEqual({ expectedVersion: 1 });
    expect(readDeleteHistoryCommand({ expectedVersion: 0 })).toBeUndefined();
    expect(readDeleteHistoryCommand({ expectedVersion: 1.5 })).toBeUndefined();
    expect(readDeleteHistoryCommand({ expectedVersion: '1' })).toBeUndefined();
    expect(readDeleteHistoryCommand({})).toBeUndefined();
    expect(readDeleteHistoryCommand({ expectedVersion: 1, text: 'Wpis' })).toBeUndefined();
    expect(readDeleteHistoryCommand(null)).toBeUndefined();

    const first = readDeleteHistoryCommand({ expectedVersion: 2 });
    const same = readDeleteHistoryCommand({ expectedVersion: 2 });
    const newer = readDeleteHistoryCommand({ expectedVersion: 3 });
    if (first === undefined || same === undefined || newer === undefined) {
      throw new Error('the deletion command was rejected');
    }
    const digest = fingerprintDeleteHistoryEntry('p1', 'e1', first);
    expect(digest).toBe(fingerprintDeleteHistoryEntry('p1', 'e1', same));
    expect(digest).not.toBe(fingerprintDeleteHistoryEntry('p2', 'e1', first));
    expect(digest).not.toBe(fingerprintDeleteHistoryEntry('p1', 'e2', first));
    expect(digest).not.toBe(fingerprintDeleteHistoryEntry('p1', 'e1', newer));
  });
});
