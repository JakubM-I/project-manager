-- Tenth numbered migration: creation authorship, the optional source-project
-- reference, and the single-use owner confirmation a protected MCP create waits
-- for.
--
-- Existing projects, create snapshots, field versions, steps, history, command
-- registers, tokens, devices, bindings, challenges and write confirmations stay
-- untouched. Author columns added here stay nullable so a project stored before
-- this version keeps the identity it already recorded: the owner id `owner` is
-- marked as the owner, and any other stored id stays without a guessed type.
-- The source reference is empty for every existing card.

ALTER TABLE projects ADD COLUMN created_by_type TEXT;
ALTER TABLE projects ADD COLUMN created_by_name TEXT;
ALTER TABLE projects ADD COLUMN source_project_id TEXT REFERENCES projects (id);

UPDATE projects
SET created_by_type = 'owner'
WHERE created_by = 'owner';

-- SQLite cannot add a CHECK with ALTER TABLE, so self-reference is refused by
-- triggers. The foreign key above refuses an unknown source id.
CREATE TRIGGER projects_source_not_self_insert
BEFORE INSERT ON projects
FOR EACH ROW
WHEN NEW.source_project_id IS NOT NULL AND NEW.source_project_id = NEW.id
BEGIN
  SELECT RAISE(ABORT, 'a project cannot be its own source');
END;

CREATE TRIGGER projects_source_not_self_update
BEFORE UPDATE OF source_project_id ON projects
FOR EACH ROW
WHEN NEW.source_project_id IS NOT NULL AND NEW.source_project_id = NEW.id
BEGIN
  SELECT RAISE(ABORT, 'a project cannot be its own source');
END;

CREATE INDEX projects_source_project_id ON projects (source_project_id);

-- One pending or settled confirmation of a protected MCP create.
--
-- The row binds the authenticated client, the operation, the normalized
-- proposal, the optional source id and the agreed duplicate candidates. There
-- is no project id: the card does not exist until the owner accepts. Nothing is
-- written to the registry while the decision is pending. A replayed acceptance
-- cannot authorise a second create: the row is consumed with the effect, and a
-- later call with the same idempotency key is answered from the create register.
CREATE TABLE mcp_create_confirmation (
  id TEXT PRIMARY KEY NOT NULL,
  token_id TEXT NOT NULL REFERENCES mcp_client_token (id) ON DELETE CASCADE,
  operation TEXT NOT NULL CHECK (operation = 'create_project'),
  fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64),
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  decided_at TEXT,
  decision TEXT CHECK (
    decision IS NULL
    OR decision IN ('accepted', 'declined', 'cancelled', 'expired', 'unconfirmed', 'invalid')
  ),
  consumed_at TEXT,
  CHECK ((decided_at IS NULL AND decision IS NULL) OR (decided_at IS NOT NULL AND decision IS NOT NULL)),
  CHECK (consumed_at IS NULL OR decision = 'accepted')
);

CREATE INDEX mcp_create_confirmation_token
  ON mcp_create_confirmation (token_id, created_at DESC);
