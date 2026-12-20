-- Ninth numbered migration: agent identity on field versions and step writes,
-- and the single-use owner confirmation that a protected MCP write waits for.
--
-- Existing projects, field versions, steps, history, command registers, tokens,
-- devices, bindings and challenges stay untouched. Author columns added here
-- stay nullable so a write stored before this version keeps the identity it
-- already recorded: the owner id `owner` is marked as the owner, and any other
-- stored id stays without a guessed type.

ALTER TABLE project_field_version ADD COLUMN updated_by_type TEXT;
ALTER TABLE project_field_version ADD COLUMN updated_by_name TEXT;

UPDATE project_field_version
SET updated_by_type = 'owner'
WHERE version > 0 AND updated_by = 'owner';

ALTER TABLE project_step ADD COLUMN updated_by_type TEXT;
ALTER TABLE project_step ADD COLUMN updated_by_name TEXT;
ALTER TABLE project_step ADD COLUMN done_by_type TEXT;
ALTER TABLE project_step ADD COLUMN done_by_name TEXT;

UPDATE project_step
SET updated_by_type = 'owner'
WHERE updated_by = 'owner';

UPDATE project_step
SET done_by_type = 'owner'
WHERE done_by = 'owner';

-- One pending or settled confirmation of a protected MCP write.
--
-- The row binds the authenticated client, the project, the operation, the
-- normalized content, the versions the owner was shown, the project status at
-- the time of the form, and — for a bound directory — the binding the write
-- still has to re-check. Nothing is written to the project while the decision
-- is pending. A replayed acceptance cannot authorise a second write: the row
-- is consumed with the effect, and a later call with the same idempotency key
-- is answered from the command register instead.
CREATE TABLE mcp_write_confirmation (
  id TEXT PRIMARY KEY NOT NULL,
  token_id TEXT NOT NULL REFERENCES mcp_client_token (id) ON DELETE CASCADE,
  project_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64),
  payload TEXT NOT NULL,
  project_status TEXT NOT NULL,
  status_version INTEGER NOT NULL CHECK (status_version >= 0),
  mode TEXT NOT NULL CHECK (mode IN ('bound', 'propose')),
  binding_id TEXT,
  device_id TEXT,
  directory_id TEXT,
  challenge_nonce TEXT,
  -- The validity bounds of the authorization the form reserved, as they stood
  -- when the form opened. A decision taken after either bound has passed must
  -- be refused and needs a fresh credential and a fresh proposal.
  attestation_expires_at TEXT,
  challenge_expires_at TEXT,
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

CREATE INDEX mcp_write_confirmation_token
  ON mcp_write_confirmation (token_id, created_at DESC);
