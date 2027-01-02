import { countCharacters } from './text';

/** Upper bounds, matching the server contract. */
export const TECHNOLOGIES_MAX_COUNT = 40;
export const TECHNOLOGY_NAME_MAX_CHARACTERS = 40;

const FORBIDDEN_CHARACTER = /[\p{Cc}\u2028\u2029]/u;

/** The spelling two names are compared by: letter case never makes a second entry. */
function comparable(name: string): string {
  return name.trim().normalize('NFC').toLowerCase();
}

export function hasTechnology(names: readonly string[], name: string): boolean {
  return names.some((entry) => comparable(entry) === comparable(name));
}

/** The list a save would send: a typed name that was not added yet belongs to it. */
export function withPendingTechnology(names: readonly string[], pending: string): readonly string[] {
  const name = pending.trim();
  return name.length === 0 || hasTechnology(names, name) ? names : [...names, name];
}

/** Why a list may not be saved, or `null` when it may. */
export function technologiesError(names: readonly string[]): string | null {
  if (names.length > TECHNOLOGIES_MAX_COUNT) {
    return `Możesz zapisać najwyżej ${TECHNOLOGIES_MAX_COUNT} technologii.`;
  }
  if (names.some((name) => countCharacters(name.trim()) > TECHNOLOGY_NAME_MAX_CHARACTERS)) {
    return `Nazwa technologii może mieć najwyżej ${TECHNOLOGY_NAME_MAX_CHARACTERS} znaków.`;
  }
  if (names.some((name) => name.trim().length === 0 || FORBIDDEN_CHARACTER.test(name) || !name.isWellFormed())) {
    return 'Nazwa technologii zawiera niedozwolony znak.';
  }
  return null;
}
