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
import {
  APPEND_STEPS_GUIDANCE,
  CURRENT_STATE_GUIDANCE,
  CURRENT_STATE_UPDATE_GUIDANCE,
  DESCRIPTION_GUIDANCE,
  PLAN_GUIDANCE,
  REPOSITORY_LINK_GUIDANCE,
  STEPS_GUIDANCE,
  TECHNOLOGIES_GUIDANCE,
  TECHNOLOGIES_UPDATE_GUIDANCE,
} from './field-guidance.js';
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
      // Shorter than the 4088 characters it had before the field rules moved out.
      expect(instructions.length).toBeLessThan(4088);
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
      // M-008-TASK-001: the fields describe themselves, so the shared text only
      // points at them and names what holds between two fields.
      expect(instructions).toContain('Każde pole wypełnij według jego opisu w narzędziu.');
      expect(instructions).toContain('Przy rejestracji Plan i Kroki zawierają te same kamienie milowe w tej samej kolejności.');
      expect(instructions).toContain('Później Kroki mogą mieć dodatkowe pozycje właściciela.');
      expect(instructions).toContain('planUnavailableReason');
      expect(instructions).not.toContain('Gotowe:');
      expect(instructions).not.toContain('„Repozytorium”');
      // A.1: materials are checked before the proposal, and nothing is guessed.
      expect(instructions).toContain('historię Git');
      expect(instructions).toContain('nie zgaduj dat, wykonania ani adresu');
      expect(instructions).toContain('Jedna zgoda obejmuje kartę i wpisy');
      expect(instructions).not.toMatch(/Samodzielne[^.]*utworzenie karty/);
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
      expect(state?.inputSchema?.properties?.['value']?.description).toContain('aktualny etap i postęp');
    } finally {
      await surface.close();
    }
  });

  it('publishes one definition of each field in every tool that writes it', async () => {
    const surface = await readSurface();
    try {
      const field = (tool: string, name: string): string =>
        surface.tools.find((entry) => entry.name === tool)?.inputSchema?.properties?.[name]?.description ?? '';

      for (const tool of ['create_project', 'update_project_context']) {
        expect(field(tool, 'description')).toContain(DESCRIPTION_GUIDANCE);
        expect(field(tool, 'plan')).toContain(PLAN_GUIDANCE);
        expect(field(tool, 'technologies')).toContain(TECHNOLOGIES_GUIDANCE);
      }
      // M-008-TASK-002: technologies have their own field, so no description asks for them.
      expect(DESCRIPTION_GUIDANCE).not.toContain('Dodaj akapit');
      expect(field('create_project', 'technologies')).toContain('Wymagane dla prowadzonego projektu.');
      expect(field('update_project_context', 'technologies')).toContain(TECHNOLOGIES_UPDATE_GUIDANCE);
      expect(surface.instructions).toContain('technologii');
      expect(surface.instructions.length).toBeLessThanOrEqual(4096);
      expect(JSON.stringify(surface)).not.toContain('Szczegóły i linki');
      expect(field('create_project', 'steps')).toContain(STEPS_GUIDANCE);
      expect(field('update_project_context', 'appendSteps')).toContain(STEPS_GUIDANCE);
      expect(field('update_project_context', 'appendSteps')).toContain(APPEND_STEPS_GUIDANCE);
      expect(field('create_project', 'currentState')).toContain(CURRENT_STATE_GUIDANCE);
      expect(field(UPDATE_CURRENT_STATE_TOOL_NAME, 'value')).toContain(CURRENT_STATE_GUIDANCE);
      // A new session has to read the stored state before it replaces it.
      expect(field(UPDATE_CURRENT_STATE_TOOL_NAME, 'value')).toContain(CURRENT_STATE_UPDATE_GUIDANCE);
      expect(CURRENT_STATE_UPDATE_GUIDANCE).toContain('read_project_card');
      // The example keeps its real line breaks.
      expect(CURRENT_STATE_GUIDANCE).toContain('2 z 8 modułów gotowe.\n\nGotowe:\n• Moduły 1 i 2');
      expect(field('create_project', 'links')).toContain(REPOSITORY_LINK_GUIDANCE);
      expect(field('change_project_link', 'link')).toContain(REPOSITORY_LINK_GUIDANCE);

      // The old wording asked for a summary and contradicted the plan rule.
      expect(JSON.stringify(surface)).not.toMatch(/skrót głównych etapów/i);
      for (const tool of surface.tools) {
        expect(tool.description?.length ?? 0, tool.name).toBeLessThanOrEqual(4096);
      }
    } finally {
      await surface.close();
    }
  });
});
