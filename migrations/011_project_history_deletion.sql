-- Eleventh numbered migration: the logical deletion register for one history
-- entry.
--
-- Existing entries, corrections, command snapshots and earlier schema stay
-- untouched. A project stored before this version simply has no deletion rows,
-- which is the same state a newly created project starts in: every stored entry
-- remains visible.

-- One terminal record per deleted entry.
--
-- The original entry, every correction version, its metadata and the earlier
-- add/correct command snapshots stay in place. The entry version still names
-- the version of its content; this row names the terminal deleted state.
-- `deleted_by` is the authenticated owner id and `deleted_at` is UTC.
CREATE TABLE project_history_deletion (
  entry_id TEXT PRIMARY KEY REFERENCES project_history_entry (id),
  deleted_by TEXT NOT NULL CHECK (length(deleted_by) > 0),
  deleted_at TEXT NOT NULL
);
