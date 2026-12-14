import type { ProjectHistoryEntryView } from './history.js';
import type { ProjectStepSummary, ProjectStepVersion, ProjectStepView } from './step.js';

/**
 * The project record as the internal JSON API presents it, together with the
 * field rules the create and field routes enforce.
 *
 * The shape is deliberately flat: every reader (list and card) receives the
 * same fields, and a value the earlier schema never stored is `null` rather
 * than an invented default.
 */

/** Statuses the V1 schema and the create contract accept. */
export const PROJECT_STATUSES = ['planned', 'active', 'paused', 'done'] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

/** Upper bound on the trimmed name, counted in Unicode code points. */
export const NAME_MAX_CHARACTERS = 200;

/** Upper bound on each optional text field, counted in Unicode code points. */
export const OPTIONAL_TEXT_MAX_CHARACTERS = 4000;

/**
 * The card fields that carry their own version.
 *
 * The values are the spelling the client uses; the storage column or table for
 * each one is chosen in the repository. `details` covers the section text and
 * its ordered links, which are written together and therefore share a version.
 */
export const PROJECT_FIELDS = [
  'name',
  'description',
  'currentState',
  'plan',
  'details',
  'status',
] as const;

export type ProjectField = (typeof PROJECT_FIELDS)[number];

/** One saved link of the "Szczegóły i linki" section, in editor order. */
export interface ProjectLink {
  readonly label: string;
  readonly url: string;
}

/** The section text and its links, as the card reads and writes them. */
export interface ProjectDetails {
  readonly text: string | null;
  readonly links: readonly ProjectLink[];
}

/**
 * One field's version.
 *
 * Version `0` with no author and no time means no field command has ever
 * written the value: it came from the create call or from the schema before
 * this version. A written value always names who wrote it and when, in UTC.
 */
export interface ProjectFieldVersion {
  readonly version: number;
  readonly updatedAt: string | null;
  readonly updatedBy: string | null;
}

export type ProjectFieldVersions = Record<ProjectField, ProjectFieldVersion>;

/**
 * The stored value of one field, in the shape its command writes it: the name is
 * text, the optional texts are text or `null`, the details section is its text
 * plus links and the status is one of the four stored values.
 */
export type ProjectFieldValue = string | null | ProjectDetails | ProjectStatus;

export interface ProjectView {
  readonly id: string;
  readonly name: string;
  readonly status: ProjectStatus;
  /**
   * Trimmed description, or `null` when the field was omitted, empty or never
   * stored by the earlier schema.
   */
  readonly description: string | null;
  /** Trimmed current state with the same `null` rule as the description. */
  readonly currentState: string | null;
  /** Creation time as an ISO 8601 UTC string, or `null` for earlier records. */
  readonly createdAt: string | null;
  /** Owner id recorded with the creation, or `null` for earlier records. */
  readonly createdBy: string | null;
  /**
   * The next step and the progress, derived by the same rule the card uses.
   *
   * It is added beside the earlier fields, which keep their names, order and
   * null rules, so every existing reader still sees exactly what it saw before.
   */
  readonly steps: ProjectStepSummary;
}

/**
 * What the card reads: the list fields plus the fields only the card edits and
 * the version of every field, so one read is enough to open any editor.
 */
export interface ProjectCardView extends ProjectView {
  readonly plan: string | null;
  readonly details: ProjectDetails;
  readonly versions: ProjectFieldVersions;
  /** The steps in the confirmed order, as the card lists them. */
  readonly stepList: readonly ProjectStepView[];
  /** The version a reorder must present. */
  readonly stepOrder: ProjectStepVersion;
  /**
   * The history, newest entry first, with the stable id resolving a tie.
   *
   * It is added beside the earlier card fields, which keep their names and shapes,
   * so the same read opens the history composer and the list without a second call.
   */
  readonly history: readonly ProjectHistoryEntryView[];
}

export function isProjectStatus(value: unknown): value is ProjectStatus {
  return typeof value === 'string' && (PROJECT_STATUSES as readonly string[]).includes(value);
}

export function isProjectField(value: unknown): value is ProjectField {
  return typeof value === 'string' && (PROJECT_FIELDS as readonly string[]).includes(value);
}

/**
 * The versions of a project no field command has written yet.
 *
 * Every field starts at the same unambiguous state, whether the project was
 * stored before this version or created afterwards.
 */
export function initialFieldVersions(): ProjectFieldVersions {
  return {
    name: { version: 0, updatedAt: null, updatedBy: null },
    description: { version: 0, updatedAt: null, updatedBy: null },
    currentState: { version: 0, updatedAt: null, updatedBy: null },
    plan: { version: 0, updatedAt: null, updatedBy: null },
    details: { version: 0, updatedAt: null, updatedBy: null },
    status: { version: 0, updatedAt: null, updatedBy: null },
  };
}
