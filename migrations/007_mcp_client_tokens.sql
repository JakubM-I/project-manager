-- Seventh numbered migration: the MCP client tokens.
--
-- Existing projects, their metadata, field versions, steps, history and command
-- registers stay untouched. A token is issued, listed and revoked by a local
-- command in the installation owner's own process; nothing here is reachable
-- over HTTP or MCP.
--
-- A row stores a verifier and the client's display name, never the credential:
--
--   * `token_hash` is the SHA-256 digest of the random credential, in lowercase
--     hex. The credential itself exists only in the answer of the issuing
--     command, so reading this table cannot reconstruct it;
--   * `client_name` is the name shown for the client, trimmed and bounded;
--   * `issued_at` is the UTC time the credential was generated;
--   * `revoked_at` is the UTC time access was withdrawn, or NULL while the token
--     is active. A non-NULL value makes every later read fail, in a new session
--     and in one that is already open, without a restart.
CREATE TABLE mcp_client_token (
  id TEXT PRIMARY KEY NOT NULL,
  client_name TEXT NOT NULL CHECK (length(trim(client_name)) BETWEEN 1 AND 80),
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  issued_at TEXT NOT NULL,
  revoked_at TEXT
);

-- The documented administrative read order: newest issuance first, with the
-- stable id resolving a tie between two tokens issued in the same instant.
CREATE INDEX mcp_client_token_issued
  ON mcp_client_token (issued_at DESC, id ASC);
