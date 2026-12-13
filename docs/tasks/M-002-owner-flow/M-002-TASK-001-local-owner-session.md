---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-001
task_ref: M-002-TASK-001
revision: 2
milestone: M-002
created: 2026-12-13
updated: 2026-12-13
sources:
  - docs/project/implementation-plan.md
  - docs/project/technical-architecture.md
  - docs/project/functional-spec.md
  - docs/project/delivery-log.md
  - src/app.ts
  - src/auth/routes.ts
  - src/server.ts
  - src/config.ts
  - src/db/migrations.ts
  - migrations/001_create_projects.sql
related:
  - docs/project/implementation-plan.md
  - docs/tasks/M-001-local-foundation/M-001-TASK-001-local-start-sqlite-migration.md
depends_on:
  - M-001-TASK-001
tags:
  - local
  - authentication
  - sqlite
---

# M-002-TASK-001 - Lokalne konto właściciela i sesja HTTP

## Objective

Właściciel może założyć jedno konto lokalnym poleceniem administracyjnym, zalogować się przez wewnętrzny HTTP, sprawdzić ważność sesji i ją zakończyć. Wspólna kontrola dostępu będzie dostępna dla następnych tras panelu.

## Revision 2 Correction

- Właściciel zatwierdził korektę z [DL-005](../../project/delivery-log.md#dl-005---m-002-task-001--revision-1) 2026-12-13. Punktem wyjścia jest implementacja rewizji 1 w katalogu roboczym na `dev`. Zmiana dotyczy obsługi błędów odczytu ciała `POST /api/session` w `src/auth/routes.ts` i doprecyzowuje kryterium C.
- Przy poprawnych nagłówkach dostępu nieobsługiwany `charset` w `Content-Type` lub nieobsługiwane `Content-Encoding` zwraca `415` z `{"error":"unsupported_media_type"}`. Wadliwe ciało w obsługiwanym kodowaniu, w tym uszkodzony strumień gzip, zwraca `400` z `{"error":"invalid_request"}`. Przekroczenie limitu ciała nadal podlega `413` z `{"error":"payload_too_large"}`. Wewnętrzny błąd serwera podlega istniejącej ogólnej obsłudze `500`.
- Dla tych odpowiedzi `4xx` obowiązuje `Cache-Control: no-store`. Żądania zakończone błędem ciała nie tworzą ciasteczka ani nie modyfikują SQLite. Ochrona `Host`, `Origin` i CSRF działa przed odczytem ciała. Przy odbiorze obowiązuje pełny kontrakt konta, migracji i sesji opisany poniżej.
- Cursor może uruchomić `npm run typecheck` i `npm run build`. Po przekazaniu Codex ponowi trzy przypadki z DL-005 i sprawdzi odpowiedzi, nagłówki, stan SQLite oraz regresję sprawnego logowania, wylogowania i dotychczasowych odmów.

## Scope

- Migracja SQLite dla jednego właściciela i sesji oraz lokalne polecenie pierwszego utworzenia konta.
- Wewnętrzny kontrakt logowania, odczytu aktualnej sesji i wylogowania wraz z kontrolą origin i CSRF dla mutacji.
- Zakres zadania kończy się na HTTP. Właściwe operacje na projektach należą do M-002-TASK-002, a formularz logowania i widoki do M-002-TASK-003. Konfiguracja HTTPS i przeniesienie na Zimę należą do M-006. Zarządzanie dostępem agentów pozostaje w etapie MCP.

## Completion Boundary And Dependencies

- Zadanie kończy się, gdy admin może utworzyć konto w świeżej bazie lub bazie po `001`, a sesja działa przez zwykły proces od logowania do wylogowania. Chronioną trasą do odbioru jest odczyt bieżącej sesji. Można sprawdzić ją samodzielnie przed dodaniem projektu i interfejsu.
- Dozwolone obszary to `src/` poza `src/mcp-probe/`, nowa migracja `002` i skrypty `package.json` potrzebne do polecenia. Użyj bieżącego runtime, Express, `node:crypto`, SQLite i istniejącego mechanizmu migracji. Zakres nowej migracji obejmuje konto i sesje. Migracja `001`, zależności, lockfile, kontrakty MCP, konfiguracja agentów i dokumentacja projektu są poza zakresem.

## Context And Source Of Truth

- [M-002 w planie](../../project/implementation-plan.md#m-002---pierwszy-użyteczny-przebieg-właściciela) oraz [dostawa lokalnego startu i migracji](../../project/delivery-log.md#dl-002---m-001-task-001--revision-2).
- [Architektura logowania i autoryzacji](../../project/technical-architecture.md#authentication-authorization-and-security) wymaga jednego lokalnego konta, solonego scrypt, losowej sesji po stronie serwera oraz ochrony origin i CSRF. [Strategia weryfikacji](../../project/technical-architecture.md#validation-testing-and-quality-strategy) wiąże odmowę dostępu z AC-020.
- [Specyfikacja funkcjonalna](../../project/functional-spec.md) określa AC-020 jako odmowę nieuprawnionego odczytu lub zapisu. Kryteria zadania stosują tę zasadę do pierwszego chronionego HTTP. Odbiór kart nastąpi przy ich dostawie.
- Parametry scrypt i ochrona żądań JSON korzystają z opisanych praktyk. [Node 26.8.1 Crypto](https://nodejs.org/download/release/v26.8.1/docs/api/crypto.html#cryptoscryptpassword-salt-keylen-options-callback), [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [OWASP CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html).

## Preconditions And Current State

- `dev` zawiera zaakceptowany M-001 na `64994e2`. Runtime lokalny to macOS arm64, Node `26.8.1` i npm `11.19.0`. `npm ci`, `npm run build`, `npm start` i `/healthz` działają. Serwer nasłuchuje na `127.0.0.1`, a `PM_DB_PATH` pozwala wskazać izolowaną bazę.
- Bieżące punkty wejścia to `src/server.ts`, `src/app.ts` i `src/config.ts`. Narzędzie administracyjne korzysta z `src/db/database.ts` i `src/db/migrations.ts`. Codex przygotuje syntetyczne hasło i bazę podczas odbioru. Zadanie nie potrzebuje konta zewnętrznego ani przeglądarki.

## Temporary Arrangements

- Brak. Do odbioru Codex użyje jednorazowych danych w `PM_DB_PATH`, tak jak w M-001. Sesje lokalnego HTTP pozostają na Macu. Konfigurację ciasteczka `Secure` i wygaszenie sesji przy przeniesieniu sprawdza M-006 zgodnie z architekturą.

## Required Implementation Behavior

1. Migracja `002` tworzy rekordy konta i sesji. SQLite wymusza najwyżej jednego właściciela oraz powiązanie sesji z jego kontem. Po zwykłym starcie i po poleceniu administracyjnym migracje działają na tej samej jawnie skonfigurowanej bazie. Pierwsze uruchomienie na bazie z `001` zachowuje istniejące `projects`. Obie wersje stają się wymagane przy przygotowaniu migracji w bieżącym buildzie.
2. `npm run owner:init` po buildzie przyjmuje hasło wyłącznie ze standardowego wejścia. Polecenie czyta jedną linię lub pojedynczą wartość zakończoną EOF. Po pominięciu końcowego separatora linii zachowuje pozostałe znaki i spacje. Wymaga od 12 znaków do 256 bajtów UTF-8 oraz ogranicza odczyt wejścia. Działa na `PM_DB_PATH`, kończy się błędem bez nadpisania istniejącego konta i nie wypisuje hasła. Pierwsze utworzenie jednego konta musi być spójne także przy równoczesnym wywołaniu polecenia. Hasło logowania sprawdzaj względem tej samej treści, bez normalizacji.
3. Przechowuj losową sól co najmniej 16 bajtów, parametry i wynik scrypt. Przyjmij `N=32768`, `r=8`, `p=3`, `maxmem=64 MiB` i wynik 32 bajtów. W logowaniu stosuj asynchroniczne scrypt i porównanie wyniku w stałym czasie. Brak konta i złe hasło dają tę samą publiczną odpowiedź. Trasy nie przyjmują danych logowania w URL. Odpowiedzi i logi nie zawierają haseł, skrótów ani tokenów.
4. `POST /api/session` przyjmuje wyłącznie JSON `{ "password": "…" }` z ograniczeniem rozmiaru ciała. Zwraca `200` z `{ "authenticated": true }` oraz nowe ciasteczko `pm_session`, albo `401` z `{ "error": "unauthenticated" }` przy braku konta lub złym haśle. Wadliwe dane zwracają `400`, nieobsługiwany format ciała `415`, a przekroczenie limitu `413`. Błędne logowanie nie tworzy sesji. Poprawne logowanie wydaje nowy losowy token o co najmniej 32 bajtach entropii i w jednej transakcji zastępuje ważną sesję przedstawioną przez tę przeglądarkę, jeśli taka istnieje. Inne aktywne sesje właściciela mogą nadal działać.
5. Sesja przechowuje tylko skrót losowego tokenu, identyfikator właściciela i czas wygaśnięcia po 12 godzinach od logowania. Ważność sprawdza serwer przy każdym odczycie sesji. Sesja ważna w tej samej bazie działa po restarcie Maca. Ciasteczko ma `HttpOnly`, `SameSite=Strict`, `Path=/`, czas życia zgodny z terminem po stronie serwera i nie zawiera `Domain`. Tryb lokalny działa przez HTTP pod adresem loopback. `GET /api/session` zwraca `200` z `{ "authenticated": true }` dla poprawnej sesji, a w pozostałych przypadkach `401` z `{ "error": "unauthenticated" }`. Wspólna funkcja ochronna rozpoznaje właściciela po tym samym ciasteczku. `DELETE /api/session` wymaga ważnej sesji, unieważnia ją w SQLite i wygasza ciasteczko odpowiedzią `204`. Brak ważnej sesji zwraca `401`. Odpowiedzi tras sesji mają `Cache-Control: no-store`.
6. Wewnętrzny HTTP sesji dopuszcza `Host` odpowiadający faktycznemu adresowi `127.0.0.1` i portowi aplikacji. Dla portu `80` uwzględnij postać z pominiętym domyślnym portem. `POST` i `DELETE` wymagają także pojedynczego dokładnego `Origin` aplikacji i nagłówka `X-Project-Manager-Request: 1`. Brak nagłówka, niedozwolony host lub origin daje `403` przed autoryzacją i zmianą danych. Wewnętrzny HTTP nie przyznaje dostępu cross-origin przez CORS. Brak poświadczenia, zły token, token wygasły lub unieważniony nie uprawniają do odczytu. Zwykła gotowość pozostaje pod `GET /healthz`.

## Constraints And Decision Boundaries

- Cursor może dobrać układ modułów, nazwy techniczne tabel, format zapisu skrótu i sposób dołączenia kontroli dostępu. Nazwy tras, semantyka odpowiedzi, reguły dostępu i cykl sesji stanowią kontrakt dla następnych zadań.
- Do Codex wraca konflikt z istniejącą migracją, potrzebą nowych zależności lub kontraktem sesji. Publiczna rejestracja, rotacja hasła, konta dodatkowych użytkowników i zmiany konfiguracji sieciowej są poza zakresem.

## Acceptance Criteria

- **A. Migracja i konto.** Na świeżej bazie oraz po `001` pojawiają się dwie wymagane wersje. Istniejący projekt pozostaje czytelny w SQLite. Drugie i równoczesne inicjowanie pozostawia dokładnie jedno konto z solonym skrótem. Niezainicjowany serwer zwraca dotychczasowe `/healthz`.
- **B. Cykl sesji.** Poprawne hasło wydaje ciasteczko o zadanych atrybutach. Ważna sesja działa po restarcie. Poprawne ponowne logowanie zastępuje token przedstawionej sesji. Wylogowanie usuwa ważność sesji po stronie serwera i w przeglądarce. W bazie nie ma jawnego hasła ani wartości tokenu sesji.
- **C. Odmowa i CSRF.** Brak sesji, zły token, wygaśnięcie i ponowne użycie tokenu po wylogowaniu dają `401`. Nieprawidłowe logowanie nie zapisuje sesji. Próba logowania lub wylogowania z niedozwolonym `Host`, błędnym `Origin` albo bez wymaganego nagłówka kończy się `403` i nie modyfikuje sesji. Brak lub błąd danych wejściowych ma określony wynik HTTP.

## Allowed Cursor Self-Checks

- `npm run typecheck`
- `npm run build`
- Uruchomienia konta i serwera, próby HTTP oraz decyzja o odbiorze należą do Codex.

## Codex Verification Plan

- W oddzielnej kopii uruchomić instalację z lockfile, typecheck i build. Przygotować świeżą SQLite i drugą bazę z `001` oraz syntetycznym projektem. Zastosować migrację i uruchomić `owner:init` z hasłem przekazanym przez standardowe wejście. Sprawdzić pusty start, drugi i równoległy zapis konta, zachowanie starego projektu i odmowę startu buildu bez `002`.
- Na wolnym porcie loopback uruchomić `npm start`, wykonać żądania HTTP dla A–C oraz odczytać bazę niezależnie w trybie tylko do odczytu. Sprawdzić restart, wymianę sesji i wylogowanie. W oddzielnej bazie testowej ustawić upłynięcie czasu dla ważnej sesji przed próbą odczytu. Brak mutacji sprawdzić przez porównanie rekordów sesji przed i po żądaniach z błędnymi nagłówkami. Zebrać odtwarzalne polecenia i wyniki bez sekretów w delivery logu.
- Mac, Node, npm i sterownik są potwierdzone w M-001. Codex przygotowuje jednorazowe hasło, port i pliki SQLite oraz usuwa je po odbiorze. Podgląd makiet, Playwright, Chromium i axe będą przygotowane przed zadaniem powłoki zgodnie z M-002.

## Cursor Handoff Format

- Referencja `M-002-TASK-001`, zmienione pliki oraz zachowania odpowiadające A–C.
- Polecenie inicjowania bez hasła w przykładzie, sposób ochrony następnych tras i wyniki dozwolonych sprawdzeń.
- Odstępstwa, konflikty i ustawienia istotne dla kolejnego zadania lub rejestru przeniesienia na Zimę.

## Revision History

- Rewizja 1 — 2026-12-13. Pierwszy kontrakt dla Cursor.
- Rewizja 2 — 2026-12-13. Zatwierdzona korekta statusów błędów ciała żądania logowania na podstawie DL-005.

## Codex Delivery History

### Verification Result — M-002-TASK-001 / revision 1

- Outcome: `changes-required`. [DL-005](../../project/delivery-log.md#dl-005---m-002-task-001--revision-1).
- Evidence: A i B przeszły. Na świeżej bazie i w bazie po `001` zastosowano migrację `002`. Stary projekt zachował dane. Powtórne i równoległe inicjowanie pozostawiło jedno konto. Poprawne logowanie, dostęp po restarcie, wymiana jednej sesji i wylogowanie zadziałały na rzeczywistej SQLite.
- Evidence: C przeszło dla odmowy sesji, wygaśnięcia, błędnych nagłówków CSRF, brakującego ciała, błędnego JSON, zwykłego `text/plain` i przekroczenia limitu. Przy `POST /api/session` z prawidłowym `Host`, `Origin` i `X-Project-Manager-Request` trzy błędy wejścia dały `500 {"error":"internal_error"}`. Były to JSON z `charset=iso-8859-1`, JSON z nieobsługiwanym `Content-Encoding` i niepoprawne bajty zadeklarowane jako `gzip`. Żadne z tych żądań nie zmieniło rekordów sesji. Obsługa błędów w `src/auth/routes.ts` klasyfikuje tylko zwykły błąd składni JSON i limit rozmiaru, a pozostałe przypadki przekazuje do ogólnego `500`. [Express body-parser](https://expressjs.com/en/resources/middleware/body-parser/#errors).
- Required correction: w obsłudze wejścia `POST /api/session` zwrócić `415` dla nieobsługiwanego kodowania znaków lub treści, a `400` dla uszkodzonego ciała w obsługiwanym kodowaniu, w tym wadliwego gzip. Odpowiedzi mają zachować kontrakt JSON, `Cache-Control: no-store` i brak modyfikacji SQLite. Wewnętrzne błędy serwera nadal zwracają ogólne `500`.
- Verification after revision: ponowić trzy przypadki, sprawdzić kody, brak nowego ciasteczka i stan SQLite. Potwierdzić regresję prawidłowego logowania, istniejących `400`/`413`/`415`, kontroli CSRF i cyklu sesji.

### Verification Result — M-002-TASK-001 / revision 2

- Outcome: `accepted`. [DL-006](../../project/delivery-log.md#dl-006---m-002-task-001--revision-2).
- A. Świeża baza i baza z migracją `001` osiągnęły wersję `002`. Projekt próbny zachował dane. Powtórne i równoległe `owner:init` pozostawiło jedno konto z solonym scrypt. Build bez `002` został odrzucony przed otwarciem bazy.
- B. Sesja działała po restarcie. Ponowne logowanie zastąpiło przedstawioną sesję. Wylogowanie unieważniło ją w SQLite i wygasiło ciasteczko. Odczyt bazy potwierdził skróty tokenów i termin 12 godzin.
- C. Nieobsługiwane kodowania zwróciły `415`, a uszkodzony i ucięty gzip `400`. Odpowiedzi zawierały wymagany JSON i `Cache-Control: no-store`. Żaden błąd nie ustawił ciasteczka ani nie zmienił sesji. Prawidłowy gzip i zwykły JSON logowały poprawnie. Przeszły także testy `401`, ochrony mutacji `403`, limitu `413` i ogólnego `500` przy rzeczywistym błędzie wewnętrznym w bazie testowej.
