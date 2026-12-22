import { randomBytes } from 'node:crypto';
import {
  createRequestStateCodec,
  fromJsonSchema,
  McpServer,
  type CallToolResult,
  type RequestStateCodec,
  type ServerContext,
} from '@modelcontextprotocol/server';
import type { SqliteDatabase } from '../db/database.js';
import type { ProjectHistoryRepository } from '../projects/history-repository.js';
import type { ProjectRepository } from '../projects/repository.js';
import { PROJECT_SEARCH_LIMIT, readSearchFragment } from '../projects/search.js';
import type { ProjectStepRepository } from '../projects/step-repository.js';
import type { DirectoryBindingRepository } from './bindings.js';
import type { BindingChallengeRepository } from './challenges.js';
import { LOCAL_DIRECTORY_VERIFICATION, readVerifiedContext, type ContextFailure, type ContextReadAnswer } from './context.js';
import type { McpDeviceRepository } from './devices.js';
import { projectCardAnswer, readProjectId } from './read.js';
import type { AuthenticatedMcpClient, McpClientTokenRepository } from './tokens.js';
import { writeChallengePurpose, type WriteDependencies, type WriteOperation } from './write.js';
import { WriteConfirmationRepository, WRITE_CONFIRMATION_TTL_MS } from './write-confirmations.js';
import {
  APPEND_HISTORY_TOOL_NAME,
  CHANGE_PROJECT_LINK_TOOL_NAME,
  COMPLETE_STEP_TOOL_NAME,
  GET_WRITE_CHALLENGE_TOOL_NAME,
  SET_PROJECT_STATUS_TOOL_NAME,
  UPDATE_CURRENT_STATE_TOOL_NAME,
  UPDATE_PROJECT_CONTEXT_TOOL_NAME,
  handleWriteTool,
  type PendingWriteState,
} from './write-tools.js';
import { CreateConfirmationRepository } from './create-confirmations.js';
import type { CreateDependencies } from './create.js';
import {
  CREATE_PROJECT_TOOL_NAME,
  handleCreateTool,
  type PendingDecisionState,
} from './create-tools.js';

/** Names of the two read tools this endpoint publishes. */
export const SEARCH_PROJECTS_TOOL_NAME = 'search_projects';
export const READ_PROJECT_CARD_TOOL_NAME = 'read_project_card';

/**
 * Names of the two context tools.
 *
 * They are separate on purpose: one asks the server which project to bind a
 * directory to and receives a challenge, the other presents a credential the
 * owner's machine signed for that challenge. Asking never proves anything, and a
 * credential is only ever checked by the second.
 */
export const GET_CONTEXT_CHALLENGE_TOOL_NAME = 'get_context_challenge';
export const READ_PROJECT_CONTEXT_TOOL_NAME = 'read_project_context';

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
 * The shared content rules every MCP client receives.
 *
 * They live on the server rather than in one client's configuration, so any
 * client that registers or updates a project reads the same rules: what to
 * inspect before proposing a card, how to divide the text between the card's
 * fields, how to name the repository link, what belongs in the plan and the
 * steps, and how existing history becomes separate entries. Nothing here
 * depends on a particular engine or on `.codex` or `.cursor` files.
 */
export const PROJECT_CONTENT_GUIDANCE: readonly string[] = [
  'Zasady treści są wspólne dla wszystkich klientów.',
  'Rejestrując istniejący projekt na wyraźne polecenie, przed przygotowaniem propozycji sprawdź dostępne lokalne materiały: README, dokumentację lub specyfikację, plan wdrożenia i status, historię Git oraz rzeczywiste rezultaty.',
  'Szukaj planu także w projektach bez formalnego workflow.',
  'Informacje muszą wynikać z materiałów albo potwierdzenia właściciela; nie zgaduj dat, wykonania ani adresu.',
  'description: po co jest projekt, jego zakres i główne elementy; dłuższy opis rozbij na krótkie akapity pustą linią.',
  'currentState (także value w update_current_state): najpierw aktualny etap i postęp, potem tylko najważniejsze potwierdzone rezultaty i istniejące blokady, jeśli występują. Używaj krótkich grup i list z „•” lub „-”, każda pozycja w nowej linii.',
  [
    'Przykład samej treści currentState (bez cudzysłowów):',
    'Etap: przygotowanie materiałów kursu — 2 z 8 modułów gotowe.',
    '',
    'Gotowe:',
    '• Moduły 1 i 2 z ćwiczeniami oraz sprawdzianem wiedzy.',
    '• Lokalna platforma czytelnika z zapisem postępu.',
    '',
    'Do zweryfikowania:',
    '• Jakość oceny LLM dla dłuższych modułów.',
  ].join('\n'),
  'Kolejne prace należą do planu i kroków, a szczegółowa chronologia do historii.',
  'Przy kolejnych aktualizacjach currentState zachowaj aktualne istotne informacje i usuń te, które straciły aktualność.',
  'links: jeśli repozytorium ma wiarygodny adres WWW (git remote albo dokumentacja), umieść go jako osobną pozycję z etykietą „Repozytorium”. Adres SSH typowego hostingu możesz przekształcić na HTTPS, gdy docelowy adres jest jednoznaczny; usuń dane uwierzytelniające i parametry z sekretami i użyj zweryfikowanego czystego URL. W dalszej pracy korzystaj z dotychczasowego mechanizmu dodawania linków. Adres zapisany wyłącznie w opisie nie uzupełnia linków karty.',
  'plan: skrót głównych etapów i ich kolejności z istniejącego planu. steps: jedna pozycja na główny kamień milowy, zgodna z kolejnością planu, bez technicznych zadań, commitów ani podzadań. Stan done wymaga potwierdzonego wykonania całego kamienia; kamień w trakcie, niepotwierdzony lub przyszły jest open. Plan i kroki pomiń przy braku wiarygodnego źródła.',
  'append_history_entry: jedna operacja tworzy jeden samodzielny wpis o istotnym wyniku, decyzji, blokadzie albo spójnym etapie prac. Odtwarzając istniejącą historię, rozdziel istotne wydarzenia i podaj ich rzeczywistą datę lub zakres dat w treści, jeśli są znane; dopisuj od najstarszego do najnowszego, odczytuj zapisane wpisy i kontynuuj tylko brakujące. Użyj odrębnych kluczy ponowienia dla różnych wpisów i tego samego klucza przy ponowieniu tego samego wpisu; czas utworzenia wpisu pozostaje rzeczywistym czasem rejestracji. Nie agreguj wielu odległych etapów w jeden wpis.',
  'Zwykła kolejna aktualizacja projektu opisuje nowo potwierdzone rezultaty, decyzje lub zmianę blokady od ostatniego zapisu; nie powtarza całej dotychczasowej historii ani nie przenosi do wpisu planowanych prac.',
  'Utworzenie, powiązanie katalogu i późniejsze dopisanie historii mają dotychczasowe granice zgody: bez właściwego powiązania użyj trybu propose, a utworzenie karty nie nadaje automatycznie prawa do dalszych zapisów. Po przerwanej rejestracji użyj istniejącego ID i sprawdź aktualny stan karty przed uzupełnieniem brakujących wpisów.',
  'Po wyraźnym zleceniu aktualizacji istniejącego projektu najpierw ustal i odczytaj dokładne ID karty, obejrzyj repozytorium lub README, plan wdrożenia i status, porównaj źródła z kartą i zaproponuj tylko potrzebne zmiany. Dłuższy opis rozbij na akapity. Plan i kroki opisują główne kamienie milowe; done wymaga udokumentowanego wykonania. Jeżeli krok już istnieje, użyj jego ID i dotychczasowego complete_project_step, gdy potwierdzone wykonanie uzasadnia tę zmianę. Przy braku wiarygodnego źródła zachowaj dotychczasowe dane. Bieżący stan, adres repozytorium i brakujące zdarzenia historii uzupełnij istniejącymi narzędziami. Chronioną propozycję opisu, planu lub brakujących kroków przygotuj przez update_project_context w ramach jawnego polecenia; każda taka propozycja wymaga zatwierdzenia. Rozpoznanie karty nie uruchamia automatycznej migracji treści ani tworzenia duplikatu. Zbędny wpis historii usuwa właściciel w osobnym przebiegu panelu.',
];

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
 * Challenge input schema: the project the session wants to prove it may bind.
 *
 * The id is the one the owner established the binding for. The challenge is
 * bound to this authenticated client, so a value handed to another client cannot
 * be used by it.
 */
export const CHALLENGE_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    projectId: {
      type: 'string',
      minLength: 1,
      description:
        'Dokładne ID projektu, którego dotyczy powiązanie katalogu — to samo, które właściciel podał przy wiązaniu katalogu.',
    },
  },
  required: ['projectId'],
  additionalProperties: false,
} as const;

/**
 * Context input schema: the project plus the credential the local tool signed.
 *
 * The attestation is optional so that a session with no verified binding can
 * still ask the tool and receive a distinguishable unverified answer, with the
 * next step to take. A value that is not a string is refused by the schema
 * instead, because it could not even be read as a credential.
 *
 * The description says what the value is and where it comes from, because a value
 * the model invents, or a path or id the model supplies on its own, is not
 * evidence of anything.
 */
export const CONTEXT_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    projectId: {
      type: 'string',
      minLength: 1,
      description: 'Dokładne ID projektu, dla którego wydano wyzwanie.',
    },
    attestation: {
      type: 'string',
      minLength: 1,
      description:
        'Poświadczenie wydane przez lokalny pomocnik uruchomiony w katalogu rozmowy (`node dist/mcp-device.js attest --challenge <challenge>`). Przekaż je bez zmian. Samo ID, ścieżka ani treść podana przez model nie są poświadczeniem. Bez tego argumentu odpowiedź jest jednoznacznie niezweryfikowana.',
    },
  },
  required: ['projectId'],
  additionalProperties: false,
} as const;

/**
 * The identity of the authenticated client behind one tool call.
 *
 * `authInfo` is what the HTTP guard resolved for this request, so the value is
 * the stored token row and not a value the caller supplied in its arguments. A
 * call that reaches a handler without it — a transport that carries no
 * authentication — yields `undefined` and cannot confirm a binding.
 */
function clientFromContext(
  context: ServerContext,
  tokens: McpClientTokenRepository,
): AuthenticatedMcpClient | undefined {
  const tokenId = context.http?.authInfo?.clientId ?? context.http?.authInfo?.token;
  if (typeof tokenId !== 'string' || tokenId.length === 0) {
    return undefined;
  }
  return tokens.find(tokenId);
}

/** One challenge, or a distinguishable refusal that changed nothing. */
function issueChallenge(
  options: {
    readonly tokens: McpClientTokenRepository;
    readonly challenges: BindingChallengeRepository;
    readonly now: () => number;
  },
  rawArguments: unknown,
  context: ServerContext,
): CallToolResult {
  const projectId = readProjectId(readStringArgument(rawArguments, 'projectId'));
  if (projectId === undefined) {
    return failure('invalid_input', 'projectId must be the exact stored id as a non-blank string');
  }

  const client = clientFromContext(context, options.tokens);
  if (client === undefined) {
    return failure('unavailable', 'this request carries no authenticated client, so no challenge can be issued to it');
  }

  const challenge = options.challenges.issue({
    tokenId: client.tokenId,
    projectId,
    purpose: 'read_context',
    nowMs: options.now(),
  });
  if (challenge === undefined) {
    return failure('not_found', `no project has the id "${projectId}"`);
  }

  return success({
    challenge: challenge.challenge,
    projectId: challenge.projectId,
    purpose: challenge.purpose,
    issuedAt: challenge.issuedAt,
    expiresAt: challenge.expiresAt,
    next:
      'From the conversation directory, run the local helper so its working directory is that directory: node <project-manager>/dist/mcp-device.js attest --challenge <challenge>. Do not pass a directory. Then pass the attestation it prints to read_project_context with the same projectId.',
  });
}

/**
 * The context read: a verified binding, or a distinguishable unverified answer.
 *
 * An unverified answer is a normal result rather than a tool failure: a missing
 * credential, a copy and a revoked device are all states the agent has to explain
 * to the owner, and each one names a different next step. A malformed argument is
 * still an error, because it is a request the tool cannot even attempt.
 *
 * The credential is checked against the registry. The server does not ask the
 * client for its workspace roots and does not return a local path.
 */
async function readContext(
  options: {
    readonly projects: ProjectRepository;
    readonly tokens: McpClientTokenRepository;
    readonly devices: McpDeviceRepository;
    readonly bindings: DirectoryBindingRepository;
    readonly challenges: BindingChallengeRepository;
    readonly now: () => number;
  },
  rawArguments: unknown,
  context: ServerContext,
): Promise<CallToolResult> {
  const projectId = readProjectId(readStringArgument(rawArguments, 'projectId'));
  if (projectId === undefined) {
    return failure('invalid_input', 'projectId must be the exact stored id as a non-blank string');
  }
  const rawAttestation = readStringArgument(rawArguments, 'attestation');
  if (rawAttestation !== undefined && typeof rawAttestation !== 'string') {
    return failure('invalid_input', 'attestation must be the value the local tool printed, as a string');
  }

  const client = clientFromContext(context, options.tokens);
  if (client === undefined) {
    // Without an authenticated client there is nothing a credential could be
    // bound to, so the answer is the same as presenting no credential at all.
    return unverifiedAnswer('no_credential');
  }

  return runContextRead(() =>
    readVerifiedContext({
      projects: options.projects,
      devices: options.devices,
      bindings: options.bindings,
      challenges: options.challenges,
      client,
      projectId,
      rawAttestation,
      nowMs: options.now(),
    }),
  );
}

/** One context answer, with the store's own failure kept out of the reply. */
async function runContextRead(read: () => Promise<ContextReadAnswer>): Promise<CallToolResult> {
  let answer: ContextReadAnswer;
  try {
    answer = await read();
  } catch (error) {
    console.error(`[mcp] context read failed: ${(error as Error).message}`);
    return failure('unavailable', UNAVAILABLE_DETAIL);
  }

  return answer.result === 'verified' ? verifiedAnswer(answer) : unverifiedAnswer(answer.reason, answer.detail);
}

/** A verified context, as the outcome the agent acts on. */
function verifiedAnswer(answer: Extract<ContextReadAnswer, { result: 'verified' }>): CallToolResult {
  return success({
    verified: true,
    verificationMethod: LOCAL_DIRECTORY_VERIFICATION,
    context: answer.context,
  });
}

/**
 * A context that could not be verified.
 *
 * The answer carries the reason and the next step but no project data, so a
 * caller that could not prove its binding learns nothing about the registry.
 */
function unverifiedAnswer(reason: ContextFailure, detail?: string): CallToolResult {
  const payload = {
    outcome: 'unverified',
    verified: false,
    reason,
    ...(detail !== undefined && { detail }),
  };
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }] };
}

/**
 * Builds one MCP server instance with the two card reads and, when the binding
 * registries are composed, the two context tools.
 *
 * Discovery lists these and nothing else: no write, confirmation, device or
 * derived-project tool is registered while the endpoint is read-only, so a
 * client cannot invoke an operation this task does not deliver.
 *
 * The two context tools exist only when the registry side of bindings is
 * composed. A server built without it publishes the two card tools alone, which
 * is what keeps a panel-only build from advertising an operation it cannot
 * answer.
 */
export function createProjectManagerMcpServer(options: {
  readonly projects: ProjectRepository;
  readonly tokens?: McpClientTokenRepository;
  readonly devices?: McpDeviceRepository;
  readonly bindings?: DirectoryBindingRepository;
  readonly challenges?: BindingChallengeRepository;
  readonly history?: ProjectHistoryRepository;
  readonly steps?: ProjectStepRepository;
  readonly database?: SqliteDatabase;
  readonly confirmations?: WriteConfirmationRepository;
  readonly createConfirmations?: CreateConfirmationRepository;
  readonly requestStateCodec?: RequestStateCodec<PendingDecisionState>;
  readonly now?: () => number;
}): McpServer {
  const writesEnabled =
    options.tokens !== undefined &&
    options.devices !== undefined &&
    options.bindings !== undefined &&
    options.challenges !== undefined &&
    options.history !== undefined &&
    options.steps !== undefined &&
    options.database !== undefined;
  const requestStateCodec =
    options.requestStateCodec ??
    (writesEnabled
      ? createRequestStateCodec<PendingDecisionState>({
          key: randomBytes(32),
          ttlSeconds: Math.ceil(WRITE_CONFIRMATION_TTL_MS / 1000) + 300,
          bind: (ctx) => ctx.http?.authInfo?.clientId ?? '',
        })
      : undefined);

  const server = new McpServer(
    { name: 'project-manager', version: '0.1.0' },
    {
      instructions: [
        writesEnabled
          ? 'Project Manager udostępnia odczyt rejestru, tworzenie karty na wyraźne polecenie właściciela oraz kontrolowane zapisy postępu.'
          : 'Project Manager udostępnia w tej wersji wyłącznie odczyt rejestru projektów: żadne narzędzie nie zmienia karty ani powiązania.',
        'Użyj search_projects, żeby odnaleźć projekt po fragmencie nazwy (wielkość liter nie ma znaczenia, a znaki diakrytyczne muszą się zgadzać),',
        'a potem read_project_card z dokładnym ID — także długim i bez zmian — żeby odczytać jego status, bieżący stan, opis, plan,',
        'szczegóły i linki, kroki z wersjami, następny krok, historię oraz wersje bieżącego stanu, statusu, opisu, planu i kolejności kroków.',
        'Wynik wyszukiwania z wieloma dopasowaniami nie wskazuje projektu samodzielnie.',
        'Gdy katalog roboczy ma powiązanie zatwierdzone przez właściciela, get_context_challenge wskazuje wyzwanie dla projektu,',
        'a read_project_context przyjmuje poświadczenie podpisane lokalnie przez urządzenie właściciela dla tego wyzwania.',
        'Zweryfikowany wynik oznacza powiązanie katalogu (verificationMethod local_directory), nie tożsamość rozmowy.',
        'Bez takiego poświadczenia projekt nadal da się odczytać po ID przez read_project_card, ale nie jest to zweryfikowane powiązanie.',
        writesEnabled
          ? 'Zapis w powiązanym katalogu: get_write_challenge z celem operacji, lokalne attest, potem append_history_entry, update_current_state, complete_project_step albo change_project_link. Zmiana statusu, update_project_context i każdy zapis w projekcie wstrzymanym lub zakończonym wymagają formularza MCP. change_project_link zmienia lub usuwa istniejący link tylko po formularzu i jawnym poleceniu właściciela; dodanie poprawnego linku w zweryfikowanym projekcie planowanym lub w realizacji jest samodzielne. Tryb propose prosi właściciela o wskazanie karty i konkretnej zmiany bez tworzenia powiązania.'
          : '',
        writesEnabled
          ? 'Kartę twórz tylko na wyraźne polecenie właściciela. Najpierw wyszukaj istniejące tematy przez search_projects. create_project wymaga klucza ponowienia, nazwy i kind: idea albo ongoing. Pomysł bez statusu dostaje planned; prowadzony projekt wymaga jawnego statusu i niepustego bieżącego stanu. Opcjonalne sourceProjectId to dokładne ID istniejącej karty. Opcjonalne links to uporządkowana lista etykiet i bezwzględnych adresów http lub https, zapisywana razem z kartą; linki źródła nie są kopiowane automatycznie. Przy możliwym duplikacie narzędzie zwraca kandydatów i nie pokazuje formularza; świadome utworzenie odrębnej karty wymaga consideredCandidateIds z tej listy. Każde utworzenie wymaga formularza MCP z jednym polem decision. Wynik podaje nowe ID i mówi, że powiązanie katalogu jest osobnym etapem: dopiero na jawne polecenie użyj lokalnego request-bind z tym ID. Po nieudanym powiązaniu karta zostaje, a ponowienie dotyczy tylko powiązania. Nie zakładaj projektu przy wyszukaniu, odczycie, wyzwaniu ani nieznanym markerze. Nie podawaj ścieżki ani ID katalogu jako autoryzacji.'
          : '',
        writesEnabled
          ? 'Linki: w projekcie planowanym lub w realizacji z ważnym poświadczeniem dodaj link samodzielnie przez change_project_link z action add i wersją details z odczytu karty. Zmianę lub usunięcie konkretnego linku wykonaj dopiero po poleceniu właściciela i zawsze przez formularz MCP; target musi wskazywać pozycję i dokładną parę etykiety i adresu z odczytanej listy. Ten sam link jest zwracany jako already_present. Nowy adres pod inną etykietą przy dodaniu oraz zmiana na adres innego istniejącego elementu to url_conflict z nazwanymi elementami — wtedy odczytaj kartę i zapytaj właściciela, zamiast dopisywać drugi wpis albo samodzielnie przepisywać etykietę. Zmiana etykiety wskazanego wystąpienia przy zachowaniu jego adresu jest dozwolona także przy powtarzającym się adresie i wymaga formularza. Nieistniejący cel to target_mismatch, a nieaktualna wersja sekcji to version_conflict z bieżącym tekstem i listą. Nie zmieniaj tekstu szczegółów ani pozostałych linków.'
          : '',
        writesEnabled ? PROJECT_CONTENT_GUIDANCE.join(' ') : '',
      ]
        .filter((part) => part.length > 0)
        .join(' '),
      ...(requestStateCodec !== undefined && {
        requestState: { verify: requestStateCodec.verify },
        inputRequired: { roundTimeoutMs: WRITE_CONFIRMATION_TTL_MS + 300_000 },
      }),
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
        'Zwraca kontekst projektu dla dokładnego ID: status, bieżący stan, opis, plan, szczegóły i linki, kroki w ustalonej kolejności z ich stanem, następny krok oraz historię z bieżącą treścią, datą i autorem. `versions.currentState` i `versions.status` są wymagane przy zapisie stanu i statusu, `versions.details` przy zmianie linku, a `versions.description`, `versions.plan` i `versions.stepOrder` przy update_project_context. `detailsMeta` podaje autora i czas sekcji „Szczegóły i linki”. ID trzeba przekazać bez zmian, także gdy jest długie; nieznane ID jest osobnym wynikiem.',
      inputSchema: fromJsonSchema(READ_INPUT_SCHEMA),
      annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
    },
    async (rawArguments) => readProjectCard(options.projects, rawArguments),
  );

  const { tokens, devices, bindings, challenges } = options;
  if (tokens !== undefined && devices !== undefined && bindings !== undefined && challenges !== undefined) {
    const now = options.now ?? Date.now;
    const context = { tokens, devices, bindings, challenges, now };

    server.registerTool(
      GET_CONTEXT_CHALLENGE_TOOL_NAME,
      {
        title: 'Poproś o wyzwanie dla powiązanego katalogu',
        description:
          'Wydaje krótkotrwałe wyzwanie dla projektu, związane z tym uwierzytelnionym klientem. Wyzwanie samo niczego nie potwierdza: służy do podpisania poświadczenia przez lokalne narzędzie właściciela w powiązanym katalogu. Nieznane ID jest osobnym wynikiem, a pytanie nie zmienia rejestru.',
        inputSchema: fromJsonSchema(CHALLENGE_INPUT_SCHEMA),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      async (rawArguments, serverContext) => issueChallenge(context, rawArguments, serverContext),
    );

    server.registerTool(
      READ_PROJECT_CONTEXT_TOOL_NAME,
      {
        title: 'Odczytaj kontekst zweryfikowanego powiązania',
        description:
          'Sprawdza poświadczenie podpisane przez zarejestrowane urządzenie właściciela dla wyzwania, projektu i zatwierdzonej tożsamości katalogu, a następnie zwraca potwierdzony kontekst powiązania: pełną kartę projektu taką jak w panelu oraz identyfikator powiązania. Wynik verified oznacza verificationMethod local_directory. Rozróżnia brak poświadczenia, użyte lub wygasłe wyzwanie, odwołane urządzenie i niezgodny rejestr. Nie pyta klienta o katalogi i nie zmienia karty ani powiązań.',
        inputSchema: fromJsonSchema(CONTEXT_INPUT_SCHEMA),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      async (rawArguments, serverContext) =>
        readContext({ ...context, projects: options.projects }, rawArguments, serverContext),
    );
  }

  if (
    writesEnabled &&
    options.tokens !== undefined &&
    options.devices !== undefined &&
    options.bindings !== undefined &&
    options.challenges !== undefined &&
    options.history !== undefined &&
    options.steps !== undefined &&
    options.database !== undefined &&
    requestStateCodec !== undefined
  ) {
    const now = options.now ?? Date.now;
    const confirmations = options.confirmations ?? new WriteConfirmationRepository(options.database);
    const writeDeps: WriteDependencies = {
      database: options.database,
      projects: options.projects,
      history: options.history,
      steps: options.steps,
      tokens: options.tokens,
      devices: options.devices,
      bindings: options.bindings,
      challenges: options.challenges,
      confirmations,
      now,
    };

    server.registerTool(
      GET_WRITE_CHALLENGE_TOOL_NAME,
      {
        title: 'Poproś o wyzwanie zapisu',
        description:
          'Wydaje krótkotrwałe wyzwanie dla jednej operacji zapisu i dokładnego ID projektu, związane z tym uwierzytelnionym klientem. Cel musi być jednym z: append_history, update_current_state, complete_step, set_project_status, change_project_link, update_project_context. Wyzwanie odczytu nie autoryzuje zapisu.',
        inputSchema: fromJsonSchema({
          type: 'object',
          properties: {
            projectId: {
              type: 'string',
              minLength: 1,
              description: 'Dokładne ID projektu, bez przycinania.',
            },
            purpose: {
              type: 'string',
              enum: [
                'append_history',
                'update_current_state',
                'complete_step',
                'set_project_status',
                'change_project_link',
                'update_project_context',
              ],
              description: 'Cel zapisu, który lokalny pomocnik podpisze.',
            },
          },
          required: ['projectId', 'purpose'],
          additionalProperties: false,
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      async (rawArguments, serverContext) => {
        const projectId = readProjectId(readStringArgument(rawArguments, 'projectId'));
        const purpose = writeChallengePurpose(readStringArgument(rawArguments, 'purpose'));
        if (projectId === undefined || purpose === undefined) {
          return failure('invalid_input', 'projectId and a write purpose are required');
        }
        const client = clientFromContext(serverContext, options.tokens as McpClientTokenRepository);
        if (client === undefined) {
          return failure('unavailable', 'this request carries no authenticated client, so no challenge can be issued to it');
        }
        const challenge = options.challenges?.issue({
          tokenId: client.tokenId,
          projectId,
          purpose,
          nowMs: now(),
        });
        if (challenge === undefined) {
          return failure('not_found', `no project has the id "${projectId}"`);
        }
        return success({
          challenge: challenge.challenge,
          projectId: challenge.projectId,
          purpose: challenge.purpose,
          issuedAt: challenge.issuedAt,
          expiresAt: challenge.expiresAt,
          next:
            'From the conversation directory, run: node <project-manager>/dist/mcp-device.js attest --challenge <challenge>. Then pass the attestation to the matching write tool.',
        });
      },
    );

    const writeTools: {
      readonly name: string;
      readonly operation: WriteOperation;
      readonly title: string;
      readonly description: string;
      readonly schema: Record<string, unknown>;
    }[] = [
      {
        name: APPEND_HISTORY_TOOL_NAME,
        operation: 'append_history',
        title: 'Dopisz wpis historii',
        description:
          'Dopisuje wpis historii do dokładnego ID projektu. W projekcie planowanym lub aktywnym z ważnym poświadczeniem zapis jest samodzielny. Wymaga klucza ponowienia. Tryb propose prosi właściciela o formularz i nie tworzy powiązania. Jeden wpis to jeden samodzielny wynik, decyzja, blokada albo spójny etap prac; przy odtwarzaniu historii rozdziel istotne wydarzenia, podaj ich rzeczywistą datę lub zakres dat w treści i dopisuj od najstarszego do najnowszego, używając odrębnego klucza dla każdego wpisu. Zwykła kolejna aktualizacja opisuje nowo potwierdzone rezultaty, decyzje lub zmianę blokady od ostatniego zapisu.',
        schema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', minLength: 1 },
            idempotencyKey: { type: 'string', minLength: 1 },
            text: {
              type: 'string',
              minLength: 1,
              description:
                'Treść jednego samodzielnego wpisu: istotny wynik, decyzja, blokada albo spójny etap prac. Odtwarzając historię, podaj znaną rzeczywistą datę lub zakres dat wydarzenia w treści; czas utworzenia wpisu pozostaje rzeczywistym czasem rejestracji. Nie łącz wielu odległych etapów w jeden wpis.',
            },
            attestation: { type: 'string', minLength: 1 },
            mode: { type: 'string', enum: ['bound', 'propose'] },
          },
          required: ['projectId', 'idempotencyKey', 'text'],
          additionalProperties: false,
        },
      },
      {
        name: UPDATE_CURRENT_STATE_TOOL_NAME,
        operation: 'update_current_state',
        title: 'Zaktualizuj bieżący stan',
        description:
          'Zapisuje bieżący stan na podstawie oczekiwanej wersji pola. Konflikt zwraca aktualną wartość i wersję. Samodzielny zapis wymaga powiązania i statusu planowany lub w realizacji. Stan opisuje teraz: aktualny etap i postęp, potem potwierdzone rezultaty i istniejące blokady, w krótkich grupach i listach z nowymi liniami. Kolejne prace należą do planu i kroków, a chronologia do historii.',
        schema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', minLength: 1 },
            idempotencyKey: { type: 'string', minLength: 1 },
            value: {
              type: ['string', 'null'],
              description:
                'Nowy bieżący stan: najpierw aktualny etap i postęp, potem tylko najważniejsze potwierdzone rezultaty i istniejące blokady. Krótkie grupy i listy z „•” lub „-”, każda pozycja w nowej linii. Zachowaj aktualne istotne informacje i usuń te, które straciły aktualność; kolejnych prac i szczegółowej chronologii tu nie umieszczaj.',
            },
            expectedVersion: { type: 'integer', minimum: 0 },
            attestation: { type: 'string', minLength: 1 },
            mode: { type: 'string', enum: ['bound', 'propose'] },
          },
          required: ['projectId', 'idempotencyKey', 'value', 'expectedVersion'],
          additionalProperties: false,
        },
      },
      {
        name: COMPLETE_STEP_TOOL_NAME,
        operation: 'complete_step',
        title: 'Oznacz krok jako wykonany',
        description:
          'Oznacza istniejący krok jako wykonany po jego stałym ID i wersji, niezależnie od kolejności. Ponowne otwarcie albo stara wersja daje konflikt.',
        schema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', minLength: 1 },
            idempotencyKey: { type: 'string', minLength: 1 },
            stepId: { type: 'string', minLength: 1 },
            expectedVersion: { type: 'integer', minimum: 0 },
            attestation: { type: 'string', minLength: 1 },
            mode: { type: 'string', enum: ['bound', 'propose'] },
          },
          required: ['projectId', 'idempotencyKey', 'stepId', 'expectedVersion'],
          additionalProperties: false,
        },
      },
      {
        name: SET_PROJECT_STATUS_TOOL_NAME,
        operation: 'set_project_status',
        title: 'Zmień status projektu',
        description:
          'Proponuje zmianę statusu. Każda zmiana statusu wymaga formularza MCP, także wznowienie. Bez zaakceptowanej decyzji nic nie jest zapisywane.',
        schema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', minLength: 1 },
            idempotencyKey: { type: 'string', minLength: 1 },
            status: { type: 'string', enum: ['planned', 'active', 'paused', 'done'] },
            expectedVersion: { type: 'integer', minimum: 0 },
            attestation: { type: 'string', minLength: 1 },
            mode: { type: 'string', enum: ['bound', 'propose'] },
          },
          required: ['projectId', 'idempotencyKey', 'status', 'expectedVersion'],
          additionalProperties: false,
        },
      },
      {
        name: CHANGE_PROJECT_LINK_TOOL_NAME,
        operation: 'change_project_link',
        title: 'Zmień linki projektu',
        description:
          'Dodaje, zmienia albo usuwa jeden link w sekcji „Szczegóły i linki”, opierając się na wersji tej sekcji. `target` wskazuje pozycję i dokładną parę etykiety i adresu ze starej listy. Dodanie jest samodzielne w zweryfikowanym projekcie planowanym lub w realizacji; zmiana i usunięcie zawsze wymagają formularza MCP i jawnego polecenia właściciela. Identyczny link jest zwracany jako already_present bez zapisu — także gdy `update` wskazuje parę, która już stoi na tej pozycji. Ten sam adres pod inną etykietą przy dodaniu zwraca url_conflict z nazwanymi elementami (bez automatycznego przepisania etykiety), a nieistniejący cel target_mismatch. Zmiana etykiety dokładnie wskazanego wystąpienia przy zachowaniu jego adresu jest dozwolona również wtedy, gdy ten sam adres występuje pod inną pozycją; zmiana na adres innego istniejącego elementu nadal zwraca url_conflict. Nieaktualna wersja sekcji jest zwracana jako version_conflict z bieżącym tekstem i listą. Tekstu szczegółów ani innych linków to narzędzie nie zmienia.',
        schema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', minLength: 1 },
            idempotencyKey: { type: 'string', minLength: 1 },
            action: { type: 'string', enum: ['add', 'update', 'remove'] },
            expectedVersion: { type: 'integer', minimum: 0 },
            link: {
              type: 'object',
              properties: {
                label: { type: 'string', minLength: 1 },
                url: { type: 'string', minLength: 1 },
              },
              required: ['label', 'url'],
              additionalProperties: false,
            },
            target: {
              type: 'object',
              properties: {
                position: { type: 'integer', minimum: 0 },
                label: { type: 'string', minLength: 1 },
                url: { type: 'string', minLength: 1 },
              },
              required: ['position', 'label', 'url'],
              additionalProperties: false,
            },
            attestation: { type: 'string', minLength: 1 },
            mode: { type: 'string', enum: ['bound', 'propose'] },
          },
          required: ['projectId', 'idempotencyKey', 'action', 'expectedVersion'],
          additionalProperties: false,
        },
      },
      {
        name: UPDATE_PROJECT_CONTEXT_TOOL_NAME,
        operation: 'update_project_context',
        title: 'Uzupełnij opis, plan i kroki karty',
        description:
          'Na wyraźne polecenie aktualizuje opis i plan istniejącej karty oraz dopisuje brakujące kamienie milowe. Każda z części description, plan i appendSteps jest opcjonalna, ale co najmniej jedna musi być przekazana. Wymaga dokładnego projectId, idempotencyKey oraz wersji każdej wskazanej części z odczytu karty: versions.description, versions.plan i versions.stepOrder. value: null albo pusty tekst świadomie czyści pole. appendSteps dopisuje uporządkowane kroki open albo done na końcu obecnej listy i nie zmienia istniejących kroków. Każda propozycja wymaga formularza MCP, także w projekcie planowanym lub w realizacji. Tryb bound wymaga świeżego poświadczenia celu update_project_context; propose nie tworzy powiązania. Nieaktualna wersja to version_conflict, powtórzony tekst kroku to step_conflict, a propozycja bez zmian to no_change. Istniejący krok wykonaj przez complete_project_step. Nie zmienia nazwy, statusu, bieżącego stanu, historii, szczegółów ani linków.',
        schema: {
          type: 'object',
          properties: {
            projectId: { type: 'string', minLength: 1 },
            idempotencyKey: { type: 'string', minLength: 1 },
            description: {
              type: 'object',
              description:
                'Opcjonalna zmiana opisu. value to pełny nowy tekst; null albo pusty tekst czyści pole. expectedVersion to versions.description z odczytu karty. Dłuższy opis rozbij na krótkie akapity pustą linią.',
              properties: {
                value: { type: ['string', 'null'] },
                expectedVersion: { type: 'integer', minimum: 0 },
              },
              required: ['value', 'expectedVersion'],
              additionalProperties: false,
            },
            plan: {
              type: 'object',
              description:
                'Opcjonalna zmiana planu. value to skrót głównych etapów; null albo pusty tekst czyści pole. expectedVersion to versions.plan z odczytu karty. Pomiń, gdy nie ma wiarygodnego źródła.',
              properties: {
                value: { type: ['string', 'null'] },
                expectedVersion: { type: 'integer', minimum: 0 },
              },
              required: ['value', 'expectedVersion'],
              additionalProperties: false,
            },
            appendSteps: {
              type: 'object',
              description:
                'Opcjonalne dopisanie brakujących kamieni milowych na końcu obecnej listy. expectedOrderVersion to versions.stepOrder. steps ma co najmniej jedną pozycję z text i state open albo done; done tylko przy udokumentowanym wykonaniu. Nie powtarzaj tekstu istniejącego kroku.',
              properties: {
                expectedOrderVersion: { type: 'integer', minimum: 0 },
                steps: {
                  type: 'array',
                  minItems: 1,
                  items: {
                    type: 'object',
                    properties: {
                      text: { type: 'string', minLength: 1 },
                      state: { type: 'string', enum: ['open', 'done'] },
                    },
                    required: ['text', 'state'],
                    additionalProperties: false,
                  },
                },
              },
              required: ['expectedOrderVersion', 'steps'],
              additionalProperties: false,
            },
            attestation: { type: 'string', minLength: 1 },
            mode: { type: 'string', enum: ['bound', 'propose'] },
          },
          required: ['projectId', 'idempotencyKey'],
          additionalProperties: false,
        },
      },
    ];

    const createConfirmations =
      options.createConfirmations ?? new CreateConfirmationRepository(options.database);
    const createDeps: CreateDependencies = {
      database: options.database,
      projects: options.projects,
      tokens: options.tokens,
      confirmations: createConfirmations,
      now,
    };

    for (const tool of writeTools) {
      server.registerTool(
        tool.name,
        {
          title: tool.title,
          description: tool.description,
          inputSchema: fromJsonSchema(tool.schema),
          annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
        },
        async (rawArguments, serverContext) =>
          handleWriteTool({
            deps: writeDeps,
            client: clientFromContext(serverContext, options.tokens as McpClientTokenRepository),
            operation: tool.operation,
            rawArguments,
            ctx: serverContext,
            capabilities: server.server.getClientCapabilities(),
            requestStateCodec: requestStateCodec as RequestStateCodec<PendingWriteState>,
            createDeps,
          }),
      );
    }

    server.registerTool(
      CREATE_PROJECT_TOOL_NAME,
      {
        title: 'Utwórz kartę projektu',
        description:
          'Tworzy zwykłą albo pochodną kartę tylko na wyraźne polecenie właściciela. Wymaga idempotencyKey, name i kind (idea albo ongoing). Pomysł bez statusu dostaje planned. Prowadzony projekt wymaga statusu i niepustego currentState. sourceProjectId to dokładne ID źródła, bez przycinania. Najpierw wyszukaj istniejące karty. Przy możliwym duplikacie odpowiedź needs_clarification podaje kandydatów i nie otwiera formularza; consideredCandidateIds pozwala świadomie utworzyć odrębny projekt. Opcjonalne links to uporządkowane etykiety i adresy, w tym „Repozytorium” przy wiarygodnym adresie WWW. Opcjonalny plan to skrót głównych etapów, a steps to jedna pozycja na główny kamień milowy w kolejności planu, ze stanem open albo done; done tylko przy potwierdzonym wykonaniu całego kamienia. Formularz pokazuje opis, stan, plan i wszystkie kroki w kolejności, a karta, plan, linki i kroki zapisują się razem po jednej akceptacji. Każde utworzenie wymaga formularza MCP. Wynik podaje nowe ID i oznacza powiązanie katalogu jako osobny etap. Narzędzie nie zapisuje markera i nie wiąże katalogu.',
        inputSchema: fromJsonSchema({
          type: 'object',
          properties: {
            idempotencyKey: { type: 'string', minLength: 1 },
            name: { type: 'string', minLength: 1 },
            kind: { type: 'string', enum: ['idea', 'ongoing'] },
            status: { type: 'string', enum: ['planned', 'active', 'paused', 'done'] },
            description: {
              type: ['string', 'null'],
              description:
                'Opcjonalny opis: po co jest projekt, jego zakres i główne elementy. Dłuższy opis rozbij na krótkie akapity za pomocą pustej linii (\\n\\n).',
            },
            currentState: {
              type: ['string', 'null'],
              description:
                'Wymagany dla prowadzonego projektu: aktualny etap i postęp, a potem tylko najważniejsze potwierdzone rezultaty i istniejące blokady. Krótkie grupy i listy z „•” lub „-”, każda pozycja w nowej linii. Kolejne prace należą do planu i kroków, a szczegółowa chronologia do historii.',
            },
            sourceProjectId: {
              type: 'string',
              minLength: 1,
              description: 'Dokładne ID karty źródłowej, bez przycinania.',
            },
            consideredCandidateIds: {
              type: 'array',
              items: { type: 'string', minLength: 1 },
              description:
                'Dokładne ID kandydatów rozpatrzonych przy możliwym duplikacie. Pomiń, gdy wyszukiwanie nic nie znalazło.',
            },
            links: {
              type: 'array',
              description:
                'Opcjonalne, uporządkowane linki nowej karty: etykieta i bezwzględny adres http lub https. Kolejność jest zachowana, a każdy link jest pokazany na formularzu.',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string', minLength: 1 },
                  url: { type: 'string', minLength: 1 },
                },
                required: ['label', 'url'],
                additionalProperties: false,
              },
            },
            plan: {
              type: ['string', 'null'],
              description:
                'Opcjonalny plan nowej karty: skrót głównych etapów i ich kolejności z istniejącego planu projektu. Akapity i listy zapisz zwykłym tekstem z rzeczywistymi nowymi liniami. Pomiń, gdy nie ma wiarygodnego źródła.',
            },
            steps: {
              type: 'array',
              description:
                'Opcjonalne, uporządkowane kamienie milowe nowej karty, zgodne z kolejnością planu. Jedna pozycja na główny kamień, bez technicznych zadań, commitów ani podzadań. Stan done tylko przy potwierdzonym wykonaniu całego kamienia; kamień w trakcie, niepotwierdzony lub przyszły jest open. Kolejność jest zachowana, a każdy krok jest pokazany na formularzu.',
              items: {
                type: 'object',
                properties: {
                  text: {
                    type: 'string',
                    minLength: 1,
                    description:
                      'Nazwa jednego głównego kamienia milowego. Bez technicznych zadań, commitów ani podzadań.',
                  },
                  state: {
                    type: 'string',
                    enum: ['open', 'done'],
                    description:
                      'done tylko przy potwierdzonym wykonaniu całego kamienia; kamień w trakcie, niepotwierdzony lub przyszły jest open.',
                  },
                },
                required: ['text', 'state'],
                additionalProperties: false,
              },
            },
          },
          required: ['idempotencyKey', 'name', 'kind'],
          additionalProperties: false,
        }),
        annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      },
      async (rawArguments, serverContext) =>
        handleCreateTool({
          deps: createDeps,
          writeDeps,
          client: clientFromContext(serverContext, options.tokens as McpClientTokenRepository),
          rawArguments,
          ctx: serverContext,
          capabilities: server.server.getClientCapabilities(),
          requestStateCodec,
        }),
    );
  }

  return server;
}
