---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-006
task_ref: M-005-TASK-006
revision: 1
milestone: M-005
created: 2026-12-22
updated: 2026-12-22
sources:
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
  - docs/project/technical-architecture.md
  - docs/project/implementation-plan.md
  - docs/project/delivery-log.md
related:
  - docs/tasks/M-005-agent-integration/M-005-TASK-001-project-registration-quality.md
  - docs/tasks/M-004-codex-mcp/M-004-TASK-003-controlled-progress-writes.md
  - docs/tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md
  - docs/project/zima-production.md
depends_on:
  - M-005-TASK-001
tags: [mcp, project-context, milestones, plan, approval, idempotency]
---

# M-005-TASK-006 - Uzupełnianie istniejącej karty przez MCP

## Objective

Właściciel może zlecić agentowi aktualizację już zarejestrowanego projektu na podstawie repozytorium i aktualnego planu wdrożenia. Agent odczytuje kartę, proponuje poprawiony opis, plan i brakujące główne kamienie milowe ze stanem wykonania, a właściciel zatwierdza całą konkretną zmianę jednym formularzem. Zmiany trafiają do tej samej karty.

## Scope

- Nowe chronione narzędzie `update_project_context` do zmiany opisu i planu oraz dołączenia brakujących kroków. Każda z tych trzech części jest opcjonalna.
- Rozszerzenie odczytu karty o wersje opisu, planu i kolejności kroków. Wspólne instrukcje MCP obejmują rejestrację oraz aktualizację istniejących projektów.
- Zachowanie istniejących reguł zapisu bieżącego stanu, linków, historii i wykonania istniejącego kroku. Usuwanie historii stanowi odrębne zadanie M-005-TASK-002.

## Completion Boundary And Dependencies

- Zadanie kompletne po potwierdzonym zapisie do istniejącej karty, poprawnej wersji, autorach, krokom i następnym kroku widocznym we wspólnym odczycie panelu/MCP, z pełną ochroną odmowy, konfliktu i retry.
- Dozwolone obszary: `src/mcp/{server,read,write,write-tools,write-confirmations,create-tools,challenges,attestation,helper-api,helper-client,helper-routes}.ts`, konieczne wspólne typy i helper, `src/projects/{repository,project,field-request,step,step-repository,step-request,create-request}.ts` oraz wąska walidacja, repozytorium i testy domenowe nowego polecenia. Wykorzystaj istniejący rejestr komend i mechanizmy transakcji.
- Poza zakresem: zmiany wyglądu panelu, usuwanie/edycja treści/ponowne otwieranie/porządkowanie istniejących kroków, korekta/usuwanie historii przez MCP, edycja nazwy lub tekstu szczegółów, import zbiorczy, dopuszczanie niepotwierdzonych zapisów i modyfikacja istniejącej produkcyjnej karty. Znany schemat 010 wystarcza dla zaproponowanej operacji; rzeczywisty konflikt schematu zgłoś Codexowi.
- Po akceptacji i wdrożeniu tej funkcji następuje M-005-TASK-002, a następnie konfiguracja Claude Code/Cursor.

## Context And Source Of Truth

- [F-003–F-005, AC-025](../../project/functional-spec.md); [rozszerzenie architektury z 2026-12-22](../../project/technical-architecture.md); [plan M-005](../../project/implementation-plan.md#m-005---jakość-rejestracji-zgodność-claude-code-i-cursor-oraz-odbiór).
- Właściciel zarejestrował `python-sdk` przed wdrożeniem M-005-TASK-001. Po wdrożeniu jakości treści wskazał, że chce zlecić też aktualizację wcześniej utworzonej karty, w tym opis, plan i brakujące kamienie milowe.
- M-005-TASK-001 rev. 2 zaakceptowano (DL-054); produkcja na `75deb4e` (dokumentacja `91334bb`). `create_project` przyjmuje już opis, plan, uporządkowane kroki `open`/`done` i linki. Obecny McpProjectCardAnswer zwraca ich treść i `stepList`, ale brak wersji opisu, planu i kolejności. Aktualne MCP nie ma operacji ich uzupełniania po utworzeniu. W M-004 przyjęto `bound`, `propose`, R5, jednorazowe cele podpisu i immutable replay. Właściciel może nadal edytować kartę w panelu.

## Preconditions And Current State

- Na `dev` zaakceptowane M-005-TASK-001 i produkcyjne wdrożenie `75deb4e` (DL-054). Schemat 010, zaufany LAN HTTPS. Testy implementacji wyłącznie na lokalnych syntetycznych danych.

## Temporary Arrangements

None.

## Required Implementation Behavior

### A. Agent i kontrakt MCP

1. Dodaj do odczytu `McpProjectCardAnswer.versions` trzy liczbowe wersje `description`, `plan` i `stepOrder` z odpowiednich wersji rzeczywistej karty. Zwróć je we wszystkich istniejących ścieżkach pełnego odczytu karty (odczyt po ID, kontekst powiązany, aktualne karty po zapisie). Zachowaj wszystkie wcześniejsze pola i ich semantykę. W opisach narzędzi wskaż, które wersje są wymagane.
2. Zarejestruj `update_project_context` z dokładnym `projectId`, `idempotencyKey`, dotychczasowymi `mode` i `attestation` oraz następującymi opcjonalnymi częściami:

   ```ts
   description?: { value: string | null; expectedVersion: number };
   plan?: { value: string | null; expectedVersion: number };
   appendSteps?: { expectedOrderVersion: number; steps: Array<{ text: string; state: 'open' | 'done' }> };
   ```

   Co najmniej jedna część musi być przekazana. Wewnątrz przekazanej części wymagaj wszystkich wymienionych kluczy; `value: null` lub znormalizowany pusty tekst oznacza świadome wyczyszczenie odpowiedniego pola po potwierdzeniu. Pominięta część pozostaje poza operacją. `appendSteps.steps` musi mieć co najmniej jedną pozycję. Wykorzystaj istniejące reguły opcjonalnego tekstu, walidacji kroków z rejestracji i liczbowych wersji. Odrzucaj nieznane klucze i niepoprawne wartości bez częściowego zapisu. Zachowuj rzeczywiste nowe linie i kolejność.
3. W initialize i opisach narzędzi/pól dodaj wspólne wskazówki. Po wyraźnym zleceniu aktualizacji istniejącego projektu agent najpierw ustala i odczytuje ID karty, ogląda repozytorium/README, plan wdrożenia i status, porównuje źródła z kartą, proponuje tylko potrzebne zmiany. Opis dłuższy dzieli na akapity; plan i kroki opisują główne kamienie milowe, `done` wymaga udokumentowanego wykonania. Jeżeli krok już istnieje, używa jego ID i dotychczasowego `complete_project_step`, gdy potwierdzone wykonanie uzasadnia tę zmianę. Przy braku wiarygodnego źródła zachowuje dotychczasowe dane. Uzupełnia bieżący stan, adres repozytorium i brakujące zdarzenia historii przez istniejące narzędzia. Chronioną propozycję opisu/planu/kroków przygotowuje w ramach jawnego polecenia; każda taka propozycja wymaga zatwierdzenia. Rozpoznanie karty nie uruchamia automatycznej migracji treści ani tworzenia duplikatu. Właściciel usuwa zbędny wpis historii w oddzielnym przebiegu panelu.

### B. Potwierdzenie i wersje

1. To operacja chroniona w każdym statusie, także `planned`/`active` z ważnym powiązaniem. Agent działa w `bound` z nowym celem poświadczenia `update_project_context` albo `propose` z dokładnie wskazanym projektem. Rozszerz wyzwanie, weryfikację podpisu, dozwolone cele klienta/helpera, routing i wspólny request state o tę operację; starsze cele i poświadczenia zachowują semantykę. `bound` wymaga świeżego właściwego poświadczenia przed rozstrzygnięciem nowej operacji, także przy no-op. `propose` nie tworzy powiązania. Użyj obowiązujących reguł autoryzacji R2–R5 i R1/R2 zadania M-004-TASK-005, w tym ochrony przed niezgodnym wznowieniem między narzędziami, ważności wyzwania/potwierdzenia, żywego klienta, zmiany statusu i ponowienia.
2. Przed otwarciem formularza odczytaj wartości i wersje wszystkich części, względem których złożono żądanie. Nieaktualna wersja dowolnego wskazanego pola lub kolejności kroków kończy próbę `version_conflict` wraz z bieżącą wartością/wersją i listą kroków, umożliwiając odświeżenie. Powtórz sprawdzenie atomowo podczas otwierania decyzji i jej wykonania. Zmiana statusu lub wiązania od momentu potwierdzenia podlega istniejącej ochronie. Przy `appendSteps`, sprawdzaj duplikaty znormalizowanego tekstu względem aktualnej listy oraz wewnątrz samej propozycji, bez przybliżonego dopasowywania; jeżeli są, poinformuj o kolidujących pozycjach/ID, zwróć rozróżnialny `step_conflict` i poproś o odświeżenie. Nie usuwaj istniejących kroków i nie dopisuj powtarzających się pozycji. Identyczny stan opisu/planu jest bez efektu; jeśli cała prawidłowa propozycja nie wnosi zmian, zwróć `no_change` bez zapisu, nowej wersji, rejestru ani formularza.
3. Formularz pokazuje projekt (ID, nazwę, status), dla każdej przekazanej zmienianej części pełny tekst obecny i nowy, dla kroków pełną uporządkowaną listę dodawanych pozycji z numerem na końcu obecnej listy i etykietą „Otwarty”/„Wykonany”, oraz oczekiwane wersje. Jedna pozytywna jawna decyzja zatwierdza dokładnie cały zestaw. Zachowaj natywny formularz z jednym wyborem, bez domyślnej akceptacji. Znormalizowany payload, odcisk i podpisany request state wiążą dokładną propozycję, autora, wersje, operację, projekt i tryb; żadna zmiana tekstu, pominięcie/dodanie części, nowa pozycja lub kolejność podczas wznowienia nie może zostać zaakceptowana na podstawie starej decyzji.

### C. Atomowy zapis do istniejącej karty

1. Reużyj istniejącego modelu pól, kroków i transakcji. Zmień tylko podane, faktycznie zmienione pola `description` i `plan`; zwiększ każdą zmienioną wersję pola raz, zapisując autora i czas z uwierzytelnionego klienta. Nowe pozycje dopisz z kolejnymi pozycjami według zaakceptowanej listy, stabilnymi nowymi ID i wersją 0. Podnieś wersję kolejności raz dla całej grupy, z autorem i czasem. Dla `done` zapisz autora i rzeczywisty czas rejestracji potwierdzonego wykonania; dla `open` metadane wykonania są puste. Dotychczasowe kroki zachowują ID, tekst, pozycję, stan, wersje i metadane. Podsumowanie i następny krok wykorzystują wspólną funkcję domenową. Nie zmieniaj statusu projektu, historii, nazwy, bieżącego stanu ani szczegółów/linków.
2. Zapis całej propozycji, niezmienny wynik i wykorzystanie decyzji w jednej transakcji. Zachowaj istniejący `project_field_command` (odrębna nazwa operacji `update_project_context` pod `owner_id`, kluczem i fingerprintem), z typowanym snapshotem skutku dla nowego polecenia. Efekt zawiera wartości/wersje/metadane faktycznie zmienionych pól, pełną listę dodanych kroków z ich ID i stanem, wersję kolejności po dołączeniu oraz wyliczone podsumowanie, gdy dołączono kroki. Każde skuteczne ponowienie zwraca identyczny pierwotny `effect`, niezależnie od późniejszych zmian. `currentCard` stanowi świeży odczyt. Zmienione znormalizowane dane pod tym samym kluczem oznaczają konflikt. Nie nadpisuj istniejących snapshotów i odcisków; odczyt starych zapisów/replay oraz wszystkie wcześniejsze operacje zachowują kompatybilność. Wymuszona awaria po częściowej mutacji lub podczas wykorzystania decyzji musi wycofać wszystkie zmiany.
3. Zastosuj istniejące zasady uprawnień, integralności działań, autora i czasu, a także wspólne projekcje panelu/listy/dashboardu. Korzystaj z dotychczasowych pól, nie wprowadzając oddzielnej kopii planu lub kroków. Wygasłe lub błędne potwierdzenie, odmowa, brak potwierdzenia, konflikt, niepoprawny klient lub awaria nie zmieniają danych. Revoke i rollback zachowują granice zaufania M-004.

## Constraints And Decision Boundaries

- Agent wykonuje takie uzupełnienie na jawne zlecenie właściciela, zawsze po dokładnym formularzu. Zwykłe automatyczne aktualizacje postępu nadal obsługują istniejące operacje. Edycja/usuwanie/porządkowanie istniejących kroków lub usuwanie historii wymaga oddzielnych uzgodnień; nie dodawaj tych możliwości do nowego narzędzia.
- Wykorzystaj istniejący schemat 010 i wspólny rejestr komend z rozróżnieniem operacji; nie zmieniaj fingerprintów starych zapisów. Jeśli ustalisz rzeczywistą potrzebę zmiany schematu lub granicy bezpieczeństwa, zgłoś ją zamiast wybierać inną architekturę.
- Cursor może wybrać lokalny podział walidacji i repozytorium oraz jednoznaczne brzmienie komunikatów zachowujące kontrakt. Dozwolone są wyłącznie wąskie testy wspólnej walidacji znormalizowanego polecenia i funkcji domenowych dotyczące tych zmian.

## Acceptance Criteria

- AC-025 / A: rzeczywisty `tools/list` i odczyty MCP ujawniają nowe narzędzie, pola, wersje i instrukcje. Z testowej karty istniejącej z nieuporządkowanym opisem, pustym planem i pustą listą agent proponuje czytelny opis, plan oraz cztery kamienie `[done, done, open, open]`. Jedna pozytywna decyzja zapisuje tę samą kartę, zachowuje ID, istniejący stan, historię i linki. Panel/MCP/lista zgodnie pokazują 2/4 i trzeci krok. Kryterium obejmuje projekty bez formalnego workflow.
- B: wszystkie kombinacje jednej, kilku i trzech wskazanych części, kroki dopisane do wcześniej istniejącej listy, zachowane wcześniejsze ID, wersje i stany; po wykonaniu istniejącej pozycji działa następny krok. Ponowienie tej samej komendy nie zmienia niczego i zwraca identyczny efekt po późniejszej edycji. Zmiana części/tekstu/stanu/kolejności pod tym samym kluczem = konflikt. Odczyty wersji, poprawne konflikty wersji sekcji i kolejności oraz no-op/duplikaty bez nowej mutacji.
- C: odmowa/anulowanie/wygaśnięcie/brak wsparcia formularza, niepoprawne dane, brak właściwego poświadczenia, zmiana statusu/powiązania/pola/kolejności po otwarciu formularza, niezgodny payload podczas wznowienia i wymuszony późny rollback zachowują całą kartę i inne projekty. `bound` i `propose` oraz wszystkie statusy są pokryte, brak możliwości przeniesienia decyzji pomiędzy narzędziami. Żadna próba nie tworzy ukrytego planu lub kroków ani nie nadaje dodatkowych uprawnień.

## Allowed Cursor Self-Checks

- `npm run typecheck`
- `npm run build`
- Wąskie testy normalizacji i fingerprintów nowej komendy oraz wąskie deterministyczne testy zmienionych funkcji domenowych, z uruchomieniem `npm test -- <ścieżki zmienionych wąskich testów>`. Kontrakt transportów, SQLite rollback, E2E, wizualna kontrola i natywna próba należą do Codexa.

## Codex Verification Plan

- Niezależny test rzeczywistego MCP obu transportów, `bound`/`propose`, statusy, nowy cel podpisu i lokalny helper, natywny formularz, odmowa i konflikty, zmiana statusu i powiązania, tamper, replay po późniejszych zmianach; osobny test rollback w SQLite po zapisie pierwszej części i awarii konsumpcji decyzji.
- Pełny typecheck/build/Vitest; stara baza 010 i odciski/snapshoty oraz regresje istniejących operacji. Niezależny odczyt karty, listy i panelu po zatwierdzonym uzupełnieniu, z dowodem zachowania danych kontrolnych i 2/4 lub prawidłowego licznika w karcie z wcześniejszymi krokami.
- Natywna próba na osobnej instancji Zimy: już zarejestrowana syntetyczna karta, której brak planu i kroków; zlecenie uzupełnienia w rzeczywistym Codexie na podstawie README/plan/status, potwierdzenie właściciela, odczyt bez tworzenia duplikatu. Po odbiorze aktualizacja produkcyjna po sprawdzonej kopii zgodnie z `zima-production.md` wraz z aktualizacją helpera. Rzeczywista karta `python-sdk` będzie mogła zostać poprawiona po odbiorze M-005-TASK-002 (usunięcie starego zbiorczego wpisu przez właściciela).

## Cursor Handoff Format

- Task reference: `M-005-TASK-006`, revision 1.
- Zmienione pliki i zachowanie w A–C, wyniki dozwolonych self-checks, sposób realizacji atomowej propozycji i snapshotu, zachowania wersji oraz nowego celu poświadczenia.
- Odstępstwa, ryzyka, konflikty i implikacje dalszych zadań.

## Revision History

- Revision 1 — 2026-12-22: initial contract following owner clarification after production rollout.

## Codex Delivery History

### Verification Result — M-005-TASK-006 / revision 1

- Outcome: **accepted** (DL-055), 2026-12-22.
- Scope: MCP tool/read/challenge/confirmation, project repository and step append logic with normalized request validation and narrow tests. No migration or panel code changes.
- Automated checks: `npm run typecheck`, `npm run build`, `npm test`: 378/378 tests in 29 files; `git diff --check` clean.
- Independent HTTP/SQLite/panel evidence: 13/13 groups in `.local-data/verification/m005-task006-r1/probe.mjs` and `result.json`. Both 2025-11-25 and 2026-07-28 transports, all statuses and combinations of named parts, bound/propose, signed request state, real local helper and challenge route, full form, explicit null/blank clear, stale versions, step duplicates/no-op, refusal/cancellation/expiry/unsupported forms, changed status, revoked binding device, wrong purpose, tampered/cross-tool resume, immutable replay after later edit, and forced SQL failures on step insertion and confirmation consumption. Owner API list, dashboard and card agree with MCP; existing history, links and steps, authors, versions and next-step behavior verified. SQLite integrity OK and zero foreign-key errors.
- Compatibility: `legacy-db.mjs` creates a schema 010 database using the compiled source from `91334bb`, then opens it with the new implementation. Card data, old create/field/step fingerprints and their original replay effects are preserved after a new context write.
- Native Zima: isolated test on HTTPS 3102 with 12 tools, owner-approved Codex CLI update of existing synthetic Context R1 Workshop from README, plan and status. Original ID `ebfa552a-57f2-4bb0-b191-82c7ceb11e60`; description split into two paragraphs, milestone plan and four steps in order, two done and two open, third step next, all three versions advanced once. Current state, history, links, name, status and separate control card match baseline. Actual panel on desktop/mobile and direct authenticated API verified. Native ledger: two existing projects, six steps, two history entries, two create commands, one context command, one accepted/consumed context decision; SQLite integrity OK and zero FK errors. Test token revoked and test containers stopped, production health 200.
- Limitations/deviations: initially expired SSH agent key restored by owner; administrative startup/shutdown done by owner because agent account lacks Docker privileges; test HTTP probe used system-trusted CA. No production data was modified. Evidence in ignored `.local-data/verification/m005-task006-r1/`.
- Decision: AC-025 A–C satisfied. M-005 remains in progress; production rollout of the accepted extension and updated local helper precede M-005-TASK-002 owner-only history deletion. No production card correction during this task.
