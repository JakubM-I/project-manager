import type { ProjectChange } from './change.js';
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

/** One saved link of the "Technologie i szczegóły" section, in editor order. */
export interface ProjectLink {
  readonly label: string;
  readonly url: string;
}

/** The section text, its links and its technologies, sharing one version. */
export interface ProjectDetails {
  readonly text: string | null;
  readonly links: readonly ProjectLink[];
  /** The names in display order; an empty list means none are stored. */
  readonly technologies: readonly string[];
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
  /** Stored author type of the last write, or `null` when the record names none. */
  readonly updatedByType: 'owner' | 'agent' | null;
  /** Agent client name of the last write, or `null` for the owner and older rows. */
  readonly updatedByName: string | null;
}

export type ProjectFieldVersions = Record<ProjectField, ProjectFieldVersion>;

/**
 * The stored value of one field, in the shape its command writes it: the name is
 * text, the optional texts are text or `null`, the details section is its text
 * plus links and the status is one of the four stored values.
 */
export type ProjectFieldValue = string | null | ProjectDetails | ProjectStatus;

/** The source card of a derived project: the stored id and the name as it is now. */
export interface ProjectSourceReference {
  readonly id: string;
  readonly name: string;
}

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
  /** Stored author type of the creation, or `null` when the record names none. */
  readonly createdByType: 'owner' | 'agent' | null;
  /** Agent client name recorded at creation, or `null` for the owner and older rows. */
  readonly createdByName: string | null;
  /**
   * The source card this project was created from, with the source's current
   * name, or `null` when the owner named no source.
   */
  readonly source: ProjectSourceReference | null;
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
  /**
   * Terminal ids of this project's deleted history entries.
   *
   * The list carries ids only: no deleted text or metadata. An empty array means
   * the project has no deletions. The agent channel does not publish this field.
   */
  readonly deletedHistoryEntryIds: readonly string[];
}

export function isProjectStatus(value: unknown): value is ProjectStatus {
  return typeof value === 'string' && (PROJECT_STATUSES as readonly string[]).includes(value);
}

export function isProjectField(value: unknown): value is ProjectField {
  return typeof value === 'string' && (PROJECT_FIELDS as readonly string[]).includes(value);
}

/**
 * The register's spelling of each field.
 *
 * The version table names every field in the schema's own snake_case style, while
 * the API keeps the camelCase spelling the panel uses; this table is the only
 * place the two meet, so the field writes and the change read agree.
 */
export const FIELD_STORAGE_NAMES = {
  name: 'name',
  description: 'description',
  currentState: 'current_state',
  plan: 'plan',
  details: 'details',
  status: 'status',
} as const satisfies Record<ProjectField, string>;

/** The API field a stored register name stands for, or `undefined` when unknown. */
export function fieldFromStorageName(value: unknown): ProjectField | undefined {
  for (const field of PROJECT_FIELDS) {
    if (FIELD_STORAGE_NAMES[field] === value) {
      return field;
    }
  }
  return undefined;
}

/**
 * One row of the list or of the dashboard's "W realizacji" section: the list
 * fields plus the newest confirmed change of that project.
 *
 * It extends {@link ProjectView} instead of changing it, so the create, read and
 * card contracts keep their exact shape while the panel's summaries carry the
 * author and the time of the last write.
 */
export interface ProjectSummaryView extends ProjectView {
  readonly lastChange: ProjectChange | null;
}

/**
 * One entry of "Ostatnia aktywność": the project as it is now, together with the
 * stored change that put it there.
 */
export interface ProjectActivityItem {
  readonly projectId: string;
  readonly projectName: string;
  readonly projectStatus: ProjectStatus;
  readonly change: ProjectChange;
}

/**
 * The S-001 projection: how many projects the registry holds, the active ones in
 * registry order and the most recent distinct changes.
 *
 * The three parts come from the same read, so the header count, the cards and the
 * activity always describe one consistent registry.
 */
export interface ProjectDashboardView {
  readonly registryCount: number;
  readonly active: readonly ProjectSummaryView[];
  readonly activity: readonly ProjectActivityItem[];
}


/**
 * The versions of a project no field command has written yet.
 *
 * Every field starts at the same unambiguous state, whether the project was
 * stored before this version or created afterwards.
 */
/**
 * Author and time of a non-empty current state that still sits at version 0.
 *
 * Version 0 means no field command has written the value. When an agent supplied
 * that initial text at creation, the stored creation author and time describe it.
 * An empty state, an owner-created card and a record with no known author keep
 * the version's own empty metadata.
 */
export function initialCurrentStateMeta(card: {
  readonly currentState: string | null;
  readonly createdAt: string | null;
  readonly createdBy: string | null;
  readonly createdByType: 'owner' | 'agent' | null;
  readonly createdByName: string | null;
  readonly versions: { readonly currentState: { readonly version: number } };
}): {
  readonly updatedAt: string;
  readonly updatedBy: string;
  readonly updatedByType: 'agent';
  readonly updatedByName: string | null;
} | null {
  if (card.versions.currentState.version !== 0) {
    return null;
  }
  if (card.currentState === null || card.currentState.trim().length === 0) {
    return null;
  }
  if (card.createdByType !== 'agent' || card.createdBy === null || card.createdAt === null) {
    return null;
  }
  return {
    updatedAt: card.createdAt,
    updatedBy: card.createdBy,
    updatedByType: 'agent',
    updatedByName: card.createdByName,
  };
}

/**
 * Author and time of an initial "Technologie i szczegóły" section that still sits at
 * version 0.
 *
 * Version 0 means no field command has written the section. When an agent
 * supplied links or technologies at creation, the stored creation author and time describe
 * them, exactly as they describe an initial current state. An empty section, an
 * owner-created card and a record with no known author keep the version's own
 * empty metadata.
 */
export function initialDetailsMeta(card: {
  readonly details: ProjectDetails;
  readonly createdAt: string | null;
  readonly createdBy: string | null;
  readonly createdByType: 'owner' | 'agent' | null;
  readonly createdByName: string | null;
  readonly versions: { readonly details: { readonly version: number } };
}): {
  readonly updatedAt: string;
  readonly updatedBy: string;
  readonly updatedByType: 'agent';
  readonly updatedByName: string | null;
} | null {
  if (card.versions.details.version !== 0) {
    return null;
  }
  const hasText = card.details.text !== null && card.details.text.trim().length > 0;
  if (!hasText && card.details.links.length === 0 && card.details.technologies.length === 0) {
    return null;
  }
  if (card.createdByType !== 'agent' || card.createdBy === null || card.createdAt === null) {
    return null;
  }
  return {
    updatedAt: card.createdAt,
    updatedBy: card.createdBy,
    updatedByType: 'agent',
    updatedByName: card.createdByName,
  };
}

export function initialFieldVersions(): ProjectFieldVersions {  return {
    name: { version: 0, updatedAt: null, updatedBy: null, updatedByType: null, updatedByName: null },
    description: { version: 0, updatedAt: null, updatedBy: null, updatedByType: null, updatedByName: null },
    currentState: { version: 0, updatedAt: null, updatedBy: null, updatedByType: null, updatedByName: null },
    plan: { version: 0, updatedAt: null, updatedBy: null, updatedByType: null, updatedByName: null },
    details: { version: 0, updatedAt: null, updatedBy: null, updatedByType: null, updatedByName: null },
    status: { version: 0, updatedAt: null, updatedBy: null, updatedByType: null, updatedByName: null },
  };
}
