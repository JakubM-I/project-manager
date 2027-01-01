import type { ProjectField } from './project.js';

/**
 * The newest confirmed change of one project.
 *
 * A change is not a separate record: it is derived from the events this database
 * already stores — the creation of the project, a field or status version, a step
 * and its updates, the step order and the history entries and corrections. The
 * shape therefore names exactly what those records hold: `at` is the stored UTC
 * time, `author` is the stored identity (with `type` and `name` only where the
 * record stores them), and the remaining keys describe the operation so the
 * panel can name it without a second read.
 *
 * Nothing here is invented: an event without a stored time is not a change at
 * all, an event without a stored author has `author: null`, and a kind never
 * claims an operation the stored row does not evidence.
 */
export const PROJECT_CHANGE_KINDS = [
  'created',
  'field',
  'stepAdded',
  'stepUpdated',
  'stepStarted',
  'stepDone',
  'stepOrder',
  'historyEntry',
  'historyCorrection',
] as const;

export type ProjectChangeKind = (typeof PROJECT_CHANGE_KINDS)[number];

/** Who wrote the change, as the record stores it. */
export interface ProjectChangeAuthor {
  /**
   * The stored author type, or `null` when the record names none.
   *
   * History entries, field versions and step writes store the type and, for an
   * agent, the client name. A record that keeps only a principal id answers
   * `null` instead of guessing whether it was the owner or an agent.
   */
  readonly type: 'owner' | 'agent' | null;
  readonly id: string;
  readonly name: string | null;
}

export interface ProjectChange {
  /** The stored time of the change, as an ISO 8601 UTC string. */
  readonly at: string;
  readonly author: ProjectChangeAuthor | null;
  readonly kind: ProjectChangeKind;
  /** The field a `field` change wrote; `null` for every other kind. */
  readonly field: ProjectField | null;
  /**
   * The value that field write stored, when its recorded result is plain text or
   * a status; `null` for every other kind and for a section whose value is a text
   * plus links.
   */
  readonly fieldValue: string | null;
  /** The step's stored text for a step change; `null` for every other kind. */
  readonly stepText: string | null;
  /** The stored entry text of a `historyEntry`; `null` for every other kind. */
  readonly text: string | null;
}

/**
 * Which record wins when two changes of one project carry the same time.
 *
 * The numbers only resolve a tie; they never order changes written at different
 * instants. The read that selects the newest change of a project uses this same
 * table through {@link changePriority}, so the store and the activity order can
 * never disagree about which record of one instant describes the change.
 *
 * Every kind has its own number, so two records of different kinds never tie once
 * their time is equal, and the store's own key decides the remaining case.
 */
const CHANGE_PRIORITIES: Record<ProjectChangeKind, number> = {
  created: 0,
  field: 1,
  stepOrder: 2,
  stepAdded: 3,
  stepUpdated: 4,
  stepStarted: 5,
  stepDone: 6,
  historyEntry: 7,
  historyCorrection: 8,
};

export function changePriority(kind: ProjectChangeKind): number {
  return CHANGE_PRIORITIES[kind];
}

/**
 * Orders two projects' newest changes for the activity list: the later change
 * first, and for two changes written at the same instant the more specific record
 * first, so the order is fixed for every read.
 *
 * Two changes of different projects that still compare equal are ordered by the
 * caller with the project id, which makes the final order total.
 */
export function compareProjectChanges(left: ProjectChange, right: ProjectChange): number {
  if (left.at !== right.at) {
    return left.at > right.at ? -1 : 1;
  }
  return changePriority(right.kind) - changePriority(left.kind);
}
