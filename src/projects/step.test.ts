import { describe, expect, it } from 'vitest';
import { emptyStepSummary, summarizeSteps } from './step.js';

/**
 * The one rule both views use: the first open step in the confirmed order is
 * next, and the progress counts done steps against all steps.
 */
describe('summarizeSteps', () => {
  it('names the first open step and counts the done ones', () => {
    expect(
      summarizeSteps([
        { id: 'a', text: 'Pierwszy', state: 'done' },
        { id: 'b', text: 'Drugi', state: 'open' },
        { id: 'c', text: 'Trzeci', state: 'open' },
      ]),
    ).toEqual({ total: 3, done: 1, nextStep: { id: 'b', text: 'Drugi' } });
  });

  it('tells an empty list from a list whose every step is done', () => {
    const empty = summarizeSteps([]);
    const allDone = summarizeSteps([
      { id: 'a', text: 'Pierwszy', state: 'done' },
      { id: 'b', text: 'Drugi', state: 'done' },
    ]);
    expect(empty).toEqual({ total: 0, done: 0, nextStep: null });
    expect(allDone).toEqual({ total: 2, done: 2, nextStep: null });
    // The empty summary a project without rows answers is the same state.
    expect(emptyStepSummary()).toEqual(empty);
  });

  it('follows the given order rather than a done-before-open arrangement', () => {
    // A done step that was moved to the top does not hide the open one above it in
    // the list: the first open step in the confirmed order is still the next one.
    expect(
      summarizeSteps([
        { id: 'a', text: 'Wykonany na górze', state: 'done' },
        { id: 'b', text: 'Otwarty', state: 'open' },
      ]).nextStep,
    ).toEqual({ id: 'b', text: 'Otwarty' });
  });
});
