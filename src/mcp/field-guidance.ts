/**
 * What belongs in each card field, once per field.
 *
 * Every tool that writes a field publishes the same text in that field's own
 * schema description, so registration and later updates cannot drift apart. The
 * handshake instruction only points here: it has a hard length limit, while a
 * field description reaches the model together with the tool that needs it.
 */

export const DESCRIPTION_GUIDANCE =
  'Wyjaśnij, kto korzysta z projektu, jaki problem rozwiązuje, jak działa i co obejmuje. Wymień główne funkcje i integracje. Technologie podaj w osobnym polu technologies. Akapity oddziel pustą linią.';

export const TECHNOLOGIES_GUIDANCE =
  'Podaj główne technologie na podstawie konfiguracji i kodu: języki, frameworki, bazę danych, narzędzia budowania i testów oraz środowisko uruchomienia. Jedna nazwa na pozycję, w powszechnie używanej pisowni i bez wersji, np. TypeScript, React, SQLite, Docker. Zacznij od najważniejszych. Pomiń drobne biblioteki. Dla projektu bez technologii podaj pustą listę.';

/** What only an update has to say: older cards keep technologies in the description. */
export const TECHNOLOGIES_UPDATE_GUIDANCE =
  'value to pełna nowa lista. Jeśli opis zawiera akapit „Technologie”, przenieś go tutaj i w tej samej propozycji usuń go z opisu.';

export const PLAN_GUIDANCE =
  'Wypisz wszystkie kamienie milowe z planu implementacji, także ukończone, w kolejności źródłowej. Nazwę każdego zapisz w osobnej linii, bez kodu typu M-001. W następnej linii dodaj 1–2 zdania o tym, czego dotyczy lub jaki efekt ma przynieść. Pustą linią oddzielaj tylko kamienie, nie nazwę od opisu. Nie łącz kamieni i pomiń zadania techniczne. Przy aktualizacji zachowaj wcześniejsze kamienie. Bez wiarygodnego źródła pomiń plan.';

export const STEPS_GUIDANCE =
  'Jeden krok na każdy kamień milowy z Planu, z tą samą nazwą i w tej samej kolejności, bez opisu. Stan done tylko po potwierdzeniu wykonania całego kamienia, w pozostałych przypadkach open. Krok, którego nie ma w Planie, jest celowym dodatkiem właściciela: nie usuwaj go, nie zgłaszaj jako błędu i nie dopisuj do Planu bez polecenia.';

/** The names of one list as a form shows them, in the order the card keeps. */
export function technologyNames(names: readonly string[]): string {
  return names.length === 0 ? 'brak' : names.join(', ');
}

/** What only an update of an existing step list has to say. */
export const APPEND_STEPS_GUIDANCE =
  'Dopisz tylko brakujące kamienie albo krok wskazany przez właściciela. Jeśli istniejący krok opisuje ten sam kamień pod inną nazwą, nie dodawaj drugiego i wskaż różnicę właścicielowi.';

export const CURRENT_STATE_GUIDANCE = [
  'Jeśli główny zakres jest ukończony, zacznij od jednego zdania o tym, z datą, jeśli jest znana, i zachowaj je przy kolejnych aktualizacjach. Dalej podaj aktualny etap i postęp, potwierdzone rezultaty i istniejące blokady. Używaj krótkich grup i list z „•” lub „-”, każda pozycja w nowej linii. Usuń informacje, które straciły aktualność. Kolejne prace należą do Planu i Kroków, a chronologia do historii.',
  'Przykład samej treści (bez cudzysłowów):',
  'Etap: przygotowanie materiałów kursu — 2 z 8 modułów gotowe.',
  '',
  'Gotowe:',
  '• Moduły 1 i 2 z ćwiczeniami oraz sprawdzianem wiedzy.',
  '',
  'Do zweryfikowania:',
  '• Jakość oceny LLM dla dłuższych modułów.',
].join('\n');

/** What only an update has to say: a new session does not know the stored state. */
export const CURRENT_STATE_UPDATE_GUIDANCE =
  'Przed zapisem odczytaj kartę przez read_project_card i zacznij od dotychczasowego bieżącego stanu. Stamtąd weź zdanie o ukończeniu głównego zakresu i jego datę. Jeśli stan ich nie zawiera, sprawdź historię karty. Nie zgaduj daty.';

export const REPOSITORY_LINK_GUIDANCE =
  'Wiarygodny adres WWW repozytorium zapisz jako osobną pozycję z etykietą „Repozytorium”, bez danych uwierzytelniających. Adres zapisany wyłącznie w opisie nie uzupełnia linków karty.';
