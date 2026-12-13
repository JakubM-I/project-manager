-- Second numbered migration: the single local owner account and its HTTP sessions.
--
-- The account row stores only a salted scrypt result plus the parameters needed
-- to verify it. The session row stores a hash of a random token, never the token
-- itself, and is bound to the account by a foreign key.

CREATE TABLE owner_account (
  id TEXT PRIMARY KEY NOT NULL,
  password_algorithm TEXT NOT NULL CHECK (password_algorithm = 'scrypt'),
  scrypt_n INTEGER NOT NULL CHECK (scrypt_n > 0),
  scrypt_r INTEGER NOT NULL CHECK (scrypt_r > 0),
  scrypt_p INTEGER NOT NULL CHECK (scrypt_p > 0),
  key_length INTEGER NOT NULL CHECK (key_length BETWEEN 32 AND 64),
  salt BLOB NOT NULL CHECK (length(salt) >= 16),
  password_hash BLOB NOT NULL CHECK (length(password_hash) = key_length),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- At most one owner: the expression index has a single possible key value, so a
-- second row is rejected even when it would carry a different account id.
CREATE UNIQUE INDEX owner_account_singleton ON owner_account ((1));

-- A session row holds only the token hash, the owner it belongs to and the
-- server-side expiry. The raw token exists solely in the owner's cookie.
CREATE TABLE owner_session (
  token_hash TEXT PRIMARY KEY NOT NULL CHECK (length(token_hash) = 64),
  owner_id TEXT NOT NULL REFERENCES owner_account (id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL
);

CREATE INDEX owner_session_owner_id ON owner_session (owner_id);
CREATE INDEX owner_session_expires_at ON owner_session (expires_at);
