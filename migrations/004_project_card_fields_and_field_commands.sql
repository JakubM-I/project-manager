-- Fourth numbered migration: the two card fields this task adds, the per-field
-- version register that turns a stale write into a conflict, the ordered link
-- list, and the idempotency record for one field or status command.
--
-- Existing rows keep their id, name, status, description, current state, creation
-- metadata and stored create results. The columns added here stay nullable, so a
-- project stored before this version answers `null` for the fields its schema
-- never wrote instead of an invented default.

ALTER TABLE projects ADD COLUMN plan TEXT;
ALTER TABLE projects ADD COLUMN details_text TEXT;

-- One row per project and field carries the version the next write must present.
--
-- The row starts at version 0 with no author and no time for both a project that
-- existed before this version and one created afterwards: the initial state is a
-- stored row, so "never written through a field command" is explicit instead of
-- being read as a missing row. The check keeps the pair honest — a version above
-- zero always names who wrote the value and when, in UTC.
CREATE TABLE project_field_version (
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  field TEXT NOT NULL
    CHECK (field IN ('name', 'description', 'current_state', 'plan', 'details', 'status')),
  version INTEGER NOT NULL CHECK (version >= 0),
  updated_at TEXT,
  updated_by TEXT,
  PRIMARY KEY (project_id, field),
  CHECK (
    (version = 0 AND updated_at IS NULL AND updated_by IS NULL)
    OR (version > 0 AND updated_at IS NOT NULL AND updated_by IS NOT NULL)
  )
);

INSERT INTO project_field_version (project_id, field, version)
SELECT projects.id, fields.field, 0
FROM projects
CROSS JOIN (
  SELECT 'name' AS field
  UNION ALL SELECT 'description'
  UNION ALL SELECT 'current_state'
  UNION ALL SELECT 'plan'
  UNION ALL SELECT 'details'
  UNION ALL SELECT 'status'
) AS fields;

-- The ordered links of the "Szczegóły i linki" section. They are written
-- together with the section text under the single `details` field version, so a
-- command that changes any link also changes the section version.
CREATE TABLE project_link (
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  label TEXT NOT NULL CHECK (length(label) > 0),
  url TEXT NOT NULL CHECK (length(url) > 0),
  PRIMARY KEY (project_id, position)
);

-- One row per completed field or status command.
--
-- The key is unique per owner and operation, where the operation names the field,
-- so the same spelling may be reused by another owner, another field or a create
-- command. The fingerprint records the normalized command — project, field,
-- expected version and value — so an identical retry replays the stored answer
-- while a changed command under the same key is refused. The snapshot keeps the
-- first answer even after later edits change the project row.
CREATE TABLE project_field_command (
  owner_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects (id),
  request_fingerprint TEXT NOT NULL CHECK (length(request_fingerprint) = 64),
  result_snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, operation, idempotency_key)
);
