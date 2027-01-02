-- Fourteenth numbered migration: the technologies of a project card.
--
-- They belong to the details section next to its text and its links, so they
-- share the `details` field version, author and time. No version row, command
-- register or stored result changes here.
--
-- The value is a JSON array of names in the order the card shows them. NULL is
-- the empty list, which is what every project stored before this version has. A
-- paragraph about technologies inside a description stays where it is: moving it
-- is an edit the owner accepts, never part of a migration.
--
-- The column is only added, so an earlier build that names its own columns keeps
-- reading and writing the same rows without touching the list.
ALTER TABLE projects ADD COLUMN technologies TEXT
  CHECK (technologies IS NULL OR json_valid(technologies));
