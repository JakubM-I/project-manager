import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createRequestStateCodec, type ServerContext } from '@modelcontextprotocol/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type SqliteDatabase } from '../db/database.js';
import { prepareMigrations, runMigrations } from '../db/migrations.js';
import { fingerprintCreateProjectInput } from '../projects/create-request.js';
import { fingerprintFieldCommand, readFieldCommand } from '../projects/field-request.js';
import { ProjectHistoryRepository } from '../projects/history-repository.js';
import { initialCurrentStateMeta } from '../projects/project.js';
import { ProjectRepository } from '../projects/repository.js';
import { fingerprintAddStep, fingerprintStepState, readAddStepCommand, readStepStateCommand } from '../projects/step-request.js';
import { ProjectStepRepository } from '../projects/step-repository.js';
import { OwnerApprovalRepository } from './approvals.js';
import { DirectoryBindingRepository } from './bindings.js';
import { BindingChallengeRepository } from './challenges.js';
import { beginCreate, readCreateRequest, resumeCreate, type CreateDependencies } from './create.js';
import { CreateConfirmationRepository } from './create-confirmations.js';
import {
  CREATE_CONFIRMATION_KEY,
  createConfirmationMessage,
  handleCreateTool,
  type PendingCreateState,
  type PendingDecisionState,
} from './create-tools.js';
import { McpDeviceRepository } from './devices.js';
import { projectCardAnswer } from './read.js';
import { McpClientTokenRepository } from './tokens.js';
import { beginWrite, readWriteRequest, type WriteDependencies } from './write.js';
import { WriteConfirmationRepository } from './write-confirmations.js';
import { handleWriteTool, type PendingWriteState } from './write-tools.js';

let directory: string;
let database: SqliteDatabase;
let projects: ProjectRepository;
let tokens: McpClientTokenRepository;
let confirmations: CreateConfirmationRepository;
let deps: CreateDependencies;
let clock: number;

const OWNER = 'owner';
const NOW = Date.parse('2026-12-20T10:00:00.000Z');

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'pm-mcp-create-'));
  database = openDatabase(join(directory, 'test.sqlite'));
  runMigrations(database, prepareMigrations(resolve(import.meta.dirname, '..', '..', 'migrations')));
  projects = new ProjectRepository(database);
  tokens = new McpClientTokenRepository(database);
  confirmations = new CreateConfirmationRepository(database);
  clock = NOW + 1000;
  deps = {
    database,
    projects,
    tokens,
    confirmations,
    now: () => clock,
  };
});

afterEach(() => {
  if (database.open) {
    database.close();
  }
  rmSync(directory, { recursive: true, force: true });
});

function issueClient(name = 'Codex') {
  const issued = tokens.issue(name, NOW);
  return { tokenId: issued.record.id, clientName: issued.record.clientName };
}

function parse(raw: Record<string, unknown>) {
  const parsed = readCreateRequest(raw);
  if ('outcome' in parsed) {
    throw new Error(`the create request was rejected: ${parsed.outcome}`);
  }
  return parsed;
}

/** What a registration outside these scenarios needs besides its history. */
const NO_PLAN = { description: 'Opis projektu.', technologies: [], planUnavailableReason: 'Brak planu' };

function projectCount(): number {
  return (database.prepare('SELECT COUNT(*) AS count FROM projects').get() as { count: number }).count;
}

describe('MCP create', () => {
  it('opens a form for an idea and writes only after the explicit positive decision', () => {
    const client = issueClient();
    const create = parse({
      idempotencyKey: 'idea-1',
      name: 'Nowy pomysł',
      kind: 'idea',
    });
    const pending = beginCreate(deps, client, create);
    expect(pending.outcome).toBe('confirmation_required');
    expect(projectCount()).toBe(0);
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    expect(pending.form.status).toBe('planned');
    expect(resumeCreate(deps, client, create, pending.confirmationId, 'accepted').outcome).toBe('created');
    expect(projectCount()).toBe(1);
    const card = projects.listProjects()[0];
    expect(card?.name).toBe('Nowy pomysł');
    expect(card?.status).toBe('planned');
    expect(card?.createdByType).toBe('agent');
    expect(card?.createdByName).toBe('Codex');
    expect(card?.source).toBeNull();
  });

  it('asks for missing ongoing data and possible duplicates without writing', () => {
    const client = issueClient();
    expect(readCreateRequest({ idempotencyKey: 'ong-1', name: 'Trwa', kind: 'ongoing' })).toMatchObject({
      outcome: 'needs_clarification',
      reason: 'missing_status',
    });

    projects.createProject(
      OWNER,
      'owner-1',
      fingerprintCreateProjectInput({
        name: 'Nowy pomysł',
        status: 'planned',
        description: null,
        currentState: null,
      }),
      { name: 'Nowy pomysł', status: 'planned', description: null, currentState: null },
      NOW,
    );
    const duplicate = beginCreate(
      deps,
      client,
      parse({ idempotencyKey: 'dup-1', name: 'Nowy pomysł', kind: 'idea' }),
    );
    expect(duplicate).toMatchObject({
      outcome: 'needs_clarification',
      reason: 'possible_duplicate',
    });
    expect(projectCount()).toBe(1);

    expect(
      beginCreate(
        deps,
        client,
        parse({
          idempotencyKey: 'src-missing',
          name: 'Pochodny',
          kind: 'idea',
          sourceProjectId: 'missing-source',
        }),
      ),
    ).toMatchObject({
      outcome: 'needs_clarification',
      reason: 'unknown_source',
    });
    expect(projectCount()).toBe(1);
  });

  it('creates a distinct card after the agreed candidates are named, and a derived card with its source', () => {
    const client = issueClient();
    const source = projects.createProject(
      OWNER,
      'owner-source',
      fingerprintCreateProjectInput({
        name: 'Źródło',
        status: 'active',
        description: null,
        currentState: 'Stan źródła',
      }),
      { name: 'Źródło', status: 'active', description: null, currentState: 'Stan źródła' },
      NOW,
    );
    if (source.result === 'conflict') {
      throw new Error('the source was not created');
    }

    const distinct = parse({
      idempotencyKey: 'distinct-1',
      name: 'Źródło',
      kind: 'idea',
      consideredCandidateIds: [source.project.id],
    });
    const pendingDistinct = beginCreate(deps, client, distinct);
    expect(pendingDistinct.outcome).toBe('confirmation_required');
    if (pendingDistinct.outcome !== 'confirmation_required') {
      return;
    }
    expect(pendingDistinct.form.distinct).toBe(true);
    expect(resumeCreate(deps, client, distinct, pendingDistinct.confirmationId, 'accepted').outcome).toBe(
      'created',
    );

    const derived = parse({
      idempotencyKey: 'derived-1',
      name: 'Kopia katalogu',
      kind: 'ongoing',
      ...NO_PLAN,
      historyUnavailableReason: 'Brak archiwum',
      status: 'active',
      currentState: 'Osobny stan',
      sourceProjectId: source.project.id,
    });
    const pendingDerived = beginCreate(deps, client, derived);
    if (pendingDerived.outcome !== 'confirmation_required') {
      throw new Error('the derived create did not ask for a form');
    }
    const created = resumeCreate(deps, client, derived, pendingDerived.confirmationId, 'accepted');
    expect(created.outcome).toBe('created');
    if (created.outcome !== 'created') {
      return;
    }
    expect(created.source).toEqual({ id: source.project.id, name: 'Źródło' });
    expect(created.binding.state).toBe('not_bound');
    expect(projects.findCard(created.projectId)?.history).toEqual([]);
    expect(projects.findCard(created.projectId)?.stepList).toEqual([]);
    expect(projects.findCard(source.project.id)?.currentState).toBe('Stan źródła');
    expect(projects.findCard(source.project.id)?.status).toBe('active');
  });

  it('replays the same key, refuses a changed proposal and ignores a later similar name', () => {
    const client = issueClient();
    const create = parse({ idempotencyKey: 'replay-1', name: 'Replay', kind: 'idea' });
    const pending = beginCreate(deps, client, create);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    const first = resumeCreate(deps, client, create, pending.confirmationId, 'accepted');
    expect(first.outcome).toBe('created');
    if (first.outcome !== 'created') {
      return;
    }
    const replay = beginCreate(deps, client, create);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      return;
    }
    expect(replay.projectId).toBe(first.projectId);
    expect(projectCount()).toBe(1);

    const changed = parse({ idempotencyKey: 'replay-1', name: 'Inna nazwa', kind: 'idea' });
    expect(beginCreate(deps, client, changed).outcome).toBe('idempotency_conflict');
  });

  it('refuses a declined, expired or foreign decision and a write confirmation cannot authorise create', () => {
    const client = issueClient();
    const other = issueClient('Cursor');
    const create = parse({ idempotencyKey: 'refuse-1', name: 'Odmowa', kind: 'idea' });
    const pending = beginCreate(deps, client, create);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    expect(resumeCreate(deps, client, create, pending.confirmationId, 'declined').outcome).toBe('declined');
    expect(projectCount()).toBe(0);

    const second = parse({ idempotencyKey: 'refuse-2', name: 'Obcy', kind: 'idea' });
    const foreign = beginCreate(deps, client, second);
    if (foreign.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    expect(resumeCreate(deps, other, second, foreign.confirmationId, 'accepted').outcome).toBe(
      'invalid_confirmation',
    );
    expect(confirmations.find(foreign.confirmationId)?.decision).toBeNull();
    expect(projectCount()).toBe(0);

    const expired = parse({ idempotencyKey: 'refuse-3', name: 'Czas', kind: 'idea' });
    const timed = beginCreate(deps, client, expired);
    if (timed.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    clock += 180_000;
    expect(resumeCreate(deps, client, expired, timed.confirmationId, 'accepted').outcome).toBe('expired');
    expect(projectCount()).toBe(0);

    const writeConfirmations = new WriteConfirmationRepository(database);
    expect(writeConfirmations.find(foreign.confirmationId)).toBeUndefined();
  });

  it('requires a new decision when a candidate appears after the form', () => {
    const client = issueClient();
    const create = parse({ idempotencyKey: 'race-1', name: 'Wspólna nazwa', kind: 'idea' });
    const pending = beginCreate(deps, client, create);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    projects.createProject(
      OWNER,
      'owner-race',
      fingerprintCreateProjectInput({
        name: 'Wspólna nazwa',
        status: 'planned',
        description: null,
        currentState: null,
      }),
      { name: 'Wspólna nazwa', status: 'planned', description: null, currentState: null },
      NOW,
    );
    expect(resumeCreate(deps, client, create, pending.confirmationId, 'accepted')).toMatchObject({
      outcome: 'needs_clarification',
      reason: 'possible_duplicate',
    });
    expect(projectCount()).toBe(1);
  });

  it('R3 create: checks dates, NUL and final UTF-8 form bytes', async () => {
    const codec = createRequestStateCodec<PendingDecisionState>({
      key: Buffer.alloc(32, 9),
      ttlSeconds: 600,
      bind: () => '',
    });
    function contextWith(
      inputResponses: Record<string, unknown>,
      requestState?: PendingCreateState,
    ): ServerContext {
      return {
        sessionId: 'session-1',
        mcpReq: {
          id: 1,
          method: 'tools/call',
          signal: new AbortController().signal,
          requestState: <T,>() => requestState as T | undefined,
          inputResponses,
          send: (() => Promise.resolve({})) as unknown as ServerContext['mcpReq']['send'],
          notify: () => Promise.resolve(),
          log: () => Promise.resolve(),
          elicitInput: () => Promise.reject(new Error('not used')),
          requestSampling: () => Promise.reject(new Error('not used')),
        },
        http: { authInfo: { token: '', clientId: '', scopes: [] } },
      } as ServerContext;
    }

    const client = issueClient();
    let index = 0;
    async function propose(text: string, occurredAt = '2024-10-27T02:30:01.001+02:00') {
      const result = await handleCreateTool({ deps, client, rawArguments: { name: 'Test R3', kind: 'idea',
        idempotencyKey: 'r3-' + index++, history: [
          { text: 'Start', occurredAt: '2024-10-27T02:30:00+02:00' },
          { text: 'Jesień', occurredAt: '2024-10-27T02:30:00+01:00' },
          { text: 'Etap', occurredAt: '2024-10-27T02:30:01+02:00' },
          { text, occurredAt },
        ],
      }, ctx: contextWith({}), capabilities: { elicitation: {} }, requestStateCodec: codec });
      if ('inputRequests' in result) {
        expect(text).not.toContain('\u0000');
        return (result as { inputRequests: Record<string, { params: { message: string } }> }).inputRequests[CREATE_CONFIRMATION_KEY]?.params.message;
      }
      const body = JSON.parse((result as { content: { text: string }[] }).content[0]!.text);
      expect(body.outcome).toBe('invalid_input');
      return body.detail;
    }
    for (const bad of ['\u0000x', 'x\u0000y', 'x\u0000']) {
      await propose(bad);
    }
    expect(database.prepare('SELECT count(*) AS n FROM mcp_create_confirmation WHERE decision IS NULL').get()).toEqual({ n: 0 });
    const message = await propose('A\nB');
    for (const part of ['02:30:00 UTC+02:00', '02:30:00 UTC+01:00', '02:30:01 UTC+02:00', '02:30:01.001 UTC+02:00', 'A\nB']) {
      expect(message).toContain(part);
    }
    for (const [year, hour] of [['1969', '00'], ['1970', '00']] as const) {
      for (const fraction of ['', '.001', '.999']) {
        const iso = year + '-12-31T23:59:59' + fraction + 'Z';
        const rendered = await propose('Archiwum', iso);
        expect(rendered).toContain(hour + ':59:59' + fraction + ' UTC+01:00');
      }
    }
    const pad = 16384 - Buffer.byteLength(message) + 3;
    const value = '😀'.repeat(Math.floor(pad / 4)) + 'a'.repeat(pad % 4);
    expect(Buffer.byteLength(await propose(value))).toBe(16384);
    expect(await propose(value + 'a')).toContain('16385');
    expect(projectCount()).toBe(0);
  });

  it('offers one R5 decision field and writes only with accept plus the positive value', async () => {
    const client = issueClient();
    const codec = createRequestStateCodec<PendingDecisionState>({
      key: Buffer.alloc(32, 9),
      ttlSeconds: 600,
      bind: () => '',
    });
    function contextWith(
      inputResponses: Record<string, unknown>,
      requestState?: PendingCreateState,
    ): ServerContext {
      return {
        sessionId: 'session-1',
        mcpReq: {
          id: 1,
          method: 'tools/call',
          signal: new AbortController().signal,
          requestState: <T,>() => requestState as T | undefined,
          inputResponses,
          send: (() => Promise.resolve({})) as unknown as ServerContext['mcpReq']['send'],
          notify: () => Promise.resolve(),
          log: () => Promise.resolve(),
          elicitInput: () => Promise.reject(new Error('not used')),
          requestSampling: () => Promise.reject(new Error('not used')),
        },
        http: { authInfo: { token: '', clientId: '', scopes: [] } },
      } as ServerContext;
    }

    const rawArguments = { idempotencyKey: 'form-1', name: 'Formularz', kind: 'idea' };
    const started = (await handleCreateTool({
      deps,
      client,
      rawArguments,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    })) as {
      inputRequests?: Record<
        string,
        { params?: { message?: string; requestedSchema?: { required?: string[]; properties?: Record<string, { enum?: string[]; default?: unknown }> } } }
      >;
    };
    const request = started.inputRequests?.[CREATE_CONFIRMATION_KEY]?.params;
    expect(request?.requestedSchema?.required).toEqual(['decision']);
    expect(request?.requestedSchema?.properties?.['decision']?.enum).toEqual([
      'Zatwierdzam zapis',
      'Odrzucam zapis',
    ]);
    expect(request?.requestedSchema?.properties?.['decision']?.default).toBeUndefined();
    expect(request?.message).toContain('Utwórz nową kartę');
    expect(request?.message).not.toMatch(/ID: [0-9a-f-]{36}/);

    const form = database
      .prepare('SELECT id FROM mcp_create_confirmation ORDER BY rowid DESC LIMIT 1')
      .get() as { id: string };
    const pending: PendingCreateState = {
      confirmationId: form.id,
      operation: 'create_project',
      expiresAtMs: clock + 60_000,
    };

    const emptyAccept = await handleCreateTool({
      deps,
      client,
      rawArguments,
      ctx: contextWith({ [CREATE_CONFIRMATION_KEY]: { action: 'accept', content: {} } }, pending),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(JSON.parse((emptyAccept as { content: { text: string }[] }).content[0]?.text ?? '{}').outcome).toBe(
      'unconfirmed',
    );
    expect(projectCount()).toBe(0);

    const rawAgain = { idempotencyKey: 'form-2', name: 'Formularz 2', kind: 'idea' };
    await handleCreateTool({
      deps,
      client,
      rawArguments: rawAgain,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const second = database
      .prepare('SELECT id FROM mcp_create_confirmation ORDER BY rowid DESC LIMIT 1')
      .get() as { id: string };
    const accepted = await handleCreateTool({
      deps,
      client,
      rawArguments: rawAgain,
      ctx: contextWith(
        { [CREATE_CONFIRMATION_KEY]: { action: 'accept', content: { decision: 'Zatwierdzam zapis' } } },
        { confirmationId: second.id, operation: 'create_project', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(JSON.parse((accepted as { content: { text: string }[] }).content[0]?.text ?? '{}').outcome).toBe(
      'created',
    );
    expect(projectCount()).toBe(1);
  });

  it('shows the exact plan and every milestone with its state on the owner form', async () => {
    const client = issueClient();
    const codec = createRequestStateCodec<PendingDecisionState>({
      key: Buffer.alloc(32, 13),
      ttlSeconds: 600,
      bind: () => '',
    });
    const ctx = {
      sessionId: 'session-1',
      mcpReq: {
        id: 1,
        method: 'tools/call',
        signal: new AbortController().signal,
        requestState: <T,>() => undefined as T | undefined,
        inputResponses: {},
        send: (() => Promise.resolve({})) as unknown as ServerContext['mcpReq']['send'],
        notify: () => Promise.resolve(),
        log: () => Promise.resolve(),
        elicitInput: () => Promise.reject(new Error('not used')),
        requestSampling: () => Promise.reject(new Error('not used')),
      },
      http: { authInfo: { token: '', clientId: '', scopes: [] } },
    } as ServerContext;

    const started = (await handleCreateTool({
      deps,
      client,
      rawArguments: {
        idempotencyKey: 'form-plan-1',
        name: 'Kurs',
        kind: 'ongoing',
      historyUnavailableReason: 'Brak archiwum',
        status: 'active',
        description: 'Kurs dla zespołu.',
        technologies: [],
        currentState: 'Etap: 2 z 8 modułów gotowe.',
        plan: '1. Moduły 1–2\nPodstawy.\n\n2. Moduły 3–4\nĆwiczenia.',
        steps: [
          { text: 'Moduły 1–2', state: 'done' },
          { text: 'Moduły 3–4', state: 'open' },
        ],
      },
      ctx,
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    })) as { inputRequests?: Record<string, { params?: { message?: string } }> };
    const message = started.inputRequests?.[CREATE_CONFIRMATION_KEY]?.params?.message ?? '';
    expect(message).toContain('Powód braku historii: „Brak archiwum”');
    expect(message).toContain('Plan nowej karty:');
    expect(message).toContain('1. Moduły 1–2\nPodstawy.\n\n2. Moduły 3–4\nĆwiczenia.');
    expect(message).toContain('Kroki nowej karty:');
    expect(message).toContain('1. Wykonany — Moduły 1–2');
    expect(message).toContain('2. Otwarty — Moduły 3–4');
    // The state text reaches the owner with its own line breaks.
    expect(message).toContain('Bieżący stan: „Etap: 2 z 8 modułów gotowe.”');
    expect(projectCount()).toBe(0);
  });

  it('accepts an explicit null plan, shows no plan on the form and stores the agreed links and steps', () => {
    const client = issueClient();
    const create = parse({
      idempotencyKey: 'null-plan-1',
      name: 'Kurs',
      kind: 'idea',
      status: 'active',
      currentState: 'Etap: 2 z 8 modułów gotowe.',
      plan: null,
      links: [{ label: 'Repozytorium', url: 'https://github.com/a/kurs' }],
      steps: [
        { text: 'Moduły 1–2', state: 'done' },
        { text: 'Moduły 3–8', state: 'open' },
      ],
    });
    const pending = beginCreate(deps, client, create);
    expect(pending.outcome).toBe('confirmation_required');
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    // The form says the card has no plan, and still shows the agreed rest.
    expect(pending.form.plan).toBeNull();
    expect(pending.form.links).toEqual([{ label: 'Repozytorium', url: 'https://github.com/a/kurs' }]);
    expect(pending.form.steps).toEqual([
      { text: 'Moduły 1–2', state: 'done' },
      { text: 'Moduły 3–8', state: 'open' },
    ]);

    const created = resumeCreate(deps, client, create, pending.confirmationId, 'accepted');
    expect(created.outcome).toBe('created');
    if (created.outcome !== 'created') {
      return;
    }
    const card = projects.findCard(created.projectId);
    expect(card?.plan).toBeNull();
    expect(card?.versions.plan.version).toBe(0);
    expect(card?.details.links).toEqual([{ label: 'Repozytorium', url: 'https://github.com/a/kurs' }]);
    expect(card?.steps).toEqual({
      total: 2,
      done: 1,
      nextStep: { id: card?.stepList[1]?.id ?? '', text: 'Moduły 3–8' },
    });
    expect(created.snapshot).toMatchObject({ plan: null, steps: { total: 2, done: 1 } });

    // The equivalent forms replay the same stored effect and create no second card.
    for (const equivalent of [
      { idempotencyKey: 'null-plan-1', name: 'Kurs', kind: 'idea', status: 'active', currentState: 'Etap: 2 z 8 modułów gotowe.', links: [{ label: 'Repozytorium', url: 'https://github.com/a/kurs' }], steps: [{ text: 'Moduły 1–2', state: 'done' }, { text: 'Moduły 3–8', state: 'open' }] },
      { idempotencyKey: 'null-plan-1', name: 'Kurs', kind: 'idea', status: 'active', currentState: 'Etap: 2 z 8 modułów gotowe.', plan: '  ', links: [{ label: 'Repozytorium', url: 'https://github.com/a/kurs' }], steps: [{ text: 'Moduły 1–2', state: 'done' }, { text: 'Moduły 3–8', state: 'open' }] },
    ]) {
      const replay = beginCreate(deps, client, parse(equivalent));
      expect(replay.outcome).toBe('replayed');
      if (replay.outcome !== 'replayed') {
        return;
      }
      expect(replay.projectId).toBe(created.projectId);
      expect(replay.snapshot).toEqual(created.snapshot);
    }
    expect(projectCount()).toBe(1);

    // A real plan under the same key is a different proposal.
    expect(
      beginCreate(
        deps,
        client,
        parse({
          idempotencyKey: 'null-plan-1',
          name: 'Kurs',
          kind: 'idea',
          status: 'active',
          currentState: 'Etap: 2 z 8 modułów gotowe.',
          plan: 'Etap 1',
          links: [{ label: 'Repozytorium', url: 'https://github.com/a/kurs' }],
          steps: [
            { text: 'Moduły 1–2', state: 'done' },
            { text: 'Moduły 3–8', state: 'open' },
          ],
        }),
      ).outcome,
    ).toBe('idempotency_conflict');
    expect(projectCount()).toBe(1);
  });

  it('resumes a form opened with an explicit null plan using an equivalent omitted plan', () => {
    const client = issueClient();
    const opened = parse({
      idempotencyKey: 'null-resume-1',
      name: 'Kurs',
      kind: 'idea',
      status: 'active',
      currentState: 'Etap: 2 z 8 modułów gotowe.',
      plan: null,
      steps: [
        { text: 'Moduły 1–2', state: 'done' },
        { text: 'Moduły 3–8', state: 'open' },
      ],
    });
    const pending = beginCreate(deps, client, opened);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    // The resume names the same proposal in another equivalent form.
    const resumed = parse({
      idempotencyKey: 'null-resume-1',
      name: 'Kurs',
      kind: 'idea',
      status: 'active',
      currentState: 'Etap: 2 z 8 modułów gotowe.',
      steps: [
        { text: 'Moduły 1–2', state: 'done' },
        { text: 'Moduły 3–8', state: 'open' },
      ],
    });
    const created = resumeCreate(deps, client, resumed, pending.confirmationId, 'accepted');
    expect(created.outcome).toBe('created');
    if (created.outcome !== 'created') {
      return;
    }
    expect(projectCount()).toBe(1);
    expect(projects.findCard(created.projectId)?.plan).toBeNull();
    expect(projects.findCard(created.projectId)?.steps).toMatchObject({ total: 2, done: 1 });

    // A plan that was not on the form cannot be accepted through it.
    const second = parse({
      idempotencyKey: 'null-resume-2',
      name: 'Inny kurs',
      kind: 'idea',
      status: 'active',
      currentState: 'Etap: 1 z 4.',
      plan: null,
    });
    const openedWithoutPlan = beginCreate(deps, client, second);
    if (openedWithoutPlan.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    const withPlan = parse({
      idempotencyKey: 'null-resume-2',
      name: 'Inny kurs',
      kind: 'idea',
      status: 'active',
      currentState: 'Etap: 1 z 4.',
      plan: 'Etap 1\nEtap 2',
    });
    expect(
      resumeCreate(deps, client, withPlan, openedWithoutPlan.confirmationId, 'accepted'),
    ).toMatchObject({ outcome: 'invalid_confirmation' });
    expect(projectCount()).toBe(1);
  });

  it('keeps owner create fingerprints compatible and does not let a write form authorise create', () => {
    const owner = projects.createProject(
      OWNER,
      'owner-compat',
      fingerprintCreateProjectInput({
        name: 'Panel',
        status: 'planned',
        description: null,
        currentState: null,
      }),
      { name: 'Panel', status: 'planned', description: null, currentState: null },
      NOW,
    );
    expect(owner.result).toBe('created');
    const replay = projects.createProject(
      OWNER,
      'owner-compat',
      fingerprintCreateProjectInput({
        name: 'Panel',
        status: 'planned',
        description: null,
        currentState: null,
      }),
      { name: 'Panel', status: 'planned', description: null, currentState: null },
      NOW,
    );
    expect(replay.result).toBe('replayed');
    expect(owner.result === 'conflict' ? null : owner.project.createdByType).toBe('owner');
  });

  it('refuses a revoked token and keeps the stored author on the created card', () => {
    const issued = tokens.issue('Codex', NOW);
    const client = { tokenId: issued.record.id, clientName: issued.record.clientName };
    const create = parse({ idempotencyKey: 'revoke-1', name: 'Po odwołaniu', kind: 'idea' });
    const pending = beginCreate(deps, client, create);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    expect(resumeCreate(deps, client, create, pending.confirmationId, 'accepted').outcome).toBe('created');
    const createdId = projects.listProjects()[0]?.id;
    tokens.revoke(client.tokenId, clock);
    expect(beginCreate(deps, client, parse({ idempotencyKey: 'revoke-2', name: 'Nowa', kind: 'idea' })).outcome).toBe(
      'unauthorized',
    );
    expect(projects.findCard(createdId ?? '')?.createdByName).toBe('Codex');
    expect(projects.readDashboard(5).activity[0]?.change.author).toEqual({
      type: 'agent',
      id: client.tokenId,
      name: 'Codex',
    });
  });

  it('closes the original form as invalid when a create or write resume names the other operation', async () => {
    const client = issueClient();
    const other = issueClient('Cursor');
    const writeConfirmations = new WriteConfirmationRepository(database);
    const writeDeps: WriteDependencies = {
      database,
      projects,
      history: new ProjectHistoryRepository(database),
      steps: new ProjectStepRepository(database),
      tokens,
      devices: new McpDeviceRepository(database, new OwnerApprovalRepository(database)),
      bindings: new DirectoryBindingRepository(database, new OwnerApprovalRepository(database)),
      challenges: new BindingChallengeRepository(database),
      confirmations: writeConfirmations,
      now: () => clock,
    };
    const codec = createRequestStateCodec<PendingDecisionState>({
      key: Buffer.alloc(32, 11),
      ttlSeconds: 600,
      bind: () => '',
    });
    function contextWith(
      inputResponses: Record<string, unknown>,
      requestState?: PendingDecisionState,
    ): ServerContext {
      return {
        sessionId: 'session-1',
        mcpReq: {
          id: 1,
          method: 'tools/call',
          signal: new AbortController().signal,
          requestState: <T,>() => requestState as T | undefined,
          inputResponses,
          send: (() => Promise.resolve({})) as unknown as ServerContext['mcpReq']['send'],
          notify: () => Promise.resolve(),
          log: () => Promise.resolve(),
          elicitInput: () => Promise.reject(new Error('not used')),
          requestSampling: () => Promise.reject(new Error('not used')),
        },
        http: { authInfo: { token: '', clientId: '', scopes: [] } },
      } as ServerContext;
    }
    function payloadOf(answer: unknown): Record<string, unknown> {
      return JSON.parse(
        (answer as { content: { text: string }[] }).content[0]?.text ?? '{}',
      ) as Record<string, unknown>;
    }
    const accept = {
      action: 'accept',
      content: { decision: 'Zatwierdzam zapis' },
    };

    const createArgs = { idempotencyKey: 'cross-create', name: 'Między narzędziami', kind: 'idea' };
    await handleCreateTool({
      deps,
      writeDeps,
      client,
      rawArguments: createArgs,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const createForm = database
      .prepare('SELECT id FROM mcp_create_confirmation ORDER BY rowid DESC LIMIT 1')
      .get() as { id: string };
    const createState: PendingCreateState = {
      confirmationId: createForm.id,
      operation: 'create_project',
      expiresAtMs: clock + 60_000,
    };

    const foreignWrite = await handleWriteTool({
      deps: writeDeps,
      createDeps: deps,
      client: other,
      operation: 'append_history',
      rawArguments: { projectId: 'any', idempotencyKey: 'x', text: 'Wpis', mode: 'propose' },
      ctx: contextWith({ confirmProjectWrite: accept }, createState),
      capabilities: { elicitation: {} },
      requestStateCodec: codec as never,
    });
    expect(payloadOf(foreignWrite).outcome).toBe('invalid_confirmation');
    expect(confirmations.find(createForm.id)?.decision).toBeNull();

    const crossedWrite = await handleWriteTool({
      deps: writeDeps,
      createDeps: deps,
      client,
      operation: 'append_history',
      rawArguments: { text: '' },
      ctx: contextWith({ confirmProjectWrite: accept }, createState),
      capabilities: { elicitation: {} },
      requestStateCodec: codec as never,
    });
    expect(payloadOf(crossedWrite).outcome).toBe('invalid_confirmation');
    expect(confirmations.find(createForm.id)?.decision).toBe('invalid');
    expect(projectCount()).toBe(0);

    const originalCreate = await handleCreateTool({
      deps,
      writeDeps,
      client,
      rawArguments: createArgs,
      ctx: contextWith({ [CREATE_CONFIRMATION_KEY]: accept }, createState),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(originalCreate).outcome).toBe('invalid_confirmation');
    expect(projectCount()).toBe(0);

    const nextCreate = { idempotencyKey: 'cross-create-2', name: 'Nowa po zamknięciu', kind: 'idea' };
    await handleCreateTool({
      deps,
      writeDeps,
      client,
      rawArguments: nextCreate,
      ctx: contextWith({}),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    const nextForm = database
      .prepare('SELECT id FROM mcp_create_confirmation ORDER BY rowid DESC LIMIT 1')
      .get() as { id: string };
    const created = await handleCreateTool({
      deps,
      writeDeps,
      client,
      rawArguments: nextCreate,
      ctx: contextWith(
        { [CREATE_CONFIRMATION_KEY]: accept },
        { confirmationId: nextForm.id, operation: 'create_project', expiresAtMs: clock + 60_000 },
      ),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(created).outcome).toBe('created');
    expect(projectCount()).toBe(1);

    const projectId = projects.listProjects().find((project) => project.name === 'Nowa po zamknięciu')?.id;
    if (projectId === undefined) {
      throw new Error('the later create did not store a card');
    }
    const write = readWriteRequest('append_history', {
      projectId,
      idempotencyKey: 'cross-write',
      text: 'Wpis',
      mode: 'propose',
    });
    if ('outcome' in write) {
      throw new Error('the write request was rejected');
    }
    const startedWrite = beginWrite(writeDeps, client, write);
    if (startedWrite.outcome !== 'confirmation_required') {
      throw new Error('the write did not ask for a form');
    }
    const writeState: PendingWriteState = {
      confirmationId: startedWrite.confirmationId,
      operation: 'append_history',
      expiresAtMs: clock + 60_000,
    };

    const foreignCreate = await handleCreateTool({
      deps,
      writeDeps,
      client: other,
      rawArguments: { name: '' },
      ctx: contextWith({ [CREATE_CONFIRMATION_KEY]: accept }, writeState),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(foreignCreate).outcome).toBe('invalid_confirmation');
    expect(writeConfirmations.find(startedWrite.confirmationId)?.decision).toBeNull();

    const crossedCreate = await handleCreateTool({
      deps,
      writeDeps,
      client,
      rawArguments: { name: '' },
      ctx: contextWith({ [CREATE_CONFIRMATION_KEY]: accept }, writeState),
      capabilities: { elicitation: {} },
      requestStateCodec: codec,
    });
    expect(payloadOf(crossedCreate).outcome).toBe('invalid_confirmation');
    expect(writeConfirmations.find(startedWrite.confirmationId)?.decision).toBe('invalid');
    expect(projects.findCard(projectId)?.history).toEqual([]);

    const originalWrite = await handleWriteTool({
      deps: writeDeps,
      createDeps: deps,
      client,
      operation: 'append_history',
      rawArguments: {
        projectId,
        idempotencyKey: 'cross-write',
        text: 'Wpis',
        mode: 'propose',
      },
      ctx: contextWith({ confirmProjectWrite: accept }, writeState),
      capabilities: { elicitation: {} },
      requestStateCodec: codec as never,
    });
    expect(payloadOf(originalWrite).outcome).toBe('invalid_confirmation');
    expect(projects.findCard(projectId)?.history).toEqual([]);
  });

  it('replays the stored create snapshot after later source and step changes', () => {
    const client = issueClient();
    const source = projects.createProject(
      OWNER,
      'owner-source-replay',
      fingerprintCreateProjectInput({
        name: 'Source original',
        status: 'active',
        description: null,
        currentState: 'Stan źródła',
      }),
      { name: 'Source original', status: 'active', description: null, currentState: 'Stan źródła' },
      NOW,
    );
    if (source.result === 'conflict') {
      throw new Error('the source was not created');
    }

    const derived = parse({
      idempotencyKey: 'snapshot-1',
      name: 'Pochodna',
      kind: 'ongoing',
      ...NO_PLAN,
      historyUnavailableReason: 'Brak archiwum',
      status: 'active',
      currentState: 'Osobny stan',
      sourceProjectId: source.project.id,
    });
    const pending = beginCreate(deps, client, derived);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the derived create did not ask for a form');
    }
    const first = resumeCreate(deps, client, derived, pending.confirmationId, 'accepted');
    expect(first.outcome).toBe('created');
    if (first.outcome !== 'created') {
      return;
    }
    expect(first.snapshot).toMatchObject({
      id: first.projectId,
      source: { id: source.project.id, name: 'Source original' },
      steps: { total: 0, done: 0, nextStep: null },
    });

    const rename = readFieldCommand('name', { value: 'Source renamed', expectedVersion: 0 });
    if (rename === undefined) {
      throw new Error('the rename was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'rename-source',
      fingerprintFieldCommand(source.project.id, rename),
      source.project.id,
      rename,
      NOW + 2000,
    );
    const step = readAddStepCommand({ text: 'Nowy krok' });
    if (step === undefined) {
      throw new Error('the step was rejected');
    }
    new ProjectStepRepository(database).addStep(
      OWNER,
      'add-derived-step',
      fingerprintAddStep(first.projectId, step),
      first.projectId,
      step,
      NOW + 3000,
    );

    const replay = beginCreate(deps, client, derived);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      return;
    }
    expect(replay.projectId).toBe(first.projectId);
    expect(replay.snapshot).toEqual(first.snapshot);
    expect(replay.currentCard.source).toEqual({ id: source.project.id, name: 'Source renamed' });
    expect(replay.currentCard.steps.total).toBe(1);
    expect(projects.findCard(first.projectId)?.source).toEqual({
      id: source.project.id,
      name: 'Source renamed',
    });

    const changed = parse({
      idempotencyKey: 'snapshot-1',
      name: 'Inna pochodna',
      kind: 'ongoing',
      ...NO_PLAN,
      historyUnavailableReason: 'Brak archiwum',
      status: 'active',
      currentState: 'Osobny stan',
      sourceProjectId: source.project.id,
    });
    expect(beginCreate(deps, client, changed).outcome).toBe('idempotency_conflict');
  });

  it('shows the creation author on a non-empty agent state and keeps version 0', () => {
    const client = issueClient();
    const create = parse({
      idempotencyKey: 'state-1',
      name: 'Prowadzony',
      kind: 'ongoing',
      ...NO_PLAN,
      historyUnavailableReason: 'Brak archiwum',
      status: 'active',
      currentState: 'Stan od agenta',
    });
    const pending = beginCreate(deps, client, create);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    const created = resumeCreate(deps, client, create, pending.confirmationId, 'accepted');
    expect(created.outcome).toBe('created');
    if (created.outcome !== 'created') {
      return;
    }
    const card = projects.findCard(created.projectId);
    expect(card?.versions.currentState).toEqual({
      version: 0,
      updatedAt: null,
      updatedBy: null,
      updatedByType: null,
      updatedByName: null,
    });
    expect(card?.history).toEqual([]);
    expect(initialCurrentStateMeta(card!)).toEqual({
      updatedAt: card?.createdAt,
      updatedBy: client.tokenId,
      updatedByType: 'agent',
      updatedByName: 'Codex',
    });
    expect(projectCardAnswer(card!).currentStateMeta).toEqual({
      version: 0,
      updatedAt: card?.createdAt,
      updatedBy: client.tokenId,
      updatedByType: 'agent',
      updatedByName: 'Codex',
    });

    tokens.revoke(client.tokenId, clock);
    expect(projects.findCard(created.projectId)?.createdByName).toBe('Codex');
    expect(projectCardAnswer(projects.findCard(created.projectId)!).currentStateMeta.updatedByName).toBe(
      'Codex',
    );

    const empty = parse({ idempotencyKey: 'state-empty', name: 'Pomysł bez stanu', kind: 'idea' });
    const emptyClient = issueClient('Cursor');
    const emptyPending = beginCreate(deps, emptyClient, empty);
    if (emptyPending.outcome !== 'confirmation_required') {
      throw new Error('the empty create did not ask for a form');
    }
    const emptyCreated = resumeCreate(deps, emptyClient, empty, emptyPending.confirmationId, 'accepted');
    if (emptyCreated.outcome !== 'created') {
      throw new Error('the empty create was not stored');
    }
    expect(initialCurrentStateMeta(projects.findCard(emptyCreated.projectId)!)).toBeNull();

    const owner = projects.createProject(
      OWNER,
      'owner-state',
      fingerprintCreateProjectInput({
        name: 'Karta właściciela',
        status: 'active',
        description: null,
        currentState: 'Stan właściciela',
      }),
      { name: 'Karta właściciela', status: 'active', description: null, currentState: 'Stan właściciela' },
      NOW,
    );
    if (owner.result === 'conflict') {
      throw new Error('the owner card was not created');
    }
    expect(initialCurrentStateMeta(projects.findCard(owner.project.id)!)).toBeNull();

    const later = readFieldCommand('currentState', { value: 'Stan po zapisie', expectedVersion: 0 });
    if (later === undefined) {
      throw new Error('the later state was rejected');
    }
    projects.applyFieldCommand(
      OWNER,
      'state-later',
      fingerprintFieldCommand(created.projectId, later),
      created.projectId,
      later,
      NOW + 4000,
    );
    const updated = projects.findCard(created.projectId);
    expect(updated?.versions.currentState.version).toBe(1);
    expect(initialCurrentStateMeta(updated!)).toBeNull();
    expect(projectCardAnswer(updated!).currentStateMeta).toEqual({
      version: 1,
      updatedAt: updated?.versions.currentState.updatedAt,
      updatedBy: updated?.versions.currentState.updatedBy,
      updatedByType: updated?.versions.currentState.updatedByType,
      updatedByName: updated?.versions.currentState.updatedByName,
    });
  });

  it('shows the exact plan and every milestone on the form and stores them with one acceptance', () => {
    const client = issueClient();
    const plan =
      'Moduły 1–2\nPodstawy.\n\nPlatforma czytelnika\nDostęp do kursu.\n\nModuły 3–4\nĆwiczenia.\n\nModuły 5–8\nTematy zaawansowane.';
    const create = parse({
      idempotencyKey: 'plan-steps-1',
      name: 'Kurs',
      kind: 'ongoing',
      historyUnavailableReason: 'Brak archiwum',
      status: 'active',
      currentState: 'Etap: 2 z 8 modułów gotowe.',
      description: 'Materiały kursu.\n\nPlatforma czytelnika.',
      technologies: [],
      plan,
      steps: [
        { text: 'Moduły 1–2', state: 'done' },
        { text: 'Platforma czytelnika', state: 'done' },
        { text: 'Moduły 3–4', state: 'open' },
        { text: 'Moduły 5–8', state: 'open' },
      ],
      links: [{ label: 'Repozytorium', url: 'https://github.com/a/kurs' }],
    });
    const pending = beginCreate(deps, client, create);
    expect(pending.outcome).toBe('confirmation_required');
    if (pending.outcome !== 'confirmation_required') {
      return;
    }
    // The form names exactly the accepted content, in the accepted order.
    expect(pending.form.plan).toBe(plan);
    expect(pending.form.steps).toEqual([
      { text: 'Moduły 1–2', state: 'done' },
      { text: 'Platforma czytelnika', state: 'done' },
      { text: 'Moduły 3–4', state: 'open' },
      { text: 'Moduły 5–8', state: 'open' },
    ]);
    expect(pending.form.links).toEqual([{ label: 'Repozytorium', url: 'https://github.com/a/kurs' }]);

    const created = resumeCreate(deps, client, create, pending.confirmationId, 'accepted');
    expect(created.outcome).toBe('created');
    if (created.outcome !== 'created') {
      return;
    }
    const card = projects.findCard(created.projectId);
    expect(card?.plan).toBe(plan);
    expect(card?.versions.plan.version).toBe(0);
    expect(card?.steps).toEqual({
      total: 4,
      done: 2,
      nextStep: { id: card?.stepList[2]?.id ?? '', text: 'Moduły 3–4' },
    });
    expect(created.currentCard.plan).toBe(plan);
    expect(created.currentCard.steps).toEqual(card?.steps);
    expect(created.snapshot).toMatchObject({
      plan,
      steps: { total: 4, done: 2, nextStep: { text: 'Moduły 3–4' } },
      stepList: [
        { text: 'Moduły 1–2', state: 'done' },
        { text: 'Platforma czytelnika', state: 'done' },
        { text: 'Moduły 3–4', state: 'open' },
        { text: 'Moduły 5–8', state: 'open' },
      ],
    });

    // Completing the third milestone makes the fourth the next step.
    const third = card?.stepList[2];
    if (third === undefined) {
      throw new Error('the third step was not stored');
    }
    const stepRepo = new ProjectStepRepository(database);
    const done = readStepStateCommand({ state: 'done', expectedVersion: third.version });
    if (done === undefined) {
      throw new Error('the state command was rejected');
    }
    expect(
      stepRepo.setStepState(
        client.tokenId,
        'plan-steps-1-third',
        fingerprintStepState(created.projectId, third.id, done),
        created.projectId,
        third.id,
        done,
        clock,
      ).result,
    ).toBe('applied');
    expect(projects.findCard(created.projectId)?.steps).toMatchObject({
      total: 4,
      done: 3,
      nextStep: { text: 'Moduły 5–8' },
    });
    // The stored create result still describes the accepted step list.
    expect(projects.findCreateCommand(client.tokenId, 'plan-steps-1')?.snapshot.stepList).toEqual(
      (created.snapshot as { stepList: unknown }).stepList,
    );
  });

  it('creates nothing when the plan or a milestone is malformed, and replays the original list unchanged', () => {
    const client = issueClient();
    for (const broken of [
      { steps: [{ text: 'Krok' }] },
      { steps: [{ text: 'Krok', state: 'done', extra: 1 }] },
      { steps: [{ text: '   ', state: 'open' }] },
      { plan: 5 },
    ]) {
      expect(
        readCreateRequest({ idempotencyKey: 'broken-1', name: 'Zły', kind: 'idea', ...broken }),
      ).toMatchObject({ outcome: 'invalid_input' });
    }
    expect(projectCount()).toBe(0);

    const create = parse({
      idempotencyKey: 'plan-replay-1',
      name: 'Kurs',
      kind: 'idea',
      plan: 'Etap A\nEtap B',
      steps: [
        { text: 'A', state: 'open' },
        { text: 'B', state: 'open' },
      ],
    });
    const pending = beginCreate(deps, client, create);
    if (pending.outcome !== 'confirmation_required') {
      throw new Error('the create did not ask for a form');
    }
    const first = resumeCreate(deps, client, create, pending.confirmationId, 'accepted');
    if (first.outcome !== 'created') {
      throw new Error('the create was not stored');
    }
    const replay = beginCreate(deps, client, create);
    expect(replay.outcome).toBe('replayed');
    if (replay.outcome !== 'replayed') {
      return;
    }
    expect(replay.snapshot).toEqual(first.snapshot);
    expect(projectCount()).toBe(1);

    // The same key with another plan, another state or another order conflicts.
    for (const changed of [
      { plan: 'Inny plan', steps: [{ text: 'A', state: 'open' }, { text: 'B', state: 'open' }] },
      { plan: 'Etap A\nEtap B', steps: [{ text: 'A', state: 'done' }, { text: 'B', state: 'open' }] },
      { plan: 'Etap A\nEtap B', steps: [{ text: 'B', state: 'open' }, { text: 'A', state: 'open' }] },
    ]) {
      expect(
        beginCreate(
          deps,
          client,
          parse({ idempotencyKey: 'plan-replay-1', name: 'Kurs', kind: 'idea', ...changed }),
        ).outcome,
      ).toBe('idempotency_conflict');
    }
    expect(projectCount()).toBe(1);
  });
});

describe('M-005-TASK-007 registration', () => {
  it('gives an explicit next action before opening a form without sources', () => {
    const raw = { ...NO_PLAN, name: 'Test', idempotencyKey: 'missing', kind: 'ongoing', status: 'active', currentState: 'W toku' };
    expect(beginCreate(deps, issueClient(), parse(raw))).toMatchObject({
      outcome: 'needs_clarification', reason: 'missing_history', next: expect.any(String),
    });
  });

  it('requires a nonblank reason when supplied, even with usable history', () => {
    expect(readCreateRequest({
      idempotencyKey: 'empty-reason', name: 'Test', kind: 'ongoing', status: 'active',
      currentState: 'Stan', history: [{ text: 'Start' }], historyUnavailableReason: '  ',
    })).toMatchObject({ outcome: 'invalid_input' });
  });

  it('stores the whole history once, separates event time and preserves chronological reads', () => {
    const client = issueClient();
    const history = [
      { text: 'Zima', occurredAt: '2024-02-29' },
      { text: 'Lato', occurredAt: '2024-07-12' },
      { text: 'Bez daty' },
    ];
    const raw = { ...NO_PLAN, name: 'Daty', idempotencyKey: 'dates', kind: 'ongoing', status: 'active', currentState: 'Stan', history };
    const request = parse(raw);
    const open = beginCreate(deps, client, request);
    if (open.outcome !== 'confirmation_required') throw Error(open.outcome);
    expect(projectCount()).toBe(0);
    const result = resumeCreate(deps, client, request, open.confirmationId, 'accepted');
    if (result.outcome !== 'created') throw Error(result.outcome);
    const rows = projects.findCard(result.projectId)!.history;
    expect(rows.map(row => row.occurredAt)).toEqual([null, '2024-07-12T10:00:00.000Z', '2024-02-29T11:00:00.000Z']);
    expect(rows.map(row => row.id).reverse()).toEqual(result.historyEntryIds);
    expect(new Set(rows.map(row => row.createdAt))).toEqual(new Set([new Date(clock).toISOString()]));
    expect(beginCreate(deps, client, request)).toMatchObject({ outcome: 'replayed', historyEntryIds: result.historyEntryIds });
    expect(beginCreate(deps, client, parse({ ...raw, history: history.reverse() })).outcome).toBe('idempotency_conflict');
  });
});

it('preserves the original 011 snapshot shape on a legacy create retry', () => {
  const client = issueClient();
  const request = parse({ idempotencyKey: 'legacy-011', name: 'Karta 011', kind: 'idea' });
  const pending = beginCreate(deps, client, request);
  if (pending.outcome !== 'confirmation_required') throw Error(pending.outcome);
  expect(resumeCreate(deps, client, request, pending.confirmationId, 'accepted').outcome).toBe('created');
  database.prepare(
    "UPDATE project_create_command SET result_snapshot = json_remove(result_snapshot, '$.historyEntryIds') WHERE idempotency_key = ?",
  ).run(request.idempotencyKey);
  const retry = beginCreate(deps, client, request);
  if (retry.outcome !== 'replayed') throw Error(retry.outcome);
  expect(projectCount()).toBe(1);
  expect(retry.snapshot).not.toHaveProperty('historyEntryIds');
});

it('distinguishes both occurrences of Warsaw 02:30 in the owner decision', () => {
  const client = issueClient();
  const proposal = (occurredAt: string) => {
    const request = parse({
      ...NO_PLAN, name: 'Zmiana czasu', idempotencyKey: 'autumn', kind: 'ongoing', status: 'active',
      currentState: 'Gotowe', history: [{ text: 'Wdrożenie', occurredAt }],
    });
    const pending = beginCreate(deps, client, request);
    if (pending.outcome !== 'confirmation_required') throw Error(pending.outcome);
    return { request, pending, message: createConfirmationMessage(pending.form) };
  };
  const summer = proposal('2024-10-27T02:30:00+02:00');
  const winter = proposal('2024-10-27T02:30:00+01:00');
  expect(summer.pending.form.history[0]?.occurredAt).toBe('2024-10-27T00:30:00.000Z');
  expect(winter.pending.form.history[0]?.occurredAt).toBe('2024-10-27T01:30:00.000Z');
  expect(resumeCreate(deps, client, winter.request, summer.pending.confirmationId, 'accepted').outcome)
    .toBe('invalid_confirmation');
  expect(projectCount()).toBe(0);
  expect(summer.message).not.toEqual(winter.message);
});

it('refuses embedded NUL in initial history before the form', () => {
  expect(readCreateRequest({
    name: 'Historia', kind: 'idea', idempotencyKey: 'nul',
    history: [{ text: 'Start' }, { text: '\u0000' }],
  })).toMatchObject({ outcome: 'invalid_input' });
});

it('shows positive milliseconds for event times before the Unix epoch', () => {
  const request = parse({
    name: 'Archiwum', kind: 'idea', idempotencyKey: 'before-epoch',
    history: [{ text: 'Start', occurredAt: '1969-12-31T23:59:59.999Z' }],
  });
  const pending = beginCreate(deps, issueClient(), request);
  if (pending.outcome !== 'confirmation_required') throw Error(pending.outcome);
  expect(createConfirmationMessage(pending.form)).toContain('00:59:59.999 UTC+01:00');
});
