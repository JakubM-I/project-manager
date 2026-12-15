import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  InMemoryTransport,
  LATEST_PROTOCOL_VERSION,
  type JSONRPCMessage,
  type JSONRPCRequest,
  type JSONRPCResponse,
} from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintAddStep, readAddStepCommand } from '../projects/step-request.js';
import { ProjectRepository } from '../projects/repository.js';
import { ProjectStepRepository } from '../projects/step-repository.js';
import {
  READ_PROJECT_CARD_TOOL_NAME,
  SEARCH_PROJECTS_TOOL_NAME,
  createProjectManagerMcpServer,
} from './server.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let steps: ProjectStepRepository;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-15T18:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-server-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  steps = new ProjectStepRepository(database);
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

function createProject(name: string, status: 'planned' | 'active' | 'paused' | 'done', nowMs = NOW): string {
  const outcome = projects.createProject(
    OWNER,
    `create-${name}`,
    'a'.repeat(64),
    { name, status, description: null, currentState: null },
    nowMs,
  );
  if (outcome.result === 'conflict') {
    throw new Error('the create command was refused');
  }
  return outcome.project.id;
}

/**
 * A minimal JSON-RPC client over the SDK's linked in-memory transports.
 *
 * It sends the handshake the protocol needs and then one request at a time, so a
 * test reads exactly the wire answer a real client would.
 */
interface TestClient {
  request(method: string, params?: Record<string, unknown>): Promise<JSONRPCResponse>;
  close(): Promise<void>;
}


async function connect(): Promise<TestClient> {
  const server = createProjectManagerMcpServer({ projects });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await clientSide.start();

  let nextId = 1;
  const pending = new Map<number | string, (message: JSONRPCResponse) => void>();
  clientSide.onmessage = (message: JSONRPCMessage) => {
    // A response carries an id and no method; a notification carries a method.
    if ('id' in message && message.id !== null && message.id !== undefined && !('method' in message)) {
      const settle = pending.get(message.id);
      if (settle !== undefined) {
        pending.delete(message.id);
        settle(message as JSONRPCResponse);
      }
    }
  };

  const send = (message: JSONRPCRequest): Promise<JSONRPCResponse> =>
    new Promise<JSONRPCResponse>((settle, reject) => {
      pending.set(message.id, settle);
      void clientSide.send(message).catch(reject);
    });

  await send({
    jsonrpc: '2.0',
    id: nextId++,
    method: 'initialize',
    params: {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: 'mcp-read-test', version: '0.0.0' },
    },
  });
  await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' });

  return {
    request: (method, params) =>
      send({
        jsonrpc: '2.0',
        id: nextId++,
        method,
        ...(params !== undefined && { params }),
      }),
    close: async () => {
      await clientSide.close();
      await server.close();
    },
  };
}

/** The text block of one tool answer, parsed from its JSON payload. */
function payloadOf(response: JSONRPCResponse): Record<string, unknown> & { outcome: string } {
  if (!('result' in response) || response.result === undefined) {
    throw new Error(`the request failed: ${JSON.stringify(response)}`);
  }
  const result = response.result as {
    content: { type: string; text: string }[];
    isError?: boolean;
  };
  const [first] = result.content;
  return JSON.parse(first?.text ?? '{}') as Record<string, unknown> & { outcome: string };
}

/** The result payload of one request, or a failure naming the error answer. */
function resultOf(response: JSONRPCResponse): Record<string, unknown> {
  if (!('result' in response) || response.result === undefined) {
    throw new Error(`the request failed: ${JSON.stringify(response)}`);
  }
  return response.result as Record<string, unknown>;
}

describe('MCP read server', () => {
  it('publishes exactly the two read tools, both marked read-only', async () => {
    const client = await connect();
    try {
      const listed = await client.request('tools/list');
      const tools = (resultOf(listed) as unknown as {
        tools: {
          name: string;
          annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
        }[];
      }).tools;

      expect(tools.map((tool) => tool.name).sort()).toEqual([
        READ_PROJECT_CARD_TOOL_NAME,
        SEARCH_PROJECTS_TOOL_NAME,
      ]);
      for (const tool of tools) {
        expect(tool.annotations?.readOnlyHint).toBe(true);
        // Nothing in this surface claims a destructive or open-world effect.
        expect(tool.annotations?.destructiveHint).toBe(false);
      }
    } finally {
      await client.close();
    }
  });

  it('answers a search with deterministic matches and a distinguishable empty result', async () => {
    // Distinct creation times, so the registry order is fixed: newest first.
    createProject('Projekt Łąka', 'active', NOW);
    createProject('PROJEKT ZAKOŃCZONY', 'done', NOW + 1000);
    const client = await connect();
    try {
      const found = payloadOf(
        await client.request('tools/call', {
          name: SEARCH_PROJECTS_TOOL_NAME,
          arguments: { query: 'projekt' },
        }),
      );
      expect(found['outcome']).toBe('ok');
      expect(found['totalMatches']).toBe(2);
      expect(found['truncated']).toBe(false);
      expect((found['matches'] as { name: string; status: string }[]).map((match) => match.name)).toEqual([
        'PROJEKT ZAKOŃCZONY',
        'Projekt Łąka',
      ]);
      expect((found['matches'] as { status: string }[]).map((match) => match.status)).toEqual([
        'done',
        'active',
      ]);

      const empty = payloadOf(
        await client.request('tools/call', {
          name: SEARCH_PROJECTS_TOOL_NAME,
          arguments: { query: 'nie ma takiego' },
        }),
      );
      // An empty match is a successful answer with no project, never a chosen one.
      expect(empty).toMatchObject({ outcome: 'ok', matches: [], totalMatches: 0 });
    } finally {
      await client.close();
    }
  });

  it('reads a card by exact id and reports an unknown id distinctly', async () => {
    const id = createProject('Projekt Łąka', 'active');
    const command = readAddStepCommand({ text: 'Pierwszy krok' });
    if (command === undefined) {
      throw new Error('the step command was rejected');
    }
    steps.addStep(OWNER, 'step-1', fingerprintAddStep(id, command), id, command, NOW);

    const client = await connect();
    try {
      const read = payloadOf(
        await client.request('tools/call', {
          name: READ_PROJECT_CARD_TOOL_NAME,
          arguments: { projectId: id },
        }),
      );
      expect(read['outcome']).toBe('ok');
      const project = read['project'] as Record<string, unknown>;
      expect(project['id']).toBe(id);
      expect(project['name']).toBe('Projekt Łąka');
      expect(project['status']).toBe('active');
      expect(project['steps']).toEqual({
        total: 1,
        done: 0,
        nextStep: { id: expect.any(String), text: 'Pierwszy krok' },
      });

      const missing = payloadOf(
        await client.request('tools/call', {
          name: READ_PROJECT_CARD_TOOL_NAME,
          arguments: { projectId: 'no-such-project' },
        }),
      );
      expect(missing).toMatchObject({ outcome: 'not_found' });
      expect(missing['project']).toBeUndefined();
    } finally {
      await client.close();
    }
  });

  it('reads a long legacy id that the search itself returned', async () => {
    // The documented acceptance case: an identifier stored before the UUID
    // convention, longer than any bound the agent channel may invent.
    const legacyId = `legacy-${'a'.repeat(211)}`;
    expect([...legacyId].length).toBe(218);
    database
      .prepare('INSERT INTO projects (id, name, status) VALUES (?, ?, ?)')
      .run(legacyId, 'Projekt o długim ID', 'active');

    const client = await connect();
    try {
      const found = payloadOf(
        await client.request('tools/call', {
          name: SEARCH_PROJECTS_TOOL_NAME,
          arguments: { query: 'długim' },
        }),
      );
      const [match] = found['matches'] as { id: string }[];
      expect(match?.id).toBe(legacyId);

      // The exact value the search answered is what the read accepts.
      const read = payloadOf(
        await client.request('tools/call', {
          name: READ_PROJECT_CARD_TOOL_NAME,
          arguments: { projectId: legacyId },
        }),
      );
      expect(read['outcome']).toBe('ok');
      expect((read['project'] as Record<string, unknown>)['id']).toBe(legacyId);
    } finally {
      await client.close();
    }
  });

  it('publishes a search description that matches what the search actually does', async () => {
    createProject('Łódź', 'active');
    const client = await connect();
    try {
      const tools = (resultOf(await client.request('tools/list')) as unknown as {
        tools: {
          name: string;
          description?: string;
          inputSchema?: { properties?: Record<string, { description?: string }> };
        }[];
      }).tools;
      const search = tools.find((tool) => tool.name === SEARCH_PROJECTS_TOOL_NAME);
      const descriptions = [
        search?.description ?? '',
        search?.inputSchema?.properties?.['query']?.description ?? '',
      ].join(' ');

      // The published text must not promise to ignore Polish letters, because
      // the search keeps them.
      expect(descriptions).toContain('diakrytyczne');
      expect(descriptions).not.toMatch(/ignoruje[^.]*polskie znaki/);
      expect(descriptions).not.toMatch(/polskie znaki nie mają znaczenia/);

      // Case is folded, diacritics are not: the documented pair of queries.
      const upper = payloadOf(
        await client.request('tools/call', {
          name: SEARCH_PROJECTS_TOOL_NAME,
          arguments: { query: 'łÓDŹ' },
        }),
      );
      expect(upper['matches']).toEqual([{ id: expect.any(String), name: 'Łódź', status: 'active' }]);

      const unaccented = payloadOf(
        await client.request('tools/call', {
          name: SEARCH_PROJECTS_TOOL_NAME,
          arguments: { query: 'lodz' },
        }),
      );
      expect(unaccented).toMatchObject({ outcome: 'ok', matches: [], totalMatches: 0 });
    } finally {
      await client.close();
    }
  });

  it('refuses an argument shape the tool does not declare', async () => {
    const client = await connect();
    try {
      const response = await client.request('tools/call', {
        name: SEARCH_PROJECTS_TOOL_NAME,
        arguments: { query: 'projekt', status: 'active' },
      });
      // The declared schema closes the object, so an extra argument is refused
      // by the protocol layer instead of being silently ignored.
      const failed = 'error' in response && response.error !== undefined;
      const errorResult =
        'result' in response && (response.result as { isError?: boolean }).isError === true;
      expect(failed || errorResult).toBe(true);

      const unknownTool = await client.request('tools/call', {
        name: 'write_project_progress',
        arguments: {},
      });
      expect('error' in unknownTool && unknownTool.error !== undefined).toBe(true);
    } finally {
      await client.close();
    }
  });

  it('answers a fragment its own reader refuses as invalid input, not as an empty match', async () => {
    const client = await connect();
    try {
      // A control character passes the schema's type check and is refused by the
      // handler, which must be distinguishable from a successful empty search.
      const rejected = payloadOf(
        await client.request('tools/call', {
          name: SEARCH_PROJECTS_TOOL_NAME,
          arguments: { query: 'projekt\u0000' },
        }),
      );
      expect(rejected['outcome']).toBe('invalid_input');
      expect(rejected['matches']).toBeUndefined();

      // A blank id is a malformed request, while a well-formed one that names no
      // project is `not_found`; the two are never the same answer.
      const blank = payloadOf(
        await client.request('tools/call', {
          name: READ_PROJECT_CARD_TOOL_NAME,
          arguments: { projectId: '  ' },
        }),
      );
      expect(blank['outcome']).toBe('invalid_input');

      const unknown = payloadOf(
        await client.request('tools/call', {
          name: READ_PROJECT_CARD_TOOL_NAME,
          arguments: { projectId: '  unknown-id  ' },
        }),
      );
      expect(unknown['outcome']).toBe('not_found');
    } finally {
      await client.close();
    }
  });
});
