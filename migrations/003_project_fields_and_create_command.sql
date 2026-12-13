-- Third numbered migration: the project fields the owner flow writes and the
-- idempotency record that lets a retried create replay its first result.
--
-- Existing rows keep their id, name and status. Every column added here stays
-- nullable so a project stored before this version answers `null` for the
-- fields its schema never wrote, including the creation date and author.
--
-- `created_by` records the authenticated principal that wrote the value. It is
-- deliberately not a foreign key to the single account: the same column later
-- carries an agent author's identity, which is not an account row.

ALTER TABLE projects ADD COLUMN description TEXT;
ALTER TABLE projects ADD COLUMN current_state TEXT;
ALTER TABLE projects ADD COLUMN created_at TEXT;
ALTER TABLE projects ADD COLUMN created_by TEXT;

-- The list reads every project newest first, then by id; the index carries both
-- keys in that order so the documented order needs no temporary sort.
CREATE INDEX projects_created_at_id ON projects (created_at DESC, id ASC);

-- One row per completed create command.
--
-- The key is unique per owner and operation, so the same spelling may be reused
-- by another owner or another kind of command. `project_id` is unique because a
-- single command creates exactly one project. The fingerprint records the
-- normalized request, so a replay with changed data can be told apart from an
-- identical retry, and the snapshot keeps the first answer the client received
-- even after later edits change the project row.
CREATE TABLE project_create_command (
  owner_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL CHECK (length(request_fingerprint) = 64),
  project_id TEXT NOT NULL UNIQUE REFERENCES projects (id),
  result_snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, operation, idempotency_key)
);
