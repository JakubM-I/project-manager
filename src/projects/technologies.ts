/**
 * The ordered technologies of one project card.
 *
 * The panel and the MCP tools read a list with the same rules, so both channels
 * store exactly the same names. The stored form is a JSON array, with SQL NULL
 * for the empty list.
 */

/** Upper bound on the number of technologies of one card. */
export const TECHNOLOGIES_MAX_COUNT = 40;

/** Upper bound on one name, counted in Unicode code points after trimming. */
export const TECHNOLOGY_NAME_MAX_CHARACTERS = 40;

/** Control characters and the two Unicode line separators: a name is one line. */
const FORBIDDEN_CHARACTER = /[\p{Cc}\u2028\u2029]/u;

/** The spelling two names are compared by: letter case never makes a second entry. */
function comparable(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

/**
 * Reads one list of names, or `undefined` when any of them breaks a rule.
 *
 * The order and the spelling are kept; only surrounding spaces are removed. A
 * list with a duplicate is refused as a whole instead of being shortened, so the
 * stored list is always the one that was sent.
 */
export function readTechnologies(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value) || value.length > TECHNOLOGIES_MAX_COUNT) {
    return undefined;
  }
  const names: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== 'string' || !entry.isWellFormed() || FORBIDDEN_CHARACTER.test(entry)) {
      return undefined;
    }
    const name = entry.trim();
    if (name.length === 0 || [...name].length > TECHNOLOGY_NAME_MAX_CHARACTERS) {
      return undefined;
    }
    const key = comparable(name);
    if (seen.has(key)) {
      return undefined;
    }
    seen.add(key);
    names.push(name);
  }
  return names;
}

/** The column value of one list. */
export function serializeTechnologies(names: readonly string[]): string | null {
  return names.length === 0 ? null : JSON.stringify(names);
}

/** The list one stored column value holds. */
export function parseTechnologies(stored: string | null): readonly string[] {
  if (stored === null) {
    return [];
  }
  const parsed: unknown = JSON.parse(stored);
  if (!isTechnologyList(parsed)) {
    throw new Error('The stored technologies are not a list of names.');
  }
  return parsed;
}

export function isTechnologyList(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

/** Whether two lists hold the same names in the same order. */
export function sameTechnologies(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((name, index) => name === right[index]);
}
