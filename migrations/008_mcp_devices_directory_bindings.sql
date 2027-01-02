-- Eighth numbered migration: the MCP devices, the directory bindings they
-- attest, the owner's approval of each change and the single-use challenge that
-- authorises one verification.
--
-- Existing projects, their metadata, field versions, steps, history, command
-- registers and MCP client tokens stay untouched.
--
-- Two boundaries are why the tables look like this.
--
--   * Registration and binding are owner decisions, not local side effects. The
--     helper on the owner's machine asks over HTTPS, with its MCP client token.
--     The row records that client, an idempotency key and the exact facts. The
--     effect appears only after the owner approves that row on this server, with
--     their password. Access to the helper, its files or its private key is not
--     a confirmation, and a lost response is the same request rather than a new
--     one.
--   * A device row holds the public key and nothing else. The private key, the
--     canonical paths and the directory identities of the owner's machine stay
--     in the local state directory, outside this database and outside the
--     repository.
--
-- A binding names one project, one registered device and one opaque directory
-- identity. The identity is a hash computed on the device, so no path is ever
-- stored here. At most one binding per device and directory is active at a time:
-- rewiring a directory supersedes its previous row, while every other directory
-- keeps its own binding and the project card is never modified.
--
-- A challenge is a short-lived, single-use value bound to one authenticated MCP
-- client token and one project. It is consumed by the verification it
-- authorises, so the challenge that confirmed one read cannot confirm a second
-- operation. The purpose is validated by the application, because the write
-- purposes belong to a later task and must not need a table rebuild.

CREATE TABLE mcp_owner_approval (
  id TEXT PRIMARY KEY NOT NULL,
  operation TEXT NOT NULL CHECK (operation IN ('register_device', 'bind_directory')),
  -- The exact facts the owner is asked to approve, as canonical JSON. The
  -- approval is bound to this content: the same identifier with different
  -- content is a different request.
  payload TEXT NOT NULL,
  -- SHA-256 of `payload`, so a changed payload cannot pass as an approved one.
  fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64),
  -- What the owner reads before deciding. It names the operation and its data,
  -- never a secret.
  summary TEXT NOT NULL CHECK (length(trim(summary)) BETWEEN 1 AND 1000),
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  decided_at TEXT,
  decision TEXT CHECK (decision IS NULL OR decision IN ('approved', 'declined')),
  -- Set only when an approved request could not be applied, for example
  -- because the device was revoked between the request and the owner
  -- decision. The decision stays on record; no device or binding is created,
  -- and the helper reads this to refuse writing local state.
  effect_refusal TEXT CHECK (effect_refusal IS NULL OR effect_refusal IN ('device_revoked', 'device_unknown')),
  -- The MCP client that submitted the request. Status reads answer only this
  -- client; another token cannot observe or continue it.
  token_id TEXT NOT NULL REFERENCES mcp_client_token (id),
  -- The helper's idempotency key. The same client and key return this row; a
  -- changed payload under the same key is rejected instead of stored again.
  request_key TEXT NOT NULL CHECK (length(request_key) BETWEEN 8 AND 128),
  -- A decided approval keeps its decision; an undecided one can never hold both.
  CHECK ((decided_at IS NULL AND decision IS NULL) OR (decided_at IS NOT NULL AND decision IS NOT NULL)),
  -- A refused effect is a decided, approved request and nothing else.
  CHECK (effect_refusal IS NULL OR decision = 'approved')
);

CREATE UNIQUE INDEX mcp_owner_approval_request
  ON mcp_owner_approval (token_id, request_key);

CREATE INDEX mcp_owner_approval_pending
  ON mcp_owner_approval (created_at DESC, id ASC)
  WHERE decision IS NULL;

CREATE TABLE mcp_device (
  id TEXT PRIMARY KEY NOT NULL,
  label TEXT NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  key_algorithm TEXT NOT NULL CHECK (key_algorithm = 'ed25519'),
  -- The base64url SPKI DER of the public key. A key can never name two devices.
  public_key TEXT NOT NULL UNIQUE CHECK (length(public_key) BETWEEN 32 AND 512),
  registered_at TEXT NOT NULL,
  -- The owner approval that created this row. Every device in this table is one
  -- the owner approved; an unapproved request never gets this far.
  approval_id TEXT NOT NULL UNIQUE REFERENCES mcp_owner_approval (id),
  -- NULL while the device may still confirm bindings; a non-NULL value makes
  -- every later verification fail, in a new session and in one already open.
  revoked_at TEXT
);

CREATE TABLE project_directory_binding (
  id TEXT PRIMARY KEY NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES mcp_device (id),
  -- The opaque, 64-character identity hash computed from the device, the
  -- canonical directory path and the directory's file-system identity.
  directory_id TEXT NOT NULL CHECK (length(directory_id) = 64),
  established_at TEXT NOT NULL,
  approval_id TEXT NOT NULL UNIQUE REFERENCES mcp_owner_approval (id),
  -- Set when the owner binds the same directory to another project; the row
  -- stays for history and no longer confirms anything.
  superseded_at TEXT
);

-- One active binding per directory. The partial index is what makes a second
-- active row for the same device and directory unrepresentable.
CREATE UNIQUE INDEX project_directory_binding_active
  ON project_directory_binding (device_id, directory_id)
  WHERE superseded_at IS NULL;

CREATE INDEX project_directory_binding_project
  ON project_directory_binding (project_id);

CREATE TABLE mcp_binding_challenge (
  id TEXT PRIMARY KEY NOT NULL,
  token_id TEXT NOT NULL REFERENCES mcp_client_token (id) ON DELETE CASCADE,
  purpose TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  nonce TEXT NOT NULL UNIQUE CHECK (length(nonce) BETWEEN 16 AND 128),
  issued_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  -- Set by the verification the challenge authorised; a second verification
  -- with the same challenge is refused.
  consumed_at TEXT
);

CREATE INDEX mcp_binding_challenge_token
  ON mcp_binding_challenge (token_id, issued_at DESC);
