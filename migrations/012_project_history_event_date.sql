-- Twelfth numbered migration: the optional event date of one history entry and
-- the durable register for one accepted group command on an existing card.
--
-- Existing entries, corrections, command snapshots, deletions and every earlier
-- schema stay untouched. `occurred_at` is nullable: a row stored before this
-- version, and every single append or correction written later, keeps `NULL`,
-- which readers take as "no event date" and answer with `created_at`. Times are
-- UTC in the same ISO format the other history columns use.
ALTER TABLE project_history_entry ADD COLUMN occurred_at TEXT;

-- One row per completed group command.
--
-- The key is unique per owner, operation and idempotency key, exactly like the
-- single-entry register of migration 006, so the same spelling may be reused by
-- another owner or another operation. The fingerprint records the normalized
-- group — project, operation, the ordered texts and their event dates — so an
-- identical retry replays the stored answer while a changed content, date or
-- order under the same key is refused. The snapshot keeps the first answer with
-- the ordered ids of the entries that command wrote, so a later correction or
-- deletion never rewrites it.
CREATE TABLE project_history_group_command (
  owner_id TEXT NOT NULL,
  operation TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  project_id TEXT NOT NULL REFERENCES projects (id),
  request_fingerprint TEXT NOT NULL CHECK (length(request_fingerprint) = 64),
  result_snapshot TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, operation, idempotency_key)
);
