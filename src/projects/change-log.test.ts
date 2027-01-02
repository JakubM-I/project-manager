import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { cleanupProjectChangeLog } from './change-log.js';
import { ProjectHistoryRepository } from './history-repository.js';
import { ProjectStepRepository } from './step-repository.js';
import { ProjectRepository } from './repository.js';

const migrations = prepareMigrations(resolve(import.meta.dirname, '../../migrations'));
const time = Date.parse('2026-03-17T10:00:00Z');
const retentionMs = 30 * 24 * 60 * 60 * 1000;
let directory: string;
let db: SqliteDatabase;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-change-log-'));
  db = openDatabase(join(directory, 'db.sqlite'));
});

afterEach(() => {
  db.close();
  rmSync(directory, { recursive: true, force: true });
});

function create(name: string, at: number) {
  const repository = new ProjectRepository(db);
  const created = repository.createProject('owner', name, 'a'.repeat(64), {
    name, status: 'active', description: null, currentState: 'Start',
  }, at);
  if (created.result !== 'created') throw new Error('Expected fresh card');
  return created.project.id;
}

it('keeps the previous name of a migrated project without synthesizing events', () => {
  runMigrations(db, migrations.filter(m => m.version <= '012'));
  db.prepare("INSERT INTO projects(id,name,status,created_at,created_by) VALUES ('old','Before','active',?,'owner')").run(new Date(time).toISOString());
  const snapshot = () => db.prepare('SELECT * FROM projects').all();
  const original = snapshot();
  runMigrations(db, migrations);
  runMigrations(db, migrations);
  expect(snapshot()).toEqual(original.map((row) => ({ ...(row as object), technologies: null })));
  expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
  expect(db.prepare('SELECT * FROM project_change_log').all()).toEqual([]);
  const projects = new ProjectRepository(db);
  projects.applyFieldCommand('owner', 'edit', 'e'.repeat(64), 'old', {
    field: 'name', name: 'After', expectedVersion: 0,
  }, time);
  expect(db.prepare('SELECT * FROM project_change_log').all()).toEqual([
    expect.objectContaining({project_id:'old', source:'panel', author_id:'owner',
      before_json:'{"name":"Before"}', after_json:'{"name":"After"}'}),
  ]);
  expect(db.pragma('foreign_key_check')).toEqual([]);
});

it('expires only older writes across DST and retains replay protection', () => {
  runMigrations(db, migrations);
  const first = create('First', time - 1);
  create('Boundary', time);
  create('Latest', time + 1);
  expect(cleanupProjectChangeLog(db, time + retentionMs)).toBe(1);
  expect(db.prepare('SELECT recorded_at_ms FROM project_change_log ORDER BY id').pluck().all())
    .toEqual([time, time + 1]);
  const replay = new ProjectRepository(db).createProject('owner','First','a'.repeat(64), {
    name:'First', status:'active', description:null, currentState:'Start',
  }, time + retentionMs);
  expect(replay).toMatchObject({result:'replayed',project:{id:first}});
  expect(db.prepare('SELECT count(*) FROM project_change_log').pluck().get()).toBe(2);
  expect(db.prepare('SELECT count(*) FROM projects').pluck().get()).toBe(3);
});

it('records only the domain differences of a context update and link removal', () => {
  runMigrations(db, migrations);
  const projects = new ProjectRepository(db);
  const id = create('Context', time);
  const rows = () => db.prepare(
    'SELECT element_kind, element_id, before_json, after_json FROM project_change_log ORDER BY id',
  ).all();
  const links = ['A', 'B', 'C'].map(label => ({ label, url: 'https://example.com/' + label }));
  projects.applyFieldCommand('owner', 'list', 'b'.repeat(64), id, {
    field: 'details', expectedVersion: 0, details: { text: null, links },
  }, time);
  expect(rows()).toHaveLength(4);
  projects.applyLinkCommand('owner', 'remove', 'c'.repeat(64), id, {
    action: 'remove', expectedVersion: 1, target: { position: 1, ...links[1]! }, link: null,
  }, time);
  expect(rows().slice(4)).toEqual([{
    element_kind: 'link', element_id: '1', before_json: JSON.stringify(links[1]), after_json: null,
  }]);
  projects.applyContextCommand('owner', 'context', 'd'.repeat(64), id, {
    description: { value: 'New', expectedVersion: 0 },
    plan: { value: 'Target', expectedVersion: 0 },
    appendSteps: {
      expectedOrderVersion: 0,
      steps: [{ text: 'One', state: 'done' }, { text: 'Two', state: 'open' }],
    },
  }, time);
  const [change, first, last] = rows().slice(5) as { before_json: string; after_json: string }[];
  expect(rows()).toHaveLength(8);
  expect(JSON.parse(change!.before_json)).toEqual({ description: null, plan: null });
  expect(JSON.parse(change!.after_json)).toEqual({ description: 'New', plan: 'Target' });
  expect(JSON.parse(first!.after_json)).toEqual({ position: 0, text: 'One', state: 'done' });
  expect(JSON.parse(last!.after_json)).toEqual({ position: 1, text: 'Two', state: 'open' });
  projects.applyFieldCommand('owner', 'clear', 'e'.repeat(64), id, {
    field: 'description', expectedVersion: 1, text: null,
  }, time);
  expect(rows().at(-1)).toMatchObject({
    before_json: '{"description":"New"}', after_json: '{"description":null}',
  });
});

it('records the real order and target edits, skipping no-ops and shifted neighbours', () => {
  runMigrations(db, migrations);
  const projects = new ProjectRepository(db);
  const steps = new ProjectStepRepository(db);
  const id = create('Order', time);
  const rows = () => db.prepare('SELECT element_id, before_json, after_json FROM project_change_log ORDER BY id').all();
  const hash = 'f'.repeat(64);
  for (const text of ['A', 'B']) {
    steps.addStep('owner', text, hash, id, { text }, time);
  }
  const ids = projects.findCard(id)!.stepList.map(step => step.id);
  const reverse = [...ids].reverse();
  steps.reorderSteps('owner', 'order', hash, id, { stepIds: reverse, expectedVersion: 2 }, time);
  expect(rows().at(-1)).toMatchObject({
    before_json: JSON.stringify({ stepIds: ids }), after_json: JSON.stringify({ stepIds: reverse }),
  });
  const step = ids[0]!;
  steps.setStepText('owner', 'edit', hash, id, step, { text: 'Updated', expectedVersion: 0 }, time);
  expect(rows().at(-1)).toMatchObject({
    element_id: step, before_json: '{"text":"A"}', after_json: '{"text":"Updated"}',
  });
  const link = { label: 'Repo', url: 'https://example.com/' };
  projects.applyLinkCommand('owner', 'add', hash, id, {
    action: 'add', expectedVersion: 0, target: null, link,
  }, time);
  projects.applyLinkCommand('owner', 'edit-link', hash, id, {
    action: 'update', expectedVersion: 1, target: { position: 0, ...link }, link: { ...link, label: 'New' },
  }, time);
  expect(rows().at(-1)).toMatchObject({
    element_id: '0', before_json: '{"label":"Repo"}', after_json: '{"label":"New"}',
  });
  projects.applyFieldCommand('owner', 'status', hash, id, {
    field: 'status', status: 'paused', expectedVersion: 0,
  }, time);
  expect(rows().at(-1)).toMatchObject({ before_json: '{"status":"active"}', after_json: '{"status":"paused"}' });
  projects.applyFieldCommand('owner', 'same', hash, id, {
    field: 'status', status: 'paused', expectedVersion: 1,
  }, time);
  expect(rows()).toHaveLength(8);
});

it('rolls back a grouped write on the second log failure and replays after restart and cleanup', () => {
  runMigrations(db, migrations);
  const id = create('History', time - 100);
  const actor = { type: 'agent', name: 'Test agent', id: 'public-id', source: 'mcp' } as const;
  const entries = [
    { text: 'Old event', occurredAt: '2021-01-01T11:00:00.000Z' },
    { text: 'Today', occurredAt: null },
  ];
  const write = () => new ProjectHistoryRepository(db).appendEntries(
    actor.id, 'retry-group', 'c'.repeat(64), id, entries, actor, time,
  );
  db.exec(`
    CREATE TRIGGER reject_second BEFORE INSERT ON project_change_log
    WHEN NEW.element_kind = 'history' AND EXISTS (
      SELECT 1 FROM project_change_log WHERE element_kind = 'history'
    ) BEGIN SELECT RAISE(ABORT, 'log insert failed'); END
  `);
  expect(write).toThrow('log insert failed');
  const history = () => new ProjectRepository(db).findCard(id)!.history;
  expect(history()).toHaveLength(0);
  expect(db.prepare('SELECT * FROM project_change_log').all()).toHaveLength(1);
  expect(db.prepare('SELECT * FROM project_history_group_command').all()).toHaveLength(0);
  db.exec('DROP TRIGGER reject_second');
  const success = write();
  if (success.result !== 'applied') throw new Error('Expected applied group');
  expect(cleanupProjectChangeLog(db, time + retentionMs)).toBe(1);
  const rows = db.prepare('SELECT * FROM project_change_log ORDER BY id').all();
  expect(rows).toHaveLength(2);
  for (const [index, row] of rows.entries()) {
    expect(row).toMatchObject({
      author_id: actor.id, author_name: actor.name, source: 'mcp', recorded_at_ms: time,
      before_json: null, element_kind: 'history',
    });
    expect(JSON.parse((row as { after_json: string }).after_json)).toMatchObject(entries[index]!);
  }
  expect(cleanupProjectChangeLog(db, time + retentionMs + 1)).toBe(2);
  db.close();
  db = openDatabase(join(directory, 'db.sqlite'));
  expect(write()).toMatchObject({ result: 'replayed', effect: success.effect });
  expect(history()).toHaveLength(2);
  expect(db.prepare('SELECT * FROM project_change_log').all()).toHaveLength(0);
});
