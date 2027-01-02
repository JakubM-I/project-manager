import type { ProjectHistoryEntryView } from '../projects/history.js';
import {
  NAME_MAX_CHARACTERS,
  initialCurrentStateMeta,
  initialDetailsMeta,
  type ProjectCardView,
  type ProjectLink,
  type ProjectStatus,
} from '../projects/project.js';
import type { ProjectStepSummary, ProjectStepView } from '../projects/step.js';

const CONTROL_CHARACTER = /[\u0000-\u001f\u007f]/;

/**
 * The card as one MCP read answers with it.
 *
 * Everything the owner reads on the card is here, in the same shape the panel
 * received it, so the two channels cannot describe a project differently. The
 * versions a later write must present sit beside those values.
 */
export interface McpProjectCardAnswer {
  readonly id: string;
  readonly name: string;
  readonly status: ProjectStatus;
  readonly description: string | null;
  readonly currentState: string | null;
  readonly plan: string | null;
  readonly details: {
    readonly text: string | null;
    readonly links: readonly ProjectLink[];
    readonly technologies: readonly string[];
  };
  /** Creation time as an ISO 8601 UTC string, or `null` for earlier records. */
  readonly createdAt: string | null;
  /** Owner id recorded with the creation, or `null` for earlier records. */
  readonly createdBy: string | null;
  /** Stored author type of the creation, or `null` when the record names none. */
  readonly createdByType: 'owner' | 'agent' | null;
  /** Agent client name recorded at creation, or `null` for the owner and older rows. */
  readonly createdByName: string | null;
  /** The source card with its current name, or `null` when the project has none. */
  readonly source: { readonly id: string; readonly name: string } | null;
  /** Progress and the next open step, derived by the same rule the card uses. */
  readonly steps: ProjectStepSummary;
  /** Every step in the confirmed order, with its state and its own metadata. */
  readonly stepList: readonly ProjectStepView[];
  /** The history, newest entry first, with the current content of each entry. */
  readonly history: readonly ProjectHistoryEntryView[];
  /**
   * Versions a later write must present. Added beside the earlier fields so an
   * existing reader still sees the same card values.
   *
   * `details` is the version of the "Technologie i szczegóły" section, which carries
   * its text and its ordered links together; a link command presents it and
   * receives the version it produced.
   */
  readonly versions: {
    readonly currentState: number;
    readonly status: number;
    readonly details: number;
    readonly description: number;
    readonly plan: number;
    readonly stepOrder: number;
  };
  /**
   * Author and time of the current state as the card shows them.
   *
   * Version 0 keeps its stored empty metadata unless an agent supplied a
   * non-empty initial state; then the creation author and time describe it.
   */
  readonly currentStateMeta: {
    readonly version: number;
    readonly updatedAt: string | null;
    readonly updatedBy: string | null;
    readonly updatedByType: 'owner' | 'agent' | null;
    readonly updatedByName: string | null;
  };
  /**
   * Author and time of the "Technologie i szczegóły" section as the card shows them.
   *
   * It follows the same rule as the current state: version 0 keeps its empty
   * metadata unless an agent supplied initial details or links, and every later
   * write answers the metadata of the version it stored.
   */
  readonly detailsMeta: {
    readonly version: number;
    readonly updatedAt: string | null;
    readonly updatedBy: string | null;
    readonly updatedByType: 'owner' | 'agent' | null;
    readonly updatedByName: string | null;
  };
}

/**
 * Reads the id of one card request.
 *
 * The id follows the shared card read exactly. That read treats an id as an
 * opaque string and looks it up by the value a caller already holds, so a
 * project stored before the UUID convention is still found by the identifier it
 * already had — including a long one. There is therefore no length bound and no
 * normalization here: the value is neither trimmed nor case-folded, because
 * either would change which project is asked for.
 *
 * Only a value that cannot be an identifier at all is invalid input, which is a
 * different answer from an identifier that simply names no project. A blank
 * value is the one such case: it can never be a stored id, and answering it as
 * `not_found` would suggest a project was searched for.
 */
export function readProjectId(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return undefined;
  }
  return raw;
}

/**
 * Reads the optional name a marker presents for comparison.
 *
 * The value is not trimmed for matching: surrounding spaces stay part of the
 * presented name. Only a non-empty well-formed string without control
 * characters, within the registration limit, is accepted. A wrong type, `null`
 * and whitespace alone are invalid input.
 */
export function readProjectName(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.isWellFormed()) {
    return undefined;
  }
  if (raw.trim().length === 0 || CONTROL_CHARACTER.test(raw)) {
    return undefined;
  }
  return [...raw].length > NAME_MAX_CHARACTERS ? undefined : raw;
}

/**
 * Projects one card read into the answer of the agent channel.
 *
 * The values are copied as read; nothing is defaulted, reordered or renamed, so
 * a field the store has never held stays `null` instead of becoming an invented
 * value.
 */
export function projectCardAnswer(card: ProjectCardView): McpProjectCardAnswer {
  return {
    id: card.id,
    name: card.name,
    status: card.status,
    description: card.description,
    currentState: card.currentState,
    plan: card.plan,
    details: { text: card.details.text, links: [...card.details.links],
      technologies: [...card.details.technologies],
    },
    createdAt: card.createdAt,
    createdBy: card.createdBy,
    createdByType: card.createdByType,
    createdByName: card.createdByName,
    source: card.source,
    steps: card.steps,
    stepList: [...card.stepList],
    history: [...card.history],
    versions: {
      currentState: card.versions.currentState.version,
      status: card.versions.status.version,
      details: card.versions.details.version,
      description: card.versions.description.version,
      plan: card.versions.plan.version,
      stepOrder: card.stepOrder.version,
    },
    currentStateMeta: currentStateMetaOf(card),
    detailsMeta: detailsMetaOf(card),
  };
}

function currentStateMetaOf(card: ProjectCardView): McpProjectCardAnswer['currentStateMeta'] {
  const initial = initialCurrentStateMeta(card);
  if (initial !== null) {
    return {
      version: 0,
      updatedAt: initial.updatedAt,
      updatedBy: initial.updatedBy,
      updatedByType: initial.updatedByType,
      updatedByName: initial.updatedByName,
    };
  }
  return {
    version: card.versions.currentState.version,
    updatedAt: card.versions.currentState.updatedAt,
    updatedBy: card.versions.currentState.updatedBy,
    updatedByType: card.versions.currentState.updatedByType,
    updatedByName: card.versions.currentState.updatedByName,
  };
}

function detailsMetaOf(card: ProjectCardView): McpProjectCardAnswer['detailsMeta'] {
  const initial = initialDetailsMeta(card);
  if (initial !== null) {
    return {
      version: 0,
      updatedAt: initial.updatedAt,
      updatedBy: initial.updatedBy,
      updatedByType: initial.updatedByType,
      updatedByName: initial.updatedByName,
    };
  }
  return {
    version: card.versions.details.version,
    updatedAt: card.versions.details.updatedAt,
    updatedBy: card.versions.details.updatedBy,
    updatedByType: card.versions.details.updatedByType,
    updatedByName: card.versions.details.updatedByName,
  };
}
