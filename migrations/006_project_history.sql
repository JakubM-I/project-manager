-- Sixth numbered migration: the project history, its corrections and the
-- idempotency record for one history command.
--
-- Existing projects, their metadata, field versions, steps and command registers
-- stay untouched. A project stored before this version simply has no entries,
-- which is the same state a newly created project starts in.

-- One row per history entry, with a stable id that belongs to exactly one
-- project.
--
-- The row keeps both contents the task distinguishes: `original_text` is what its
-- author wrote and is never replaced, `text` is what readers see now. A
-- correction replaces `text`, raises `version` and stores the replaced content in
-- `project_history_correction`, so the original content and the identity of the
-- original author survive any number of corrections.
--
-- The author is stored as a type together with the authenticated id, and the
-- client name only when an agent's name is known: the panel can never record
-- itself as an agent, because its route always derives the type from the owner
-- session. Times are UTC.
CREATE TABLE project_history_entry (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
  original_text TEXT NOT NULL CHECK (length(trim(original_text)) > 0),
  text TEXT NOT NULL CHECK (length(trim(text)) > 0),
  version INTEGER NOT NULL CHECK (version >= 1),
  author_type TEXT NOT NULL CHECK (author_type IN ('owner', 'agent')),
  author_id TEXT NOT NULL CHECK (length(author_id) > 0),
  author_name TEXT,
  source TEXT NOT NULL CHECK (source IN ('panel', 'mcp')),
  created_at TEXT NOT NULL,
  updated_at TEXT,
  CHECK (author_type = 'agent' OR author_name IS NULL),
  CHECK (version > 1 OR original_text = text),
  CHECK ((version = 1 AND updated_at IS NULL) OR (version > 1 AND updated_at IS NOT NULL))
);

-- The documented read order: newest first, with the stable id resolving a tie
-- between two entries created in the same instant.
CREATE INDEX project_history_entry_order
  ON project_history_entry (project_id, created_at DESC, id ASC);

-- One row per correction.
--
-- `text` is the content the correction replaced, `author` is who corrected the
-- entry, and `version` is the entry version that correction produced. The primary
-- key keeps the versions of one entry distinct, and the original text of the entry
-- is never part of a correction row, so a later correction cannot rewrite it.
CREATE TABLE project_history_correction (
  entry_id TEXT NOT NULL REFERENCES project_history_entry (id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 2),
  text TEXT NOT NULL CHECK (length(trim(text)) > 0),
  author_type TEXT NOT NULL CHECK (author_type IN ('owner', 'agent')),
  author_id TEXT NOT NULL CHECK (length(author_id) > 0),
  author_name TEXT,
  source TEXT NOT NULL CHECK (source IN ('panel', 'mcp')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (entry_id, version),
  CHECK (author_type = 'agent' OR author_name IS NULL)
);

-- One row per completed history command.
--
-- The key is unique per owner and operation, where the operation names the kind
-- of history command, so the same spelling may be reused by another owner, another
-- operation or a step command. The fingerprint records the normalized command —
-- project, entry, expected version and value — so an identical retry replays the
-- stored answer while a changed command under the same key is refused. The
-- snapshot keeps the first answer even after later corrections change the entry.
CREATE TABLE project_history_command (
  owner_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects (id),
  entry_id TEXT NOT NULL,
  request_fingerprint TEXT NOT NULL CHECK (length(request_fingerprint) = 64),
  result_snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, operation, idempotency_key)
);
