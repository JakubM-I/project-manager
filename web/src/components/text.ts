/** Counts Unicode code points the way the server's limits do. */
export function countCharacters(value: string): number {
  return [...value].length;
}

/**
 * The first paragraph of a project's state, on one line.
 *
 * The state often opens with a sentence and continues with a bulleted list. Run
 * together, the bullets are unreadable, so the summary stops at the first blank
 * line; the card keeps the whole text.
 */
export function stateSummary(value: string | null): string | null {
  const [first = ''] = (value ?? '').trim().split(/\n\s*\n/);
  const summary = first.replace(/\s+/g, ' ').trim();
  return summary.length === 0 ? null : summary;
}

/**
 * Case-folds both the stored name and the typed fragment with Polish casing, so
 * `Ł`, `Ż` and `Ó` match their own lower-case forms instead of looking like a
 * different letter.
 */
export function foldForSearch(value: string): string {
  return value.toLocaleLowerCase('pl');
}
