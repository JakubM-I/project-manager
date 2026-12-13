---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-002
task_ref: M-002-TASK-002
revision: 2
milestone: M-002
created: 2026-12-13
updated: 2026-12-13
sources:
  - docs/project/implementation-plan.md
  - docs/project/technical-architecture.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
  - docs/project/delivery-log.md
  - src/app.ts
  - src/server.ts
  - src/auth/guard.ts
  - src/projects/create-request.ts
  - src/db/migrations.ts
  - migrations/001_create_projects.sql
  - migrations/002_owner_account_and_sessions.sql
related:
  - docs/project/implementation-plan.md
  - docs/tasks/M-002-owner-flow/M-002-TASK-001-local-owner-session.md
depends_on:
  - M-002-TASK-001
tags:
  - local
  - http
  - sqlite
---

# M-002-TASK-002 - Tworzenie, lista i odczyt projektu przez chronione HTTP

## Objective

Zalogowany właściciel może dodać projekt z samą nazwą, zobaczyć go na pełnej liście i otworzyć po stałym ID. Projekt jest dostępny po restarcie. Ponowienie tego samego polecenia po utracie odpowiedzi zwraca wcześniej utworzoną kartę.

## Revision 2 Correction

- Właściciel zatwierdził korektę z [DL-007](../../project/delivery-log.md#dl-007---m-002-task-002--revision-1) 2026-12-13. Punktem wyjścia jest implementacja rewizji 1 w katalogu roboczym na `dev`. Zakres zmian w rewizji 2 obejmuje wyłącznie walidację danych tworzenia w `src/projects/create-request.ts` i doprecyzowuje kryteria A oraz C.
- Przy poprawnej sesji i nagłówkach `POST /api/projects` odrzuca z `400 { "error": "invalid_request" }` każdy niesparowany wysoki lub niski surogat UTF-16 w `name`, `description` albo `currentState`. Walidacja działa przed wyliczeniem odcisku treści i transakcją. Błędne żądanie nie tworzy projektu ani rekordu polecenia. Poprawiona treść może użyć tego samego `Idempotency-Key`.
- Prawidłowe pary surogatów, polskie znaki, znak `U+FFFD` celowo podany przez klienta i wewnętrzne nowe linie zachowują treść. Obowiązują zasady przycinania oraz limity znaków z pierwotnego kontraktu. Po udanym zapisie pole ma tę samą wartość w odpowiedziach POST, GET i przy ponowieniu. Dotychczasowy kontrakt migracji, sesji i atomowości obowiązuje przy odbiorze.
- Cursor może uruchomić `npm run typecheck` i `npm run build`. Po przekazaniu Codex wyśle po jednym przypadku z `\uD800` i `\uDC00` w każdym polu. Sprawdzi `400`, stan obu tabel i możliwość ponowienia z poprawioną treścią. Poprawny tekst zostanie sprawdzony przez utworzenie, odczyt i ponowienie, a pełne kryteria A–C pozostają warunkami odbioru.

## Scope

- Wewnętrzne trasy HTTP do utworzenia projektu, pełnej listy i odczytu po ID. Tworzenie obsługuje pola zatwierdzone dla Flow-001. Trasy korzystają z sesji i ochrony mutacji z M-002-TASK-001.
- Migracja SQLite `003` uzupełnia dane projektu i umożliwia atomowy zapis wyniku utworzenia potrzebnego do ponowienia.
- M-002-TASK-003 wykorzysta ten kontrakt w panelu. Edycja, plan i kroki, historia, filtry, wyszukiwanie i dashboard należą do M-003. Integracja z agentami i przeniesienie na Zimę mają własne kamienie.

## Completion Boundary And Dependencies

- Przy odbiorze rzeczywiste HTTP wystarcza do przejścia od sesji właściciela przez utworzenie do listy i odczytu po restarcie. W zakres odbioru wchodzi trwałość i powtarzalność zapisu oraz odmowa dostępu bez uprawnień. Odbiór wizualny Flow-001 nastąpi przy dostawie panelu.
- Dozwolone obszary to nowe moduły projektu w `src/`, podłączenie tras w `src/app.ts` i `src/server.ts`, rejestr wymaganych wersji w `src/db/migrations.ts` oraz nowa migracja `003`. Wykorzystaj istniejący proces Express i jego połączenie z SQLite. Zakres zmian obejmuje zachowania projektu. Wcześniejsze migracje, sesje i polecenie administracyjne, zależności, lockfile, MCP oraz dokumentacja pozostają źródłami lub działającymi komponentami.

## Context And Source Of Truth

- [M-002 w planie](../../project/implementation-plan.md#m-002---pierwszy-użyteczny-przebieg-właściciela) oraz [dostawa lokalnej sesji](../../project/delivery-log.md#dl-006---m-002-task-001--revision-2).
- [F-001 i AC-001, AC-017](../../project/functional-spec.md#f-001---dodawanie-i-prowadzenie-projektu), [Flow-001](../../project/functional-spec.md#flow-001---dodanie-projektu-w-panelu) i [AC-020](../../project/functional-spec.md#product-level-acceptance-criteria). S-002 określa pola formularza. Wygląd i pozostałe stany ekranów należą do następnych zadań. [Specyfikacja ekranów](../../project/screen-spec.md).
- [Architektura danych](../../project/technical-architecture.md#data-architecture) określa UUID i atomowy zapis ponowienia. [Architektura autoryzacji](../../project/technical-architecture.md#authentication-authorization-and-security) i [strategia weryfikacji](../../project/technical-architecture.md#validation-testing-and-quality-strategy) określają ochronę HTTP i niezależny dowód odbiorowy.

## Preconditions And Current State

- Zaakceptowana sesja i start aplikacji są na `dev` w `4defa4a`. Mac ma Node `26.8.1`, npm `11.19.0` i działający SQLite. Migracje `001` oraz `002` już obowiązują. Tabela `projects` ma `id`, `name` i `status`; testowa baza może zawierać rekordy utworzone przed tą zmianą.
- `src/auth/guard.ts` udostępnia `guardHost`, `guardMutation`, `requireOwnerSession` oraz `readOwner`. `src/app.ts` podłącza `/api/session` przed odpowiedzią domyślną `/api`. Codex użyje `npm run owner:init` z syntetycznym hasłem i osobnym `PM_DB_PATH`. Do tego zakresu wystarcza klient HTTP i SQLite.

## Temporary Arrangements

- Brak. Do odbioru Codex przygotuje osobne bazy i syntetycznych właścicieli. Listy i karty będą odczytywać faktycznie zapisane rekordy.

## Required Implementation Behavior

1. Włącz `guardHost` i `requireOwnerSession` dla wszystkich trzech tras przed odczytem projektu lub sprawdzeniem istnienia ID. Dla zapisu użyj również istniejącego `guardMutation`, z dokładnym `Origin` i `X-Project-Manager-Request: 1`, przed parsowaniem ciała. Z ważnym `Host` i bez ważnej sesji zwraca się `401 { "error": "unauthenticated" }`, przy poprawnych nagłówkach ochrony zapisu. Niedozwolone nagłówki dostają `403` z tego samego middleware co sesja. Odpowiedzi mają `Cache-Control: no-store`. Trasy korzystają z lokalnego originu i istniejącego nasłuchu.
2. `POST /api/projects` przyjmuje JSON z wymaganym `name` i opcjonalnymi `status`, `description` oraz `currentState`. Nazwa po przycięciu skrajnych białych znaków ma od 1 do 200 znaków Unicode. Status to `planned`, `active`, `paused` albo `done` i domyślnie `planned`. Dwa pola tekstowe po przycięciu mogą mieć do 4 000 znaków Unicode każde. Brak lub pusty tekst oznacza `null` w odpowiedzi. Jeśli klient przesyła te pola, wartości muszą być tekstem. Zachowaj znaki i nowe linie wewnątrz tekstu. Pusta nazwa, niewłaściwe typy, dodatkowe pola, nieprawidłowy status oraz brak lub nieprawidłowy klucz ponowienia zwracają `400 { "error": "invalid_request" }`. Zastosuj limit ciała 128 KiB i statusy błędów wejścia zgodne z sesją, w tym `413` i `415`.
3. Pierwszy zapis generuje po stronie serwera UUID, ustala autora z ważnej sesji i zapisuje czas utworzenia w UTC. Zwraca `201`, `Location: /api/projects/<id>` i obiekt projektu w postaci `{ id, name, status, description, currentState, createdAt, createdBy }`. `createdAt` zawiera datę ISO 8601 w UTC. `createdBy` to ID właściciela z sesji. Jeśli początkowy stan został podany, autor i czas utworzenia opisują także jego pochodzenie. Projekty utworzone bez planu nie wymagają kroków. Podobna lub identyczna nazwa może należeć do innego projektu.
4. `POST` wymaga jednego nagłówka `Idempotency-Key`, od 1 do 128 znaków z `[A-Za-z0-9_-]`. To identyfikator jednego polecenia utworzenia dla uwierzytelnionego właściciela. Klient generuje go raz i zachowuje na czas ponowienia. Po walidacji porównuj dane w ujednoliconej postaci wynikającej z reguł pól powyżej. W jednej transakcji SQLite utrwal projekt i wynik polecenia, z unikalnością klucza w zakresie właściciela oraz operacji tworzenia. Ten sam klucz z tymi samymi danymi zwraca `200`, to samo `Location` i pierwotny obiekt projektu, również po restarcie i ponownym logowaniu właściciela. Ten sam klucz ze zmienioną treścią zwraca `409 { "error": "idempotency_conflict" }`. Równoległe ponowienia zostawiają jeden projekt. Nieudana transakcja nie zużywa klucza ani nie zostawia projektu. Różne klucze mogą utworzyć różne projekty o tej samej nazwie.
5. `GET /api/projects` zwraca `200` z `{ "projects": [...] }`, w tym `[]` dla pustej bazy. Lista obejmuje wszystkie statusy i podaje te same pola projektu. Sortowanie jest deterministyczne, od najnowszego `createdAt`, z rekordami bez daty na końcu i `id` rosnąco jako rozstrzygnięciem remisu. `GET /api/projects/:id` zwraca `200` z obiektem projektu albo `404 { "error": "not_found" }` dla nieistniejącego ID. Czytaj zapisane ID jako identyfikator nieprzezroczysty, dzięki czemu odczyt obejmuje również wcześniejsze rekordy. Żaden odczyt nie zmienia projektu ani klucza ponowienia. Błąd bazy zwraca ogólne `500`, a nie pustą listę.
6. Migracja `003` działa na świeżej bazie i po `001` oraz `002`. Zachowaj istniejące ID, nazwy i statusy. Starsze rekordy zwracają `null` dla pól, których wcześniejszy schemat nie zapisywał, w tym daty i autora. Oznacz `003` jako wymaganą przy przygotowaniu bieżącego buildu. W zwykłym procesie zachowaj działające `/healthz`, `/api/session` oraz izolację przez `PM_DB_PATH`.

## Constraints And Decision Boundaries

- Cursor może dobrać moduły, schemat rekordu ponowienia, parametryzowane zapytania i nazwę migracji. Kształt HTTP i wyniki ponowienia są kontraktem dla przyszłego panelu. Klucz wiąże się z tożsamością właściciela, a nie z konkretną sesją ani nazwą projektu.
- Do Codex wraca konflikt z obowiązującymi migracjami, ochroną sesji lub konieczność zmiany kontraktu. Narzędzia MCP, widoki, dodatkowe typy kont, nowe serwisy i zależności pozostają poza zakresem.

## Acceptance Criteria

- **A. Ścieżka zapisu i odczytu (AC-001, warstwa HTTP).** Pusta lista zwraca `[]`. Nazwa wystarcza do utworzenia projektu `planned`. Opcjonalne pola są utrwalane poprawnie. Lista i karta zwracają ten sam rekord także po restarcie. Nieznane ID zwraca `404`, a rekord z wersji `002` pozostaje dostępny po poprzednim ID.
- **B. Powtórzenie zapisu (AC-017).** Równoległe i późniejsze ponowienie zwracają jeden projekt z pierwotnymi danymi i UUID. Inna treść z tym samym kluczem daje `409`. Błąd w transakcji nie pozostawia częściowego zapisu. Nowy klucz może utworzyć drugi projekt o tej samej nazwie.
- **C. Ochrona i błędy wejścia (AC-020 oraz kontrakt HTTP).** Żądania bez sesji lub z niedozwolonymi nagłówkami nie ujawniają kart ani nie tworzą projektu. Wadliwe żądania zwracają odpowiednie kody i pozostawiają bazę projektów bez dodatkowych rekordów. Odczyt chroniony starą sesją po migracji pozostaje możliwy.

## Allowed Cursor Self-Checks

- `npm run typecheck`
- `npm run build`
- Niezależne próby po HTTP i na rzeczywistej SQLite wykonuje Codex.

## Codex Verification Plan

- W świeżej kopii sprawdzić instalację z lockfile, typecheck, build i zwykły start. Przygotować świeżą bazę i bazę po `002` z projektem o starszym ID i syntetyczną sesją właściciela. Sprawdzić zachowanie wcześniejszych danych, przejście `003`, wycofanie niedokończonej migracji zgodnie z mechanizmem M-001 i odmowę startu z buildem bez wymaganej `003`.
- Na wolnym porcie loopback przejść po HTTP przez A–C. Użyć `owner:init` i sesji z `/api/session`. Sprawdzić przypadki nazwy i pól, odczyt po ID, listę wszystkich statusów oraz odpowiedzi `401`, `403`, `404`, `409`, `413` i `415`. Porównać liczbę i treść rekordów przez niezależne zapytania SQLite.
- Do testu ponowień wysłać równoległe utworzenia z tym samym kluczem, odczytać wynik po restarcie w nowej sesji i wymusić odrzucenie zapisu wyniku w jednorazowej bazie po rozpoczęciu operacji. Po niepowodzeniu sprawdzić brak częściowego projektu i skuteczne ponowienie. Codex przygotowuje przejściowy skrypt, syntetyczny projekt, bazę i hasło. Wyniki bez sekretów trafią do delivery logu.

## Cursor Handoff Format

- Referencja `M-002-TASK-002`, lista zmienionych plików i zachowania odpowiadające A–C.
- Numer migracji, sposób powiązania zapisu z sesją właściciela oraz sposób utrwalenia klucza ponowienia.
- Wyniki dozwolonych sprawdzeń i ewentualne konflikty lub informacje potrzebne przy budowie panelu.

## Revision History

- Rewizja 1 — 2026-12-13. Pierwszy kontrakt dla Cursor.
- Rewizja 2 — 2026-12-13. Zatwierdzona korekta walidacji tekstu projektu na podstawie DL-007.

## Codex Delivery History

### Verification Result — M-002-TASK-002 / revision 1

- Outcome: `changes-required`. [DL-007](../../project/delivery-log.md#dl-007---m-002-task-002--revision-1).
- Evidence: świeża i istniejąca baza przeszły migrację `003`. Projekt ze starszym ID był dostępny przez zachowaną sesję. Działały zapis zwykłego projektu, odczyt, sortowanie, ponowienie po restarcie i nowym logowaniu, konflikt oraz wycofanie zapisu po błędzie drugiego `INSERT`. Żądania z nieprawidłową sesją lub nagłówkami były odrzucane.
- Evidence: `POST /api/projects` z pojedynczym `\uD800` w `name`, `description` lub `currentState` zwraca `201`. Ponowienie zwraca `200` z tym samym niesparowanym surogatem. `GET /api/projects/:id` odczytuje z SQLite `U+FFFD` w tym miejscu. Rozbieżność narusza A, a wejście powinno zostać odrzucone zgodnie z C. `src/projects/create-request.ts` zlicza znaki, ale przepuszcza źle uformowane ciągi UTF-16. Poprawne emoji, polskie znaki i celowo wpisany `U+FFFD` przechodzą zapis i odczyt. [RFC 8259 §8.2](https://www.rfc-editor.org/rfc/rfc8259#section-8.2).
- Required correction: walidować poprawność tekstu Unicode we wszystkich trzech polach przed wyliczeniem odcisku polecenia i zapisem. Niesparowany wysoki lub niski surogat ma dać `400 { "error": "invalid_request" }`, bez projektu i bez zapisu klucza. Poprawne pary surogatów, wielowierszowy tekst, istniejące limity, ochrona i kontrakt ponowienia nadal obowiązują.
- Verification after revision: wysłać osobne żądania z `\uD800` i `\uDC00` w każdym polu, sprawdzić `400`, porównać obie tabele SQLite i ponowić poprawione żądanie z tym samym kluczem. Sprawdzić ciągi z prawidłowym emoji, polskimi znakami i `U+FFFD` w odpowiedziach POST, GET i ponowieniu. Ponowić regresję migracji, ochrony i atomowości.

### Verification Result — M-002-TASK-002 / revision 2

- Outcome: `accepted`. [DL-008](../../project/delivery-log.md#dl-008---m-002-task-002--revision-2).
- A. Świeża i wcześniejsza SQLite przeszły migrację `003`. Projekt można utworzyć z samą nazwą, odczytać z listy i otworzyć po ID po restarcie. Rekord sprzed migracji pozostał dostępny po swoim ID ze starą sesją właściciela.
- B. Równoległe żądania dały jeden projekt. Sprawdzono poprzedni wynik po ponowieniu i restarcie, `409` dla zmiany treści oraz wycofanie całego zapisu po błędzie zapisu rekordu polecenia. Ponowienie po usunięciu przyczyny zadziałało z tym samym kluczem.
- C. Sześć przypadków niesparowanego surogatu zwróciło `400` bez zmiany obu tabel. Poprawiona treść korzystała z tego samego klucza. Poprawne emoji, Unicode w limicie, wielowierszowy tekst i jawny `U+FFFD` zachowały wartości przy zapisie, odczycie i ponowieniu. Przeszły też odmowy sesji i nagłówków oraz przypadki błędów wejścia.
