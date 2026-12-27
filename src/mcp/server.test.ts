import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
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
import { ATTESTATION_TTL_MS, encodeAttestation } from './attestation.js';
import { OwnerApprovalRepository } from './approvals.js';
import { DirectoryBindingRepository } from './bindings.js';
import { BindingChallengeRepository } from './challenges.js';
import { McpDeviceRepository } from './devices.js';
import { directoryIdentity, generateDeviceKeyPair } from './local-state.js';
import {
  GET_CONTEXT_CHALLENGE_TOOL_NAME,
  READ_PROJECT_CARD_TOOL_NAME,
  READ_PROJECT_CONTEXT_TOOL_NAME,
  SEARCH_PROJECTS_TOOL_NAME,
  createProjectManagerMcpServer,
} from './server.js';
import { McpClientTokenRepository } from './tokens.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let steps: ProjectStepRepository;
let tokens: McpClientTokenRepository;
let approvals: OwnerApprovalRepository;
let devices: McpDeviceRepository;
let bindings: DirectoryBindingRepository;
let challenges: BindingChallengeRepository;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-15T18:00:00.000Z');
let approvalTokenId = '';
let approvalSeq = 0;

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-server-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  steps = new ProjectStepRepository(database);
  tokens = new McpClientTokenRepository(database);
  approvals = new OwnerApprovalRepository(database);
  devices = new McpDeviceRepository(database, approvals);
  bindings = new DirectoryBindingRepository(database, approvals);
  challenges = new BindingChallengeRepository(database);
  approvalTokenId = tokens.issue('Owner', NOW).record.id;
  approvalSeq = 0;
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

/**
 * One request the owner already approved, as the local command would leave it.
 *
 * The repositories only apply an approved request, so every fixture has to create
 * the decision the owner would have made in the trusted interaction.
 */
function approve(operation: 'register_device' | 'bind_directory', payload: Record<string, unknown>): string {
  approvalSeq += 1;
  const approval = approvals.create({
    operation,
    payload,
    summary: 'Zatwierdzona zmiana w próbie.',
    nowMs: NOW,
    tokenId: approvalTokenId,
    requestKey: `request-${String(approvalSeq).padStart(4, '0')}`,
  });
  approvals.decide({
    approvalId: approval.id,
    decision: 'approved',
    expectedFingerprint: approval.fingerprint,
    nowMs: NOW,
  });
  return approval.id;
}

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
 *
 * It also acts as a host: when the server asks this session which directories it
 * is working in, the client answers with the roots it was opened with. That is
 * how a real client supplies the trusted directory context, and it is the only
 * way a test can produce one.
 */
interface TestClient {
  request(
    method: string,
    params?: Record<string, unknown>,
    authInfo?: { tokenId: string },
  ): Promise<JSONRPCResponse>;
  close(): Promise<void>;
  /** How many directory-list requests the server sent this session. */
  rootRequests(): number;
  /** The handshake answer, which carries the server's own instructions. */
  initializeResult(): Record<string, unknown>;
}

/** The roots this fake host declares: one `file:` URI per directory. */
function rootUris(directories: readonly string[]): { uri: string; name: string }[] {
  return directories.map((directory, index) => ({
    uri: `file://${directory}`,
    name: `workspace-${index}`,
  }));
}

async function connect(options: {
  readonly tokens?: McpClientTokenRepository;
  readonly devices?: McpDeviceRepository;
  readonly bindings?: DirectoryBindingRepository;
  readonly challenges?: BindingChallengeRepository;
  readonly now?: () => number;
  readonly publicOrigin?: string;
  readonly port?: number;
  /**
   * The directories this session's host declares.
   *
   * Absent means the host declares no roots at all, which is what a client
   * without workspace configuration does.
   */
  readonly roots?: readonly string[];
} = {}): Promise<TestClient> {
  const server = createProjectManagerMcpServer({
    projects,
    ...(options.publicOrigin !== undefined && { publicOrigin: options.publicOrigin }),
    ...(options.port !== undefined && { port: options.port }),
    ...(options.tokens !== undefined && { tokens: options.tokens }),
    ...(options.devices !== undefined && { devices: options.devices }),
    ...(options.bindings !== undefined && { bindings: options.bindings }),
    ...(options.challenges !== undefined && { challenges: options.challenges }),
    ...(options.now !== undefined && { now: options.now }),
  });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await clientSide.start();

  let nextId = 1;
  let rootRequestCount = 0;
  const declaredRoots = rootUris(options.roots ?? []);
  const pending = new Map<number | string, (message: JSONRPCResponse) => void>();
  clientSide.onmessage = (message: JSONRPCMessage) => {
    // A response carries an id and no method; a notification carries a method.
    if ('id' in message && message.id !== null && message.id !== undefined && !('method' in message)) {
      const settle = pending.get(message.id);
      if (settle !== undefined) {
        pending.delete(message.id);
        settle(message as JSONRPCResponse);
      }
      return;
    }

    // A request from the server names a method and carries an id. The host answers
    // the directory listing with what it was opened with, and refuses anything
    // else it does not implement.
    if ('method' in message && 'id' in message && message.id !== null && message.id !== undefined) {
      const requestId = message.id;
      if (message.method === 'roots/list') {
        rootRequestCount += 1;
        void clientSide.send({
          jsonrpc: '2.0',
          id: requestId,
          result: { roots: declaredRoots },
        });
        return;
      }
      void clientSide.send({
        jsonrpc: '2.0',
        id: requestId,
        error: { code: -32601, message: 'Method not found' },
      });
    }
  };

  const send = (message: JSONRPCRequest, authInfo?: { tokenId: string }): Promise<JSONRPCResponse> =>
    new Promise<JSONRPCResponse>((settle, reject) => {
      pending.set(message.id, settle);
      void clientSide
        .send(
          message,
          authInfo === undefined
            ? undefined
            : { authInfo: { token: authInfo.tokenId, clientId: authInfo.tokenId, scopes: [] } },
        )
        .catch(reject);
    });

  const initialized = await send({
    jsonrpc: '2.0',
    id: nextId++,
    method: 'initialize',
    params: {
      protocolVersion: LATEST_PROTOCOL_VERSION,
      // A host that declares roots is one the server may ask which directories
      // this session is working in; a host that declares none is asked nothing.
      capabilities: options.roots === undefined ? {} : { roots: { listChanged: false } },
      clientInfo: { name: 'mcp-read-test', version: '0.0.0' },
    },
  });
  await clientSide.send({ jsonrpc: '2.0', method: 'notifications/initialized' });

  return {
    request: (method, params, authInfo) =>
      send(
        {
          jsonrpc: '2.0',
          id: nextId++,
          method,
          ...(params !== undefined && { params }),
        },
        authInfo,
      ),
    rootRequests: () => rootRequestCount,
    initializeResult: () => resultOf(initialized),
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
  it('publishes exactly the two read tools when no binding registry is composed', async () => {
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

  it('publishes the read-only instructions without the write and content guidance', async () => {
    const client = await connect();
    try {
      const instructions = String(client.initializeResult()['instructions'] ?? '');
      expect(instructions).toContain('wyłącznie odczyt rejestru projektów');
      // A read-only build advertises no content rules for an operation it does
      // not publish.
      expect(instructions).not.toContain('append_history_entry');
      expect(instructions).not.toContain('currentState');
      expect(instructions).not.toContain(GET_CONTEXT_CHALLENGE_TOOL_NAME);
      expect(instructions).not.toContain(READ_PROJECT_CONTEXT_TOOL_NAME);
    } finally {
      await client.close();
    }
  });

  it.each(['tokens', 'devices', 'bindings', 'challenges'] as const)(
    'omits context instructions and tools without %s',
    async (missing) => {
      const partial: Parameters<typeof connect>[0] = { tokens, devices, bindings, challenges };
      const options = { ...partial };
      delete options[missing];
      const client = await connect(options);
      try {
        const instructions = String(client.initializeResult()['instructions'] ?? '');
        const listed = resultOf(await client.request('tools/list')) as unknown as { tools: { name: string }[] };
        expect(listed.tools.map(tool => tool.name).sort()).toEqual([READ_PROJECT_CARD_TOOL_NAME, SEARCH_PROJECTS_TOOL_NAME]);
        for (const tool of listed.tools) expect(instructions).toContain(tool.name);
        for (const term of [GET_CONTEXT_CHALLENGE_TOOL_NAME, READ_PROJECT_CONTEXT_TOOL_NAME, 'create_project', 'Powiązanie katalogu:']) {
          expect(instructions).not.toContain(term);
        }
      } finally {
        await client.close();
      }
    },
  );

  it('keeps context guidance for a read server with a binding registry', async () => {
    const client = await connect({ tokens, devices, bindings, challenges });
    try {
      const instructions = String(client.initializeResult()['instructions'] ?? '');
      const listed = resultOf(await client.request('tools/list')) as unknown as { tools: { name: string }[] };
      expect(listed.tools).toHaveLength(4);
      for (const tool of listed.tools) expect(instructions).toContain(tool.name);
      expect(instructions).not.toContain('create_project');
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

describe('MCP binding context tools', () => {
  /**
   * One bound directory, one registered device and one authenticated client.
   *
   * The directory identity is an opaque hash. The server stores it and does not
   * recompute it from a path the client declares.
   */
  function prepareBinding(projectName = 'Projekt Łąka'): {
    projectId: string;
    tokenId: string;
    privateKey: string;
    deviceId: string;
    bindingId: string;
    directory: string;
    directoryId: string;
  } {
    const projectId = createProject(projectName, 'active');
    const keys = generateDeviceKeyPair();
    const registered = devices.register({
      label: 'Mac',
      publicKey: keys.publicKey,
      approvalId: approve('register_device', { label: 'Mac', publicKey: keys.publicKey }),
      nowMs: NOW,
    });
    if (registered.result !== 'registered') {
      throw new Error('the device was not registered');
    }

    // A directory of its own per binding, so two fixtures cannot share an identity.
    const workspace = join(directory, `workspace-${registered.device.id}`);
    mkdirSync(workspace, { recursive: true });
    const directoryId = directoryIdentity(workspace, registered.device.id);

    const established = bindings.establish({
      projectId,
      deviceId: registered.device.id,
      directoryId,
      approvalId: approve('bind_directory', {
        projectId,
        deviceId: registered.device.id,
        directoryId,
      }),
      nowMs: NOW,
    });
    if (established.result !== 'established') {
      throw new Error('the binding was not established');
    }
    const issued = tokens.issue('Codex', NOW);

    return {
      projectId,
      tokenId: issued.record.id,
      privateKey: keys.privateKey,
      deviceId: registered.device.id,
      bindingId: established.binding.id,
      directory: workspace,
      directoryId,
    };
  }

  /** A client whose host declares the given directories for the session. */
  function boundClient(roots?: readonly string[]): Promise<TestClient> {
    return connect({
      tokens,
      devices,
      bindings,
      challenges,
      now: () => NOW,
      ...(roots !== undefined && { roots }),
    });
  }

  function attestFor(
    binding: {
      projectId: string;
      tokenId: string;
      privateKey: string;
      deviceId: string;
      bindingId: string;
      directoryId: string;
    },
    challenge: string,
  ): string {
    return encodeAttestation(
      {
        version: 1,
        purpose: 'read_context',
        clientTokenId: binding.tokenId,
        deviceId: binding.deviceId,
        projectId: binding.projectId,
        bindingId: binding.bindingId,
        directoryId: binding.directoryId,
        challenge,
        issuedAt: new Date(NOW).toISOString(),
        expiresAt: new Date(NOW + ATTESTATION_TTL_MS).toISOString(),
      },
      Buffer.from(binding.privateKey, 'base64url'),
    );
  }

  /** Runs one challenge-and-attestation round and returns the context answer. */
  async function verifyFor(
    client: TestClient,
    binding: { projectId: string; tokenId: string },
    attestation: string,
  ): Promise<Record<string, unknown> & { outcome: string }> {
    return payloadOf(
      await client.request(
        'tools/call',
        { name: READ_PROJECT_CONTEXT_TOOL_NAME, arguments: { projectId: binding.projectId, attestation } },
        { tokenId: binding.tokenId },
      ),
    );
  }

  async function challengeFor(
    client: TestClient,
    binding: { projectId: string; tokenId: string },
  ): Promise<string> {
    const answer = payloadOf(
      await client.request(
        'tools/call',
        { name: GET_CONTEXT_CHALLENGE_TOOL_NAME, arguments: { projectId: binding.projectId } },
        { tokenId: binding.tokenId },
      ),
    );
    return answer['challenge'] as string;
  }

  it('publishes the challenge and context tools with the binding registries composed', async () => {
    const client = await boundClient();
    try {
      const tools = (resultOf(await client.request('tools/list')) as unknown as {
        tools: {
          name: string;
          annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean };
        }[];
      }).tools;

      expect(tools.map((tool) => tool.name).sort()).toEqual([
        GET_CONTEXT_CHALLENGE_TOOL_NAME,
        READ_PROJECT_CARD_TOOL_NAME,
        READ_PROJECT_CONTEXT_TOOL_NAME,
        SEARCH_PROJECTS_TOOL_NAME,
      ]);
      for (const tool of tools) {
        expect(tool.annotations?.destructiveHint).toBe(false);
      }
      // Only the two card reads claim to change nothing at all.
      const readOnly = tools
        .filter((tool) => tool.annotations?.readOnlyHint === true)
        .map((tool) => tool.name)
        .sort();
      expect(readOnly).toEqual([READ_PROJECT_CARD_TOOL_NAME, SEARCH_PROJECTS_TOOL_NAME]);
    } finally {
      await client.close();
    }
  });

  it('issues a challenge to the authenticated client and confirms a bound directory once', async () => {
    const binding = prepareBinding();
    const client = await boundClient([binding.directory]);
    try {
      const challengeAnswer = payloadOf(
        await client.request(
          'tools/call',
          { name: GET_CONTEXT_CHALLENGE_TOOL_NAME, arguments: { projectId: binding.projectId } },
          { tokenId: binding.tokenId },
        ),
      );
      expect(challengeAnswer['outcome']).toBe('ok');
      const challenge = challengeAnswer['challenge'] as string;
      expect(challengeAnswer['projectId']).toBe(binding.projectId);
      expect(challengeAnswer['purpose']).toBe('read_context');
      // Asking proves nothing on its own: the challenge is not a credential and
      // no project data travels with it.
      expect(challengeAnswer['project']).toBeUndefined();

      const attestation = attestFor(binding, challenge);
      const verified = await verifyFor(client, binding, attestation);
      expect(verified['outcome']).toBe('ok');
      expect(verified['verified']).toBe(true);
      expect(verified['verificationMethod']).toBe('local_directory');
      expect(verified['context']).toMatchObject({
        card: { id: binding.projectId, name: 'Projekt Łąka', status: 'active' },
        binding: { bindingId: binding.bindingId, directoryId: binding.directoryId },
        device: { label: 'Mac' },
      });
      expect(verified['context']).not.toHaveProperty('sessionRoot');
      expect(JSON.stringify(verified)).not.toContain(binding.directory);
      // The server does not ask the client which directories the session has open.
      expect(client.rootRequests()).toBe(0);

      // The same credential cannot confirm a second read.
      const replay = await verifyFor(client, binding, attestation);
      expect(replay).toMatchObject({ outcome: 'unverified', verified: false, reason: 'challenge_used' });
      // No project data travels with an unverified answer.
      expect(replay['context']).toBeUndefined();
    } finally {
      await client.close();
    }
  });

  it('verifies a signed binding even when the client declares no roots or a different directory', async () => {
    const binding = prepareBinding();
    const elsewhere = join(directory, 'somewhere-else');
    mkdirSync(elsewhere, { recursive: true });

    for (const roots of [[], [elsewhere], undefined] as const) {
      const client = roots === undefined
        ? await connect({ tokens, devices, bindings, challenges, now: () => NOW })
        : await boundClient(roots);
      try {
        const challenge = await challengeFor(client, binding);
        const answer = await verifyFor(client, binding, attestFor(binding, challenge));
        expect(answer['verified']).toBe(true);
        expect(answer['verificationMethod']).toBe('local_directory');
        expect(answer['context']).not.toHaveProperty('sessionRoot');
        expect(client.rootRequests()).toBe(0);
      } finally {
        await client.close();
      }
    }
  });

  it('answers a read without a credential as unverified while the card read still works', async () => {
    const binding = prepareBinding();
    const client = await boundClient([binding.directory]);
    try {
      const unverified = payloadOf(
        await client.request(
          'tools/call',
          { name: READ_PROJECT_CONTEXT_TOOL_NAME, arguments: { projectId: binding.projectId } },
          { tokenId: binding.tokenId },
        ),
      );
      expect(unverified).toMatchObject({ outcome: 'unverified', verified: false, reason: 'no_credential' });

      // The documented read of the source card by id stays available.
      const card = payloadOf(
        await client.request(
          'tools/call',
          { name: READ_PROJECT_CARD_TOOL_NAME, arguments: { projectId: binding.projectId } },
          { tokenId: binding.tokenId },
        ),
      );
      expect(card['outcome']).toBe('ok');
      expect((card['project'] as Record<string, unknown>)['id']).toBe(binding.projectId);
    } finally {
      await client.close();
    }
  });

  it('refuses a challenge and a context read from a client the value was not issued to', async () => {
    const binding = prepareBinding();
    const other = tokens.issue('Cursor', NOW);
    const client = await boundClient([binding.directory]);
    try {
      const challengeAnswer = payloadOf(
        await client.request(
          'tools/call',
          { name: GET_CONTEXT_CHALLENGE_TOOL_NAME, arguments: { projectId: binding.projectId } },
          { tokenId: binding.tokenId },
        ),
      );
      const attestation = attestFor(binding, challengeAnswer['challenge'] as string);

      // The credential names the first client's token, so the second client's
      // session cannot use it.
      const refused = payloadOf(
        await client.request(
          'tools/call',
          {
            name: READ_PROJECT_CONTEXT_TOOL_NAME,
            arguments: { projectId: binding.projectId, attestation },
          },
          { tokenId: other.record.id },
        ),
      );
      // The challenge is bound to the client that asked for it, so the second
      // client's session cannot even resolve it: it answers exactly as a value
      // that was never issued.
      expect(refused).toMatchObject({ outcome: 'unverified', reason: 'challenge_unknown' });
      expect(refused['context']).toBeUndefined();
    } finally {
      await client.close();
    }
  });

  it('refuses a challenge for an unknown project without creating a binding', async () => {
    const client = await boundClient();
    const issued = tokens.issue('Codex', NOW);
    try {
      const missing = payloadOf(
        await client.request(
          'tools/call',
          { name: GET_CONTEXT_CHALLENGE_TOOL_NAME, arguments: { projectId: 'no-such-project' } },
          { tokenId: issued.record.id },
        ),
      );
      expect(missing).toMatchObject({ outcome: 'not_found' });
      expect(missing['challenge']).toBeUndefined();
      expect(bindings.list()).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it('refuses a context read with no authenticated client at all', async () => {
    const binding = prepareBinding();
    const client = await boundClient([binding.directory]);
    try {
      // A transport that carries no authentication cannot confirm a binding,
      // because no client is named by the challenge it would answer.
      const answer = payloadOf(
        await client.request('tools/call', {
          name: READ_PROJECT_CONTEXT_TOOL_NAME,
          arguments: { projectId: binding.projectId, attestation: 'pmb1.anything.anything' },
        }),
      );
      expect(answer).toMatchObject({ outcome: 'unverified', reason: 'no_credential' });
    } finally {
      await client.close();
    }
  });

  it('refuses a malformed argument before it attempts a verification', async () => {
    const binding = prepareBinding();
    const client = await boundClient([binding.directory]);
    try {
      const blank = payloadOf(
        await client.request(
          'tools/call',
          { name: READ_PROJECT_CONTEXT_TOOL_NAME, arguments: { projectId: '  ', attestation: 'x' } },
          { tokenId: binding.tokenId },
        ),
      );
      expect(blank['outcome']).toBe('invalid_input');

      // A value that is not a string cannot be read as a credential at all, so
      // the declared schema refuses it instead of the handler attempting one.
      const wrongType = await client.request(
        'tools/call',
        { name: READ_PROJECT_CONTEXT_TOOL_NAME, arguments: { projectId: binding.projectId, attestation: 42 } },
        { tokenId: binding.tokenId },
      );
      const refused =
        ('error' in wrongType && wrongType.error !== undefined) ||
        ('result' in wrongType && (wrongType.result as { isError?: boolean }).isError === true);
      expect(refused).toBe(true);
    } finally {
      await client.close();
    }
  });
});

describe('identity of a card on the MCP wire', () => {
  it('separates historical names per card and enforces the inclusive retention window', async () => {
    const id = createProject('A', 'active');
    const other = createProject('Other', 'active');
    const windowMs = 2_592_000_000;
    const rename = (name: string, version: number, when: number) => {
      const result = projects.applyFieldCommand(OWNER, 'rename-' + version, 'c'.repeat(64), id, {
        field: 'name', name, expectedVersion: version,
      }, when);
      expect(result.result).toBe('applied');
    };
    rename('B', 0, NOW - windowMs);
    rename('C', 1, NOW);
    let clock = NOW;
    const client = await connect({ now: () => clock });
    const check = async (projectId: string, projectName: string) => {
      const result = payloadOf(await client.request('tools/call', {
        name: READ_PROJECT_CARD_TOOL_NAME, arguments: { projectId, projectName },
      }));
      expect(result['outcome']).toBe('ok');
      expect(JSON.stringify(result)).not.toContain('before_json');
      return result['nameMatch'];
    };
    try {
      expect(await check(id, 'A')).toBe('previous');
      expect(await check(id, 'B')).toBe('previous');
      expect(await check(id, 'C')).toBe('current');
      expect(await check(other, 'A')).toBe('unknown');
      expect(await check(id, 'b')).toBe('unknown');
      expect(await check(id, ' B ')).toBe('unknown');
      clock -= 1;
      expect(await check(id, 'B')).toBe('unknown');
      clock += 2;
      expect(await check(id, 'A')).toBe('unknown');
      rename('A', 2, clock);
      expect(await check(id, 'A')).toBe('current');
      const originalRows = database.prepare('SELECT * FROM project_change_log ORDER BY id').all();
      const reads = database.prepare('SELECT total_changes()').pluck().get();
      expect(await check(id, 'B')).toBe('previous');
      expect(database.prepare('SELECT total_changes()').pluck().get()).toBe(reads);
      expect(database.prepare('SELECT * FROM project_change_log ORDER BY id').all()).toEqual(originalRows);
      database.exec("UPDATE project_change_log SET before_json='{' WHERE before_json IS NOT NULL");
      expect(await check(id, 'B')).toBe('unknown');
      database.exec('DELETE FROM project_change_log');
      expect(await check(id, 'B')).toBe('unknown');
      expect(await check(id, 'A')).toBe('current');
    } finally {
      await client.close();
    }
  });

  it('keeps explicit HTTP and SSH port 443 separate from default HTTPS during MCP lookup', async () => {
    const addresses = [
      'ssh://git@git.example:443/Repo',
      'http://git.example:443/Repo',
      'https://git.example/Repo',
      'ssh://git@git.example:444/Repo',
    ];
    const ids = addresses.map((url, index) => {
      const id = createProject('Port ' + index, 'planned', NOW + index);
      database.prepare('INSERT INTO project_link(project_id, position, label, url) VALUES(?, ?, ?, ?)')
        .run(id, 0, 'Repozytorium', url);
      return id;
    });
    const client = await connect();
    try {
      for (const [index, repositoryUrl] of addresses.entries()) {
        const result = payloadOf(await client.request('tools/call', {
          name: SEARCH_PROJECTS_TOOL_NAME, arguments: { repositoryUrl },
        }));
        const expected = index < 2 ? ids.slice(0, 2) : [ids[index]];
        expect(result).toMatchObject({
          outcome: 'ok',
          repositoryUrl: ['https://git.example:443/Repo', 'https://git.example:443/Repo',
            'https://git.example/Repo', 'https://git.example:444/Repo'][index],
          totalMatches: expected.length,
          matches: expect.arrayContaining(expected.map((id) => expect.objectContaining({ id }))),
        });
      }
    } finally {
      await client.close();
    }
  });

  it('does not identify a lone default HTTPS card by SSH or HTTP on port 443', async () => {
    const id = createProject('HTTPS', 'planned', NOW);
    database.prepare('INSERT INTO project_link(project_id, position, label, url) VALUES(?, ?, ?, ?)')
      .run(id, 0, 'Repozytorium', 'https://git.example/Repo');
    const client = await connect();
    try {
      const search = async (repositoryUrl: string) => payloadOf(await client.request('tools/call', {
        name: SEARCH_PROJECTS_TOOL_NAME, arguments: { repositoryUrl },
      }));
      for (const address of ['ssh://git@git.example:443/Repo', 'http://git.example:443/Repo']) {
        expect(await search(address)).toMatchObject({
          outcome: 'ok', repositoryUrl: 'https://git.example:443/Repo',
          totalMatches: 0, truncated: false, matches: [],
        });
      }
      expect(await search('https://git.example:443/Repo')).toMatchObject({
        outcome: 'ok', totalMatches: 1, truncated: false, matches: [{ id }],
      });
    } finally {
      await client.close();
    }
  });

  it('compares repository links before applying the 20-card limit', async () => {
    for (let index = 0; index < 21; index++) {
      const id = createProject('Karta ' + index, 'planned', NOW + index);
      for (const [position, url] of ['https://git.example/Org/Sub/Repo.git','http://git.example/Org/Sub/Repo/'].entries()) {
        database.prepare('INSERT INTO project_link(project_id, position, label, url) VALUES(?, ?, ?, ?)')
          .run(id, position, 'Repozytorium', url);
      }
    }
    const client = await connect();
    try {
      const search = async (repositoryUrl: string) => payloadOf(await client.request('tools/call', {
        name: SEARCH_PROJECTS_TOOL_NAME, arguments: { repositoryUrl },
      }));
      const result = await search('git@GIT.example:Org/Sub/Repo.git');
      expect(result).toMatchObject({
        outcome: 'ok', totalMatches: 21, truncated: true, limit: 20,
        repositoryUrl: 'https://git.example/Org/Sub/Repo',
      });
      expect(result['matches']).toHaveLength(20);
      for (const address of ['ssh://git@git.example:22/Org/Sub/Repo.git', 'https://git.example/Org/Sub/Repo/']) {
        expect((await search(address))['matches']).toEqual(result['matches']);
      }
      for (const address of ['https://git.example/Org/sub/Repo', 'https://git.example:99/Org/Sub/Repo']) {
        expect((await search(address))['totalMatches']).toBe(0);
      }
    } finally {
      await client.close();
    }
  });
});

it('uses the trusted panel origin, exact legacy ids and an explicit fallback for dot segments', async () => {
  const panel = 'https://pm.example:3100';
  const client = await connect({ publicOrigin: panel, port: 4321 });
  try {
    for (const id of [' ' + 'Ł'.repeat(250) + ' +%:@ ', '.', '..']) {
      database.prepare('INSERT INTO projects(id,name,status) VALUES (?, ?, ?)').run(id, 'Legacy', 'active');
      const read = payloadOf(await client.request('tools/call', {
        name: READ_PROJECT_CARD_TOOL_NAME, arguments: { projectId: id },
      }));
      expect(read['outcome']).toBe('ok');
      expect(read).not.toHaveProperty('nameMatch');
      const url = id.startsWith('.') ? null : panel + '/projects/' + encodeURIComponent(id);
      expect(read['project']).toMatchObject({ id, projectUrl: url });
      if (url === null) expect(read['detail']).toBeTruthy();
    }
  } finally {
    await client.close();
  }
});
