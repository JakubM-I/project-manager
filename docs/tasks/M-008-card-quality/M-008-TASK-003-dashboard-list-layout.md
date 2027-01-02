---
artifact: cursor-task-spec
version: 1
status: implementation-reported
stage: task-specification
task_id: TASK-003
task_ref: M-008-TASK-003
revision: 1
milestone: M-008
created: 2026-12-31
updated: 2026-12-31
sources:
  - docs/project/screen-spec.md
  - docs/project/design-system.md
  - docs/project/design-brief.md
  - docs/project/design-source/lists-v2/index.html
related:
  - docs/project/implementation-plan.md
  - docs/project/zima-production.md
  - docs/tasks/M-008-card-quality/M-008-TASK-002-card-layout-technologies.md
depends_on: [M-008-TASK-002]
tags: [panel, dashboard, list, accessibility]
---

# M-008-TASK-003 - Nowy układ dashboardu i listy projektów

## Objective

Dashboard i lista „Wszystkie projekty” mają zatwierdzony układ v2: najświeższe projekty są na górze, stan i następny krok dają się przeczytać na każdej szerokości, a czas zmiany i filtry nie są ucinane.

## Scope

In scope:

- **A. Kolejność.** Projekty na obu ekranach od ostatnio zmienionego.
- **B. Wspólne teksty.** Skrót stanu, czas względny, komunikaty o krokach i pusty rejestr.
- **C. Dashboard** zgodny z VR-012 i VR-013.
- **D. Lista** zgodna z VR-014 i VR-015.
- **E. Testy** dla A i B.

Out of scope:

- Karta projektu (S-003), logowanie i nawigacja.
- Technologie na dashboardzie i liście, wybór sortowania przez właściciela, stronicowanie.
- Wyszukiwanie projektów przez MCP i jego kolejność.
- Zmiana liczby pozycji w ostatniej aktywności.

## Completion Boundary And Dependencies

- This task is complete when: T3-1–T3-10 przechodzą lokalnie, a T3-11 i T3-12 na produkcji.
- Implementacja zaczyna się po odbiorze M-008-TASK-002. Oba zadania zmieniają `app.css`, a otwarte próby tamtego zadania mają dotyczyć niezmienionego kodu. Wcześniejszy start wymaga decyzji właściciela.
- Permitted source areas: `src/projects/repository.ts`, `src/projects/change-repository.ts`, `web/src/screens/DashboardScreen.tsx`, `web/src/screens/ListScreen.tsx`, `web/src/components/`, `web/src/format.ts`, `web/src/styles/app.css` i testy obok zmienianych plików.
- Forbidden changes: migracje, kształt odpowiedzi API, `src/mcp/`, nowe zależności, wartości tokenów i wygląd S-003.

## Context And Source Of Truth

- Makiety: [VR-012–VR-015](../../project/design-brief.md#visual-review-evidence). Kod z regułami CSS: [index.html](../../project/design-source/lists-v2/index.html), blok „Nowe reguły”. Ramka „Podgląd stanu” nie jest częścią produktu.
- [S-001](../../project/screen-spec.md#s-001---dashboard), [S-002](../../project/screen-spec.md#s-002---wszystkie-projekty), [komponenty](../../project/design-system.md#component-inventory).
- Makieta wczytuje bieżący `web/src/styles/app.css`. Po rozpoczęciu implementacji porównywać z VR-012–VR-015 w MagicPath, które mają własną kopię stylów z commita 669c312.

## Preconditions And Current State

Przegląd działającego panelu na sześciu prawdziwych kartach (2026-12-27) wykazał:

| Problem | Miejsce |
| --- | --- |
| Długa nazwa w aktywności wypycha czas poza kartę: wiersz ma 405 px przy 358 px miejsca na telefonie | S-001 |
| Dwie kolumny przy 768 px łamią nazwę nawet na sześć linii | S-001 |
| Punkty stanu zlewają się w jedną nieczytelną linię | S-001, S-002 |
| Kolejność według utworzenia, więc ostatnio używany projekt może być na końcu | S-001, S-002 |
| Kolumna z nazwą ma ok. 120 px, a filtry są ucięte przy 768–1100 px | S-002 |
| Postęp kroków nie jest widoczny na telefonie | S-002 |
| Obrys fokusu jest ucięty po bokach wiersza | S-001, S-002 |
| „Następny krok: Wszystkie kroki wykonane”, sam „3 godz.” oraz różne teksty pustego rejestru | S-001, S-002 |

- `ProjectRepository.listProjects()` zwraca kolejność utworzenia i zasila oba ekrany. Wyszukiwanie MCP ma osobne zapytanie.
- `compareActivityItems` ustala już kolejność ostatniej aktywności.

## Temporary Arrangements

- None.

## Required Implementation Behavior

### A. Kolejność

- `listProjects()` zwraca projekty od najnowszej zmiany, z tą samą regułą remisu co ostatnia aktywność. Projekty bez zapisanej zmiany są na końcu, w dotychczasowej kolejności.
- Sekcja W realizacji zachowuje tę kolejność. Sortowanie jest po stronie serwera, w jednym miejscu, a nie w ekranach.
- Odczyt karty i nieudany zapis nie zmieniają kolejności (AC-004). Wyszukiwanie i filtr ją zachowują.

### B. Wspólne teksty

- Skrót stanu to pierwszy akapit, czyli tekst do pierwszej pustej linii, z białymi znakami zamienionymi na pojedyncze spacje. Pełny stan pozostaje na karcie. Obsłużyć końce linii `\n` i `\r\n` oraz puste linie na początku.
- Czas względny dostaje „temu”: „12 min temu”, „3 godz. temu”, „3 dni temu”, „2 tyg. temu”. „teraz”, „wczoraj” i pełna data pozostają bez zmian.
- Bez otwartego kroku oba ekrany pokazują „Wszystkie kroki wykonane” albo „Brak zaplanowanego kroku”, bez etykiety „Następny krok”. „Brak kroku” znika. Oba ekrany korzystają z jednej funkcji.
- Pusty rejestr na obu ekranach: tytuł „Nie masz jeszcze projektów”, treść „Wystarczy nazwa. Opis, stan i kroki dodasz później albo poprosisz agenta, żeby dodał prowadzony projekt.” i przycisk „Dodaj pierwszy projekt”. Przycisk „Dodaj projekt” w nagłówku jest wtedy ukryty.

### C. Dashboard

- **Siatka kart:** jedna kolumna poniżej 1024 px, dwie od 1024 px. Karty w jednym rzędzie mają wspólne linie nazwy, stanu, kroku i stopki (`subgrid`). Bez obsługi `subgrid` karta ma pozostać czytelna.
- **Karta:** nazwa, skrót stanu do 2 linii, następny krok, stopka. Bez odznaki statusu. „Wszystkie kroki wykonane” ma ikonę znaku wykonania w kolorze statusu aktywnego.
- **Stopka:** postęp, ikona autora z widoczną nazwą („Ty”, „Codex”) i czas. Przy szerokości do 359 px i 1280–1365 px nazwa jest ukryta wizualnie, ale dostępna dla czytnika. Czytnik nie może odczytać autora dwa razy. Agent bez nazwy klienta to „Agent”, a brak autora lub czasu nie zostawia pustego przecinka.
- **Ostatnia aktywność:** długa nazwa skraca się wielokropkiem, a czas jest zawsze widoczny. Odznaka statusu tylko wtedy, gdy projekt nie jest w realizacji.
- **Linki:** usunąć link „Wszystkie projekty” pod aktywnością razem z nieużywanym stylem. Nagłówki obu sekcji mają tę samą wysokość (minimum 40 px).

### D. Lista

- **Od 1280 px:** tabela z nagłówkami i kolumnami `minmax(0,1.5fr) 108px minmax(0,1.3fr) 96px 132px`.
- **768–1279 px:** dwie kolumny `minmax(0,1fr) 124px`. Po lewej nazwa ze statusem, skrót stanu i następny krok, po prawej postęp i ostatnia zmiana. Bez nagłówków kolumn.
- **Do 767 px:** blok z nazwą, statusem, skrótem stanu, następnym krokiem, postępem i ostatnią zmianą.
- Skrót stanu ma jedną linię, a następny krok do 2 linii.
- **Pasek narzędzi:** filtry pod wyszukiwaniem poniżej 1280 px. Przy 768–1023 px zawijają się, na telefonie nadal się przewijają. Przewijanie do wybranego filtra i „Wyczyść wyszukiwanie i filtr” działają jak dziś.
- Teksty „Brak zmiany” i „Brak daty zmiany” pozostają.

### Wspólne dla C i D

- Fokus wiersza listy i aktywności jest rysowany do środka (`outline-offset: -2px`), więc jest widoczny z każdej strony.
- Nazwą dostępną linku karty i wiersza jest nazwa projektu (`aria-labelledby`). Opis (`aria-describedby`) obejmuje następny krok, postęp i ostatnią zmianę, a na liście także status. Makieta opisuje link tylko następnym krokiem. Pełniejszy opis jest celowy, bo bez niego czytnik straciłby informacje odczytywane dziś.
- Identyfikatory elementów są unikalne na stronie.
- Szkielety ładowania odpowiadają nowym układom. Błąd odczytu, brak wyników, nic w realizacji, brak aktywności i formularz dodawania działają bez zmian.

## Constraints And Decision Boundaries

- Kolory i odstępy pochodzą z istniejących tokenów i skali. Nazwy klas `v2-*` z makiety są robocze, w panelu użyć konwencji `pm-*`.
- Reguły wspólnych klas nie mogą zmienić karty projektu.
- Implementer may decide: nazwy funkcji i klas, podział na komponenty, sposób zapisu reguł CSS i układ testów.
- Implementer must escalate: zmianę odpowiedzi API, inne progi szerokości, nową zależność oraz odejście od VR-012–VR-015.

## Acceptance Criteria

Lokalnie:

- T3-1: projekt utworzony najwcześniej, ale zmieniony ostatnio, jest pierwszy na liście i w sekcji W realizacji. Projekty bez zmiany są na końcu, a kolejność jest taka sama przy każdym odczycie.
- T3-2: odczyt karty nie zmienia kolejności. Wynik wyszukiwania MCP ma dotychczasową kolejność.
- T3-3: skrót stanu z punktami pokazuje tylko pierwszy akapit. Stan jednoakapitowy, z `\r\n` i z pustą linią na początku daje poprawny skrót.
- T3-4: czas względny ma „temu” dla minut, godzin, dni i tygodni, a „teraz”, „wczoraj” i data pozostają bez zmian.
- T3-5: przy 320, 390, 768, 1024, 1280, 1366 i 1440 px w obu motywach nie ma poziomego przewijania strony ani treści wychodzącej poza kartę lub wiersz. Dotyczy to także najdłuższej nazwy projektu.
- T3-6: układ odpowiada VR-012–VR-015 w stanach typowym, wszystkie statusy, nic w realizacji i pusty rejestr.
- T3-7: karty w jednym rzędzie mają nazwę, stan, krok i stopkę na wspólnych liniach, także gdy jedna nie ma stanu lub kroku.
- T3-8: przy 768 i 1024 px widać wszystkie pięć filtrów. Na telefonie wiersz listy pokazuje postęp.
- T3-9: fokus klawiatury jest w całości widoczny na karcie, wierszu listy i wierszu aktywności. Link ma nazwę i opis zgodne ze specyfikacją.
- T3-10: Axe nie zgłasza naruszeń WCAG A/AA na obu ekranach w stanach typowym i pustym, w obu motywach. Karta projektu wygląda tak samo jak przed zmianą.

Na produkcji:

- T3-11: panel, `/healthz` i 13 narzędzi MCP działają, a liczba projektów się nie zmieniła.
- T3-12: właściciel sprawdza oba ekrany na komputerze i telefonie, na własnych projektach.

## Test Ownership

| Obszar | Wykonuje |
| --- | --- |
| Wskazane testy modułów, typy i build | Implementujący |
| Pełna regresja i T3-1–T3-4 | Codex |
| Przeglądarka, porównanie wizualne, fokus i Axe (T3-5–T3-10) | Codex |
| Wdrożenie i T3-11 | Codex po zgodzie właściciela |
| T3-12 | Właściciel |

## Allowed Self-Checks

Implementujący uruchamia wyłącznie:

- `npm run typecheck`, `npm run build`, `git diff --check`.
- `npx vitest run src/projects/change-repository.test.ts src/projects/repository.test.ts src/mcp/read.test.ts`.
- Nowe testy czystych funkcji w `web/src` dla skrótu stanu, czasu względnego i tekstu następnego kroku.

Pełne `npm test`, próby w przeglądarce i dostępność należą do Codexa.

## Codex Verification Plan

- Acceptance scenario source: T3-1–T3-12.
- Trwałe testy: T3-1–T3-4. Codex uzupełnia brakujące scenariusze i uruchamia pełne `npm test`.
- T3-5–T3-10: Chromium na zbudowanym serwerze i tymczasowej bazie. Dane mają obejmować bardzo długą nazwę, stan z punktami, brak stanu, brak kroków, wszystkie kroki wykonane, każdy status i zmianę agenta bez nazwy klienta.
- Nie używać kopii prawdziwych kart w dowodach zapisywanych w repozytorium. Zrzuty zachować w `.local-data/verification/`.
- Po odbiorze uzupełnić F-002 o kolejność według ostatniej zmiany, plan i dziennik realizacji.

## Deployment And Rollback

- Zadanie nie zmienia bazy. Wdrożenie wymaga zaliczonych T3-1–T3-10 i zgody właściciela, według [procedury wdrożenia](../../project/zima-production.md).
- Przed przełączeniem zapisać identyfikator `sha256` działającego obrazu i wykonać kopię bazy.
- Powrót: uruchomić zapisany obraz na bieżącej bazie. Dane i schemat pozostają bez zmian.

## Handoff Format

- Task reference: `M-008-TASK-003`.
- Files changed, behavior implemented and criteria addressed.
- Self-checks run and results.
- Deviations, risks, assumptions and follow-ups.

### Implementation Report — M-008-TASK-003 / revision 1

- Outcome: implementation-reported. Data: 2026-12-31. Wykonawca: Claude Code na polecenie właściciela. To nie jest niezależny odbiór. Bez commita i bez wdrożenia.
- Kolejność: `compareByLastChange` w `change-repository.ts`, użyte w `listProjects()` w `repository.ts`. Test w `change-repository.test.ts`.
- Panel: `DashboardScreen.tsx`, `ListScreen.tsx`, nowe `ChangeMeta.tsx` i `EmptyRegistry.tsx`, `stateSummary()` w `text.ts`, `format.ts`, `stepEditing.ts`, `app.css`. Testy w `text.test.ts` i `format.test.ts`.
- Samokontrola: pełne testy 496/496, `npm run typecheck`, `npm run build` i `git diff --check` bez błędów.
- Chromium na bazie syntetycznej: 112 widoków (4 zestawy danych, 2 motywy, 2 ekrany, 7 szerokości) bez poziomego przewijania i treści poza kartą. Axe bez naruszeń przy 390 i 1440 px. Kliknięcie w dowolnym miejscu karty i wiersza otwiera projekt.
- Karta projektu była identyczna z wersją 9f768ff w 24 porównaniach. Wykonano je przed M-009-TASK-002, które dodaje trzecią pozycję nawigacji.
- Odstępstwo: linkiem jest nazwa projektu, a jej obszar klikania obejmuje całą kartę lub wiersz. `aria-labelledby` na linku obejmującym całą treść naruszało WCAG 2.5.3 i T3-10. Nazwa dostępna linku pozostaje nazwą projektu, a opis jest zgodny ze specyfikacją.
- Niesprawdzone: czytnik ekranu, T3-11 i T3-12.

## Revision History

- Revision 1 — 2026-12-31: Initial contract. Przygotowane w Claude Code na zlecenie właściciela po zatwierdzeniu VR-012–VR-015.
