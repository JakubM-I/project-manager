---
artifact: cursor-task-spec
version: 1
status: blocked
stage: task-specification
task_id: TASK-001
task_ref: M-008-TASK-001
revision: 1
milestone: M-008
created: 2026-12-27
updated: 2026-12-27
sources:
  - docs/mcp-card-content.md
  - docs/mcp-registration-improvements.md
  - docs/project/functional-spec.md
  - docs/project/technical-architecture.md
related:
  - docs/project/implementation-plan.md
  - docs/tasks/M-005-agent-integration/M-005-TASK-006-existing-project-context.md
  - docs/tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md
depends_on: [M-005-TASK-010]
tags: [mcp, guidance, registration]
---

# M-008-TASK-001 - Pełna treść kart zapisywanych przez MCP

## Objective

Samo polecenie „Dodaj ten projekt do bazy” daje kartę z pełnym opisem, technologiami oraz Planem i Krokami opartymi na tych samych kamieniach milowych. Późniejsze aktualizacje zachowują informację o ukończeniu głównego zakresu i kroki dodane przez właściciela.

## Scope

In scope:

- **A. Opisy pól.** Jedna definicja treści opisu, planu, kroków i bieżącego stanu, używana przez wszystkie narzędzia, które zapisują dane pole.
- **B. Instrukcja serwera.** Krótka reguła ogólna zamiast zasad wypełniania pól.
- **C. Kompletność rejestracji.** `create_project` dla `ongoing` wymaga opisu oraz planu i kroków albo nowego pola `planUnavailableReason`.
- **D. Zgodność Kroków z Planem** przy rejestracji `ongoing`.
- **E. Testy regresyjne** dla A–D.

Out of scope:

- Osobne pole technologii. Do jego powstania technologie są akapitem opisu.
- Panel, zmiana limitu 4000 znaków, oznaczenie „V1 ukończona” na liście i wstawianie kroku przez agenta w środku listy.
- Kontrola zgodności w `update_project_context` i przy zmianach w panelu.
- Automatyczna ocena jakości tekstu.

## Completion Boundary And Dependencies

- This task is complete when: T1-1–T1-9 przechodzą lokalnie, a po wdrożeniu T1-10 jest zaliczone w Codexie i Claude Code.
- Deliberately deferred: uzupełnienie karty Project Managera i zmiana jej statusu na „W realizacji”, po wdrożeniu i za zgodą właściciela. Pole technologii należy do M-008-TASK-002.
- Permitted source areas: `src/mcp/server.ts`, `src/mcp/create.ts`, `src/mcp/create-tools.ts`, `src/projects/create-request.ts`, nowy moduł z definicjami pól w `src/mcp/` i testy obok tych plików.
- Forbidden changes: migracje, zależności, `web/`, helper, zasady uprawnień i dokumentacja projektu.

## Context And Source Of Truth

- [Uzgodnione zasady treści kart](../../mcp-card-content.md).
- [Podział treści między instrukcję, opisy pól i walidację](../../mcp-registration-improvements.md#6-zasady-dla-instrukcji-serwera).
- [F-005, AC-021 i AC-025](../../project/functional-spec.md).
- `PROJECT_CONTENT_GUIDANCE` w `src/mcp/server.ts` oraz `missingRegistrationHistory` w `src/mcp/create.ts`.

## Preconditions And Current State

- Główny zakres M-001–M-007 jest zamknięty. Właściciel zaakceptował specyfikację 2026-12-27, a [M-008](../../project/implementation-plan.md#m-008---jakość-kart-projektów) jest w planie implementacji.
- Pole planu w `create_project` i `update_project_context` prosi o „skrót głównych etapów”.
- Serwer wymaga dla `ongoing` statusu, stanu i historii. Brak opisu, planu i kroków przyjmuje.
- `missingRegistrationHistory` działa przed otwarciem formularza i ponownie przed zapisem po zgodzie. Zapisane ponowienie jest obsługiwane wcześniej.

## Temporary Arrangements

- Akapit „Technologie” w opisie. Zastąpi go osobne pole w M-008-TASK-002.

## Required Implementation Behavior

### A. Opisy pól

Poniższe teksty są treścią do użycia. Do każdego narzędzia można dopisać tylko jego szczegóły techniczne, np. `expectedVersion`.

**Opis** — `create_project.description`, `update_project_context.description`:

> Wyjaśnij, kto korzysta z projektu, jaki problem rozwiązuje, jak działa i co obejmuje. Wymień główne funkcje i integracje. Dodaj akapit „Technologie” na podstawie konfiguracji i kodu: języki, frameworki, baza danych i środowisko uruchomienia. Akapity oddziel pustą linią.

**Plan** — `create_project.plan`, `update_project_context.plan`:

> Wypisz wszystkie kamienie milowe z planu implementacji, także ukończone, w kolejności źródłowej. Nazwę każdego zapisz w osobnej linii, bez kodu typu M-001. W następnej linii dodaj 1–2 zdania o tym, czego dotyczy lub jaki efekt ma przynieść. Pustą linią oddzielaj tylko kamienie, nie nazwę od opisu. Nie łącz kamieni i pomiń zadania techniczne. Przy aktualizacji zachowaj wcześniejsze kamienie. Bez wiarygodnego źródła pomiń plan.

**Kroki** — `create_project.steps`, `update_project_context.appendSteps`:

> Jeden krok na każdy kamień milowy z Planu, z tą samą nazwą i w tej samej kolejności, bez opisu. Stan done tylko po potwierdzeniu wykonania całego kamienia, w pozostałych przypadkach open. Krok, którego nie ma w Planie, jest celowym dodatkiem właściciela: nie usuwaj go, nie zgłaszaj jako błędu i nie dopisuj do Planu bez polecenia.

W `appendSteps` dodatkowo:

> Dopisz tylko brakujące kamienie albo krok wskazany przez właściciela. Jeśli istniejący krok opisuje ten sam kamień pod inną nazwą, nie dodawaj drugiego i wskaż różnicę właścicielowi.

**Bieżący stan** — `create_project.currentState`, `update_current_state.value`:

> Jeśli główny zakres jest ukończony, zacznij od jednego zdania o tym, z datą, jeśli jest znana, i zachowaj je przy kolejnych aktualizacjach. Dalej podaj aktualny etap i postęp, potwierdzone rezultaty i istniejące blokady. Używaj krótkich grup i list z „•” lub „-”, każda pozycja w nowej linii. Usuń informacje, które straciły aktualność. Kolejne prace należą do Planu i Kroków, a chronologia do historii.

W `update_current_state.value` dodatkowo, na początku:

> Przed zapisem odczytaj kartę przez read_project_card i zacznij od dotychczasowego bieżącego stanu. Stamtąd weź zdanie o ukończeniu głównego zakresu i jego datę. Jeśli stan ich nie zawiera, sprawdź historię karty. Nie zgaduj daty.

Przykład bieżącego stanu przenieść z instrukcji serwera do wspólnej definicji tego pola. Regułę o adresie repozytorium przenieść do opisu `links` w `create_project`. Opisy samych narzędzi nie mogą zawierać innej definicji tych pól, w szczególności słów „skrót głównych etapów”.

### B. Instrukcja serwera

Z `PROJECT_CONTENT_GUIDANCE` usunąć zasady opisu, stanu, linków, planu i kroków. Reguły historii i dat zostają. W miejsce usuniętych wstawić:

> Każde pole wypełnij według jego opisu w narzędziu. Karta ma wystarczyć do wznowienia pracy bez otwierania repozytorium. Przed zapisem porównaj ją z dokumentacją projektu. Przy rejestracji Plan i Kroki zawierają te same kamienie milowe w tej samej kolejności. Później Kroki mogą mieć dodatkowe pozycje właściciela.

W części o `create_project` dopisać, że prowadzony projekt wymaga też opisu oraz planu i kroków albo `planUnavailableReason`. Pierwsze 512 znaków pozostaje bez zmian.

### C. Kompletność rejestracji

- Kontrola obejmuje tylko `kind: ongoing`, także kartę z `sourceProjectId`. Pomysł zachowuje obecne zasady.
- `planUnavailableReason` jest opcjonalnym tekstem do 500 znaków, z tymi samymi regułami odczytu co `historyUnavailableReason`. Podany razem z planem lub krokami albo przy `idea` daje `invalid_input`.
- Opis nie ma wyjątku, ponieważ można go przygotować na podstawie samego projektu.
- Brak opisu, planu lub kroków daje `needs_clarification` z powodem `incomplete_registration`. Lista `missing` wymienia od razu wszystkie braki, także historię: `description`, `plan`, `steps`, `history`. Pole `next` mówi, co uzupełnić.
- Gdy brakuje tylko historii, pozostaje dotychczasowa odpowiedź `missing_history`.
- Formularz właściciela pokazuje powód braku planu. Powód należy do treści decyzji i odcisku żądania. Żądanie bez tego pola zachowuje dotychczasowy odcisk.

### D. Zgodność Kroków z Planem

- Kontrola następuje po sprawdzeniu kompletności, dla `ongoing` z planem i krokami.
- Plan dzieli się na bloki oddzielone co najmniej jedną pustą linią. Linia z samymi spacjami też jest pusta. Pierwsza linia bloku to nazwa kamienia, pozostałe to jego opis.
- Lista nazw z Planu musi być równa pełnej liście Kroków: ta sama liczba, te same nazwy i ta sama kolejność. Linie opisu nie biorą udziału w porównaniu.
- Przed porównaniem po obu stronach usunąć skrajne i powtórzone spacje, znacznik listy (`-`, `•`, `*`), numer w postaci `1.` lub `1)`, znaczniki nagłówka i pogrubienia Markdown oraz końcowy dwukropek. Wielkość liter ma znaczenie. Zapisywany tekst pozostaje bez zmian.
- Niezgodność daje `needs_clarification` z powodem `plan_steps_mismatch`. Odpowiedź wskazuje pierwszą różnicę: krok bez kamienia w Planie, kamień bez kroku albo inną kolejność. Przypomina też format: nazwa w pierwszej linii bloku, opis bezpośrednio pod nią, pusta linia tylko między kamieniami.

### Kolejność sprawdzeń

1. Aktywny token i poprawność danych wejściowych, jak dotychczas.
2. Zapisane ponowienie. Karta utworzona przed tą zmianą nadal zwraca swój wynik.
3. Kompletność, potem zgodność.
4. Duplikaty i formularz.

Kontrole z punktu 3 obowiązują także przed zapisem po zgodzie, w miejscu obecnej kontroli historii.

## Constraints And Decision Boundaries

- Instrukcja serwera ma być krótsza niż przed zmianą i mieścić się w 4096 znakach. Liczba narzędzi pozostaje 13.
- Opis każdego narzędzia także mieści się w 4096 znakach.
- Uprawnienia i sposób zatwierdzania w formularzu pozostają bez zmian. Treść formularza `create_project` rozszerza się tylko o `planUnavailableReason`.
- Cursor may decide: nazwy funkcji, nazwę modułu z definicjami i układ testów.
- Cursor must escalate: zmianę uzgodnionych tekstów poza poprawką językową, potrzebę migracji oraz rozszerzenie kontroli na inne narzędzia.

## Acceptance Criteria

Warunki lokalne tego zadania:

- T1-1: opublikowane schematy narzędzi zawierają wspólną definicję każdego pola z części A, a `update_current_state.value` także polecenie odczytu karty przed zapisem. Określenie „skrót głównych etapów” nie występuje w instrukcji ani w opisach narzędzi i pól.
- T1-2: instrukcja jest krótsza niż przed zmianą, mieści się w 4096 znakach (obecnie ok. 4088) i zawiera regułę z części B.
- T1-3: `ongoing` bez opisu, planu, kroków i historii dostaje jedną odpowiedź z czterema brakami. Formularz się nie otwiera i karta nie powstaje.
- T1-4: `ongoing` z `planUnavailableReason`, opisem i historią otwiera formularz z tym powodem. Powód razem z planem lub krokami jest odrzucany.
- T1-5: siedem kamieni z opisami w Planie i siedem zgodnych kroków otwiera formularz. Numeracja, punktory i pogrubienie nazw nie przeszkadzają.
- T1-6: każdy z poniższych przypadków daje `plan_steps_mismatch` ze wskazaniem różnicy, bez formularza i bez karty. Każdy ma osobny test regresyjny:
  - krok spoza Planu, zmieniona nazwa i odwrócona kolejność;
  - krok o treści równej linii opisu zamiast nazwie kamienia;
  - siedem kamieni w Planie i sześć Kroków.
- T1-7: `update_project_context` dopisuje krok spoza Planu po zgodzie w formularzu. Dodawanie i przestawianie kroków w panelu działa jak dotąd.
- T1-8: `idea` bez planu i kroków powstaje według dotychczasowych zasad.
- T1-9: ponowienie rejestracji zapisanej przed zmianą, bez opisu lub planu, zwraca istniejącą kartę.

Po wdrożeniu:

- T1-10: scenariusze 1–5 z sekcji [Jak sprawdzić efekt](../../mcp-card-content.md#jak-sprawdzić-efekt) przechodzą w nowych sesjach Codexa i Claude Code, bez podpowiedzi o treści pól.

## Allowed Cursor Self-Checks

- `npm run typecheck`, `npm run build`, `npm test`, `git diff --check`.
- Zaktualizowane testy: `src/mcp/guidance.test.ts`, `src/mcp/create.test.ts`, `src/projects/create-request.test.ts`. Asercje zasad pól przenieść z instrukcji na opisy pól, a dane `ongoing` uzupełnić zamiast osłabiać kontrolę.

Cursor nie wykonuje prób natywnych klientów, wdrożenia ani odbioru.

## Codex Verification Plan

- Acceptance scenario source: T1-1–T1-10.
- Executable evidence: trwałe testy T1-1–T1-9 oraz próba HTTP zbudowanego serwera na tymczasowej bazie.
- Checks Codex will run: przegląd zmian, pełny zestaw testów, porównanie długości instrukcji, a po wdrożeniu T1-10 na projekcie testowym z siedmioma kamieniami i zadaniami technicznymi.
- Environment readiness: lokalnie fikcyjne dane. Wdrożenie na Zimie i zatwierdzanie formularzy wymagają właściciela. Zmiana nie wymaga migracji.
- Dokumentacja po odbiorze: Codex uzupełnia F-005, sekcję architektury o rejestracji, plan i dziennik realizacji.

## Cursor Handoff Format

- Task reference: `M-008-TASK-001`.
- Files changed.
- Behavior implemented and criteria addressed.
- Self-checks run and results, z długością instrukcji przed zmianą i po niej.
- Deviations, risks, assumptions, conflicts, and downstream observations.
- Temporary arrangements actually used and their named follow-up.

## Revision History

- Revision 1 — 2026-12-27: Initial contract. Przygotowane w Claude Code na zlecenie właściciela. Przed rozpoczęciem implementacji uwzględniono uwagi z przeglądu: pełne porównanie Planu z Krokami, treść formularza i odczyt stanu przed aktualizacją.

## Codex Delivery History

### Implementation Report — M-008-TASK-001 / revision 1

- Outcome: implementation-reported. Data: 2026-12-27. Wykonawca: Claude Code na zlecenie właściciela. To nie jest niezależny odbiór.
- Nowe pliki: `src/mcp/field-guidance.ts` (definicje pól), `src/mcp/plan-steps.ts` (porównanie Planu z Krokami), `src/mcp/registration.test.ts`.
- Zmienione pliki: `src/mcp/server.ts`, `src/mcp/create.ts`, `src/mcp/create-tools.ts`, `src/projects/create-request.ts` oraz testy `create`, `guidance` i `create-request`. Bez migracji i nowych zależności.
- Testy: `npm run typecheck`, `npm run build`, `npm test` 452/452 w 32 plikach. T1-1–T1-9 zaliczone lokalnie. W T1-7 dopisanie kroku przez MCP ma nowy test, a kod panelu się nie zmienił.
- Długość instrukcji serwera: 4088 znaków przed zmianą, 3489 po niej. Najdłuższy opis narzędzia: 2132 znaki.
- Próba HTTP: `node .local-data/verification/m008-task001-r1/http.mjs <pusty katalog>` na zbudowanym serwerze i tymczasowej bazie. Lista braków, siedem kamieni i sześć kroków, formularz, utworzenie karty i ponowienie.
- Odchylenie: regułę o etykiecie „Repozytorium” dodano także do `change_project_link`. Po usunięciu jej z instrukcji agent dodający link później nie miałby tej wskazówki.
- Zmiana w testach: dwa testy kroków bez planu używają teraz pomysłu, ponieważ prowadzony projekt nie może już mieć kroków bez planu.
- Obserwacja: jawne `description: null` nadal daje `invalid_input` zamiast listy braków. Pilnuje tego wcześniejszy test, więc zachowanie zostało.
- Do zrobienia: niezależny przegląd, wdrożenie na Zimie i T1-10 w Codexie i Claude Code.

### 2026-12-27 — Codex, revision 1, blocked (DL-091)

- 5ba5a33. T1-1–T1-9 lokalnie zaliczone. npm run typecheck, npm run build, npm test (452/452), git diff --check 5ba5a33^ HEAD. Testy HTTP wymagały lokalnego nasłuchu poza sandboxem (EPERM).
- node .local-data/verification/m008-task001-r1/http.mjs z nowym katalogiem tymczasowym: 3489 znaków instrukcji, braki, odrzucenie 7/6, formularz, zapis i ponowienie OK.
- T1-7: w tymczasowej kopii ostatniego testu registration.test.ts po dopisaniu kroku przez MCP przeniesiono jego ID na indeks 2 przez reorderSteps z aktualną wersją kolejności. Ponowny findCard potwierdził krok na pozycji 3 i identyczny Plan. Test warstwy danych, bez interakcji z panelem.
- Wskazówka dla change_project_link poza listą pól A zachowuje regułę repozytorium. T1-10 wymaga wdrożenia przez właściciela i nowych sesji obu klientów.
