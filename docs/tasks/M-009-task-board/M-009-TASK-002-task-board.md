---
artifact: cursor-task-spec
version: 1
status: implementation-reported
stage: task-specification
task_id: TASK-002
task_ref: M-009-TASK-002
revision: 1
milestone: M-009
created: 2026-12-31
updated: 2026-12-31
sources:
  - docs/project/tasks-board-plan.md
  - docs/project/screen-spec.md
  - docs/project/design-system.md
  - docs/project/design-source/tasks-v1/tasks.css
related:
  - docs/project/implementation-plan.md
  - docs/tasks/M-009-task-board/M-009-TASK-001-step-in-progress.md
  - docs/tasks/M-008-card-quality/M-008-TASK-003-dashboard-list-layout.md
depends_on: [M-009-TASK-001, M-008-TASK-003]
tags: [panel, tasks, kanban, accessibility]
---

# M-009-TASK-002 - Widok Zadania

## Objective

Właściciel widzi kroki wszystkich projektów jako zadania w trzech kolumnach i zmienia ich stan bez otwierania karty.

## Scope

In scope:

- **A. Nawigacja:** trzecia pozycja „Zadania”, adres `/tasks`, powrót z karty do Zadań.
- **B. Tablica:** kolumny, grupy, wyszukiwanie i wybór projektów.
- **C. Zmiana stanu:** przycisk, menu, przeciąganie i „Cofnij”.
- **D. Stany:** ładowanie, błąd odczytu, puste, brak wyników, konflikt i błąd zapisu.
- **E. Testy** logiki tablicy.

Out of scope:

- Dodawanie zadania z tablicy (M-009-TASK-004) i narzędzie MCP (M-009-TASK-003).
- Samoczynne odświeżanie. Tablica czyta dane przy otwarciu.
- Zmiany API, bazy i karty projektu.

## Completion Boundary And Dependencies

- This task is complete when: T2-1–T2-10 przechodzą lokalnie, a T2-11 i T2-12 na produkcji.
- Wdrażać razem z M-009-TASK-001. Oba zadania i M-008-TASK-003 były kodowane kolejno, przed odbiorem poprzedniego, na polecenie właściciela.
- Permitted source areas: `web/src/` i adres panelu w `src/app.ts`.
- Forbidden changes: `src/mcp/`, migracje, kształt odpowiedzi API, nowe zależności, wartości tokenów, wygląd S-001–S-003 poza nową pozycją nawigacji.

## Context And Source Of Truth

- [S-006](../../project/screen-spec.md#s-006---zadania), VR-016 i VR-017 w [design-brief](../../project/design-brief.md), reguły w [tasks.css](../../project/design-source/tasks-v1/tasks.css).
- Odczyt `GET /api/tasks` i stan `in_progress` pochodzą z [M-009-TASK-001](M-009-TASK-001-step-in-progress.md).

## Temporary Arrangements

- Do M-009-TASK-004 ekran nie ma przycisku „Dodaj zadanie”. Pusty stan prowadzi do listy projektów.

## Required Implementation Behavior

### A. Nawigacja

- „Zadania” są po „Wszystkie projekty” w panelu bocznym i dolnej nawigacji. Adres działa przy bezpośrednim wejściu, odświeżeniu i po logowaniu.
- Karta otwarta z tablicy wraca do „Zadań” i zaznacza tę pozycję w nawigacji.

### B. Tablica

- Zakres: „Planowane i prowadzone projekty” (domyślnie), „Wszystkie projekty” albo jeden projekt. Wyszukiwanie obejmuje treść zadania i nazwę projektu, bez rozróżniania wielkości liter. Liczniki kolumn dotyczą widocznych zadań.
- Planowane: grupy „Następne w projektach” i „Dalsze”, gdy obie mają zadania. Kolejność pochodzi z odczytu. Przy jednym projekcie jest jedna lista, a następny krok ma odznakę „Następny”.
- W realizacji i Zakończone: od najnowszego rozpoczęcia lub zakończenia. Zakończone pokazują 10 zadań i „Pokaż starsze (N)”.
- Karta zadania i progi szerokości według S-006. Poniżej 1024 px jest `tablist`. Na początku wybrana jest W realizacji, a gdy jest pusta, Planowane.

### C. Zmiana stanu

- Zadanie zmienia kolumnę dopiero po potwierdzeniu zapisu. Do tego czasu karta jest przygaszona i nie przyjmuje drugiego polecenia. Można równolegle zmieniać inne zadania.
- Po zapisie tablica przejmuje kroki projektu z odpowiedzi, ale nie cofa kroku do starszej wersji. Kolejność projektów na ekranie zmienia dopiero nowy odczyt.
- Komunikat „Przeniesiono do „…”” z „Cofnij” znika po 10 s, chyba że ma fokus lub wskaźnik. „Cofnij” zapisuje poprzedni stan jako nową zmianę, więc autorem i czasem jest właściciel i chwila cofnięcia.
- Konflikt: komunikat przy zadaniu, które jest pokazane w aktualnej kolumnie, także poza wynikami wyszukiwania i limitem. Znika po zmianie wyszukiwania lub zakresu. Tablica nie ponawia zapisu.
- Błąd: zadanie zostaje, a „Ponów” wysyła to samo polecenie z tym samym kluczem. Komunikat nie twierdzi, że zapis się nie wykonał, bo odpowiedź mogła zaginąć.
- Usunięty projekt lub krok: ponowny odczyt tablicy. Sesja wygasła: logowanie i powrót na `/tasks`.
- Przeciąganie działa od 1024 px i zmienia tylko stan.
- Fokus: po przeniesieniu trafia na „Cofnij”, a po cofnięciu na menu zadania, tylko jeśli był na tym zadaniu lub komunikacie. Po konflikcie zostaje przy zadaniu.

### D. Stany i dostępność

- Teksty według S-006. Gdy projekty planowane i prowadzone nie mają zadań, a inne mają, akcją jest „Pokaż wszystkie projekty”.
- Menu: `role="menu"`, strzałki, Home, End, Esc i Tab. Nazwy przycisków zawierają treść zadania.

## Constraints And Decision Boundaries

- Implementer may decide: podział na komponenty, nazwy klas `pm-*` i układ testów.
- Implementer must escalate: zmianę API, inne progi szerokości i odejście od VR-016–VR-017 poza opisanym wyżej brakiem dodawania.

## Acceptance Criteria

Lokalnie:

- T2-1: kroki otwarte są w Planowanych, rozpoczęte w W realizacji, a wykonane w Zakończonych. Kolejność i grupy są zgodne z B.
- T2-2: zakres i wyszukiwanie działają razem, a „Wyczyść wyszukiwanie i filtr” przywraca widok domyślny.
- T2-3: każde przejście między kolumnami działa z przycisku lub menu, a od 1024 px także przeciąganiem.
- T2-4: „Cofnij” przywraca poprzednią kolumnę. Po zmianie w międzyczasie pokazuje konflikt.
- T2-5: konflikt nic nie zapisuje i pokazuje aktualny stan przy zadaniu.
- T2-6: po utraconej odpowiedzi „Ponów” kończy się jedną zmianą kroku.
- T2-7: zmiana z tablicy jest widoczna na karcie i odwrotnie po odświeżeniu. Powrót z karty prowadzi do Zadań.
- T2-8: przy 320, 390, 768, 1024, 1280 i 1440 px w obu motywach nie ma poziomego przewijania ani treści poza kartą. Wygląd odpowiada VR-016 i VR-017.
- T2-9: Axe nie zgłasza naruszeń WCAG A/AA w stanach: typowy, menu, po przeniesieniu, konflikt, błąd zapisu, brak wyników, brak zadań i błąd odczytu.
- T2-10: cały przebieg, z „Cofnij”, działa z samej klawiatury. Fokus nie ginie po zmianie.

Na produkcji:

- T2-11: panel, `/healthz` i 13 narzędzi MCP działają. Liczba kroków się nie zmieniła.
- T2-12: właściciel sprawdza tablicę na komputerze i telefonie.

## Test Ownership

| Obszar | Wykonuje |
| --- | --- |
| Testy logiki, typy, build, przeglądarka i Axe dla T2-1–T2-10 | Implementujący |
| Niezależna weryfikacja T2-1–T2-10 | Codex |
| Wdrożenie i T2-11 | Codex po zgodzie właściciela |
| T2-12 | Właściciel |

## Deployment And Rollback

Zadanie nie zmienia bazy. Wdrożenie i powrót według [M-009-TASK-001](M-009-TASK-001-step-in-progress.md#deployment-and-rollback).

## Handoff Format

- Task reference: `M-009-TASK-002`.
- Files changed, behavior implemented and criteria addressed.
- Self-checks run and results.
- Deviations, risks, assumptions and follow-ups.

### Implementation Report — M-009-TASK-002 / revision 1

- Outcome: implementation-reported. Data: 2026-12-31. Wykonawca: Claude Code na polecenie właściciela. To nie jest niezależny odbiór. Bez commita i bez wdrożenia.
- Nawigacja (A): `App.tsx`, `Shell.tsx`, `navigation.ts`, `session.tsx` i adres `/tasks` w `src/app.ts`.
- Tablica i stany (B, D): nowe `TasksScreen.tsx`, `TaskCard.tsx` i `taskBoard.ts`. Odczyt w `web/src/api.ts`, style w `app.css`. `ChangeMeta.tsx` udostępnia wspólny `AuthorTime`.
- Zmiana stanu (C): nowe `useTaskBoard.ts`. `saveStepState` przyjmuje też `in_progress`, a konflikt zwraca cały krok.
- Testy (E): nowe `taskBoard.test.ts`.
- Samokontrola: pełne testy 496/496, `npm run typecheck`, `npm run build` i `git diff --check` bez błędów.
- Chromium na bazie syntetycznej: T2-8 bez problemów w 4 zestawach danych, obu motywach i 6 szerokościach. Przebieg T2-3–T2-7 i T2-10 zaliczony, w tym klawiatura, przeciąganie, konflikt przy „Cofnij”, utracona odpowiedź z jednym zapisem oraz logowanie z powrotem na `/tasks`.
- Axe bez naruszeń w stanach z T2-9. Stany po zmianie, menu, konflikt i błędy sprawdzono w jasnym motywie, a typowy i pusty w obu.
- Dodano względem S-006: „Pokaż wszystkie projekty”, gdy planowane i prowadzone projekty nie mają zadań.
- Niesprawdzone: czytnik ekranu, dotyk na prawdziwym telefonie, Safari, T2-11 i T2-12.
- Do uwzględnienia przy wdrożeniu: panel otwarty przed wdrożeniem trzeba odświeżyć. Powód jest w raporcie M-009-TASK-001.

## Revision History

- Revision 1 — 2026-12-31: Initial contract. Przygotowane i implementowane w Claude Code na polecenie właściciela. Weryfikuje Codex.
