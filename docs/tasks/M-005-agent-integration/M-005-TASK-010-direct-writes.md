---
artifact: cursor-task-spec
version: 1
status: implementation-reported
stage: task-specification
task_id: TASK-010
task_ref: M-005-TASK-010
revision: 1
milestone: M-005
created: 2026-12-27
updated: 2026-12-27
sources:
  - docs/mcp-autonomous-writes.md
  - docs/project/functional-spec.md
  - docs/project/technical-architecture.md
  - docs/project/implementation-plan.md
  - docs/project/delivery-log.md
related:
  - docs/project/status.md
  - docs/project/zima-production.md
  - docs/tasks/M-005-agent-integration/M-005-TASK-008-project-change-log.md
  - docs/tasks/M-005-agent-integration/M-005-TASK-009-project-identity.md
depends_on: [M-005-TASK-009]
tags: [mcp, direct-write, authorization]
---

# M-005-TASK-010 - Samodzielne zapisy agentów w trybie direct

## Objective

Agent z aktywnym tokenem dopisuje postęp do karty projektu planowanego lub w realizacji bez formularza, wiązania katalogu i czynności w terminalu. Kartę wskazują dokładne ID i bieżąca nazwa. Decyzje zastrzeżone dla właściciela nadal wymagają formularza MCP.

## Wykonawca

Właściciel zlecił 2026-12-27 przygotowanie specyfikacji i implementację w jednej sesji Claude Code, poza zwykłym podziałem Codex i Cursor. Sekcje dotyczące Cursora obowiązują tego wykonawcę. Ta sama sesja uruchamia testy, więc jej wynik nie jest niezależnym odbiorem.

## Scope

In scope:

- **A. Tryb.** `mode` przyjmuje `direct`, `bound` i `propose`. Domyślny jest `direct`. Wywołanie bez `mode`, ale z `attestation`, pozostaje `bound`, żeby działały dotychczasowe wywołania. Jawne `direct` z `attestation` to `invalid_input`.
- **B. Nazwa karty.** Siedem narzędzi zapisu przyjmuje `projectName`. W `direct` jest wymagana, w `bound` i `propose` opcjonalna, ale podana zawsze jest sprawdzana.
- **C. Reguły formularza** według tabeli poniżej, wspólne dla `direct` i `bound`.
- **D. Instrukcje i opisy narzędzi** opisują ścieżkę domyślną, nazwę z markera i reakcję na `name_mismatch`.
- **E. Testy regresyjne** i aktualizacja dokumentów wskazanych w §7 [decyzji](../../mcp-autonomous-writes.md#7-miejsca-do-aktualizacji).

Out of scope:

- Panel, podgląd logu, przywracanie wartości, naprawa identyfikatora woluminu w `bound`, automatyczne wykrywanie kopii.
- Zmiana `create_project`, helpera, formatu markera i migracje.
- Wdrożenie na Zimie oraz próby natywnych klientów. To drugi etap odbioru, opisany niżej.

## Completion Boundary And Dependencies

- This task is complete when: kryteria lokalne przechodzą, wersja jest wdrożona na Zimie po próbie DL-083, a Codex i Claude Code zaliczyły próby natywne z §6 decyzji.
- Deliberately deferred: wdrożenie i próby natywne wymagają właściciela (konsola Zimy, hasło, restart Maca i klientów). Implementacja kończy się stanem `implementation-reported`.
- Permitted source areas: `src/mcp/write.ts`, `src/mcp/write-tools.ts`, `src/mcp/server.ts`, testy w `src/mcp/`, dokumenty wskazane w E.
- Forbidden changes: migracje, zależności, `web/`, helper, `src/projects/`, rejestry ponowień.

## Context And Source Of Truth

- [Decyzje właściciela](../../mcp-autonomous-writes.md): §1, §4.1, §4.3 i §6.
- [ADR-004 i kolejność względem R-02](../../project/technical-architecture.md), AC-020, AC-021, AC-024–AC-027.
- [DL-083](../../project/delivery-log.md) (próba przed produkcją) i DL-088 (kontrakt tożsamości karty).

## Preconditions And Current State

- TASK-008 i TASK-009 przyjęte w lokalnym `dev` (`1be3abc`), 425 testów przechodzi.
- Produkcja działa na `220fff3` ze schematem 012. TASK-008 i TASK-009 nie są wdrożone, więc wdrożenie obejmie trzy zadania i migrację 013.
- `findCardWithNameMatch` rozróżnia nazwę bieżącą, dawną z ostatnich 30 dni i nieznaną.
- Tabela `mcp_write_confirmation` dopuszcza tylko `bound` i `propose`.

## Temporary Arrangements

- None.

## Required Implementation Behavior

### Kiedy potrzebny jest formularz

| Operacja | Planowany, w realizacji | Wstrzymany, zakończony |
|---|---|---|
| Wpis historii, grupa wpisów, bieżący stan, wykonanie kroku, dodanie linku | bez formularza | formularz |
| Zmiana lub usunięcie linku, zmiana statusu, opis, plan i nowe kroki | formularz | formularz |
| Dowolna operacja w `propose` | formularz | formularz |

Grupa wpisów w `bound` także przestaje wymagać formularza. Zweryfikowane powiązanie nie może mieć mniejszych praw niż sam token.

### Kolejność sprawdzeń

1. Aktywny token. Unieważniony daje `unauthorized`.
2. Ponowienie z tym samym kluczem i treścią zwraca zapisany wynik, także po zmianie nazwy lub statusu karty. Inna treść daje `idempotency_conflict`.
3. W `direct` brak `projectName` daje `invalid_input` ze wskazaniem, skąd wziąć nazwę.
4. Istnienie karty, potem nazwa. Niezgodna daje `name_mismatch` z `nameMatch`. Przy `previous` odpowiedź podaje `currentName` i każe odświeżyć plik. Przy `unknown` nie podaje nazwy i każe zapytać właściciela.
5. W `bound` poświadczenie, potem wersja, zgodność linku lub kroków i status.

Token, ponowienie, istnienie karty, nazwa, status i wersja są sprawdzane ponownie w transakcji zapisu. Zapis, log zmian i rejestr ponowień powstają razem. Błąd bazy wycofuje całość i zwraca `unavailable` bez treści błędu.

### Formularz z trybu direct

- Zapis `direct`, który wymaga decyzji, otwiera formularz jako `propose`. Nie potrzeba migracji, a formularz mówi, że nie tworzy powiązania.
- Podana nazwa należy do decyzji. Wznowienie z inną nazwą zamyka formularz jako niezgodny.
- Zmiana nazwy karty między formularzem a zgodą zwraca `name_mismatch` i zamyka formularz.
- Jeśli projekt zostanie wstrzymany lub zakończony przed samodzielnym zapisem, otwiera się formularz.
- Klient bez obsługi formularzy dostaje `form_unsupported`, a zapis nie powstaje.

## Constraints And Decision Boundaries

- Serwer nie potwierdza katalogu w `direct`. Właściciel przyjął ryzyko kopii markera (R-02).
- `projectName` nie jest poświadczeniem ani uprawnieniem. Chroni przed pomyleniem karty.
- Instrukcja serwera mieści się w 4096 znakach, a najważniejsze zasady w pierwszych 512.
- Liczba narzędzi pozostaje 13.
- Cursor may decide: nazwy funkcji pomocniczych i układ testów.
- Cursor must escalate: zmianę tabeli formularzy, schematu bazy lub uprawnień.

## Acceptance Criteria

- T10-1 (§6.1, §6.4): token bez urządzenia i powiązania zapisuje pięć operacji pierwszego wiersza tabeli w projekcie planowanym i w realizacji, także bez repozytorium. Nie powstaje formularz ani powiązanie.
- T10-2 (§6.7, AC-021): pozostałe operacje i każdy zapis w projekcie wstrzymanym lub zakończonym otwierają formularz. Odmowa niczego nie zmienia, zgoda zapisuje dokładnie pokazaną zmianę.
- T10-3 (§6.5): `previous` i `unknown` niczego nie zapisują. Po podaniu bieżącej nazwy zapis przechodzi.
- T10-4 (§6.6, AC-020): po unieważnieniu tokenu zapis i ponowienie są odrzucane.
- T10-5 (§6.8, AC-026): zapis `direct` tworzy pozycję logu z klientem jako autorem i źródłem `mcp`. Ponowienie i odrzucenie jej nie tworzą.
- T10-6: `bound` z poświadczeniem i bez `mode` działa jak dotąd, a `propose` zawsze otwiera formularz.
- T10-7 (§6.1–6.3, §6.5): po wdrożeniu nowa sesja i sesja po restarcie Maca w Codexie i Claude Code zapisują postęp do właściwej karty bez formularza i terminala.

## Allowed Cursor Self-Checks

- `npm run typecheck`, `npm run build`, `npm test`, `git diff --check`, `python3 .agents/scripts/validate-project-artifacts.py`.

## Codex Verification Plan

- Acceptance scenario source: T10-1–T10-7 i §6 decyzji.
- Executable evidence: trwałe testy `src/mcp/direct.test.ts` i zaktualizowane testy trybów. Próba HTTP zbudowanego serwera na tymczasowej bazie z prawdziwym tokenem.
- Checks Codex will run: przegląd zmian, pełny zestaw testów, a przed produkcją próba DL-083 na izolowanej Zimie: kopia, odtworzenie, migracja 012 → 013 i restart. Potem próby natywne T10-7.
- Environment readiness: lokalnie Node 26.8.1 i fikcyjne dane. Etap Zimy i klientów wymaga obecności właściciela.

## Cursor Handoff Format

- Task reference: `M-005-TASK-010`.
- Files changed, behavior implemented, self-checks, deviations and risks.
- Temporary arrangements actually used: none.

## Revision History

- Revision 1 — 2026-12-27: Initial contract. Specyfikacja i implementacja w Claude Code na zlecenie właściciela.

## Codex Delivery History

### Implementation Report — M-005-TASK-010 / revision 1

- Outcome: implementation-reported. Data: 2026-12-27. Wykonawca: Claude Code. To nie jest niezależny odbiór.
- Zmienione pliki: `src/mcp/write.ts` i `src/mcp/server.ts`. Nowy `src/mcp/direct.test.ts`. Zaktualizowane testy `write`, `links` i `guidance`. `write-tools.ts` nie wymagał zmian. Bez migracji i nowych zależności.
- Testy: `npm run typecheck`, `npm run build`, `npm test` 436/436 w 31 plikach.
- T10-1–T10-6: zaliczone lokalnie w `src/mcp/direct.test.ts`, w tym zmiana nazwy i statusu między odczytem a zapisem oraz awaria zapisu logu.
- Próba HTTP: `node .local-data/verification/m005-task010-r1/http.mjs <pusty katalog> claude` na zbudowanym serwerze i tymczasowej bazie. Zapisy, ponowienie po restarcie serwera, odmowa przy obcej nazwie, `form_unsupported` w projekcie wstrzymanym i HTTP 403 po odwołaniu tokenu.
- Natywny Claude Code: świeża sesja `claude -p` z modelem Sonnet, w katalogu z plikiem formatu 2 i bez wiązania, zapisała wpis i bieżący stan właściwej karty. Zero formularzy i powiązań.
- Zmiany zachowania: grupa wpisów w `bound` nie wymaga formularza w projekcie planowanym lub w realizacji. Awaria samodzielnego zapisu zwraca `unavailable` bez treści błędu bazy. Zapis bez `mode` i bez poświadczenia zwraca `invalid_input` o brakującej nazwie zamiast `unbound`.
- Do zrobienia: niezależny przegląd, próba DL-083, wdrożenie TASK-008–010 na Zimie i T10-7 w Codexie i Claude Code, także po restarcie Maca. Wymagają udziału właściciela.
