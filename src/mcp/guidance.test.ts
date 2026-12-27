import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { InMemoryTransport, LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { ProjectHistoryRepository } from '../projects/history-repository.js';
import { ProjectRepository } from '../projects/repository.js';
import { ProjectStepRepository } from '../projects/step-repository.js';
import { OwnerApprovalRepository } from './approvals.js';
import { DirectoryBindingRepository } from './bindings.js';
import { BindingChallengeRepository } from './challenges.js';
import { McpDeviceRepository } from './devices.js';
import { CREATE_PROJECT_TOOL_NAME } from './create-tools.js';
import { createProjectManagerMcpServer } from './server.js';
import { McpClientTokenRepository } from './tokens.js';
import { WriteConfirmationRepository } from './write-confirmations.js';
import { APPEND_HISTORY_TOOL_NAME, UPDATE_CURRENT_STATE_TOOL_NAME } from './write-tools.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;

const NOW = Date.parse('2026-12-20T12:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-guidance-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

interface ToolDescription {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema?: {
    readonly properties?: Record<
      string,
      { readonly description?: string; readonly items?: { readonly properties?: Record<string, unknown> } }
    >;
  };
}

/**
 * Opens one full server — every write and create tool — over the in-memory
 * transport and answers with the handshake instructions and the tool list.
 *
 * It reads what a client actually receives, so the shared content rules are
 * checked where they are published rather than in the source that builds them.
 */
async function readSurface(): Promise<{
  readonly instructions: string;
  readonly tools: readonly ToolDescription[];
  close(): Promise<void>;
}> {
  const tokens = new McpClientTokenRepository(database);
  const approvals = new OwnerApprovalRepository(database);
  const server = createProjectManagerMcpServer({
    projects,
    tokens,
    devices: new McpDeviceRepository(database, approvals),
    bindings: new DirectoryBindingRepository(database, approvals),
    challenges: new BindingChallengeRepository(database),
    history: new ProjectHistoryRepository(database),
    steps: new ProjectStepRepository(database),
    database,
    confirmations: new WriteConfirmationRepository(database),
    now: () => NOW,
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await clientSide.start();

  const pending = new Map<number, (message: unknown) => void>();
  let nextId = 1;
  clientSide.onmessage = (message: unknown) => {
    const candidate = message as { id?: number; method?: string };
    if (candidate.method === undefined && typeof candidate.id === 'number') {
      pending.get(candidate.id)?.(message);
      pending.delete(candidate.id);
    }
  };
  const send = (method: string, params?: Record<string, unknown>): Promise<Record<string, unknown>> =>
    new Promise((settle) => {
      const id = nextId++;
      pending.set(id, (message) => settle(message as Record<string, unknown>));
      void clientSide.send(
        { jsonrpc: '2.0', id, method, ...(params !== undefined && { params }) } as never,
        undefined,
      );
    });

  const initialized = (await send('initialize', {
    protocolVersion: LATEST_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: 'guidance-surface', version: '0.0.0' },
  })) as unknown as { result: { instructions?: string } };
  await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' } as never);
  const listed = (await send('tools/list')) as unknown as { result: { tools: ToolDescription[] } };

  return {
    instructions: initialized.result.instructions ?? '',
    tools: listed.result.tools,
    close: async () => {
      await clientSide.close();
      await server.close();
    },
  };
}

describe('MCP content guidance', () => {
  it('publishes the shared rules to every client through the initialize instructions', async () => {
    const surface = await readSurface();
    try {
      const instructions = surface.instructions;
      expect(instructions.length).toBeLessThanOrEqual(4096);
      expect(surface.tools).toHaveLength(13);
      for (const operation of ['get_context_challenge', 'read_project_context', 'create_project']) {
        expect(surface.tools.map(tool => tool.name)).toContain(operation);
        expect(instructions).toContain(operation);
      }
      for (const word of ['search_projects', 'Git', 'create_project', 'historią', 'bez formularza i terminala', 'opcjonalne']) {
        expect(instructions.slice(0, 512)).toContain(word);
      }
      expect(instructions).toContain(
        'Inne ID w projectUrl niż projectId? Nawet przy zgodnej nazwie zapytaj właściciela. Do odpowiedzi wstrzymaj zapisy i edycję pliku.',
      );
      expect(instructions).toContain('append_history_entries');
      // M-005-TASK-010: the default path needs only the id and the name.
      expect(instructions).toContain('podaj projectId i projectName z pliku lub karty; mode pomiń');
      expect(instructions).toContain('unknown — zapytaj właściciela');
      expect(instructions).toContain('od najstarszego do najnowszego');
      expect(instructions).toContain('Zwykła kolejna aktualizacja projektu opisuje nowo potwierdzone rezultaty');
      // A.1: the current state describes now, not the next work.
      expect(instructions).toContain('currentState');
      expect(instructions).toContain('Kolejne prace należą do planu i kroków');
      expect(instructions).toContain('Gotowe:');
      expect(instructions).toContain('• Moduły 1 i 2 z ćwiczeniami oraz sprawdzianem wiedzy.');
      // A.1: the repository is a link, never only description text.
      expect(instructions).toContain('„Repozytorium”');
      expect(instructions).toContain('Adres zapisany wyłącznie w opisie nie uzupełnia linków karty');
      // A.1: plan and steps stay at milestone level with a confirmed state.
      expect(instructions).toContain('kamień milowy');
      expect(instructions).toContain('Stan done wymaga potwierdzonego wykonania całego kamienia');
      // A.1: materials are checked before the proposal, and nothing is guessed.
      expect(instructions).toContain('historię Git');
      expect(instructions).toContain('nie zgaduj dat, wykonania ani adresu');
      expect(instructions).toContain('Jedna zgoda obejmuje kartę i wpisy');
      expect(instructions).not.toMatch(/Samodzielne[^.]*utworzenie karty/);
      // The example reaches the client as plain text with real line breaks.
      expect(instructions).toContain('Etap: przygotowanie materiałów kursu — 2 z 8 modułów gotowe.\n\nGotowe:');
      // The rules are shared, not tied to one engine's own files.
      expect(instructions).not.toContain('.codex');
      expect(instructions).not.toContain('.cursor');
    } finally {
      await surface.close();
    }
  });

  it('describes the plan and step fields of the published tools', async () => {
    const surface = await readSurface();
    try {
      const create = surface.tools.find((tool) => tool.name === CREATE_PROJECT_TOOL_NAME);
      expect(create?.inputSchema?.properties).toHaveProperty('plan');
      expect(create?.inputSchema?.properties).toHaveProperty('steps');
      const stepItem = create?.inputSchema?.properties?.['steps']?.items?.properties ?? {};
      expect(Object.keys(stepItem).sort()).toEqual(['state', 'text']);
      expect(create?.description).toContain('kamień milowy');
      expect(create?.description).toContain('Formularz pokazuje opis, stan, plan i wszystkie kroki w kolejności');

      const history = surface.tools.find((tool) => tool.name === APPEND_HISTORY_TOOL_NAME);
      expect(history?.description).toContain('Jeden wpis to jeden samodzielny wynik');
      expect(history?.description).toContain(
        'Zwykła kolejna aktualizacja opisuje nowo potwierdzone rezultaty, decyzje lub zmianę blokady od ostatniego zapisu',
      );
      expect(history?.inputSchema?.properties?.['text']?.description).toContain(
        'rzeczywistą datę lub zakres dat',
      );

      const state = surface.tools.find((tool) => tool.name === UPDATE_CURRENT_STATE_TOOL_NAME);
      expect(state?.description).toContain('Kolejne prace należą do planu i kroków');
      expect(state?.inputSchema?.properties?.['value']?.description).toContain('aktualny etap i postęp');
    } finally {
      await surface.close();
    }
  });
});
