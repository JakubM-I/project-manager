-- Fifth numbered migration: the ordered steps of a project, the version of the
-- project's step order, and the idempotency record for one step command.
--
-- Existing projects, their metadata, field versions and command registers stay
-- untouched. A project stored before this version simply has no steps, which is
-- the same state a newly created project starts in.

-- One row per step. The id is stable and belongs to exactly one project; the
-- position is the confirmed order and is independent of the step's own version,
-- so reordering a step never invalidates an edit written against its earlier
-- state, and editing a step never invalidates a reorder.
--
-- A done step always names who finished it and when, in UTC; reopening clears
-- both, so an open step can never claim an execution it no longer has. The
-- version starts at 0 for a step that no command has changed yet: its creation
-- metadata already names the author and time.
CREATE TABLE project_step (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  text TEXT NOT NULL CHECK (length(trim(text)) > 0),
  state TEXT NOT NULL CHECK (state IN ('open', 'done')),
  version INTEGER NOT NULL CHECK (version >= 0),
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  updated_at TEXT,
  updated_by TEXT,
  done_at TEXT,
  done_by TEXT,
  UNIQUE (project_id, position),
  CHECK (
    (state = 'done' AND done_at IS NOT NULL AND done_by IS NOT NULL)
    OR (state = 'open' AND done_at IS NULL AND done_by IS NULL)
  ),
  CHECK (
    (version = 0 AND updated_at IS NULL AND updated_by IS NULL)
    OR (version > 0 AND updated_at IS NOT NULL AND updated_by IS NOT NULL)
  )
);

-- One row per project carries the version a reorder must present. It starts at
-- 0 with no author or time, exactly like a field version that no command has
-- written; adding a step or changing the order produces the next version.
CREATE TABLE project_step_order (
  project_id TEXT PRIMARY KEY REFERENCES projects (id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 0),
  updated_at TEXT,
  updated_by TEXT,
  CHECK (
    (version = 0 AND updated_at IS NULL AND updated_by IS NULL)
    OR (version > 0 AND updated_at IS NOT NULL AND updated_by IS NOT NULL)
  )
);

INSERT INTO project_step_order (project_id, version)
SELECT projects.id, 0
FROM projects;

-- One row per completed step command.
--
-- The key is unique per owner and operation, where the operation names the kind
-- of step command, so the same spelling may be reused by another owner, another
-- operation or a field command. The fingerprint records the normalized command —
-- project, step, expected version and value — so an identical retry replays the
-- stored answer while a changed command under the same key is refused. The
-- snapshot keeps the first answer even after later edits change the step.
CREATE TABLE project_step_command (
  owner_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects (id),
  request_fingerprint TEXT NOT NULL CHECK (length(request_fingerprint) = 64),
  result_snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, operation, idempotency_key)
);
