import type { HistoryAuthor, ProjectCardView, ProjectHistoryEntryView } from '../api';

/**
 * The history model of the card.
 *
 * An entry keeps its stable id, the content its author wrote and the content that
 * is current now, so a correction replaces what readers see without losing the
 * original. Two answers that arrive out of order are folded by entry version, so a
 * replayed answer can never roll a newer correction back.
 */

/** Upper bound on an entry's text, matching the server contract. */
export const HISTORY_TEXT_MAX_CHARACTERS = 4000;

/** One idempotency key and the command it was minted for. */
export interface HistoryCommandKey {
  readonly key: string;
  readonly fingerprint: string;
}

/** Counts Unicode code points the way the server's limits do. */
export function countCharacters(value: string): number {
  return [...value].length;
}

/** Trims one entry's text exactly as the server normalizes it. */
export function normalizeHistoryText(value: string): string {
  return value.trim();
}

/** Why one entry's text may not be saved, or `null` when it may. */
export function historyTextError(value: string): string | null {
  const trimmed = normalizeHistoryText(value);
  if (trimmed.length === 0) {
    return 'Podaj treść wpisu, żeby go zapisać.';
  }
  if (countCharacters(trimmed) > HISTORY_TEXT_MAX_CHARACTERS) {
    return `Treść wpisu może mieć najwyżej ${HISTORY_TEXT_MAX_CHARACTERS} znaków.`;
  }
  return null;
}

/** The command fingerprint of one append: its normalized text. */
export function addHistoryFingerprint(text: string): string {
  return JSON.stringify(['add', normalizeHistoryText(text)]);
}

/** The command fingerprint of one correction. */
export function historyCorrectionFingerprint(
  entryId: string,
  text: string,
  baseVersion: number,
): string {
  return JSON.stringify(['correct', entryId, normalizeHistoryText(text), baseVersion]);
}

/** The command fingerprint of one deletion. */
export function historyDeletionFingerprint(entryId: string, baseVersion: number): string {
  return JSON.stringify(['delete', entryId, baseVersion]);
}

/** Known deleted ids from both answers, without duplicates. */
export function mergeDeletedHistoryEntryIds(
  current: readonly string[] | undefined,
  incoming: readonly string[] | undefined,
): string[] {
  const ids = new Set<string>();
  for (const id of current ?? []) {
    ids.add(id);
  }
  for (const id of incoming ?? []) {
    ids.add(id);
  }
  return [...ids];
}

function withoutDeletedEntries(
  entries: readonly ProjectHistoryEntryView[],
  deleted: ReadonlySet<string>,
): ProjectHistoryEntryView[] {
  return entries.filter((entry) => !deleted.has(entry.id));
}

/** Whether the entry carries a correction of its original content. */
export function isCorrected(entry: ProjectHistoryEntryView): boolean {
  return entry.originalText !== null;
}

/**
 * The author label S-003 shows.
 *
 * The owner always reads as "Ty"; an agent reads as "Agent" with the client name
 * when it is known, so a stored agent type and its recorded name are what the
 * panel shows — never an identity the panel invents.
 */
export function authorLabel(author: HistoryAuthor): string {
  if (author.type === 'owner') {
    return 'Ty';
  }
  return author.name === null || author.name.trim().length === 0
    ? 'Agent'
    : `Agent · ${author.name}`;
}

/**
 * The instant one entry is ordered and dated by: its event, else its recording.
 *
 * The rule matches the server's, so a refresh never reorders what is shown.
 */
export function historyEntryTime(entry: {
  readonly occurredAt: string | null;
  readonly createdAt: string;
}): string {
  return entry.occurredAt ?? entry.createdAt;
}

/**
 * The order the history is displayed in.
 *
 * Newest event first: an entry is placed by the moment it describes, and an entry
 * without an event date keeps its recording time as that moment. The stable id
 * resolves a tie, which is the same rule the server applies, so a refresh never
 * reorders what is already shown.
 */
export function sortHistory(
  entries: readonly ProjectHistoryEntryView[],
): ProjectHistoryEntryView[] {
  return [...entries].sort((left, right) => {
    const leftTime = historyEntryTime(left);
    const rightTime = historyEntryTime(right);
    if (leftTime !== rightTime) {
      return leftTime < rightTime ? 1 : -1;
    }
    if (left.id === right.id) {
      return 0;
    }
    return left.id < right.id ? -1 : 1;
  });
}

/**
 * The history with one recorded entry folded in.
 *
 * The entry is replaced only when its version is at least the one already shown,
 * so a replayed answer from an earlier command never rolls a newer correction
 * back, while a fresh append still appears in its documented place.
 */
export function applyHistoryEffect(
  card: ProjectCardView,
  effect: ProjectHistoryEntryView,
): ProjectCardView {
  const deleted = new Set(card.deletedHistoryEntryIds ?? []);
  if (deleted.has(effect.id)) {
    return {
      ...card,
      history: sortHistory(withoutDeletedEntries(card.history, deleted)),
    };
  }
  const existing = card.history.find((entry) => entry.id === effect.id);
  if (existing !== undefined && existing.version > effect.version) {
    return card;
  }
  const next =
    existing === undefined
      ? [...card.history, effect]
      : card.history.map((entry) => (entry.id === effect.id ? effect : entry));
  return { ...card, history: sortHistory(withoutDeletedEntries(next, deleted)) };
}

/**
 * Folds a fresh card's history into the one on screen.
 *
 * Each entry is taken from the answer only when its version is at least the one
 * already shown, and an entry this session had not seen is added. A stale answer
 * therefore keeps every newer correction and never removes a known entry.
 */
export function mergeHistory(
  current: ProjectCardView,
  incoming: ProjectCardView,
): ProjectCardView {
  if (current.id !== incoming.id) {
    return current;
  }
  const deletedHistoryEntryIds = mergeDeletedHistoryEntryIds(
    current.deletedHistoryEntryIds,
    incoming.deletedHistoryEntryIds,
  );
  const deleted = new Set(deletedHistoryEntryIds);
  if (incoming.history.length === 0 && current.history.length === 0) {
    return { ...current, history: [], deletedHistoryEntryIds };
  }
  const byId = new Map<string, ProjectHistoryEntryView>();
  for (const entry of current.history) {
    byId.set(entry.id, entry);
  }
  for (const entry of incoming.history) {
    const existing = byId.get(entry.id);
    if (existing === undefined || entry.version >= existing.version) {
      byId.set(entry.id, entry);
    }
  }
  return {
    ...current,
    history: sortHistory(withoutDeletedEntries([...byId.values()], deleted)),
    deletedHistoryEntryIds,
  };
}
