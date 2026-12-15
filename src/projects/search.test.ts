import { describe, expect, it } from 'vitest';
import {
  PROJECT_SEARCH_LIMIT,
  SEARCH_FRAGMENT_MAX_CHARACTERS,
  foldForSearch,
  matchProjects,
  readSearchFragment,
  type SearchableProject,
} from './search.js';

const PROJECTS: readonly SearchableProject[] = [
  { id: 'p1', name: 'Projekt Łąka', status: 'active' },
  { id: 'p2', name: 'PROJEKT ZAKOŃCZONY', status: 'done' },
  { id: 'p3', name: 'Projekt planowany', status: 'planned' },
  { id: 'p4', name: 'Wstrzymany projekt', status: 'paused' },
  { id: 'p5', name: 'Inny temat', status: 'active' },
];

describe('project name search', () => {
  it('matches a fragment of the name in any status, ignoring case', () => {
    const result = matchProjects(PROJECTS, 'projekt');
    expect(result.matches.map((match) => match.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
    expect(result.totalMatches).toBe(4);
    expect(result.truncated).toBe(false);
  });

  it('folds the case of Polish letters but keeps their diacritics', () => {
    expect(matchProjects(PROJECTS, 'łąka').matches.map((match) => match.id)).toEqual(['p1']);
    expect(matchProjects(PROJECTS, 'ŁĄKA').matches.map((match) => match.id)).toEqual(['p1']);
    expect(matchProjects(PROJECTS, 'zakończony').matches.map((match) => match.id)).toEqual(['p2']);
    expect(matchProjects(PROJECTS, 'ZAKOŃCZONY').matches.map((match) => match.id)).toEqual(['p2']);

    // `#toLowerCase` leaves `Ł` as it is; the fold has to map it to `ł`.
    expect(foldForSearch('Ł')).toBe('ł');
    expect(foldForSearch('Zażółć Gęślą Jaźń')).toBe('zażółć gęślą jaźń');

    // The documented pair: case is ignored, an accent is not.
    const lodz: SearchableProject[] = [{ id: 'lodz', name: 'Łódź', status: 'active' }];
    expect(matchProjects(lodz, 'łÓDŹ').matches.map((match) => match.id)).toEqual(['lodz']);
    expect(matchProjects(lodz, 'Łódź').matches.map((match) => match.id)).toEqual(['lodz']);
    expect(matchProjects(lodz, 'lodz').matches).toEqual([]);
    expect(matchProjects(lodz, 'LODZ').matches).toEqual([]);
  });

  it('matches a name stored in decomposed form from a composed fragment', () => {
    const decomposed: SearchableProject[] = [{ id: 'd1', name: 'Zaz\u0307o\u0301łć', status: 'active' }];
    expect(matchProjects(decomposed, 'zażółć').matches.map((match) => match.id)).toEqual(['d1']);
  });

  it('keeps the given order and answers an empty match without choosing a project', () => {
    expect(matchProjects(PROJECTS, 'temat').matches.map((match) => match.id)).toEqual(['p5']);
    const none = matchProjects(PROJECTS, 'nie ma takiego');
    expect(none).toEqual({ matches: [], totalMatches: 0, truncated: false });
  });

  it('bounds the answer and says when the limit dropped matches', () => {
    const many: SearchableProject[] = Array.from({ length: PROJECT_SEARCH_LIMIT + 3 }, (_, index) => ({
      id: `p${index}`,
      name: `Projekt ${index}`,
      status: 'active' as const,
    }));

    const result = matchProjects(many, 'projekt');
    expect(result.matches).toHaveLength(PROJECT_SEARCH_LIMIT);
    expect(result.totalMatches).toBe(PROJECT_SEARCH_LIMIT + 3);
    expect(result.truncated).toBe(true);

    const exact = matchProjects(many.slice(0, PROJECT_SEARCH_LIMIT), 'projekt');
    expect(exact.matches).toHaveLength(PROJECT_SEARCH_LIMIT);
    expect(exact.truncated).toBe(false);
  });

  it('treats only a bounded, non-blank string as a fragment', () => {
    expect(readSearchFragment('  łąka ')).toBe('łąka');
    expect(readSearchFragment('')).toBeUndefined();
    expect(readSearchFragment('   ')).toBeUndefined();
    expect(readSearchFragment(42)).toBeUndefined();
    expect(readSearchFragment(undefined)).toBeUndefined();
    expect(readSearchFragment('a\u0000b')).toBeUndefined();
    expect(readSearchFragment('a'.repeat(SEARCH_FRAGMENT_MAX_CHARACTERS))).toBe(
      'a'.repeat(SEARCH_FRAGMENT_MAX_CHARACTERS),
    );
    expect(readSearchFragment('a'.repeat(SEARCH_FRAGMENT_MAX_CHARACTERS + 1))).toBeUndefined();
  });
});
