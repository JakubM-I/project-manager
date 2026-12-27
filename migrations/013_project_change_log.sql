-- Thirteenth numbered migration: the technical change log of project cards.
--
-- Existing projects, field versions, steps, history, command registers, tokens,
-- devices, bindings and confirmations stay untouched. A database stored before
-- this version simply has an empty log: registration starts at deployment, and
-- the first later update keeps the previous domain values as the before side.
-- Nothing here reconstructs a log from field versions or history corrections.

-- One row per changed element of one accepted command.
--
-- `id` is a growing integer so two rows of the same millisecond still have a
-- stable order. `recorded_at_ms` is the server write time in UTC milliseconds
-- since the epoch; every element of one command shares that time. `source` is
-- the channel, `author_type` and `author_id` are the authenticated writer, and
-- `author_name` is the MCP client name only. `operation` names the command,
-- `element_kind` and `element_id` name the changed card, step, link, order or
-- history entry. `before_json` and `after_json` hold the domain payload of that
-- side, or SQL NULL when that side does not exist: an addition has no before
-- side, a deletion has no after side, and a cleared field is JSON `null` inside
-- the payload rather than a missing column.
CREATE TABLE project_change_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL REFERENCES projects (id),
  recorded_at_ms INTEGER NOT NULL CHECK (recorded_at_ms >= 0),
  source TEXT NOT NULL CHECK (source IN ('panel', 'mcp')),
  author_type TEXT NOT NULL CHECK (author_type IN ('owner', 'agent')),
  author_id TEXT NOT NULL CHECK (length(author_id) > 0),
  author_name TEXT,
  operation TEXT NOT NULL CHECK (length(operation) > 0),
  element_kind TEXT NOT NULL CHECK (length(element_kind) > 0),
  element_id TEXT NOT NULL CHECK (length(element_id) > 0),
  before_json TEXT,
  after_json TEXT,
  CHECK (author_type = 'agent' OR author_name IS NULL),
  CHECK (before_json IS NOT NULL OR after_json IS NOT NULL)
);

-- Retention deletes by write time alone.
CREATE INDEX project_change_log_recorded_at
  ON project_change_log (recorded_at_ms);

-- A later name check looks up one project, the card kind, the name operation
-- and the write time.
CREATE INDEX project_change_log_project_kind_operation_time
  ON project_change_log (project_id, element_kind, operation, recorded_at_ms);
