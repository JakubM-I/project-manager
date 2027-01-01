---
artifact: delivery-log
version: 1
status: active
created: 2026-12-12
updated: 2026-12-31
related:
  - docs/project/implementation-plan.md
---

# Delivery Log

## DL-001 - M-001-TASK-001 / revision 1

- Milestone: M-001
- Outcome: changes-required
- Date: 2026-12-12
- Verification evidence: w świeżej kopii `npm ci --no-audit --no-fund`, `npm run typecheck` i `npm run build` przeszły. Na macOS arm64, Node 26.8.1 i npm 11.19.0 uruchomiono `npm start` na dwóch wolnych portach z odrębnymi `PM_DB_PATH`. Sprawdzono nasłuch przez `lsof`, `/healthz`, stan plików przez zapytania SQLite oraz ustawienia połączenia przez import funkcji otwierającej bazę. Restart zachował wpis i jedną wersję. Błędna konfiguracja oraz migracja z dopisanym DDL i zapisem do nieistniejącej tabeli kończyły proces przed gotowością. Próba awarii migracji nie zostawiła tabel ani wersji.
- Verification evidence: dwa wyniki ujemne dały błędny sukces. Wstawienie samej nazwy do `projects` zapisało `id = NULL`. Start z pustym katalogiem `dist/migrations` zwrócił `/healthz` HTTP 200. Zapytanie o tabele tej bazy zwróciło pustą listę.
- Delivery decision: [korekta w kontrakcie](../tasks/M-001-local-foundation/M-001-TASK-001-local-start-sqlite-migration.md#verification-result--m-001-task-001--revision-1). Wymagany jest identyfikator projektu na poziomie SQLite oraz odmowa startu przy braku pierwszej migracji w buildzie.
- Deviations: oba błędy są w zakresie rewizji 1. Brak osobnego raportu Cursor w bieżącym wątku. Implementację zidentyfikowano na podstawie zakresu zmian i sprawdzono niezależnie.
- Downstream implications: pending
- Impact and action: M-001-TASK-002 czeka na zaakceptowaną i zapisaną w checkpointcie poprawkę pierwszego zadania. Brak zmiany produktu, architektury lub planu.
- Next action: użytkownik zatwierdza wniosek o korektę. `cc-task-spec` przygotowuje rewizję 2, a `cc-task-verify` po implementacji ponawia próby.

## DL-002 - M-001-TASK-001 / revision 2

- Milestone: M-001
- Outcome: accepted
- Date: 2026-12-12
- Verification evidence: macOS arm64, Node 26.8.1 i npm 11.19.0. Na świeżej kopii przeszły `npm ci --offline --no-audit --no-fund` z cache użytego w DL-001, `npm run typecheck` i `npm run build`. Niezależna jednorazowa próba uruchamiała `npm start` z dwoma parami `PM_PORT` i `PM_DB_PATH`, sprawdzała `lsof`, `GET /healthz` i zapytania do baz SQLite. PRAGMA z funkcji aplikacji: `foreign_keys=1`, `journal_mode=wal`, `busy_timeout=5000`. Restart zachował syntetyczny wpis i jeden wpis migracji `001`. Przy błędnym porcie, błędnej ścieżce i nieudanym DDL nie powstała gotowość. Nieudana migracja wycofała DDL i rejestr wersji.
- Verification evidence: próby `INSERT INTO projects(name) VALUES (...)` oraz `INSERT INTO projects(id,name) VALUES (NULL,...)` zostały odrzucone przez ograniczenie `NOT NULL`. W jednorazowych buildach z pustym katalogiem migracji, tylko wersją `002` lub brakiem katalogu uruchomienie `node` z poprawnym testowym portem i ścieżką bazy zwróciło błąd brakującej `001`, a `lsof` i brak pliku bazy potwierdziły brak nasłuchu oraz brak mutacji. Domyślna baza nie powstała podczas żadnej próby.
- Delivery decision: spełniono cztery warunki kontraktu i obie korekty rewizji 2. Próby wykonano na jednorazowych danych i kopiach buildu. Brak trwałego zestawu testów dla tej próby uruchomieniowej. [Wynik w kontrakcie](../tasks/M-001-local-foundation/M-001-TASK-001-local-start-sqlite-migration.md#verification-result--m-001-task-001--revision-2).
- Deviations: brak zmian poza uzgodnioną dostawą. Brak oddzielnego raportu Cursor w tym wątku. Porównanie kopii rewizji 1 i 2 wykazało zmianę tylko w migracji, jej przygotowaniu i wywołaniu przed otwarciem bazy.
- Downstream implications: applied
- Impact and action: zamknięto zależność z DL-001. Do rejestru przeniesienia przy zamknięciu M-001 wykorzystać Node 26.8.1, npm 11.19.0, `npm run build`, `npm start`, domyślne `127.0.0.1:3100`, `PM_PORT`, absolutne nadpisanie `PM_DB_PATH` oraz domyślne `.local-data/dev/project-manager.sqlite`. Żaden sekret nie jest potrzebny do tego zakresu. Sprawdzenie docelowego Linuxa pozostaje w M-006.
- Next action: `cc-task-spec` dla `M-001-TASK-002` po zaakceptowanym punkcie kontrolnym na `dev`.

## DL-003 - M-001-TASK-002 / revision 1

- Milestone: M-001
- Outcome: changes-required
- Date: 2026-12-13
- Verification evidence: w świeżej kopii na macOS z Node `26.8.1` i npm `11.19.0` przeszły `npm ci --no-audit --no-fund`, `npm run typecheck` i `npm run build`. Pierwsza instalacja w trybie offline zatrzymała się na braku Vitest `5.1.2` w cache. Kolejna instalacja użyła rejestru publicznego.
- Verification evidence: niezależny skrypt Node uruchomił zwykły proces oraz próbę MCP na osobnych portach loopback i odczytał obie bazy przez `better-sqlite3` w trybie tylko do odczytu. Przeszły regresja gotowości i migracji, brak `/mcp` przy zwykłym starcie, odmowa startu próby bez tokenu, odrzucenie obcych `Host` i `Origin` oraz brak wspólnego schematu w bazach. `lsof` pokazał pliki SQLite procesu próby ograniczone do jego prywatnego katalogu.
- Verification evidence: klient SDK `2.5.0` rozmawiał przez `2025-11-25` i `2026-07-28`. W obu przebiegach klient odkrył jedno narzędzie. Własny formularz klienta kontrolnego potwierdził syntetyczny zapis, a ponowienie zwróciło ten sam czas zapisu i jeden rekord. Odmowa, anulowanie, brak możliwości formularza, podanie niewłaściwego ID w odpowiedzi oraz nadmiarowy argument `approved: true` nie zapisały rekordu. Odpowiedź wysłana po 121 sekundach zwróciła `expired` bez mutacji w obu wersjach transportu. W pierwszej próbie wygaśnięcia limit klienta zakończył wcześniej starszą sesję. Powtórzenie z poprawnie ustawionym limitem 145 sekund sprawdziło wynik serwera.
- Verification evidence: właściciel w lokalnej aplikacji ChatGPT/Codex `26.1209.22210` (build `38863`) zaakceptował formularz dla `probe-accept1` i odrzucił osobny dla `probe-decline1`. `codex-mcp-client` `0.177.1` zestawił sesję `2025-06-18` i zadeklarował `elicitation.form` oraz `elicitation.url`. Przy pierwszym wywołaniu odczyt SQLite pokazał zero znaczników. Odpowiedź MCP `accept` poprzedziła pojawienie się rekordu. Po drugim wywołaniu dla tego samego ID i po odpowiedzi `decline` baza nadal zawierała wyłącznie `probe-accept1` z tym samym czasem zapisu. Oddzielne okno zgody klienta na wywołanie narzędzia nie stanowiło dowodu zapisu. Lokalny obserwator rejestrował tylko wybrane metadane protokołu, a zapytania do SQLite działały niezależnie.
- Delivery decision: bezpośrednia próba `createProbeGuard` wykazała, że nagłówek `Origin` z lokalnym adresem i ścieżką lub zapytaniem przechodzi do SDK. Prawidłowe nagłówki HTTP przy porcie `80` są odrzucone. [Wniosek o korektę](../tasks/M-001-local-foundation/M-001-TASK-002-mcp-confirmation-probe.md#verification-result--m-001-task-002--revision-1).
- Deviations: brak osobnego raportu Cursor w tym wątku. Zakres zmian powiązano z zadaniem na podstawie różnic w `src/mcp-probe/`, manifeście i lockfile.
- Downstream implications: pending
- Impact and action: M-001 pozostaje w toku. Właściwe chronione operacje MCP czekają na odbiór próby zgodnie z planem.
- Next action: właściciel zatwierdza wniosek w DL-003. `cc-task-spec` przygotowuje rewizję 2, po której `cc-task-verify` ponowi odbiór.

## DL-004 - M-001-TASK-002 / revision 2

- Milestone: M-001
- Outcome: accepted
- Date: 2026-12-13
- Verification evidence: w świeżej kopii na macOS arm64, Node `26.8.1` i npm `11.19.0` przeszły `npm ci --offline --no-audit --no-fund`, `npm run typecheck` i `npm run build`. Zwykły proces odpowiedział `/healthz` `200`, `POST /mcp` `404`, a SQLite zawierała tabelę z migracji `001`. Próba bez tokenu zakończyła się przed nasłuchem. `lsof` pokazał otwartą osobną bazę próby, a SQLite potwierdziła zachowany schemat bazy kontrolnej wskazanej przez `PM_DB_PATH`.
- Verification evidence: na wolnym porcie w sesji Streamable HTTP przeszły poprawne `Host` dla `127.0.0.1` i `localhost` z poprawnym `Origin` i bez niego. Obcy host, zły port, obcy schemat, ścieżka, końcowy `/`, zapytanie, fragment, dane logowania, lista originów, `Origin: null` oraz brak lub błędny token dały `403`. Odpowiedź `403` na żądania z niepoprawnym JSON potwierdziła ochronę przed parserem i SDK. Bezpośrednie wywołania `createProbeGuard` dla portu `80` zaliczyły formy bez portu i z `:80` wraz z kontrolą tokenu.
- Verification evidence: właściciel zaakceptował `probe-r2accept` i odrzucił `probe-r2decline` w aplikacji ChatGPT/Codex `26.1209.22210` (build `38863`). Obserwacja lokalnej sesji odnotowała `codex-mcp-client` `0.177.1`, Streamable HTTP `2025-06-18` oraz `elicitation.form` i `elicitation.url`. Przed pierwszą zgodą SQLite miała zero rekordów. Klient ponowił zaakceptowane wywołanie, po czym przesłał `decline` dla osobnego ID. Końcowe zapytanie SQLite zwróciło jeden rekord z czasem pierwszego zapisu.
- Verification evidence: klient SDK `2.5.0` w trybach `2025-11-25` i `2026-07-28` odkrył jedno narzędzie, otrzymał zapis po zgodzie oraz potwierdził ten sam czas zapisu po ponowieniu. W obu trybach odmowa, anulowanie, brak możliwości formularza, inne ID w odpowiedzi i nadmiarowy argument zostawiły bazę bez nowego rekordu. Odpowiedź po 121 sekundach dała `expired`. Bazę odczytano niezależnie od odpowiedzi MCP.
- Delivery decision: spełniono A–D oraz korektę DL-003. [Wynik rewizji 2](../tasks/M-001-local-foundation/M-001-TASK-002-mcp-confirmation-probe.md#verification-result--m-001-task-002--revision-2).
- Deviations: odbiór oparto na kodzie w katalogu roboczym i niezależnym wykonaniu testów. W wątku dostępne było potwierdzenie zakończenia implementacji przez właściciela.
- Downstream implications: applied
- Impact and action: zamknięta korekta DL-003. Zapisano lokalny runtime, ustawienia SQLite i odrębny tryb próby w [rejestrze przeniesienia na Zimę](technical-architecture.md#rejestr-zmian-przy-przeniesieniu-na-zimę). Wynik potwierdza wykonalność dialogu wymaganego przez ADR-003 dla etapu M-004. Odbiór rzeczywistych przepływów, konfiguracji pozostałych klientów i Zimy nastąpi w kolejnych kamieniach.
- Next action: `cc-task-spec` dla M-002.

## Zakończenie kamienia M-001

- Zaakceptowano M-001-TASK-001 w DL-002 oraz M-001-TASK-002 w DL-004. Nie ma otwartych zależności z tych zadań blokujących specyfikację M-002.

## DL-005 - M-002-TASK-001 / revision 1

- Milestone: M-002
- Outcome: changes-required
- Date: 2026-12-13
- Verification evidence: w świeżej kopii na macOS arm64, Node `26.8.1` i npm `11.19.0` przeszły `npm ci --offline --no-audit --no-fund`, `npm run typecheck` oraz `npm run build`. Na losowych portach loopback sprawdzono `/healthz`, start i polecenie `npm run owner:init` z syntetycznym hasłem. Bazę starszego wydania przygotowano przez faktyczną migrację `001` i dodano projekt kontrolny. Po migracji `002` ten projekt zachował ID, nazwę i status. Build bez `002` przerwał start przed utworzeniem pliku SQLite.
- Verification evidence: CLI zachowało spacje i polski znak z wejścia oraz zaliczyło warianty CRLF i EOF. Odczyt SQLite potwierdził parametry scrypt, losową sól, jeden rekord po powtórzeniu i dwóch równoległych wywołaniach oraz brak nadpisania istniejącego właściciela. W jednej próbie równoległej drugi proces dostał `SQLITE_BUSY` przy otwieraniu nowej bazy, a w powtórzeniu odmowę z powodu istniejącego konta. W obu przypadkach powstało jedno konto.
- Verification evidence: żądania do `POST`, `GET` i `DELETE /api/session` oraz odczyt SQLite w trybie tylko do odczytu potwierdziły atrybuty ciasteczka, przechowywanie skrótu tokenu, dostęp po restarcie, wymianę przedstawionej sesji, zachowanie innej sesji i unieważnienie po wylogowaniu. Sprawdzono odmowę po wygaśnięciu oraz brak mutacji po odrzuceniu niedozwolonych nagłówków. `403`, `401`, zwykłe `400`, `413` i `415` dla `text/plain` były zgodne z kontraktem. Formy portu `80` sprawdzono na funkcjach ochronnych bez uprzywilejowanego nasłuchu.
- Delivery decision: kryterium C pozostaje niespełnione. Poprawnie zaadresowany `POST /api/session` z `Content-Type: application/json; charset=iso-8859-1` i osobny z nieznanym `Content-Encoding` powinny dać `415`. Żądanie z `Content-Encoding: gzip` i ciałem innym niż poprawny strumień gzip powinno dać `400`. Wszystkie trzy zwróciły `500` i zachowały stan bazy. [Wniosek o korektę](../tasks/M-002-owner-flow/M-002-TASK-001-local-owner-session.md#verification-result--m-002-task-001--revision-1).
- Deviations: zakres dostawy ustalono z różnic w katalogu roboczym. W wątku nie było oddzielnego raportu Cursor.
- Downstream implications: pending
- Impact and action: M-002 pozostaje w toku. M-002-TASK-002 zależy od zaakceptowanego kontraktu sesji. Korekta zawiera się w bieżącym zadaniu.
- Next action: po zatwierdzeniu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 2.

## DL-008 - M-002-TASK-002 / revision 2

- Milestone: M-002
- Outcome: accepted
- Date: 2026-12-13
- Verification evidence: w świeżej kopii na macOS przeszły `npm ci --offline --no-audit --no-fund`, `npm run typecheck` i `npm run build`. Zwykły start osiągnął gotowość. Na SQLite zweryfikowano `001`–`003`, aktualizację bazy z projektem o starszym ID i odczyt z zachowaną sesją. Brak `003` przerwał start przed otwarciem nowej bazy. Błąd na końcu `003` wycofał modyfikacje tabel i wpis wersji.
- Verification evidence: skrypt HTTP na loopback wysłał `\uD800` i `\uDC00` osobno w `name`, `description` i `currentState`. Każde żądanie zwróciło `400 invalid_request` oraz `Cache-Control: no-store`. Niezależny odczyt `projects` i `project_create_command` wykazał brak zmian. Dla każdej próby poprawione żądanie z tym samym kluczem zwróciło `201`, odczyt tę samą treść, a ponowienie ten sam obiekt. Polskie znaki, emoji w limicie, nowe linie i celowo wpisany `U+FFFD` zachowały treść.
- Verification evidence: lista obejmowała wszystkie statusy i miała deterministyczną kolejność. Pięć równoległych utworzeń dało jedno `201` i cztery `200` z tym samym ID. Konflikt treści zwrócił `409`, a błąd zapisu rekordu polecenia wycofał projekt oraz pozwolił ponowić zapis z tym samym kluczem. Odtworzenie wyniku zadziałało po restarcie i ponownym logowaniu. Potwierdzono odmowy `401`/`403`, `404` dla nieistniejącego ID, walidację, `413` i `415` oraz `500` dla błędu bazy.
- Delivery decision: spełniono A–C i domknięto DL-007. [Wynik rewizji 2](../tasks/M-002-owner-flow/M-002-TASK-002-protected-project-http.md#verification-result--m-002-task-002--revision-2).
- Deviations: katalog roboczy zawierał dodatkową obsługę błędu dekodowania adresu w `src/projects/routes.ts`, poza zakresem rewizji 2. Próby powtórzono na wersji zachowującej trasy z rewizji 1 i poprawioną walidację tekstu. Ta wersja stanowi zawartość odbioru. Dodatkowa obsługa adresu pozostała w katalogu roboczym.
- Downstream implications: applied
- Impact and action: M-002 pozostaje w toku. Kontrakt projektów jest dostępny dla M-002-TASK-003. Przed specyfikacją powłoki obowiązuje przygotowanie zasobów, środowiska weryfikacji i referencji wizualnej logowania opisane w M-002.
- Next action: `cc-task-spec` dla M-002-TASK-003 po przygotowaniu wejść opisanych w planie.

## DL-006 - M-002-TASK-001 / revision 2

- Milestone: M-002
- Outcome: accepted
- Date: 2026-12-13
- Verification evidence: w świeżej kopii na macOS arm64 przeszły `npm ci --offline --no-audit --no-fund`, `npm run typecheck` i `npm run build`. Na portach loopback sprawdzono `/healthz`, brak `/mcp` w zwykłym procesie, start bez konta, migracje świeżej i istniejącej bazy oraz zachowanie projektu po migracji `002`. Sprawdzono rzeczywiste `npm run owner:init` ze standardowego wejścia, inicjowanie powtórne i równoległe, solony scrypt oraz zatrzymanie buildu bez `002` przed utworzeniem SQLite.
- Verification evidence: `POST`, `GET` i `DELETE /api/session` z niezależnym odczytem plikowej SQLite potwierdziły wydanie ciasteczka, 12-godzinny termin, przechowywanie skrótu tokenu, zachowanie po restarcie oraz wymianę i wylogowanie jednej sesji bez unieważnienia drugiej. Brak konta i błędne hasło zwracały tę samą odpowiedź, a zły, wygasły i wylogowany token dawały `401`. Brak lub błąd nagłówków ochronnych przy mutacji dawał `403`, a preflight nie otrzymał zgody CORS.
- Verification evidence: przy ważnej sesji wysłano `application/json; charset=iso-8859-1`, nieznane `Content-Encoding` i wadliwe lub ucięte dane `gzip`. Pierwsze dwa przypadki zwróciły `415 unsupported_media_type`, a gzip `400 invalid_request`. Odpowiedzi zawierały `Cache-Control: no-store`, bez `Set-Cookie`. Porównanie rekordów SQLite przed i po żądaniu wykazało brak zmian. Przeszły też poprawny JSON i gzip, puste lub wadliwe ciało, `text/plain` i limit `413`. Błędne parametry scrypt w odrębnych danych próbnych wywołały bezpieczne `500 internal_error` bez zapisu sesji.
- Delivery decision: spełniono A–C. Korekta DL-005 jest zamknięta. [Wynik rewizji 2](../tasks/M-002-owner-flow/M-002-TASK-001-local-owner-session.md#verification-result--m-002-task-001--revision-2).
- Deviations: odbiór oparto na kodzie w katalogu roboczym i niezależnym wykonaniu testów HTTP. Próby wykonano na jednorazowych danych. Odbiór formularza w przeglądarce należy do M-002-TASK-003.
- Downstream implications: applied
- Impact and action: M-002 pozostaje w toku. M-002-TASK-002 może użyć wspólnej ochrony właściciela i kontraktu sesji. Polecenie `owner:init` i lokalne ustawienia sesji należy uwzględnić przy uzgodnieniu rejestru przeniesienia na Zimę po zamknięciu M-002.
- Next action: `cc-task-spec` dla M-002-TASK-002.

## DL-007 - M-002-TASK-002 / revision 1

- Milestone: M-002
- Outcome: changes-required
- Date: 2026-12-13
- Verification evidence: w świeżej kopii na macOS arm64 przeszły `npm ci --offline --no-audit --no-fund`, `npm run typecheck` oraz `npm run build`. Zwykły proces wystartował z `001`–`003`. Baza po `002` zachowała projekt o wcześniejszym, zakodowanym w adresie ID i umożliwiła odczyt z dotychczasową sesją. Build bez `003` nie otworzył nowej bazy. Celowy błąd na końcu migracji `003` wycofał zmiany schematu oraz wpis migracji.
- Verification evidence: na porcie loopback udane były pusta lista, utworzenie z samą nazwą, wszystkie cztery statusy, opcjonalne pola z nową linią, limity poprawnych znaków spoza BMP, odczyt oraz sortowanie. Potwierdzono ponowienie po restarcie i nowym logowaniu, konflikt treści `409`, pięć równoległych wywołań zakończonych jednym `201` i czterema `200`, oraz użycie wcześniejszego wyniku po zmianie projektu w bazie testowej. Trigger odrzucający zapis polecenia wykazał wycofanie wpisu projektu i możliwość ponowienia z tym samym kluczem.
- Verification evidence: niezależny odczyt SQLite potwierdził brak zapisu dla odmów `401` i `403` oraz dla zwykłych błędów wejścia `400`, `413` i `415`. Nieznane ID zwróciło `404`, a błąd odczytu SQLite zwrócił `500`.
- Delivery decision: w trzech osobnych żądaniach z `\uD800` w `name`, `description` i `currentState` odpowiedź utworzenia i ponowienia zawierała niesparowany surogat. Odczyt tego samego pola zwracał `U+FFFD`. Ta rozbieżność narusza zgodność odpowiedzi utworzenia z zapisanym projektem. [Wniosek o korektę](../tasks/M-002-owner-flow/M-002-TASK-002-protected-project-http.md#verification-result--m-002-task-002--revision-1).
- Deviations: zakres dostawy ustalono z różnic w katalogu roboczym. W wątku nie było oddzielnego raportu Cursor. Próby dotyczyły wewnętrznego HTTP na danych syntetycznych.
- Downstream implications: pending
- Impact and action: M-002 pozostaje w toku. Panel w M-002-TASK-003 czeka na zaakceptowany kontrakt tworzenia i odczytu projektu.
- Next action: po zatwierdzeniu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 2.

## DL-009 - M-002-TASK-003 / revision 1

- Milestone: M-002
- Outcome: changes-required
- Date: 2026-12-13
- Verification evidence: w izolowanej kopii `npm ci`, `npm run typecheck` i `npm run build` przeszły. Po starcie z `dist/server.js` Express podaje panel i wewnętrzny JSON na wspólnym originie. Sprawdzono `/healthz`, `/api` z nieznaną trasą, zachowanie `/mcp` i bezpośrednie otwarcie adresu karty. W kopii użyto `src/projects/routes.ts` z `8026881`, zgodnie z kontraktem.
- Verification evidence: Playwright na Chromium z osobną SQLite zaliczył kolejność klawiatury, puste zgłoszenie, odmowę z fokusem przy haśle, niedostępność, logowanie i wylogowanie. Przeszły też powrót do karty po wygaśnięciu sesji, ładowanie i ponowienie odczytu listy, nieistniejący projekt, kopiowanie ID i zachowanie motywu po odświeżeniu i wylogowaniu. Sprawdzono działanie bez zewnętrznych zasobów oraz brak poziomego przewijania testowanych ekranów przy 390, 767, 768, 1279, 1280 i 1440 px.
- Verification evidence: próba z samą nazwą zwróciła `400 invalid_request`. Przechwycone żądanie zawierało `description: null` i `currentState: null`, a w SQLite było zero projektów. Bezpośredni zapis API z samą nazwą zwrócił `201`. Dla formularza z opcjonalnymi polami przechwycono `201` po zatwierdzonym zapisie i przerwano dostarczenie odpowiedzi. Powtórzenie użyło tego samego klucza, a SQLite zawierała jeden projekt Planowany. Karta pozostała dostępna po restarcie.
- Verification evidence: przy 390 i 1440 px zapisano porównania jasne i ciemne z VR-003–VR-009 dla formularza, karty oraz błędu logowania. Obliczone tło głównego przycisku logowania było przezroczyste, a wzorce używają pełnego tła akcentu. Axe `4.14.1` zgłosił `landmark-one-main` na logowaniu, `label-content-name-mismatch` dla przycisku kopiowania ID i `landmark-unique` na karcie desktopowej. Lista i formularz nie zgłosiły naruszeń axe w zbadanych ujęciach.
- Delivery decision: B i C wymagają korekt formularza, stylów głównych przycisków i semantyki dostępności. [Zakres korekty](../tasks/M-002-owner-flow/M-002-TASK-003-owner-panel.md#verification-result--m-002-task-003--revision-1).
- Deviations: odbiór oparto na kodzie w katalogu roboczym i niezależnym środowisku testowym. Dodatkowa obsługa parametrów tras projektu pozostaje poza zakresem. Porównanie obejmuje Chromium i syntetyczne dane. Odbiór właściciela pozostaje na etap po korekcie.
- Downstream implications: pending
- Impact and action: M-002 pozostaje w toku. Korekta zawiera się w M-002-TASK-003, bez zmiany zaakceptowanego API.
- Next action: po akceptacji korekty `cc-task-spec` przygotowuje rewizję 2.

## DL-010 - M-002-TASK-003 / revision 2

- Milestone: M-002
- Outcome: blocked
- Date: 2026-12-13
- Verification evidence: w izolowanej kopii przeszły instalacja, typecheck, build i start Express z gotowym panelem. Chromium z testową SQLite przeszedł logowanie, wylogowanie i powrót do karty po wygaśnięciu sesji. Zapis samej nazwy dał projekt Planowany. Po utracie odpowiedzi ponowienie użyło tego samego klucza, a karta była nadal dostępna po restarcie i odświeżeniu.
- Verification evidence: axe zwrócił zero naruszeń w 16 kombinacjach widoku, motywu i szerokości. Główne przyciski miały kontrast tekstu co najmniej 5,66:1. Przy 390 i 1440 px w obu motywach przygotowano porównania z makietami i przekazano właścicielowi podglądy do odbioru. [Wynik rewizji 2](../tasks/M-002-owner-flow/M-002-TASK-003-owner-panel.md#verification-result--m-002-task-003--revision-2).
- Delivery decision: korekty techniczne z DL-009 potwierdzone. Odbiór czeka na decyzję właściciela o zgodności wizualnej.
- Deviations: poza próbą była lokalna zmiana w `src/projects/routes.ts`. Weryfikacja szerokości mobilnej odbyła się w Chromium, a pełna próba mobilnego Safari lub telefonu pozostaje w M-003.
- Downstream implications: pending
- Impact and action: M-002 pozostaje w toku. Właściciel ocenia podglądy logowania, formularza i karty.
- Next action: po decyzji właściciela wznowić odbiór M-002-TASK-003.

## DL-011 - M-002-TASK-003 / revision 2

- Milestone: M-002
- Outcome: accepted
- Date: 2026-12-13
- Verification evidence: [DL-010](#dl-010---m-002-task-003--revision-2) i [wynik rewizji 2](../tasks/M-002-owner-flow/M-002-TASK-003-owner-panel.md#verification-result--m-002-task-003--revision-2) dokumentują sprawdzenie buildu, przebiegu logowania i zapisu na SQLite, ponowienia bez duplikatu oraz dostępności obu motywów.
- Delivery decision: właściciel zatwierdził wygląd panelu 2026-12-13 po udostępnieniu podglądów logowania, formularza i karty. Kryteria A–C spełniono. Korekty z DL-009 i oczekiwanie na akceptację z DL-010 są zamknięte.
- Deviations: lokalna zmiana w `src/projects/routes.ts` pozostaje odrębną pracą roboczą. Pełny odbiór mobilnego Safari lub telefonu pozostaje w M-003.
- Downstream implications: applied
- Impact and action: w [rejestrze przeniesienia na Zimę](technical-architecture.md#rejestr-zmian-przy-przeniesieniu-na-zimę) zapisano wspólny start panelu i API, migracje `001`–`003` oraz warunki przeniesienia konta i sesji. Zakres M-003 uwzględnia dashboard jako docelowe wejście do panelu i pełną próbę mobilną.
- Next action: `cc-task-spec` dla M-003.

## Zakończenie kamienia M-002

- Zaakceptowano M-002-TASK-001 w DL-006, M-002-TASK-002 w DL-008 i M-002-TASK-003 w DL-011. Żadna otwarta zależność z tych zadań nie blokuje specyfikacji M-003.

## DL-012 - M-003-TASK-001 / revision 1

- Milestone: M-003
- Outcome: changes-required
- Date: 2026-12-13
- Verification evidence: w odrębnej kopii przeszły `npm ci --offline --no-audit --no-fund`, typecheck i build. Playwright na produkcyjnym serwerze oraz osobnej SQLite potwierdził łączone kryteria, polskie litery, liczniki, kolejność i brak dodatkowych odczytów, otwarcie karty po ID, stany odczytu i utworzenie projektu z samą nazwą.
- Verification evidence: porównano VR-003/004 w obu motywach przy 390 i 1440 px. Axe zgłosił zero naruszeń w ośmiu wariantach. Pomiar fokusu w ciemnym motywie dał 2,32:1 na zaznaczonej opcji. Przy 390 px po czyszczeniu obu kryteriów opcja „Wszystkie” jest zaznaczona, ale wypada całkowicie poza widoczny fragment grupy.
- Delivery decision: A i B przeszły. C wymaga poprawy kontrastu fokusu w ciemnym motywie i przywrócenia widoczności zaznaczonego filtra po wyczyszczeniu. [Dowody i zakres korekty](../tasks/M-003-project-workspace/M-003-TASK-001-project-list-search-filters.md#verification-result--m-003-task-001--revision-1).
- Deviations: sprawdzono kod w katalogu roboczym z trasami backendu z `423f9ac`. Lokalna zmiana w `src/projects/routes.ts` stanowi osobną pracę. Pełna próba mobilnego Safari lub telefonu pozostaje w odbiorze M-003.
- Downstream implications: pending
- Impact and action: M-003 pozostaje w toku. Korekta obejmuje frontend listy i mieści się w M-003-TASK-001.
- Next action: po zatwierdzeniu zakresu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 2.

## DL-013 - M-003-TASK-001 / revision 2

- Milestone: M-003
- Outcome: accepted
- Date: 2026-12-13
- Verification evidence: w izolowanej kopii przeszły instalacja, typecheck, build i start aplikacji. Playwright zweryfikował filtrowanie, liczniki, stany odczytu, otwarcie karty i zapis projektu. Axe zgłosił zero naruszeń w ośmiu wariantach. Porównano VR-003/004 w obu motywach i rozmiarach.
- Delivery decision: spełniono A–C i domknięto DL-012. Obrys fokusu osiągnął kontrast 5,43:1 w jasnym i 7,11:1 w ciemnym motywie bez przycięcia. Przy 390 px czyszczenie odsłoniło „Wszystkie” po przełączeniu statusu i po samym przewinięciu paska, z fokusem nadal w wyszukiwarce. [Wynik rewizji 2](../tasks/M-003-project-workspace/M-003-TASK-001-project-list-search-filters.md#verification-result--m-003-task-001--revision-2).
- Deviations: lokalna zmiana w `src/projects/routes.ts` była poza próbą. Przy 390 px użyto Chromium. Pełna próba w mobilnym Safari lub na telefonie pozostaje do odbioru M-003.
- Downstream implications: none
- Impact and action: M-003 pozostaje w toku. Wspólne podsumowania kroków i dashboard należą do kolejnych pozycji w rejestrze kamienia.
- Next action: `cc-task-spec` dla M-003-TASK-002.

## DL-014 - M-003-TASK-002 / revision 1

- Milestone: M-003
- Outcome: changes-required
- Date: 2026-12-13
- Verification evidence: instalacja, typecheck, build i 19 testów Vitest przeszły w odrębnej kopii. Chromium i próby HTTP w dwóch sesjach potwierdziły wszystkie edytory, zapis linków, trwałość po restarcie, konflikty i ich rozstrzygnięcia oraz ponowienie bez kolejnej zmiany wersji. Niezależny odczyt SQLite potwierdził jeden wpis polecenia przy ponowieniu.
- Verification evidence: po akcji „Edytuj na bazie nowszej” fokus trafił na `body`. Axe wykrył `label-content-name-mismatch` wyzwalacza menu statusu w ośmiu sprawdzonych wariantach. [Wynik rewizji 1](../tasks/M-003-project-workspace/M-003-TASK-002-project-card-editing.md#verification-result--m-003-task-002--revision-1).
- Delivery decision: C wymaga poprawy fokusu i dostępnej nazwy przycisku statusu. Z dostawy należy wycofać zmianę formularza tworzenia poza zamrożonym zakresem.
- Deviations: lokalna zmiana w `src/projects/routes.ts` była poza próbą. Pełny odbiór w mobilnym Safari lub na telefonie pozostaje w M-003.
- Downstream implications: pending
- Impact and action: M-003 pozostaje w toku. Korekta dotyczy karty i zakresu dostawy M-003-TASK-002.
- Next action: po zatwierdzeniu zakresu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 2.

## DL-015 - M-003-TASK-002 / revision 2

- Milestone: M-003
- Outcome: accepted
- Date: 2026-12-13
- Verification evidence: instalacja, typecheck, build i 19 testów Vitest przeszły. Produkcyjny start na osobnej SQLite, dwie sesje, niezależny odczyt bazy i Playwright potwierdziły trwałą edycję, wersje pól, konflikty i ponowienie bez duplikatu. Przeszedł również regresyjny przebieg tworzenia projektu z samą nazwą i ponowienie po utracie odpowiedzi.
- Delivery decision: spełniono A–C i domknięto DL-014. Fokus po konflikcie trafia do edytora opisu lub szczegółów, a szkic pozostaje widoczny. Dostępne nazwy odznak przeszły dla wszystkich statusów, a axe zwrócił zero naruszeń w ośmiu wariantach karty i czterech próbach statusu. Formularz tworzenia jest zgodny z bazą. [Wynik rewizji 2](../tasks/M-003-project-workspace/M-003-TASK-002-project-card-editing.md#verification-result--m-003-task-002--revision-2).
- Deviations: lokalna zmiana `src/projects/routes.ts` pozostała poza próbą. Pełna próba mobilnego Safari lub telefonu pozostaje w odbiorze M-003.
- Downstream implications: none
- Impact and action: M-003 pozostaje w toku. Karta i atomowy zapis pól są dostępne jako baza dalszego prowadzenia kroków. Migrację `004` i nowe wymagania przy odtwarzaniu należy uwzględnić przy uzgodnieniu rejestru Zimy na koniec M-003.
- Next action: `cc-task-spec` dla M-003-TASK-003.

## DL-016 - M-003-TASK-003 / revision 1

- Milestone: M-003
- Outcome: changes-required
- Date: 2026-12-14
- Verification evidence: instalacja, typecheck, build i 37 testów Vitest przeszły. Na produkcyjnym starcie osobnej SQLite próby HTTP w dwóch sesjach i Playwright potwierdziły prowadzenie kroków, zgodne podsumowanie, zmianę kolejności klawiaturą i przeciąganiem, konflikty, brak duplikatu i trwałość po restarcie. Axe zgłosił zero naruszeń w sprawdzonych wariantach.
- Delivery decision: po zmianie kolejności w drugiej sesji i restarcie powtórzenie polecenia dodania zwraca to samo ID, ale kartę z nowszą kolejnością i wersją. Wymagany jest odtwarzalny wynik samego polecenia oraz aktualny stan odczytywany osobno. [Dowody i zakres korekty](../tasks/M-003-project-workspace/M-003-TASK-003-project-steps.md#verification-result--m-003-task-003--revision-1).
- Deviations: lokalna zmiana w `src/projects/routes.ts` była poza próbą. Dostawa rozszerzyła także `src/server.ts` o konstrukcję repozytorium kroków przekazywanego do aplikacji. Pełna próba mobilnego Safari lub telefonu pozostaje w odbiorze M-003.
- Downstream implications: pending
- Impact and action: M-003 pozostaje w toku. Korekta dotyczy zapisu wyniku operacji kroków i sposobu jego odtworzenia w HTTP.
- Next action: po zatwierdzeniu zakresu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 2.

## DL-017 - M-003-TASK-003 / revision 2

- Milestone: M-003
- Outcome: accepted
- Date: 2026-12-14
- Verification evidence: przeszły typecheck, build, 42 testy Vitest oraz niezależne próby HTTP i Chromium na osobnej SQLite. Każda z czterech operacji zwróciła po późniejszej zmianie i restarcie utrwalony `effect` oraz oddzielny `currentCard`. Bezpośredni odczyt bazy potwierdził brak zmiany rejestru wskutek ponowień.
- Delivery decision: spełniono A–C i domknięto DL-016. W przeglądarce ponowienie po utracie odpowiedzi nie zdublowało kroku, a panel pokazał jego nowszą treść. [Wynik rewizji 2](../tasks/M-003-project-workspace/M-003-TASK-003-project-steps.md#verification-result--m-003-task-003--revision-2).
- Deviations: lokalna zmiana w `src/projects/routes.ts` była poza próbą. Punkt kontrolny obejmuje podłączenie repozytorium kroków w `src/server.ts`. Pełna próba mobilnego Safari lub telefonu pozostaje w M-003.
- Downstream implications: none
- Impact and action: M-003 pozostaje w toku. Wspólna projekcja kroków jest gotowa dla następnych zadań. Migrację `005` należy uwzględnić przy uzgodnieniu rejestru przeniesienia na Zimę na koniec M-003.
- Next action: `cc-task-spec` dla M-003-TASK-004.

## DL-018 - M-003-TASK-004 / revision 1

- Milestone: M-003
- Outcome: accepted
- Date: 2026-12-14
- Verification evidence: instalacja, typecheck, build i 66 testów Vitest przeszły. Produkcyjny start na osobnej SQLite, dwie sesje, odczyt bazy i Playwright potwierdziły zachowanie autorstwa, dwie kolejne korekty, wersjonowanie oraz brak duplikatów po utracie odpowiedzi i restarcie. Axe nie zgłosił naruszeń w czterech wariantach historii.
- Delivery decision: spełniono A–C. Utrwalony efekt zapisu można odtworzyć po późniejszej korekcie, a bieżący odczyt pokazuje aktualną treść. [Wynik rewizji 1](../tasks/M-003-project-workspace/M-003-TASK-004-project-history.md#verification-result--m-003-task-004--revision-1).
- Deviations: autor agenta pochodził z danych syntetycznych. Zapis MCP pozostaje w M-004. Lokalna zmiana w `src/projects/routes.ts` była poza próbą. Pełna próba mobilnego Safari lub telefonu pozostaje w odbiorze M-003.
- Downstream implications: none
- Impact and action: M-003 pozostaje w toku. Historia dostarcza autorów, treść, daty i metadane korekt dla M-003-TASK-005. Migrację `006` należy uwzględnić przy uzgodnieniu rejestru Zimy na koniec M-003.
- Next action: `cc-task-spec` dla M-003-TASK-005.

## DL-019 - M-003-TASK-005 / revision 1

- Milestone: M-003
- Outcome: changes-required
- Date: 2026-12-15
- Verification evidence: instalacja, typecheck, build, 78 testów Vitest i niezależne próby HTTP oraz Chromium przebiegły pomyślnie dla głównej projekcji, nawigacji, formularza i ponowienia odczytu. Axe nie zgłosił naruszeń w czterech wariantach dashboardu.
- Delivery decision: przy identycznym czasie dwóch korekt jednego wpisu dashboard łączy treść drugiej korekty z autorem pierwszej. A wymaga powiązania tekstu i autora z tym samym zdarzeniem. [Dowody i zakres korekty](../tasks/M-003-project-workspace/M-003-TASK-005-owner-dashboard.md#verification-result--m-003-task-005--revision-1).
- Deviations: lokalna zmiana w `src/projects/routes.ts` była poza próbą. Mobilne Safari pozostaje do sprawdzenia przed zamknięciem M-003. Start symulatora zatrzymał się na wymaganiu uwierzytelnienia instalacji składników Xcode.
- Downstream implications: pending
- Impact and action: M-003 pozostaje w toku. Korekta dotyczy wspólnej projekcji ostatniej zmiany dla dashboardu i listy.
- Next action: po zatwierdzeniu zakresu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 2.

## DL-020 - M-003-TASK-005 / revision 2

- Milestone: M-003
- Outcome: accepted
- Date: 2026-12-15
- Verification evidence: przeszły typecheck, build, 82 testy Vitest oraz niezależne próby HTTP i Chromium na osobnej SQLite. Przy dwóch korektach o tym samym czasie lista i dashboard użyły autora, tekstu i czasu wyższej wersji zgodnie z odczytem karty. Axe zgłosił zero naruszeń w czterech wariantach.
- Verification evidence: mobilne Safari w symulatorze iPhone’a z iOS 27.1 zaliczyło logowanie, dodanie projektu, kroki, aktualizację i korektę historii, filtrowanie, otwarcie z aktywności i powrót do dashboardu.
- Delivery decision: spełniono A–C i domknięto DL-019. [Wynik rewizji 2](../tasks/M-003-project-workspace/M-003-TASK-005-owner-dashboard.md#verification-result--m-003-task-005--revision-2).
- Deviations: lokalna zmiana w `src/projects/routes.ts` pozostała poza próbą. Odbiór mobilny wykonano w Safari na symulatorze i na danych syntetycznych.
- Downstream implications: applied
- Impact and action: uzgodniono [rejestr przeniesienia na Zimę](technical-architecture.md#rejestr-zmian-przy-przeniesieniu-na-zimę) dla migracji `004`–`006` i danych odtwarzających aktywność. M-004 otrzymuje działający panel, wersjonowane dane i atomowe rejestry ponowień.
- Next action: `cc-task-spec` dla M-004.

## Zakończenie kamienia M-003

- Zaakceptowano M-003-TASK-001 w DL-013, M-003-TASK-002 w DL-015, M-003-TASK-003 w DL-017, M-003-TASK-004 w DL-018 i M-003-TASK-005 w DL-020. Żaden otwarty wpływ z tego kamienia nie blokuje specyfikacji M-004.

## DL-021 - M-004-TASK-001 / revision 1

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-15
- Verification evidence: typecheck, build i 121 testów Vitest przeszły. Na produkcyjnym starcie i osobnej SQLite potwierdzono wybór obu narzędzi odczytu, zgodność typowej karty z panelem, ochronę dostępu i odwołanie tokenów. Lokalny Codex CLI `0.177.4` ukończył wyszukiwanie i odczyt karty z zapisanym krokiem oraz aktualizacją.
- Delivery decision: MCP wyszukuje starsze ID o długości 218 znaków, ale odrzuca jego odczyt, mimo że panel zwraca właściwą kartę. Opis wyszukiwania obiecuje pomijanie polskich znaków, choć bieżące wyszukiwanie je rozróżnia. [Wynik rewizji 1 i zakres korekty](../tasks/M-004-codex-mcp/M-004-TASK-001-authenticated-mcp-reads.md#verification-result--m-004-task-001--revision-1).
- Deviations: użyto danych syntetycznych i jednorazowej konfiguracji w Codex CLI. Tokeny odwołano. Zmiana w `src/projects/routes.ts` pozostaje odrębna.
- Downstream implications: pending
- Impact and action: M-004 pozostaje w toku. Korekta dotyczy zgodności odczytu MCP i opisu narzędzia.
- Next action: po zatwierdzeniu zakresu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 2.

## DL-022 - M-004-TASK-001 / revision 2

- Milestone: M-004
- Outcome: accepted
- Date: 2026-12-15
- Verification evidence: typecheck, build i 123 testy Vitest przeszły. Produkcyjny start na osobnej SQLite i Codex CLI `0.177.4` potwierdziły wyszukanie i odczyt starszego ID, zgodność z panelem, właściwy opis wyszukiwania oraz odmowę dostępu po odwołaniu testowych tokenów.
- Delivery decision: spełniono A–C i domknięto DL-021. [Wynik rewizji 2](../tasks/M-004-codex-mcp/M-004-TASK-001-authenticated-mcp-reads.md#verification-result--m-004-task-001--revision-2).
- Deviations: odbiór korzystał z syntetycznych danych i jednorazowej konfiguracji Codex CLI. Lokalna zmiana w `src/projects/routes.ts` była poza próbą.
- Downstream implications: none
- Impact and action: M-004 pozostaje w toku. Odczyt i cykl życia tokenów są bazą rejestracji urządzeń. Migrację `007` i lokalną administrację tokenami uwzględnić przy uzgodnieniu rejestru Zimy na koniec M-004.
- Next action: `cc-task-spec` dla M-004-TASK-002.

## DL-023 - M-004-TASK-002 / revision 1

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-15
- Verification evidence: typecheck, build i 176 testów Vitest przeszły. Na produkcyjnym starcie i osobnej SQLite przeszły zwykłe powiązania, odmowa dla kopii, worktree i przeniesionego katalogu, odczyt źródła, przepięcie oraz lokalna odmowa po odwołaniu urządzenia.
- Delivery decision: poświadczenie przyjmuje kontekst z danych wywołującego, a lokalna rejestracja i zmiana powiązań nie wymagają oddzielnej zaufanej akcji właściciela. Kryterium C pozostaje niespełnione. [Wynik rewizji 1 i zakres korekty](../tasks/M-004-codex-mcp/M-004-TASK-002-directory-bindings.md#verification-result--m-004-task-002--revision-1).
- Deviations: poza próbą była lokalna zmiana w `src/projects/routes.ts`. Pozytywna próba transportowa użyła danych syntetycznych. Odbiór świeżej sesji Codexa pozostaje do wykonania na poprawionej wersji.
- Downstream implications: pending
- Impact and action: powiązanie nie stanowi jeszcze podstawy do kontrolowanego zapisu w M-004-TASK-003.
- Next action: po zatwierdzeniu zakresu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 2 albo kieruje nierozstrzygniętą granicę zaufania do ADR-004.

## DL-024 - M-004-TASK-002 / revision 2

- Milestone: M-004
- Outcome: blocked
- Date: 2026-12-15
- Verification evidence: typecheck, build i 200 testów Vitest przeszły. Kontrolowany host potwierdził zgodny kontekst i odmowy. W próbie produkcyjnej przeszły wiarygodna lokalna decyzja, powiązania, przepięcie, przypadki kopii i worktree oraz odwołanie urządzenia.
- Delivery decision: Codex CLI `0.177.4` wywołał odczyt karty, ale nie deklarował `roots` używanego przez rewizję 2 do weryfikacji kontekstu. Brak deklaracji powoduje bezpieczną odmowę w kontrolowanej sesji. Akceptacja czeka na pozytywny odczyt zweryfikowanego kontekstu w kliencie Codex. [Wynik rewizji 2](../tasks/M-004-codex-mcp/M-004-TASK-002-directory-bindings.md#verification-result--m-004-task-002--revision-2).
- Deviations: próba klienta dotyczyła CLI na danych syntetycznych. Lokalna zmiana w `src/projects/routes.ts` była poza próbą.
- Downstream implications: pending
- Impact and action: M-004 pozostaje w toku. Właściciel architektury potwierdza zaufany kanał kontekstu w obsługiwanym hoście Codex albo rozstrzyga ADR-004 przed samodzielnym zapisem.
- Next action: wrócić do ADR-004 w sprawie granicy dostarczania kontekstu sesji i wznowić odbiór po uzgodnieniu oraz weryfikacji rozwiązania.


## DL-025 - M-004-TASK-002 / revision 2 — decyzja po wdrożeniu

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-19
- Verification evidence: dodatkowa próba natywnego Codex Desktop w powiązanym katalogu testowym zwróciła `verified: false`, `session_context_missing`, a log inicjalizacji potwierdził brak deklaracji roots. Po M-007 uruchomiono istniejący MCP przez HTTPS na Zimie; właściciel potwierdził odczyt rzeczywistej karty za pośrednictwem Codexa. Kod wdrożeniowy odczytu jest w `531e585`.
- Delivery decision: właściciel 2026-12-19 zaakceptował zaufane lokalne narzędzie pod warunkiem wcześniej zatwierdzonego, konkretnego powiązania katalogu z kartą. Uzgodniono zmianę ADR-004, w tym rozdzielenie danych Maca i Zimy. Poświadczenie odnosi się do lokalnego powiązania, a nie niezależnej tożsamości rozmowy. M-004-TASK-002 nadal wymaga odbioru.
- Deviations: `dev` zsynchronizowano fast-forward z zatwierdzoną gałęzią wdrożeniową, zachowując rewizję 2 w katalogu roboczym i kopii stash. Zgodność konfiguracji publicOrigin i PM_MCP_ENABLED zachowana.
- Downstream implications: applied
- Impact and action: [ADR-004](technical-architecture.md#adr-004--korekta-granicy-zaufania-po-odbiorze-zimy-2026-12-19) oraz [rewizja 3](../tasks/M-004-codex-mcp/M-004-TASK-002-directory-bindings.md#revision-3-correction--obowiązujący-kontrakt). Aktualizacje zwykłego postępu do M-004-TASK-003 dopiero po przyjęciu powiązania; reguły statusu bez zmian.
- Next action: Cursor implementuje rewizję 3; Codex niezależnie weryfikuje powiązanie w rzeczywistym Codex Desktop z odrębnym serwerem.


## DL-026 - M-004-TASK-002 / revision 3

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-19
- Verification evidence: typecheck, produkcyjny build i 188 testów w 21 plikach przeszły. Niezależny test rzeczywistego pomocnika i administracji na osobnych danych klienta i serwera przez HTTPS potwierdził podpisany odczyt bez roots, dwa powiązania, odmowę kopii, przepięcie, odczyt źródła, odmowę ponowienia wyzwania i odwołanego poświadczenia. Po odwołaniu urządzenia przed akceptacją oczekującego wniosku nadal powstało powiązanie/marker. Przeniesienie katalogu przed lokalnym zakończeniem blokuje kolejne wnioski; odwołane urządzenie nie ma ścieżki ponownej rejestracji. Przycięcie starszego ID wybrało inną kartę. Domyślne Node nie ufa CA Zimy, `--use-system-ca` zwraca HTTP 200.
- Delivery decision: korekta w ramach zaakceptowanej rewizji 3. [Dokładny zakres](../tasks/M-004-codex-mcp/M-004-TASK-002-directory-bindings.md#verification-result--m-004-task-002--revision-3).
- Deviations: izolowana próba lokalnego HTTPS z testowym CA i syntetycznymi projektami; brak odbioru Codex Desktop na oddzielnej instancji Zimy do czasu poprawki. Produkcji i rzeczywistych danych nie zmieniano. `src/projects/routes.ts` poza zakresem.
- Downstream implications: pending
- Impact and action: M-004-TASK-003 czeka na przyjęte powiązanie. Właściciel zatwierdza zakres korekty przed następną rewizją.
- Next action: po zatwierdzeniu `cc-task-spec` przygotowuje rewizję 4.


## DL-027 - M-004-TASK-002 / revision 4

- Milestone: M-004
- Outcome: blocked
- Date: 2026-12-19
- Verification evidence: typecheck, build i 205 testów w 21 plikach przeszły. Niezależna próba przez HTTPS potwierdziła R4-A–D w zakresie odwołań, odzyskania, dokładnych ID i zaufania TLS, dwa powiązania, odmowę dla kopii/worktree i odczyt źródła. Nie stwierdzono ponownie usterek DL-026.
- Delivery decision: lokalne poprawki przeszły. Akceptacja czeka na rzeczywistą próbę odrębnej instancji Zimy i dwóch świeżych rozmów Codex Desktop. [Dowody rewizji 4](../tasks/M-004-codex-mcp/M-004-TASK-002-directory-bindings.md#verification-result--m-004-task-002--revision-4).
- Deviations: lokalna zmiana w `src/projects/routes.ts` poza zakresem; paczka testowa bazuje na HEAD tego pliku. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: właściciel uruchamia przygotowaną izolowaną instancję testową na porcie 3102; Codex kończy weryfikację aktualnej rewizji bez dodatkowego zadania dla Cursor.
- Next action: po uruchomieniu instancji testowej i zgodzie na nowe rozmowy wznowić cc-task-verify dla rewizji 4.


## DL-028 - M-004-TASK-002 / revision 4

- Milestone: M-004
- Outcome: accepted
- Date: 2026-12-19
- Verification evidence: 205 testów, typecheck i build oraz izolowana próba HTTPS R4-A–D z DL-027 przeszły. Na odrębnej instancji testowej Zimy (3102) dwie świeże rozmowy Codex Desktop w jawnie powiązanych katalogach zwróciły `verified: true/local_directory` i odpowiednie syntetyczne karty; skopiowany marker nie dał podpisu, `verified: false/no_credential`, odczyt źródła zadziałał. Testowy token i urządzenie odwołane, kontenery zatrzymane, usunięto lokalne konfiguracje testowe. Produkcja działa.
- Delivery decision: spełniono A–D oraz R4-A–D. Domknięto DL-026 i DL-027. [Wynik końcowy](../tasks/M-004-codex-mcp/M-004-TASK-002-directory-bindings.md#verification-result--m-004-task-002--revision-4--odbiór-końcowy).
- Deviations: wdrożenie R4 testowe, z odrębnymi danymi i portem; produkcyjny odczyt bez zmian. Lokalna zmiana w `src/projects/routes.ts` poza zadaniem i poza paczką testową.
- Downstream implications: applied
- Impact and action: M-004-TASK-003 może korzystać ze zweryfikowanego powiązania lokalnego jako podstawy zwykłych zapisów, nadal z kontrolą statusu i świeżą operacyjną autoryzacją. Integracja produkcyjna następnych narzędzi wymaga osobnego wdrożenia po odbiorze.
- Next action: `cc-task-spec` dla M-004-TASK-003.


## DL-029 - M-004-TASK-003 / revision 1

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-19
- Verification evidence: typecheck, produkcyjny build i 211 testów w 22 plikach przeszły. Cztery niezależne próby na osobnej SQLite zakończyły się nieuprawnionym efektem: podmiana proponowanego statusu, podmiana klucza ponowienia, wygaśnięcie pierwotnego dowodu powiązania oraz niezgodna operacja w odpowiedzi formularza (4 błędy na 9 testów celowanej próby).
- Delivery decision: konieczna korekta w dotychczasowym zakresie punktów 4–6 i kryteriów B–D, w tym atomowa kontrola autoryzacji i decyzji. [Dowody i zakres korekty](../tasks/M-004-codex-mcp/M-004-TASK-003-controlled-progress-writes.md#verification-result--m-004-task-003--revision-1).
- Deviations: niezależna kopia źródeł z wersją HEAD niezwiązanego `src/projects/routes.ts`; kontrolowane wywołania serwisu i handlera, nie rzeczywisty klient MCP. Odbiór transportów, panelu, migracji z 008 i izolowanej Zimy odłożono do korekty. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: M-004 pozostaje in-progress; M-004-TASK-004 i publikacja nowych możliwości MCP czekają na zaakceptowaną kontrolę zapisów.
- Next action: po zatwierdzeniu zakresu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 2.


## DL-030 - M-004-TASK-003 / revision 2

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-19
- Verification evidence: typecheck, build i 224 testy w 22 plikach (pełna próba w izolowanej kopii) przeszły. Cztery błędy DL-029 usunięte; poprawne rollback rezerwacji i efektu przy wymuszonych awariach. Rzeczywisty HTTP/MCP 2026 w trybie propose potwierdził akceptację, odmowę, brak możliwości formularza oraz odmowę innemu tokenowi. Trzy dodatkowe sekwencje ujawniły, że odmowa podmienionego ID lub operacji nie zamyka formularza i stare potwierdzenie nadal umożliwia zapis (serwis w trybie bound, handler i rzeczywiste HTTP/MCP w trybie propose).
- Delivery decision: wąska korekta R2-C w pierwotnie zatwierdzonym zakresie. [Dowody i zakres](../tasks/M-004-codex-mcp/M-004-TASK-003-controlled-progress-writes.md#verification-result--m-004-task-003--revision-2).
- Deviations: niezależna kopia źródeł z HEAD `src/projects/routes.ts`, wydzielone SQLite i lokalny HTTP na losowym porcie; testy nasłuchu wymagały uprawnień poza sandboxem. Typecheck/build w katalogu roboczym. Reszta odbioru (transport 2025, panel, Zima, natywne formularze i pozostałe przypadki A–E) czeka na korektę. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: M-004-TASK-004 i wdrożenie zapisów czekają na odbiór. M-004 pozostaje in-progress.
- Next action: po zatwierdzeniu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 3.


## DL-031 - M-004-TASK-003 / revision 3

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-19
- Verification evidence: typecheck, build i 241 testów w 22 plikach (w tym 9 niezależnych prób) przeszły. Przypadki DL-029 i DL-030 zaliczone, w tym rollback. Dodatkowy rzeczywisty HTTP/MCP 2026 wykazał, że po zaakceptowanej próbie wznowienia formularza ze zmienioną treścią `' '` walidator zwraca `invalid_input`, ale ponowienie pierwotnego żądania z tym samym stanem/odpowiedzią daje `applied` i dodatkowy wpis.
- Delivery decision: wąska korekta ścieżki walidacji domenowej handlera (w ramach R2-C i rewizji 3). [Dowody i zakres](../tasks/M-004-codex-mcp/M-004-TASK-003-controlled-progress-writes.md#verification-result--m-004-task-003--revision-3).
- Deviations: niezależna kopia z HEAD `src/projects/routes.ts`, izolowana SQLite i lokalny HTTP na losowym porcie; testy nasłuchu wymagały uruchomienia poza sandboxem. Typecheck/build w katalogu roboczym. Pozostały odbiór A–E, transport 2025, panel, Zima i natywne formularze czekają na korektę. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: M-004-TASK-004 i wdrożenie zapisów czekają na odbiór, M-004 pozostaje in-progress.
- Next action: po zatwierdzeniu korekty przez właściciela `cc-task-spec` przygotowuje rewizję 4.


## DL-032 - M-004-TASK-003 / revision 4

- Milestone: M-004
- Outcome: blocked
- Date: 2026-12-19
- Verification evidence: typecheck, build i 250 testów w 22 plikach w odrębnej kopii przeszły, w tym 13 niezależnych prób Codexa. Regresje DL-029–031, rollback, rzeczywiste HTTP/MCP 2025 i 2026, akceptacja/odmowa/anulowanie w sterowanym kliencie, dwa klienty i urządzenia, wersje, zmiana powiązania, ponowienie i migracja 008–009 zaliczone. Panel 1440/390 w obu motywach, znaczniki agenta po odwołaniu tokenu, konflikt autora i zwykła edycja właściciela zweryfikowane wizualnie i w SQLite. [Dowody rewizji 4](../tasks/M-004-codex-mcp/M-004-TASK-003-controlled-progress-writes.md#verification-result--m-004-task-003--revision-4).
- Delivery decision: lokalne poprawki przeszły; odbiór oczekuje na rzeczywistą świeżą sesję Codex Desktop z powiązanym katalogiem i testową Zimą. Nie stwierdzono podstawy do kolejnego zadania korekcyjnego.
- Deviations: `src/projects/routes.ts` w wersji HEAD w kopii i paczce; odrębne syntetyczne bazy, lokalny HTTP poza sandboxem i Chrome w tymczasowym profilu. Zrzuty oraz skrypty w ignorowanym `.local-data/verification/m004-task003-r4/`. Przygotowana paczka `.local-data/zima-release/project-manager-zima-write-r4-test.tar.gz`, oddzielny port 3102. Próba zdrowia portu 3102 zwróciła `ECONNREFUSED`. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: właściciel uruchamia testową paczkę na Zimie; Codex kończy kryteria A/E przez natywne MCP i panel, następnie sprząta testowe środowisko. M-004-TASK-004 oraz produkcyjne wdrożenie narzędzi zapisu czekają na odbiór.
- Next action: wznowić cc-task-verify rewizji 4 po potwierdzeniu gotowości osobnej instancji na Zimie.


## DL-033 - M-004-TASK-003 / revision 4 — native acceptance

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-20
- Verification evidence: izolowana Zima przez HTTPS, rzeczywiste powiązanie i świeża rozmowa Codex Desktop. Trzy automatyczne zapisy, replay i zaakceptowana zmiana statusu przeszły, kontrolna karta B bez zmian. Natomiast trzy próby odrzucenia formularza utworzyły wpisy. Użytkownik potwierdził kliknięcie „Odrzuć” w trzeciej próbie i nieczytelność dwóch checkboxów. Kontrolowany HTTP/MCP 2026 `decline` dał odmowę bez wpisu. Diagnostic proxy odczytał rzeczywistą natywną odpowiedź `action: accept` z samym polem `projectId` i wymusił odmowę testowej mutacji; nie powstał piąty wpis. [Pełny wynik i korekta](../tasks/M-004-codex-mcp/M-004-TASK-003-controlled-progress-writes.md#verification-result--m-004-task-003--revision-4--native-acceptance).
- Delivery decision: w ramach kryteriów B/E i punktu 4 potrzeba jednego czytelnego, jawnego wyboru decyzji i wymaganej pozytywnej odpowiedzi formularza wraz z `action: accept`; brak jednoznacznej decyzji blokuje zapis. Zachować R2–R4, zwykłe zapisy i replay. Właściciel zatwierdza korektę przed rewizją 5.
- Deviations: wyłącznie syntetyczna Zima na porcie 3102. Kontrolowany proxy modyfikował odpowiedź tylko w odrębnej diagnostyce, nie stanowi ona końcowego natywnego odbioru. Metadane decyzji i zrzuty w ignorowanym `.local-data/verification/m004-task003-r4/`. Usunięto tymczasowe konfiguracje MCP i zatrzymano proxy; do wykonania odwołanie testowych poświadczeń i zatrzymanie kontenerów przez właściciela. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: M-004-TASK-004 oraz produkcyjne wdrożenie zapisów czekają na zaakceptowaną kontrolę potwierdzeń; M-004 in-progress.
- Next action: właściciel zatwierdza korektę; `cc-task-spec` przygotowuje rewizję 5 i po implementacji następuje próbny odbiór.


## DL-034 - M-004-TASK-003 / revision 5 — local checks

- Milestone: M-004
- Outcome: blocked
- Date: 2026-12-20
- Verification evidence: typecheck, build i 256 testów w 22 plikach w odrębnej kopii przeszły, w tym 13 niezależnych prób. Rzeczywiste HTTP/MCP 2025 i 2026: wyraźna akceptacja, jawna odmowa, natywne decline/cancel, odmowa wcześniejszego częściowego `accept` z `projectId`, brak pola i niepoprawne wartości bez zapisu; ponowienie odrzuconych decyzji i replay zaliczone. Poprzednie regresje i rollback przeszły. [Wynik rewizji 5](../tasks/M-004-codex-mcp/M-004-TASK-003-controlled-progress-writes.md#verification-result--m-004-task-003--revision-5--local-checks).
- Delivery decision: lokalne poprawki przeszły. Odbiór R5-D wymaga faktycznego formularza na poprawionym obrazie testowym Zimy.
- Deviations: `src/projects/routes.ts` w wersji HEAD w kopii i paczce. Odrębne SQLite, lokalny nasłuch poza sandboxem. Zamiast ponownej rejestracji urządzenia wykorzystamy odrębny testowy wolumen, syntetyczny token i powiązanie R4 z wymianą wyłącznie obrazu testowego; poprzedni kontener zachowany zatrzymany. Przygotowana paczka `.local-data/zima-release/project-manager-zima-write-r5-test.tar.gz`. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: właściciel uruchamia aktualizację testową na Zimie, Codex odbiera natywny formularz i panel, następnie odwołuje testowe poświadczenia i kończy środowisko. M-004 pozostaje in-progress.
- Next action: wznowić cc-task-verify rewizji 5 po gotowości testowego obrazu Zimy.


## DL-035 - M-004-TASK-003 / revision 5 — final acceptance

- Milestone: M-004
- Outcome: accepted
- Date: 2026-12-20
- Verification evidence: 256 testów, typecheck, build, oba transporty, migracja, rollback, konflikt i panel według DL-032/034. Rzeczywisty zweryfikowany `bound` zapis i replay z DL-033. R5 native Codex Desktop na izolowanej Zimie w trybie `propose`: jawna odmowa `declined`, jawna akceptacja `accepted/applied`, replay, przycisk „Odrzuć” w poprawnie powtórzonej próbie `declined`, bez wpisu. Właściciel potwierdził omyłkową akceptację pierwszej próby stopki; niezależny rejestr, odczyt MCP i panel pokazały 6 wpisów A (jedna jawna akceptacja R5 i jedna omyłkowa akceptacja R5), kontrolna B bez zmian. Testowe urządzenie/token odwołane, kontenery zatrzymane, lokalne poświadczenia usunięte; produkcja 200. [Wynik końcowy](../tasks/M-004-codex-mcp/M-004-TASK-003-controlled-progress-writes.md#verification-result--m-004-task-003--revision-5--final-acceptance).
- Delivery decision: spełniono A–E i R2–R5, domknięto DL-029–034. Przyjęto rewizję 5 na `dev`.
- Deviations: R5 wymieniło obraz odrębnej instancji, zachowując syntetyczne dane. Zmiana lokalnej tożsamości katalogu wymagałaby kolejnego jawnego powiązania, dlatego powtórkę samego chronionego formularza wykonano w przewidzianym trybie `propose`, przy wcześniejszym zweryfikowanym przebiegu `bound` i pełnych regresjach obu trybów. Lokalna zmiana `src/projects/routes.ts` poza zadaniem, wyłączona z paczek i checkpointu. Produkcji nie zmieniano.
- Downstream implications: applied
- Impact and action: M-004-TASK-004 może korzystać z atomowego, jednoznacznego mechanizmu potwierdzeń, zapisu i replay. Wdrożenie produkcyjne nowych narzędzi MCP po odbiorze należy do Codexa; M-004 pozostaje in-progress.
- Next action: `cc-task-spec` dla M-004-TASK-004.


## DL-036 - M-004-TASK-004 / revision 1

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-20
- Verification evidence: typecheck, build i 257 testów w 24 plikach przeszły. Niezależna migracja 009 → 010 zachowała stare kolumny 19 tabel, integralność, token i aktywne powiązanie; wymuszony błąd zużycia decyzji create wycofał kartę, wersje i polecenie. Niezależne HTTP/MCP 2026 wykazało ponowne skuteczne użycie własnego formularza po niezgodnym wznowieniu pomiędzy create/write w obu kierunkach. Replay zwrócił aktualną nazwę źródła i późniejszy krok w snapshot pierwotnego utworzenia. Panel 1440/390 w obu motywach pokazał poprawny nagłówek, link i twórcę po odwołaniu tokena, ale brak autora/czasu początkowego stanu agenta.
- Delivery decision: korekty R1-A–C w ramach pierwotnego kontraktu. [Wynik i dowody](../tasks/M-004-codex-mcp/M-004-TASK-004-project-creation-and-source-bindings.md#verification-result--m-004-task-004--revision-1).
- Deviations: izolowana kopia z HEAD `src/projects/routes.ts`, syntetyczne SQLite, lokalny HTTP poza sandboxem, Chrome z tymczasowym profilem. Dowody w ignorowanym `.local-data/verification/m004-task004-r1/`. Pozostałe niezależne A–E, transport 2025 dla create, kompletne powiązanie, panel i odbiór na izolowanej Zimie do kontynuacji po korekcie. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: M-004 pozostaje in-progress; odbiór tworzenia i powiązania, M-005 oraz wdrożenie nowych narzędzi MCP oczekują na korektę i pełną weryfikację.
- Next action: właściciel zatwierdza zakres R1-A–C, następnie `cc-task-spec` przygotowuje rewizję 2.


## DL-037 - M-004-TASK-004 / revision 2 — approved correction

- Milestone: M-004
- Outcome: changes-required (DL-036); revised contract ready-for-cursor
- Date: 2026-12-20
- Verification evidence: findings and limitations from DL-036. No new implementation attempt has been verified.
- Delivery decision: owner approved corrections R1-A–C. [Revision 2](../tasks/M-004-codex-mcp/M-004-TASK-004-project-creation-and-source-bindings.md#revision-2-correction--zamknięcie-potwierdzeń-replay-i-autorstwo-początkowego-stanu) defines R2-A–C and their verification; all original criteria A–E remain applicable.
- Deviations: none; uncommitted revision 1 is the implementation baseline, `src/projects/routes.ts` excluded as before.
- Downstream implications: pending
- Impact and action: M-004 remains in-progress pending correction and full acceptance; M-005 and production MCP rollout await acceptance.
- Next action: Cursor implements revision 2, then Codex resumes `cc-task-verify`.


## DL-038 - M-004-TASK-004 / revision 2 — local checks

- Milestone: M-004
- Outcome: blocked
- Date: 2026-12-20
- Verification evidence: typecheck, build i 278 testów w 24 plikach w izolowanej kopii przeszły (261 implementacji + 4 niezależne create + 13 niezależnych R5 write). Regresje wszystkich R2-A–C, HTTP/MCP 2025 i 2026, 16 sekwencji niezgodnego wznowienia, ochrona cudzych potwierdzeń, mig. 009 → 010, rollback, snapshot i panel 390/1440 w obu motywach, późniejsza edycja właściciela, link i dashboard zaliczone. [Dowody](../tasks/M-004-codex-mcp/M-004-TASK-004-project-creation-and-source-bindings.md#verification-result--m-004-task-004--revision-2--local-checks).
- Delivery decision: lokalne poprawki przeszły. Brak nowej korekty Cursor. Odbiór wymagający rzeczywistego Codex Desktop i powiązania katalogu na izolowanej Zimie pozostaje otwarty.
- Deviations: izolowana kopia i paczka z HEAD `src/projects/routes.ts`, wydzielone SQLite, lokalny nasłuch poza sandboxem. Dowody w `.local-data/verification/m004-task004-r2/`. Przygotowana paczka `.local-data/zima-release/project-manager-zima-create-r2-test.tar.gz`, port 3102. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: właściciel uruchamia przygotowaną paczkę testową, Codex kończy A–E i porządkuje testową konfigurację. M-004 in-progress; M-005 i produkcyjne wdrożenie narzędzi MCP oczekują na odbiór.
- Next action: wznowić cc-task-verify rewizji 2 po komunikacie `Create R2 test ready`.


## DL-039 - M-004-TASK-004 / revision 2 — final acceptance

- Milestone: M-004
- Outcome: accepted
- Date: 2026-12-20
- Verification evidence: DL-038, additional independent tampered proposal field/candidate checks, full 279 tests in 24 files. Isolated Zima trusted HTTPS: actual Codex Desktop declined create, approved derived creation, replayed same ID; separate declined then approved binding of copied directory; test restart and fresh session returned verified local_directory, applied bound history without form, replay single entry. Independent signed reads of three directories, exact source and control intact. SQLite integrity ok, zero FK errors, 3 cards, 2 create decisions (one accepted/consumed), 1 create command, 3 active bindings, 3 history entries. Panel after token/device revocation retained author of creation, initial state and history; revoked token returned 403. [Final evidence](../tasks/M-004-codex-mcp/M-004-TASK-004-project-creation-and-source-bindings.md#verification-result--m-004-task-004--revision-2--final-acceptance).
- Delivery decision: criteria A–E and corrections R2-A–C satisfied. DL-036–038 resolved; M-004-TASK-004 accepted.
- Deviations: reused accepted binding failure/recovery and two-directory checks from DL-027/028 plus current full regressions; real Zima exercised refusal, retry and new binding, restart, native forms and bound write. Local unrelated `src/projects/routes.ts` excluded from package/checkpoint. Test credentials revoked and locally removed, test containers stopped, production 200, no production deployment. Synthetic verification evidence preserved in ignored `.local-data/verification/m004-task004-r2/`.
- Downstream implications: applied
- Impact and action: M-004-TASK-001–004 accepted; Codex and owner may deploy accepted MCP build on Zima and continue M-005 client compatibility and real project acceptance. No task implementation correction remains.
- Next action: production Zima rollout with owner, then `cc-task-spec` M-005.

### M-004 completion

M-004-TASK-001, M-004-TASK-002, M-004-TASK-003 and M-004-TASK-004 are accepted. M-004 delivery complete, checkpoint on `dev`; the open correction/acceptance implications (DL-036–038) are resolved by DL-039. Production rollout and M-005 remain subsequent work.


## DL-040 - M-004-TASK-005 / revision 1 — approved product extension

- Milestone: M-004
- Date: 2026-12-20
- Owner decision: po pierwszej produkcyjnej rejestracji właściciel zgłosił brak możliwości zapisu linków przez MCP i zaakceptował rozszerzenie. Opcjonalne linki przy tworzeniu, samodzielne dodawanie podczas pracy w zweryfikowanym projekcie oraz aktualizacja/usuwanie na polecenie i po potwierdzeniu. Zachowane dotychczasowe zasady uprawnień i statusów. F-005 dotychczas rezerwował tę sekcję dla właściciela; zaktualizowano produkt, F-005/AC-024, architekturę i rejestr M-004.
- Outcome: owner-approved extension, new task ready-for-cursor. Dotychczasowy odbiór DL-039 i wdrożenie produkcyjne pozostają ważne dla zakresu M-004-TASK-001–004; M-004 ponownie in-progress tylko z powodu zatwierdzonego nowego zadania.
- Verification evidence: [M-004-TASK-005 revision 1](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md) definiuje realizację i plan odbioru. Nowy zakres jeszcze niezaimplementowany.
- Downstream implications: pending
- Impact and action: M-005 i aktualizacja wersji MCP na Zimie po odbiorze dodatkowego zadania, łącznie z kompatybilnym lokalnym pomocnikiem. Produkcyjne dane/rejestry poza pracą Cursor.
- Next action: Cursor implements M-004-TASK-005 revision 1; Codex verifies via `cc-task-verify`.


## DL-041 - M-004-TASK-005 / revision 1

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-20
- Verification evidence: typecheck, build i 308 testów w 26 plikach przeszły. Powtórzenie poprzednich niezależnych testów create/write w odrębnej kopii: 67/67; nowa niezależna próba obydwu rzeczywistych HTTP/MCP 2025 i 2026 zaliczyła utworzenie z linkiem, odmowę, zaakceptowaną zmianę/usunięcie i replay. Trzy dodatkowe sekwencje ujawniły automatyczne dopisanie już istniejącego URL pod inną etykietą, no-op maskujący konflikt wersji i zmieniony tekst w replay efektu linku. [Wynik i korekty](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md#verification-result--m-004-task-005--revision-1).
- Delivery decision: korekty R1-A–C w pierwotnym zatwierdzonym zakresie AC-024; brak akceptacji. Faktyczny schemat 010 nie wymaga migracji dla nowej nazwy operacji (kolumna operation rejestru write nie ma CHECK wartości).
- Deviations: lokalna weryfikacja na odrębnych bazach; niezależne próby w kopii źródeł i HTTP poza sandboxem. Dowody w ignorowanym `.local-data/verification/m004-task005-r1/`. Pozostałe niezależne scenariusze, panel i rzeczywista Zima czekają na korektę. Produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: M-004 in-progress; wdrożenie linków oraz M-005 oczekują na odbiór.
- Next action: właściciel zatwierdza zakres R1-A–C, następnie `cc-task-spec` przygotowuje rewizję 2.


## DL-042 - M-004-TASK-005 / revision 2 — approved correction

- Milestone: M-004
- Outcome: changes-required (DL-041); revised contract ready-for-cursor
- Date: 2026-12-20
- Verification evidence: findings and limitations from DL-041. No new implementation attempt has been verified.
- Delivery decision: owner approved corrections R1-A–C. [Revision 2](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md#revision-2-correction--kolizja-adresu-wersja-sekcji-i-niezmienny-efekt-linku) defines R2-A–C and the verification plan; original criteria A–F remain applicable.
- Deviations: none, uncommitted revision 1 is the implementation baseline.
- Downstream implications: pending
- Impact and action: M-004 remains in-progress pending correction and full acceptance; M-005 and production link rollout await acceptance.
- Next action: Cursor implements revision 2, then Codex resumes `cc-task-verify`.


## DL-043 - M-004-TASK-005 / revision 2

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-20
- Verification evidence: typecheck/build, 327 testów w 26 plikach oraz 113 testów w trzech plikach z niezależnymi regresjami przeszły. R2-A–C, HTTP/MCP 2025 i 2026, dwa wymuszone późne rollback, zgodność z produkcyjnym schematem 010 i panel 390/1440 obu motywów zaliczone. Niezależna próba renamingu jednej dokładnie wskazanej etykiety z listy dwóch wcześniej zapisanych przez właściciela równych adresów zwróciła `url_conflict`, nie pozwalając uzyskać formularza bez zmiany URL. [Wynik i korekta](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md#verification-result--m-004-task-005--revision-2).
- Delivery decision: wąska korekta R2-D w zakresie R2-A, zachowanie edycji starych list. Nie przyjęto dostawy przed korektą.
- Deviations: izolowane syntetyczne SQLite, lokalny nasłuch i Chrome poza sandboxem, dowody w `.local-data/verification/m004-task005-r2/`. Produkcji nie zmieniano. Rzeczywista Zima czeka na korektę.
- Downstream implications: pending
- Impact and action: M-004 in-progress; odbiór i wdrożenie linków oraz M-005 oczekują.
- Next action: właściciel zatwierdza R2-D, `cc-task-spec` przygotowuje rewizję 3.


## DL-044 - M-004-TASK-005 / revision 3 — approved correction

- Milestone: M-004
- Outcome: changes-required (DL-043); revised contract ready-for-cursor
- Date: 2026-12-20
- Verification evidence: findings and limitations from DL-043; previous R2-A–C passed. No new implementation attempt verified.
- Delivery decision: owner approved R2-D; [Revision 3](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md#revision-3-correction--edycja-wskazanego-wystąpienia-powtarzającego-się-adresu) defines the narrow R3-A correction, preserving all prior criteria and checks.
- Deviations: none; uncommitted revision 2 is the implementation baseline.
- Downstream implications: pending
- Impact and action: M-004 remains in-progress pending correction and full acceptance; M-005 and production link rollout await acceptance.
- Next action: Cursor implements revision 3; Codex resumes `cc-task-verify`.


## DL-045 - M-004-TASK-005 / revision 3

- Milestone: M-004
- Outcome: changes-required
- Date: 2026-12-20
- Verification evidence: typecheck/build, pełne 343 testy w 26 plikach. Niezależny przebieg trzech plików: 125/126, w tym zaliczone R3-A, R2-A–C, poprzednie regresje obu transportów i rollback; dodatkowa próba identycznej pary na własnej pozycji ujawniła `confirmation_required`, następnie `applied` mimo identycznych linków, wersja 0 → 1 i nowy rejestr polecenia. [Wynik i korekta](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md#verification-result--m-004-task-005--revision-3).
- Delivery decision: wąska korekta R3-B przywracająca `already_present` dla identycznej własnej pary, z zachowaniem R3-A. Brak akceptacji przed poprawką.
- Deviations: izolowane syntetyczne SQLite, lokalny nasłuch; dowody `.local-data/verification/m004-task005-r3/`. Pozostałe dowody zgodności 010 i panelu DL-043 zachowują ważność. Natywny odbiór Zimy czeka; produkcji nie zmieniano.
- Downstream implications: pending
- Impact and action: M-004 in-progress; odbiór linków i produkcyjne wdrożenie oczekują.
- Next action: właściciel zatwierdza R3-B; `cc-task-spec` przygotowuje rewizję 4.


## DL-046 - M-004-TASK-005 / revision 4 — approved correction

- Milestone: M-004
- Outcome: changes-required (DL-045); revised contract ready-for-cursor
- Date: 2026-12-20
- Verification evidence: findings and limitations from DL-045; previous corrections passed. No new implementation attempt verified.
- Delivery decision: owner approved R3-B; [Revision 4](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md#revision-4-correction--niezmieniona-para-na-wskazanej-pozycji) defines the one-condition correction R4-A and regression checks.
- Deviations: none; uncommitted revision 3 is the baseline.
- Downstream implications: pending
- Impact and action: M-004 pending acceptance; production link rollout and M-005 follow.
- Next action: Cursor implements revision 4; Codex resumes `cc-task-verify`.


## DL-047 - M-004-TASK-005 / revision 4 — local checks

- Milestone: M-004
- Outcome: blocked
- Date: 2026-12-20
- Verification evidence: typecheck/build, 355 tests implementation, full isolated suite 381/381 tests in 26 files including independent regressions of link/create/write, both HTTP MCP transports, R2-A–C, R3-A, R4-A and late rollback. Compatibility 010 and panel evidence DL-043 remains valid. [Wynik](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md#verification-result--m-004-task-005--revision-4--local-checks).
- Delivery decision: all local corrections passed; no new correction. Real native Codex Desktop on isolated Zima is required by F.
- Deviations: synthetic SQLite, isolated copy and local HTTP; evidence `.local-data/verification/m004-task005-r4/`. Prepared `.local-data/zima-release/project-manager-zima-links-r4-test.tar.gz`, separate test container and HTTPS 3102. No production changes.
- Downstream implications: pending
- Impact and action: M-004 in-progress until native acceptance and cleanup. Production link deployment/helper update and M-005 await acceptance.
- Next action: owner starts isolated Zima package; resume `cc-task-verify` after `Links R4 test ready`.


## DL-048 - M-004-TASK-005 / revision 4 — final acceptance

- Milestone: M-004
- Outcome: accepted
- Date: 2026-12-20
- Verification evidence: DL-047, 381 tests in 26 files, all R2-A–C/R3-A/R4-A, HTTP/MCP both transports, compatibility 010, rollback, panel. Native isolated Zima: create with two links and replay, independent binding, fresh verified context, automatic add and replay, unchanged own pair/no-op and duplicate URL rejection, repeated explicit refusal, approved edit and removal, expiry with no effect and fresh removal retry, final replay. Owner confirmed first intended refusal was accidental approval (recorded v2), repeated refusal left v2 unchanged, expiry left v3 unchanged, final v4 two links, control untouched. SQLite integrity ok, zero FK errors, 2 cards, 3 links, 4 link commands, 3 accepted/consumed write decisions and one accepted/consumed create decision. Post-revocation panel author and links remain correct, token 403. [Final evidence](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md#verification-result--m-004-task-005--revision-4--final-acceptance).
- Delivery decision: criteria A–F and approved corrections satisfied; DL-041–047 resolved. M-004-TASK-005 accepted.
- Deviations: native first refusal accidentally approved by owner; repeat positive evidence of explicit refusal, no mutation. Expired removal correctly refused and repeated with fresh challenge and decision. Settled expired non-consumed confirmation rows pruned by existing implementation, independent reads confirm no effects. Test credentials revoked and locally removed, test containers stopped, production 200. No production changes during acceptance. Evidence `.local-data/verification/m004-task005-r4/` ignored by Git.
- Downstream implications: applied
- Impact and action: M-004-TASK-001–005 accepted; deploy accepted link extension and update client helper on Mac before M-005 compatibility and actual project acceptance.
- Next action: production Zima rollout with owner and helper update, then `cc-task-spec` M-005.

### M-004 completion after owner-approved extension

M-004-TASK-001–005 accepted. The owner-approved link extension DL-040 is complete, and DL-041–047 correction/acceptance implications are resolved by DL-048. Production rollout and M-005 remain subsequent work; checkpoint on `dev`.


## DL-049 - M-005-TASK-001 / revision 1

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-21
- Verification evidence: typecheck/build, 368/368 testów w 27 plikach; niezależna próba HTTP MCP 2025/2026, 10/12 scenariuszy, dwa niezaliczenia jednej usterki `plan:null`. Pełny plan, 2/4 kroków, autor i wersje, zmiana następnego kroku, trzy datowane wpisy i replay, odmowy, wygaśnięcie, zmieniona propozycja, późny rollback, snapshot/odciski starszych żądań i integralność SQLite zaliczone. Panel Chrome 1440/390 px i lista zweryfikowane. Dowody `.local-data/verification/m005-task001-r1/`. [Wynik i korekty](../tasks/M-005-agent-integration/M-005-TASK-001-project-registration-quality.md#verification-result--m-005-task-001--revision-1).
- Delivery decision: R1-A — przyjąć jawne `plan:null` jako równoważne brakowi/pustemu przy zachowaniu starszych odcisków; R1-B — doprecyzować nowo potwierdzone rezultaty w zwykłych późniejszych wpisach. Brak akceptacji do czasu poprawki.
- Deviations: lokalna izolowana baza; sandbox pierwszej próby HTTP nie pozwalał nasłuchiwać, pełny zestaw powtórzono z dostępem localhost. Natywny Codex na izolowanej Zimie czeka na poprawkę; produkcji nie zmieniano. Cursor dodał także testy kontraktu jako dodatkowy materiał pomocniczy.
- Downstream implications: pending
- Impact and action: M-005 in-progress. M-005-TASK-002 i kolejne integracje czekają na odbiór pierwszej poprawki.
- Next action: właściciel zatwierdza R1-A i R1-B; `cc-task-spec` przygotowuje rewizję 2, po której wraca `cc-task-verify`.


## DL-050 - M-005-TASK-001 / revision 2 — approved correction

- Milestone: M-005
- Outcome: changes-required (DL-049); revised contract ready-for-cursor
- Date: 2026-12-21
- Verification evidence: findings and limitations from DL-049. No new implementation attempt verified.
- Delivery decision: owner approved R1-A and R1-B. [Revision 2](../tasks/M-005-agent-integration/M-005-TASK-001-project-registration-quality.md#revision-2-correction--opcjonalny-plan-i-zasada-kolejnych-wpisów-historii) narrows the correction to optional plan normalization and the subsequent history-entry guidance, preserving full A–B.
- Deviations: none; uncommitted revision 1 is the implementation baseline.
- Downstream implications: pending
- Impact and action: M-005 in-progress; local correction and native isolated Zima acceptance are pending before M-005-TASK-002.
- Next action: Cursor implements revision 2; Codex resumes `cc-task-verify`.


## DL-051 - M-005-TASK-001 / revision 2 — local checks

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-21
- Verification evidence: typecheck/build, 371/371 tests in 27 files; independent local HTTP/SQLite and Chrome probe 14/14. R1-A explicit null/absent/blank including cross-resume and replay, R1-B guidance in both transports, old snapshots, mixed step states, content, history, atomic rollback, expiry/refusal, panel/list, SQLite integrity and FK verified. [Result](../tasks/M-005-agent-integration/M-005-TASK-001-project-registration-quality.md#verification-result--m-005-task-001--revision-2--local-checks). Evidence `.local-data/verification/m005-task001-r2/`.
- Delivery decision: both approved corrections passed locally; no further product correction. A-2 requires native Codex registration on isolated Zima.
- Deviations: SSH to Zima disallowed by host authentication; production health 200. Separate test package prepared and copied to `/srv/DockerProjects/project-manager-registration-r2-test/` with verified SHA-256 (`82386e2b10d2875240d8034079de58910e6355c04361000323428d43c4ecc78b`), synthetic repository and test prompt ready. Production untouched.
- Downstream implications: pending
- Impact and action: M-005 in-progress, M-005-TASK-001 awaiting isolated native acceptance. M-005-TASK-002 and later client configurations await acceptance and rollout.
- Next action: owner launches the prepared isolated Zima package; Codex resumes `cc-task-verify` after `Registration R2 test ready`.


## DL-052 - M-005-TASK-001 / revision 2 — resumed Zima setup

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-22
- Verification evidence: noninteractive SSH to Zima succeeds as dedicated `agent` account. SHA-256 of the existing isolated R2 package verified on Zima. Docker socket `root:docker` denies this account; `sudo -n -l` requires a password. Test HTTPS 3102 is still unavailable. No new application test or production write.
- Delivery decision: DL-051 local evidence remains valid. Agent SSH is operational; isolated container startup requires a privileged owner action. Prepared an administrative terminal command that verifies the package in a root-controlled directory, starts only the test containers, and makes the disposable test token available to `agent` with mode 0600. Waiting for owner authentication. No change to agent privileges requested or applied.
- Deviations: intermittent SSH pre-auth connection rejection from Zima; isolated test pending.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress. A-2 remains pending; no Cursor correction.
- Next action: owner completes one-time administrative SSH/sudo for the isolated startup; Codex resumes native verification after health and token readiness.


## DL-053 - M-005-TASK-001 / revision 2 — native Zima acceptance evidence

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-22
- Verification evidence: initial test image failed to start because archive contained 168 AppleDouble `._*` metadata entries. Codex regenerated a deterministic package with 168 actual members and 0 metadata entries, exactly 10 migration files, verified checksum `3555aa9401685980605cfc53b868b9a88f0a290ea49690ad1c9bb891217a8c26` on Zima. Separate clean image and SQLite healthy on 3102; production 3100 healthy. Native Codex CLI 0.179.0 with isolated `pm_registration_r2` created Course Outline Lab R2 from real synthetic README/plan/status/three dated Git commits, correct 2/4 milestone states and next, repo link, structured current state, three individual dated entries and author. Independent append replay returned `replayed`; history remained exactly 3. Short two-sentence description was one paragraph; native separate Workshop Review Studio R2 comprehensive description probe produced four paragraphs, all four milestones open and correct link/state. Control unchanged. Chrome desktop/mobile panel on test Zima verified, screenshots and synthetic card evidence `.local-data/verification/m005-task001-r2/`. Local DL-051 371/371 tests and 14/14 scenarios remain valid.
- Delivery decision: A-2 demonstrated on native client using two representative fixtures; all requested application behaviors passed. No implementation correction. Final isolated database integrity/ledger, disposable token revocation and container shutdown awaiting owner administration.
- Deviations: initial archive packaging defect corrected by Codex (application unchanged); only isolated test containers. SSH `agent` working but unavailable for privileged Docker operations. Native CLI used runtime-only MCP config; no global configuration modified.
- Downstream implications: pending
- Impact and action: M-005 in-progress, M-005-TASK-001 pending final cleanup evidence before accepted checkpoint and production rollout. No changes to production during tests.
- Next action: owner executes `sudo sh /srv/agent-ssh-home/finish-registration-test.sh` in Zima console, then Codex independently retrieves ledger and verifies endpoint shutdown, completes acceptance and checkpoint.


## DL-054 - M-005-TASK-001 / revision 2 — final acceptance

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-22
- Verification evidence: DL-051, DL-053, 371/371 automated tests in 27 files, 14/14 independent local scenarios including both transports, R1-A/R1-B, and native Codex CLI registration with three distinct dated entries, 2/4 milestone states, plan/link/current state, separate long-description fixture with four paragraphs, replay, actual Zima panel desktop/mobile. Final independently retrieved ledger: 3 projects, 10 steps, 4 entries, 3 create commands, 4 history commands, 2 accepted/consumed create and 3 accepted/consumed write decisions; SQLite integrity OK and zero FK errors. Control unchanged. Disposable token revoked and copies removed; test 3102 no longer listening, production 3100 healthy. [Final acceptance](../tasks/M-005-agent-integration/M-005-TASK-001-project-registration-quality.md#verification-result--m-005-task-001--revision-2--final-acceptance).
- Delivery decision: full A–B and both approved corrections satisfied. M-005-TASK-001 accepted. DL-049–053 resolved.
- Deviations: initial packaging defect (AppleDouble metadata) corrected with clean isolated archive; first native fixture's concise two-sentence description followed up with a longer fixture covering four paragraphs. No product source changes after R2. Failed test instance already stopped; no production writes during acceptance. Evidence `.local-data/verification/m005-task001-r2/` ignored by Git.
- Downstream implications: applied
- Impact and action: M-005 remains in-progress. Roll out the accepted shared MCP extension on production Zima with verified backup before further client integration; M-005-TASK-002 remains planned.
- Next action: production rollout; `cc-task-spec` prepares M-005-TASK-002 for owner-only history deletion after checkpoint.


## DL-055 - M-005-TASK-006 / revision 1 — final acceptance

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-22
- Verification evidence: typecheck/build, 378/378 tests in 29 files; 13/13 independent local scenario groups, both MCP transports, all statuses and modes, real helper, exact proposal confirmation, no-op/duplicates/conflicts, tamper, rollback on step insertion and decision consumption, immutable replay, panel/list/dashboard and previous schema 010 database from baseline 91334bb with preserved fingerprints and replay effects. Native Codex CLI on isolated Zima updated one existing card from its README/plan/status, 2/4 steps and third step next; previous ID/state/history/link/control card retained, corresponding panel verified at desktop/mobile sizes. Final ledger: two projects, six steps, two history entries, two create commands, one context command, one accepted and consumed context decision, integrity OK and zero FK errors. [Result](../tasks/M-005-agent-integration/M-005-TASK-006-existing-project-context.md#verification-result--m-005-task-006--revision-1). Evidence `.local-data/verification/m005-task006-r1/`.
- Delivery decision: AC-025 A–C satisfied. M-005-TASK-006 accepted.
- Deviations: SSH key required owner unlocking; isolated Docker launch and shutdown required owner administrative access. Test used system-trusted CA, disposable credential revoked and isolated server stopped; production health HTTP 200. No production project writes.
- Downstream implications: applied
- Impact and action: M-005 remains in-progress. Roll out accepted context update on production Zima with verified backup and updated helper before M-005-TASK-002. Existing-card content can be corrected after owner-only history deletion is accepted.
- Next action: production rollout; `cc-task-spec` for M-005-TASK-002 after checkpoint.

## DL-056 - M-005-TASK-002 / revision 1

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-23
- Verification evidence: typecheck/build, 385/385 tests in 29 files, 11/12 independent HTTP/SQLite/MCP/Chrome scenario groups. Migration from 010 (`2c69b7f`), original records/snapshots/active bindings and replay after reopening SQLite preserved; both MCP transports, 12 tools, all statuses, guards, conflicts, rollback, activity projections, local retry, focus, delayed same-card responses, both themes at four widths and zero history-section axe violations verified. Cross-project delayed deletion response fails reproducibly. Evidence `.local-data/verification/m005-task002-r1/`; [result and R1-A](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#verification-result--m-005-task-002--revision-1).
- Delivery decision: R1-A requires old async history/card responses to remain scoped to their initiating project. After navigating to the source card and releasing a held deletion response, the derived card's remaining history appears in the source URL despite separate correct DB records. B.4/C not satisfied. No acceptance or checkpoint.
- Deviations: verification ran on synthetic local data; first sandboxed run could not bind loopback, full authorized rerun passed. Two initial independent-probe harness issues (MCP metadata and editor locator) corrected before final result. Native mobile Safari and isolated Zima acceptance deferred until local correction passes. No production changes.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress; production rollout and separate Claude Code/Cursor integration await correction and acceptance.
- Next action: owner approves R1-A, then `cc-task-spec` prepares revision 2 for Cursor.

## DL-057 - M-005-TASK-002 / revision 2 — approved correction

- Milestone: M-005
- Outcome: changes-required (DL-056); revised contract ready-for-cursor
- Date: 2026-12-23
- Verification evidence: findings and limitations from DL-056; no new implementation attempt verified.
- Delivery decision: owner approved R1-A. [Revision 2](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#revision-2-correction--izolacja-odpowiedzi-między-kartami-projektów) defines R2-A.1–3 for project-specific response handling during card navigation, with original A–C preserved.
- Deviations: none; uncommitted revision 1 remains the implementation baseline.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress; local correction, isolated Zima acceptance and production rollout precede M-005-TASK-003 and M-005-TASK-004.
- Next action: Cursor implements revision 2; Codex resumes `cc-task-verify`.

## DL-058 - M-005-TASK-002 / revision 2

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-23
- Verification evidence: typecheck/build, 385/385 tests in 29 files, 15/18 independent scenario groups, all 12 revision-1 groups passed. Original R1-A held deletion after source navigation fixed; A→B→A delayed success/conflict/404/401, two reordered card reads, same-card delayed merges and actual active-card 401 handling passed. Repeat 010→011 migration, snapshot/replay/restart, both MCP transports and 12-tool contract, rollback, integrity/FK, four widths/two themes and axe passed. Three stale read/field/step 401 scenarios failed, with active owner session HTTP 200. Evidence `.local-data/verification/m005-task002-r2/`; [result and R2-B](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#verification-result--m-005-task-002--revision-2).
- Delivery decision: R1-A data contamination fixed. R2-A.2 remains incomplete since the prior card's late auth failure opens login on the currently valid card even after unmount/navigation. R2-B is required within original scope. No checkpoint.
- Deviations: synthetic local data; stale 401 injected at browser delivery to exercise the exact obsolete-response contract. Native mobile Safari and isolated Zima acceptance deferred until local criteria pass. No changes to production.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress. R2-B correction, local and isolated Zima acceptance, and production rollout precede M-005-TASK-003/004.
- Next action: owner approves R2-B, then `cc-task-spec` prepares revision 3 for Cursor.

## DL-059 - M-005-TASK-002 / revision 3 — approved correction

- Milestone: M-005
- Outcome: changes-required (DL-058); revised contract ready-for-cursor
- Date: 2026-12-23
- Verification evidence: findings and limitations from DL-058; no new implementation attempt verified.
- Delivery decision: owner approved R2-B. [Revision 3](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#revision-3-correction--izolacja-spóźnionych-odpowiedzi-401) defines R3-A.1–3, completing R2-A.2 for stale card-originated 401 and legitimate current login handling. Original A–C and R2-A.1–3 preserved.
- Deviations: none; uncommitted revision 2 remains the implementation baseline.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress; local correction, isolated Zima acceptance and production rollout precede M-005-TASK-003 and M-005-TASK-004.
- Next action: Cursor implements revision 3; Codex resumes `cc-task-verify`.

## DL-060 - M-005-TASK-002 / revision 3

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-23
- Verification evidence: typecheck/build, 385/385 tests in 29 files, 30/31 main local scenario groups, all 18 previous groups passed. Current 401 login/return works for all card read/write categories, old responses after destination render ignored. Repeat 010→011 migration, snapshot/replay/restart, both MCP transports and 12-tool contract, rollback/integrity/FK, four widths/two themes and axe passed. Focused Dashboard trials: after-commit 3/3 passed, address-change-before-commit 3/3 failed; six equivalent field/step/status/history writes failed in the same window. In all failure records actual session still HTTP 200. Evidence `.local-data/verification/m005-task002-r3/`; [result and R3-B](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#verification-result--m-005-task-002--revision-3).
- Delivery decision: prior R2-B post-destination failures resolved. R3-A.1 remains incomplete in the browser route-change window before React cleanup/render; R3-B requires the existing guard to recognize that boundary synchronously. No checkpoint.
- Deviations: synthetic local data; timing explicitly controlled by intercepted obsolete 401 responses. Native mobile Safari and isolated Zima acceptance deferred until local criteria pass. Available simulator discovered; preliminary agent SSH check reset before authentication. No production changes.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress; local correction, isolated Zima acceptance and rollout precede M-005-TASK-003/004.
- Next action: owner approves R3-B; `cc-task-spec` prepares revision 4 for Cursor.

## DL-061 - M-005-TASK-002 / revision 4 — approved correction

- Milestone: M-005
- Outcome: changes-required (DL-060); revised contract ready-for-cursor
- Date: 2026-12-23
- Verification evidence: findings and limitations from DL-060; no new implementation attempt verified.
- Delivery decision: owner approved R3-B and requested more precise instructions. [Revision 4](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#revision-4-correction--synchroniczna-granica-nawigacji-przed-renderem) requires a shared synchronous actual-route check, captured opening and attempt checks, and an explicit matrix across navigation timing, all card response paths and legitimate login. All prior criteria preserved.
- Deviations: none; uncommitted revision 3 remains the implementation baseline.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress; local correction, isolated Zima acceptance and rollout precede M-005-TASK-003 and M-005-TASK-004.
- Next action: Cursor implements revision 4; Codex resumes `cc-task-verify`.

## DL-062 - M-005-TASK-002 / revision 4 — local and mobile verification

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-23
- Verification evidence: typecheck/build, 385/385 tests in 29 files, 34/34 independent HTTP/SQLite/MCP/Chrome scenario groups, all prior regressions and complete timing matrix pass. Dashboard pre-render 3/3 and post-render 3/3, six source-card writes pre-render, list boundary and active 401 genuine login/return all pass. Migration 010→011, snapshots/replay/restart, bindings, activity, both MCP transports/12 tools, rollback, integrity/FK, four widths/two themes and axe passed. Actual iPhone Safari on iOS 27.1 simulator, 11/11 assertions, 2 logical deletions, re-add and integrity OK. [Result](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#verification-result--m-005-task-002--revision-4--local-acceptance); evidence `.local-data/verification/m005-task002-r4/`.
- Delivery decision: all local and native mobile criteria including R3-B satisfied; no code correction remains. Isolated native Zima acceptance awaits SSH access. Prepared source-only package, 11 migrations, including scripts for owner administration and ledger/restart/cleanup. Package not uploaded or run.
- Deviations: first mobile synthetic harness needed a render wait and was corrected, then passed without changing application code. `zima-agent` SSH returns `Permission denied (publickey,password)` and keychain-only attempt requires passphrase. Owner explicitly asked to unlock key on Mac. No production changes.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress. Same revision 4 isolated native Zima acceptance and checkpoint precede production rollout and M-005-TASK-003/004.
- Next action: owner runs `ssh-add ~/.ssh/zima-agent_ed25519` and confirms, then Codex uploads and coordinates isolated test launch, native panel/MCP checks, restart/ledger/replay and test credential/container cleanup. No new Cursor revision.

## DL-063 - M-005-TASK-002 / revision 4 — Zima preparation resumed

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-23
- Verification evidence: SSH authentication restored after owner unlocked keys; production HTTPS health 200; test port 3102 initially closed. Uploaded isolated package and scripts to `/srv/agent-ssh-home/`, remote SHA-256 matched `56626c087396464b1a919cea7a7976ab9115d5c5466fade881e4ffd2a09c5938`. Evidence `.local-data/verification/m005-task002-r4/zima-preparation.json` and [continuation](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#verification-continuation--zima-preparation-dl-063).
- Delivery decision: DL-062 SSH blocker resolved. Startup of the dedicated isolated instance still requires owner administrator authentication. Local and mobile acceptance remain valid; no code changes.
- Deviations: one transient SSH pre-auth reset recovered; both agent and `adminkm` lack Docker socket permission and passwordless sudo. No production changes.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress pending isolated native Zima acceptance and test cleanup.
- Next action: owner executes `sudo sh /srv/agent-ssh-home/start-history-r4.sh`; Codex completes native isolated verification, restart and cleanup. No new Cursor revision.

## DL-064 - M-005-TASK-002 / revision 4 — native isolated Zima application verification

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-23
- Verification evidence: both test and production health 200; valid isolated HTTPS test and temporary token. Native browser owner deleted an owner, twice-corrected and MCP-agent entry; mobile-width fixture deletion passed. `tools/list` 12 tools, old append replay immutable and current context excludes target. Owner card/list/dashboard and control card preservation verified; actual 1440/390 rendering checked. [Result](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#verification-continuation--zima-native-acceptance-dl-064); evidence `.local-data/verification/m005-task002-r4/remote-result.json` and Zima screenshots.
- Delivery decision: isolated Zima application scenarios passed, complementing DL-062 local and mobile result. Final restart/ledger and disposal of disposable token/containers require owner admin. No Cursor correction.
- Deviations: synthetic data only, temporary Zima test credential, no production changes; owner login test session closed.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress pending final integrity and cleanup; native test still isolated on port 3102.
- Next action: owner runs `sudo sh /srv/agent-ssh-home/finish-history-r4.sh`; Codex retrieves ledger, verifies cleanup, removes local token and completes checkpoint. No new revision.

## DL-065 - M-005-TASK-002 / revision 4 — finalization test-script correction

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-23
- Verification evidence: after first owner finish run, native isolated HTTP still 200, token remained, ledger not exported. Independent three-card MCP read and immutable append replay passed again (`remote-post-restart.json`). Codex script's unchecked `JSON.parse` on empty logout 204 corrected. Matching standalone SQLite/HTTP harness `finish-harness.mjs` passed four replays, integrity/FK and real logout 204; uploaded v2 script with matching SHA-256. [Continuation](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#verification-continuation--finalization-script-correction-dl-065).
- Delivery decision: administrative test harness correction only. Application scenarios all passed; final native ledger and cleanup still pending owner admin. No Cursor revision.
- Deviations: script v1 did not handle successful empty 204; v2 validated locally before upload. Production healthy and untouched.
- Downstream implications: pending
- Impact and action: M-005 remains in-progress pending final test cleanup and acceptance checkpoint.
- Next action: owner runs `sudo sh /srv/agent-ssh-home/finish-history-r4-v2.sh`; Codex retrieves ledger, verifies token/container cleanup and accepts same revision 4.

## DL-066 - M-005-TASK-002 / revision 4 — final acceptance

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-24
- Verification evidence: DL-062 local 385/385 automated tests in 29 files, typecheck/build, 34/34 independent scenarios, R4-A timing matrix, both MCP transports and 12 tools, 010→011 migration, rollback, replay, four widths/two themes, accessibility and native mobile Safari 11/11. DL-064–065 isolated Zima HTTPS panel and MCP, three test-card deletions plus one mobile-width card deletion, lists/dashboard/read/replay and control preservation. Final independently retrieved ledger: schema 011, 3 cards, 7 retained history entries, 2 corrections, 4 logical deletions and 4 delete commands, all 4 replays after restart, expected remaining histories and unchanged control, integrity `ok`, zero foreign-key errors. Test owner logout 204, test token revoked and copies removed, port 3102 stopped, production 3100 HTTP 200. Evidence `.local-data/verification/m005-task002-r4/native-ledger.json`; [final result](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md#verification-result--m-005-task-002--revision-4--final-acceptance).
- Delivery decision: all A–C and R2-A/R3-A/R4-A criteria satisfied. M-005-TASK-002 accepted. DL-056–065 resolved. No further Cursor correction.
- Deviations: owner unlocked SSH and performed isolated Docker administration; Codex corrected the acceptance-only finalization script for empty 204, validated and reran it successfully. Production data and service untouched during acceptance.
- Downstream implications: applied
- Impact and action: M-005 remains in-progress. Deploy accepted owner history deletion to production Zima with verified pre-migration snapshot, migration 011 and post-update snapshot before M-005-TASK-003/004. The owner may correct the real project history after rollout.
- Next action: accepted checkpoint on dev; production rollout with owner, then `cc-task-spec` for M-005-TASK-003.

## DL-067 - M-005-TASK-007 / revision 1

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-26
- Verification evidence: npm run typecheck and npm run build passed. npm test with loopback after Codex regression updates: 388/392 passed. [Verification record](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#verification-result--m-005-task-007--revision-1). Full runtime, client, visual and isolated Zima checks pending.
- Delivery decision: R1-A reject a supplied whitespace-only historyUnavailableReason even alongside entries (create-request.ts:492). R1-B supply actionable next for missing_history (create.ts:418). R1-C preserve absence of historyEntryIds in legacy replay snapshots (repository.ts:520–566). R1-D remove the claim that card creation is autonomous in bound active/planned projects (server.ts:510). Reproduce with npm test in create.test.ts and guidance.test.ts.
- Deviations: no separate Cursor report. Required migration list extended by 012 in src/db/migrations.ts. Initial loopback restriction resolved for test run.
- Downstream implications: pending
- Impact and action: M-005 in-progress. Client acceptance 003/004 awaits corrected registration and verification. Keep original scope, Codex owns test updates and repeat verification.
- Next action: owner approval for R1-A–D, then cc-task-spec for revision 2.

## DL-068 - M-005-TASK-007 / revision 2

- Milestone: M-005
- Outcome: ready-for-cursor
- Date: 2026-12-26
- Verification evidence: owner approved DL-067 R1-A–D. Checked working sources and four existing regression assertions against [revision 2](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#revision-2--poprawki-po-dl-067).
- Delivery decision: restrict corrections to explicit blank reason, missing_history next, legacy snapshot shape and creation consent guidance. Original A–E remain applicable.
- Deviations: none.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 depend on accepted TASK-007 and rollout. Codex owns regression and remaining runtime evidence.
- Next action: Cursor implements revision 2, then Codex runs cc-task-verify.

## DL-069 - M-005-TASK-007 / revision 2

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-26
- Verification evidence: [R2 review](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#verification-result--m-005-task-007--revision-2). Typecheck, build, 23/23 targeted tests and initial 392/392 npm test with loopback passed. Extended npm test 396/399. Four proposal reorder checks passed. Native, visual, isolated Zima and full A–E evidence incomplete.
- Delivery decision: R1-A–D resolved. R2-A reject U+0000 anywhere in create and group history text before forms (create-request.ts and history-request.ts). Both parsers accepted it, group confirmation failed SQLite CHECK with zero entries. R2-B distinguish Warsaw 02:30 +02 and +01 on 2024-10-27 in both MCP forms (event-date.ts, create-tools.ts, write-tools.ts). Identical messages for distinct instants require visible UTC offset and full time precision. Repeat create.test.ts and write.test.ts plus full plan.
- Deviations: no separate Cursor report. Codex added tests. Local HTTP restriction resolved for Vitest.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 wait for TASK-007 acceptance and rollout. No production changes.
- Next action: owner approval for R2-A/B in original A–E scope before cc-task-spec revision 3.

## DL-070 - M-005-TASK-007 / revision 3

- Milestone: M-005
- Outcome: ready-for-cursor
- Date: 2026-12-26
- Verification evidence: owner approved DL-069 R2-A/B. Checked both history readers and both MCP form consumers of formatOwnerDateTime against [revision 3](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#revision-3--poprawki-po-dl-069).
- Delivery decision: restrict corrections to early NUL rejection and distinct Warsaw event times with offset and precision. Preserve R1-A–D and A–E.
- Deviations: none.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 await TASK-007 acceptance and rollout. Codex retains the complete verification plan.
- Next action: Cursor implementation and handoff, then cc-task-verify revision 3.

## DL-071 - M-005-TASK-007 / revision 3

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-26
- Verification evidence: [Revision 3 review](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#verification-result--m-005-task-007--revision-3). R1 and DL-069 regressions passed, 69/69 targeted and 2/2 new handler probes (NUL positions, DST, precision, 16384/16385 UTF-8). Typecheck, build and diff check passed. npm test with loopback 401/402. Full A–E runtime, visual, native and isolated Zima evidence pending.
- Delivery decision: R3-A src/projects/event-date.ts:246 renders 1969-12-31T23:59:59.999Z as 00:59:59.0-1 in Warsaw. Preserve .999 and correct pre-epoch fractions in both forms. R3-B src/projects/history-request.ts:100 extends NUL rejection to single append and correction, changing validation frozen by R2-A. Retain the former single-entry rules and restrict new validation to initial and group entries. Repeat create.test.ts, write.test.ts and compare individual commands with HEAD.
- Deviations: no separate Cursor report or isolated R2 commit. Codex added regression coverage. No release or checkpoint.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 depend on accepted TASK-007 and rollout. Codex owns remaining acceptance evidence.
- Next action: owner approval for R3-A/B before cc-task-spec revision 4.

## DL-072 - M-005-TASK-007 / revision 4

- Milestone: M-005
- Outcome: ready-for-cursor
- Date: 2026-12-26
- Verification evidence: owner approved DL-071 R3-A/B in the proposed scope. Checked formatOwnerDateTime and readHistoryText callers against [revision 4](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#revision-4--poprawki-po-dl-071).
- Delivery decision: restrict work to event-date.ts and history-request.ts. Preserve pre-epoch fractions and original single-entry validation while retaining NUL rejection in both lists.
- Deviations: none.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 await TASK-007 acceptance and rollout. Codex retains full A–E verification.
- Next action: Cursor implementation and handoff, then cc-task-verify revision 4.

## DL-073 - M-005-TASK-007 / revision 4

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-26
- Verification evidence: [Revision 4 review](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#verification-result--m-005-task-007--revision-4). Typecheck, build and diff check passed. 72/72 targeted, 18/18 baseline command comparisons, both forms across epoch, DST, NUL and byte limits passed. npm test 402/402 before extra capability coverage, 402/403 afterwards. Synthetic 011→012 restore, HTTP/MCP, rollback, concurrent acceptance, replay after deletion and Chrome history checks passed. Full VR, native client, phone, restart and isolated Zima evidence pending.
- Delivery decision: R3-A/B resolved. R4-A (E) src/mcp/server.ts:508 unconditionally advertises get_context_challenge and read_project_context in initialize even though connect() lists only search_projects and read_project_card. Gate that guidance on actual context tool availability. Keep it in the 4- and 13-tool variants. Reproduce with node_modules/.bin/vitest run src/mcp/server.test.ts (16/17), then repeat guidance, full suite and remaining A–E plan.
- Deviations: no separate Cursor report. Pre-existing guidance issue within original E, outside narrow revision 4 source allowance. Codex added coverage. No release or checkpoint.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 await TASK-007 acceptance and rollout. Codex owns remaining checks with owner-provided sessions, phone and isolated Zima.
- Next action: owner approval for R4-A before cc-task-spec revision 5.

## DL-074 - M-005-TASK-007 / revision 5

- Milestone: M-005
- Outcome: ready-for-cursor
- Date: 2026-12-26
- Verification evidence: owner approved DL-073 R4-A. Checked the unconditional initialize instruction and the context registration guard in src/mcp/server.ts against [revision 5](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#revision-5--poprawka-po-dl-073).
- Delivery decision: restrict work to matching context guidance to registered tools in server.ts. Preserve the 2/4/13 tool lists, existing authorization and A–E.
- Deviations: none.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 await acceptance and rollout of TASK-007. Codex retains the complete verification plan, including outstanding DL-073 evidence.
- Next action: Cursor implementation and handoff, then cc-task-verify revision 5.

## DL-075 - M-005-TASK-007 / revision 5

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-26
- Verification evidence: [Revision 5 review](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#verification-result--m-005-task-007--revision-5). R4-A passed. node_modules/.bin/vitest run src/mcp/server.test.ts src/mcp/guidance.test.ts 23/23 with 2/4/13 tools and four partial registries. Full instructions 3703/4096, prefix 512. npm run typecheck, npm run build, git diff --check and npm test with loopback passed (411/411 in 29 files). Local .local-data/verification/m005-task007-r5/ matrix.mjs and visual.mjs: true 011 ongoing replay, migrated backup, fresh schema tests, both protocols, controlled rollback, retry in new process, token swap, expiry, concurrent confirmation, keyboard correction/deletion and eight Chrome viewport/theme runs with zero axe violations. See task for exact scope and limits.
- Delivery decision: local R4-A passed. Task completion still requires phone Safari, default native Codex and Claude Code forms, visual reference comparison and isolated Zima HTTPS snapshot/restart proof. No code change requested.
- Deviations: no separate Cursor report or R4 commit. Prior task working tree identified using DL-073/074. Codex added regression coverage. No checkpoint, rollout or production writes.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 depend on accepted TASK-007 and rollout. Owner supplies interactive decisions, phone and isolated test administration. Codex owns test setup, fixtures, visual and remaining runtime verification.
- Next action: arrange the owner-assisted window after local checks, then resume cc-task-verify on revision 5.

## DL-076 - M-005-TASK-007 / revision 5 — native sessions

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-26
- Verification evidence: [Native trials](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#verification-continuation--revision-5-native-clients-dl-076). Local .local-data/verification/m005-task007-r5/native-{codex,claude}-{card,limit}.json: four accepted and consumed decisions, one per proposal. Each client stored 3 initial and 6 grouped entries. Claude resumed the call with requestState. Separate synthetic databases, calibrated 16384-byte group fixture.
- Delivery decision: server evidence for one decision and complete writes obtained. Last item visibility and actual UI prompt count await owner confirmation.
- Deviations: synthetic list expanded by local fixture before MCP processing. No native screen capture or production access.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 await TASK-007 acceptance and rollout. DL-075 environment checks remain open.
- Next action: owner confirms visible list endings and decision count, then phone Safari and isolated Zima with Codex.

## DL-077 - M-005-TASK-007 / revision 5 — Zima and visual references

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-26
- Verification evidence: [Zima and visual references](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#verification-continuation--revision-5-zima-and-visual-references-dl-077). HTTPS start, restart and restore passed with matching SQL reports. Compared desktop and phone history against VR-005/006.
- Delivery decision: isolated Zima trial passed.
- Deviations: adjusted file permissions in the verification image after initial startup failure.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-003 and TASK-004 await acceptance and rollout.
- Next action: owner confirmed both end markers in both clients. Owner confirmed one decision per operation in both clients. Phone Safari light history reviewed on both screenshots. Dark history pending.

## DL-078 - M-005-TASK-007 / revision 5 — acceptance

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-26
- Verification evidence: [Safari and acceptance](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md#verification-outcome--revision-5-safari-and-acceptance-dl-078). IMG_7209.png completes phone review in both themes. DL-075–077 cover automated checks, native decisions and isolated restore.
- Delivery decision: accepted revision 5.
- Deviations: phone review used static HTML. Interactive coverage in Chrome.
- Downstream implications: deployment required
- Impact and action: M-005 in-progress. Target MCP trials require migration 012 and updated server.
- Next action: cc-task-spec M-005-TASK-003.

## DL-079 - M-005-TASK-007 / production rollout

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-26
- Verification evidence: [Zima production](zima-production.md#m-005-task-007--produkcja-2026-12-26). Both migration checks preserved 21 tables of original data. Post-update backup passed. Existing credential read a project and discovered 13 tools.
- Delivery decision: production 220fff3 active with schema 012 and matching local helper.
- Deviations: none
- Downstream implications: client verification
- Impact and action: M-005 in-progress. Owner updates existing Claude client.
- Next action: cc-task-spec M-005-TASK-003.

## DL-080 - M-005-TASK-003 / owner acceptance

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-26
- Verification evidence: Owner confirmed Claude Code was updated, connected to the [production MCP](zima-production.md) and tried several operations. Owner explicitly closed the task.
- Delivery decision: accept existing Claude Code setup by owner decision.
- Deviations: no separate implementation contract. Individual production operations were unspecified. DL-079 used a separate client credential.
- Downstream implications: M-005 in-progress
- Impact and action: Claude Code prerequisite for M-005-TASK-005 satisfied. Cursor and final acceptance remain.
- Next action: cc-task-spec M-005-TASK-004.

## DL-081 - M-005-TASK-004 / optional Cursor MCP integration

- Milestone: M-005
- Outcome: deferred
- Date: 2026-12-26
- Verification evidence: Owner uses Codex and Claude Code for project work and assigns coding to Cursor.
- Delivery decision: keep Cursor MCP as a future option outside milestone completion and release criteria.
- Deviations: M-005-TASK-005 now depends only on M-005-TASK-003. Cursor retains its coding role.
- Downstream implications: scope change
- Impact and action: M-005 in-progress. AC-014 remains required.
- Next action: review the autonomous write proposal before specifying M-005-TASK-005.

## DL-082 - M-005-TASK-005 / owner closure of real-project checks

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-27
- Verification evidence: Owner reported editing an entry on a real project and explicitly closed current trials.
- Delivery decision: accept the limited trial for the deployed version by owner decision.
- Deviations: no separate contract. Directory binding, fresh-session lookup, Flow-003 and autonomous progress across sessions were not independently demonstrated by the reported edit.
- Downstream implications: scope change
- Impact and action: M-005 in-progress. [Updated requirements](../mcp-autonomous-writes.md) move the new write path and restart checks to M-005-TASK-008. Existing production rules remain in force until rollout.
- Next action: reconcile AC-014, AC-022–024 and ADR-004 with the owner decisions before task specification.

## DL-083 - M-005-TASK-008 / revision 1

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-27
- Verification evidence: [Task history](../tasks/M-005-agent-integration/M-005-TASK-008-project-change-log.md#verification-result--m-005-task-008--revision-1). `npm run typecheck`, `npm run build`, `npm test` (416/416 including five Codex regressions in src/projects/change-log.test.ts), `git diff --check` and artifact validation passed. Initial sandbox listen EPERM on localhost was resolved by running the suite with loopback access. Synthetic, local checks after build in ignored .local-data/verification/m005-task008-r1/: `node http.mjs`, `node clock.mjs` and Vitest in that directory for bound.test.ts. Compared 22 pre-existing tables, checked two panel sessions and two MCP clients, 13 tools, no secrets in sampled rows, fault injection, idempotency, exact expiry and timer cleanup. Daily timer exercised with controlled clock and callback. No UI change.
- Delivery decision: accept transactional technical change logging and daily retention of 30 days in active SQLite. DL-082 scope split applied in the Task Delivery Register. No expansion of MCP permissions.
- Deviations: no separate Cursor report. Isolated Zima rehearsal remains a pre-production requirement.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-009 may use retained name changes. Ask the owner when evidence is unavailable or expired. Codex and owner must rehearse backup, restore, migration 012 → 013 and restart on isolated Zima before production. Current production remains at 012.
- Next action: `cc-task-spec M-005-TASK-009`.

## DL-084 - M-005-TASK-009 / revision 1

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-27
- Verification evidence: [Revision 1 findings and reproduction](../tasks/M-005-agent-integration/M-005-TASK-009-project-identity.md#verification-result--m-005-task-009--revision-1). Source review, typecheck, build, diff checks. Initial 411/416, five old binding fixtures. After Codex fixture updates and regressions 422/422. Separate localhost HTTP, SQLite, Chrome and Vitest probes exposed 13 failing assertions in the additional suite. The 422 tests alone do not prove identity safety.
- Delivery decision: R1-A (A/D) suppress URLs opening another card for literal %2F and publish working links for reversible reserved IDs. R1-B (C) reject raw ambiguous paths and hosts before URL normalization to avoid a different repository hit. R1-C (B/C/E) return invalid_input for malformed arguments through both protocols. R1-D (D5/8) preserve marker changes throughout approval and refuse rebind without the previous registered marker. R1-E (D1) refuse malformed marker URLs before parsing collapses extra segments or removes controls and empty delimiters. R1-F (D7/E) give explicit format-2 keys and read-back instructions, stop on a second rename.
- Deviations: no separate Cursor report. Only Codex changed test files during review. No UI source, deployment or write-policy change. Full 16 KiB matrix and all helper lifecycle cases remain to be verified after correction.
- Downstream implications: pending
- Impact and action: M-005 in-progress. Project identity is unreliable for M-005-TASK-010. Codex must recheck the complete contract after corrections. DL-083 isolated rehearsal remains required before production.
- Next action: owner approval for R1-A–F, then `cc-task-spec M-005-TASK-009` revision 2. No checkpoint for revision 1.

## DL-085 - M-005-TASK-009 / revision 2

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-27
- Verification evidence: [Revision 2 findings and reproduction](../tasks/M-005-agent-integration/M-005-TASK-009-project-identity.md#verification-result--m-005-task-009--revision-2). npm run typecheck, npm run build, npm test 422/422. Isolated SQLite, HTTP MCP and Chrome probes. Additional Vitest suite 35/36, same-ID overwrite reproduced. Direct parser and file proof probes recorded in task history.
- Delivery decision: R2-A refuse newly appeared same-ID files and compare original raw bytes. R2-B reject empty repository segments and malformed SCP hosts before matching. R2-C reject invalid HTTPS authorities in marker URLs.
- Deviations: No separate Cursor report. Codex ran extra probes locally. Full helper lifecycle, payload matrix and native clients remain outside this evidence.
- Downstream implications: pending
- Impact and action: M-005 in-progress. M-005-TASK-010 depends on accepted identity handling. DL-083 isolated rehearsal remains required before production.
- Next action: owner approval for R2-A–C, then `cc-task-spec M-005-TASK-009` revision 3. No checkpoint for revision 2.

## DL-086 - M-005-TASK-009 / revision 3

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-27
- Verification evidence: [Revision 3 findings and reproduction](../tasks/M-005-agent-integration/M-005-TASK-009-project-identity.md#verification-result--m-005-task-009--revision-3). Build, typecheck and diff checks passed. npm test with loopback 422/423. Independent Vitest 36/37. SQLite, MCP HTTP and Chrome probes.
- Delivery decision: R3-A preserve the initial marker proof through the final comparison. A format 1 file created during the registry read was overwritten with format 2. R3-B preserve non-default port 443 on SSH and HTTP repository addresses. search_projects returned invalid_input for both.
- Deviations: No separate Cursor report. Codex adjusted the repair fixture and added a failing regression. Initial sandbox HTTP timeouts resolved with loopback access. Full restart and payload matrix remain open.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-010 waits for accepted TASK-009. DL-083 remains applicable before production.
- Next action: owner approval for R3-A and R3-B, then `cc-task-spec M-005-TASK-009` revision 4.

## DL-087 - M-005-TASK-009 / revision 4

- Milestone: M-005
- Outcome: changes-required
- Date: 2026-12-27
- Verification evidence: [Revision 4 findings and reproduction](../tasks/M-005-agent-integration/M-005-TASK-009-project-identity.md#verification-result--m-005-task-009--revision-4). Build and typecheck passed. npm test 423/423 before the new regression and 423/424 afterwards. Extra Vitest 39/39. Synthetic SQLite, MCP HTTP and Chrome.
- Delivery decision: R3-A passed both late file arrivals, edits, removal and retry. R4-A preserve the original repository key through search_projects. SSH and HTTP on 443 returned default HTTPS cards because the published URL was parsed again. Keep the 443 response and isolate matches from default HTTPS and port 444.
- Deviations: No separate Cursor report. Codex added a failing MCP regression in src/mcp/server.test.ts. Complete payload matrix remains open.
- Downstream implications: pending
- Impact and action: M-005 in-progress. Incorrect project candidates prevent acceptance of TASK-009 and hold TASK-010. DL-083 remains applicable before production.
- Next action: owner approval for R4-A, then `cc-task-spec M-005-TASK-009` revision 5. No checkpoint for revision 4.

## DL-088 - M-005-TASK-009 / revision 5

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-27
- Verification evidence: [Task history and reproduction](../tasks/M-005-agent-integration/M-005-TASK-009-project-identity.md#verification-result--m-005-task-009--revision-5). npm run build, npm run typecheck, npm test 425/425, git diff --check and artifact validation. SQLite 012 → 013, both MCP transports, Chrome panel, independent helper processes and 114 local checks including repeats. Both forms measured at 16383/16384/16385 UTF-8 bytes.
- Delivery decision: accept A–E. R4-A passed all 14 HTTP lookups. SSH and HTTP on 443 match A and B only and return zero with only C present. The original key survives lookup. Marker proof survives helper restart. DL-084 through DL-087 resolved.
- Deviations: no separate Cursor report. Codex added a lone-card regression. Local synthetic credentials and simulated helper approvals. No native client or production rollout in this task.
- Downstream implications: pending
- Impact and action: M-005 in-progress. TASK-010 may use the identity contract. Require owner clarification on ambiguous evidence. Codex and owner retain the DL-083 isolated Zima rehearsal before production. Optional Cursor onboarding stays separate under DL-081.
- Next action: `cc-task-spec M-005-TASK-010` after the accepted task checkpoint.

## DL-089 - M-005-TASK-010 / revision 1

- Milestone: M-005
- Outcome: blocked
- Date: 2026-12-27
- Verification evidence: [Task history](../tasks/M-005-agent-integration/M-005-TASK-010-direct-writes.md#verification-result--m-005-task-010--revision-1). 436/436 and HTTP passed locally. SSH authentication failed.
- Delivery decision: pending DL-083, deployment and T10-7.
- Deviations: Claude Code implemented revision 1.
- Downstream implications: pending
- Impact and action: require migration 013 at startup in a separate TASK-008 correction. M-005 in-progress.
- Next action: owner and Codex to rehearse the release candidate on isolated Zima.

## DL-090 - M-005-TASK-010 / revision 1

- Milestone: M-005
- Outcome: accepted
- Date: 2026-12-27
- Verification evidence: [Task history](../tasks/M-005-agent-integration/M-005-TASK-010-direct-writes.md). 437/437 tests, typecheck, build, HTTP, isolated Zima restore, schema 013, rollout and production backup passed. Both clients wrote after Mac restart. Codex paused on conflicting IDs and wrote once after clarification.
- Delivery decision: accept revision 1 including 0a42c28. DL-089 resolved.
- Deviations: Claude Code implementation, Codex startup checks and MCP guidance correction.
- Downstream implications: none
- Impact and action: M-005 complete. All nine required tasks accepted including Claude Code (DL-080) and real project (DL-082). Cursor remains optional under DL-081. M-006 and M-007 already delivered.
- Next action: owner selects follow-up scope.

## DL-091 - M-008-TASK-001 / revision 1

- Milestone: M-008
- Outcome: blocked
- Date: 2026-12-27
- Verification evidence: [Task history](../tasks/M-008-card-quality/M-008-TASK-001-card-content.md). T1-1–T1-9 passed locally, 452 tests, build, typecheck, HTTP and manual step reorder probe.
- Delivery decision: pending T1-10.
- Deviations: repository label guidance also on change_project_link.
- Downstream implications: M-008-TASK-002 awaits acceptance.
- Impact and action: M-008 remains in progress.
- Next action: owner rollout on Zima after backup and T1-10 in fresh Codex and Claude Code sessions.

## DL-092 - M-008-TASK-002 / revision 2

- Milestone: M-008
- Outcome: accepted
- Date: 2026-12-27
- Verification evidence: [Task history](../tasks/M-008-card-quality/M-008-TASK-002-card-layout-technologies.md). 474 tests, typecheck, build, Chromium and Axe sample.
- Delivery decision: owner accepted on 2026-12-31.
- Deviations: temporary SQLite only.
- Downstream implications: T1-10 remains open with T2-15.
- Impact and action: M-008 remains in progress.
- Next action: Codex completes panel and isolated client checks. Owner supplies previous image ID and verified copy for T2-16 before rollout.

### DL-092 visual follow-up

VR-010/011 layout passed in Chromium (120 pairs, both themes, five widths). Owner waived further keyboard checks. See task history for differences. Conflict actions, HTTP, isolated MCP clients and rollback rehearsal remain open before rollout.

### DL-092 — 2026-12-31

Local T2-5 and T2-8 passed on 4dede61. Full regression 474/474. See task history for reproduction. Blocked pending isolated client sessions and rollback rehearsal with verified production backup and exact image ID. SSH access required.

### DL-092 — T2-16, 2026-12-31

Owner reported PASS for candidate 4dede61 on Zima backup pm-20261231T144434Z.sqlite. Migration 013 → 014, old-image edits, return to candidate, integrity and readback passed. Image IDs recorded in zima-production.md. Production still runs 5ba5a33. T2-15 is the remaining pre-rollout check.

### DL-092 — T2-15 and T1-10, 2026-12-31

Five scenarios passed in both clients on separate local databases. Each preserved seven completed milestones, added monthly statistics, kept the owner's eighth step outside the plan and retained the V1 date 2026-12-20 when reporting progress on 2026-12-31. Codex supplied Python 3 and SQLite, Claude Code supplied Python and SQLite. Codex included a major version despite the naming guidance. T2-17–19 pending production activation and readback.

### DL-092 — T2-17, 2026-12-31

4dede61 activated on Zima. Owner reported successful activation, verified post-deployment backup and active timer. Independent HTTPS checks confirmed the tested JS and CSS, health, anonymous access checks, 13 live tools with both technologies inputs and successful project card read. T2-17 passed. Pending T2-18 in refreshed clients with owner form and T2-19 desktop and phone review.

### DL-092 — T2-18 and T2-19, 2026-12-31

The owner closed both checks and accepted M-008-TASK-002 on Zima (28cc4a1). Codex read project 00000000-0000-4000-8000-000000000000 by ID via MCP and received TypeScript, React, Node.js, Express, SQLite, MCP, Vite, Vitest and Docker in that order. The owner closed the form and Claude Code comparison for T2-18 and the desktop and phone review for T2-19 by decision. Separate results for those checks were not reported.

### 2027-01-01 — M-008-TASK-003, M-009-TASK-001 and M-009-TASK-002

496 tests passed, typecheck and build passed. Chrome checked 112 dashboard/list views and board flows in both themes. [Zima](zima-production.md) rehearsal and activation passed (T1-11, T3-11, T2-11). The owner accepted the dashboard, project list and task board together (T3-12, T2-12). Feedback was collective, without separate device results.
