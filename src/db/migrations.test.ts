import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from './database.js';
import { prepareMigrations, runMigrations } from './migrations.js';

let directory: string;
let database: SqliteDatabase;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-migrations-'));
  database = openDatabase(join(directory, 'test.sqlite'));
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

function apply(upTo?: string): void {
  const migrations = prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations'));
  runMigrations(
    database,
    upTo === undefined ? migrations : migrations.filter((migration) => migration.version <= upTo),
  );
}

describe('migration 004', () => {
  it('keeps projects, create results and metadata stored before it runs', () => {
    apply('003');
    database
      .prepare(
        'INSERT INTO projects (id, name, status, description, current_state, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run('legacy-1', 'Starszy projekt', 'active', 'Opis', 'Stan', '2026-01-02T03:04:05.000Z', 'owner');
    database
      .prepare(
        'INSERT INTO projects (id, name, status) VALUES (?, ?, ?)',
      )
      .run('legacy-2', 'Bez metadanych', 'planned');
    database
      .prepare(
        `INSERT INTO project_create_command
           (owner_id, operation, idempotency_key, request_fingerprint, project_id, result_snapshot, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'owner',
        'create_project',
        'key-1',
        'a'.repeat(64),
        'legacy-1',
        '{"id":"legacy-1"}',
        '2026-01-02T03:04:05.000Z',
      );

    apply();

    const rows = database
      .prepare('SELECT id, name, status, description, current_state, created_at, created_by, plan, details_text FROM projects ORDER BY id')
      .all() as Record<string, unknown>[];
    expect(rows).toEqual([
      {
        id: 'legacy-1',
        name: 'Starszy projekt',
        status: 'active',
        description: 'Opis',
        current_state: 'Stan',
        created_at: '2026-01-02T03:04:05.000Z',
        created_by: 'owner',
        plan: null,
        details_text: null,
      },
      {
        id: 'legacy-2',
        name: 'Bez metadanych',
        status: 'planned',
        description: null,
        current_state: null,
        created_at: null,
        created_by: null,
        plan: null,
        details_text: null,
      },
    ]);

    const commands = database
      .prepare('SELECT idempotency_key, project_id, result_snapshot FROM project_create_command')
      .all();
    expect(commands).toEqual([
      { idempotency_key: 'key-1', project_id: 'legacy-1', result_snapshot: '{"id":"legacy-1"}' },
    ]);

    // Every existing project starts every field at version 0 with no author or time.
    const versions = database
      .prepare('SELECT project_id, field, version, updated_at, updated_by FROM project_field_version ORDER BY project_id, field')
      .all() as Record<string, unknown>[];
    expect(versions).toHaveLength(12);
    for (const row of versions) {
      expect(row['version']).toBe(0);
      expect(row['updated_at']).toBeNull();
      expect(row['updated_by']).toBeNull();
    }
  });

  it('refuses a version row that claims a write without an author or time', () => {
    apply();
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p1', 'Projekt', 'planned');

    expect(() =>
      database
        .prepare('INSERT INTO project_field_version (project_id, field, version) VALUES (?, ?, ?)')
        .run('p1', 'plan', 1),
    ).toThrow();
  });
});
