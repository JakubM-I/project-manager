import type { ProjectStatus } from './project.js';

/**
 * The name search of the MCP read: the same rule the panel's list applies.
 *
 * S-002 asks for a fragment of the name, across every status, ignoring case, so
 * `zakończony` finds a project called `Projekt Zakończony` and `łąka` finds
 * `Łąka`. The fold lowercases with the Polish locale rather than `toLowerCase`,
 * because only the locale-aware form maps `Ł` to `ł`; `#toLowerCase` leaves `Ł`
 * as it is. Composition is normalized as well, so a name stored in decomposed
 * form matches the same text typed in composed form.
 *
 * Case is what is folded; a diacritic is part of the name. A project called
 * `Łódź` is therefore found by `łÓDŹ` and not by `lodz`, which is the behaviour
 * the published tool description states.
 *
 * The read itself — which rows exist and in what order — belongs to the project
 * repository, so this module stays a pure decision over the rows it is given.
 */

/** Upper bound on the accepted fragment, counted in Unicode code points. */
export const SEARCH_FRAGMENT_MAX_CHARACTERS = 200;

/**
 * How many matches one search answers with.
 *
 * A personal registry is small, but the answer must stay bounded whatever the
 * registry holds. When the limit is reached, {@link ProjectSearchResult.truncated}
 * says so and `totalMatches` still reports how many names actually matched, so a
 * caller can narrow the fragment instead of assuming the list is complete.
 */
export const PROJECT_SEARCH_LIMIT = 20;

/** One match: exactly what a caller needs to choose a project and read it by id. */
export interface ProjectSearchMatch {
  readonly id: string;
  readonly name: string;
  readonly status: ProjectStatus;
}

/** What one search answered, including whether the limit dropped anything. */
export interface ProjectSearchResult {
  readonly matches: readonly ProjectSearchMatch[];
  /** Every project whose name matched, before the limit. */
  readonly totalMatches: number;
  /** Whether the limit dropped at least one match. */
  readonly truncated: boolean;
}

/** One stored row the search reads: the three fields a match carries. */
export interface SearchableProject {
  readonly id: string;
  readonly name: string;
  readonly status: ProjectStatus;
}

/**
 * Folds one name or fragment for comparison.
 *
 * Composition is normalized first, so a name stored in decomposed form matches
 * the same text typed in composed form, and the Polish lowercase then maps both
 * cases of every letter the language distinguishes.
 */
export function foldForSearch(value: string): string {
  return value.normalize('NFC').toLocaleLowerCase('pl');
}

/** Characters a fragment may not contain: they would make the answer unreadable. */
const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/**
 * Reads the fragment of one search.
 *
 * Only a non-empty, bounded string without control characters is a search. A
 * missing, blank, over-long or non-string value is invalid input rather than an
 * empty search, because an empty fragment would match every project and would
 * not be a name lookup at all.
 */
export function readSearchFragment(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || CONTROL_CHARACTER.test(trimmed)) {
    return undefined;
  }
  return [...trimmed].length > SEARCH_FRAGMENT_MAX_CHARACTERS ? undefined : trimmed;
}

/**
 * Filters the given rows by name and applies the limit.
 *
 * The rows arrive in the registry order the list and the card use, so the
 * answer is deterministic without sorting here: two reads of the same registry
 * with the same fragment always answer the same order. Matching is a plain
 * substring test on the folded text, which is what "a fragment of the name"
 * means for a personal registry.
 */
export function matchProjects(
  rows: readonly SearchableProject[],
  fragment: string,
  limit: number = PROJECT_SEARCH_LIMIT,
): ProjectSearchResult {
  const bound = Number.isSafeInteger(limit) ? Math.max(0, limit) : PROJECT_SEARCH_LIMIT;
  const needle = foldForSearch(fragment);
  const matched = rows.filter((row) => foldForSearch(row.name).includes(needle));

  return {
    matches: matched.slice(0, bound),
    totalMatches: matched.length,
    truncated: matched.length > bound,
  };
}
