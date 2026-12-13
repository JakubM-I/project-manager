/**
 * The panel's only door to the server: relative same-origin calls with the
 * `HttpOnly` session cookie, the documented mutation header and `no-store`
 * reads. Nothing here keeps the password or a session token in application
 * state; the browser owns the cookie.
 */

export const PROJECT_STATUSES = ['planned', 'active', 'paused', 'done'] as const;

export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export interface ProjectView {
  readonly id: string;
  readonly name: string;
  readonly status: ProjectStatus;
  readonly description: string | null;
  readonly currentState: string | null;
  readonly createdAt: string | null;
  readonly createdBy: string | null;
}

/** One saved link of the "Szczegóły i linki" section, in editor order. */
export interface ProjectLink {
  readonly label: string;
  readonly url: string;
}

/** The details section text together with its ordered links. */
export interface ProjectDetails {
  readonly text: string | null;
  readonly links: readonly ProjectLink[];
}

/** Every card field that carries its own version. */
export const PROJECT_FIELDS = [
  'name',
  'description',
  'currentState',
  'plan',
  'details',
  'status',
] as const;

export type ProjectField = (typeof PROJECT_FIELDS)[number];

/** The card fields that carry their own text; status is changed from its menu. */
export type TextProjectField = Exclude<ProjectField, 'status'>;

/** One field's version: `0` with no author and no time means never written. */
export interface ProjectFieldVersion {
  readonly version: number;
  readonly updatedAt: string | null;
  readonly updatedBy: string | null;
}

export type ProjectFieldVersions = Record<ProjectField, ProjectFieldVersion>;

/** The stored value of one field, in the shape its command writes it. */
export type ProjectFieldValue = string | null | ProjectDetails | ProjectStatus;

/** The card read: the list fields plus the fields only the card edits. */
export interface ProjectCardView extends ProjectView {
  readonly plan: string | null;
  readonly details: ProjectDetails;
  readonly versions: ProjectFieldVersions;
}

export interface CreateProjectInput {
  readonly name: string;
  readonly status: ProjectStatus;
  readonly description: string | null;
  readonly currentState: string | null;
}

/** Why one call did not produce the expected answer. */
export type ApiFailure =
  | { readonly kind: 'http'; readonly status: number }
  | { readonly kind: 'network' }
  | { readonly kind: 'invalid-response' };

class ApiError extends Error {
  readonly failure: ApiFailure;

  constructor(failure: ApiFailure) {
    super(`API failure: ${failure.kind}`);
    this.name = 'ApiError';
    this.failure = failure;
  }
}

/** A protected call answered `401`: the session is gone and the panel must lock. */
export function isUnauthorized(error: unknown): boolean {
  return (
    error instanceof ApiError && error.failure.kind === 'http' && error.failure.status === 401
  );
}

/** One create command's result, in the terms the form distinguishes. */
export type CreateOutcome =
  | { readonly result: 'created'; readonly project: ProjectView }
  | { readonly result: 'rejected' }
  | { readonly result: 'conflict' }
  | { readonly result: 'failed' };

const MUTATION_HEADERS = { 'X-Project-Manager-Request': '1' } as const;

/**
 * Upper bound for one request. A server that never answers must end as the
 * documented unavailability state instead of a spinner that never stops.
 */
const REQUEST_TIMEOUT_MS = 15_000;

const STATUS_SET: ReadonlySet<string> = new Set(PROJECT_STATUSES);

const FIELD_SET: ReadonlySet<string> = new Set(PROJECT_FIELDS);

function isOptionalString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

/** Reads one project answer, or `null` when the payload breaks its shape. */
function readProject(value: unknown): ProjectView | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { id, name, status, description, currentState, createdAt, createdBy } = candidate;
  if (
    typeof id !== 'string' ||
    id.length === 0 ||
    typeof name !== 'string' ||
    typeof status !== 'string' ||
    !STATUS_SET.has(status) ||
    !isOptionalString(description) ||
    !isOptionalString(currentState) ||
    !isOptionalString(createdAt) ||
    !isOptionalString(createdBy)
  ) {
    return null;
  }
  return { id, name, status: status as ProjectStatus, description, currentState, createdAt, createdBy };
}

function readLink(value: unknown): ProjectLink | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { label, url } = candidate;
  if (typeof label !== 'string' || typeof url !== 'string') {
    return null;
  }
  return { label, url };
}

function readDetails(value: unknown): ProjectDetails | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { text, links } = candidate;
  if (!isOptionalString(text) || !Array.isArray(links)) {
    return null;
  }
  const parsed: ProjectLink[] = [];
  for (const entry of links) {
    const link = readLink(entry);
    if (link === null) {
      return null;
    }
    parsed.push(link);
  }
  return { text, links: parsed };
}

function readVersion(value: unknown): ProjectFieldVersion | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { version, updatedAt, updatedBy } = candidate;
  if (
    typeof version !== 'number' ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    !isOptionalString(updatedAt) ||
    !isOptionalString(updatedBy)
  ) {
    return null;
  }
  return { version, updatedAt, updatedBy };
}

function readFieldValue(field: ProjectField, value: unknown): { ok: true; value: ProjectFieldValue } | { ok: false } {
  if (field === 'status') {
    return typeof value === 'string' && STATUS_SET.has(value)
      ? { ok: true, value: value as ProjectStatus }
      : { ok: false };
  }
  if (field === 'details') {
    const details = readDetails(value);
    return details === null ? { ok: false } : { ok: true, value: details };
  }
  if (field === 'name') {
    return typeof value === 'string' ? { ok: true, value } : { ok: false };
  }
  return isOptionalString(value) ? { ok: true, value } : { ok: false };
}

/** Reads one card answer including the version of every field. */
function readCard(value: unknown): ProjectCardView | null {
  const project = readProject(value);
  if (project === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const { plan, details, versions } = candidate;
  if (!isOptionalString(plan)) {
    return null;
  }
  const parsedDetails = readDetails(details);
  if (parsedDetails === null || typeof versions !== 'object' || versions === null) {
    return null;
  }
  const source = versions as Record<string, unknown>;
  const parsedVersions = {} as Record<ProjectField, ProjectFieldVersion>;
  for (const field of PROJECT_FIELDS) {
    const version = readVersion(source[field]);
    if (version === null) {
      return null;
    }
    parsedVersions[field] = version;
  }
  return { ...project, plan, details: parsedDetails, versions: parsedVersions };
}

function readProjectList(value: unknown): ProjectView[] | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const { projects } = value as Record<string, unknown>;
  if (!Array.isArray(projects)) {
    return null;
  }
  const result: ProjectView[] = [];
  for (const entry of projects) {
    const project = readProject(entry);
    if (project === null) {
      return null;
    }
    result.push(project);
  }
  return result;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/**
 * Sends one request and returns the raw answer. A transport failure, an aborted
 * timeout or a broken connection all become the same network failure.
 */
async function request(path: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(path, {
      ...init,
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { Accept: 'application/json', ...init.headers },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch {
    throw new ApiError({ kind: 'network' });
  }
}

function httpFailure(status: number): ApiError {
  return new ApiError({ kind: 'http', status });
}

function invalidResponse(): ApiError {
  return new ApiError({ kind: 'invalid-response' });
}

/**
 * Whether the panel may show its screens.
 *
 * `true` — an owner session is valid; `false` — the server answered `401`;
 * anything else throws, because an unreachable server is not an anonymous one.
 */
export async function checkSession(): Promise<boolean> {
  const response = await request('/api/session');
  if (response.status === 200) {
    return true;
  }
  if (response.status === 401) {
    return false;
  }
  throw httpFailure(response.status);
}

/** Logs in with the exact password text; `refused` is the documented `401`. */
export async function signIn(password: string): Promise<'ok' | 'refused'> {
  const response = await request('/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...MUTATION_HEADERS },
    body: JSON.stringify({ password }),
  });
  if (response.status === 200) {
    return 'ok';
  }
  if (response.status === 401) {
    return 'refused';
  }
  throw httpFailure(response.status);
}

/** Ends the server session. `401` means it was already gone. */
export async function signOut(): Promise<void> {
  const response = await request('/api/session', {
    method: 'DELETE',
    headers: MUTATION_HEADERS,
  });
  if (response.status === 204 || response.status === 401) {
    return;
  }
  throw httpFailure(response.status);
}

export async function listProjects(): Promise<ProjectView[]> {
  const response = await request('/api/projects');
  if (response.status === 200) {
    const projects = readProjectList(await readJson(response));
    if (projects === null) {
      throw invalidResponse();
    }
    return projects;
  }
  throw httpFailure(response.status);
}

/** Reads one card; `null` is the documented `404` for an unknown id. */
export async function getProject(id: string): Promise<ProjectView | null> {
  const response = await request(`/api/projects/${encodeURIComponent(id)}`);
  if (response.status === 200) {
    const project = readProject(await readJson(response));
    if (project === null) {
      throw invalidResponse();
    }
    return project;
  }
  if (response.status === 404) {
    return null;
  }
  throw httpFailure(response.status);
}

/**
 * Sends one create command with the key the form kept for these exact values.
 *
 * An optional field that is empty after trimming is left out of the JSON rather
 * than sent as `null`: the server's contract rejects the explicit `null`, while
 * an absent field means exactly the same thing on its side.
 *
 * `201` and `200` both carry the project, so a replay after a lost answer opens
 * the card that already exists instead of creating a second one.
 */
export async function createProject(
  input: CreateProjectInput,
  idempotencyKey: string,
): Promise<CreateOutcome> {
  const body: Record<string, unknown> = { name: input.name, status: input.status };
  if (input.description !== null) {
    body['description'] = input.description;
  }
  if (input.currentState !== null) {
    body['currentState'] = input.currentState;
  }

  const response = await request('/api/projects', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...MUTATION_HEADERS,
    },
    body: JSON.stringify(body),
  });

  if (response.status === 201 || response.status === 200) {
    const project = readProject(await readJson(response));
    if (project === null) {
      throw invalidResponse();
    }
    return { result: 'created', project };
  }
  if (response.status === 400) {
    return { result: 'rejected' };
  }
  if (response.status === 409) {
    return { result: 'conflict' };
  }
  if (response.status === 401) {
    throw httpFailure(401);
  }
  return { result: 'failed' };
}

/** Reads the card including every field version; `null` is the documented `404`. */
export async function getProjectCard(id: string): Promise<ProjectCardView | null> {
  const response = await request(`/api/projects/${encodeURIComponent(id)}/card`);
  if (response.status === 200) {
    const card = readCard(await readJson(response));
    if (card === null) {
      throw invalidResponse();
    }
    return card;
  }
  if (response.status === 404) {
    return null;
  }
  throw httpFailure(response.status);
}

/**
 * What one field or status command produced, in the terms the editors act on.
 *
 * A stale draft answers with the server's current value and version of that one
 * field; the editor compares both versions and keeps its own draft. A key reused
 * for a changed command is a separate answer from a stale draft, so the panel can
 * say which one happened.
 */
export type FieldCommandOutcome =
  | {
      readonly result: 'saved';
      readonly field: ProjectField;
      readonly value: ProjectFieldValue;
      readonly version: ProjectFieldVersion;
      readonly card: ProjectCardView;
    }
  | {
      readonly result: 'conflict';
      readonly field: ProjectField;
      readonly expectedVersion: number;
      readonly current: { readonly value: ProjectFieldValue; readonly version: ProjectFieldVersion };
    }
  | { readonly result: 'idempotency-conflict' }
  | { readonly result: 'rejected' }
  | { readonly result: 'missing' }
  | { readonly result: 'failed' };

/** Reads one saved or conflicting field answer, or `null` when its shape breaks. */
function readSavedField(value: unknown): FieldCommandOutcome | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const field = candidate['field'];
  const version = readVersion(candidate['version']);
  const card = readCard(candidate['card']);
  if (typeof field !== 'string' || !FIELD_SET.has(field) || version === null || card === null) {
    return null;
  }
  const fieldValue = readFieldValue(field as ProjectField, candidate['value']);
  if (!fieldValue.ok) {
    return null;
  }
  return {
    result: 'saved',
    field: field as ProjectField,
    value: fieldValue.value,
    version,
    card,
  };
}

function readConflict(value: unknown): FieldCommandOutcome | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const candidate = value as Record<string, unknown>;
  const field = candidate['field'];
  const expectedVersion = candidate['expectedVersion'];
  const current = candidate['current'];
  if (
    typeof field !== 'string' ||
    !FIELD_SET.has(field) ||
    typeof expectedVersion !== 'number' ||
    typeof current !== 'object' ||
    current === null
  ) {
    return null;
  }
  const currentCandidate = current as Record<string, unknown>;
  const version = readVersion(currentCandidate['version']);
  if (version === null) {
    return null;
  }
  const fieldValue = readFieldValue(field as ProjectField, currentCandidate['value']);
  if (!fieldValue.ok) {
    return null;
  }
  return {
    result: 'conflict',
    field: field as ProjectField,
    expectedVersion,
    current: { value: fieldValue.value, version },
  };
}

/**
 * Sends one field or status command with the key the editor kept for exactly
 * this value and base version.
 *
 * The body carries only the edited value and the version the draft was read
 * from; the project, the field and the clock are the server's. `200` covers both
 * a fresh write and the replay of a lost answer, so a retry never bumps the
 * version twice.
 */
export async function saveField(
  projectId: string,
  field: ProjectField,
  value: unknown,
  expectedVersion: number,
  idempotencyKey: string,
): Promise<FieldCommandOutcome> {
  const path =
    field === 'status'
      ? `/api/projects/${encodeURIComponent(projectId)}/status`
      : `/api/projects/${encodeURIComponent(projectId)}/fields/${field}`;

  const response = await request(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      ...MUTATION_HEADERS,
    },
    body: JSON.stringify({ value, expectedVersion }),
  });

  if (response.status === 200) {
    const saved = readSavedField(await readJson(response));
    if (saved === null) {
      throw invalidResponse();
    }
    return saved;
  }
  if (response.status === 409) {
    const answer = await readJson(response);
    const conflict = readConflict(answer);
    if (conflict !== null) {
      return conflict;
    }
    return { result: 'idempotency-conflict' };
  }
  if (response.status === 400) {
    return { result: 'rejected' };
  }
  if (response.status === 404) {
    return { result: 'missing' };
  }
  if (response.status === 401) {
    throw httpFailure(401);
  }
  return { result: 'failed' };
}
