import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintFieldCommand, readStatusCommand } from './field-request.js';
import type { HistoryActor } from './history.js';
import {
  fingerprintAddHistoryEntry,
  fingerprintCorrectHistoryEntry,
  fingerprintDeleteHistoryEntry,
  readAddHistoryCommand,
  readCorrectHistoryCommand,
  readDeleteHistoryCommand,
} from './history-request.js';
import {
  ProjectHistoryRepository,
  type HistoryCommandOutcome,
  type HistoryDeletionOutcome,
} from './history-repository.js';
import { ProjectRepository } from './repository.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let history: ProjectHistoryRepository;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-14T09:00:00.000Z');

/** The panel's own actor: the owner, writing through this application. */
const PANEL_ACTOR: HistoryActor = { type: 'owner', id: OWNER, name: null, source: 'panel' };

/** A synthetic agent identity, for the synthetic-data variant of the read model. */
const AGENT_ACTOR: HistoryActor = {
  type: 'agent',
  id: 'agent-codex',
  name: 'Codex',
  source: 'mcp',
};

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-history-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  history = new ProjectHistoryRepository(database);
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

function createProject(name = 'Projekt'): string {
  const key = `create-${name}`;
  const outcome = projects.createProject(
    OWNER,
    key,
    'a'.repeat(64),
    { name, status: 'planned', description: null, currentState: null },
    NOW,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the create command was refused');
  }
  return outcome.project.id;
}

function addEntry(
  projectId: string,
  key: string,
  text: string,
  actor: HistoryActor = PANEL_ACTOR,
  nowMs = NOW,
): HistoryCommandOutcome {
  const command = readAddHistoryCommand({ text });
  if (command === undefined) {
    throw new Error('the add command was rejected');
  }
  return history.addEntry(
    OWNER,
    key,
    fingerprintAddHistoryEntry(projectId, command),
    projectId,
    command,
    actor,
    nowMs,
  );
}

function correctEntry(
  projectId: string,
  entryId: string,
  key: string,
  text: string,
  expectedVersion: number,
  actor: HistoryActor = PANEL_ACTOR,
  nowMs = NOW,
): HistoryCommandOutcome {
  const command = readCorrectHistoryCommand({ text, expectedVersion });
  if (command === undefined) {
    throw new Error('the correction command was rejected');
  }
  return history.correctEntry(
    OWNER,
    key,
    fingerprintCorrectHistoryEntry(projectId, entryId, command),
    projectId,
    entryId,
    command,
    actor,
    nowMs,
  );
}

function deleteEntry(
  projectId: string,
  entryId: string,
  key: string,
  expectedVersion: number,
  nowMs = NOW,
): HistoryDeletionOutcome {
  const command = readDeleteHistoryCommand({ expectedVersion });
  if (command === undefined) {
    throw new Error('the deletion command was rejected');
  }
  return history.deleteEntry(
    OWNER,
    key,
    fingerprintDeleteHistoryEntry(projectId, entryId, command),
    projectId,
    entryId,
    command,
    nowMs,
  );
}

function closeAndReopen(): void {
  database.close();
  database = openDatabase(join(directory, 'test.sqlite'));
  projects = new ProjectRepository(database);
  history = new ProjectHistoryRepository(database);
}

describe('history entries', () => {
  it('starts a project with an empty history', () => {
    const id = createProject();
    expect(projects.findCard(id)?.history).toEqual([]);
    expect(history.listEntries(id)).toEqual([]);
  });

  it('appends an entry with its author, source, time and first version', () => {
    const id = createProject();
    const outcome = addEntry(id, 'add-1', '  Wynik pracy  ');
    expect(outcome.result).toBe('applied');
    if (outcome.result !== 'applied') {
      return;
    }
    expect(outcome.effect).toMatchObject({
      text: 'Wynik pracy',
      originalText: null,
      version: 1,
      author: { type: 'owner', id: OWNER, name: null },
      source: 'panel',
      createdAt: '2026-12-14T09:00:00.000Z',
      lastCorrection: null,
    });

    const card = projects.findCard(id);
    expect(card?.history).toHaveLength(1);
    expect(card?.history[0]?.id).toBe(outcome.effect.id);
  });

  it('keeps the original text and the original author through two corrections', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Pierwotny wpis', AGENT_ACTOR);
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    const entryId = added.effect.id;

    const first = correctEntry(id, entryId, 'correct-1', 'Pierwsza korekta', 1, PANEL_ACTOR, NOW + 1000);
    expect(first.result).toBe('applied');
    if (first.result !== 'applied') {
      return;
    }
    expect(first.effect).toMatchObject({
      text: 'Pierwsza korekta',
      originalText: 'Pierwotny wpis',
      version: 2,
      // The entry still names the agent that added it, not the corrector.
      author: { type: 'agent', id: 'agent-codex', name: 'Codex' },
      source: 'mcp',
      createdAt: '2026-12-14T09:00:00.000Z',
      lastCorrection: {
        version: 2,
        author: { type: 'owner', id: OWNER, name: null },
        source: 'panel',
        createdAt: '2026-12-14T09:00:01.000Z',
      },
    });

    const second = correctEntry(id, entryId, 'correct-2', 'Druga korekta', 2, PANEL_ACTOR, NOW + 2000);
    expect(second.result).toBe('applied');
    if (second.result !== 'applied') {
      return;
    }
    // The original text and the original author are untouched by the second
    // correction, and the newest correction names itself.
    expect(second.effect).toMatchObject({
      text: 'Druga korekta',
      originalText: 'Pierwotny wpis',
      version: 3,
      author: { type: 'agent', id: 'agent-codex', name: 'Codex' },
      lastCorrection: { version: 3, createdAt: '2026-12-14T09:00:02.000Z' },
    });

    const stored = projects.findCard(id)?.history ?? [];
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ text: 'Druga korekta', originalText: 'Pierwotny wpis', version: 3 });
    // Every correction keeps the content it replaced, oldest first by version.
    const corrections = database
      .prepare('SELECT version, text, author_type, author_id FROM project_history_correction ORDER BY version ASC')
      .all();
    expect(corrections).toEqual([
      { version: 2, text: 'Pierwotny wpis', author_type: 'owner', author_id: OWNER },
      { version: 3, text: 'Pierwsza korekta', author_type: 'owner', author_id: OWNER },
    ]);
  });

  it('distinguishes an agent entry from an owner entry and shows the client name', () => {
    const id = createProject();
    addEntry(id, 'add-1', 'Wpis agenta', AGENT_ACTOR, NOW);
    addEntry(id, 'add-2', 'Wpis właściciela', PANEL_ACTOR, NOW + 1000);

    const [newest, oldest] = projects.findCard(id)?.history ?? [];
    expect(newest).toMatchObject({
      text: 'Wpis właściciela',
      author: { type: 'owner', id: OWNER, name: null },
      source: 'panel',
    });
    expect(oldest).toMatchObject({
      text: 'Wpis agenta',
      author: { type: 'agent', id: 'agent-codex', name: 'Codex' },
      source: 'mcp',
    });
  });

  it('reads newest first and resolves a tie between two entries of one instant by id', () => {
    const id = createProject();
    const first = addEntry(id, 'add-1', 'Pierwszy', PANEL_ACTOR, NOW);
    const second = addEntry(id, 'add-2', 'Drugi', PANEL_ACTOR, NOW);
    const older = addEntry(id, 'add-3', 'Starszy', PANEL_ACTOR, NOW - 60_000);
    if (first.result !== 'applied' || second.result !== 'applied' || older.result !== 'applied') {
      throw new Error('the entries were refused');
    }
    const tie = [first.effect.id, second.effect.id].sort();
    const expected = [...tie, older.effect.id];
    expect(history.listEntries(id).map((entry) => entry.id)).toEqual(expected);
    // The card read and a repeated read answer exactly the same order.
    expect(projects.findCard(id)?.history.map((entry) => entry.id)).toEqual(expected);
    expect(history.listEntries(id).map((entry) => entry.id)).toEqual(expected);
  });

  it('leaves the project fields, plan, steps and status untouched by a correction', () => {
    const id = createProject('Projekt');
    const added = addEntry(id, 'add-1', 'Wpis');
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    const before = projects.findCard(id);
    correctEntry(id, added.effect.id, 'correct-1', 'Poprawiony wpis', 1, PANEL_ACTOR, NOW + 1000);
    const after = projects.findCard(id);
    expect(after?.name).toBe(before?.name);
    expect(after?.status).toBe(before?.status);
    expect(after?.plan).toBe(before?.plan);
    expect(after?.details).toEqual(before?.details);
    expect(after?.stepList).toEqual(before?.stepList);
    expect(after?.versions).toEqual(before?.versions);
  });

  it('survives a restart with the last correction as the current text', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Pierwotny wpis');
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    correctEntry(id, added.effect.id, 'correct-1', 'Skorygowany wpis', 1, PANEL_ACTOR, NOW + 1000);
    closeAndReopen();

    const stored = projects.findCard(id)?.history ?? [];
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      text: 'Skorygowany wpis',
      originalText: 'Pierwotny wpis',
      version: 2,
    });
  });
});

describe('history command results', () => {
  it('replays one key without appending a second entry', () => {
    const id = createProject();
    const command = readAddHistoryCommand({ text: 'Wpis' });
    if (command === undefined) {
      throw new Error('the add command was rejected');
    }
    const fingerprint = fingerprintAddHistoryEntry(id, command);
    const first = history.addEntry(OWNER, 'add-1', fingerprint, id, command, PANEL_ACTOR, NOW);
    const replay = history.addEntry(OWNER, 'add-1', fingerprint, id, command, PANEL_ACTOR, NOW + 5000);

    expect(first.result).toBe('applied');
    expect(replay.result).toBe('replayed');
    if (first.result !== 'applied' || replay.result !== 'replayed') {
      return;
    }
    expect(replay.effect).toEqual(first.effect);
    expect(projects.findCard(id)?.history).toHaveLength(1);
  });

  it('replays the first effect after a later correction and a restart', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Pierwotny wpis');
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    correctEntry(id, added.effect.id, 'correct-1', 'Skorygowany wpis', 1, PANEL_ACTOR, NOW + 1000);
    closeAndReopen();

    const replay = addEntry(id, 'add-1', 'Pierwotny wpis', PANEL_ACTOR, NOW + 5000);
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'applied' && replay.result !== 'replayed') {
      return;
    }
    // The recorded answer describes the append as it happened, not the later text.
    expect(replay.effect).toEqual(added.effect);
    expect(replay.effect.text).toBe('Pierwotny wpis');
    expect(replay.effect.version).toBe(1);
    // The current read shows the corrected text.
    expect(projects.findCard(id)?.history[0]?.text).toBe('Skorygowany wpis');
    expect(projects.findCard(id)?.history).toHaveLength(1);
  });

  it('replays a correction with the entry it produced, after a later correction', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Pierwotny wpis');
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    const first = correctEntry(id, added.effect.id, 'correct-1', 'Pierwsza korekta', 1, PANEL_ACTOR, NOW + 1000);
    if (first.result !== 'applied') {
      throw new Error('the correction was refused');
    }
    correctEntry(id, added.effect.id, 'correct-2', 'Druga korekta', 2, PANEL_ACTOR, NOW + 2000);
    closeAndReopen();

    const replay = correctEntry(
      id,
      added.effect.id,
      'correct-1',
      'Pierwsza korekta',
      1,
      PANEL_ACTOR,
      NOW + 5000,
    );
    expect(replay.result).toBe('replayed');
    if (replay.result !== 'applied' && replay.result !== 'replayed') {
      return;
    }
    expect(replay.effect).toEqual(first.effect);
    expect(projects.findCard(id)?.history[0]?.text).toBe('Druga korekta');
  });

  it('refuses the same key with a changed command', () => {
    const id = createProject();
    addEntry(id, 'add-1', 'Wpis');
    expect(addEntry(id, 'add-1', 'Inny wpis', PANEL_ACTOR, NOW + 1000)).toEqual({
      result: 'idempotency_conflict',
    });
    expect(projects.findCard(id)?.history.map((entry) => entry.text)).toEqual(['Wpis']);
  });

  it('creates a separate entry for an independent append of the same text', () => {
    const id = createProject();
    const first = addEntry(id, 'add-1', 'Ta sama treść', PANEL_ACTOR, NOW);
    const second = addEntry(id, 'add-2', 'Ta sama treść', PANEL_ACTOR, NOW + 1000);
    expect(first.result).toBe('applied');
    expect(second.result).toBe('applied');
    if (first.result !== 'applied' || second.result !== 'applied') {
      return;
    }
    expect(first.effect.id).not.toBe(second.effect.id);
    expect(projects.findCard(id)?.history).toHaveLength(2);
  });

  it('answers a stale correction with the server entry and writes nothing', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Pierwotny wpis');
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    const entryId = added.effect.id;
    // Session A reads version 1, session B corrects it to version 2.
    correctEntry(id, entryId, 'correct-b', 'Wersja B', 1, PANEL_ACTOR, NOW + 1000);

    const stale = correctEntry(id, entryId, 'correct-a', 'Wersja A', 1, PANEL_ACTOR, NOW + 2000);
    expect(stale.result).toBe('version_conflict');
    if (stale.result !== 'version_conflict') {
      return;
    }
    expect(stale.expectedVersion).toBe(1);
    expect(stale.current).toMatchObject({ id: entryId, text: 'Wersja B', version: 2 });

    const stored = projects.findCard(id)?.history ?? [];
    expect(stored[0]?.text).toBe('Wersja B');
    expect(stored[0]?.version).toBe(2);
    // The refused key left no success record behind.
    const registered = database
      .prepare('SELECT COUNT(*) AS count FROM project_history_command WHERE idempotency_key = ?')
      .get('correct-a') as { count: number };
    expect(registered.count).toBe(0);
  });

  it('accepts a deliberate new correction on the version the comparison showed', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Pierwotny wpis');
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    const entryId = added.effect.id;
    correctEntry(id, entryId, 'correct-b', 'Wersja B', 1, PANEL_ACTOR, NOW + 1000);
    const mine = correctEntry(id, entryId, 'correct-a2', 'Wersja A', 2, PANEL_ACTOR, NOW + 2000);
    expect(mine.result).toBe('applied');
    if (mine.result !== 'applied') {
      return;
    }
    expect(mine.effect).toMatchObject({ text: 'Wersja A', version: 3, originalText: 'Pierwotny wpis' });
  });

  it('answers a missing project and an entry of another project without writing', () => {
    const id = createProject();
    const other = createProject('Inny');
    const foreign = addEntry(other, 'add-1', 'Obcy wpis');
    if (foreign.result !== 'applied') {
      throw new Error('the entry was refused');
    }

    expect(addEntry('missing', 'add-missing', 'Wpis')).toEqual({ result: 'not_found' });
    expect(
      correctEntry(id, foreign.effect.id, 'correct-foreign', 'Poprawa', 1),
    ).toEqual({ result: 'entry_not_found' });
    expect(projects.findCard(other)?.history[0]?.text).toBe('Obcy wpis');
  });

  it('keeps history independent of a project status change', () => {
    const id = createProject();
    addEntry(id, 'add-1', 'Wpis');
    const status = readStatusCommand({ value: 'paused', expectedVersion: 0 });
    if (status === undefined) {
      throw new Error('the status command was rejected');
    }
    expect(
      projects.applyFieldCommand(OWNER, 'status-1', fingerprintFieldCommand(id, status), id, status, NOW)
        .result,
    ).toBe('applied');
    expect(projects.findCard(id)?.status).toBe('paused');
    expect(projects.findCard(id)?.history.map((entry) => entry.text)).toEqual(['Wpis']);
  });
});

describe('history deletion', () => {
  it('hides a deleted entry and its corrections from current reads, including after restart', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Pierwotny wpis', AGENT_ACTOR);
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    correctEntry(id, added.effect.id, 'correct-1', 'Skorygowany wpis', 1, PANEL_ACTOR, NOW + 1000);
    const other = addEntry(id, 'add-2', 'Zostaje', PANEL_ACTOR, NOW + 2000);
    if (other.result !== 'applied') {
      throw new Error('the second entry was refused');
    }

    const deleted = deleteEntry(id, added.effect.id, 'delete-1', 2, NOW + 3000);
    expect(deleted.result).toBe('applied');
    if (deleted.result !== 'applied') {
      return;
    }
    expect(deleted.effect).toEqual({
      entryId: added.effect.id,
      version: 2,
      deletedAt: '2026-12-14T09:00:03.000Z',
      deletedBy: OWNER,
    });

    const card = projects.findCard(id);
    expect(card?.history.map((entry) => entry.text)).toEqual(['Zostaje']);
    expect(card?.deletedHistoryEntryIds).toEqual([added.effect.id]);
    expect(history.listEntries(id).map((entry) => entry.id)).toEqual([other.effect.id]);
    expect(projects.listProjects()[0]?.lastChange?.text).toBe('Zostaje');

    const stored = database
      .prepare('SELECT text, version, original_text FROM project_history_entry WHERE id = ?')
      .get(added.effect.id);
    expect(stored).toEqual({ text: 'Skorygowany wpis', version: 2, original_text: 'Pierwotny wpis' });
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM project_history_correction WHERE entry_id = ?').get(
        added.effect.id,
      ),
    ).toEqual({ count: 1 });

    closeAndReopen();
    expect(projects.findCard(id)?.history.map((entry) => entry.text)).toEqual(['Zostaje']);
    expect(projects.findCard(id)?.deletedHistoryEntryIds).toEqual([added.effect.id]);
  });

  it('replays the first deletion and refuses a changed command under the same key', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Wpis');
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    const first = deleteEntry(id, added.effect.id, 'delete-1', 1, NOW + 1000);
    const replay = deleteEntry(id, added.effect.id, 'delete-1', 1, NOW + 5000);
    expect(first.result).toBe('applied');
    expect(replay.result).toBe('replayed');
    if (first.result !== 'applied' || replay.result !== 'replayed') {
      return;
    }
    expect(replay.effect).toEqual(first.effect);
    expect(
      database.prepare('SELECT COUNT(*) AS count FROM project_history_deletion').get(),
    ).toEqual({ count: 1 });

    expect(deleteEntry(id, added.effect.id, 'delete-1', 2, NOW + 6000)).toEqual({
      result: 'idempotency_conflict',
    });
  });

  it('keeps a historical add or correct replay after the entry is deleted', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Pierwotny wpis');
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    const corrected = correctEntry(id, added.effect.id, 'correct-1', 'Skorygowany wpis', 1);
    if (corrected.result !== 'applied') {
      throw new Error('the correction was refused');
    }
    deleteEntry(id, added.effect.id, 'delete-1', 2, NOW + 2000);

    const addReplay = addEntry(id, 'add-1', 'Pierwotny wpis', PANEL_ACTOR, NOW + 3000);
    expect(addReplay.result).toBe('replayed');
    if (addReplay.result !== 'replayed') {
      return;
    }
    expect(addReplay.effect).toEqual(added.effect);
    expect(projects.findCard(id)?.history).toEqual([]);

    const correctReplay = correctEntry(
      id,
      added.effect.id,
      'correct-1',
      'Skorygowany wpis',
      1,
      PANEL_ACTOR,
      NOW + 4000,
    );
    expect(correctReplay.result).toBe('replayed');
    if (correctReplay.result !== 'replayed') {
      return;
    }
    expect(correctReplay.effect).toEqual(corrected.effect);
    expect(projects.findCard(id)?.history).toEqual([]);
  });

  it('refuses a new correction of a deleted entry and a stale deletion of a visible one', () => {
    const id = createProject();
    const added = addEntry(id, 'add-1', 'Pierwotny wpis');
    if (added.result !== 'applied') {
      throw new Error('the entry was refused');
    }
    correctEntry(id, added.effect.id, 'correct-1', 'Nowsza treść', 1, PANEL_ACTOR, NOW + 1000);

    const stale = deleteEntry(id, added.effect.id, 'delete-stale', 1, NOW + 2000);
    expect(stale.result).toBe('version_conflict');
    if (stale.result !== 'version_conflict') {
      return;
    }
    expect(stale.current).toMatchObject({ id: added.effect.id, text: 'Nowsza treść', version: 2 });
    expect(projects.findCard(id)?.history).toHaveLength(1);

    deleteEntry(id, added.effect.id, 'delete-1', 2, NOW + 3000);
    expect(correctEntry(id, added.effect.id, 'correct-2', 'Po usunięciu', 2)).toEqual({
      result: 'entry_not_found',
    });
    expect(deleteEntry(id, added.effect.id, 'delete-2', 2, NOW + 4000)).toEqual({
      result: 'entry_not_found',
    });
  });

  it('does not leak another project deletion ids and allows a new entry of the same text', () => {
    const id = createProject();
    const other = createProject('Inny');
    const added = addEntry(id, 'add-1', 'Ta sama treść');
    const foreign = addEntry(other, 'add-other', 'Obcy wpis');
    if (added.result !== 'applied' || foreign.result !== 'applied') {
      throw new Error('the entries were refused');
    }
    deleteEntry(other, foreign.effect.id, 'delete-other', 1, NOW + 1000);
    expect(projects.findCard(id)?.deletedHistoryEntryIds).toEqual([]);
    expect(deleteEntry(id, foreign.effect.id, 'delete-foreign', 1)).toEqual({
      result: 'entry_not_found',
    });

    deleteEntry(id, added.effect.id, 'delete-1', 1, NOW + 2000);
    const again = addEntry(id, 'add-2', 'Ta sama treść', PANEL_ACTOR, NOW + 3000);
    expect(again.result).toBe('applied');
    if (again.result !== 'applied') {
      return;
    }
    expect(again.effect.id).not.toBe(added.effect.id);
    expect(projects.findCard(id)?.history.map((entry) => entry.text)).toEqual(['Ta sama treść']);
  });
});
