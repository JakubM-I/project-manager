import { expect, it } from 'vitest';
import type { ProjectChange } from '../api';
import { changeText } from './changeText';

it('names a started step', () => {
  const change: ProjectChange = {
    at: '2026-12-31T09:00:00.000Z', author: null, kind: 'stepStarted',
    field: null, fieldValue: null, stepText: 'Migracja', text: null,
  };
  expect(changeText(change)).toBe('Rozpoczęto krok „Migracja”');
  expect(changeText({ ...change, stepText: null })).toBe('Rozpoczęto krok');
});
