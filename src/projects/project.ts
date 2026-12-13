/**
 * The project record as the internal JSON API presents it, together with the
 * field rules the create route enforces.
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
}

export function isProjectStatus(value: unknown): value is ProjectStatus {
  return typeof value === 'string' && (PROJECT_STATUSES as readonly string[]).includes(value);
}
