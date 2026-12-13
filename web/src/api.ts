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
