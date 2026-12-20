import type { ProjectHistoryEntryView } from '../projects/history.js';
import type { ProjectCardView, ProjectLink, ProjectStatus } from '../projects/project.js';
import type { ProjectStepSummary, ProjectStepView } from '../projects/step.js';

/**
 * The card as one MCP read answers with it.
 *
 * It is the owner's context, not the editing machinery: the card's field
 * versions and its order version exist so an editor can detect a conflict, and
 * no reader of the agent channel acts on them. Everything the owner reads on
 * the card is here, in the same shape the panel received it, so the two
 * channels cannot describe a project differently.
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
  };
  /** Creation time as an ISO 8601 UTC string, or `null` for earlier records. */
  readonly createdAt: string | null;
  /** Owner id recorded with the creation, or `null` for earlier records. */
  readonly createdBy: string | null;
  /** Progress and the next open step, derived by the same rule the card uses. */
  readonly steps: ProjectStepSummary;
  /** Every step in the confirmed order, with its state and its own metadata. */
  readonly stepList: readonly ProjectStepView[];
  /** The history, newest entry first, with the current content of each entry. */
  readonly history: readonly ProjectHistoryEntryView[];
  /**
   * Versions a later write must present. Added beside the earlier fields so an
   * existing reader still sees the same card values.
   */
  readonly versions: {
    readonly currentState: number;
    readonly status: number;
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
    details: { text: card.details.text, links: [...card.details.links] },
    createdAt: card.createdAt,
    createdBy: card.createdBy,
    steps: card.steps,
    stepList: [...card.stepList],
    history: [...card.history],
    versions: {
      currentState: card.versions.currentState.version,
      status: card.versions.status.version,
    },
  };
}
