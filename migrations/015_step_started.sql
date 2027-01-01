-- Fifteenth numbered migration: when a step was started, and by whom.
--
-- A step in progress is an open step with a start recorded. The stored `state`
-- keeps its two values on purpose: a third one would need the table rebuilt to
-- change its CHECK, and an earlier build could not read such a row.
--
-- NULL means the step has not been started, which is what every step stored
-- before this version has. A step that is already done is not given a start it
-- never recorded.
--
-- The columns are only added, so an earlier build that names its own columns
-- keeps reading and writing the same rows. It does not clear a start, so a step
-- it completes and reopens is still in progress for this version.
ALTER TABLE project_step ADD COLUMN started_at TEXT;
ALTER TABLE project_step ADD COLUMN started_by TEXT;
ALTER TABLE project_step ADD COLUMN started_by_type TEXT;
ALTER TABLE project_step ADD COLUMN started_by_name TEXT;
