---
artifact: cursor-task-spec
version: 1
status: implementation-reported
stage: task-specification
task_id: TASK-001
task_ref: M-009-TASK-001
revision: 1
milestone: M-009
created: 2026-12-31
updated: 2026-12-31
sources:
  - docs/project/tasks-board-plan.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
related:
  - docs/project/implementation-plan.md
  - docs/project/zima-production.md
depends_on: [M-008-TASK-002]
tags: [steps, sqlite, http, activity]
---

# M-009-TASK-001 - Stan „W realizacji” kroku i odczyt zadań

## Objective

Krok można oznaczyć jako rozpoczęty, a jeden odczyt zwraca kroki wszystkich projektów jako zadania. Karta, dashboard i lista projektów działają jak dotąd.

## Scope

In scope:

- **A. Baza:** migracja 015.
- **B. Zapis:** rozpoczęcie kroku przez istniejące polecenie zmiany stanu.
- **C. Odczyt:** `GET /api/tasks`.
- **D. Ślady zmiany:** dziennik zmian i ostatnia aktywność.
- **E. Testy** dla A–D.

Out of scope:

- Ekran Zadania, nawigacja i adres `/tasks` (M-009-TASK-002).
- Narzędzie MCP do rozpoczynania kroku i zmiana instrukcji serwera (M-009-TASK-003).
- Rozpoczęty krok przy rejestracji projektu lub dopisywaniu kroków przez agenta. Nowe kroki są nadal `open` albo `done`.

## Completion Boundary And Dependencies

- This task is complete when: T1-1–T1-10 przechodzą lokalnie, a T1-11 na kopii bazy z Zimy. Rozpoczęcia kroku nie widać jeszcze w panelu poza ostatnią aktywnością, więc wdrożenie może poczekać na M-009-TASK-002.
- M-008-TASK-002 jest odebrane (DL-092). Zadanie nie zależy od M-008-TASK-003.
- Permitted source areas: `migrations/015_*`, `src/db/migrations.ts`, `src/projects/`, `src/app.ts`, `web/src/api.ts`, `web/src/components/changeText.ts` i testy obok tych plików.
- Forbidden changes: wartości `project_step.state`, wygląd panelu, narzędzia i opisy MCP, nowe zależności.

## Context And Source Of Truth

- [Zatwierdzony plan M-009](../../project/tasks-board-plan.md), [S-006](../../project/screen-spec.md#s-006---zadania).
- `project_step.state` ma ograniczenie CHECK z wartościami `open` i `done`. Nowa wartość wymagałaby przebudowy tabeli, a poprzednia wersja aplikacji nie odczytałaby takiego kroku.

## Temporary Arrangements

- None.

## Required Implementation Behavior

### A. Migracja 015

- Dodaje do `project_step` opcjonalne kolumny `started_at`, `started_by`, `started_by_type` i `started_by_name`. Nie zmienia istniejących wierszy.
- Wersja 015 jest wymagana przy starcie.
- Stan zadania wynika z zapisu:

| Zadanie | `state` | `started_at` |
| --- | --- | --- |
| `planned` | `open` | puste |
| `in_progress` | `open` | wypełnione |
| `done` | `done` | dowolne |

### B. Zapis

- `POST /api/projects/:projectId/steps/:stepId/state` przyjmuje w `state` także `in_progress`. Zapisany `state` to wtedy `open`.
- `in_progress` zapisuje czas i autora rozpoczęcia oraz czyści dane wykonania. Działa z każdego stanu, także z `done`, jako jeden zapis. Czas oznacza ostatnie rozpoczęcie, więc wznowienie zapisuje nowy.
- `done` zapisuje wykonanie i zachowuje dane rozpoczęcia.
- `open` czyści dane rozpoczęcia i wykonania. Ponowne otwarcie kroku na karcie daje więc zadanie planowane.
- Każda zmiana podnosi wersję kroku o jeden. Kontrola wersji, klucz powtórzeń i odpowiedzi 409 działają jak przy `done`.
- Skróty poleceń `open` i `done` pozostają takie same, więc powtórzenie sprzed wdrożenia zwraca zapamiętany wynik.
- Edycja treści i zmiana kolejności nie zmieniają rozpoczęcia.
- Widok kroku dostaje pola `startedAt`, `startedBy`, `startedByType` i `startedByName`. Trafią przez to także do odczytu karty przez MCP, jako samo dodanie pól. Zapamiętane wyniki sprzed migracji nie mają tych pól i przy odtworzeniu dostają `null`.
- Następny krok i postęp nie zależą od rozpoczęcia.

### C. Odczyt zadań

- `GET /api/tasks` ma ochronę dashboardu: kontrola hosta, sesja właściciela i `no-store`. Niczego nie zapisuje.
- Odpowiedź:

```text
{ projects: [{ id, name, status, stepCount, nextStepId }],
  tasks: [{ id, projectId, text, state, position, version,
            startedAt, startedBy, startedByType, startedByName,
            doneAt, doneBy, doneByType, doneByName }] }
```

- `projects` obejmuje wszystkie projekty, także bez kroków, od ostatnio zmienionego. Remis rozstrzyga ta sama reguła co w ostatniej aktywności. Projekty bez zapisanej zmiany są na końcu, w kolejności listy projektów.
- `tasks` są w kolejności projektów, a w projekcie w kolejności kroków. `position` liczy się od 1.
- `nextStepId` to pierwszy otwarty krok, z tej samej funkcji co na karcie.
- Podział na kolumny, filtr i sortowanie kolumn należą do ekranu w M-009-TASK-002.
- Odczyt używa stałej liczby zapytań, niezależnie od liczby projektów.

### D. Ślady zmiany

- Dziennik zmian zapisuje przy zmianie stanu klucze `state` i `startedAt`, które się zmieniły. Kształt pozostałych wpisów się nie zmienia.
- Ostatnia aktywność ma nowy rodzaj `stepStarted` z treścią „Rozpoczęto krok „…”” i autorem rozpoczęcia. Przy równym czasie jest ważniejszy niż `stepUpdated` i mniej ważny niż `stepDone`.

## Constraints And Decision Boundaries

- Implementer may decide: nazwy funkcji i plików, układ zapytań i testów.
- Implementer must escalate: zmianę wartości `state`, istniejących odpowiedzi API poza dodaniem pól, zależności lub zachowania narzędzi MCP.

## Acceptance Criteria

- T1-1: migracja 014 → 015 zachowuje wszystkie wiersze i kolumny kroków. Nowe kolumny są puste, a kontrole integralności i kluczy obcych poprawne.
- T1-2: rozpoczęcie kroku zapisuje czas, autora i wersję, a zapisany `state` pozostaje `open`. Następny krok, postęp i status projektu są takie same.
- T1-3: przejścia planned → in_progress → done → in_progress → planned dają oczekiwane dane rozpoczęcia i wykonania.
- T1-4: stara wersja daje konflikt z aktualnym krokiem i nic nie zapisuje. Dotyczy to też oznaczenia wykonania na wersji sprzed rozpoczęcia.
- T1-5: powtórzenie z tym samym kluczem zwraca pierwszy wynik i nie tworzy drugiej zmiany. Inny stan pod tym samym kluczem jest odrzucony.
- T1-6: zapamiętany wynik bez pól rozpoczęcia daje się odtworzyć.
- T1-7: `GET /api/tasks` bez sesji daje 401. Z sesją zwraca projekty i zadania w opisanej kolejności, także projekt bez kroków, wstrzymany i zakończony.
- T1-8: ostatnia aktywność pokazuje rozpoczęcie z właściwym autorem. Późniejsza edycja treści jest zwykłą zmianą kroku.
- T1-9: dziennik zmian zawiera rozpoczęcie, a przy błędzie dziennika zmiana kroku jest cofnięta.
- T1-10: pełne testy, typy i build przechodzą. Karta, dashboard i lista wyglądają jak wcześniej.
- T1-11: próba powrotu na kopii bazy z Zimy przechodzi według [opisu](#rollback).

## Test Ownership

| Obszar | Wykonuje |
| --- | --- |
| Testy modułów i HTTP dla T1-1–T1-9, typy, build, pełna regresja lokalna | Implementujący |
| Niezależna weryfikacja T1-1–T1-10, w tym przegląd panelu w przeglądarce | Codex |
| T1-11 | Codex, dostęp do Zimy zapewnia właściciel |

## Deployment And Rollback

Wdrożenie wymaga zgody właściciela i przebiega według [procedury wdrożenia](../../project/zima-production.md): świeża kopia bazy, zapisany identyfikator `sha256` działającego obrazu.

### Rollback

Poprzedni obraz działa na bazie 015, bo wymienia własne kolumny. Próba na kopii:

1. Nowa wersja: migracja, rozpoczęcie dwóch kroków.
2. Poprzednia wersja: karta pokazuje oba jako otwarte. Pierwszy oznaczyć jako wykonany i ponownie otworzyć.
3. Nowa wersja: dane i wersje kroków są zachowane.

Znane ograniczenie: poprzednia wersja nie czyści rozpoczęcia. Pierwszy krok wróci więc jako „w realizacji”, a nie „planowany”. Właściciel może go przenieść ręcznie.

## Handoff Format

- Task reference: `M-009-TASK-001`.
- Files changed, behavior implemented and criteria addressed.
- Self-checks run and results.
- Deviations, risks, assumptions and follow-ups.

## Revision History

- Revision 1 — 2026-12-31: Initial contract. Przygotowane i implementowane w Claude Code na polecenie właściciela. Weryfikuje Codex.

### Implementation Report — M-009-TASK-001 / revision 1

- Outcome: implementation-reported. Data: 2026-12-31. Wykonawca: Claude Code na polecenie właściciela. To nie jest niezależny odbiór. Bez commita i bez wdrożenia.
- Baza (A): `migrations/015_step_started.sql`, `src/db/migrations.ts`.
- Zapis (B): `step.ts`, `step-request.ts`, `step-repository.ts`, `step-routes.ts`. Odtwarzanie starych wyników także w `repository.ts`.
- Odczyt (C): nowe `task.ts` i `task-routes.ts`, `readTasks` w `repository.ts`, adres w `src/app.ts`.
- Ślady (D): `change.ts`, `change-repository.ts`, `web/src/api.ts`, `web/src/components/changeText.ts`.
- Testy (E): nowe `src/projects/task.test.ts` (T1-2–T1-9, w tym HTTP) i `web/src/components/changeText.test.ts`, migracja 014 → 015 w `migrations.test.ts` (T1-1). W `context-request.test.ts` dane testowe dostały nowe pola.
- Samokontrola: pełne `npm test` 488/488 w 37 plikach, `npm run typecheck`, `npm run build` i `git diff --check` bez błędów.
- Próba powrotu na bazie syntetycznej, poprzednia wersja z commita 9f768ff: zaliczona, integralność i klucze obce poprawne. Znane ograniczenie potwierdzone: krok wykonany i otwarty w poprzedniej wersji wraca jako „w realizacji”. T1-11 na kopii z Zimy pozostaje do wykonania.
- Niesprawdzone: panel w przeglądarce (część T1-10).
- Do uwzględnienia przy wdrożeniu: panel otwarty przed wdrożeniem nie zna rodzaju `stepStarted`. Po rozpoczęciu kroku może odrzucić odczyt dashboardu lub listy do czasu odświeżenia strony.
- Dokumenty F-003, architektura i sekcja M-009 w planie implementacji czekają na Codexa zgodnie z [planem M-009](../../project/tasks-board-plan.md).
