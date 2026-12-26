---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-007
task_ref: M-005-TASK-007
revision: 5
milestone: M-005
created: 2026-12-26
updated: 2026-12-26
sources:
  - docs/mcp-registration-improvements.md
  - docs/project/functional-spec.md
  - docs/project/technical-architecture.md
  - docs/project/screen-spec.md
  - docs/project/implementation-plan.md
  - docs/project/delivery-log.md
related:
  - docs/project/zima-production.md
  - docs/project/design-source/ProjectDetail.tsx
depends_on:
  - M-005-TASK-002
tags: [mcp, history, registration, sqlite]
---

# M-005-TASK-007 - Rejestracja projektu z datowaną historią w jednym formularzu

## Revision 5 — poprawka po DL-073

Właściciel zatwierdził R4-A 2026-12-26. Kontynuuj na bieżącym roboczym dev po rewizji 4, zachowując nieśledzone moduły oraz testy Codexa. Sekcje rewizji 2–4 dokumentują wcześniejsze próby. Bieżący zakres Cursora obejmuje wyłącznie R4-A. Przy odbiorze całego zadania nadal obowiązują pierwotne kryteria A–E.

### R4-A · E — zgodność instrukcji initialize z tools/list

W `src/mcp/server.ts` funkcja createProjectManagerMcpServer obecnie dołącza instrukcję „Powiązanie katalogu” także wtedy, gdy klient nie ma dostępu do narzędzi kontekstu. Uzależnij ten fragment od dokładnie tego samego warunku, który steruje rejestracją get_context_challenge i read_project_context (dostępne tokens, devices, bindings i challenges). Możesz użyć jednego wspólnego warunku dla obu miejsc. Zachowaj obecną logikę rejestracji narzędzi i dostępności zapisu.

| Wariant | Wymagany wynik initialize |
| --- | --- |
| 2 narzędzia, odczyt bez pełnego rejestru powiązań | Zachowaj wyszukiwanie i odczyt karty. Pomiń cały fragment o powiązaniu katalogu wraz z nazwami obu niedostępnych narzędzi. |
| 4 narzędzia, odczyt z obsługą powiązań | Zachowaj wskazówki dla wszystkich czterech narzędzi, w tym oba narzędzia kontekstu. Pomiń instrukcje zapisu. |
| 13 narzędzi, pełny serwer | Zachowaj dotychczasowe instrukcje kontekstu, tworzenia i zmian, reguły jawnej zgody, prefiks 512 znaków i limit 4096 znaków. |

**Granica prac.** Tylko treść instrukcji i jej warunek w `src/mcp/server.ts`. Zachowaj R1–R3, listy i opisy narzędzi, uprawnienia, transporty i formularze. Bez zmian testów, panelu, bazy, dokumentacji, zależności, konfiguracji i wdrożenia. Konflikt zgłoś Codexowi. Jedyne samokontrole Cursora to `npm run typecheck` i `git diff --check`. W raporcie podaj zmieniony plik, zastosowany warunek i wyniki obu kontroli.

**Odbiór Codexa.** Powtórzyć `node_modules/.bin/vitest run src/mcp/server.test.ts src/mcp/guidance.test.ts`, w tym „publishes the read-only instructions without the write and content guidance” i „keeps context guidance”. Porównać rzeczywiste initialize i tools/list dla 2, 4 i 13 narzędzi, również przy niepełnych zależnościach kontekstu. Sprawdzić prefiks i długość instrukcji, powtórzyć typecheck, build, npm test z localhost i plan A–E wraz z pozostałymi próbami z DL-073. Natywne sesje, telefon i izolowana Zima wymagają udziału właściciela przy odbiorze. Implementacja R4-A jest gotowa do rozpoczęcia lokalnie.

## Revision 4 — poprawki po DL-071

Właściciel zatwierdził R3-A i R3-B 2026-12-26. Kontynuuj na bieżącym roboczym dev po rewizji 3, z nieśledzonymi modułami i testami Codexa. Tylko ta sekcja określa bieżące poprawki Cursora. Sekcje rewizji 2 i 3 dokumentują wcześniejsze próby. Kryteria A–E i pełny plan odbioru pozostają wiążące.

### R3-A · D — milisekundy przed epoką Unix

W `src/projects/event-date.ts` popraw formatOwnerDateTime. Dla każdej przyjętej chwili zachowaj ułamek sekundy w zakresie 0–999 również przy ujemnym czasie Unix. Użyj milisekund daty UTC, np. new Date(parsed).getUTCMilliseconds(). Zero pomijaj, pozostałe wartości pokazuj jako trzy cyfry. Dla 1969-12-31T23:59:59.999Z oba formularze mają pokazać 1 sty 1970, 00:59:59.999 UTC+01:00. Dla .001 pokaż .001, dla pełnej sekundy pomiń ułamek. Zachowaj lokalny czas i przesunięcie Warszawy właściwe dla chwili, normalizację, zakres przyjmowanych dat, zgodę i limit UTF-8.

### R3-B · A.1, C — granica walidacji NUL

W `src/projects/history-request.ts` ogranicz nową kontrolę U+0000 do readGroupEntry. Przywróć wspólnemu readHistoryText dotychczasowe zasady z dev sprzed zadania dla readAddHistoryCommand i readCorrectHistoryCommand. Tekst A + U+0000 + B ma dawać w tych dwóch czytnikach taki sam wynik jak przed zadaniem. Bez usuwania znaku lub przepisywania treści. Zachowaj odrzucenie NUL w każdym miejscu dowolnego wpisu grupy przed formularzem i bez zapisu. Działająca walidacja historii początkowej pozostaje obowiązkowa.

**Granica prac.** Tylko dwa powyższe pliki. Zachowaj zaliczone R1-A–D i R2-A/B w obrębie rejestracji i grup. Bez zmian testów, formularzy, panelu, bazy, zależności, dokumentacji i konfiguracji. Konflikt zgłoś Codexowi. Jedyne samokontrole Cursora to `npm run typecheck` i `git diff --check`. W raporcie przypisz wyniki do R3-A i R3-B oraz podaj zmienione pliki.

**Odbiór Codexa.** Powtórzyć regresję „shows positive milliseconds for event times before the Unix epoch” z create.test.ts i próby obu formularzy dla .001, .999 i pełnej sekundy po obu stronach epoki, zmiany czasu oraz 16384/16385 bajtów. Porównać wyniki pojedynczego dodania i korekty z czytnikami sprzed zadania, sprawdzić NUL w obu listach i brak skutków. Powtórzyć DL-067/069, npm test, typecheck, build i pełny plan A–E, w tym zaległe próby z DL-071.

## Revision 3 — poprawki po DL-069

Właściciel zatwierdził R2-A i R2-B 2026-12-26. Kontynuuj na roboczym dev po rewizji 2, zachowując obecną implementację, nieśledzone moduły, testy Codexa i zaliczone R1-A–D. Ta sekcja wyznacza bieżący zakres Cursora. Ograniczenia poprzednich prób poniżej stanowią zapis historyczny. Przy odbiorze całości obowiązują pierwotne A–E.

### R2-A · A.1, C, D — walidacja tekstu przed formularzem

- W `src/projects/create-request.ts` (readCreateHistoryEntry) i `src/projects/history-request.ts` (readGroupEntry) odrzuć U+0000 w dowolnym miejscu text każdego elementu history. Zarówno create_project, jak i append_history_entries mają zwrócić invalid_input dla całej propozycji przed otwarciem formularza i bez zapisu domenowego. Nie usuwaj znaku ani nie skracaj treści. Zachowaj poprawne teksty wielowierszowe i limit 4000 punktów Unicode.
- Dotyczy też drugiego i dalszych elementów po prawidłowym wpisie. Zachowaj walidację pojedynczego append_history_entry i korekt korzystających ze wspólnego czytnika.

### R2-B · D — jednoznaczna chwila w obu formularzach

- W `src/projects/event-date.ts` popraw wspólny formatOwnerDateTime używany przez create_project i append_history_entries. Pokaż lokalną datę i czas Europe/Warsaw z przesunięciem UTC właściwym dla chwili zdarzenia. Uwzględnij sekundy i niezerowe milisekundy. Przy braku daty zachowaj „czas zapisu”, a dla samego dnia dotychczasowe południe w Warszawie.
- Dwa wpisy z tą samą treścią dla 2024-10-27T02:30:00+02:00 i 2024-10-27T02:30:00+01:00 muszą być rozróżnialne w obu komunikatach. Przykładowy zapis: 02:30:00 UTC+02:00 i 02:30:00 UTC+01:00. Zachowaj rozróżnienie również dla chwil różniących się wyłącznie sekundami lub milisekundami.
- Zmiana dotyczy prezentacji. Zachowaj normalizację UTC, odciski żądań, powiązanie zgody z chwilą i kontrolę 16 KiB UTF-8 całego końcowego komunikatu. Nie obcinaj tekstu. Dopuszczalne dodatkowo wyłącznie `src/mcp/create-tools.ts` i `src/mcp/write-tools.ts`, jeśli integracja wspólnego formatowania tego wymaga.

**Granica prac.** Tylko pięć wymienionych plików produkcyjnych. Zachowaj schemat, uprawnienia, panel i pozostałe operacje. Bez zmian testów, dokumentacji, zależności i konfiguracji. Konflikty zgłoś Codexowi. Uruchom tylko `npm run typecheck` i `git diff --check`. W raporcie podaj pliki i wynik osobno dla R2-A i R2-B.

**Odbiór przez Codex.** Powtórzyć trzy regresje DL-069 w create.test.ts i write.test.ts oraz R1-A–D. Sprawdzić NUL na początku, w środku i na końcu, brak otwartej zgody i zapisów, oba komunikaty podczas zmiany czasu oraz różnice sekund i milisekund, dokładnie 16384 i 16385 bajtów po formatowaniu. Powtórzyć pełny plan A–E poniżej.

## Revision 2 — poprawki po DL-067

Właściciel zatwierdził R1-A–D 2026-12-26. Punktem wyjścia jest obecna robocza implementacja rewizji 1 na dev wraz z nieśledzonymi plikami. Zachowaj ją i testy Codexa. Poniższe ograniczenia zawężają bieżącą pracę Cursora do czterech poprawek. Pierwotne A–E nadal obowiązują przy odbiorze całości.

| Poprawka | Miejsce i wymagany wynik |
| --- | --- |
| R1-A · B.1 | `src/projects/create-request.ts`, `readHistoryUnavailableReason`. Pominięcie pola pozostaje dozwolone. Jawnie przekazane puste lub białe znaki po trim dają `invalid_input` przed formularzem również przy poprawnych wpisach. Zachowaj limit 500 i wykluczanie wariantów. |
| R1-B · B.1 | `src/mcp/create.ts`, typ odpowiedzi i `missingRegistrationHistory`. Dla nowego ongoing bez wpisów i powodu zwróć `needs_clarification`, `reason: missing_history` oraz niepusty tekst `next` na głównym poziomie wyniku. Poleć sprawdzić źródła i przesłać history albo, gdy źródeł brak, historyUnavailableReason. Zachowaj detail, pierwszeństwo trwałego replay i brak formularza przy tym braku. |
| R1-C · B.4 | `src/projects/repository.ts`, `StoredCreateSnapshot` i `storedCreateEffect`. Zachowaj brak klucza historyEntryIds w dawnym snapshot przy ponowieniu. W nowych snapshotach zachowaj przekazaną listę, także pustą, i walidację ID. Oddzielny wynik MCP nadal używa pustej listy dla starego zapisu. Bez przepisywania bazy, zmiany odcisków lub odtwarzania ID z bieżącej karty. |
| R1-D · E | `src/mcp/server.ts`, instrukcje initialize. Usuń tworzenie karty z listy samodzielnych operacji. Każde create_project wymaga jednej jawnej decyzji obejmującej kartę i historię również w trybie bound. Zachowaj zasady bieżących zapisów, wariant odczytu, prefiks 512 i limit 4096. |

Tylko wymienione cztery pliki produkcyjne. W razie konfliktu zakresu zgłoś go Codexowi. Obowiązują dotychczasowe dwie samokontrole. W raporcie przypisz każdej poprawce zmienione miejsce i rezultat. Codex najpierw powtórzy regresje z src/mcp/create.test.ts i src/mcp/guidance.test.ts z DL-067, potem wykona pełny plan weryfikacji poniżej.

## Objective

Po poleceniu „Dodaj ten projekt do bazy” właściciel zatwierdza całą kartę wraz z historią jedną decyzją. Ten sam format zdarzeń pozwala uzupełnić istniejącą kartę jedną grupą. Panel i MCP pokazują najnowsze wydarzenia na górze.

## Scope

In scope:

- Jeden wspólny kontrakt wpisów przy tworzeniu i uzupełnianiu, walidacja, formularze, transakcje, migracja, odczyt dat i instrukcje dla agentów.

Out of scope:

- Ręczne sortowanie, edycja dat w panelu, automatyczne przerabianie istniejących kart, masowy import projektów, zmiany zasad pojedynczego zapisu, korekty lub usuwania.

## Completion Boundary And Dependencies

- This task is complete when: serwer i panel realizują A–E na wspólnych danych, a Codex zweryfikował wersję lokalnie i na izolowanej Zimie. Odbiór przez cc-task-verify.
- Deliberately deferred: po akceptacji osobne wdrożenie przez Codex z właścicielem i zgodnym helperem. Formalne próby klientów należą do M-005-TASK-003 (Claude Code), 004 (Cursor), 005 (Codex i odbiór końcowy).
- Permitted source areas: migracja SQL 012 w migrations/, src/projects/ (create-request, repository, history, history-request, history-repository, project), src/mcp/ (server, create, create-tools, create-confirmations, read, write, write-tools, write-confirmations, challenges, attestation oraz bezpośrednio potrzebne typy i walidatory tych operacji), src/mcp-device.ts wyłącznie obsługa celu, web/src/api.ts i komponenty HistorySection, historyEditing, useHistoryEditing. Dozwolone lokalne moduły wspólne dat i grup historii w tych katalogach.
- Forbidden changes: wcześniejsze migracje, testy i fixtures, dokumentacja, zależności, konfiguracja klientów, środowiska i bazy użytkownika, wdrożenie, style, pozostałe widoki, mechanizm powiązań i poświadczeń poza dodaniem celu. Bez commitów.

## Context And Source Of Truth

- [Decyzje właściciela](../../mcp-registration-improvements.md) §1, 4, 6–7 oraz [specyfikacja](../../project/functional-spec.md) F-001, F-004, F-005. Niniejszy zakres zastępuje pojedyncze odtwarzanie z TASK-001. Obowiązują nazwy z repozytorium: kind ongoing/idea, currentState, links, plan, steps.
- [Architektura](../../project/technical-architecture.md) ADR-003–005, uzupełnienia M-005, macierz testów i zasobów. Wzorce commitConfirmed, createProjectInTransaction, update_project_context, readHistory i compareHistoryEntries. Odczytać także schematy 006, 009–011.
- [S-003](../../project/screen-spec.md), VR-005/006, [ProjectDetail](../../project/design-source/ProjectDetail.tsx) i pm.css obok, sekcja Historia, wiersz zwykły i skorygowany, potwierdzenie usunięcia według TASK-002. Zmieniamy źródło daty w obecnych elementach.

## Preconditions And Current State

- [Plan M-005](../../project/implementation-plan.md), dev 6126997, TASK-001, 006 i 002 accepted. [DL-066](../../project/delivery-log.md#dl-066---m-005-task-002--revision-4--final-acceptance) zamyka próby usuwania. Wdrożenie 011 potwierdzone w [rejestrze Zimy](../../project/zima-production.md). Zachować izolację kart, konflikty i bezpieczne ponowienie po usunięciu.
- Obecnie 12 narzędzi, tworzenie bez historii, jeden wpis na komendę. Node 26.8.1 i npm 11.19.0 według package.json. Implementacja lokalna bez kont klientów i dostępu do Zimy.

## Temporary Arrangements

None.

## Required Implementation Behavior

### A. Dane i data wpisu

1. Oba narzędzia przyjmują history jako tablicę obiektów {text, occurredAt?}. Jeden wynik, decyzja, blokada lub etap na wpis. Odrzucaj nieznane pola, puste lub wadliwe elementy i przekroczenie dotychczasowej walidacji tekstu (4000 punktów Unicode). Całość sprawdź przed formularzem. Agent przygotowuje propozycję od najstarszego. Zachowaj przekazaną kolejność, bez automatycznego łączenia ani dzielenia treści.
2. occurredAt przyjmuje poprawny dzień YYYY-MM-DD lub pełną datę ISO z godziną, minutą, sekundą, opcjonalnymi milisekundami i Z albo przesunięciem ±HH:MM. Dzień przelicz na lokalne 12:00 Europe/Warsaw z właściwą zmianą czasu. Pełny czas zachowaj jako tę samą chwilę. Sprawdź kalendarz, odrzuć czas bez strefy i dzień późniejszy od dzisiejszego w Warszawie. Dla przedziału podaj w treści cały zakres i w polu udokumentowany dzień końca. Przy braku pewnego dnia pomiń pole. Bez parsowania prozy i zgadywania. Data znana pozostaje też w treści.
3. Migracja 012 dodaje nullable occurred_at do project_history_entry. created_at pochodzi z zegara serwera przy zapisie, tak jak autor i źródło z uwierzytelnionego klienta MCP. Czasy UTC w dotychczasowym formacie ISO. Brak daty daje NULL i efektywny czas createdAt. Bez przepisywania starych danych. Dla listy na istniejącej karcie dodaj osobny trwały rejestr poleceń grupowych z kluczem klient + operacja + idempotencyKey, projektem, odciskiem, niezmiennym wynikiem z ID wpisów i czasem zapisu. Zachować integralność FK i dotychczasowe rejestry.
4. Wspólny widok wpisu rozszerz o occurredAt (UTC lub null), zachowaj createdAt. Stare snapshoty bez pola czytaj jak brak daty. Karta, MCP i lokalne scalanie odpowiedzi panelu sortują malejąco po occurredAt ?? createdAt, następnie ID rosnąco. Ta data trafia do tekstu i dateTime wiersza oraz potwierdzenia usunięcia. Korekta zachowuje datę wydarzenia i swój rzeczywisty czas. Aktywność dashboardu, wersje, decyzje i audyt zachowują czas operacji. Dotychczasowe pojedyncze wpisy zachowują czas zapisu.

### B. Rejestracja

1. Rozszerz create_project o history oraz historyUnavailableReason (opcjonalny niepusty tekst do 500 znaków po trim). Dla ongoing wymagaj dokładnie jednego z dwóch wariantów: niepusta historia albo jawny powód braku źródeł. Pusta lista oznacza brak wpisów. Brak obu zwraca needs_clarification z konkretnym next przed formularzem. Dla idea historia opcjonalna, powód niedozwolony. Zachowaj wymagania statusu, stanu, źródła i rozpoznawania duplikatów. Agent nie klasyfikuje prowadzonego projektu jako pomysłu w celu ominięcia walidacji.
2. Dla wyjątku decyzja właściciela w tym samym formularzu wprost obejmuje rejestrację bez historii wraz z powodem. Sam argument agenta nie stanowi zgody. Zachowaj pole decision i dotychczasowe reguły wznowienia.
3. Jedna transakcja obejmuje utworzenie wszystkich części, odrębne wpisy v1 z własnymi ID, niezmienny wynik, decyzję i jej zużycie. Użyj wspólnego zapisu wpisów wewnątrz transakcji, bez serii wywołań MCP. Zachowaj odpowiedź utworzenia i aktualną kartę, dodaj uporządkowane ID wpisów do nowego wyniku. Panelowe tworzenie bez nowych wymagań.
4. Dla żądań bez nowych pól zachowaj dawny odcisk i kształt starego wyniku. Po uwierzytelnieniu i normalizacji sprawdź trwałe ponowienie przed nowym warunkiem historii, również dla dawnych ongoing. Nowe wykonanie starej propozycji bez historii podlega nowym regułom. Niezakończony formularz niespełniający warunków wymaga nowej propozycji.

### C. Uzupełnienie istniejącej karty

- Dodaj append_history_entries jako 13. narzędzie z history (minimum jeden wpis), projectId, idempotencyKey, mode i poświadczeniem według update_project_context. Dokładne ID po odczycie karty, dopisuj tylko brakujące wydarzenia. Każdy status wymaga jednego formularza dla całej grupy, także bound. Osobny cel append_history_entries w challenge, poświadczeniu i lokalnym pomocniku. W propose bez pomocnika i tworzenia powiązania. Zachowaj append_history_entry i jego dotychczasowe uprawnienia.
- Jeden wpis wadliwy unieważnia całość. Zapis osobnych wierszy, wynik komendy i zużycie zgody w jednej transakcji. Zwróć efekt z uporządkowanymi ID i osobno aktualną kartę. Brak zmian pozostałych pól. Wpisy podlegają dotychczasowym korektom i logicznemu usuwaniu.

### D. Zgoda, rozmiar i błędy

- W obu operacjach pokaż w natywnym formularzu pełną dotychczasową propozycję, projekt, liczbę pozycji, każdą ponumerowaną treść i datę z godziną w Warszawie lub „czas zapisu” dla braku daty. Oddziel wpisy czytelnie, zachowaj wielowierszowość i czytelność decyzji. Formularz ma ujawniać cały zapisywany zakres.
- Zachowaj limit transportu 64 KiB. Dla nowych propozycji z historią ogranicz cały komunikat formularza do 16 KiB UTF-8 jako początkowy budżet do próby w klientach. Powyżej zwróć invalid_input przed otwarciem, z informacją o rozmiarze i potrzebie zwięzłego opisania zdarzeń. Bez cichego obcinania, pomijania zdarzeń, automatycznego podziału czy dodatkowych zgód. Nie zmieniaj limitów dotychczasowych pól i starych operacji.
- Zwiąż zgodę z pełną znormalizowaną propozycją, każdą datą, kolejnością, powodem wyjątku, operacją, klientem i kluczem. W grupie ponownie sprawdź projekt, status i wersję statusu, tryb oraz aktualność wymaganych uprawnień jak w chronionej zmianie kontekstu. Zmiana propozycji zamyka zgodę. Odmowa, anulowanie, brak obsługi, wygaśnięcie, odwołanie dostępu i awaria pozostawiają zero skutków domenowych. Zachowaj dotychczasowy zapis decyzji.
- Identyczne skuteczne ponowienie także po restarcie i konkurencyjnym żądaniu zwraca ten sam efekt bez nowej zgody. Zmieniona treść, data lub kolejność pod tym samym kluczem daje idempotency_conflict. Ponowienie po korekcie lub usunięciu nie przywraca treści do bieżącej karty. Nie ujawniaj treści wpisów w logach błędów.

### E. Instrukcje

- W pełnej odpowiedzi initialize celuj w 2000 znaków, maksimum 4096. Pierwsze 512 obejmuje cel, jawne polecenie, search_projects, sprawdzenie źródeł, jedno create_project z historią, opcjonalność powiązania i propose dla późniejszych zmian bez powiązania. Zachowaj poprawność wariantów serwera z ograniczoną listą narzędzi.
- W opisach narzędzi i pól zachowaj reguły jakości TASK-001 i 006, w tym odróżnienie stanu, planu, kroków i nowych rezultatów, linki bez sekretów, wiarygodne źródła i daty. Opisz różnice między rejestracją, grupą i bieżącym wpisem. Przy braku powiązania dokończ zapis formularzem. Nie nakazuj konsoli ani automatycznego wiązania. Przenieś rzadkie instrukcje naprawcze do odpowiedzi narzędzi. Zachowaj dotychczasowe kody i obsługę potwierdzeń.

## Constraints And Decision Boundaries

- SQLite, wspólny serwer dla klientów, istniejące mechanizmy MCP, autoryzacji i transakcji. Utrzymać zgodność 011→012, poprzednie transporty i helper dla dawnych celów.
- Cursor may decide: lokalny podział funkcji i typów oraz redakcja polskich komunikatów w określonym zakresie.
- Cursor must escalate: konflikt z uprawnieniami, schematem, integralnością lub wymaganiami formularza, konieczność nowej zależności, zmiany limitu transportu albo decyzji UX. Zgłosić rozbieżność z dawnymi testami Codexowi.

## Acceptance Criteria

- A (lokalne, F-004 i AC-007/008). Ten sam import z różnych dni, z godziną, bez godziny, bez daty i przy remisie daje zgodną historię w panelu i MCP. Starszy wpis trafia pod nowszy także po korekcie i odświeżeniu.
- B (lokalne, F-001, AC-016/017/024). Jedna akceptacja tworzy pełną kartę z osobnymi wpisami. Brak historii ongoing wymaga wyjaśnienia. Jawny wyjątek i pomysł bez historii działają. Zachowana kontrola możliwych duplikatów, rozróżnienie źródła i osobne powiązanie.
- C (lokalne, F-005, AC-021). Grupa na istniejącej karcie wymaga jednej decyzji i daje wszystkie wpisy w obu trybach. Pojedynczy zapis zachowuje obecny przebieg.
- D (lokalne, AC-017/020). Odmowa, błędny element, podmiana, utrata uprawnienia i awaria nie zostawiają częściowego zapisu. Ponowienie po utracie odpowiedzi daje jeden trwały efekt. Dane 011 pozostają czytelne.
- E (lokalne, decyzje §6–7). Klient otrzymuje skróconą instrukcję, samodzielny opis rejestracji, 13 narzędzi w pełnym trybie oraz konkretne wskazówki przy brakach. Pełna lista mieści się w sprawdzonym formularzu dla reprezentatywnego projektu.

## Allowed Cursor Self-Checks

- Wyłącznie npm run typecheck i git diff --check. Zgłoś wyniki obu.
- Cursor nie tworzy ani nie uruchamia testów odbiorowych, integracyjnych, regresji, E2E, aplikacji, prób migracji, klienta, dostępności, wyglądu ani wydania. W tym zadaniu Codex przejmuje także automatyczne testy domenowe i SQLite z macierzy architektury.

## Codex Verification Plan

- Acceptance scenario source: A–E powyżej, DL-066 i decyzje właściciela §7. Codex wykonuje niezależny przegląd zmian i przygotowuje trwałe regresje Vitest w testach MCP guidance/server/create/write, historii, migracji i współdzielonych odczytów. Zaktualizuje zależne założenia o 12 narzędziach, starych instrukcjach i nowych żądaniach ongoing. Zachowa prawdziwe stare fixtures dla replay.
- A: porównać czasy UTC i prezentację zimą i latem, prawidłowy dzień przestępny, błędne daty, zakres, remis, datę przyszłą, stary wpis i późniejszą korektę. Sprawdzić SQL, kartę, MCP, aktywność i scalenie po usuwaniu.
- B–D: świeża i migrowana baza, dwa tokeny, oba transporty obsługiwane w repo, wszystkie statusy, własny i obcy cel, niepowiązany katalog, brak formularza, odmowa, anulowanie, wygaszenie, zmiana kolejności i treści podczas wznowienia, wyścig i błąd w środku grupy. Porównać transakcje, rejestry, stare odciski, replay po restarcie i usunięciu. Sprawdzić integralność, FK i przywrócenie snapshotu.
- E: test rzeczywistych initialize i tools/list, prefiks 512, twardy limit 4096, opisy pól, pełny formularz przy granicy budżetu i odrzucenie przekroczenia. Próba natywna Codex i Claude Code z ustawieniami domyślnymi na syntetycznej karcie, sprawdzenie pełnej widoczności ostatniej pozycji i liczby decyzji. Udokumentować ograniczenie klienta, jeśli wystąpi.
- Checks Codex will run: npm run typecheck, npm test, npm run build, niezależne próby HTTP/MCP i Playwright, axe, klawiatura, porównanie VR-005/006 przy 390, 768, 1280 i 1440 px w obu motywach oraz Safari na telefonie.
- Environment readiness: Codex przygotowuje izolowane SQLite 011 i 012, dane syntetyczne, Node i npm z package.json, Chromium, testowe tokeny i pomocnika. Właściciel udostępnia natywne sesje, decyzje, telefon i administrację izolowaną Zimą z HTTPS, snapshotem i restartem. Dowody poza danymi produkcyjnymi. Produkcja i formalny odbiór trzech klientów mają osobne przebiegi.

## Cursor Handoff Format

- Task reference: M-005-TASK-007, revision 5.
- Zmienione pliki i spełnione kryteria A–E.
- Samokontrole z wynikami, odstępstwa, ryzyka, założenia, konflikty i konsekwencje dla dalszych prac.
- Użyte rozwiązania tymczasowe i ich właściciel, jeśli wystąpiły.

## Revision History

- Revision 1 — 2026-12-26. Pierwszy kontrakt po próbach Claude Code i decyzji właściciela o datach wydarzeń.

- Revision 2 — 2026-12-26. Po zgodzie właściciela na cztery regresje DL-067 doprecyzowano walidację, wskazówkę dla agenta, zgodność 011 i zgodę w instrukcji MCP. Zakres produktu i kryteria odbioru A–E zachowane.

- Revision 3 — 2026-12-26. Po zatwierdzeniu R2-A/B z DL-069 ograniczono kolejną próbę do walidacji NUL i jednoznacznego czasu w formularzach. Zachowano kryteria A–E i podział odpowiedzialności.

- Revision 4 — 2026-12-26. Po zgodzie właściciela na R3-A/B z DL-071 zawężono prace do ułamków sekund przed epoką Unix i przywrócenia walidacji pojedynczych operacji. Zachowano pierwotne A–E i historię poprzednich prób.

- Revision 5 — 2026-12-26. Właściciel zatwierdził R4-A z DL-073. Sprzeczność instrukcji z dostępnymi narzędziami wymaga powrotu do server.ts w ramach pierwotnego E. Pozostałe kryteria i odpowiedzialność za odbiór zachowane.

## Codex Delivery History

### Verification Result — M-005-TASK-007 / revision 1

- Outcome: changes-required
- Evidence: 2026-12-26, DL-067, dev 6126997. Brak osobnego raportu Cursor. Oceniono roboczą implementację, wcześniej przygotowane dokumenty wydzielono. src/db/migrations.ts wykracza poza literalną listę plików o jeden wymagany wpis 012, zgodny z A. Bez zmian poprzednich migracji. npm run typecheck i npm run build OK. Po dostosowaniu dawnych fixtures ongoing i asercji przez Codex oraz dodaniu trwałych regresji npm test z localhost dało 388/392 w 29 plikach. Pierwsze błędy listen EPERM ustąpiły po umożliwieniu nasłuchu. Przeszły m.in. migracja, realne initialize i tools/list (13 narzędzi, limit 4096 i prefiks 512), daty zimowe i letnie, zapis początkowy z ponowieniem oraz grupa w bound i propose.
- Required correction:
  - R1-A (B.1). src/projects/create-request.ts:492 zamienia przekazany powód z samych spacji na null. W teście „requires a nonblank reason” ongoing z historią i takim powodem przechodzi parsowanie. Jawnie podane puste uzasadnienie po trim musi być odrzucone przed formularzem. Zachować opcjonalność pominiętego pola.
  - R1-B (B.1). src/mcp/create.ts:418 zwraca missing_history z opisem detail, bez wymaganego next. Test „gives an explicit next action” wymaga konkretnej wskazówki w next przy needs_clarification przed formularzem. Powinna prowadzić do sprawdzenia źródeł i przekazania wpisów lub jawnego powodu ich braku.
  - R1-C (B.4). src/projects/repository.ts:520–566 dokłada historyEntryIds: [] do dawnego snapshotu. Test „preserves the original 011 snapshot shape” usuwa klucz ze składowanego wyniku i ponawia tę samą komendę. Wynik replay musi zachować dawny kształt snapshotu, z obsługą ID nowych zapisów osobno.
  - R1-D (E). src/mcp/server.ts:510 wymienia utworzenie karty wśród operacji samodzielnych, a wiersz 513 mówi o zgodzie. Test initialize w guidance.test.ts potwierdza sprzeczność. Ujednolicić instrukcję tak, by utworzenie zawsze wymagało formularza także w katalogu powiązanym. Zachować reguły pojedynczego postępu.
- Unchanged scope: rewizja 1 A–E, wdrożenie i konfiguracje klientów poza zakresem. Testy pozostają po stronie Codexa.
- Verification after revision: powtórzyć cztery regresje i komplet kontroli. Do wykonania pozostaje pełna macierz A–E, w tym rzeczywisty replay z 011, wyścigi, awarie, granice rozmiaru, niezależne HTTP/MCP, porównanie VR-005/006, Playwright, axe, klawiatura, Safari, formularze w klientach oraz izolowana Zima z odtworzeniem i restartem. Brak dowodów odbioru tych prób w R1.
- Next action: zgoda właściciela na R1-A–D, potem cc-task-spec dla rewizji 2.

### Verification Result — M-005-TASK-007 / revision 2

- Outcome: changes-required
- Evidence: 2026-12-26, DL-069. Brak osobnego raportu Cursor. Na dev zachowano bazę roboczą R1 z DL-067 i testy Codexa. Poprawki R1-A–D widoczne w czterech wskazanych plikach. Bez oddzielnego checkpointu R1 atrybucję oparto na stanie z DL-067 i DL-068. node_modules/.bin/vitest run src/mcp/{create,guidance}.test.ts 23/23, npm run typecheck i npm run build OK. npm test po umożliwieniu nasłuchu localhost 392/392. Po dodatkowych regresjach Codexa 396/399 w 29 plikach. Próby podmiany kolejności zamknęły zgodę dla planned, active, paused i done. Wszystkie cztery regresje R1 przeszły.
- Required correction:
  - R2-A (A.1, C, D). src/projects/create-request.ts:436 i src/projects/history-request.ts:206. Tekst z pojedynczym U+0000 przechodzi oba parsery. W lokalnym beginWrite z propose i listą Start oraz U+0000 otwarto formularz. Po accepted wystąpiło CHECK length(trim(original_text)) > 0 i unavailable, liczba wpisów pozostała zerowa. Odrzucić NUL w każdym miejscu tekstu historii początkowej i grupowej jako invalid_input przed formularzem, zachować dotychczasowe reguły pojedynczego wpisu. Regresje „refuses embedded NUL” i „rejects a group that SQLite cannot store”.
  - R2-B (D). src/projects/event-date.ts formatOwnerDateTime, używane przez src/mcp/create-tools.ts:201 i src/mcp/write-tools.ts:170. Test „distinguishes both occurrences” wykazał identyczne pełne komunikaty dla 2024-10-27T02:30:00+02:00 i 2024-10-27T02:30:00+01:00 mimo różnych zapisów UTC 00:30 i 01:30. Zmiana chwili przy wznowieniu została prawidłowo odrzucona. Pokazać w obu formularzach jednoznaczny czas warszawski z przesunięciem UTC oraz zachować sekundy i niezerowe milisekundy pełnego czasu, aby właściciel widział zatwierdzaną chwilę. Sprawdzić budżet po formatowaniu.
- Unchanged scope: poprawki dotyczą pierwotnego A–E poza czterema plikami dozwolonymi w R2. Wymagają decyzji właściciela przed kolejną rewizją. Bez zmiany uprawnień, schematu, wdrożenia i kontraktów klientów. Testy po stronie Codexa.
- Verification after revision: npm test z localhost, granice 16 KiB, oba formularze, pełny plan A–E. Nadal niepotwierdzone m.in. kompletne odtworzenie i restart 011→012, wyścigi i wszystkie warianty awarii, niezależne HTTP/MCP, Playwright, VR-005/006, axe, klawiatura, Safari, natywne sesje Codex/Claude Code i izolowana Zima. Właściciel udostępnia sesje, urządzenie i środowisko zgodnie z planem. Codex wykonuje odbiór.
- Next action: zgoda właściciela na R2-A/B przed cc-task-spec dla rewizji 3.

### Verification Result — M-005-TASK-007 / revision 3

- Outcome: changes-required
- Evidence: 2026-12-26 DL-071. dev, status wejściowy ready-for-cursor, revision 3. Brak odrębnego raportu Cursor. Porównanie roboczej bazy DL-069/070 z bieżącym kodem wskazuje zmiany w create-request.ts, history-request.ts i event-date.ts w zakresie dopuszczonych plików. Bez osobnego checkpointu R2 nie można przypisać autorstwa całego diffu. Dokumenty, testy Codexa i pozostałe zmiany z poprzednich prób wyodrębniono przy przeglądzie.
- Evidence: node_modules/.bin/vitest run src/mcp/{create,write,guidance}.test.ts 69/69 przed rozszerzeniem (R1-A–D i trzy regresje DL-069 przeszły). npm run typecheck, npm run build i git diff --check OK. Dodane przez Codex testy „R3 create” i „R3 write” wywołujące oba handlery z testową SQLite przeszły 2/2. U+0000 na początku, w środku i na końcu po poprawnych elementach nie otwiera zgody i nic nie zapisuje. Warszawa 27.10.2024 02:30 z UTC+02:00 i UTC+01:00, sekundy i .001 widoczne w obu komunikatach. Wielowierszowy tekst zachowany. Dla obu operacji 16384 bajty UTF-8 przyjęte, 16385 odrzucone. Pełne npm test z localhost 401/402, 29 plików. Jedyna porażka to nowa trwała regresja historycznej daty.
- Required correction:
  - R3-A (R2-B, D). src/projects/event-date.ts:246–247. Przyjęta chwila 1969-12-31T23:59:59.999Z daje w createConfirmationMessage „1 sty 1970, 00:59:59.0-1 UTC+01:00”. Oczekiwane 00:59:59.999 UTC+01:00. Odwzorowanie parsed % 1000 zwraca -1. Zachować rzeczywistą dodatnią część ułamkową sekundy 000–999 również dla chwil przed epoką w obu formularzach, nadal pomijać zerową część. Regresja src/mcp/create.test.ts „shows positive milliseconds for event times before the Unix epoch”. Nie ograniczać zakresu do dat po 1970.
  - R3-B (R2-A, granica zmiany). src/projects/history-request.ts:100,148,164,227. U+0000 sprawdzany we wspólnym readHistoryText zmienia też pojedyncze dodanie i korektę. Porównanie z git show HEAD:src/projects/history-request.ts:67–76: poprawny UTF-16 A + U+0000 + B przechodził regułę trim i długości. W zbudowanym module readAddHistoryCommand({text}) i readCorrectHistoryCommand({text,expectedVersion:1}) zwracają undefined. Zachować dawną walidację tych dwóch ścieżek, ograniczyć nowy warunek do grup i historii początkowej. Ewentualna zmiana dotychczasowych operacji wymaga osobnej decyzji właściciela.
- Unchanged scope: R1-A–D, walidacja nowych list, godzina warszawska, limit UTF-8, kryteria A–E i podział odpowiedzialności. Bez zmian bazy, panelu i uprawnień. Testy po stronie Codexa.
- Verification after revision: powtórzyć npm test, typecheck, build, oba formularze dla .001, .999 i pełnej sekundy po obu stronach epoki, R1 i R2, pojedynczy wpis i korektę wobec poprzedniego czytnika. Do odbioru nadal wymagany pełny plan A–E. Nie potwierdzono kompletnej macierzy wyścigów, awarii, migracji z restartem i odtworzeniem, niezależnych prób HTTP/MCP, Playwright, porównań VR-005/006, axe, klawiatury, Safari, natywnych formularzy ani izolowanej Zimy. Codex odpowiada za próby, właściciel za sesje, telefon i dostęp do Zimy. Bez wdrożenia i commitu.
- Next action: zgoda właściciela na R3-A/B przed cc-task-spec dla rewizji 4.

### Verification Result — M-005-TASK-007 / revision 4

- Outcome: changes-required
- Evidence: DL-073, 2026-12-26. Wejście ready-for-cursor, rewizja 4 na dev 6126997. Brak osobnego raportu Cursor i oddzielnego commitu R3. Zakres określono względem DL-071/072 i bieżących plików. Zmiany w formatOwnerDateTime oraz readGroupEntry i readHistoryText są zgodne z zakresem dwóch plików. Wcześniejsza baza robocza, migracja, testy Codexa i dokumentacja pozostają oddzielne od poprawek Cursora. Brak dowodu na przypisanie całego diffu do tej próby.
- R3-A i R3-B przeszły. npm run typecheck, npm run build, git diff --check OK. node_modules/.bin/vitest run src/mcp/{create,write,guidance}.test.ts 72/72. Testy Codexa obu formularzy rozszerzone o 31 grudnia 1969 i 1970, 23:59:59Z oraz .001 i .999, przesunięcia warszawskie, NUL w trzech pozycjach oraz 16384/16385 bajtów. W Node porównano dist/projects/history-request.js z git show HEAD:src/projects/history-request.ts po stripTypeScriptTypes dla readAddHistoryCommand i readCorrectHistoryCommand z expectedVersion 1, po 9 wartości (NUL, puste, wielowierszowe, długość, wadliwy Unicode). Wszystkie 18 wyników zgodne. npm test z localhost 402/402 przed dodatkowymi testami E.
- A–D lokalnie: npm run build, następnie node .local-data/verification/m005-task007-r4/probe.mjs oraz transactions.mjs w tym samym katalogu. Izolowana syntetyczna baza 011 z wpisem, VACUUM INTO i powtórna migracja kopii do 012, integrity_check i foreign_key_check. Rejestracja i grupy przez HTTP/MCP, dwa transporty list/read, jedna decyzja, wszystkie cztery statusy propose, odmowa, kolejność i remis, zmiana kolejności, wygaśnięcie, drugi token, przerwanie na drugim wpisie przez testowy trigger SQLite (zero wpisów i komend), dwa równoczesne wznowienia (applied i replayed), ponowienie po usunięciu i odczyt przez drugie połączenie. Osobno Vitest bound i propose.
- A panel: lokalny Chrome/Playwright, porównanie pól time z odczytem MCP, klawiatura i korekta najstarszego wpisu, odświeżenie oraz data potwierdzenia usunięcia poprawne. Axe dla .pm-history__list bez zgłoszeń, brak poziomego przepełnienia dokumentu przy 390/768/1280/1440 w obu motywach. Osiem PNG w katalogu próby. To częściowy dowód, pełne porównanie wizualne z VR-005/006 i dostępność całego ekranu pozostają otwarte.
- Evidence E: po rozszerzeniu src/mcp/server.test.ts przez Codexa pełne npm test z localhost 402/403 w 29 plikach. node_modules/.bin/vitest run src/mcp/server.test.ts 16/17. Wyłącznie „publishes the read-only instructions without the write and content guidance” zawodzi. connect() bez rejestru powiązań zwraca tools/list = search_projects i read_project_card. initialize.instructions wskazuje dodatkowo get_context_challenge i read_project_context. Próba „keeps context guidance” w wariancie czteronarzędziowym przeszła, pełny wariant 13 przechodzi guidance.test.ts.
- Required correction: R4-A, E, src/mcp/server.ts:508 oraz warunek rejestracji przy 553. Publikować instrukcję powiązania katalogu tylko gdy dostępne są oba narzędzia kontekstu. Zachować ją przy 4 i 13 narzędziach. W wariancie 2 narzędzi instrukcja ma wskazywać wyłącznie dostępne operacje. Pierwotne E obejmuje ograniczone warianty. Problem obecny też w bazie dev, poza wąską zmianą R3-A/B. Wymaga zgody właściciela na powrót do server.ts w ramach zadania.
- Unchanged scope: R1–R3, pozostałe A–E, lista i zachowanie narzędzi, autoryzacja, limity, schemat, klienci, panel i wdrożenie. Regresje po stronie Codexa.
- Verification after revision: powtórzyć rzeczywiste initialize i tools/list dla 2/4/13, prefiks 512, limit 4096, typecheck, build i npm test. Codex domyka pełną macierz A–E, w tym replay rzeczywistego starego ongoing po restarcie, pełną macierz wznowienia i uprawnień, porównanie VR-005/006 i niezależną ocenę dostępności. Właściciel udostępnia sesje natywne Codexa i Claude Code z ustawieniami domyślnymi, decyzje, Safari na telefonie oraz izolowaną Zimę HTTPS ze snapshotem i restartem. Brak tych dowodów w R4. Bez prób na produkcji.
- Next action: zgoda właściciela na R4-A przed cc-task-spec dla rewizji 5. M-005 w toku, bez checkpointu.

### Verification Result — M-005-TASK-007 / revision 5

- Outcome: blocked
- Evidence: DL-075, 2026-12-26. Wejście ready-for-cursor, revision 5. Na dev 6126997 brak osobnego raportu Cursor i oddzielnego commitu R4. Przyjęto granicę roboczą z DL-073/074. W src/mcp/server.ts:491,522,567 obecny contextEnabled sprawdza tokens, devices, bindings i challenges. Instrukcja i rejestracja kontekstu są teraz zgodne. Warunek zapisów i zestaw narzędzi zachowane. Pozostałe robocze zmiany poprzednich prób, dokumentacja, testy i moduły nieśledzone nie są przypisywane R4-A. Brak wskazania nowej zależności lub obejścia.
- R4-A / E zaliczone lokalnie. Codex rozszerzył src/mcp/server.test.ts o brak każdej z czterech zależności oraz guidance.test.ts o zgodność kontekstu z pełną listą. node_modules/.bin/vitest run src/mcp/server.test.ts src/mcp/guidance.test.ts 23/23, rzeczywiste initialize i tools/list przez powiązane transporty pamięciowe. 2 narzędzia bez obu wskazówek, 4 z kontekstem i bez tworzenia, 13 z kontekstem, historią i zgodą. Pełny serwer HTTP zwrócił 3703 znaki (cel 2000, limit 4096), test prefiksu 512 przeszedł. Regresje DL-067/069/071, granice 16384/16385 bajtów obu komunikatów i przypadki sprzed epoki przeszły.
- Commands: npm run typecheck, npm run build, git diff --check OK. npm test z localhost 407/407 przed dodatkowymi testami grup. Codex dodał w src/mcp/write.test.ts cztery trwałe próby bound, osobno dla każdego statusu (cel pojedynczego wpisu odrzucony, anulowanie, wygaśnięcie poświadczenia, odwołane urządzenie, brak skutku i rejestru). Ponowny typecheck i pełny npm test 411/411 w 29 plikach. Bez prób na danych właściciela.
- Reproduction: w katalogu głównym po npm run build, lokalne dowody w ignorowanym .local-data/verification/m005-task007-r5/. Obraz 011 to git archive 6126997 src migrations tsconfig.json package.json rozpakowany do legacy/ i skompilowany node_modules/.bin/tsc -p .local-data/verification/m005-task007-r5/legacy/tsconfig.json. Uruchomiono kolejno node .local-data/verification/m005-task007-r5/transactions.mjs, extended.mjs, matrix.mjs i visual.mjs z dostępem do 127.0.0.1. Każdy skrypt korzysta z osobnej tymczasowej bazy i syntetycznych poświadczeń. Oczekiwane błędy triggerów oznaczają celową próbę wycofania transakcji.
- A: 14 prób readEventDate z zegarem 2026-12-26T14:00:00Z (rok przestępny, lato/zima, oba dni zmiany czasu, przesunięcie ISO, brak daty, granica dnia w Warszawie, błędne dni, czas bez strefy i przyszłość). Osiemnaście wyników dodania i korekty porównano bezpośrednio z kompilacją dev 011 dla 9 tekstów, w tym NUL, 4000 i 4001 znaków. W visual.mjs karta po MCP odpowiada kolejności znaczników time w Chrome, także dla remisu, po korekcie i odświeżeniu. Data usuwania zgodna z occurredAt. Klawiatura, usunięcie, scalenie po odpowiedzi, replay rejestracji i ponowne otwarcie zachowały trzy widoczne wpisy.
- B–D: prawdziwy dawny zapis ongoing przez kod 011 bez historii, snapshot VACUUM INTO, migracja do 012 i przywrócenie kopii, zgodny retry bez duplikatu. Integrity i FK poprawne. HTTP/MCP tools/list i odczyt na obu transportach, brak zgody w starym kliencie bez obsługi formularzy, zapis na 2026-07-28. Cztery statusy propose, jedna decyzja, jawny powód wyjątku, odrzucenie, anulowanie, wygaśnięcie, obcy klient, podmiana projektu, klucza, daty, kolejności, treści i trybu. Wycofanie karty oraz grupy po awarii na drugim wpisie, wyścig dwóch akceptacji z wynikami applied i replayed, powtórzenie po usunięciu i w odrębnym procesie Node z tymi samymi ID i bieżącą historią bez usuniętego wpisu. Próba nowego procesu obejmuje serwis domenowy. Pełny restart środowiska pozostaje w próbie Zimy.
- Panel: Chrome z Playwright, klawiatura i axe-core na całym dokumencie, 390/768/1280/1440 px, oba motywy. Brak zgłoszonych naruszeń axe i poziomego przepełnienia dokumentu. Osiem ujęć ekranu i osiem wycinków history-*.png w katalogu próby. Przegląd wycinków względem ProjectDetail.tsx, sekcja Historia i screen-spec S-003: autor, data, korekta, akcje i treść czytelne, telefon zawija metadane. Nie dowodzi to pełnej zgodności z oryginalnymi VR-005/006 ani dostępności Safari.
- Blocker: nie uzyskano dowodu natywnej decyzji w obu klientach przy domyślnych ustawieniach, widoczności ostatniej pozycji dla reprezentatywnego i granicznego formularza (E), obsługi na telefonie w Safari (A) ani izolowanej Zimy z HTTPS, snapshotem i restartem (granica odbioru B–D). Właściciel poprosił najpierw o zakończenie prób lokalnych. Kod R4-A przeszedł lokalnie. Nie stwierdzono potrzeby zmiany kontraktu ani poprawek Cursora.
- Smallest action: właściciel udostępnia okno odbiorowe z interaktywnymi sesjami Codexa i Claude Code bez podwyższonego limitu, decyzjami, Safari na telefonie i administracją izolowanej Zimy HTTPS. Codex przygotowuje tymczasowy syntetyczny rejestr, helper i sesje testowe, uzupełnia porównanie VR-005/006 z dostępnych referencji, dowód rzeczywistego formularza oraz restartu, ponowienia i porządkowania środowiska. Właściciel potwierdza widoczność końca listy i liczbę decyzji. Bez danych produkcyjnych.
- Next action: wznowić cc-task-verify M-005-TASK-007 revision 5 po udostępnieniu środowisk. M-005 in-progress. Bez commitu, wdrożenia i rozpoczęcia TASK-003/004.

### Verification continuation — revision 5, native clients (DL-076)

- Outcome: blocked
- Evidence: 2026-12-26. Właściciel uruchomił lokalne próby 1 i 2 w Codex CLI 0.180.0 i Claude Code 2.1.358. Lokalny katalog .local-data/verification/m005-task007-r5/ zawiera Codex.command i Claude.command, native.mjs i native-{codex,claude}-{card,limit}.json. Porównano requests, confirmations i projects na osobnych tymczasowych bazach. W obu sesjach card jedno przyjęte i zużyte potwierdzenie create_project, jedna nowa karta z 3 wpisami. W obu limit po jednym przyjętym i zużytym potwierdzeniu append_history_entries i po 6 wpisów na syntetycznej karcie. Claude wznawia narzędzie z requestState. Jeden zarejestrowany formularz na operację. Dodatkowe pytania klienta wymagają relacji właściciela.
- Limits: makieta limit rozwija techniczny argument do 6 wpisów przed wygenerowaniem formularza. Próbne pomiary obu komunikatów i odmowy przez node .local-data/verification/m005-task007-r5/native.mjs check card oraz check limit dały odpowiednio 969 i 16384 bajty i zero zapisów po odmowie. Rozmiar dotyczy komunikatu serwera. Raporty nie mierzą widocznego tekstu w terminalu. Ustawienie 9000 w pliku użytkownika Claude pominięto przez ograniczenie źródeł konfiguracji w sesji. Konfiguracja właściciela bez edycji.
- Next action: właściciel potwierdza widoczność końca i liczbę decyzji w obu klientach. Codex następnie kontynuuje DL-075, w tym porównanie VR-005/006, Safari na telefonie oraz izolowaną Zimę HTTPS z kopią, restartem i ponowieniem. Bez zmiany kontraktu i produkcji.

### Verification continuation — revision 5, Zima and visual references (DL-077)

- Outcome: blocked
- Evidence: 2026-12-26. Izolowana Zima HTTPS 3102, dane syntetyczne. Po poprawce odczytu plików obrazu testowego przez node migracja 011 → 012, restart i odtworzenie kopii 012 przeszły. Lokalnie .local-data/verification/m005-task007-r5/zima/{start,restart,restore}.log i odpowiadające PNG. Trzy razy PASS, 13 narzędzi, replay 011, ta sama karta, pięć dat i kolejność w panelu, ponowienie bez duplikatów. Na Zimie porównano trzy raporty SQL (first/second/third.json), obecny run/pass. Po próbie port 3102 wolny, 3100 nasłuchuje.
- Porównanie sekcji Historia w stanie typowym VR-005 i VR-006 (ref0.png i ref1.png w katalogu próby lokalnej) z history-light1280.png i history-light390.png. Zgodne położenie autora i czasu nad treścią, fioletowy autor agenta, bursztynowy odsyłacz korekty i akcje po prawej. Dodatkowa akcja usuwania i pełne daty zajmują więcej miejsca. Przy 390 px długa nazwa przenosi czas do kolejnego wiersza, odsyłacz korekty zajmuje dwa wiersze. Treść pozostaje widoczna.
- Właściciel potwierdził widoczność KONIEC ATLAS i KONIEC LISTY w obu klientach. Właściciel potwierdził też jedną decyzję na operację w obu klientach.
- Safari na iPhonie, IMG_7207.png i IMG_7208.png od właściciela. Oba statyczne ujęcia jasne. Cztery wpisy od 2026 do 2022, pełne daty, kolejność Trzeci przed Drugim przy tym samym czasie, korekta w dwóch wierszach i poprawiona treść nad nawigacją czytelne. Lokalnie zweryfikowano różne tła obu plików w Chrome.
- Next action: ciemny widok Historii w Safari na telefonie.

### Verification outcome — revision 5, Safari and acceptance (DL-078)

- Outcome: accepted
- Evidence: IMG_7209.png od właściciela, Safari na iPhonie, ciemny motyw statycznego widoku Historii. Widoczne cztery pełne daty i treści, stabilna kolejność przy remisie, odsyłacz korekty w dwóch wierszach i poprawiony wpis nad dolną nawigacją. Jasny wariant w DL-077. Próba na telefonie dotyczy wyglądu. Interakcje sprawdzono w Chrome w DL-075.
- Decision: A–E na podstawie DL-075–078, w tym 411 testów, oba klienty z potwierdzeniem właściciela i izolowana Zima po restarcie i odtworzeniu. Brak otwartych blokad odbioru.
- Next action: M-005 pozostaje in-progress. Wdrożenie 012 przed odbiorem klientów na docelowym MCP. Następna specyfikacja M-005-TASK-003.
