/**
 * The history model every reader of a project uses.
 *
 * One entry keeps its stable id, the content its author wrote, the content that is
 * current now, a version that each correction raises, and the identity of its
 * author. A correction never replaces the entry's original content or the identity
 * of the original author, so a reader can always show both.
 */

/** Who wrote an entry or a correction. The panel can only produce `owner`. */
export type HistoryAuthorType = 'owner' | 'agent';

/**
 * Where a command came from.
 *
 * The panel writes `panel`, and the authenticated owner session is the only
 * source it can produce; `mcp` belongs to the agent transport of M-004.
 */
export type HistorySource = 'panel' | 'mcp';

/** Upper bound on an entry's text, counted in Unicode code points. */
export const HISTORY_TEXT_MAX_CHARACTERS = 4000;

/**
 * The identity recorded with one entry or correction.
 *
 * `id` is the authenticated author's id. `name` is the client name of an agent
 * when it is known, and is always `null` for the owner: the panel never invents an
 * agent identity for itself.
 */
export interface HistoryAuthor {
  readonly type: HistoryAuthorType;
  readonly id: string;
  readonly name: string | null;
}

/** Who issued one command, together with the channel it arrived on. */
export interface HistoryActor extends HistoryAuthor {
  readonly source: HistorySource;
}

/** The newest correction of one entry, apart from the content it produced. */
export interface ProjectHistoryCorrection {
  /** The entry version this correction produced. */
  readonly version: number;
  readonly author: HistoryAuthor;
  readonly source: HistorySource;
  /** Time of the correction as an ISO 8601 UTC string. */
  readonly createdAt: string;
}

/**
 * One entry as the card reads it.
 *
 * `text` is what readers see now, `originalText` is what its author wrote and is
 * present only once a correction replaced it. `author` and `createdAt` always
 * describe the entry itself, never the correction, which is why a corrected entry
 * still names who added it and when.
 */
export interface ProjectHistoryEntryView {
  readonly id: string;
  readonly text: string;
  /** The content before the first correction, or `null` when never corrected. */
  readonly originalText: string | null;
  /** `1` until the first correction, then one above the corrected version. */
  readonly version: number;
  readonly author: HistoryAuthor;
  readonly source: HistorySource;
  readonly createdAt: string;
  /** The newest correction, or `null` when the entry was never corrected. */
  readonly lastCorrection: ProjectHistoryCorrection | null;
}

export function isHistoryAuthorType(value: unknown): value is HistoryAuthorType {
  return value === 'owner' || value === 'agent';
}

export function isHistorySource(value: unknown): value is HistorySource {
  return value === 'panel' || value === 'mcp';
}

/**
 * The documented order of one project's history.
 *
 * Newest first by creation time, with the stable id resolving a tie between two
 * entries created in the same instant, so two reads of the same rows always answer
 * the same order.
 */
export function compareHistoryEntries(
  left: ProjectHistoryEntryView,
  right: ProjectHistoryEntryView,
): number {
  if (left.createdAt !== right.createdAt) {
    return left.createdAt < right.createdAt ? 1 : -1;
  }
  if (left.id === right.id) {
    return 0;
  }
  return left.id < right.id ? -1 : 1;
}
