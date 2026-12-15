import { fromJsonSchema, McpServer, type CallToolResult } from '@modelcontextprotocol/server';
import type { ProjectRepository } from '../projects/repository.js';
import { PROJECT_SEARCH_LIMIT, readSearchFragment } from '../projects/search.js';
import { projectCardAnswer, readProjectId } from './read.js';

/** Names of the two read tools this endpoint publishes. */
export const SEARCH_PROJECTS_TOOL_NAME = 'search_projects';
export const READ_PROJECT_CARD_TOOL_NAME = 'read_project_card';

/**
 * Every outcome a read tool can answer with.
 *
 * `ok` is the only one that carries project data. The other three are distinct
 * on purpose: a caller that sent something it cannot use, a caller that named an
 * id no project has and a caller whose read could not be served have different
 * next steps, and the endpoint must never let one look like another or like an
 * empty result.
 */
export type ReadToolOutcome = 'ok' | 'invalid_input' | 'not_found' | 'unavailable';

/** One failure, as a distinguishable and content-free answer. */
function failure(outcome: Exclude<ReadToolOutcome, 'ok'>, detail: string): CallToolResult {
  const payload = { outcome, detail };
  return {
    isError: true,
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}

/** One successful answer: the outcome, the echoed request and its data. */
function success(payload: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify({ outcome: 'ok', ...payload }, null, 2) }],
  };
}

/**
 * The message a read failure answers with.
 *
 * It names the failure only. The database's own message, the presented
 * credential and any stored project content never reach the client, so a
 * failure cannot be used to read data or a secret.
 */
const UNAVAILABLE_DETAIL = 'the read could not be served; the registry answered with an error';

/**
 * Search input schema: one fragment of a project name.
 *
 * `additionalProperties: false` keeps a caller from smuggling an argument the
 * tool does not declare, and `minLength` rejects the one shape that could never
 * be a name lookup. The length bound belongs to the reader rather than the
 * schema, so an over-long fragment is answered with the tool's own
 * `invalid_input` outcome instead of a protocol-level validation error.
 *
 * The description states what the search actually does: it ignores case and
 * keeps diacritics, so `łÓDŹ` finds `Łódź` while `lodz` does not. Promising to
 * ignore Polish letters would make a caller ask the wrong query.
 */
export const SEARCH_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      minLength: 1,
      description:
        'Fragment nazwy projektu. Dopasowanie ignoruje wielkość liter, ale zachowuje znaki diakrytyczne: „łÓDŹ” znajdzie „Łódź”, a „lodz” nie. Szuka we wszystkich statusach.',
    },
  },
  required: ['query'],
  additionalProperties: false,
} as const;

/**
 * Card input schema: one exact project id, as the panel shows it on the card.
 *
 * There is no length bound here either: the shared card read accepts any id the
 * store holds, so a long legacy identifier returned by `search_projects` is read
 * by passing it back unchanged. Only `minLength` repeats the one rule the reader
 * enforces, that a blank value is not an id.
 */
export const READ_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    projectId: {
      type: 'string',
      minLength: 1,
      description:
        'Dokładne ID projektu, takie jak na karcie w panelu i w wyniku wyszukiwania. Przekaż je bez zmian, także gdy jest długie: nie jest dopasowywane po nazwie ani skracane.',
    },
  },
  required: ['projectId'],
  additionalProperties: false,
} as const;

/** Reads the single declared string argument of one tool call. */
function readStringArgument(rawArguments: unknown, key: string): unknown {
  if (rawArguments === null || typeof rawArguments !== 'object' || Array.isArray(rawArguments)) {
    return undefined;
  }
  return (rawArguments as Record<string, unknown>)[key];
}

/**
 * Runs one read and turns any failure of the store into the `unavailable`
 * outcome.
 *
 * The read itself only selects, so a call can never change an entry, a step or
 * the order activity is derived from.
 */
function runRead(read: () => CallToolResult): CallToolResult {
  try {
    return read();
  } catch (error) {
    // The store's message is not part of the answer; it is logged without the
    // request's arguments or any project content.
    console.error(`[mcp] project read failed: ${(error as Error).message}`);
    return failure('unavailable', UNAVAILABLE_DETAIL);
  }
}

/** The search tool: a name fragment in, bounded matches out. */
function searchProjects(projects: ProjectRepository, rawArguments: unknown): CallToolResult {
  const fragment = readSearchFragment(readStringArgument(rawArguments, 'query'));
  if (fragment === undefined) {
    return failure(
      'invalid_input',
      'query must be a non-empty name fragment without control characters',
    );
  }

  return runRead(() => {
    const result = projects.searchProjects(fragment, PROJECT_SEARCH_LIMIT);
    return success({
      query: fragment,
      limit: PROJECT_SEARCH_LIMIT,
      totalMatches: result.totalMatches,
      truncated: result.truncated,
      // The caller is told the limit dropped matches, so it never treats a
      // shortened list as the complete set of names that matched.
      ...(result.truncated && {
        detail: `the answer is limited to ${PROJECT_SEARCH_LIMIT} matches; narrow the fragment to see the rest`,
      }),
      matches: result.matches.map((match) => ({
        id: match.id,
        name: match.name,
        status: match.status,
      })),
    });
  });
}

/** The card tool: one exact id in, the owner's context out. */
function readProjectCard(projects: ProjectRepository, rawArguments: unknown): CallToolResult {
  const projectId = readProjectId(readStringArgument(rawArguments, 'projectId'));
  if (projectId === undefined) {
    return failure(
      'invalid_input',
      'projectId must be the exact stored id as a non-blank string, for example the id from search_projects',
    );
  }

  return runRead(() => {
    const card = projects.findCard(projectId);
    if (card === undefined) {
      // A missing id is a distinguishable answer, never an empty card.
      return failure('not_found', `no project has the id "${projectId}"`);
    }
    return success({ project: projectCardAnswer(card) });
  });
}

/**
 * Builds one MCP server instance with exactly the two read tools.
 *
 * Discovery lists these and nothing else: no write, confirmation, device or
 * derived-project tool is registered while the endpoint is read-only, so a
 * client cannot invoke an operation this task does not deliver.
 */
export function createProjectManagerMcpServer(options: {
  readonly projects: ProjectRepository;
}): McpServer {
  const server = new McpServer(
    { name: 'project-manager', version: '0.1.0' },
    {
      instructions: [
        'Project Manager udostępnia w tej wersji wyłącznie odczyt rejestru projektów.',
        'Użyj search_projects, żeby odnaleźć projekt po fragmencie nazwy (wielkość liter nie ma znaczenia, a znaki diakrytyczne muszą się zgadzać),',
        'a potem read_project_card z dokładnym ID — także długim i bez zmian — żeby odczytać jego status, bieżący stan, opis, plan,',
        'szczegóły i linki, kroki, następny krok i historię.',
        'Wynik wyszukiwania z wieloma dopasowaniami nie wskazuje projektu samodzielnie.',
      ].join(' '),
    },
  );

  server.registerTool(
    SEARCH_PROJECTS_TOOL_NAME,
    {
      title: 'Wyszukaj projekty po nazwie',
      description:
        'Zwraca projekty, których nazwa zawiera podany fragment, we wszystkich statusach. Wielkość liter nie ma znaczenia, a znaki diakrytyczne muszą się zgadzać: „łÓDŹ” znajdzie „Łódź”, „lodz” nie. Odpowiedź jest ograniczona i mówi, kiedy pomija dalsze wyniki. Puste dopasowanie nie wskazuje projektu.',
      inputSchema: fromJsonSchema(SEARCH_INPUT_SCHEMA),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (rawArguments) => searchProjects(options.projects, rawArguments),
  );

  server.registerTool(
    READ_PROJECT_CARD_TOOL_NAME,
    {
      title: 'Odczytaj kartę projektu',
      description:
        'Zwraca kontekst projektu dla dokładnego ID: status, bieżący stan, opis, plan, szczegóły i linki, kroki w ustalonej kolejności z ich stanem, następny krok oraz historię z bieżącą treścią, datą i autorem. ID trzeba przekazać bez zmian, także gdy jest długie; nieznane ID jest osobnym wynikiem.',
      inputSchema: fromJsonSchema(READ_INPUT_SCHEMA),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (rawArguments) => readProjectCard(options.projects, rawArguments),
  );

  return server;
}
