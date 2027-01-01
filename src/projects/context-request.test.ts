import { describe, expect, it } from 'vitest';
import {
  fingerprintUpdateProjectContext,
  findStepConflicts,
  readUpdateProjectContextCommand,
} from './context-request.js';
import type { ProjectStepView } from './step.js';

function step(id: string, text: string): ProjectStepView {
  return {
    id,
    text,
    state: 'open',
    version: 0,
    createdAt: '2026-12-22T10:00:00.000Z',
    createdBy: 'owner',
    updatedAt: null,
    updatedBy: null,
    updatedByType: null,
    updatedByName: null,
    startedAt: null,
    startedBy: null,
    startedByType: null,
    startedByName: null,
    doneAt: null,
    doneBy: null,
    doneByType: null,
    doneByName: null,
  };
}

describe('update project context validation', () => {
  it('normalizes optional text, keeps newlines and requires at least one part', () => {
    expect(
      readUpdateProjectContextCommand({
        description: { value: '  Pierwszy akapit.\n\nDrugi akapit.  ', expectedVersion: 0 },
        plan: { value: null, expectedVersion: 1 },
      }),
    ).toEqual({
      description: { value: 'Pierwszy akapit.\n\nDrugi akapit.', expectedVersion: 0 },
      plan: { value: null, expectedVersion: 1 },
    });
    expect(
      readUpdateProjectContextCommand({
        plan: { value: '   ', expectedVersion: 0 },
      }),
    ).toEqual({
      plan: { value: null, expectedVersion: 0 },
    });
    expect(readUpdateProjectContextCommand({})).toBeUndefined();
    expect(readUpdateProjectContextCommand({ description: { value: 'Opis' } })).toBeUndefined();
    expect(
      readUpdateProjectContextCommand({
        description: { value: 'Opis', expectedVersion: 0, extra: true },
      }),
    ).toBeUndefined();
  });

  it('keeps append order and refuses an empty list, unknown keys and a bad state', () => {
    expect(
      readUpdateProjectContextCommand({
        appendSteps: {
          expectedOrderVersion: 0,
          steps: [
            { text: '  Pierwszy kamień  ', state: 'done' },
            { text: 'Drugi\nkamień', state: 'open' },
          ],
        },
      }),
    ).toEqual({
      appendSteps: {
        expectedOrderVersion: 0,
        steps: [
          { text: 'Pierwszy kamień', state: 'done' },
          { text: 'Drugi\nkamień', state: 'open' },
        ],
      },
    });
    expect(
      readUpdateProjectContextCommand({
        appendSteps: { expectedOrderVersion: 0, steps: [] },
      }),
    ).toBeUndefined();
    expect(
      readUpdateProjectContextCommand({
        appendSteps: {
          expectedOrderVersion: 0,
          steps: [{ text: 'Kamień', state: 'finished' }],
        },
      }),
    ).toBeUndefined();
    expect(
      readUpdateProjectContextCommand({
        extra: true,
        plan: { value: 'Plan', expectedVersion: 0 },
      }),
    ).toBeUndefined();
  });

  it('fingerprints omitted parts apart from present ones and keeps old field fingerprints unused', () => {
    const descriptionOnly = readUpdateProjectContextCommand({
      description: { value: 'Opis', expectedVersion: 0 },
    });
    const withPlan = readUpdateProjectContextCommand({
      description: { value: 'Opis', expectedVersion: 0 },
      plan: { value: 'Plan', expectedVersion: 0 },
    });
    const reordered = readUpdateProjectContextCommand({
      appendSteps: {
        expectedOrderVersion: 0,
        steps: [
          { text: 'B', state: 'open' },
          { text: 'A', state: 'done' },
        ],
      },
    });
    const originalOrder = readUpdateProjectContextCommand({
      appendSteps: {
        expectedOrderVersion: 0,
        steps: [
          { text: 'A', state: 'done' },
          { text: 'B', state: 'open' },
        ],
      },
    });
    expect(descriptionOnly).toBeDefined();
    expect(withPlan).toBeDefined();
    expect(reordered).toBeDefined();
    expect(originalOrder).toBeDefined();
    if (
      descriptionOnly === undefined ||
      withPlan === undefined ||
      reordered === undefined ||
      originalOrder === undefined
    ) {
      return;
    }
    const first = fingerprintUpdateProjectContext('p1', descriptionOnly);
    expect(first).toHaveLength(64);
    expect(fingerprintUpdateProjectContext('p1', descriptionOnly)).toBe(first);
    expect(fingerprintUpdateProjectContext('p1', withPlan)).not.toBe(first);
    expect(fingerprintUpdateProjectContext('p1', reordered)).not.toBe(
      fingerprintUpdateProjectContext('p1', originalOrder),
    );
    expect(fingerprintUpdateProjectContext('p2', descriptionOnly)).not.toBe(first);
  });

  it('reports exact duplicate step texts without approximate matching', () => {
    const existing = [step('s1', 'Pierwszy kamień')];
    expect(
      findStepConflicts(existing, [
        { text: 'Pierwszy kamień', state: 'open' },
        { text: 'Drugi kamień', state: 'done' },
        { text: 'Drugi kamień', state: 'open' },
      ]),
    ).toEqual([
      {
        proposedIndex: 0,
        text: 'Pierwszy kamień',
        existingId: 's1',
        existingPosition: 0,
        duplicateProposedIndex: null,
      },
      {
        proposedIndex: 2,
        text: 'Drugi kamień',
        existingId: null,
        existingPosition: null,
        duplicateProposedIndex: 1,
      },
    ]);
    expect(findStepConflicts(existing, [{ text: 'pierwszy kamień', state: 'open' }])).toEqual([]);
  });
});
