-- First numbered migration: the base projects table.
-- Columns stay minimal; later numbered migrations extend the schema when tasks need it.

-- SQLite treats a TEXT PRIMARY KEY as nullable unless NOT NULL is declared, so
-- both an omitted `id` and an explicit NULL must be rejected at the schema level.
CREATE TABLE projects (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'active', 'paused', 'done'))
);
