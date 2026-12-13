---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-002
task_ref: M-001-TASK-002
revision: 2
milestone: M-001
created: 2026-12-12
updated: 2026-12-13
sources:
  - docs/project/implementation-plan.md
  - docs/project/technical-architecture.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
  - docs/project/delivery-log.md
  - src/server.ts
  - src/app.ts
  - src/config.ts
  - src/db/database.ts
  - src/mcp-probe/guard.ts
  - package.json
  - https://ts.sdk.modelcontextprotocol.io/v2/servers/input-required
  - https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients
  - https://learn.chatgpt.com/docs/app-server
related:
  - docs/project/implementation-plan.md
  - docs/tasks/M-001-local-foundation/M-001-TASK-001-local-start-sqlite-migration.md
depends_on:
  - M-001-TASK-001
tags:
  - mcp
  - codex
  - local
---

# M-001-TASK-002 - Lokalna próba potwierdzenia MCP w Codexie

## Objective

Umożliwić właścicielowi w aplikacji Codex na Macu zaakceptowanie lub odrzucenie zapisu syntetycznego znacznika w rzeczywistym dialogu MCP. Zgodę widać jako dokładnie jeden rekord w osobnej SQLite, a po odmowie lub braku obsługi formularza baza próby pozostaje bez zmian.

## Revision 2 Correction

- Właściciel zatwierdził korektę z [DL-003](../../project/delivery-log.md#dl-003---m-001-task-002--revision-1) 2026-12-13. Punktem wyjścia jest istniejąca implementacja rewizji 1 w katalogu roboczym na `dev`. Zakres zmian w tej rewizji obejmuje wyłącznie `src/mcp-probe/guard.ts` i doprecyzowuje kryterium A.
- Przy porcie innym niż `80` dopuść `Host` z `127.0.0.1` albo `localhost` oraz dokładnym portem procesu. Dopuść brak `Origin` lub pojedynczy `Origin` `http://` z jedną z tych nazw i tym samym portem. Przy porcie `80` dopuść te same nazwy w `Host` i `Origin` zarówno bez portu, jak i z jawnym `:80`.
- Zwracaj `403` przed obsługą SDK dla obcego hosta, niewłaściwego portu, obcego schematu oraz `Origin` zawierającego ścieżkę, końcowy `/`, zapytanie, fragment, dane logowania lub listę originów. `Origin: null` również zwraca `403`. Każde dopuszczone żądanie nadal wymaga prawidłowego tokenu Bearer. Obowiązują bieżący kontrakt MCP i izolacja SQLite opisane poniżej.
- Cursor może uruchomić `npm run typecheck` i `npm run build`. W raporcie dla Codex wskaż reguły `Host` i `Origin` oraz wynik obu sprawdzeń.
- Po przekazaniu Codex sprawdzi żądania HTTP dla zwykłego portu, w tym brak nagłówka i poprawny `Origin`, oba błędne nagłówki z DL-003, pozostałe nieprawidłowe przypadki i odrzucenie bez tokenu. Formy portu `80` sprawdzi bezpośrednio na funkcji ochronnej, bez uruchamiania serwera na tym porcie. Kryteria B–D i plan weryfikacji poniżej obowiązują przy odbiorze. DL-003 zawiera wyniki pierwszej próby do porównania.

## Scope

- Osobny proces uruchamiany na żądanie z jednym endpointem Streamable HTTP i jednym narzędziem testowym.
- Formularz MCP dla konkretnej operacji, testowe uwierzytelnienie i pojedynczy zapis w jednorazowej bazie.
- Poza zakresem są operacje na projektach, panel, powiązania katalogów, zarządzanie poświadczeniami, konfiguracja Claude Code lub Cursor jako klientów MCP i przeniesienie na Zimę.

## Completion Boundary And Dependencies

- Kontrakt obejmuje uruchomienie próby i dowód zgody, odmowy oraz odmowy zapisu bez obsługi formularza. Wynik zamyka tę próbę wykonalności. Pełny odbiór AC-014 oraz Flow-003 należy do późniejszej próby z aplikacją i danymi projektu.
- M-001-TASK-001 jest zaakceptowane. Właściwe narzędzia MCP, powiązania i autoryzacja domenowa należą do M-004. Próba kompatybilności kolejnych klientów i Zima zachowują kolejność z planu.
- Dozwolone obszary to `src/` i `package.json` z `package-lock.json`. Korzystaj z istniejących elementów startu, Express i SQLite, jeśli pasują do osobnego procesu próby. Przypnij tylko potrzebne zależności oficjalnego MCP TypeScript SDK v2 i jego wymagane zależności bezpośrednie. Zachowaj runtime z TASK-001.
- Poza zakresem zmian są migracje produktowe, istniejące testy, pliki konfiguracyjne agentów, pliki workflow i dokumentacja projektu.

## Context And Source Of Truth

- [Plan M-001](../../project/implementation-plan.md#m-001---lokalny-fundament-i-próba-potwierdzeń-w-codexie) określa zakres próby i warunek uruchomienia chronionych operacji. [Wynik TASK-001](../../project/delivery-log.md#dl-002---m-001-task-001--revision-2) potwierdza lokalny fundament i izolację baz.
- [Architektura integracji](../../project/technical-architecture.md#api-contracts-and-integration-boundaries) i [reguły potwierdzania](../../project/technical-architecture.md#authentication-authorization-and-security) określają transport, zaufany host, kontrolę dostępu oraz powiązanie zgody z operacją. Tabele testów i klientów w tym samym dokumencie wyznaczają odbiór przez Codex, z aplikacją desktopową jako domyślną powierzchnią.
- [Specyfikacja funkcjonalna](../../project/functional-spec.md) zawiera AC-014, AC-020 i AC-021. [S-004](../../project/screen-spec.md#s-004---interakcja-przez-mcp) umieszcza potwierdzenie w aplikacji agenta.
- Dokumentacja opisuje formularze i ścieżkę zgodności SDK oraz interfejs App Server. Działanie konkretnej kompilacji desktopowej pozostaje przedmiotem próby. [Express](https://ts.sdk.modelcontextprotocol.io/v2/serving/express), [MCP `input_required`](https://ts.sdk.modelcontextprotocol.io/v2/servers/input-required), [obsługa starszych klientów](https://ts.sdk.modelcontextprotocol.io/v2/serving/legacy-clients), [Codex App Server](https://learn.chatgpt.com/docs/app-server#mcp-server-elicitation-requests).

## Preconditions And Current State

- `dev` zawiera punkt kontrolny `504abee` z lokalnym serwerem Express, `/healthz`, loopbackiem oraz migracją `001`. `src/server.ts`, `src/app.ts`, `src/config.ts` i `src/db/database.ts` opisują aktualny start i dostęp do SQLite. Środowisko bazowe to macOS, Node `26.8.1` i npm `11.19.0`.
- W publicznym rejestrze npm potwierdzono publikację `@modelcontextprotocol/server@2.5.0` oraz zgodność deklarowanych zależności adapterów `@modelcontextprotocol/node@2.1.2` i `@modelcontextprotocol/express@2.0.2` z tym serwerem. Cursor dobiera potrzebne adaptery i zapisuje rozstrzygnięte wersje w lockfile.
- Cursor ma dostęp do źródeł i instalacji zależności. Przed weryfikacją Codex przygotuje wolny port lokalny, testowy token, lokalną sesję w aplikacji desktopowej i klienta kontrolnego bez obsługi formularzy. Właściciel wykona akcje w dialogu podczas odbioru.

## Temporary Arrangements

- `npm run start:mcp-probe` po `npm run build` uruchamia próbę na `127.0.0.1`, na porcie skonfigurowanym przez `PM_PORT`. Codex nadaje procesowi jednorazowy sekret przez `PM_MCP_PROBE_TOKEN` i konfiguruje nim tymczasowe podłączenie klienta. Zatrzymanie procesu wyłącza endpoint. Kolejny przebieg korzysta z nowego tokenu i bazy.
- Proces próby tworzy nowy prywatny katalog tymczasowy systemu i w nim bazę z własną tabelą znaczników. Wypisuje jej ścieżkę na potrzeby niezależnego odczytu przez Codex. Codex usuwa pliki i konfigurację podłączenia po zebraniu dowodów. Codex uzgodni usunięcie kodu próby w M-004 po zastąpieniu jej właściwym mechanizmem i ponownej weryfikacji. Próba jest wyłącznie lokalna na Macu.

## Required Implementation Behavior

1. Zwykłe `npm start` zachowuje działanie TASK-001, w tym start po migracji i `/healthz`. `POST /mcp` jest dostępne wyłącznie w procesie próby. Proces próby ignoruje `PM_DB_PATH`, także jeśli wskazuje istniejącą bazę aplikacji, i jako jedyny plik danych SQLite otwiera swoją nową bazę. Schemat próby przygotowuje przed nasłuchem. Przy braku tokenu lub błędzie konfiguracji proces kończy się przed nasłuchem.
2. Wszystkie żądania do `/mcp`, od negocjacji po wywołania i odpowiedzi na formularz, przechodzą kontrolę `Host`, `Origin` i `Authorization` przed SDK. Dopuść `Host` odpowiadający adresowi i portowi próby, brak `Origin` lub origin tego samego adresu oraz poprawny token Bearer. Żądania bez ważnego poświadczenia albo z obcym `Host` lub `Origin` kończą się błędem bez dostępu do MCP i bez zapisu. Sekret ma pozostać poza danymi narzędzia, odpowiedziami i logami.
3. Narzędzie `confirm_probe_write` przyjmuje wyłącznie syntetyczny identyfikator `probeId` w formacie `^probe-[a-z0-9]{1,24}$`. Jego jedyny efekt to utrwalenie jednego znacznika pod tym identyfikatorem. Formularz MCP podaje `probeId` i informuje, że akceptacja zapisze znacznik wyłącznie w bazie próby. Formularz ma własne akcje akceptacji i odmowy. Dodatkowe pola wywołania są odrzucane.
4. Użyj formularza MCP obsługiwanego przez wynegocjowany protokół. Jeśli klient używa starszego Streamable HTTP, ścieżka SDK musi utrzymać sesję oraz kanał do wysłania `elicitation/create` podczas wywołania. Obsługa wyłącznie bezstanowych odpowiedzi JSON starszego transportu nie wystarcza do tego przebiegu. Odczyt braku możliwości formularza uwzględnia znaczenie capability dla wersji protokołu. Użyj publicznych interfejsów SDK do negocjacji, transportu i formularza.
5. Zapis wykonuje wyłącznie ważna odpowiedź protokołu `accept` na konkretne żądanie formularza. Powiąż ją po stronie serwera z uwierzytelnionym wywołaniem i identyfikatorem. Zgoda wygasa po 120 sekundach od wysłania formularza. W starszym wariancie powiązanie odpowiedzi z żądaniem i sesją zapewnia mechanizm SDK. Przy wznowieniu wywołania sprawdzaj oczekujące potwierdzenie po stronie serwera. Późna odpowiedź, odmienny identyfikator, `decline`, `cancel`, brak obsługi, błąd lub brak odpowiedzi prowadzą do wyniku bez zapisu. Wynik pozwala odróżnić zapis, odmowę, brak możliwości formularza i pozostałe niepotwierdzone zakończenia. Deklaracja w czacie ani pole narzędzia nie stanowią zgody.
6. W SQLite identyfikator znacznika jest unikalny. Wznowienie wykorzystuje oczekujące potwierdzenie najwyżej raz. Ponowienie ukończonego wywołania z tym samym identyfikatorem przez uwierzytelnionego klienta zwraca dotychczasowy wynik bez kolejnego dialogu i bez kolejnej mutacji. Odmowa lub wygaśnięcie nie blokują świeżej próby z nowym dialogiem.

## Constraints And Decision Boundaries

- Cursor wybiera układ modułów, konieczne pakiety v2 oraz mechanizm dostarczenia formularza w ramach SDK. Próba ma korzystać z jednego endpointu i jednego kontraktu narzędzia.
- Jeśli publiczne API SDK lub protokół klienta uniemożliwia realizację, lub odtwarzalne zainstalowanie wersji SDK jest zablokowane, zgłoś wersję, tryb, dokładny konflikt i ograniczenie po stronie klienta lub serwera. Zmiana transportu, serii SDK, wymogu realnej zgody lub docelowego klienta wraca do Codex. Wymogi bramki M-001 pozostają w planie.

## Acceptance Criteria

- **A. Izolacja i dostęp.** Zwykły start zwraca dotychczasową gotowość, a `POST /mcp` zwraca `404`. Próba odmawia startu bez tokenu. Autoryzowany klient odkrywa jedno narzędzie w poprawnej konfiguracji. Nieautoryzowane żądanie i żądania z obcym `Host` lub `Origin` są odrzucone. Osobna baza testowa powstaje bez otwierania bazy wskazanej przez `PM_DB_PATH`.
- **B. Zgoda w aplikacji Codex.** Właściciel widzi prawdziwy formularz z właściwym `probeId`. SQLite nie ma znacznika podczas oczekiwania. Po akceptacji z UI zapis pojawia się raz, a ponowienie zwraca wynik poprzedniego zapisu.
- **C. Odmowa w aplikacji Codex.** Dla nowego ID właściciel odrzuca formularz. Wywołanie zwraca odmowę, a SQLite nie zawiera znacznika tego ID.
- **D. Brak ważnej zgody.** Klient kontrolny bez obsługi formularzy otrzymuje wynik o braku tej możliwości. Próba podania `approved: true` jako dodatkowego argumentu jest odrzucona. Anulowanie, wygaśnięcie lub próba wykorzystania zgody dla innego ID nie tworzą znacznika.

## Allowed Cursor Self-Checks

- `npm run typecheck`
- `npm run build`
- Uruchomienia serwera, testy integracyjne, test z aplikacją, testy protokołu i decyzja odbiorowa należą do Codex.

## Codex Verification Plan

- W świeżym środowisku instalacja z lockfile, typecheck, build i regresja startu z izolowaną bazą z TASK-001. Dla A uruchomić dwa tryby na osobnych portach i sprawdzić konfigurację bez tokenu, ochronę HTTP i niezmieniony stan kontrolnej bazy wskazanej przez `PM_DB_PATH`. Potwierdzić izolację na podstawie ścieżki otwieranej przez kod i plików procesu próby.
- Dla B i C połączyć testowy adres z lokalną sesją w aplikacji Codex na Macu. Zanotować wersję aplikacji, tryb uruchomienia, protokół i capability użytej sesji. Właściciel akceptuje formularz dla `probe-accept1` i odrzuca osobny dla `probe-decline1`. Sprawdzić zapytaniem SQLite stan przed odpowiedzią i po niej, a po ponowieniu także liczbę rekordów. Zanotować różnicę między ewentualną zgodą na uruchomienie narzędzia a właściwym formularzem MCP dotyczącym zapisu.
- Dla D użyć jednorazowego klienta SDK bez capability formularza i sprawdzić wynik oraz brak wpisu. Kontrolowany klient protokołu sprawdza dodatkowy argument, anulowanie, wygaśnięcie i próbę przypisania odpowiedzi do innego ID. Zakres dowodu to odpowiedzi protokołu, obserwacja działań właściciela i osobne zapytania do rzeczywistej SQLite. Codex przygotowuje doraźne skrypty i zapisuje zanonimizowane wyniki w delivery logu.
- Jeśli lokalna aplikacja nie pokaże formularza albo nie przekaże prawidłowej odpowiedzi, Codex odnotuje zachowanie i stan bazy oraz przekaże ustalenie do `cc-architect` i właściciela. Klient kontrolny i CLI mogą pomóc ustalić przyczynę. Wynik z aplikacji pozostaje warunkiem B i C oraz prac nad chronionymi operacjami zgodnie z bramką opisaną w planie.

## Cursor Handoff Format

- Referencja `M-001-TASK-002`, zmienione pliki oraz zachowania odpowiadające A–D.
- Dokładne polecenia sprawdzeń i ich wyniki, wersje użytych pakietów SDK i sposób zestawienia sesji formularza.
- Polecenie startu, nazwy zmiennych i sposób odczytania stanu testowej SQLite wraz z lokalnymi wymaganiami dotyczącymi konfiguracji. Przekaż sposób usunięcia próby i powiązanie z M-004.
- Odstępstwa, ryzyka, założenia, konflikty i obserwacje istotne dla dalszej pracy, w tym ustawienia zależne od środowiska do uzgodnienia przy zamknięciu M-001.

## Revision History

- Rewizja 1 — 2026-12-12. Pierwszy kontrakt dla Cursor.
- Rewizja 2 — 2026-12-13. Zatwierdzona korekta walidacji `Host` i `Origin` na podstawie DL-003.

## Codex Delivery History

### Verification Result — M-001-TASK-002 / revision 1

- Outcome: `changes-required`. [DL-003](../../project/delivery-log.md#dl-003---m-001-task-002--revision-1).
- Evidence: warunek A jest częściowo spełniony. W izolowanym uruchomieniu zwykły `/healthz` zwrócił `200`, a `POST /mcp` zwrócił `404`. Próba bez tokenu zakończyła proces przed nasłuchem. Brak tokenu, zły token i obce nagłówki zwróciły `403`. Autoryzowany klient odkrył jedno narzędzie. Próba korzystała z własnej SQLite także po podaniu ścieżki bazy kontrolnej przez `PM_DB_PATH`.
- Evidence: w lokalnej aplikacji Codex właściciel zaakceptował formularz `probe-accept1` i odrzucił `probe-decline1`. Przy oczekiwaniu na pierwszą decyzję SQLite nie zawierała znacznika. Po akceptacji i ponowieniu baza zawierała jeden rekord z tym samym czasem zapisu. Odmowa nie dodała rekordu. Kontrolowany klient w obu wersjach protokołu potwierdził brak zapisu przy braku możliwości formularza, anulowaniu, wygaśnięciu, innym ID odpowiedzi i nadmiarowym argumencie.
- Evidence: kod `src/mcp-probe/guard.ts` przyjął `Origin: http://127.0.0.1:3100/path` i `Origin: http://127.0.0.1:3100?query`, bo porównuje schemat i `URL.host`. Poprawne `Host: 127.0.0.1` oraz `Origin: http://127.0.0.1` dla portu `80` zwróciły `403` w bezpośrednim wywołaniu tej samej funkcji. Przeglądarki serializują `Origin` bez ścieżki i z pominięciem domyślnego portu. [Fetch, nagłówek Origin](https://fetch.spec.whatwg.org/#origin-header).
- Required correction: ograniczyć dopuszczalny `Origin` do samego dozwolonego originu loopback, bez ścieżki, zapytania, fragmentu i danych użytkownika. Przy porcie `80` dopuścić prawidłową postać HTTP z pominiętym domyślnym portem. Zachować kontrolę `Host`, `Origin` i `Authorization` przed SDK, izolację próby oraz ten sam kontrakt MCP.
- Verification after revision: ponowić próbę A ze zwykłym startem oraz poprawnym, obcym i nieprawidłowym `Origin`. Sprawdzić domyślny port bez uprzywilejowanego nasłuchu za pomocą funkcji ochronnej. Zachować w odbiorze próbę desktopową B i C oraz wyniki kontroli D.

### Verification Result — M-001-TASK-002 / revision 2

- Outcome: `accepted`. [DL-004](../../project/delivery-log.md#dl-004---m-001-task-002--revision-2).
- A. Świeża instalacja, typecheck, build i zwykły start przeszły. Na osobnym porcie HTTP zaakceptowano prawidłowe nagłówki i odrzucono przypadki z DL-003. Wywołanie `createProbeGuard` potwierdziło poprawne formy portu `80` i dalsze wymaganie tokenu. Pliki otwarte przez proces próby należały wyłącznie do jego testowej SQLite.
- B i C. Właściciel przeszedł oba formularze w lokalnym Codexie. Przed akceptacją baza była pusta. Zarejestrowano jedno ponowienie zapisu oraz odmowę dla osobnego ID. Końcowy odczyt bazy zwrócił jeden rekord `probe-r2accept` ze stałym czasem zapisu.
- D. Klient SDK w obu wersjach protokołu potwierdził brak zapisu bez możliwości formularza, po anulowaniu, przy innym ID odpowiedzi, dodatkowym polu `approved: true` i przy odpowiedzi po 121 sekundach.
