import { describe, expect, it } from 'vitest';
import { foldedStepCount, moveNeedsUnfolding } from './stepCollapse';

const steps = (pattern: string) =>
  [...pattern].map((mark) => ({ state: mark === 'x' ? ('done' as const) : ('open' as const) }));

describe('folded steps (T2-13)', () => {
  it('keeps three completed steps visible and folds four', () => {
    expect(foldedStepCount(steps('xxxo'))).toBe(0);
    expect(foldedStepCount(steps('xxxxo'))).toBe(4);
    expect(foldedStepCount(steps('xxxxx'))).toBe(5);
    expect(foldedStepCount([])).toBe(0);
  });

  it('never folds a completed step below an open one', () => {
    expect(foldedStepCount(steps('oxxxx'))).toBe(0);
    expect(foldedStepCount(steps('xxxxox'))).toBe(4);
  });

  it('unfolds before a step would land among the folded ones', () => {
    expect(moveNeedsUnfolding(steps('xxxxoo'), 4, 3)).toBe(true);
    expect(moveNeedsUnfolding(steps('xxxxoo'), 5, 4)).toBe(false);
    expect(moveNeedsUnfolding(steps('xxxxox'), 5, 4)).toBe(true);
    expect(moveNeedsUnfolding(steps('xxxo'), 3, 2)).toBe(false);
  });
});
