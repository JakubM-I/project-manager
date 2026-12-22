---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-001
task_ref: M-005-TASK-001
revision: 2
milestone: M-005
created: 2026-12-20
updated: 2026-12-22
sources:
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
  - docs/project/technical-architecture.md
  - docs/project/screen-spec.md
  - docs/project/implementation-plan.md
  - docs/project/delivery-log.md
related:
  - docs/tasks/M-004-codex-mcp/M-004-TASK-004-project-creation-and-source-bindings.md
  - docs/tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md
  - docs/project/zima-production.md
depends_on:
  - M-004-TASK-005
tags: [mcp, registration, content, milestones, plan, steps]
---

# M-005-TASK-001 - Jakość karty rejestrowanej przez MCP

## Revision 2 Correction — opcjonalny plan i zasada kolejnych wpisów historii

Właściciel zatwierdził 2026-12-21 obie korekty z [DL-049](../../project/delivery-log.md#dl-049---m-005-task-001--revision-1). Punktem wyjścia jest bieżąca implementacja rewizji 1 na `dev` (`8b71dbd` z niezacommitowanymi zmianami). Zaliczono typecheck, build, 368 testów, oba transporty MCP, izolowane SQLite, panel i listę. Obowiązuje pełny kontrakt A–B poniżej.

### R1-A — jawny pusty plan

- W `src/projects/create-request.ts::readMcpCreateProjectInput` znormalizuj `plan: null` do `null` tak samo jak pominięcie pola lub tekst, który po przycięciu jest pusty. Wykorzystaj istniejącą walidację dla pozostałych wartości planu, m.in. długości, poprawności Unicode i typu. Zachowaj dotychczasowe reguły `description`, `currentState` i tworzenia przez panel; błąd dotyczy nowego pola `plan`.
- Dla trzech równoważnych form (brak pola, `plan: null`, `plan: "  "`) wynik normalizacji, fingerprint i znormalizowany payload decyzji mają być identyczne; również przy obecności linków, przy krokach `open`/`done` oraz przy ich braku. Zachowaj odciski żądań sprzed rozszerzenia z linkami i bez nich. Prawidłowy `plan: null` otwiera dotychczasowy formularz z informacją „Plan nowej karty: brak.”. Akceptacja tworzy jedną kartę z `plan: null` oraz dokładnie uzgodnionymi linkami i krokami. Równoważna postać podczas wznowienia jest poprawna, a identyczne ponowienie zapisu odtwarza pierwotny efekt. Rzeczywista zmiana z braku planu na konkretny tekst w trakcie decyzji lub pod kluczem zapisanego polecenia nadal skutkuje odpowiednio odmową wznowienia lub konfliktem idempotencji.
- W `src/projects/create-request.test.ts` uzupełnij wąską regresję o jawną wartość null i równość znormalizowanych danych/fingerprintów dla trzech form wraz z linkami i krokami oraz zachowanie wcześniejszych fingerprintów bez planu. Błędne wartości planu nadal są odrzucane.
- **Warunek odbioru:** w rzeczywistych transportach MCP 2025 i 2026 prawidłowe `plan: null` przechodzi normalizację, jest widoczne na formularzu i zapisuje pusty plan z pozostałymi zatwierdzonymi danymi. Ponowienie z pominiętym lub pustym planem zwraca `replayed`, zachowując jeden projekt i ten sam snapshot. W transporcie 2026 otwarcie formularza z jedną równoważną postacią i wznowienie z inną poprawnie kończy tę samą decyzję. Odciski i replay starych zapisów, odmowa i ochrona transakcji pozostają poprawne.

### R1-B — kolejne aktualizacje historii

- W `src/mcp/server.ts` uzupełnij `PROJECT_CONTENT_GUIDANCE` oraz opis narzędzia `append_history_entry` o jednoznaczną zasadę: zwykła kolejna aktualizacja projektu opisuje nowo potwierdzone rezultaty, decyzje lub zmianę blokady od ostatniego zapisu. Zachowaj dotychczasowe wskazówki pojedynczego zdarzenia, daty historycznej, kolejności odtwarzania i bezpiecznego retry. Reguła dotyczy treści, nie zmienia zachowania operacji append ani jej uprawnień.
- **Warunek odbioru:** `initialize.instructions` i opis `append_history_entry` zwracany przez `tools/list` w obu obsługiwanych transportach zawierają tę regułę razem z wcześniejszymi zasadami A.

### Implementation Boundary And Checks

- Dozwolone zmiany: `src/projects/create-request.ts`, `src/projects/create-request.test.ts` i `src/mcp/server.ts` w zakresie R1-A/R1-B. Pełny kontrakt A–B rewizji 1 obowiązuje. Panel, persystencja kroków, schemat, transporty i uprawnienia są poza zakresem korekty.
- Cursor uruchamia `npm run typecheck`, `npm run build`, `npm test -- src/projects/create-request.test.ts` oraz raportuje rewizję 2, wyniki, zachowanie null i brzmienie zasady historii. Weryfikacja rzeczywistych transportów, pełnego zestawu, panelu i klienta należy do Codexa.
- Codex powtórzy niezależny przebieg DL-049, rozszerzy dowody null na oba transporty, równoważne wznowienia oraz replay, potwierdzi instrukcje w initialize/tools/list i przeprowadzi pełne testy. Po zaliczeniu dokończy A-2 na izolowanej Zimie z właścicielem. Dowody wizualne i lokalne z DL-049 są właściwe w zakresie nieobjętym zmianą.

## Objective

Rejestracja istniejącego projektu dostarcza od razu czytelny opis, aktualny stan, link do repozytorium i dostępny plan z kamieniami milowymi oraz ich rzeczywistym stanem, a agent zapisuje wcześniejsze wydarzenia jako samodzielne wpisy historii. Każdy klient MCP otrzymuje te same wskazówki z serwera.

## Scope

- Wspólne instrukcje MCP dotyczące gromadzenia i podziału treści na pola karty, rejestracji oraz kolejnych aktualizacji.
- Rozszerzenie istniejącego `create_project` o opcjonalne początkowe `plan` i `steps`, zatwierdzane wraz z kartą.
- Wykorzystanie obecnej operacji `append_history_entry` do odtworzenia pojedynczych zdarzeń po rejestracji zgodnie z jej dotychczasową ochroną.

Poza zakresem: usuwanie historii (M-005-TASK-002), zmiany uprawnień do edycji istniejącego planu lub listy kroków, import zbiorczy projektów, konfiguracja klientów, zmiany istniejących danych produkcyjnych i wdrożenie. Panel obecnie zachowuje nowe linie (`white-space: pre-wrap`); do tego zadania wystarczają akapity i listy w zwykłym tekście.

## Completion Boundary And Dependencies

- Zadanie jest kompletne, gdy wspólne instrukcje są widoczne w MCP, nowa karta przyjmuje zatwierdzony plan i kroki oraz ma poprawny licznik i następny krok, a opis i stan zachowują czytelną strukturę.
- Dozwolone obszary: `src/mcp/server.ts`, `src/mcp/create*.ts`, `src/projects/create-request.ts`, `src/projects/repository.ts`, `src/projects/step*.ts` i niezbędne wspólne typy, wąska walidacja i testy domenowe. Wykorzystaj istniejące modele i tabele. Gdy niezbędny jest minimalny wspólny helper do początkowego zapisu kroków, umieść go przy ich repozytorium.
- Granice: transporty, dotychczasowe mechanizmy powiązań i autoryzacji, narzędzia innych operacji, konfiguracje środowisk, repozytoria innych projektów oraz produkcyjna baza na Zimie nie są obszarem implementacji. Brak zmian panelu i migracji jest przewidywany; zgłoś konflikt z istniejącym schematem, jeżeli wystąpi rzeczywista potrzeba zmiany.

## Context And Source Of Truth

- F-003–F-005 w [functional-spec](../../project/functional-spec.md), rozszerzenie M-005 w [architecture](../../project/technical-architecture.md), S-003 w [screen-spec](../../project/screen-spec.md).
- M-004-TASK-004 i M-004-TASK-005 rewizja 4, obydwa zaakceptowane. Obecne tworzenie obejmuje nazwę, rodzaj, status, opis, stan, źródło, kandydatów i linki; `plan` jest obecnie zapisywany jako null, kroki zaczynają się puste. `create_project` nie przyjmuje planu i kroków. Istniejące `append_history_entry` przyjmuje treść jednego wpisu, `update_current_state` zapisuje tekstową wartość pola, `complete_project_step` oznacza istniejący krok jako wykonany.
- Uwagi po produkcyjnej rejestracji `python-sdk` z 2026-12-20: historia wielozdarzeniowa trafiła do jednego wpisu, opis i bieżący stan były długimi akapitami, bieżący stan zawierał plany dalszej pracy, adres repozytorium był w opisie, a plan i kroki nie zostały uzupełnione. Użytkownik pracuje według planów wdrożeniowych także poza formalnym workflow Codex/Cursor.

## Preconditions And Current State

- Aktywny kod bazowy po `ea5f4e4` i DL-048, dokumentacja wdrożenia `8b71dbd`. Schemat 010; produkcja działa na Zimie.
- Przed dostarczeniem nowych klientów obowiązuje aktualizacja wspólnego serwera. Testy implementacji korzystają z lokalnych, syntetycznych danych.

## Temporary Arrangements

None.

## Required Implementation Behavior

### A. Wspólne reguły treści

W `server.instructions` i odpowiednich opisach narzędzi/pól MCP zawrzyj zwięzłe wskazówki po polsku, wspólne dla wszystkich klientów. Nie uzależniaj ich od obecności konkretnego silnika, plików `.codex` ani `.cursor`.

- Po wyraźnym poleceniu rejestracji istniejącego projektu przed przygotowaniem propozycji sprawdź dostępne lokalne materiały: README, dokumentację/specyfikację, plan wdrożenia i status, historię Git oraz rzeczywiste rezultaty. Szukaj planu także w projektach bez formalnego workflow. Informacje muszą wynikać z materiałów lub potwierdzenia właściciela; nie zgaduj dat, wykonania ani adresu.
- `description` — po co jest projekt, jego zakres i główne elementy. Dłuższy opis rozbij na krótkie akapity za pomocą `\n\n`.
- `currentState` (także `update_current_state.value`) — na początku aktualny etap i postęp, następnie tylko najważniejsze potwierdzone rezultaty i istniejące blokady, o ile występują. Używaj krótkich grup, list z `•` lub `-` i nowych linii. Kolejne prace należą do Plan/Kroki, a szczegółowa chronologia do Historii. Przy kolejnych aktualizacjach zachowaj aktualne istotne informacje i usuń z opisu stanu informacje, które straciły aktualność. Przykład (sama treść, bez cudzysłowów):

  ```text
  Etap: przygotowanie materiałów kursu — 2 z 8 modułów gotowe.

  Gotowe:
  • Moduły 1 i 2 z ćwiczeniami oraz sprawdzianem wiedzy.
  • Lokalna platforma czytelnika z zapisem postępu.

  Do zweryfikowania:
  • Jakość oceny LLM dla dłuższych modułów.
  ```

- `links` — jeśli repozytorium ma wiarygodny adres WWW (np. `git remote` lub dokumentacja), umieść go w osobnej pozycji z etykietą „Repozytorium”. Przekształcenie adresu SSH typowego hostingu do HTTPS jest dopuszczalne, gdy docelowy adres jest jednoznaczny. Usuń z adresu dane uwierzytelniające i parametry zawierające sekrety; stosuj zweryfikowany czysty URL. Korzystaj z dotychczasowego mechanizmu dodawania linków w dalszej pracy. Adres zapisany wyłącznie w opisie nie uzupełnia linków karty.
- `plan` — skrót głównych etapów i ich kolejności na podstawie istniejącego planu. `steps` — jedna pozycja na główny kamień milowy, zgodna z kolejnością planu, bez rozpisywania technicznych zadań, commitów ani podzadań. Stan `done` wymaga potwierdzonego wykonania całego kamienia. Kamień w trakcie, niepotwierdzony lub przyszły jest `open`. Plan lub kroki pomiń przy braku wiarygodnego źródła; istniejący projekt może nadal nie mieć planu.
- `append_history_entry` — jedna operacja tworzy jeden samodzielny wpis o istotnym wyniku, decyzji, blokadzie albo spójnym etapie prac. Przy odtwarzaniu istniejącej historii rozdziel istotne wydarzenia, podając ich rzeczywistą datę lub zakres dat w treści (jeżeli są znane). Dopisuj od najstarszego do najnowszego, odczytuj zapisane wpisy i kontynuuj tylko brakujące przy wznowieniu; użyj odrębnych kluczy ponowienia dla różnych wpisów i tego samego klucza przy ponowieniu tego samego wpisu. `createdAt` pozostaje rzeczywistym czasem rejestracji. Nie agreguj wielu odległych etapów w jeden wpis. Rutynowe kolejne aktualizacje dotyczą nowo potwierdzonych rezultatów.
- Utworzenie, powiązanie katalogu i późniejsze dopisanie historii mają dotychczasowe granice zgody. Jeżeli nie ma właściwego powiązania, agent stosuje tryb propozycji; utworzenie karty nie nadaje automatycznie prawa do dalszych zapisów. Po przerwaniu rejestracji agent korzysta z istniejącego ID oraz sprawdza aktualny stan karty przed uzupełnieniem brakujących wpisów.

### B. Rozszerzenie `create_project`

- Dodaj opcjonalne `plan: string | null` oraz `steps: Array<{ text: string; state: 'open' | 'done' }>` do schematu MCP i normalizacji. Brak planu, null i pusty znormalizowany plan mają dotychczasową semantykę pola opcjonalnego. Brak kroków i pusta lista są równoważne. Zastosuj współdzielone ograniczenia tekstu planu i kroku, ścisłą walidację pozycji, stanów, Unicode i nieznanych pól; nie pomijaj błędnej pozycji. Kolejność listy ma znaczenie.
- Pokazuj na istniejącym natywnym formularzu tworzenia dokładny plan i wszystkie kroki w kolejności z czytelnym oznaczeniem „Otwarty”/„Wykonany”. Te same znormalizowane wartości muszą uczestniczyć w decyzji, request state, odcisku oraz atomowym zapisie. Gdy klient nie obsługuje formularza lub zgoda nie została uzyskana, projekt nie powstaje.
- Utrwal plan w polu `plan`, a kroki w istniejącym modelu `project_step` z nowymi stabilnymi ID, pozycjami, początkową wersją 0 oraz wersją kolejności 0. Ustaw rzeczywiste metadane utworzenia i autora z uwierzytelnionego klienta. Dla `done` zapisz wymagane metadane potwierdzonego wykonania (czas zarejestrowania i autora); dla `open` brak metadanych wykonania. Nie twórz dodatkowego polecenia wykonania, ponieważ stan jest częścią zatwierdzonego utworzenia. Początkowa wersja planu ma tę samą semantykę co już wspierane początkowe linki.
- Zapis nowej karty, planu, linków, kroków, decyzji i rejestru tworzenia musi być atomowy. Zwróć pełny aktualny kontekst i prawidłowe `steps.total`, `steps.done` oraz następny pierwszy otwarty krok w odczycie karty/listy. Snapshot efektu zawiera pierwotny plan i listę kroków z ich ID i stanem oraz pierwotny licznik; niezmiennie wraca przy replay nawet po późniejszej edycji. Aktualna karta pozostaje osobnym aktualnym odczytem. Istniejące odpowiedzi i odciski żądań bez nowych danych muszą pozostać kompatybilne (również tworzenie z linkami). Ten sam klucz z innym planem, krokiem, stanem lub kolejnością daje konflikt.
- Zachowaj istniejące zasady deduplikacji, odwołania do źródła, wiązania, potwierdzania i odmowy. Powiązanie nowej karty nadal jest oddzielne. Dane źródłowej karty nie są automatycznie kopiowane. Tworzenie z panelu i działanie poprzednich narzędzi pozostają zgodne z wcześniejszymi kontraktami.

## Constraints And Decision Boundaries

- Kod agenta pracuje lokalnie; serwer dostarcza instrukcje i zapisuje propozycję, nie odczytuje zdalnie repozytorium użytkownika.
- Właściciel może zaakceptować kartę bez planu lub kroków. Nie wymuszamy sztucznego wypełnienia pól.
- Nie wprowadzaj Markdown HTML ani nowych zależności do realizacji samych akapitów/list. Do planu i kroków wykorzystaj istniejące pola, semantykę wersji, typy i walidację.
- Cursor może wybrać lokalną organizację helperów i instrukcji oraz precyzyjne brzmienie komunikatów zachowujące ich semantykę. Potrzeba zmiany architektury, schematu, uprawnień lub obsługi rekonstrukcji dat jest zgłaszana Codexowi.

## Acceptance Criteria

- A-1: instrukcje initialize i opisy narzędzi/pól dostępne klientom zawierają wszystkie zasady A, w szczególności jeden wpis historii na wydarzenie, tylko aktualny stan w `currentState`, odnośnik repozytorium w `links`, plan i kroki na poziomie kamieni milowych. Przykład jest czytelny jako zwykły tekst w panelu.
- B-1: na syntetycznej karcie istniejącego projektu plan z czterema kamieniami i kroki `[done, done, open, open]` zapisują się po jednej akceptacji razem z opisem, bieżącym stanem i linkiem; panel/MCP/lista pokazują 2/4 i trzeci krok jako następny. Przy późniejszym oznaczeniu go jako wykonany następnym staje się czwarty. Przypadki wszystkie `done`, wszystko `open`, puste pola i brak nowych pól są poprawne.
- B-2: odmowa/anulowanie/wygaśnięcie/brak wsparcia formularza, nieprawidłowy krok, nieprawidłowy plan, próba zmiany propozycji podczas wznowienia lub błąd późnego zapisu nie tworzą częściowej karty, kroków ani rejestru sukcesu. Formularz ujawnia całą zatwierdzaną treść. Zapisany efekt przy replay pozostaje identyczny, a zmienione dane dają konflikt. Istniejące żądania z/bez linków i wcześniejsze snapshoty nadal działają.
- A-2: Codex w niezależnej próbie rejestruje syntetyczny projekt na podstawie README, planu i statusu; opis ma akapity, bieżący stan zawiera etapy i stan bez listy następnych prac, repozytorium jest linkiem, plan i kroki mają odpowiedni poziom, kilka datowanych zdarzeń pojawia się jako kilka osobnych wpisów w historii. Ponowienie pojedynczego wpisu nie powiela go. Test używa dotychczasowego kontrolowanego mechanizmu powiązania/zapisu.

## Allowed Cursor Self-Checks

- `npm run typecheck`
- `npm run build`
- Wąskie testy jednostkowe normalizacji/odcisków w `src/projects/create-request.test.ts` i istniejących funkcji domenowych, jeśli zmienione. `npm test -- src/projects/create-request.test.ts` (oraz odpowiednie zmienione wąskie testy domenowe). Cursor może sprawdzić, czy nowe instrukcje i opisy odzwierciedlają A w kodzie.

## Codex Verification Plan

- Samodzielne testy kontraktu MCP, rzeczywistego SQLite, odmowy, replay po ponowieniu, konfliktu każdego nowego pola, zmienionego payloadu i rollback w dwóch transportach; odtworzenie żądania z poprzednim odciskiem i snapshotem.
- Pełny typecheck/build/Vitest; odczyt panelu/karty/listy oraz wizualna kontrola tekstu na szerokim i wąskim ekranie. Potwierdzenie istniejących wersji i autorów wykonanych kroków oraz dalszego wykonania kroku przez MCP.
- Syntetyczny projekt z wiarygodnym planem, statusem, historią Git, zarejestrowany zgodnie z instrukcjami w rzeczywistym kliencie Codex z testowym MCP na izolowanej Zimie. Sprawdzić zawartość formularza, panelu i osobne wpisy. Żadne dane rzeczywistego projektu nie są potrzebne do odbioru.
- Po akceptacji wdrożenie wspólne dla klientów po potwierdzonym snapshotcie produkcji, zgodnie z procedurą w `zima-production.md`. Próby Claude Code i Cursor przypisane są do dalszych zadań M-005.

## Cursor Handoff Format

- Task reference: `M-005-TASK-001`, revision 2.
- Zmienione pliki i zachowanie w A–B, wyniki dozwolonych self-checks.
- Sposób normowania oraz atomowego zapisu planu i kroków, działania przy starszym replay, znane ograniczenia i odstępstwa. Wskazać ewentualne konflikty granic i implikacje dalszych zadań.

## Revision History

- Revision 1 — 2026-12-20: Initial contract following production registration feedback.
- Revision 2 — 2026-12-21: Owner-approved corrections R1-A/R1-B from DL-049; original contract A–B preserved.

## Codex Delivery History

### Verification Result — M-005-TASK-001 / revision 1

- Outcome: changes-required (2026-12-21).
- Scope: kod implementacji ograniczony do MCP, tworzenia i modeli/repozytoriów kroków; schemat 010, panel, konfiguracje i transporty bez zmian. Cursor dodał również testy kontraktu/formularza MCP i repozytorium wykraczające poza wskazaną wąską samokontrolę. Codex ocenił je jako materiał pomocniczy i wykonał własne próby.
- Evidence: `npm run typecheck`, `npm run build`, `npm test` (368/368, 27 plików po umożliwieniu nasłuchu localhost; pierwsza próba w sandboxie miała EPERM dla 10 prób HTTP). Niezależny `node .local-data/verification/m005-task001-r1/probe.mjs` z tymczasowym SQLite, rzeczywistym HTTP na dwóch transportach 2025 i 2026 oraz Chrome: 10/12 prób zaliczonych, 2 niezaliczone opisują tę samą usterkę R1-A. Formularze zawierają pełny plan i stany wszystkich kroków w kolejności; karta z `[done, done, open, open]` pokazuje 2/4, C jako następny, prawidłowe ID, wersje i autora wykonania. Trzy osobne datowane wpisy z zachowaniem pojedynczego efektu retry, wykonanie C przez MCP daje D, edycja planu po utworzeniu nie zmienia pierwotnego snapshotu. Odmowa, anulowanie, brak decyzji, wygaśnięcie, brak obsługi formularza, zmiana planu, stanu, treści lub kolejności w trakcie potwierdzenia, błędna pozycja i wymuszony późny rollback zachowują dane. Odciski i replay dawnego snapshotu bez/z linkami potwierdzone. SQLite `integrity_check=ok`, `foreign_key_check=[]`. Rzeczywisty panel na izolowanym localhost: karta 1440 i 390 px, akapity/stany/kroki 2/4/następny C/link i trzy wpisy oraz lista; sprawdzenie DOM i oględziny obrazów `screens/card-1440.png`, `screens/card-390.png`, `screens/list.png`. Dowody w `.local-data/verification/m005-task001-r1/` poza Git.
- **R1-A (B-1/B-2):** `create_project.plan` ma jawny typ `string | null` i kontrakt równoważności null, braku pola i pustego tekstu. `src/projects/create-request.ts:465` przekazuje wartość do `readOptionalText`, który odrzuca jawne `null` (`:82–87`). W niezależnej próbie zarówno normalizacja, jak i rzeczywiste narzędzie MCP 2026 zwróciły `invalid_input` / `plan must match the shared optional-text rules` dla `plan: null`, przy poprawnej reszcie danych. W efekcie uprawniony właściciel nie może zaakceptować karty bez planu, jeśli klient wysłał prawidłową wartość null. Wymagana korekta: normalizować jawne `null` dla nowego pola `plan` do tego samego wyniku co pominięcie i pusty tekst, zachowując obecną semantykę i walidację starszych pól. W formularzu ma być brak planu, karta ma `plan=null`, kroki mogą być niezależnie podane. Odcisk i payload decyzji identyczne dla trzech równoważnych form, także przy linkach/krokach; replay i wznowienie nie tworzą nowej karty ani nowego formularza. Wąska regresja obejmie jawne null w normalizacji i starsze odciski.
- **R1-B (A-1):** `PROJECT_CONTENT_GUIDANCE` i opis `append_history_entry` określają pojedyncze zdarzenie oraz wznowienie importu historii, lecz brak jawnej ostatniej reguły A dotyczącej zwykłej późniejszej aktualizacji: ma opisywać nowo potwierdzone rezultaty/zmiany od ostatniego zapisu. Doprecyzować tę jedną regułę we wspólnych instrukcjach i opisie narzędzia; dotychczasowe zasady osobnych zdarzeń, dat i identycznego retry zachować. To uzupełnienie kontraktu A, bez zmian działania operacji.
- Limitations: natywna próba Codexa z repozytorium syntetycznym i osobną Zimą (A-2) oczekuje na poprawioną rewizję. Lokalne dowody panelu i historii dotyczą bezpośrednio wykonanego scenariusza, a nie zachowania modelu w natywnym kliencie. Produkcja, konfiguracja agentów i rzeczywiste karty nie były przedmiotem prób.
- Unchanged scope: pozostały kontrakt A–B, autoryzacja, istniejące narzędzia, schemat i panel.
- Verification after revision: ponowić próbę `plan:null` w obu transportach i porównać brak/null/pusty z planem, linkami i krokami; sprawdzić replay i zgodne wznowienie, wcześniejszy fingerprint oraz nową wskazówkę w initialize i tools/list. Powtórzyć pełny lokalny zestaw i niezależną próbę. Po zaliczeniu przeprowadzić natywną rejestrację na izolowanej Zimie zgodnie z A-2.
- Delivery log: [DL-049](../../project/delivery-log.md#dl-049---m-005-task-001--revision-1). Właściciel zatwierdza R1-A i R1-B przed przygotowaniem rewizji 2 przez `cc-task-spec`.



### Verification Result — M-005-TASK-001 / revision 2 — local checks

- Outcome: blocked (2026-12-21), awaiting native isolated Zima acceptance A-2. Both corrections R1-A/R1-B passed.
- Scope: production diff matches task A–B and targeted correction in `create-request.ts`/`server.ts`. Cursor additionally extended handler tests outside the narrow correction self-check; no extra production behavior or migration. The existing panel and schema 010 remain compatible.
- Evidence: `npm run typecheck`, `npm run build`, `npm test` outside sandbox for loopback (371/371 tests, 27 files). Codex independently ran `node .local-data/verification/m005-task001-r2/probe.mjs` (14/14 scenarios, both actual HTTP MCP transports, isolated SQLite). R1-A: absent/null/blank normalize identically; explicit null opens a form and persists null with links and 2/4 steps. Modern cross-resume between all three forms, replay, changed real plan rejection and collision; legacy null acceptance and replay with absent/blank. Old digest and immutable snapshots (with/without links) replay correctly. R1-B: modern `server/discover`, legacy `initialize`, and both `tools/list` descriptions include the new result/decision/blocker rule. Earlier atomic write, date-separated history/replay, follow-on completion, refusal/cancel/unconfirmed/expiry, unsupported form, tampered proposal, malformed input, forced rollback, and Chrome card/list at 1440/390 px passed; `integrity_check=ok`, zero FK errors. Evidence: `.local-data/verification/m005-task001-r2/result.json`, probe and screenshots; prior visual inspection DL-049 remains valid. No product defect detected.
- Native block: HTTPS production `/healthz` returned 200, but noninteractive `ssh -o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=yes root@192.168.0.5 true` returned `Permission denied (publickey,password)`. Only the owner can start the isolated test container from the Zima terminal. Prepared `.local-data/zima-release/project-manager-zima-registration-r2-test.tar.gz` (SHA-256 `82386e2b10d2875240d8034079de58910e6355c04361000323428d43c4ecc78b`) and copied to `/DATA/DockerProjects/project-manager-registration-r2-test/` via mounted share; checksum matched. Script `deploy/zima/registration-r2-test.sh` starts independent test DB, containers and HTTPS 3102 with a control card and disposable token. Created a separate synthetic Git repo `.local-data/verification/m005-task001-r2/registration-fixture/` with README, four-milestone plan, status and three dated commits, native request `NATIVE-REGISTRATION.md`, independent `remote-check.mjs`. No production write or credential change.
- Required owner action: on Zima `cd /DATA/DockerProjects/project-manager-registration-r2-test`, `tar -xzf project-manager-zima-registration-r2-test.tar.gz`, `sudo sh deploy/zima/registration-r2-test.sh`, report `Registration R2 test ready`. Codex then checks endpoint/control and prepares native Codex test client and A-2; owner approves required forms, Codex verifies stored card/history and cleanup. Production rollout awaits acceptance. No correction to Cursor.
- Delivery log: [DL-051](../../project/delivery-log.md#dl-051---m-005-task-001--revision-2--local-checks).


### Native acceptance continuation — 2026-12-22

- Dedicated noninteractive SSH to Zima as `agent` is verified. Package checksum matches DL-051. The account lacks Docker socket access and noninteractive sudo. Owner authentication is pending for the isolated startup; port 3102 is unavailable. Prepared one-time administrative terminal procedure creates the root-controlled test run and exposes only its disposable token to the dedicated account. Local evidence remains valid. [DL-052](../../project/delivery-log.md#dl-052---m-005-task-001--revision-2--resumed-zima-setup).


### Native Zima verification — 2026-12-22

- The first test startup failed on macOS AppleDouble metadata `._001_create_projects.sql` packaged into the migration directory. Codex removed all 168 archive metadata entries, verified a clean 168-member package with precisely 10 migration files (SHA-256 `3555aa9401685980605cfc53b868b9a88f0a290ea49690ad1c9bb891217a8c26`) and transferred it over dedicated agent SSH. Application source remained unchanged. New containers `project-manager-registration-r2-clean-test` and `project-manager-registration-r2-clean-proxy`, test HTTPS 3102, production health 200.
- Native Codex CLI 0.179.0 with temporary test-only MCP configuration registered Course Outline Lab R2 (`5d5fea20-fd05-4892-a0f9-98685aaeb378`) in synthetic Git workspace based on its actual README, plan, status and three dated commits. Agent independently composed structured current state (2/4, ready, in progress, no blockers), repository link, four main milestones in plan order (`done, done, open, open`), and three separate history entries dated 2026-11-02/18 and 2026-12-05. Owner's protected create and subsequent append decisions completed. Independent MCP read matched, control `7bf89400-0529-4a4d-aee2-21c2914d2e78` unchanged. Exact independent history replay returned `replayed` with same three entries. Chrome actual panel at 1440/390 px confirmed content, next milestone, two checked steps, three individual history rows and link. Screenshot and read evidence `.local-data/verification/m005-task001-r2/screens/zima-native-1440.png`, `zima-native-390.png`, `native-card-result.txt`.
- First fixture resulted in a short two-sentence description without paragraph break. For the requirement on longer descriptions used another separate synthetic repo, Workshop Review Studio R2 (`7fd81988-03bb-4bc1-a666-f1ac52c0e5ba`); native Codex produced a complete description in four paragraphs, structured state, repo link and four open milestones in one approved create. Combined independent read/replay `node --use-system-ca .local-data/verification/m005-task001-r2/remote-check.mjs <test-token-file> acceptance` passed, output `native-acceptance-result.json` (test-only data). A-2 content criteria satisfied across the two native scenarios; original contract applies paragraph rules to longer descriptions.
- Outcome remains **blocked** until owner completes final test-only cleanup and verifies ledger/integrity. Dedicated agent SSH can read results but has no Docker privileges. Script `finish-registration-test.sh` uploaded to agent home, owner command `sudo sh /DATA/agent-ssh-home/finish-registration-test.sh`; Codex will retrieve the ledger and check token revocation, test stop and production health. No remaining product correction. [DL-053](../../project/delivery-log.md#dl-053---m-005-task-001--revision-2--native-zima-acceptance-evidence).


### Verification Result — M-005-TASK-001 / revision 2 — final acceptance

- Outcome: accepted (2026-12-22). R1-A/R1-B and A–B are supported by DL-051 (371/371 automated tests, 14/14 independent local scenarios), DL-053 native Codex CLI 0.179.0 registration and separate comprehensive-description fixture, independent read/replay, and real Zima desktop/mobile panel evidence. Both native creates and three append decisions were accepted through their protected client forms. A short two-sentence initial description used one paragraph; the longer native description was independently verified to contain four paragraphs as required by A. All four initial milestones and confirmed progress, separate dated entries, source link and current-state structure verified. No product correction.
- Final isolated ledger fetched independently using dedicated SSH: 3 projects, 10 steps, 4 history entries, 3 create commands, 4 history commands, 2 accepted/consumed MCP create decisions and 3 accepted/consumed MCP write decisions. SQLite `integrity_check=ok`, `foreign_key_check=[]`; control card unchanged. `finish-registration-test.sh` completed token revocation and removed the disposable root/agent copy; local token file removed, runtime-only CLI configuration used, test HTTPS 3102 unavailable and production health 3100 returned 200. Evidence `.local-data/verification/m005-task001-r2/native-ledger-result.json` and prior reports/screenshots. Failed initial test container was already stopped and the separate failed test artifacts remain isolated. Production was not changed during acceptance.
- Delivery decision: task accepted. M-005 stays in-progress; production deployment of the accepted extension and M-005-TASK-002 remain pending. [DL-054](../../project/delivery-log.md#dl-054---m-005-task-001--revision-2--final-acceptance).
