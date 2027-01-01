---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-002
task_ref: M-008-TASK-002
revision: 2
milestone: M-008
created: 2026-12-27
updated: 2026-12-31
sources:
  - docs/project/screen-spec.md
  - docs/project/design-system.md
  - docs/project/design-brief.md
  - docs/project/asset-manifest.md
  - docs/mcp-card-content.md
related:
  - docs/project/implementation-plan.md
  - docs/project/zima-production.md
  - docs/tasks/M-008-card-quality/M-008-TASK-001-card-content.md
depends_on: [M-008-TASK-001]
tags: [panel, mcp, migration, technologies]
---

# M-008-TASK-002 - Nowy układ karty i pole technologii

## Objective

Karta projektu ma zatwierdzony układ v2, a technologie są osobnym polem zapisywanym w bazie, widocznym w panelu z logotypami i uzupełnianym przez agentów. Całość trafia na produkcję w jednym wdrożeniu.

## Scope

In scope:

- **A. Dane.** Migracja 014 i lista technologii w sekcji `details`.
- **B. Panel, zapis i odczyt.** API i edycja technologii razem ze szczegółami i linkami.
- **C. MCP.** Technologie w odczycie karty, `create_project` i `update_project_context`.
- **D. Układ karty.** Widok zgodny z VR-010 i VR-011.
- **E. Testy** dla A–D.

Out of scope:

- Technologie na Dashboardzie i liście projektów, filtrowanie po nich, wersje technologii.
- Automatyczne przenoszenie akapitu „Technologie” z opisu istniejących kart.
- Zmiana limitu 4000 znaków, uprawnień agentów i liczby narzędzi MCP.
- Kontrast obramowań pól formularzy w całym panelu.

## Completion Boundary And Dependencies

- This task is complete when: T2-1–T2-14 przechodzą lokalnie, T2-15 i T2-16 są zaliczone przed wdrożeniem na środowisku tymczasowym, a T2-17–T2-19 na produkcji.
- M-008-TASK-001 nie ma jeszcze zamkniętego odbioru T1-10. Właściciel zdecydował 2026-12-27 o wdrożeniu tego zadania bez czekania. T1-10 wykonać razem z T2-15 na tymczasowej bazie, a nie na produkcji.
- Permitted source areas: `migrations/014_*.sql`, `src/db/migrations.ts`, `src/projects/`, `src/mcp/`, `web/src/`, `vitest.config.ts` (tylko dołączenie testów z `web/src`) i testy obok zmienianych plików.
- Forbidden changes: nowe zależności, istniejące migracje 001–013, zasady uprawnień i pomocnik lokalny.

## Context And Source Of Truth

- Makiety: [VR-010 i VR-011](../../project/design-brief.md#visual-review-evidence). Kod makiety z regułami CSS `v2-*`: [index.html](../../project/design-source/card-v2/index.html). Ramka „Podgląd” nie jest częścią produktu.
- [S-003](../../project/screen-spec.md#s-003---karta-projektu), [komponenty](../../project/design-system.md#component-inventory).
- Logotypy: A-006, [tech-logos.json](../../project/assets/tech-logos.json).
- [Zasady treści kart](../../mcp-card-content.md).

## Preconditions And Current State

- Schemat produkcji: 013. Tekst szczegółów i linki mają jedną wspólną wersję `details`.
- `project_field_version` ma zamkniętą listę pól w `CHECK`. Dodanie tam nowego pola wymagałoby przebudowy tabeli.
- `ProjectScreen.tsx` pokazuje Bieżący stan obok `NextStepPanel`, a Opis, Plan i Szczegóły w bocznej kolumnie. Plan jest zwykłym tekstem.
- Definicje pól MCP są w `src/mcp/field-guidance.ts`. Opis zawiera dziś polecenie dodania akapitu „Technologie”.

## Design Decision

Technologie należą do sekcji `details` i korzystają z jej wersji, autora i czasu. W zatwierdzonej makiecie technologie, szczegóły i linki mają jeden edytor i jeden przycisk „Zapisz”, więc jeden zapis i jedna wersja wykluczają zapis połowy zmian. Nie trzeba też przebudowywać tabeli wersji na produkcji.

Skutek uboczny: jeśli agent doda link w trakcie edycji technologii, właściciel zobaczy porównanie wersji.

## Required Implementation Behavior

### A. Dane

- Migracja 014 dodaje do `projects` kolumnę `technologies TEXT` z kontrolą `technologies IS NULL OR json_valid(technologies)`. Wartość to tablica JSON nazw w kolejności wyświetlania. Pusta lista jest zapisana jako `NULL`, a odczyt zawsze zwraca tablicę.
- Dodać `014` do `REQUIRED_MIGRATION_VERSIONS`. Istniejące wiersze pozostają bez zmian.
- `ProjectDetails` dostaje `technologies: readonly string[]`.
- Walidacja jest wspólna dla panelu i MCP: najwyżej 40 pozycji, nazwa po przycięciu ma 1–40 znaków, bez znaków sterujących i nowych linii. Powtórzenie bez względu na wielkość liter jest błędem.
- Dziennik zmian zapisuje `technologies` jako osobny klucz projektu, przy utworzeniu i przy zmianie.
- Zapisane wcześniej wyniki poleceń bez `technologies` odczytywać z pustą listą. Ponowienie dawnego polecenia nadal zwraca jego wynik.

### B. Panel, zapis i odczyt

- Odczyt karty zwraca `details.technologies`.
- Zapis `details` przyjmuje opcjonalne `technologies`. Brak klucza oznacza pozostawienie obecnej listy, dzięki czemu karta otwarta przed wdrożeniem niczego nie skasuje. Pusta tablica czyści listę.
- Odcisk polecenia bez tego klucza pozostaje taki jak dotychczas. Podana lista jest częścią odcisku.
- `change_project_link` zachowuje technologie tak samo jak tekst szczegółów.
- Sekcja z samymi technologiami, utworzona przez agenta, pokazuje autora i czas utworzenia tak jak dziś linki.

### C. MCP

- `read_project_card` i `read_project_context` zwracają `details.technologies`.
- `create_project.technologies` to opcjonalna w schemacie tablica nazw. Dla `ongoing` jej brak trafia do listy `missing` jako `technologies`. Pusta tablica jest dozwolona i oznacza projekt bez technologii, np. kurs lub remont. `idea` może ją pominąć.
- `update_project_context.technologies` ma postać `{ value: string[], expectedVersion }`, gdzie `expectedVersion` to `versions.details`. Zmienia tylko technologie. Lista jest zastępowana w całości. Identyczna lista nie jest zmianą, a nieaktualna wersja daje `version_conflict` z obecną listą.
- Formularz właściciela pokazuje technologie nowej karty, a przy aktualizacji listę obecną i proponowaną. Lista należy do treści decyzji i odcisku. Żądania bez niej zachowują dotychczasowy odcisk.
- Nowa wspólna definicja pola, używana przez oba narzędzia:

> Podaj główne technologie na podstawie konfiguracji i kodu: języki, frameworki, bazę danych, narzędzia budowania i testów oraz środowisko uruchomienia. Jedna nazwa na pozycję, w powszechnie używanej pisowni i bez wersji, np. TypeScript, React, SQLite, Docker. Zacznij od najważniejszych. Pomiń drobne biblioteki. Dla projektu bez technologii podaj pustą listę.

- W `create_project` dodać: „Wymagane dla prowadzonego projektu.” W `update_project_context` dodać: „value to pełna nowa lista. Jeśli opis zawiera akapit „Technologie”, przenieś go tutaj i w tej samej propozycji usuń go z opisu.”
- W definicji opisu zdanie o akapicie „Technologie” zastąpić zdaniem: „Technologie podaj w osobnym polu technologies.”
- W instrukcji serwera i opisie `create_project` dopisać technologie do wymagań prowadzonego projektu. Pierwsze 512 znaków instrukcji pozostaje bez zmian. Nazwę sekcji „Szczegóły i linki” w opisach narzędzi zmienić na „Technologie i szczegóły”.
- Sprawdzenia przy rejestracji zachowują kolejność z M-008-TASK-001, w tym obsługę ponowienia przed kontrolą kompletności.

### D. Układ karty

**Siatka.** Od 1024 px pary sekcji mają kolumny `1.4fr / 1fr`: Bieżący stan i Opis, potem na pełną szerokość Technologie i szczegóły, a niżej Kroki i Plan. Historia jest pod Krokami, a Plan zajmuje oba wiersze. Poniżej 1024 px jest jedna kolumna w kolejności z S-003.

**Opis.**

- Wysokość pasa wyznacza Bieżący stan, minimum 208 px poza pustym projektem. Poniżej 1024 px opis ma najwyżej 112 px.
- „Czytaj całość” pojawia się tylko wtedy, gdy tekst się nie mieści. Sprawdzać ponownie po zmianie rozmiaru, treści i wczytaniu fontu.
- Okno to natywny `<dialog>` z edycją, konfliktem i błędem zapisu, korzystający z istniejącego kontrolera pola. Zachowanie fokusu, Esc i kliknięcia w tło według S-003. Strona pod oknem się nie przewija.
- Ołówek na karcie otwiera od razu edycję. Po zapisie lub anulowaniu okno się zamyka. Edycja rozpoczęta w oknie wraca do czytania.

**Technologie i szczegóły.**

- Nazwa technologii jest zawsze widoczna. Logotyp dobierać po nazwie bez względu na wielkość liter, z aliasami co najmniej `NodeJS`/`Node` → Node.js, `React.js` → React, `Express.js` → Express. Nieznana technologia dostaje kafelek z pierwszą literą.
- Dane z A-006 wchodzą do kodu panelu, bez pobierania z sieci. Kolory według pliku, a bez koloru `currentColor`. Logotyp GitHuba dostają linki do `github.com`.
- Edycja według `VR-010 / Technologie: edycja`: usuwanie, dodawanie z podpowiedziami, tekst szczegółów i linki, jeden zapis. Duplikat jest ogłaszany i nie trafia na listę. Nazwa wpisana, ale jeszcze niedodana, jest dołączana przy „Zapisz”.

**Kroki.**

- Usunąć `NextStepPanel` z karty wraz z nieużywanym kodem i stylami. Oznaczanie kroku jako wykonanego zostaje w liście.
- Gdy przed pierwszym otwartym krokiem są więcej niż 3 wykonane, zwinąć je do wiersza „Wykonane kroki: N · Pokaż/Ukryj” z `aria-expanded`. Wykonane kroki leżące dalej na liście pozostają widoczne. Rozwinięcie obowiązuje do opuszczenia karty.
- Jeśli po oznaczeniu kroku jego wiersz się zwija, fokus przechodzi na checkbox następnego otwartego kroku, a gdy go nie ma, na wiersz zwinięcia. Przeniesienie kroku ponad zwinięte pozycje najpierw rozwija listę.
- Poniżej 1024 px skrót „Następny: …” przewija do następnego kroku i ustawia fokus na jego checkboxie. Znika, gdy nie ma otwartych kroków.

**Plan.**

- Pozycje są numerowaną listą: `1.`, nazwa, a pod nią opis. Numer pochodzi z kolejności i nie jest zapisywany w treści. Czytnik ekranu ma odczytać go raz.
- Podział jak w M-008-TASK-001: bloki rozdzielone pustą linią, pierwsza linia to nazwa. Przy wyświetlaniu pominąć numer, punktor, znaczniki Markdown i końcowy dwukropek zapisane w nazwie, żeby nie pokazać „1. 1.”.
- Listę pokazać, gdy każda nazwa ma do 200 znaków i nie kończy się kropką, żadna dalsza linia bloku nie zaczyna się od numeru lub punktora i są co najmniej dwa bloki albo jeden blok z opisem. W innym przypadku pokazać dotychczasowy zwykły tekst. Chroni to starsze plany pisane prozą.
- Edytor planu pokazuje zapisany tekst bez zmian i krótką podpowiedź o formacie.

**Pozostałe.**

- Szkielet ładowania odpowiada nowemu układowi. Autor i czas zmian są dostępne w tych samych sekcjach co dziś; dla opisu także w oknie.
- Zmiana nazwy, status, historia, konflikty i ponawianie zapisu działają bez zmian.

## Constraints And Decision Boundaries

- Instrukcja serwera i opis każdego narzędzia mieszczą się w 4096 znakach. Liczba narzędzi pozostaje 13.
- Implementer may decide: podział na komponenty, nazwy funkcji i klas, układ testów.
- Implementer must escalate: osobną wersję dla technologii, nową zależność, zmianę wcześniejszych migracji oraz odejście od VR-010 i VR-011.

## Acceptance Criteria

Lokalnie:

- T2-1: migracja 013 → 014 zachowuje wszystkie wiersze. Karta bez technologii zwraca pustą listę. Nowa baza startuje poprawnie.
- T2-2: poprawna lista zachowuje kolejność i pisownię. Pusta nazwa, 41 znaków, 41 pozycji, nowa linia i duplikat `React`/`react` są odrzucane w panelu i MCP.
- T2-3: zapis `details` bez `technologies` zachowuje listę, a `[]` ją czyści. Ponowienie polecenia zapisanego przed zmianą zwraca dawny wynik.
- T2-4: dodanie, zmiana i usunięcie linku przez MCP zachowuje technologie.
- T2-5: nieaktualna wersja daje konflikt z obecną listą. Trzy akcje porównania działają w panelu.
- T2-6: `ongoing` bez `technologies` dostaje je w `missing`, bez formularza i karty. `[]` otwiera formularz. `idea` działa bez pola.
- T2-7: formularz utworzenia i aktualizacji pokazuje dokładne listy. Zmiana listy po zgodzie nie zostaje zapisana.
- T2-8: `update_project_context` w jednej zgodzie zmienia opis i technologie. Po zapisie `read_project_card`, `read_project_context` i odczyt panelu zwracają tę samą listę w tej samej kolejności, a wersje `details` i `description` rosną dokładnie o jeden. Ponowienie nie podnosi ich drugi raz. Odmowa i konflikt nie zapisują żadnej części. Odciski dawnych żądań bez pola są identyczne.
- T2-9: definicja technologii jest w obu narzędziach, a opis nie prosi już o akapit „Technologie”. Limity długości i liczba narzędzi są zachowane.
- T2-10: przy 1440, 1024, 768, 390 i 320 px układ odpowiada VR-010 i VR-011 w obu motywach, bez poziomego przewijania. Bieżący stan i Opis mają równą wysokość od 1024 px.
- T2-11: klawiatura obsługuje okno opisu, edycję technologii, zwijanie kroków i skrót. Fokus nie ginie po zamknięciu, zapisie, anulowaniu ani oznaczeniu kroku.
- T2-12: plan z ośmioma pozycjami ma numery 1–8. Plan z zapisanymi numerami nie pokazuje ich podwójnie. Plan pisany prozą i lista bez pustych linii pozostają zwykłym tekstem.
- T2-13: 3 wykonane kroki pozostają widoczne, 4 się zwijają. Wykonany krok za otwartym jest widoczny. Dodawanie, przenoszenie i ponowne otwarcie działają przy zwiniętej liście.
- T2-14: Axe nie zgłasza naruszeń WCAG A/AA w stanach typowym, nowym, edycji i konflikcie, w obu motywach.

Przed wdrożeniem, na środowisku tymczasowym:

- T2-15: w nowych sesjach Codexa i Claude Code, połączonych z tymczasową bazą, przechodzą [scenariusze 1–5](../../mcp-card-content.md#jak-sprawdzić-efekt) (T1-10). Karty zawierają technologie zgodne z kodem, bez podpowiedzi o treści pól.
- T2-16: powrót do poprzedniej wersji i ponowne przejście na nową zachowują technologie oraz zmiany zapisane w międzyczasie, według [próby powrotu](#rollback-rehearsal).

Na produkcji:

- T2-17: migracja zachowała dane, a panel, `/healthz` i 13 narzędzi MCP działają.
- T2-18: agent za zgodą w formularzu uzupełnia istniejącą kartę Project Managera. Codex i Claude Code odczytują ją po ID i dostają tę samą listę technologii. Na produkcji nie powstaje żadna karta testowa.
- T2-19: właściciel sprawdza tę kartę na komputerze i telefonie: opis w oknie, edycję technologii, kroki i numerowany Plan.

## Implementation Order

1. Migracja, walidacja, repozytorium i dziennik zmian (A), potem API (B).
2. MCP i definicje pól (C).
3. Panel: siatka i opis, technologie, kroki, plan, szkielet (D).
4. Przekazanie do weryfikacji. Dalsze próby według podziału odpowiedzialności poniżej.

Każdy etap kończy się działającym buildem i może być osobnym commitem. Na produkcję trafia całość.

## Test Ownership

| Obszar | Wykonuje |
| --- | --- |
| Wskazane testy modułów, typy i build | Implementujący |
| Pełna regresja, T2-1–T2-9 i próba HTTP | Codex |
| Migracja i próba powrotu na kopii bazy (T2-1, T2-16) | Codex, dostęp do Zimy zapewnia właściciel |
| Przeglądarka, porównanie wizualne, klawiatura i Axe (T2-10–T2-14) | Codex |
| Rejestracja w obu klientach (T2-15) | Codex sprawdza wynik, właściciel zatwierdza formularze |
| Wdrożenie i T2-17 | Codex po zgodzie właściciela |
| T2-18 | Codex sprawdza wynik, właściciel zatwierdza formularz |
| T2-19 | Właściciel |

## Allowed Self-Checks

Implementujący uruchamia wyłącznie:

- `npm run typecheck`, `npm run build`, `git diff --check`.
- Dane: `npx vitest run src/projects/field-request.test.ts src/projects/repository.test.ts src/projects/change-log.test.ts src/projects/create-request.test.ts src/projects/context-request.test.ts src/projects/context-command.test.ts`.
- MCP: `npx vitest run src/mcp/guidance.test.ts src/mcp/registration.test.ts src/mcp/create.test.ts src/mcp/read.test.ts src/mcp/write.test.ts src/mcp/links.test.ts`.
- Panel: nowe testy czystych funkcji w `web/src` dla podziału Planu, zwijania kroków i listy technologii.

Asercje dawnych odcisków i ponowień muszą przejść bez osłabiania. Dane `ongoing` w testach uzupełnić o technologie. W `src/db/migrations.test.ts` implementujący aktualizuje tylko oczekiwaną listę wersji. Pełne `npm test`, próby w przeglądarce, dostępność i migracja na danych należą do Codexa.

## Codex Verification Plan

- Acceptance scenario source: T2-1–T2-19.
- Trwałe testy: T2-1–T2-9, T2-12 i logika T2-13. Codex uzupełnia brakujące scenariusze i uruchamia pełne `npm test`.
- T2-8 sprawdzić przez HTTP na zbudowanym serwerze i tymczasowej bazie, porównując trzy odczyty po tym samym zapisie. `read_project_context` wymaga tymczasowego powiązania katalogu.
- T2-10–T2-14: zrzuty i Axe w prawdziwej przeglądarce, porównane z VR-010 i VR-011.
- T2-15: osobny proces zbudowanego serwera, pusta baza, osobny token i konfiguracja klientów wskazująca tylko ten adres. Przed pierwszym zapisem potwierdzić, że sesja nie łączy się z Zimą. Po próbie usunąć tymczasową konfigurację i token. Dowody zachować w `.local-data/verification/`.
- Po odbiorze uzupełnić F-005 i AC-025, sekcję architektury o polu technologii, [zasady treści kart](../../mcp-card-content.md), plan i dziennik realizacji.

## Deployment And Rollback

Wdrożenie wymaga zaliczonych T2-1–T2-16 i zgody właściciela. Procedura jak w [poprzednich wdrożeniach](../../project/zima-production.md).

### Rollback Rehearsal

Próba odbywa się na osobnej kopii bazy, bez zmian w produkcji:

1. Odczytać z działającego kontenera na Zimie dokładny identyfikator obrazu `sha256:…`, jego tag i commit. Zapisać je w [zima-production.md](../../project/zima-production.md). Bez tego nie zaczynać przełączenia.
2. Wykonać kopię bazy, potwierdzić SHA-256 i uruchomić na niej nowy obraz. Sprawdzić migrację 013 → 014: liczby wierszy, integralność i klucze obce.
3. W nowej wersji zapisać na karcie uporządkowaną listę technologii.
4. Zatrzymać nową wersję i na tej samej kopii uruchomić obraz z kroku 1, wskazany przez `sha256`. Zmienić istniejący link, a potem tekst szczegółów.
5. Wrócić do nowego obrazu. Lista technologii ma mieć tę samą treść i kolejność, link i szczegóły nowe wartości, a wersja `details` ma być większa o dwa. Potwierdzić to w bazie, panelu i MCP.
6. W nowej wersji zapisać jeszcze jedną zmianę technologii i ponownie sprawdzić integralność oraz klucze obce.

Jeśli którykolwiek krok się nie powiedzie, T2-16 jest niezaliczone, a wdrożenie wstrzymane do decyzji właściciela o innym sposobie powrotu.

### Rollout

1. Zatrzymać proxy, wykonać świeżą kopię z sumą SHA-256, uruchomić sprawdzony obraz i włączyć proxy.
2. Sprawdzić T2-17, wykonać kopię po wdrożeniu. Zachować poprzedni kontener, obraz i katalog bazy. Zapisać identyfikator nowego obrazu.
3. Odświeżyć otwarte karty panelu i zacząć nowe sesje klientów MCP, żeby pobrały nowe opisy narzędzi.
4. Wykonać T2-18: technologie, opis bez akapitu „Technologie” i Plan w nowym formacie. Potem T2-19.

### Rollback

Uruchomić na bieżącej bazie obraz z kroku 1 próby, wskazany przez `sha256`. Baza pozostaje na schemacie 014, a nowsze wpisy są zachowane. W tym czasie technologie nie są widoczne w panelu ani MCP.

## Handoff Format

- Task reference: `M-008-TASK-002`.
- Files changed, behavior implemented and criteria addressed.
- Self-checks run and results, z długością instrukcji serwera.
- Deviations, risks, assumptions and follow-ups.

## Revision History

- Revision 1 — 2026-12-27: Initial contract. Przygotowane w Claude Code na zlecenie właściciela po zatwierdzeniu układu v2.
- Revision 2 — 2026-12-27: Po przeglądzie właściciela, przed implementacją. Rejestracja testowa przeniesiona na tymczasową bazę, pełna próba powrotu z zapisami w poprzedniej wersji, podział odpowiedzialności za testy oraz porównanie odczytów i wersji w T2-8.

### Implementation Report — M-008-TASK-002 / revision 2

- Outcome: implementation-reported. Data: 2026-12-27. Wykonawca: Claude Code na zlecenie właściciela, które jest też akceptacją rewizji 2. To nie jest niezależny odbiór. Bez commita i bez wdrożenia na Zimie.
- Dane (A, B): `migrations/014_project_technologies.sql`, `src/projects/technologies.ts` (wspólna walidacja), zmiany w `project.ts`, `field-request.ts`, `create-request.ts`, `context-request.ts`, `repository.ts`, `change-log.ts` i `src/db/migrations.ts`.
- MCP (C): `field-guidance.ts`, `server.ts`, `create.ts`, `create-tools.ts`, `write.ts`, `write-tools.ts`, `read.ts`.
- Panel (D): nowe `DescriptionPanel`, `DetailsEditor`, `Technologies`, `PlanView`, `Counter` oraz czyste reguły `planItems`, `stepCollapse`, `technologyList`, `technologyLogos`. Zmienione `CardField`, `CardValue`, `StepList`, `ProjectScreen`, `cardEditing`, `api.ts` i `app.css`. Usunięty `NextStepPanel` z nieużywanymi stylami. `techLogos.json` jest kopią A-006.
- Kryteria: T2-2–T2-9 oraz logika T2-12 i T2-13 mają testy modułów. Bez testu pozostają trzy akcje porównania w panelu (T2-5) oraz odczyt przez `read_project_context` i HTTP (T2-8). T2-10, T2-11 i T2-14 są zaimplementowane, ale nieobejrzane w przeglądarce. T2-1 i T2-15–T2-19 pozostają do wykonania.
- Samokontrola: `npm run typecheck`, `npm run build`, `git diff --check`, wskazane testy danych, MCP i panelu: 225/225 w 15 plikach. Nie uruchamiano pełnego `npm test`, w tym `src/db/migrations.test.ts`.
- Długość instrukcji serwera: 3502 znaków, pierwsze 512 bez zmian. Najdłuższy opis narzędzia: 2167 znaków. Narzędzi: 13.
- Zmiany w istniejących testach: `technologies: []` w oczekiwanym kształcie szczegółów, technologie w danych `ongoing`, nowa kolumna w porównaniu wierszy po migracji w `change-log.test.ts` i nowe brzmienie zdania w formularzu linku. Asercje odcisków i ponowień bez zmian.
- `src/db/migrations.test.ts` nie wymagał zmiany, bo sprawdza brak wersji 013. Test odrzucenia wydania bez 014 do rozważenia przez Codexa.
- Decyzje w granicach zadania: wiersz zwiniętego kroku z otwartą edycją lub komunikatem pozostaje widoczny. Przeciągnięcie kroku nad wiersz zwinięcia rozwija listę. Komunikat konfliktu ma wspólne brzmienie „Ta sekcja zmieniła się…”, dla nazwy „Nazwa zmieniła się…”.
- Do sprawdzenia w pierwszej kolejności: „Czytaj całość” przy zmianie szerokości, Esc i cofnięcie na telefonie podczas edycji w oknie oraz fokus po oznaczeniu czwartego wykonanego kroku.

### Codex verification — revision 2, DL-092

- Blocked. Local commit 669c312. npm run typecheck, npm run build, npm test (474/474 including the added 013 → 014 legacy project regression). HTTP tests require loopback.
- Chromium on temporary SQLite, node .local-data/verification/m008-v2-669c312/ui.mjs. Both themes, 1440/1024/768/390/320 px without page overflow, paired desktop heights 208 px. Description Escape restores focus. Two editors reproduced a stale technology conflict. Axe at 320 px found no A/AA violations in typical, new, editing and conflict views.
- Codex to finish conflict actions, HTTP coverage and isolated two-client T2-15. Owner to provide exact Zima image and verified database copy for T2-16. T2-17–19 pending authorized rollout.

### Visual review — revision 2, VR-010 and VR-011

- T2-10 layout passed on 669c312. Chromium, local card-v2/index.html with preview controls hidden, temporary SQLite, 1440/1024/768/390/320 px × light/dark × 12 states. No horizontal page overflow in 120 application views. The four read states match column positions and desktop band heights are equal within each pair. The two themes were checked via the root dark class. Compared representative captures manually. Local evidence: .local-data/verification/m008-v2-669c312/porownanie.html, compare.json, states.json. Run visual.mjs after the regular build for the eight transient states.
- Differences: state attribution is closer to its text; the details section includes a field author and time. On a typical 1440 px card these change the two heights by −12 and +20 px. The panel retains sign-out, edit controls and input hints. No layout correction requested.
- Owner waived remaining keyboard checks for personal use. T2-11 partially exercised, no full keyboard claim. Other gates unchanged.

### 2026-12-31 — local acceptance follow-up, 4dede61

- Build, typecheck, 474 tests in 35 files and artifact validation passed. Reproduce with node .local-data/verification/m008-v2-669c312/accept.mjs after building.
- T2-5 passed in Chromium with two editors. Keep newer retained Rust at version 1, save mine replaced Rust with Go at version 2, editing on newer retained Rust and added Ruby at version 2.
- T2-8 passed on temporary SQLite. Synthetic approval through beginWrite/resumeWrite and replay, followed by HTTP panel, read_project_card and verified read_project_context via MCP HTTP. All returned the same description, React, SQLite, Docker in order, and both versions at 1.
- T2-15 and T2-16 open. Production healthz returned ok. SSH access failed before image inspection. No production changes.

### DL-092 — T2-16, 2026-12-31

Owner reported PASS for candidate 4dede61 on Zima backup pm-20261231T144434Z.sqlite. Migration 013 → 014, old-image edits, return to candidate, integrity and readback passed. Image IDs recorded in zima-production.md. Production still runs 5ba5a33. T2-15 is the remaining pre-rollout check.

### DL-092 — T2-15 and T1-10, 2026-12-31

Five scenarios passed in both clients on separate local databases. Each preserved seven completed milestones, added monthly statistics, kept the owner's eighth step outside the plan and retained the V1 date 2026-12-20 when reporting progress on 2026-12-31. Codex supplied Python 3 and SQLite, Claude Code supplied Python and SQLite. Codex included a major version despite the naming guidance. T2-17–19 pending production activation and readback.

### DL-092 — T2-17, 2026-12-31

4dede61 activated on Zima. Owner reported successful activation, verified post-deployment backup and active timer. Independent HTTPS checks confirmed the tested JS and CSS, health, anonymous access checks, 13 live tools with both technologies inputs and successful project card read. T2-17 passed. Pending T2-18 in refreshed clients with owner form and T2-19 desktop and phone review.

### DL-092 — T2-18 and T2-19, 2026-12-31

The owner closed both checks and accepted M-008-TASK-002 on Zima (28cc4a1). Codex read project 00000000-0000-4000-8000-000000000000 by ID via MCP and received TypeScript, React, Node.js, Express, SQLite, MCP, Vite, Vitest and Docker in that order. The owner closed the form and Claude Code comparison for T2-18 and the desktop and phone review for T2-19 by decision. Separate results for those checks were not reported.
