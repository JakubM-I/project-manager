---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-001
task_ref: M-004-TASK-001
revision: 2
milestone: M-004
created: 2026-12-15
updated: 2026-12-15
sources:
  - docs/project/implementation-plan.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
  - docs/project/technical-architecture.md
  - docs/project/delivery-log.md
related:
  - docs/project/implementation-plan.md
depends_on:
  - M-003-TASK-005
tags: [mcp, codex, read, sqlite]
---

# M-004-TASK-001 - Uwierzytelniony odczyt projektów przez MCP

## Objective

Codex z własnym lokalnym poświadczeniem może znaleźć projekt po nazwie i pobrać po ID ten sam kontekst, który widzi właściciel w panelu. Odwołanie poświadczenia zamyka dostęp również w już otwartej sesji MCP.

## Revision 2 Correction

- Właściciel zatwierdził korekty z [DL-021](../../project/delivery-log.md#dl-021---m-004-task-001--revision-1). Punktem wyjścia jest implementacja rewizji 1 w katalogu roboczym na `dev`.
- `read_project_card` ma odczytać kartę po dokładnym starszym ID, które zwraca wyszukiwanie i obsługuje wspólny odczyt. Przypadek odbiorowy to zapisane ID o długości 218 znaków. Dopasuj walidację, opis argumentu i komunikat błędu do kontraktu wspólnego odczytu. Zachowaj dokładną postać ID oraz rozróżnienie niepoprawnego argumentu od nieznanego ID.
- Opis argumentu `query` ma mówić, że wyszukiwanie ignoruje wielkość liter i uwzględnia znaki diakrytyczne. Przy danych z „Łódź” zapytanie „łÓDŹ” znajduje projekt, a „lodz” go nie znajduje. Obowiązuje istniejąca reguła wyszukiwania.
- Zakres korekty obejmuje walidację odczytu, opis publikowany przez narzędzie i wąskie testy. Codex powtórzy wyszukanie i pobranie starszego ID w MCP, porównanie z panelem i próbę w lokalnym kliencie Codex. Powtórzy też sprawdzenia dostępu i odwołania tokenu.

## Scope

- Docelowy odczytowy punkt wejścia MCP w zwykłym procesie aplikacji na Macu, z użyciem istniejącego SDK i Streamable HTTP. Dwa narzędzia obejmują wyszukiwanie i odczyt karty.
- Wydanie, lista metadanych i odwołanie tokenów klienta przez lokalne polecenie administracyjne właściciela, poza MCP. Wyszukiwanie i odczyt korzystają z SQLite panelu.
- Rejestracja urządzeń, powiązania katalogów, potwierdzenia, narzędzia zapisu i projekty pochodne należą do kolejnych pozycji M-004. Konfiguracje Claude Code i Cursor jako klientów produktu mają odbiór w M-005.

## Completion Boundary And Dependencies

- Zadanie kończy się, gdy na zwykłym buildzie Maca Codex z testowym tokenem pobiera właściwą kartę, a odwołanie tokenu uniemożliwia kolejne odczyty bez restartu. Panel działa z tymi samymi danymi.
- Dozwolone obszary to nowy moduł produkcyjnego MCP, repozytorium i administracyjne polecenie tokenów, migracja `007` i jej rejestracja, konieczne wpięcie w `src/app.ts`, `src/server.ts`, `src/config.ts` i skrypty `package.json`, odczytowe funkcje w `src/projects/` oraz wąskie testy. Cursor może ponownie użyć wzorca ochrony z próby M-001.
- Istniejące trasy panelu, sesje właściciela, zapisy projektów i dotychczasowe migracje zachowują kontrakty. Lokalna zmiana w `src/projects/routes.ts` pozostaje odrębna. Kod próby M-001 służy jako odniesienie do czasu odbioru docelowych potwierdzeń. Konfiguracji osobistych klientów i poświadczeń nie dołącza się do repozytorium.

## Context And Source Of Truth

- [M-004](../../project/implementation-plan.md#m-004---wspólne-dane-powiązania-katalogów-i-zapisy-mcp-w-codexie), [F-002](../../project/functional-spec.md#f-002---przegląd-i-wyszukiwanie-projektów), [F-003 i AC-007](../../project/functional-spec.md#f-003---karta-plan-i-następny-krok) i [S-004](../../project/screen-spec.md#s-004---interakcja-przez-mcp).
- [Architektura bezpieczeństwa i transportu, ADR-002–ADR-004](../../project/technical-architecture.md), [DL-004 – lokalna próba MCP](../../project/delivery-log.md#dl-004---m-001-task-002--revision-2) i [DL-020 – zaakceptowany panel M-003](../../project/delivery-log.md#dl-020---m-003-task-005--revision-2).

## Preconditions And Current State

- Baza to `2f1df78` na `dev`. M-003 jest zamknięty. Projekt ma panel z pełną kartą i przypięte SDK MCP użyte w lokalnej próbie M-001.
- Do odbioru Codex przygotuje syntetyczne projekty, odrębną SQLite i dwa poświadczenia testowe, w tym odwołane. Rzeczywiste projekty pozostają poza próbą.

## Temporary Arrangements

- Produkcyjny MCP publikuje wyłącznie odczyt do czasu odbioru kolejnych zadań. Brak powiązania nie ogranicza uwierzytelnionego odczytu po ID. Próba syntetyczna potwierdzeń pozostaje odrębna od zwykłego startu.

## Required Implementation Behavior

1. Dodaj w zwykłym starcie lokalny adres `/mcp`, działający na loopback z istniejącym panelem i SQLite. Sprawdzaj Host, Origin zgodnie z kontraktem lokalnym i token Bearer przed obsługą SDK, w tym na kolejnych żądaniach z istniejącym identyfikatorem sesji MCP. Token drugiego klienta nie przejmuje sesji pierwszego. Prawidłowa sesja właściciela w przeglądarce sama nie daje dostępu do MCP.
2. Migracja `007` zachowuje wcześniejsze dane. Metadane tokenu mają stabilne ID, nazwę klienta, czas wydania i stan odwołania. Losowe poświadczenie jest ujawniane tylko przy wydaniu, a trwały zapis zawiera jego bezpieczny weryfikator i metadane. Lista administracyjna zwraca jedynie metadane. Polecenia działają lokalnie w kontekście właściciela instalacji, honorują wybraną SQLite i nie są publikowane przez HTTP ani MCP. Odwołanie działa bez restartu. Brak, błąd lub odwołanie poświadczenia blokują odczyt. W logach i błędach pomiń tokeny, ich weryfikatory i treść projektów.
3. Wyszukuj po fragmencie nazwy ze wszystkich statusów, bez rozróżniania wielkości liter, z uwzględnieniem polskich liter zgodnie z S-002. Waliduj wejście i ogranicz wielkość odpowiedzi, wskazując, kiedy ograniczenie pomija dalsze wyniki. Zwróć deterministycznie uporządkowane dopasowania z ID, nazwą i statusem. Puste dopasowanie i niejednoznaczność nie wybierają projektu ani nie powodują zapisu.
4. Pobranie karty wymaga dokładnego ID. Korzysta ze wspólnego modelu odczytu i zachowuje wcześniejsze identyfikatory. Wynik zawiera kontekst widoczny właścicielowi, w tym status, bieżący stan, opis, opcjonalny plan, szczegóły i linki, kolejność i stan kroków, następny krok oraz historię z bieżącą treścią, datą i autorstwem. Nieznane ID daje rozróżnialny wynik. Odczyty nie zmieniają wpisów ani kolejności aktywności.
5. Odpowiedzi narzędzi mają ustalony kształt i odróżniają błędne wejście, brak karty i niedostępność od prawidłowych wyników. Odkrywanie narzędzi pokazuje tylko zadeklarowane operacje odczytu. Do próby zgodności użyj wersji SDK i referencji z M-001 zapisanych w repozytorium.

## Constraints And Decision Boundaries

- Cursor dobiera nazwy narzędzi i poleceń, sposób rozdzielenia modułów i limit wyszukiwania. W handoffie podaje dokładne komendy, argumenty, kontrakt wyników i sposób uruchomienia z bazą izolowaną.
- Nie zmieniaj decyzji o lokalnej dostępności ani o potwierdzeniach. Zgłoś konieczność zmiany transportu, SDK lub modelu dostępu.

## Acceptance Criteria

- **A · AC-007.** Uwierzytelniony Codex znajduje projekty i czyta dokładną kartę. Stan, kroki, następny krok i najnowsza treść historii są zgodne z panelem i zapisanymi danymi.
- **B · ADR-003 i bramka odczytu M-004.** Przechodzą wydanie, metadane listy i odwołanie tokenu. Token odwołany, brak tokenu i token innego klienta użyty z cudzą sesją nie dają odczytu. Odwołanie działa także w otwartej sesji.
- **C · S-004.** Dowód obejmuje negocjację transportu w Codexie, tylko narzędzia odczytowe, jednoznaczne wyniki dla pustego wyszukiwania i nieznanego ID, zachowanie danych po odczycie oraz działający panel.

## Allowed Cursor Self-Checks

- `npm run typecheck`, `npm run build` i `npm test -- <ścieżki zmienionych testów>` do wąskich prób migracji, tokenów i wspólnego odczytu na izolowanej SQLite.

## Codex Verification Plan

- Sprawdzić build, świeżą SQLite oraz migrację kopii próbnej po `006`. Przygotować dwa tokeny, projekty o podobnych nazwach i różnych statusach, polskie znaki, kroki i wpis po korekcie. Porównać wynik z panelem i odczytem bazy oraz sprawdzić, czy odczyt zachowuje aktywność.
- Użyć tymczasowej próby transportowej do odczytu przez SDK, sprawdzenia ochrony Host i Origin, odmów, odwołania w istniejącej i nowej sesji oraz braku narzędzi zapisu. Oddzielnie przejść odkrywanie, wyszukiwanie i odczyt na rzeczywistym lokalnym kliencie Codex z odwoływalnym poświadczeniem testowym. Codex rejestruje wersję klienta, negocjowany transport i wyniki bez sekretów. Po próbie odwołać tokeny i usunąć tymczasową konfigurację klienta.

## Cursor Handoff Format

- Podaj `M-004-TASK-001`, zmienione pliki, kontrakt odczytu i administracji tokenami, wyniki dozwolonych sprawdzeń i wpływ na następny etap.

## Revision History

- Rewizja 1 — 2026-12-15. Pierwszy kontrakt dla Cursor.
- Rewizja 2 — 2026-12-15. Zatwierdzona korekta odczytu starszych ID i opisu wyszukiwania.

## Codex Delivery History

### Verification Result — M-004-TASK-001 / revision 1

- Outcome: `changes-required`. [DL-021](../../project/delivery-log.md#dl-021---m-004-task-001--revision-1).
- W izolowanej kopii z `src/projects/routes.ts` z `2f1df78` przeszły instalacja, typecheck, build i 121 testów Vitest, w tym migracja z wcześniejszej bazy. Niezależna próba na produkcyjnym starcie i osobnej SQLite wynegocjowała Streamable HTTP `2025-06-18`, odkryła tylko dwa narzędzia odczytu, porównała kartę z panelem i potwierdziła zachowanie aktywności po odczycie. Przeszły odmowa przy obcym Origin lub braku tokenu, odrzucenie tokenu drugiego klienta w cudzej sesji i odwołanie tokenów dla otwartej oraz nowej sesji.
- Rzeczywisty Codex CLI `0.177.4` w tymczasowej konfiguracji wywołał `search_projects` i `read_project_card`. Wyniki zawierały zapisany krok i aktualizację z bazy testowej. Tokeny odwołano. Konfiguracja była przekazana jednorazowo do procesu.
- Evidence A: w SQLite zapisano kontrolny wcześniejszy identyfikator o długości 218 znaków. Wyszukiwanie MCP zwróciło go w dopasowaniach, a panel zwrócił kartę po tym samym dokładnym ID. `read_project_card` odpowiedziało `invalid_input` z powodu limitu 200 w `src/mcp/read.ts`. W rezultacie poprawny wynik wyszukiwania nie daje się odczytać przez MCP.
- Evidence C: odkryty opis argumentu `query` mówi, że wyszukiwanie ignoruje polskie znaki. W tej samej bazie zapytanie „łÓDŹ” dało trzy dopasowania, „lodz” nie dało żadnego. Implementacja rozróżnia znaki diakrytyczne, zgodnie z zachowaniem S-002.
- Required correction: odczyt MCP ma przyjąć dokładne starsze ID, które zwraca wyszukiwanie i obsługuje wspólny odczyt karty. Uzgodnij walidację, komunikat i opis argumentu z rzeczywistym kontraktem ID. Opis zapytania ma jasno wskazywać dopasowanie bez rozróżniania wielkości liter z zachowaniem znaków diakrytycznych. Korekta nie wymaga zmiany reguł wyszukiwania ani panelu.
- Verification after revision: powtórzyć wyszukanie i odczyt dłuższego starszego ID w MCP i panelu, sprawdzić opis oraz zapytania „łÓDŹ” i „lodz”. Powtórzyć odczyt w Codexie i główne próby dostępu oraz odwołania.

### Verification Result — M-004-TASK-001 / revision 2

- Outcome: `accepted`. Kryteria A–C przeszły. [DL-022](../../project/delivery-log.md#dl-022---m-004-task-001--revision-2).
- W izolowanej kopii przeszły instalacja, typecheck, build i 123 testy Vitest, w tym migracja z wcześniejszej bazy. Niezależna próba na produkcyjnym starcie i osobnej SQLite wynegocjowała Streamable HTTP `2025-06-18`, porównała stan, kroki, następny krok i historię z panelem i potwierdziła zachowanie kolejności aktywności po odczycie.
- MCP i panel odczytały to samo dokładne starsze ID o długości 218 znaków. Odkrywany opis zapytania zgadzał się z zachowaniem: „łÓDŹ” znalazło trzy projekty, a „lodz” nie znalazło żadnego. Puste dopasowanie i nieznane ID zwróciły osobne wyniki.
- Codex CLI `0.177.4` wykonał wyszukanie i dwa odczyty na testowej bazie, w tym odczyt starszego ID. Niezależna próba potwierdziła odmowę z cudzym tokenem w otwartej sesji i zamknięcie dostępu dla odwołanego tokenu w otwartej i nowej sesji. Tokeny testowe odwołano. Konfigurację przekazano jednorazowo do procesu.
