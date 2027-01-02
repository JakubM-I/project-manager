import { expect, it } from 'vitest';
import { formatRelativeTime } from './format';

const NOW = Date.parse('2026-12-31T12:00:00.000Z');
const ago = (minutes: number) => formatRelativeTime(new Date(NOW - minutes * 60_000).toISOString(), NOW);
const HOUR = 60;
const DAY = 24 * HOUR;

it('says how long ago a change was', () => {
  expect([1, 59, HOUR, 23 * HOUR, 2 * DAY, 6 * DAY, 7 * DAY, 34 * DAY].map(ago)).toEqual([
    '1 min temu', '59 min temu', '1 godz. temu', '23 godz. temu',
    '2 dni temu', '6 dni temu', '1 tyg. temu', '4 tyg. temu',
  ]);
  expect([-5, 0, DAY].map(ago)).toEqual(['teraz', 'teraz', 'wczoraj']);
  expect(ago(35 * DAY)).toBe('26 lis 2026');
  expect(formatRelativeTime(null, NOW)).toBeNull();
  expect(formatRelativeTime('nie data', NOW)).toBeNull();
});
