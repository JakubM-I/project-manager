---
artifact: delivery-log
version: 1
status: active
created: 2026-12-12
updated: 2026-12-12
related:
  - docs/project/implementation-plan.md
---

# Delivery Log

## DL-001 - M-001-TASK-001 / revision 1

- Milestone: M-001
- Outcome: changes-required
- Date: 2026-12-12
- Verification evidence: w świeżej kopii `npm ci --no-audit --no-fund`, `npm run typecheck` i `npm run build` przeszły. Na macOS arm64, Node 26.8.1 i npm 11.19.0 uruchomiono `npm start` na dwóch wolnych portach z odrębnymi `PM_DB_PATH`. Sprawdzono nasłuch przez `lsof`, `/healthz`, stan plików przez zapytania SQLite oraz ustawienia połączenia przez import funkcji otwierającej bazę. Restart zachował wpis i jedną wersję. Błędna konfiguracja oraz migracja z dopisanym DDL i zapisem do nieistniejącej tabeli kończyły proces przed gotowością. Próba awarii migracji nie zostawiła tabel ani wersji.
- Verification evidence: dwa wyniki ujemne dały błędny sukces. Wstawienie samej nazwy do `projects` zapisało `id = NULL`. Start z pustym katalogiem `dist/migrations` zwrócił `/healthz` HTTP 200. Zapytanie o tabele tej bazy zwróciło pustą listę.
- Delivery decision: [korekta w kontrakcie](../tasks/M-001-local-foundation/M-001-TASK-001-local-start-sqlite-migration.md#verification-result--m-001-task-001--revision-1). Wymagany jest identyfikator projektu na poziomie SQLite oraz odmowa startu przy braku pierwszej migracji w buildzie.
- Deviations: oba błędy są w zakresie rewizji 1. Brak osobnego raportu Cursor w bieżącym wątku. Implementację zidentyfikowano na podstawie zakresu zmian i sprawdzono niezależnie.
- Downstream implications: pending
- Impact and action: M-001-TASK-002 czeka na zaakceptowaną i zapisaną w checkpointcie poprawkę pierwszego zadania. Brak zmiany produktu, architektury lub planu.
- Next action: użytkownik zatwierdza wniosek o korektę. `cc-task-spec` przygotowuje rewizję 2, a `cc-task-verify` po implementacji ponawia próby.

## DL-002 - M-001-TASK-001 / revision 2

- Milestone: M-001
- Outcome: accepted
- Date: 2026-12-12
- Verification evidence: macOS arm64, Node 26.8.1 i npm 11.19.0. Na świeżej kopii przeszły `npm ci --offline --no-audit --no-fund` z cache użytego w DL-001, `npm run typecheck` i `npm run build`. Niezależna jednorazowa próba uruchamiała `npm start` z dwoma parami `PM_PORT` i `PM_DB_PATH`, sprawdzała `lsof`, `GET /healthz` i zapytania do baz SQLite. PRAGMA z funkcji aplikacji: `foreign_keys=1`, `journal_mode=wal`, `busy_timeout=5000`. Restart zachował syntetyczny wpis i jeden wpis migracji `001`. Przy błędnym porcie, błędnej ścieżce i nieudanym DDL nie powstała gotowość. Nieudana migracja wycofała DDL i rejestr wersji.
- Verification evidence: próby `INSERT INTO projects(name) VALUES (...)` oraz `INSERT INTO projects(id,name) VALUES (NULL,...)` zostały odrzucone przez ograniczenie `NOT NULL`. W jednorazowych buildach z pustym katalogiem migracji, tylko wersją `002` lub brakiem katalogu uruchomienie `node` z poprawnym testowym portem i ścieżką bazy zwróciło błąd brakującej `001`, a `lsof` i brak pliku bazy potwierdziły brak nasłuchu oraz brak mutacji. Domyślna baza nie powstała podczas żadnej próby.
- Delivery decision: spełniono cztery warunki kontraktu i obie korekty rewizji 2. Próby wykonano na jednorazowych danych i kopiach buildu. Brak trwałego zestawu testów dla tej próby uruchomieniowej. [Wynik w kontrakcie](../tasks/M-001-local-foundation/M-001-TASK-001-local-start-sqlite-migration.md#verification-result--m-001-task-001--revision-2).
- Deviations: brak zmian poza uzgodnioną dostawą. Brak oddzielnego raportu Cursor w tym wątku. Porównanie kopii rewizji 1 i 2 wykazało zmianę tylko w migracji, jej przygotowaniu i wywołaniu przed otwarciem bazy.
- Downstream implications: applied
- Impact and action: zamknięto zależność z DL-001. Do rejestru przeniesienia przy zamknięciu M-001 wykorzystać Node 26.8.1, npm 11.19.0, `npm run build`, `npm start`, domyślne `127.0.0.1:3100`, `PM_PORT`, absolutne nadpisanie `PM_DB_PATH` oraz domyślne `.local-data/dev/project-manager.sqlite`. Żaden sekret nie jest potrzebny do tego zakresu. Sprawdzenie docelowego Linuxa pozostaje w M-006.
- Next action: `cc-task-spec` dla `M-001-TASK-002` po zaakceptowanym punkcie kontrolnym na `dev`.
