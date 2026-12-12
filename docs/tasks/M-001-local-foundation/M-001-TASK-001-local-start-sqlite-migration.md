---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-001
task_ref: M-001-TASK-001
revision: 2
milestone: M-001
created: 2026-12-12
updated: 2026-12-12
sources:
  - docs/project/implementation-plan.md
  - docs/project/technical-architecture.md
  - docs/project/functional-spec.md
related:
  - docs/project/implementation-plan.md
  - docs/project/technical-architecture.md
depends_on: []
tags: [mac, foundation, sqlite, migrations]
---

# M-001-TASK-001 - Lokalny start, izolowana SQLite i pierwsza migracja

## Objective

Ze świeżego checkoutu da się powtarzalnie zbudować i uruchomić serwer Project Managera na Macu. Serwer wiąże się z `127.0.0.1` po pomyślnym otwarciu odpowiedniej bazy SQLite i wykonaniu pierwszej migracji. Kolejny start z tą samą bazą zachowuje dane i zastosowaną wersję.

## Scope

**W zakresie**

- Minimalny pakiet Node.js 26 LTS, TypeScript i Express 5 z npm, lockfile oraz poleceniami budowania, sprawdzania typów i startu.
- Konfiguracja adresu lokalnego, portu i pliku bazy. Otwarcie plikowej SQLite przez `better-sqlite3`, weryfikacja ustawień połączenia i bezpieczne zamknięcie.
- Rejestr zastosowanych wersji, pierwsza numerowana migracja SQL dla podstawowej tabeli projektów i lokalny endpoint gotowości.
- Podstawa runnera Vitest dla późniejszej weryfikacji Codexa oraz ignorowanie lokalnych danych i wyników buildu.

**Poza zakresem**

- Panel, React, Vite jako narzędzie frontendowe, zasoby projektu, publiczne lub wewnętrzne operacje na kartach, logowanie i sesje.
- MCP, zgody na zapis i konfiguracje klientów, powiązania katalogów, CI, Docker, HTTPS i wdrożenie na Zimie.
- Projektowanie tabel przyszłych funkcji, aktualizacja dokumentacji projektu oraz automatyczne testy akceptacyjne.

## Completion Boundary And Dependencies

- Zadanie kończy się po wykazaniu powtarzalnego startu z izolowaną bazą, atomowej i jednokrotnej migracji oraz startu bez utraty zapisanych danych. Jedynym udostępnianym sygnałem produktu w tym zadaniu jest gotowość serwera.
- `M-001-TASK-002` obejmie próbę potwierdzeń w Codexie na danych testowych. Pierwszy rzeczywisty zapis projektu z panelu należy do M-002. Docelowy Linux i Zima należą do M-006.
- Dozwolone obszary to `src/`, `migrations/`, główne pliki konfiguracji npm i TypeScript, przypięcie Node, minimalna konfiguracja runnera Vitest oraz reguły `.gitignore` dla powstających artefaktów. Minimalny skrypt kopiujący migracje jest dopuszczalny tylko wtedy, gdy jest potrzebny do buildu.
- Pliki `docs/`, `AGENTS.md`, `CLAUDE.md`, reguły workflow, konfiguracje użytkownika poza repozytorium i historia Git pozostają pod kontrolą Codexa lub właściciela.

## Context And Source Of Truth

- [Plan implementacji](../../project/implementation-plan.md) — M-001, warunek przejścia do pierwszego zapisu i Handoff To Task Specification.
- [Architektura](../../project/technical-architecture.md) — ADR-001 i ADR-002, Stack Decision, Data Architecture, Validation, Testing, And Quality Strategy, Developer Tooling And Setup oraz rejestr przeniesienia na Zimę.
- [Specyfikacja funkcjonalna](../../project/functional-spec.md) — F-001 określa nazwę, trwałe ID i cztery statusy, a Data Expectations określa trwałość projektu. Ten kontrakt przygotowuje podłoże. Odbiór użytkowy AC-001 pozostaje w M-002.
- [Instrukcje Cursor](../../../.cursor/rules/implement-task-spec.mdc) — podział odpowiedzialności i format zwrotu.

## Preconditions And Current State

- `dev` zawiera zatwierdzony plan. Repozytorium startuje bez `package.json`, kodu aplikacji i bazy. Brak wcześniejszych rekordów dostawy.
- Dostępne na Macu podczas przygotowania kontraktu: arm64, Node 26.8.1, npm 11.19.0 i `sqlite3`. Cursor używa tego runtime w pierwszym zadaniu, a kompatybilność sterownika potwierdza przez odtwarzalną instalację zależności. Instalacja lub aktualizacja runtime w systemie wymaga osobnego uzgodnienia.
- Zezwolenie na pobranie zatwierdzonych zależności npm dotyczy bieżącej aplikacji zgodnie z uprawnieniami środowiska. W razie braku dostępu do rejestru albo niedziałającego sterownika zgłosić dokładny błąd.
- Zadanie nie wymaga makiet, przeglądarki, klienta MCP, poświadczeń właściciela ani przygotowania Zimy.

## Temporary Arrangements

Brak atrap. `GET /healthz` jest docelowym sygnałem gotowości. Minimalny schemat projektu będzie rozszerzany przez kolejne numerowane migracje, gdy wymagają tego następne zadania.

## Required Implementation Behavior

- Repozytorium z lockfile instaluje się przez `npm ci`. `npm run typecheck` sprawdza typy, `npm run build` tworzy uruchamialny build wraz z dostępem do wersjonowanych migracji, a `npm start` uruchamia ten build. Przypiąć sprawdzony Node 26.8.1 i zadeklarować użyty npm. Ustawić `npm test` jako jednorazowe uruchomienie Vitest dla dowodów wykonawczych Codexa.
- Start nasłuchuje wyłącznie na `127.0.0.1`. Domyślny port to `3100`, a `PM_PORT` pozwala go nadpisać liczbą z zakresu 1–65535. Niepoprawna wartość blokuje start. Na poprawnie zainicjalizowanym serwerze `GET /healthz` zwraca HTTP 200 i `{"status":"ok"}`. Odpowiedź nie zawiera ścieżki bazy ani danych.
- Domyślna baza deweloperska to `.local-data/dev/project-manager.sqlite` pod głównym katalogiem projektu. Środowisko testowe uruchamia oddzielny plik przez jawną, absolutną ścieżkę `PM_DB_PATH`. Ustawiona lecz niepoprawna ścieżka blokuje start. Parametr testowy nie może przekierować do bazy domyślnej przez automatyczny fallback. Pliki domyślnej bazy i jej pliki towarzyszące, build i zależności są ignorowane przez Git.
- Każde otwarte połączenie włącza klucze obce i ograniczony dodatni czas oczekiwania na blokadę. Plikowa baza używa WAL. Pierwsza numerowana migracja SQL tworzy tabelę `projects` ze stałym tekstowym ID jako kluczem głównym, wymaganą nazwą i statusem. Użyć wartości `planned`, `active`, `paused`, `done` i domyślnego `planned`. Tabela jest pusta po pierwszym uruchomieniu.
- Wykonanie pojedynczej migracji oraz wpisanie jej wersji do rejestru są w jednej transakcji. Sprawdzenie wersji przed zastosowaniem odbywa się pod blokadą zapisu. Ponowny start nie wykonuje już zarejestrowanej migracji. Po błędzie otwarcia bazy lub migracji proces kończy się z wynikiem niezerowym, nie udostępnia gotowości i nie utrwala niepełnej migracji.
- Kontrolowane zatrzymanie zwalnia port i połączenie SQLite. Kolejny start na tej samej ścieżce i porcie używa zachowanych danych, bez ich resetowania.

## Constraints And Decision Boundaries

- Zachować zatwierdzone rodziny technologii, strukturę jednego serwera i SQLite na lokalnym systemie plików. Ścieżki, port i przypięte wersje zgłosić w przekazaniu jako wejścia do rejestru przeniesienia na Zimę, bez wartości sekretów.
- Cursor może zdecydować o prostym układzie modułów i nazwie pliku migracji, kompatybilnych przypiętych wersjach zatwierdzonych pakietów, typach i niewielkich detalach implementacji. Zakres zależności obejmuje Express, `better-sqlite3`, TypeScript i potrzebne typy, Vitest oraz zależności wymagane przez jego wybraną wersję.
- Cursor zgłasza Codexowi brak zgodności sterownika, brak dostępu do npm, potrzebę zmiany runtime, sterownika lub zakresu sieci, konflikt z zatwierdzonymi kontraktami lub potrzebę dodania domeny spoza pierwszej tabeli.

## Acceptance Criteria

- **Warunek zadania 1, odtwarzalny start.** Na świeżym checkout `npm ci`, `npm run typecheck`, `npm run build` i `npm start` uruchamiają jeden lokalny serwer. Port zmienia się zgodnie z `PM_PORT`, a sygnał gotowości pojawia się po migracji. Źródło: M-001, ADR-001.
- **Warunek zadania 2, izolacja.** Dwa starty z różnymi nowymi ścieżkami `PM_DB_PATH` tworzą dwie osobne bazy ze schematem pierwszej migracji. Domyślna baza nie jest przy tym tworzona ani modyfikowana. Nowe bazy nie zawierają rekordów projektów. Źródło: M-001, ADR-002.
- **Warunek zadania 3, trwałość i powtarzalność migracji.** Po pełnym zatrzymaniu i starcie na tym samym pliku zachowany jest syntetyczny wpis dodany przez weryfikatora, a rejestr zawiera jeden wpis pierwszej wersji. Proces ponownie wiąże ten sam port. Źródło: M-001, ADR-002.
- **Warunek zadania 4, awaria.** Niepoprawna ścieżka lub port kończą start błędem bez gotowości. Wymuszony błąd migracji w kopii weryfikacyjnej nie zostawia zastosowanej wersji ani częściowych zmian i nie powoduje otwarcia portu. Źródło: Data Architecture i M-001.

## Allowed Cursor Self-Checks

- `npm ci` po napisaniu pakietu i lockfile, `npm run typecheck`, `npm run build`, `git diff --check`.
- Sprawdzenie statyczne, czy build ma dostęp do pierwszej migracji. Cursor przekazuje dokładne polecenia i ich wyniki. Próby startu, HTTP, migracji z awarią i sprawdzenie plików SQLite wykonuje niezależnie Codex.

## Codex Verification Plan

- **Środowisko.** Codex przygotowuje świeżą kopię repozytorium z dokładną dostawą Cursor, macOS arm64, Node i npm z kontraktu, nieużywane porty oraz osobne katalogi tymczasowe. Używa `curl` lub klienta HTTP Node i CLI `sqlite3`. Każdy przebieg używa jawnej izolowanej ścieżki bazy i kończy uruchomione przez siebie procesy.
- **Dowód wykonywalny.** Codex tworzy tymczasową próbę procesu i SQLite, która obejmuje wszystkie cztery warunki zadania. Weryfikuje prawdziwy adres nasłuchu i odpowiedź HTTP, ustawienia SQLite i osiągnięcie schematu, zapis syntetycznego rekordu, jego odczyt po restarcie i stan oddzielnej bazy. Sprawdza własność kluczy obcych i czasu oczekiwania na połączeniu aplikacji, a nie na osobnym połączeniu CLI.
- **Ujemny przebieg migracji.** Codex wymusza niepowodzenie na osobnej, jednorazowej kopii buildu i pliku SQLite po próbie wykonania części DDL. Sprawdza kod wyjścia, brak nasłuchu oraz brak zmian i wpisu wersji. Nie podmienia wersjonowanych artefaktów w katalogu dostawy.
- Codex weryfikuje zakres diffu i przekazania. Ustalenie o trwałym teście regresyjnym zostanie zapisane podczas `cc-task-verify`. W tym zadaniu dowód nie wymaga Playwright ani próby klienta MCP.

## Cursor Handoff Format

- Referencja `M-001-TASK-001`, rewizja 2.
- Zmienione pliki, zachowanie i pokryte warunki zadania.
- Wykonane dozwolone polecenia i ich wyniki.
- Nowe ustawienia wpływające na Zimę: runtime, polecenie startu, port, katalog lub ścieżka bazy oraz wejścia do weryfikacji. Raport nie zawiera sekretów ani rzeczywistych danych.
- Odstępstwa, konflikty i obserwacje dla kolejnego zadania. Brak samodzielnych zmian w artefaktach procesu.

## Revision History

- Revision 1 — 2026-12-12. Pierwszy kontrakt dla lokalnego fundamentu.
- Revision 2 — 2026-12-12. Właściciel zatwierdził obie korekty z [DL-001](../../project/delivery-log.md#dl-001---m-001-task-001--revision-1). Obowiązuje poniższy zakres poprawki.

### Zakres rewizji 2

1. W `migrations/001_create_projects.sql` wymuś obowiązkowe ID projektu na poziomie schematu. Pominięcie kolumny `id` i jawna wartość `NULL` mają zostać odrzucone przez SQLite. Zachowaj tekstowy klucz główny, pozostałe kolumny i wersję pierwszej migracji w tym niezaakceptowanym fundamencie.
2. W `src/db/migrations.ts` traktuj brak wymaganej migracji `001` w katalogu użytym przez build jako błąd startowy. Dotyczy to pustego katalogu oraz katalogu zawierającego wyłącznie inne wersje. Błąd ma wskazać brak wersji `001`, zakończyć proces niezerowym kodem przed nasłuchem i nie pozwolić wykonać samych późniejszych migracji. Zmieniaj `src/server.ts` tylko wtedy, gdy jest to potrzebne do zachowania tego zachowania.

Pozostałe wymagania, warunki akceptacji i dozwolone samokontrole z rewizji 1 obowiązują. Odbiór dotyczy świeżej izolowanej bazy i ponownego startu z tą samą bazą. Nie modyfikuj ani nie resetuj istniejących plików SQLite. Jeśli natrafisz na zachowaną bazę z zastosowaną wersją `001` z wcześniejszej dostawy, zgłoś to Codexowi jako kontekst zgodności.

W niezależnej weryfikacji Codex powtórzy poprzednie próby i sprawdzi odrzucenie zapisu z pominiętym ID oraz z jawnym `NULL`. Na jednorazowych buildach sprawdzi też oba przypadki braku `001`, niezerowy kod wyjścia, brak nasłuchu i brak zastosowania późniejszej wersji.

## Codex Delivery History

### Verification Result — M-001-TASK-001 / revision 1

- Outcome: `changes-required`, [DL-001](../../project/delivery-log.md#dl-001---m-001-task-001--revision-1).
- Evidence: `npm ci`, `npm run typecheck` i `npm run build` przeszły w świeżej kopii z dokładną dostawą Cursor. Start przez `npm start` wiązał wyłącznie `127.0.0.1`, a dwa oddzielne pliki SQLite nie dotknęły domyślnej bazy. Restart zachował syntetyczny wpis i jedną wersję migracji. Ustawienia połączenia to klucze obce włączone, WAL i limit oczekiwania 5000 ms. Błędne ustawienia kończyły start. Wymuszony błąd po DDL wycofał obiekty i rejestr wersji przed otwarciem portu.
- Evidence: w `migrations/001_create_projects.sql` samo `id TEXT PRIMARY KEY` pozwoliło wykonać `INSERT INTO projects (name) VALUES (...)`. Wiersz miał `id = NULL`. W `src/db/migrations.ts` pusty katalog `dist/migrations` dał brak zastosowanych migracji, lecz `src/server.ts` otworzył port i zwrócił HTTP 200 na `/healthz` przy bazie bez tabel.
- Required correction: wymusić w schemacie obecność identyfikatora projektu, także gdy jest pominięty lub jawnie ustawiony na `NULL`. Blokować start i zgłaszać brak migracji, jeśli build zawiera pusty katalog migracji lub nie zawiera wymaganej migracji 001.
- Unchanged scope: lokalny fundament, wyłącznie loopback, izolacja SQLite i pierwsza migracja. Dalsza funkcjonalność i konfiguracja MCP pozostają poza tym zadaniem.
- Verification after revision: ponowić niezależne próby uruchomienia i restartu oraz ujemne przypadki. Dla zapisu bez ID i jawnego `NULL` potwierdzić odmowę. Dla pustego pakietu migracji i pakietu bez wersji 001 potwierdzić niezerowy kod wyjścia i brak nasłuchu.

### Verification Result — M-001-TASK-001 / revision 2

- Outcome: `accepted`, [DL-002](../../project/delivery-log.md#dl-002---m-001-task-001--revision-2).
- Evidence: w świeżej kopii przeszły `npm ci --offline` z cache tych samych wersji, `npm run typecheck` i `npm run build`. Niezależna próba przez `npm start` potwierdziła loopback, sygnał gotowości, dwie odrębne bazy, brak użycia domyślnej bazy, ustawienia SQLite i zachowanie danych oraz jednej wersji po restarcie.
- Evidence: błędna konfiguracja i celowo uszkodzony SQL zatrzymały start. Błąd po rozpoczęciu DDL nie zostawił tabel ani wpisu wersji. Pominięcie ID i jawne `NULL` dały błąd `NOT NULL constraint failed: projects.id`. Buildy z pustym katalogiem, bez katalogu oraz zawierające tylko migrację `002` zakończyły się przed nasłuchem i przed otwarciem bazy, z komunikatem o braku `001`.
- Limitations: próby na Macu dotyczyły wyłącznie izolowanych plików z syntetycznymi danymi. Runtime Zimy i MCP należą do późniejszych etapów.
- Next action: `cc-task-spec` dla `M-001-TASK-002` po punkcie kontrolnym zaakceptowanego zadania.
