import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintFieldCommand, readFieldCommand, readStatusCommand } from './field-request.js';
import type { LinkCommand } from './link-request.js';
import { ProjectRepository } from './repository.js';

let directory: string;
let database: SqliteDatabase;
let repository: ProjectRepository;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-13T20:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-fields-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  repository = new ProjectRepository(database);
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

function createProject(): string {
  const outcome = repository.createProject(
    OWNER,
    'create-1',
    'a'.repeat(64),
    { name: 'Projekt', status: 'planned', description: null, currentState: null },
    NOW,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the create command was refused');
  }
  return outcome.project.id;
}

function planCommand(expectedVersion: number) {
  const command = readFieldCommand('plan', { value: 'Faza 1', expectedVersion });
  if (command === undefined) {
    throw new Error('the command was rejected');
  }
  return command;
}

function nameCommand(expectedVersion: number, value: string) {
  const command = readFieldCommand('name', { value, expectedVersion });
  if (command === undefined) {
    throw new Error('the command was rejected');
  }
  return command;
}

describe('field commands', () => {
  it('starts every field at version 0 with no author or time', () => {
    const id = createProject();
    const card = repository.findCard(id);
    expect(card).toBeDefined();
    expect(card?.versions.name).toEqual({
      version: 0,
      updatedAt: null,
      updatedBy: null,
      updatedByType: null,
      updatedByName: null,
    });
    expect(card?.versions.plan).toEqual({
      version: 0,
      updatedAt: null,
      updatedBy: null,
      updatedByType: null,
      updatedByName: null,
    });
    expect(card?.details).toEqual({ text: null, links: [], technologies: [] });
  });

  it('writes one field, keeps the others untouched and records author and time', () => {
    const id = createProject();
    const command = planCommand(0);
    const outcome = repository.applyFieldCommand(
      OWNER,
      'plan-1',
      fingerprintFieldCommand(id, command),
      id,
      command,
      NOW,
    );

    expect(outcome.result).toBe('applied');
    if (outcome.result !== 'applied') {
      return;
    }
    expect(outcome.version).toEqual({
      version: 1,
      updatedAt: '2026-12-13T20:00:00.000Z',
      updatedBy: OWNER,
      updatedByType: 'owner',
      updatedByName: null,
    });

    const card = repository.findCard(id);
    expect(card?.plan).toBe('Faza 1');
    expect(card?.versions.plan.version).toBe(1);
    expect(card?.versions.name.version).toBe(0);
    expect(card?.name).toBe('Projekt');
  });

  it('replays one key without bumping the version again, even after a later edit', () => {
    const id = createProject();
    const command = planCommand(0);
    const fingerprint = fingerprintFieldCommand(id, command);
    repository.applyFieldCommand(OWNER, 'plan-1', fingerprint, id, command, NOW);

    const later = nameCommand(0, 'Nowa nazwa');
    repository.applyFieldCommand(OWNER, 'name-1', fingerprintFieldCommand(id, later), id, later, NOW + 1000);

    const replay = repository.applyFieldCommand(OWNER, 'plan-1', fingerprint, id, command, NOW + 2000);
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'replayed') {
      return;
    }
    // The replayed answer is the command's own result, not the current row.
    expect(replay.value).toBe('Faza 1');
    expect(replay.version.version).toBe(1);
    expect(replay.card.name).toBe('Nowa nazwa');
    expect(replay.card.versions.plan.version).toBe(1);
  });

  it('refuses the same key with a changed command', () => {
    const id = createProject();
    const first = planCommand(0);
    repository.applyFieldCommand(OWNER, 'plan-1', fingerprintFieldCommand(id, first), id, first, NOW);

    const changed = readFieldCommand('plan', { value: 'Inny plan', expectedVersion: 0 });
    if (changed === undefined) {
      throw new Error('the command was rejected');
    }
    const outcome = repository.applyFieldCommand(
      OWNER,
      'plan-1',
      fingerprintFieldCommand(id, changed),
      id,
      changed,
      NOW + 500,
    );
    expect(outcome).toEqual({ result: 'idempotency_conflict' });
    expect(repository.findCard(id)?.plan).toBe('Faza 1');
  });

  it('answers a stale version with the newer value and writes nothing', () => {
    const id = createProject();
    const first = planCommand(0);
    repository.applyFieldCommand(OWNER, 'plan-1', fingerprintFieldCommand(id, first), id, first, NOW);

    const stale = readFieldCommand('plan', { value: 'Moja wersja', expectedVersion: 0 });
    if (stale === undefined) {
      throw new Error('the command was rejected');
    }
    const outcome = repository.applyFieldCommand(
      OWNER,
      'plan-2',
      fingerprintFieldCommand(id, stale),
      id,
      stale,
      NOW + 1000,
    );

    expect(outcome).toEqual({
      result: 'version_conflict',
      field: 'plan',
      expectedVersion: 0,
      current: {
        value: 'Faza 1',
        version: {
          version: 1,
          updatedAt: '2026-12-13T20:00:00.000Z',
          updatedBy: OWNER,
          updatedByType: 'owner',
          updatedByName: null,
        },
      },
    });
    expect(repository.findCard(id)?.plan).toBe('Faza 1');
    // The refused key left no success record behind.
    const registered = database
      .prepare('SELECT COUNT(*) AS count FROM project_field_command WHERE idempotency_key = ?')
      .get('plan-2') as { count: number };
    expect(registered.count).toBe(0);
  });

  it('lets two sessions write independent fields without a false conflict', () => {
    const id = createProject();
    const plan = planCommand(0);
    const name = nameCommand(0, 'Zmieniona nazwa');

    const first = repository.applyFieldCommand(OWNER, 'plan-1', fingerprintFieldCommand(id, plan), id, plan, NOW);
    const second = repository.applyFieldCommand(OWNER, 'name-1', fingerprintFieldCommand(id, name), id, name, NOW);

    expect(first.result).toBe('applied');
    expect(second.result).toBe('applied');
    const card = repository.findCard(id);
    expect(card?.plan).toBe('Faza 1');
    expect(card?.name).toBe('Zmieniona nazwa');
  });

  it('writes the details text and links together under one version', () => {
    const id = createProject();
    const command = readFieldCommand('details', {
      value: {
        text: 'Repozytorium i makiety',
        links: [
          { label: 'Repozytorium', url: 'https://github.com/example/project' },
          { label: 'Makiety', url: 'https://designs.example.com/v/1' },
        ],
      },
      expectedVersion: 0,
    });
    if (command === undefined) {
      throw new Error('the command was rejected');
    }

    const outcome = repository.applyFieldCommand(OWNER, 'details-1', fingerprintFieldCommand(id, command), id, command, NOW);
    expect(outcome.result).toBe('applied');

    const card = repository.findCard(id);
    expect(card?.details.text).toBe('Repozytorium i makiety');
    expect(card?.details.links).toEqual([
      { label: 'Repozytorium', url: 'https://github.com/example/project' },
      { label: 'Makiety', url: 'https://designs.example.com/v/1' },
    ]);
    expect(card?.versions.details.version).toBe(1);

    const cleared = readFieldCommand('details', { value: { text: '', links: [] }, expectedVersion: 1 });
    if (cleared === undefined) {
      throw new Error('the clear command was rejected');
    }
    repository.applyFieldCommand(OWNER, 'details-2', fingerprintFieldCommand(id, cleared), id, cleared, NOW + 1000);
    expect(repository.findCard(id)?.details).toEqual({ text: null, links: [], technologies: [] });
  });

  it('changes the status through its own command and version', () => {
    const id = createProject();
    const command = readStatusCommand({ value: 'paused', expectedVersion: 0 });
    if (command === undefined) {
      throw new Error('the command was rejected');
    }
    const outcome = repository.applyFieldCommand(OWNER, 'status-1', fingerprintFieldCommand(id, command), id, command, NOW);
    expect(outcome.result).toBe('applied');

    const card = repository.findCard(id);
    expect(card?.status).toBe('paused');
    expect(card?.versions.status.version).toBe(1);
    // The list reads the same stored row.
    expect(repository.listProjects().find((project) => project.id === id)?.status).toBe('paused');
  });

  it('survives a reopen of the database with the same values and versions', () => {
    const id = createProject();
    const command = planCommand(0);
    repository.applyFieldCommand(OWNER, 'plan-1', fingerprintFieldCommand(id, command), id, command, NOW);
    database.close();

    database = openDatabase(join(directory, 'test.sqlite'));
    repository = new ProjectRepository(database);
    const card = repository.findCard(id);
    expect(card?.plan).toBe('Faza 1');
    expect(card?.versions.plan.version).toBe(1);

    const replay = repository.applyFieldCommand(
      OWNER,
      'plan-1',
      fingerprintFieldCommand(id, command),
      id,
      command,
      NOW + 5000,
    );
    expect(replay.result).toBe('replayed');
  });
});

describe('create replay', () => {
  it('keeps the owner replay representation and reads an older snapshot without steps', () => {
    const created = repository.createProject(
      OWNER,
      'owner-replay',
      'b'.repeat(64),
      { name: 'Panel', status: 'planned', description: null, currentState: null },
      NOW,
    );
    if (created.result === 'conflict') {
      throw new Error('the owner create was refused');
    }
    const replay = repository.createProject(
      OWNER,
      'owner-replay',
      'b'.repeat(64),
      { name: 'Panel', status: 'planned', description: null, currentState: null },
      NOW + 1000,
    );
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'replayed') {
      return;
    }
    expect(replay.project.id).toBe(created.project.id);
    expect(replay.project.steps).toEqual({ total: 0, done: 0, nextStep: null });

    database
      .prepare(
        `INSERT INTO projects (id, name, status, description, current_state, created_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run('legacy-1', 'Starszy panel', 'planned', null, null, '2026-01-02T03:04:05.000Z', OWNER);
    database
      .prepare(
        `INSERT INTO project_create_command
           (owner_id, operation, idempotency_key, request_fingerprint, project_id, result_snapshot, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        OWNER,
        'create_project',
        'legacy-replay',
        'c'.repeat(64),
        'legacy-1',
        JSON.stringify({
          id: 'legacy-1',
          name: 'Starszy panel',
          status: 'planned',
          description: null,
          currentState: null,
          createdAt: '2026-01-02T03:04:05.000Z',
          createdBy: OWNER,
        }),
        '2026-01-02T03:04:05.000Z',
      );
    const stored = repository.findCreateCommand(OWNER, 'legacy-replay');
    expect(stored?.snapshot.steps).toEqual({ total: 0, done: 0, nextStep: null });
    expect(stored?.snapshot.source).toBeNull();
    const legacyReplay = repository.createProject(
      OWNER,
      'legacy-replay',
      'c'.repeat(64),
      { name: 'Starszy panel', status: 'planned', description: null, currentState: null },
      NOW + 2000,
    );
    expect(legacyReplay.result).toBe('replayed');
    if (legacyReplay.result !== 'replayed') {
      return;
    }
    expect(legacyReplay.project.id).toBe('legacy-1');
    expect(legacyReplay.project.name).toBe('Starszy panel');
  });
});

describe('initial plan and milestones', () => {
  const AUTHOR = { type: 'agent' as const, id: 'agent-token', name: 'Codex', source: 'mcp' as const };

  function createWithPlan(
    key: string,
    plan: string | null,
    steps: readonly { text: string; state: 'open' | 'done' }[],
    nowMs = NOW,
  ) {
    const outcome = repository.createProject(
      OWNER,
      key,
      'd'.repeat(64),
      { name: 'Projekt z planem', status: 'active', description: null, currentState: 'Etap 1' },
      nowMs,
      { author: AUTHOR, plan, steps },
    );
    if (outcome.result === 'conflict') {
      throw new Error('the create command was refused');
    }
    return outcome.project.id;
  }

  it('stores the plan at version 0 and writes the milestones in order with their states', () => {
    const id = createWithPlan('plan-1', 'Etap 1\nEtap 2', [
      { text: 'Kamień pierwszy', state: 'done' },
      { text: 'Kamień drugi', state: 'done' },
      { text: 'Kamień trzeci', state: 'open' },
      { text: 'Kamień czwarty', state: 'open' },
    ]);
    const card = repository.findCard(id);
    expect(card?.plan).toBe('Etap 1\nEtap 2');
    // The plan is initial card data, not a field command: it keeps version 0.
    expect(card?.versions.plan).toEqual({
      version: 0,
      updatedAt: null,
      updatedBy: null,
      updatedByType: null,
      updatedByName: null,
    });
    expect(card?.steps).toEqual({
      total: 4,
      done: 2,
      nextStep: { id: card?.stepList[2]?.id ?? '', text: 'Kamień trzeci' },
    });
    expect(card?.stepList.map((step) => [step.text, step.state, step.version])).toEqual([
      ['Kamień pierwszy', 'done', 0],
      ['Kamień drugi', 'done', 0],
      ['Kamień trzeci', 'open', 0],
      ['Kamień czwarty', 'open', 0],
    ]);
    // Positions are the accepted order, so the card and the list agree.
    expect(
      (database
        .prepare('SELECT position FROM project_step WHERE project_id = ? ORDER BY position ASC')
        .all(id) as { position: number }[]).map((row) => row.position),
    ).toEqual([0, 1, 2, 3]);
    // A done milestone names the create's author and time as its execution; an
    // open one claims none.
    expect(card?.stepList[0]).toMatchObject({
      createdAt: new Date(NOW).toISOString(),
      createdBy: AUTHOR.id,
      doneAt: new Date(NOW).toISOString(),
      doneBy: AUTHOR.id,
      doneByType: 'agent',
      doneByName: 'Codex',
    });
    expect(card?.stepList[2]).toMatchObject({
      doneAt: null,
      doneBy: null,
      doneByType: null,
      doneByName: null,
    });
    // The order version stays at its initial state: no reorder has happened.
    expect(card?.stepOrder).toEqual({ version: 0, updatedAt: null, updatedBy: null });
    // The list read derives the same progress and next step.
    expect(repository.listProjects().find((project) => project.id === id)?.steps).toEqual(card?.steps);
  });

  it('keeps the original plan and step list in the stored result after later changes', () => {
    const id = createWithPlan('plan-2', 'Plan pierwotny', [
      { text: 'Pierwszy', state: 'done' },
      { text: 'Drugi', state: 'open' },
    ]);
    const stored = repository.findCreateCommand(OWNER, 'plan-2');
    expect(stored?.snapshot.plan).toBe('Plan pierwotny');
    expect(stored?.snapshot.stepList).toEqual([
      { id: expect.any(String), text: 'Pierwszy', state: 'done' },
      { id: expect.any(String), text: 'Drugi', state: 'open' },
    ]);
    expect(stored?.snapshot.steps).toEqual({ total: 2, done: 1, nextStep: { id: expect.any(String), text: 'Drugi' } });

    const planEdit = readFieldCommand('plan', { value: 'Plan zmieniony', expectedVersion: 0 });
    if (planEdit === undefined) {
      throw new Error('the plan edit was rejected');
    }
    repository.applyFieldCommand(OWNER, 'plan-2-edit', fingerprintFieldCommand(id, planEdit), id, planEdit, NOW + 1000);

    const replay = repository.createProject(
      OWNER,
      'plan-2',
      'd'.repeat(64),
      { name: 'Projekt z planem', status: 'active', description: null, currentState: 'Etap 1' },
      NOW + 2000,
      { author: AUTHOR, plan: 'Plan pierwotny', steps: [{ text: 'Pierwszy', state: 'done' }, { text: 'Drugi', state: 'open' }] },
    );
    expect(replay.result).toBe('replayed');
    expect(repository.findCreateCommand(OWNER, 'plan-2')?.snapshot.plan).toBe('Plan pierwotny');
    // The current card keeps the later edit.
    expect(repository.findCard(id)?.plan).toBe('Plan zmieniony');
  });

  it('accepts a card with no plan and no steps, and every step done or every step open', () => {
    const empty = createWithPlan('plan-empty', null, []);
    const emptyCard = repository.findCard(empty);
    expect(emptyCard?.plan).toBeNull();
    expect(emptyCard?.stepList).toEqual([]);
    expect(emptyCard?.steps).toEqual({ total: 0, done: 0, nextStep: null });

    const allDone = createWithPlan('plan-all-done', null, [
      { text: 'A', state: 'done' },
      { text: 'B', state: 'done' },
    ]);
    expect(repository.findCard(allDone)?.steps).toEqual({ total: 2, done: 2, nextStep: null });

    const allOpen = createWithPlan('plan-all-open', null, [
      { text: 'A', state: 'open' },
      { text: 'B', state: 'open' },
    ]);
    expect(repository.findCard(allOpen)?.steps).toEqual({
      total: 2,
      done: 0,
      nextStep: { id: expect.any(String), text: 'A' },
    });
  });

  it('leaves no card, step or register row when the create is refused', () => {
    // A create refused under an already used key writes nothing at all.
    const first = createWithPlan('plan-refuse', 'Plan', [{ text: 'Krok', state: 'open' }]);
    expect(repository.findCard(first)?.stepList).toHaveLength(1);
    const refused = repository.createProject(
      OWNER,
      'plan-refuse',
      'e'.repeat(64),
      { name: 'Projekt z planem', status: 'active', description: null, currentState: 'Etap 1' },
      NOW + 1000,
      { author: AUTHOR, plan: 'Inny plan', steps: [{ text: 'Inny krok', state: 'open' }] },
    );
    expect(refused.result).toBe('conflict');
    expect((database.prepare('SELECT COUNT(*) AS count FROM projects').get() as { count: number }).count).toBe(1);
    expect((database.prepare('SELECT COUNT(*) AS count FROM project_step').get() as { count: number }).count).toBe(1);
    expect(repository.findCard(first)?.plan).toBe('Plan');
  });
});

describe('link commands', () => {
  function createWithLinks(links: readonly { label: string; url: string }[]): string {
    const outcome = repository.createProject(
      OWNER,
      `create-links-${links.length}`,
      'a'.repeat(64),
      { name: 'Projekt z linkami', status: 'planned', description: null, currentState: null },
      NOW,
      { links },
    );
    if (outcome.result === 'conflict') {
      throw new Error('the create command was refused');
    }
    return outcome.project.id;
  }

  function linkCommand(
    action: 'add' | 'update' | 'remove',
    expectedVersion: number,
    link: { label: string; url: string } | null,
    target: { position: number; label: string; url: string } | null,
  ) {
    return { action, expectedVersion, link, target };
  }

  it('stores the initial links in create order and keeps the section at version 0', () => {
    const id = createWithLinks([
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
      { label: 'Dokumentacja', url: 'https://example.com/docs' },
    ]);
    const card = repository.findCard(id);
    expect(card?.details).toEqual({
      text: null,
      links: [
        { label: 'Repozytorium', url: 'https://github.com/a/b' },
        { label: 'Dokumentacja', url: 'https://example.com/docs' },
      ],
      technologies: [],
    });
    expect(card?.versions.details.version).toBe(0);
    // The stored snapshot keeps the same original list.
    const stored = repository.findCreateCommand(OWNER, 'create-links-2');
    expect(stored?.snapshot.links).toEqual(card?.details.links);
  });

  it('keeps a snapshot without a link key readable as the empty list', () => {
    database
      .prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)')
      .run('legacy-1', 'Starszy panel', 'planned');
    database
      .prepare(
        `INSERT INTO project_create_command
           (owner_id, operation, idempotency_key, request_fingerprint, project_id, result_snapshot, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        OWNER,
        'create_project',
        'legacy-no-links',
        'c'.repeat(64),
        'legacy-1',
        JSON.stringify({
          id: 'legacy-1',
          name: 'Starszy panel',
          status: 'planned',
          description: null,
          currentState: null,
          createdAt: '2026-01-02T03:04:05.000Z',
          createdBy: OWNER,
        }),
        '2026-01-02T03:04:05.000Z',
      );
    const stored = repository.findCreateCommand(OWNER, 'legacy-no-links');
    expect(stored?.snapshot.links).toEqual([]);
  });

  it('applies one link command once and answers the stored effect on a replay', () => {
    const id = createWithLinks([{ label: 'Repozytorium', url: 'https://github.com/a/b' }]);
    const command = linkCommand(
      'add',
      0,
      { label: 'Dokumentacja', url: 'https://example.com/docs' },
      null,
    );
    const fingerprint = 'd'.repeat(64);
    const first = repository.applyLinkCommand(OWNER, 'link-1', fingerprint, id, command, NOW + 1000);
    expect(first.result).toBe('applied');
    if (first.result !== 'applied') {
      return;
    }
    expect(first.details.links).toEqual([
      { label: 'Repozytorium', url: 'https://github.com/a/b' },
      { label: 'Dokumentacja', url: 'https://example.com/docs' },
    ]);
    expect(first.details.text).toBeNull();
    expect(first.version).toMatchObject({ version: 1, updatedBy: OWNER, updatedByType: 'owner' });

    const replay = repository.applyLinkCommand(OWNER, 'link-1', fingerprint, id, command, NOW + 2000);
    expect(replay.result).toBe('replayed');
    expect(repository.findCard(id)?.versions.details.version).toBe(1);
    expect(repository.findCard(id)?.details.links).toHaveLength(2);

    const changed = repository.applyLinkCommand(
      OWNER,
      'link-1',
      'e'.repeat(64),
      id,
      command,
      NOW + 3000,
    );
    expect(changed.result).toBe('idempotency_conflict');
  });

  it('answers the same address under another label as url_conflict without writing', () => {
    const id = createWithLinks([{ label: 'Repository', url: 'https://example.com/repo' }]);
    const outcome = repository.applyLinkCommand(
      OWNER,
      'link-url-conflict',
      'b'.repeat(64),
      id,
      linkCommand('add', 0, { label: 'New label', url: 'https://example.com/repo' }, null),
      NOW + 1000,
    );
    expect(outcome).toEqual({
      result: 'url_conflict',
      links: [{ label: 'Repository', url: 'https://example.com/repo' }],
      conflicts: [{ position: 0, label: 'Repository', url: 'https://example.com/repo' }],
    });
    expect(repository.findCard(id)?.versions.details.version).toBe(0);
    expect(repository.findCard(id)?.details.links).toHaveLength(1);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 0,
    });
  });

  it('answers the stored section itself on a replay, not the card as it stands later', () => {
    const id = createWithLinks([{ label: 'Repository', url: 'https://example.com/repo' }]);
    const command = linkCommand(
      'add',
      0,
      { label: 'Docs', url: 'https://example.com/docs' },
      null,
    );
    const fingerprint = 'c'.repeat(64);
    const first = repository.applyLinkCommand(OWNER, 'link-effect', fingerprint, id, command, NOW + 1000);
    expect(first.result).toBe('applied');
    if (first.result !== 'applied') {
      return;
    }
    expect(first.details).toEqual({
      text: null,
      links: [
        { label: 'Repository', url: 'https://example.com/repo' },
        { label: 'Docs', url: 'https://example.com/docs' },
      ],
      technologies: [],
    });

    // The owner writes the whole section afterwards.
    const edit = readFieldCommand('details', {
      value: { text: 'Later owner text', links: [{ label: 'Only', url: 'https://example.com/only' }] },
      expectedVersion: 1,
    });
    if (edit === undefined) {
      throw new Error('the owner edit was rejected');
    }
    repository.applyFieldCommand(
      OWNER,
      'owner-after-effect',
      fingerprintFieldCommand(id, edit),
      id,
      edit,
      NOW + 2000,
    );

    const replay = repository.applyLinkCommand(OWNER, 'link-effect', fingerprint, id, command, NOW + 3000);
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'replayed') {
      return;
    }
    // The stored effect is the first one, in full; the card is the fresh read.
    expect(replay.details).toEqual(first.details);
    expect(replay.version).toEqual(first.version);
    expect(replay.card.details).toEqual({
      text: 'Later owner text',
      links: [{ label: 'Only', url: 'https://example.com/only' }],
      technologies: [],
    });
    expect(repository.findCard(id)?.versions.details.version).toBe(2);
  });

  it('answers an update naming the element own pair as already_present', () => {
    const id = createWithLinks([{ label: 'Repository', url: 'https://example.com/repo' }]);
    const outcome = repository.applyLinkCommand(
      OWNER,
      'link-unchanged',
      'a'.repeat(63) + 'b',
      id,
      linkCommand(
        'update',
        0,
        { label: 'Repository', url: 'https://example.com/repo' },
        { position: 0, label: 'Repository', url: 'https://example.com/repo' },
      ),
      NOW + 1000,
    );
    expect(outcome).toEqual({
      result: 'already_present',
      links: [{ label: 'Repository', url: 'https://example.com/repo' }],
    });
    expect(repository.findCard(id)?.versions.details.version).toBe(0);
    expect(database.prepare('SELECT COUNT(*) AS count FROM project_field_command').get()).toEqual({
      count: 0,
    });
  });

  it('answers a stale version with the current section and writes nothing', () => {
    const id = createWithLinks([{ label: 'Repozytorium', url: 'https://github.com/a/b' }]);
    const outcome = repository.applyLinkCommand(
      OWNER,
      'link-stale',
      'f'.repeat(64),
      id,
      linkCommand('remove', 3, null, { position: 0, label: 'Repozytorium', url: 'https://github.com/a/b' }),
      NOW + 1000,
    );
    expect(outcome).toMatchObject({
      result: 'version_conflict',
      expectedVersion: 3,
      current: {
        value: { text: null, links: [{ label: 'Repozytorium', url: 'https://github.com/a/b' }] },
        version: { version: 0 },
      },
    });
    expect(repository.findCard(id)?.details.links).toHaveLength(1);
  });

  it('registers the link command apart from a panel edit of the whole section', () => {
    const id = createWithLinks([]);
    repository.applyLinkCommand(
      OWNER,
      'shared-key',
      'a'.repeat(64),
      id,
      linkCommand('add', 0, { label: 'Repozytorium', url: 'https://github.com/a/b' }, null),
      NOW + 1000,
    );
    // The same key spelling under the panel's full-section operation is a
    // different register row, so neither can answer for the other.
    expect(repository.findLinkCommand(OWNER, 'shared-key')).toEqual({ fingerprint: 'a'.repeat(64) });
    expect(repository.findFieldCommand(OWNER, 'set_project_field:details', 'shared-key')).toBeUndefined();
  });
});

describe('technologies', () => {
  function saveDetails(id: string, key: string, expectedVersion: number, value: Record<string, unknown>) {
    const command = readFieldCommand('details', { value, expectedVersion });
    if (command === undefined) throw new Error('the command was rejected');
    return repository.applyFieldCommand(OWNER, key, fingerprintFieldCommand(id, command), id, command, NOW);
  }

  it('keeps the list when a save does not name it and clears it on an empty one (T2-3)', () => {
    const id = createProject();
    saveDetails(id, 'tech-1', 0, { text: null, links: [], technologies: ['TypeScript', 'React'] });
    const kept = saveDetails(id, 'tech-2', 1, { text: 'Tekst', links: [] });
    expect(kept).toMatchObject({ result: 'applied', value: { text: 'Tekst', technologies: ['TypeScript', 'React'] } });
    expect(repository.findCard(id)?.details.technologies).toEqual(['TypeScript', 'React']);
    saveDetails(id, 'tech-3', 2, { text: 'Tekst', links: [], technologies: [] });
    expect(repository.findCard(id)?.details.technologies).toEqual([]);
    expect(database.prepare('SELECT technologies FROM projects WHERE id = ?').pluck().get(id)).toBeNull();
  });

  it('answers a stale save with the current list (T2-5)', () => {
    const id = createProject();
    saveDetails(id, 'tech-1', 0, { text: null, links: [], technologies: ['Vite'] });
    expect(saveDetails(id, 'tech-2', 0, { text: null, links: [], technologies: ['React'] })).toMatchObject({
      result: 'version_conflict',
      current: { value: { technologies: ['Vite'] }, version: { version: 1 } },
    });
  });

  it('replays a result stored before the list existed (T2-3)', () => {
    const id = createProject();
    const value = { text: 'Dawny tekst', links: [] };
    saveDetails(id, 'old', 0, value);
    const stored = JSON.parse(
      database.prepare('SELECT result_snapshot FROM project_field_command').pluck().get() as string,
    ) as { value: Record<string, unknown> };
    delete stored.value['technologies'];
    database.prepare('UPDATE project_field_command SET result_snapshot = ?').run(JSON.stringify(stored));
    expect(saveDetails(id, 'old', 0, value)).toMatchObject({
      result: 'replayed',
      value: { text: 'Dawny tekst', links: [], technologies: [] },
      version: { version: 1 },
    });
  });

  it('logs the list as its own key', () => {
    const id = createProject();
    saveDetails(id, 'tech-1', 0, { text: null, links: [], technologies: ['Vite'] });
    expect(
      database
        .prepare('SELECT before_json, after_json FROM project_change_log ORDER BY id DESC LIMIT 1')
        .get(),
    ).toEqual({ before_json: '{"technologies":[]}', after_json: '{"technologies":["Vite"]}' });
  });

  it('keeps the list through every single-link command (T2-4)', () => {
    const id = createProject();
    saveDetails(id, 'tech-1', 0, { text: null, links: [], technologies: ['Docker', 'SQLite'] });
    const link = { label: 'Kod', url: 'https://example.com/a' };
    const changed = { label: 'Kod', url: 'https://example.com/b' };
    const commands: LinkCommand[] = [
      { action: 'add', expectedVersion: 1, link, target: null },
      { action: 'update', expectedVersion: 2, link: changed, target: { position: 0, ...link } },
      { action: 'remove', expectedVersion: 3, link: null, target: { position: 0, ...changed } },
    ];
    commands.forEach((command, index) => {
      const outcome = repository.applyLinkCommand(OWNER, `link-${index}`, 'a'.repeat(64), id, command, NOW);
      expect(outcome).toMatchObject({ result: 'applied', details: { technologies: ['Docker', 'SQLite'] } });
    });
    expect(repository.findCard(id)?.details).toEqual({ text: null, links: [], technologies: ['Docker', 'SQLite'] });
  });
});
