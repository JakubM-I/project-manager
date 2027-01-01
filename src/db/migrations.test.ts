import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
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

it('rejects a release missing migration 013 before applying migrations', () => {
  const source = resolve('migrations');
  for (const migration of prepareMigrations(source)) {
    if (migration.version !== '013') {
      copyFileSync(join(source, migration.fileName), join(directory, migration.fileName));
    }
  }
  expect(() => prepareMigrations(directory)).toThrow('Required migration 013 is missing');
});

function apply(upTo?: string): void {
  const migrations = prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations'));
  runMigrations(
    database,
    upTo === undefined ? migrations : migrations.filter((migration) => migration.version <= upTo),
  );
}

describe('migration 015', () => {
  it('preserves existing steps and starts none of them (M-009 T1-1)', () => {
    apply('014');
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p1', 'Karta', 'active');
    const insert = database.prepare(
      `INSERT INTO project_step (id, project_id, position, text, state, version, created_at, created_by, done_at, done_by)
       VALUES (?, 'p1', ?, ?, ?, ?, '2026-12-14T09:00:00.000Z', 'owner', ?, ?)`,
    );
    insert.run('s1', 0, 'Pierwszy', 'done', 0, '2026-12-15T09:00:00.000Z', 'owner');
    insert.run('s2', 1, 'Drugi', 'open', 0, null, null);
    const before = database.prepare('SELECT * FROM project_step ORDER BY position').all() as object[];
    apply();
    apply();
    expect(database.prepare('SELECT * FROM project_step ORDER BY position').all()).toEqual(
      before.map((row) => ({
        ...row, started_at: null, started_by: null, started_by_type: null, started_by_name: null,
      })),
    );
    expect(database.pragma('foreign_key_check')).toEqual([]);
    expect(database.pragma('integrity_check', { simple: true })).toBe('ok');
  });
});

describe('migration 014', () => {
  it('preserves existing project data and starts with no technologies (T2-1)', () => {
    apply('013');
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p1', 'Karta', 'planned');
    const before = database.prepare('SELECT *, NULL AS technologies FROM projects').all();
    apply();
    expect(database.prepare('SELECT * FROM projects').all()).toEqual(before);
    expect(database.pragma('foreign_key_check')).toEqual([]);
    expect(database.pragma('integrity_check', { simple: true })).toBe('ok');
  });
});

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

describe('migration 006', () => {
  it('keeps projects, steps and registers, and starts an empty history', () => {
    apply('005');
    database
      .prepare(
        'INSERT INTO projects (id, name, status, description, current_state, created_at, created_by, plan, details_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run('legacy-1', 'Starszy projekt', 'active', 'Opis', 'Stan', '2026-01-02T03:04:05.000Z', 'owner', 'Plan', 'Szczegóły');
    database
      .prepare(
        `INSERT INTO project_step
           (id, project_id, position, text, state, version, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('s1', 'legacy-1', 0, 'Krok', 'open', 0, '2026-01-02T03:04:05.000Z', 'owner');
    database
      .prepare(
        `INSERT INTO project_step_command
           (owner_id, operation, idempotency_key, project_id, request_fingerprint, result_snapshot, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('owner', 'add_project_step', 'step-1', 'legacy-1', 'a'.repeat(64), '{}', '2026-01-02T03:04:05.000Z');

    apply();

    const row = database
      .prepare('SELECT id, name, status, plan, details_text FROM projects WHERE id = ?')
      .get('legacy-1') as Record<string, unknown>;
    expect(row).toEqual({
      id: 'legacy-1',
      name: 'Starszy projekt',
      status: 'active',
      plan: 'Plan',
      details_text: 'Szczegóły',
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_step').get()).toEqual({ count: 1 });
    expect(
      database.prepare('SELECT idempotency_key FROM project_step_command').all(),
    ).toEqual([{ idempotency_key: 'step-1' }]);
    // Every existing project simply has no entries.
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_history_entry').get()).toEqual({ count: 0 });
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM project_history_correction').get(),
    ).toEqual({ count: 0 });
  });

  it('refuses an entry without text, an owner entry claiming an agent name and a correction of version one', () => {
    apply();
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p1', 'Projekt', 'planned');

    const insert = (entryId: string, text: string, version: number, authorType: string, authorName: string | null): void => {
      database
        .prepare(
          `INSERT INTO project_history_entry
             (id, project_id, original_text, text, version, author_type, author_id, author_name, source, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(entryId, 'p1', text, text, version, authorType, 'owner', authorName, 'panel', '2026-01-02T03:04:05.000Z', null);
    };

    expect(() => insert('e1', '   ', 1, 'owner', null)).toThrow();
    expect(() => insert('e1', 'Wpis', 1, 'owner', 'Codex')).toThrow();
    expect(() => insert('e1', 'Wpis', 0, 'owner', null)).toThrow();
    expect(() => insert('e1', 'Wpis', 1, 'robot', null)).toThrow();
    insert('e1', 'Wpis', 1, 'owner', null);
    // An agent entry keeps its known client name.
    insert('e2', 'Wpis agenta', 1, 'agent', 'Codex');

    expect(() =>
      database
        .prepare(
          `INSERT INTO project_history_correction
             (entry_id, version, text, author_type, author_id, author_name, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('e1', 1, 'Poprawa', 'owner', 'owner', null, 'panel', '2026-01-02T03:04:05.000Z'),
    ).toThrow();
  });
});

describe('migration 007', () => {
  it('keeps projects, steps, history and registers, and starts with no tokens', () => {
    apply('006');
    database
      .prepare(
        'INSERT INTO projects (id, name, status, description, current_state, created_at, created_by, plan, details_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run('legacy-1', 'Starszy projekt', 'active', 'Opis', 'Stan', '2026-01-02T03:04:05.000Z', 'owner', 'Plan', 'Szczegóły');
    database
      .prepare(
        `INSERT INTO project_history_entry
           (id, project_id, original_text, text, version, author_type, author_id, author_name, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('e1', 'legacy-1', 'Wpis', 'Wpis', 1, 'owner', 'owner', null, 'panel', '2026-01-02T03:04:05.000Z', null);
    database
      .prepare(
        `INSERT INTO owner_account
           (id, password_algorithm, scrypt_n, scrypt_r, scrypt_p, key_length, salt, password_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('owner', 'scrypt', 16384, 8, 1, 32, Buffer.alloc(16, 1), Buffer.alloc(32, 2));

    apply();

    const row = database
      .prepare('SELECT id, name, status, plan, details_text FROM projects WHERE id = ?')
      .get('legacy-1') as Record<string, unknown>;
    expect(row).toEqual({
      id: 'legacy-1',
      name: 'Starszy projekt',
      status: 'active',
      plan: 'Plan',
      details_text: 'Szczegóły',
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_history_entry').get()).toEqual({
      count: 1,
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM owner_account').get()).toEqual({ count: 1 });

    // The new table starts empty: migration 007 issues no credential of its own.
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_client_token').get()).toEqual({
      count: 0,
    });
  });

  it('refuses a token without a client name, with a short verifier and a duplicate verifier', () => {
    apply();

    const insert = (id: string, clientName: string, tokenHash: string): void => {
      database
        .prepare(
          'INSERT INTO mcp_client_token (id, client_name, token_hash, issued_at) VALUES (?, ?, ?, ?)',
        )
        .run(id, clientName, tokenHash, '2026-12-15T18:00:00.000Z');
    };

    expect(() => insert('t1', '   ', 'a'.repeat(64))).toThrow();
    expect(() => insert('t1', 'Codex', 'a'.repeat(63))).toThrow();
    insert('t1', 'Codex', 'a'.repeat(64));
    // One credential can never be stored twice, so it can never name two clients.
    expect(() => insert('t2', 'Cursor', 'a'.repeat(64))).toThrow();
    insert('t2', 'Cursor', 'b'.repeat(64));
  });
});

describe('migration 008', () => {
  /** One client the approval rows can name. The request key is unique per approval. */
  function ensureApprovalClient(): void {
    const existing = database.prepare('SELECT id FROM mcp_client_token WHERE id = ?').get('t-fixture');
    if (existing !== undefined) {
      return;
    }
    database
      .prepare('INSERT INTO mcp_client_token (id, client_name, token_hash, issued_at) VALUES (?, ?, ?, ?)')
      .run('t-fixture', 'Codex', 'c'.repeat(64), '2026-01-02T03:04:05.000Z');
  }

  /** One approval row, as the owner's decision would leave it. */
  function insertApproval(id: string, operation: string, decision: string | null): void {
    ensureApprovalClient();
    database
      .prepare(
        `INSERT INTO mcp_owner_approval
           (id, operation, payload, fingerprint, summary, created_at, expires_at, decided_at, decision,
            token_id, request_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        operation,
        JSON.stringify({ step: id }),
        'f'.repeat(64),
        `Zatwierdzenie ${id}`,
        '2026-01-02T03:04:05.000Z',
        '2026-01-02T03:34:05.000Z',
        decision === null ? null : '2026-01-02T03:10:05.000Z',
        decision,
        't-fixture',
        `request-${id}`,
      );
  }

  function insertDevice(id: string, approvalId: string, label = 'Mac'): void {
    database
      .prepare(
        `INSERT INTO mcp_device
           (id, label, key_algorithm, public_key, registered_at, approval_id)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, label, 'ed25519', 'k'.repeat(44), '2026-01-02T03:04:05.000Z', approvalId);
  }

  it('keeps projects, tokens and history, and starts with no devices or bindings', () => {
    apply('007');
    database
      .prepare(
        'INSERT INTO projects (id, name, status, description, current_state, created_at, created_by, plan, details_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run('legacy-1', 'Starszy projekt', 'active', 'Opis', 'Stan', '2026-01-02T03:04:05.000Z', 'owner', 'Plan', 'Szczegóły');
    database
      .prepare('INSERT INTO mcp_client_token (id, client_name, token_hash, issued_at) VALUES (?, ?, ?, ?)')
      .run('t1', 'Codex', 'a'.repeat(64), '2026-01-02T03:04:05.000Z');
    database
      .prepare(
        `INSERT INTO project_history_entry
           (id, project_id, original_text, text, version, author_type, author_id, author_name, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('e1', 'legacy-1', 'Wpis', 'Wpis', 1, 'owner', 'owner', null, 'panel', '2026-01-02T03:04:05.000Z', null);

    apply();

    const row = database
      .prepare('SELECT id, name, status, plan, details_text FROM projects WHERE id = ?')
      .get('legacy-1') as Record<string, unknown>;
    expect(row).toEqual({
      id: 'legacy-1',
      name: 'Starszy projekt',
      status: 'active',
      plan: 'Plan',
      details_text: 'Szczegóły',
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_client_token').get()).toEqual({ count: 1 });
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_history_entry').get()).toEqual({ count: 1 });

    // The new tables start empty: migration 008 registers no device of its own.
    for (const table of [
      'mcp_owner_approval',
      'mcp_device',
      'project_directory_binding',
      'mcp_binding_challenge',
    ]) {
      expect(database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()).toEqual({ count: 0 });
    }
  });

  it('refuses a second active binding for one directory and keeps the superseded row', () => {
    apply();
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p1', 'Projekt', 'planned');
    insertApproval('a1', 'register_device', 'approved');
    insertDevice('d1', 'a1');
    insertApproval('a2', 'bind_directory', 'approved');
    insertApproval('a3', 'bind_directory', 'approved');

    const insert = (id: string, approvalId: string, supersededAt: string | null): void => {
      database
        .prepare(
          `INSERT INTO project_directory_binding
             (id, project_id, device_id, directory_id, established_at, approval_id, superseded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(id, 'p1', 'd1', 'a'.repeat(64), '2026-01-02T03:04:05.000Z', approvalId, supersededAt);
    };

    insert('b1', 'a2', null);
    // One active binding per directory: a second active row cannot exist.
    expect(() => insert('b2', 'a3', null)).toThrow();
    insert('b2', 'a3', '2026-01-02T04:04:05.000Z');
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_directory_binding').get()).toEqual({
      count: 2,
    });
  });

  it('refuses a device label without text and a directory identity of the wrong length', () => {
    apply();
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p1', 'Projekt', 'planned');
    insertApproval('a1', 'register_device', 'approved');
    insertApproval('a2', 'bind_directory', 'approved');

    expect(() => insertDevice('d1', 'a1', '   ')).toThrow();

    insertDevice('d1', 'a1');

    expect(() =>
      database
        .prepare(
          `INSERT INTO project_directory_binding
             (id, project_id, device_id, directory_id, established_at, approval_id)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run('b1', 'p1', 'd1', 'short', '2026-01-02T03:04:05.000Z', 'a2'),
    ).toThrow();
  });

  it('refuses a device or a binding that names no approval, and one approval used twice', () => {
    apply();
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p1', 'Projekt', 'planned');
    insertApproval('a1', 'register_device', 'approved');
    insertApproval('a2', 'bind_directory', 'approved');

    // Every device and every binding is one approved decision: an effect without
    // an approval cannot be stored at all.
    expect(() => insertDevice('d1', 'no-such-approval')).toThrow();
    expect(() =>
      database
        .prepare(
          `INSERT INTO project_directory_binding
             (id, project_id, device_id, directory_id, established_at, approval_id)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run('b1', 'p1', 'd1', 'a'.repeat(64), '2026-01-02T03:04:05.000Z', 'no-such-approval'),
    ).toThrow();

    insertDevice('d1', 'a1');
    // One approval can never authorise two devices.
    expect(() => insertDevice('d2', 'a1')).toThrow();

    const insertBinding = (id: string, approvalId: string): void => {
      database
        .prepare(
          `INSERT INTO project_directory_binding
             (id, project_id, device_id, directory_id, established_at, approval_id)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(id, 'p1', 'd1', 'a'.repeat(64), '2026-01-02T03:04:05.000Z', approvalId);
    };
    insertBinding('b1', 'a2');
    // Nor two bindings.
    expect(() => insertBinding('b2', 'a2')).toThrow();
  });

  it('refuses an approval that claims a decision without its time, and an unknown operation', () => {
    apply();

    ensureApprovalClient();
    const insert = (id: string, operation: string, decidedAt: string | null, decision: string | null): void => {
      database
        .prepare(
          `INSERT INTO mcp_owner_approval
             (id, operation, payload, fingerprint, summary, created_at, expires_at, decided_at, decision,
              token_id, request_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          operation,
          '{}',
          'f'.repeat(64),
          'Zatwierdzenie',
          '2026-01-02T03:04:05.000Z',
          '2026-01-02T03:34:05.000Z',
          decidedAt,
          decision,
          't-fixture',
          `request-${id}`,
        );
    };

    // A decision always names when it was made; an undecided row never claims one.
    expect(() => insert('a1', 'register_device', null, 'approved')).toThrow();
    expect(() => insert('a2', 'register_device', '2026-01-02T03:10:05.000Z', null)).toThrow();
    expect(() => insert('a3', 'rotate_token', null, null)).toThrow();
    expect(() => insert('a4', 'register_device', null, 'maybe')).toThrow();

    insert('a5', 'register_device', null, null);
    insert('a6', 'bind_directory', '2026-01-02T03:10:05.000Z', 'declined');
    // One client cannot submit two different requests under the same key.
    expect(() => insert('a7', 'register_device', null, null)).not.toThrow();
    expect(() =>
      database
        .prepare(
          `INSERT INTO mcp_owner_approval
             (id, operation, payload, fingerprint, summary, created_at, expires_at, token_id, request_key)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          'a8',
          'register_device',
          '{}',
          'f'.repeat(64),
          'Zatwierdzenie',
          '2026-01-02T03:04:05.000Z',
          '2026-01-02T03:34:05.000Z',
          't-fixture',
          'request-a7',
        ),
    ).toThrow();
  });
});

describe('migration 005', () => {
  it('keeps projects, field versions and command registers, and adds an empty step order', () => {
    apply('004');
    database
      .prepare(
        'INSERT INTO projects (id, name, status, description, current_state, created_at, created_by, plan, details_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run('legacy-1', 'Starszy projekt', 'active', 'Opis', 'Stan', '2026-01-02T03:04:05.000Z', 'owner', 'Plan', 'Szczegóły');
    database
      .prepare('INSERT INTO project_field_version (project_id, field, version) VALUES (?, ?, ?)')
      .run('legacy-1', 'plan', 0);
    database
      .prepare(
        `INSERT INTO project_field_command
           (owner_id, operation, idempotency_key, project_id, request_fingerprint, result_snapshot, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('owner', 'set_project_field:plan', 'plan-1', 'legacy-1', 'a'.repeat(64), '{}', '2026-01-02T03:04:05.000Z');

    apply();

    const row = database
      .prepare('SELECT id, name, status, plan, details_text, created_by FROM projects WHERE id = ?')
      .get('legacy-1') as Record<string, unknown>;
    expect(row).toEqual({
      id: 'legacy-1',
      name: 'Starszy projekt',
      status: 'active',
      plan: 'Plan',
      details_text: 'Szczegóły',
      created_by: 'owner',
    });

    // The register and the field versions survive untouched.
    const commands = database
      .prepare('SELECT idempotency_key FROM project_field_command')
      .all() as { idempotency_key: string }[];
    expect(commands).toEqual([{ idempotency_key: 'plan-1' }]);
    const versions = database
      .prepare('SELECT COUNT(*) AS count FROM project_field_version WHERE project_id = ?')
      .get('legacy-1') as { count: number };
    expect(versions.count).toBeGreaterThan(0);

    // Every existing project starts with no steps and an unchanged order.
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_step').get()).toEqual({ count: 0 });
    expect(
      database
        .prepare('SELECT project_id, version, updated_at, updated_by FROM project_step_order')
        .all(),
    ).toEqual([{ project_id: 'legacy-1', version: 0, updated_at: null, updated_by: null }]);
  });

  it('refuses a done step without an author and a duplicate position', () => {
    apply();
    database.prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)').run('p1', 'Projekt', 'planned');

    expect(() =>
      database
        .prepare(
          `INSERT INTO project_step
             (id, project_id, position, text, state, version, created_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('s1', 'p1', 0, 'Krok', 'done', 0, '2026-01-02T03:04:05.000Z', 'owner'),
    ).toThrow();

    expect(() =>
      database
        .prepare(
          `INSERT INTO project_step
             (id, project_id, position, text, state, version, created_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('s1', 'p1', 0, '  ', 'open', 0, '2026-01-02T03:04:05.000Z', 'owner'),
    ).toThrow();

    database
      .prepare(
        `INSERT INTO project_step
           (id, project_id, position, text, state, version, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('s1', 'p1', 0, 'Krok', 'open', 0, '2026-01-02T03:04:05.000Z', 'owner');

    expect(() =>
      database
        .prepare(
          `INSERT INTO project_step
             (id, project_id, position, text, state, version, created_at, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run('s2', 'p1', 0, 'Drugi', 'open', 0, '2026-01-02T03:04:05.000Z', 'owner'),
    ).toThrow();
  });
});

describe('migration 009', () => {
  it('keeps earlier writes, authors, commands and active bindings', () => {
    apply('008');
    database
      .prepare(
        'INSERT INTO projects (id, name, status, description, current_state, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run('legacy-1', 'Starszy projekt', 'active', 'Opis', 'Stan', '2026-01-02T03:04:05.000Z', 'owner');
    database
      .prepare(
        `INSERT INTO project_field_version (project_id, field, version, updated_at, updated_by)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run('legacy-1', 'current_state', 1, '2026-01-02T03:05:00.000Z', 'owner');
    database
      .prepare(
        `INSERT INTO project_history_entry
           (id, project_id, original_text, text, version, author_type, author_id, author_name, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('e1', 'legacy-1', 'Wpis', 'Wpis', 1, 'agent', 'token-1', 'Codex', 'mcp', '2026-01-02T03:06:00.000Z', null);
    database
      .prepare('INSERT INTO mcp_client_token (id, client_name, token_hash, issued_at) VALUES (?, ?, ?, ?)')
      .run('t1', 'Codex', 'a'.repeat(64), '2026-01-02T03:04:05.000Z');

    apply();

    expect(
      database.prepare('SELECT current_state FROM projects WHERE id = ?').get('legacy-1'),
    ).toEqual({ current_state: 'Stan' });
    expect(
      database
        .prepare(
          'SELECT version, updated_by, updated_by_type, updated_by_name FROM project_field_version WHERE project_id = ? AND field = ?',
        )
        .get('legacy-1', 'current_state'),
    ).toEqual({
      version: 1,
      updated_by: 'owner',
      updated_by_type: 'owner',
      updated_by_name: null,
    });
    expect(
      database.prepare('SELECT author_type, author_name FROM project_history_entry WHERE id = ?').get('e1'),
    ).toEqual({ author_type: 'agent', author_name: 'Codex' });
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_client_token').get()).toEqual({ count: 1 });
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_write_confirmation').get()).toEqual({ count: 0 });
  });
});

describe('migration 010', () => {
  it('keeps earlier projects, snapshots and bindings, and marks the owner author', () => {
    apply('009');
    database
      .prepare(
        'INSERT INTO projects (id, name, status, description, current_state, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run('legacy-1', 'Starszy projekt', 'active', 'Opis', 'Stan', '2026-01-02T03:04:05.000Z', 'owner');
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
        '{"id":"legacy-1","name":"Starszy projekt","status":"active","description":"Opis","currentState":"Stan","createdAt":"2026-01-02T03:04:05.000Z","createdBy":"owner"}',
        '2026-01-02T03:04:05.000Z',
      );

    apply();

    expect(
      database
        .prepare(
          'SELECT created_by, created_by_type, created_by_name, source_project_id FROM projects WHERE id = ?',
        )
        .get('legacy-1'),
    ).toEqual({
      created_by: 'owner',
      created_by_type: 'owner',
      created_by_name: null,
      source_project_id: null,
    });
    expect(
      database.prepare('SELECT result_snapshot FROM project_create_command WHERE project_id = ?').get('legacy-1'),
    ).toEqual({
      result_snapshot:
        '{"id":"legacy-1","name":"Starszy projekt","status":"active","description":"Opis","currentState":"Stan","createdAt":"2026-01-02T03:04:05.000Z","createdBy":"owner"}',
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM mcp_create_confirmation').get()).toEqual({ count: 0 });
  });
});

describe('migration 011', () => {
  it('adds an empty deletion register and keeps earlier history visible', () => {
    apply('010');
    database
      .prepare(
        'INSERT INTO projects (id, name, status, description, current_state, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      )
      .run('legacy-1', 'Starszy projekt', 'active', 'Opis', 'Stan', '2026-01-02T03:04:05.000Z', 'owner');
    database
      .prepare(
        `INSERT INTO project_history_entry
           (id, project_id, original_text, text, version, author_type, author_id, author_name, source, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('e1', 'legacy-1', 'Wpis', 'Wpis', 1, 'owner', 'owner', null, 'panel', '2026-01-02T03:06:00.000Z', null);

    apply();

    expect(database.prepare('SELECT text FROM project_history_entry WHERE id = ?').get('e1')).toEqual({
      text: 'Wpis',
    });
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_history_deletion').get()).toEqual({
      count: 0,
    });
  });
});


describe('migration 012', () => {
  it('upgrades 011 with a nullable event date and a separate group register', () => {
    apply('011');
    const columns = () => database.prepare('PRAGMA table_info(project_history_entry)').all();
    const before = columns();
    apply();
    apply();
    expect(columns()).toEqual([...before, expect.objectContaining({ name: 'occurred_at', notnull: 0 })]);
    expect(database.prepare('SELECT * FROM project_history_group_command').all()).toEqual([]);
    expect(database.pragma('foreign_key_check')).toEqual([]);
  });
});
