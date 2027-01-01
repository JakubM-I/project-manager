import { OWNER_ID } from '../auth/sessions.js';
import type { SqliteDatabase } from '../db/database.js';
import {
  PROJECT_CHANGE_KINDS,
  changePriority,
  compareProjectChanges,
  type ProjectChange,
  type ProjectChangeAuthor,
  type ProjectChangeKind,
} from './change.js';
import { fieldFromStorageName } from './project.js';

/**
 * The newest confirmed change of every project, read in one statement.
 *
 * Every event this database stores is projected into the same row shape — the
 * project it belongs to, the stored UTC time, the stored author, the operation and
 * the stored text that operation produced — and one window function keeps the
 * newest row per project. The order inside that window is the documented order:
 * later time first, then the record that describes the operation most precisely,
 * then the stable key, then the record's own version — so at one instant the later
 * correction of one entry wins, and a second read always answers the same record.
 *
 * A record without a stored time is not a change and is left out; a record without
 * a stored author keeps the author absent instead of naming one.
 *
 * Step rows keep only their latest write, so a step's change is read from what the
 * row still evidences: a done step whose completion time equals its last write is
 * a completion, and any other written step is an update. Appending a step advances
 * the order version at the same instant, which the order row would also report; the
 * appended step itself carries more information and wins the tie.
 *
 * A field write also carries the value it stored, because the command register
 * keeps the confirmed result of every write. The value is read only when the
 * register recorded plain text (a status or a text field), so a section with links
 * reports the operation without repeating its content.
 *
 * The text of a history event is the text that event produced, never the entry's
 * current content: an entry carries what its author wrote and a correction carries
 * the content it left behind. A correction's author, time and text therefore always
 * describe the same record — the one the card's history section shows for it.
 *
 * The `priority` column resolves a tie inside one project. It is taken from the
 * same table the activity order uses ({@link changePriority}), so the two cannot
 * disagree about which record of one instant describes the change.
 */
const SELECT_NEWEST_CHANGES_SQL = `
  WITH events AS (
    SELECT
      projects.id AS project_id,
      projects.created_at AS at,
      projects.created_by_type AS author_type,
      projects.created_by AS author_id,
      projects.created_by_name AS author_name,
      'created' AS kind,
      ${changePriority('created')} AS priority,
      0 AS version_rank,
      NULL AS field_name,
      NULL AS field_value,
      NULL AS step_text,
      NULL AS entry_text,
      'created' AS sort_key
    FROM projects
    WHERE projects.created_at IS NOT NULL

    UNION ALL

    SELECT
      versions.project_id,
      versions.updated_at,
      versions.updated_by_type,
      versions.updated_by,
      versions.updated_by_name,
      'field',
      ${changePriority('field')},
      0,
      versions.field,
      (
        -- The confirmed value that write recorded, when the register keeps it as
        -- plain text. A section with links answers JSON and is left out; the
        -- subquery takes one row, so a field version can never fan the event out.
        SELECT NULLIF(json_extract(commands.result_snapshot, '$.value'), '')
        FROM project_field_command AS commands
        WHERE commands.project_id = versions.project_id
          AND json_valid(commands.result_snapshot)
          AND json_extract(commands.result_snapshot, '$.field') = versions.field
          AND json_extract(commands.result_snapshot, '$.version.version') = versions.version
          AND json_type(commands.result_snapshot, '$.value') = 'text'
        ORDER BY commands.created_at DESC, commands.idempotency_key ASC
        LIMIT 1
      ),
      NULL,
      NULL,
      versions.field
    FROM project_field_version AS versions
    WHERE versions.version > 0 AND versions.updated_at IS NOT NULL

    UNION ALL

    SELECT
      steps.project_id,
      steps.created_at,
      NULL,
      steps.created_by,
      NULL,
      'stepAdded',
      ${changePriority('stepAdded')},
      0,
      NULL,
      NULL,
      steps.text,
      NULL,
      steps.id
    FROM project_step AS steps
    WHERE steps.created_at IS NOT NULL

    UNION ALL

    SELECT
      steps.project_id,
      steps.updated_at,
      CASE
        WHEN steps.state = 'done' AND steps.done_at = steps.updated_at THEN steps.done_by_type
        WHEN steps.state = 'open' AND steps.started_at = steps.updated_at THEN steps.started_by_type
        ELSE steps.updated_by_type
      END,
      CASE
        WHEN steps.state = 'done' AND steps.done_at = steps.updated_at THEN steps.done_by
        WHEN steps.state = 'open' AND steps.started_at = steps.updated_at THEN steps.started_by
        ELSE steps.updated_by
      END,
      CASE
        WHEN steps.state = 'done' AND steps.done_at = steps.updated_at THEN steps.done_by_name
        WHEN steps.state = 'open' AND steps.started_at = steps.updated_at THEN steps.started_by_name
        ELSE steps.updated_by_name
      END,
      CASE
        WHEN steps.state = 'done' AND steps.done_at = steps.updated_at THEN 'stepDone'
        WHEN steps.state = 'open' AND steps.started_at = steps.updated_at THEN 'stepStarted'
        ELSE 'stepUpdated'
      END,
      CASE
        WHEN steps.state = 'done' AND steps.done_at = steps.updated_at
          THEN ${changePriority('stepDone')}
        WHEN steps.state = 'open' AND steps.started_at = steps.updated_at
          THEN ${changePriority('stepStarted')}
        ELSE ${changePriority('stepUpdated')}
      END,
      0,
      NULL,
      NULL,
      steps.text,
      NULL,
      steps.id
    FROM project_step AS steps
    WHERE steps.version > 0 AND steps.updated_at IS NOT NULL

    UNION ALL

    SELECT
      orders.project_id,
      orders.updated_at,
      NULL,
      orders.updated_by,
      NULL,
      'stepOrder',
      ${changePriority('stepOrder')},
      0,
      NULL,
      NULL,
      NULL,
      NULL,
      'order'
    FROM project_step_order AS orders
    WHERE orders.version > 0 AND orders.updated_at IS NOT NULL

    UNION ALL

    SELECT
      entries.project_id,
      entries.created_at,
      entries.author_type,
      entries.author_id,
      entries.author_name,
      'historyEntry',
      ${changePriority('historyEntry')},
      0,
      NULL,
      NULL,
      NULL,
      -- What the entry's own author wrote, so the text matches this author and time
      -- even after a correction replaced the entry's current content.
      entries.original_text,
      entries.id
    FROM project_history_entry AS entries
    WHERE entries.created_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM project_history_deletion AS deletions
        WHERE deletions.entry_id = entries.id
      )

    UNION ALL

    SELECT
      entries.project_id,
      corrections.created_at,
      corrections.author_type,
      corrections.author_id,
      corrections.author_name,
      'historyCorrection',
      ${changePriority('historyCorrection')},
      -- The version this correction produced. At one instant the later correction
      -- of the same entry is the newer record, which is also the one the card shows.
      corrections.version,
      NULL,
      NULL,
      NULL,
      -- The content this correction produced: what the next correction replaced, or
      -- the entry's current text when this correction is the newest one.
      COALESCE(
        (
          SELECT replaced.text
          FROM project_history_correction AS replaced
          WHERE replaced.entry_id = corrections.entry_id
            AND replaced.version = corrections.version + 1
        ),
        entries.text
      ),
      -- The entry id is the stable key: it keeps two corrections of different
      -- entries apart, while the version in the ranking resolves two corrections of
      -- one entry.
      corrections.entry_id
    FROM project_history_correction AS corrections
    JOIN project_history_entry AS entries ON entries.id = corrections.entry_id
    WHERE corrections.created_at IS NOT NULL
      AND NOT EXISTS (
        SELECT 1
        FROM project_history_deletion AS deletions
        WHERE deletions.entry_id = corrections.entry_id
      )
  ),
  ranked AS (
    SELECT
      events.*,
      ROW_NUMBER() OVER (
        PARTITION BY events.project_id
        ORDER BY
          events.at DESC,
          events.priority DESC,
          events.sort_key ASC,
          events.version_rank DESC
      ) AS rank
    FROM events
  )
  SELECT project_id, at, author_type, author_id, author_name, kind, field_name, field_value,
         step_text, entry_text
  FROM ranked
  WHERE rank = 1
`;

interface ChangeRow {
  project_id: string;
  at: string;
  author_type: string | null;
  author_id: string | null;
  author_name: string | null;
  kind: string;
  field_name: string | null;
  field_value: string | null;
  step_text: string | null;
  entry_text: string | null;
}

/** The kinds this projection can answer; anything else is a schema change. */
const KINDS: ReadonlySet<string> = new Set(PROJECT_CHANGE_KINDS);

/**
 * Who wrote a change whose record stores only the principal's id.
 *
 * The owner account has one fixed id, so an id equal to it is the owner's own
 * write. Any other id names a principal whose kind the record does not keep, and
 * that stays unknown instead of being guessed.
 */
function authorOf(row: ChangeRow): ProjectChangeAuthor | null {
  const id = row.author_id;
  if (id === null || id.length === 0) {
    return null;
  }
  if (row.author_type === 'owner' || row.author_type === 'agent') {
    return { type: row.author_type, id, name: row.author_name };
  }
  return { type: id === OWNER_ID ? 'owner' : null, id, name: null };
}

function toChange(row: ChangeRow): ProjectChange | undefined {
  if (!KINDS.has(row.kind)) {
    return undefined;
  }
  const field = row.field_name === null ? null : (fieldFromStorageName(row.field_name) ?? null);
  return {
    at: row.at,
    author: authorOf(row),
    kind: row.kind as ProjectChangeKind,
    field,
    fieldValue: row.field_value,
    stepText: row.step_text,
    text: row.entry_text,
  };
}

/** The newest confirmed change of every project that has one. */
export function readProjectChanges(database: SqliteDatabase): Map<string, ProjectChange> {
  const rows = database.prepare(SELECT_NEWEST_CHANGES_SQL).all() as ChangeRow[];
  const changes = new Map<string, ProjectChange>();
  for (const row of rows) {
    const change = toChange(row);
    if (change !== undefined) {
      changes.set(row.project_id, change);
    }
  }
  return changes;
}

/**
 * Orders two projects by their newest change for the activity list.
 *
 * The change order is the documented one; two projects whose changes compare equal
 * are ordered by their ids, so the list is identical on every read.
 */
export function compareActivityItems(
  left: { readonly projectId: string; readonly change: ProjectChange },
  right: { readonly projectId: string; readonly change: ProjectChange },
): number {
  const byChange = compareProjectChanges(left.change, right.change);
  if (byChange !== 0) {
    return byChange;
  }
  if (left.projectId === right.projectId) {
    return 0;
  }
  return left.projectId < right.projectId ? -1 : 1;
}

/**
 * Orders the project list: the latest change first, by the same rule as the
 * activity list. Projects without a stored change stay behind the others in the
 * order they arrived.
 */
export function compareByLastChange(
  left: { readonly id: string; readonly lastChange: ProjectChange | null },
  right: { readonly id: string; readonly lastChange: ProjectChange | null },
): number {
  if (left.lastChange === null || right.lastChange === null) {
    return Number(left.lastChange === null) - Number(right.lastChange === null);
  }
  return compareActivityItems(
    { projectId: left.id, change: left.lastChange },
    { projectId: right.id, change: right.lastChange },
  );
}
