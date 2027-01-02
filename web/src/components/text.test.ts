import { expect, it } from 'vitest';
import { stateSummary } from './text';

it('keeps only the first paragraph of a state', () => {
  expect(stateSummary('Etap 2.\nW toku.\n\n• Punkt\n• Drugi')).toBe('Etap 2. W toku.');
  expect(stateSummary('Etap 2.\r\nW toku.\r\n\r\n• Punkt')).toBe('Etap 2. W toku.');
  expect(stateSummary('Etap 2.\n \t\n• Punkt')).toBe('Etap 2.');
  expect(stateSummary('\r\n\n  Jeden   akapit  ')).toBe('Jeden akapit');
  expect(stateSummary(' \n ')).toBeNull();
  expect(stateSummary(null)).toBeNull();
});
