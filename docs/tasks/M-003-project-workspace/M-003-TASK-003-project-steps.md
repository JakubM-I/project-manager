---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-003
task_ref: M-003-TASK-003
revision: 2
milestone: M-003
created: 2026-12-14
updated: 2026-12-14
sources:
  - docs/project/implementation-plan.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
  - docs/project/design-source/ProjectDetail.tsx
  - docs/project/design-source/ProjectList.tsx
  - docs/project/technical-architecture.md
  - docs/project/delivery-log.md
related:
  - docs/project/implementation-plan.md
depends_on:
  - M-003-TASK-002
tags: [owner, steps, sqlite, concurrency]
---

# M-003-TASK-003 - Prowadzenie kroków projektu

## Objective

Właściciel dodaje krok również w projekcie bez planu, edytuje go, oznacza jako wykonany, ponownie otwiera i zmienia kolejność kroków. Karta i lista pokazują ten sam następny krok oraz postęp.

## Revision 2 Correction

- Właściciel zatwierdził korektę z [DL-016](../../project/delivery-log.md#dl-016---m-003-task-003--revision-1) 2026-12-14. Punktem wyjścia jest implementacja rewizji 1 w katalogu roboczym na `dev`.
- Przy dodaniu, edycji treści, zmianie stanu i zmianie kolejności utrwal w tej samej transakcji efekt zapisu oraz wynik polecenia z danymi i wersją opisującymi ten efekt. Identyczne ponowienie zwraca wcześniej utrwalony wynik także po późniejszym zapisie w drugiej sesji i restarcie. Może oznaczyć odpowiedź jako ponowienie. Zmienione polecenie pod tym samym kluczem nadal zwraca odrębny konflikt klucza.
- Odczyt aktualnej karty ma pokazywać bieżące dane. Jeśli odpowiedź mutacji zawiera również aktualną kartę, jej projekcja ma być jednoznacznie odróżniona od utrwalonego wyniku polecenia. Panel wykorzystuje wersje i aktualny odczyt, żeby ponowienie nie cofnęło nowszych danych ani nie zmieniło ponownie wersji.
- Ogranicz korektę do rejestru wyników kroków, odpowiedzi HTTP i obsługi wyniku przez panel. Obowiązują dotychczasowe kryteria A–C. Codex powtórzy każdą z czterech operacji po odrębnej zmianie i restarcie oraz próbę utraty odpowiedzi w panelu. Porówna pierwotny i odtworzony wynik, aktualny odczyt oraz dane w SQLite.

## Scope

- Trwałe kroki i ich kolejność, operacje właściciela, konflikty i bezpieczne ponawianie. Wspólna projekcja odczytu karty i listy.
- Na karcie S-003: pas następnego kroku, lista kroków, edycja w wierszu, menu, zmiana kolejności i stany błędu. Na S-002: rzeczywisty następny krok i postęp w istniejących wierszach.

## Completion Boundary And Dependencies

- Zadanie kończy się, gdy operacje działają przez panel, a zapisane kroki i postęp pozostają spójne po restarcie i przy równoległej pracy w dwóch sesjach. Historia i korekty wpisów należą do M-003-TASK-004, dashboard i projekcja ostatniej aktywności do M-003-TASK-005, a obsługa kroków przez MCP do M-004.
- Dozwolone obszary to `src/projects/` z wyjątkiem `src/projects/routes.ts`, wpięcie osobnych tras kroków w `src/app.ts`, migracja `005` i jej rejestracja w `src/db/migrations.ts`, klient HTTP panelu, komponenty karty i listy oraz ich style i wąskie testy. Istniejące odczyty można rozszerzyć o podsumowanie bez zmiany ich dotychczasowych pól, kolejności i błędów.
- Lokalna zmiana w `src/projects/routes.ts` jest odrębną pracą. Zachowaj kontrakty tworzenia, edycji pól i sesji oraz istniejące migracje, makiety i zależności. Usuwanie kroków pozostaje poza tym zadaniem.

## Context And Source Of Truth

- [F-003 i AC-006](../../project/functional-spec.md#f-003---karta-plan-i-następny-krok), [reguła współbieżności AC-019](../../project/functional-spec.md#f-005---ustalanie-projektu-i-zapisy-przez-mcp) i [ADR-002 oraz ADR-006](../../project/technical-architecture.md). AC-002 dotyczy tutaj zachowania kroków przy zmianie statusu projektu.
- [S-003](../../project/screen-spec.md#s-003---karta-projektu), [VR-005 desktop](https://designs.magicpath.ai/v1/steadily-storm-1138), [VR-006 telefon](https://designs.magicpath.ai/v1/happily-sky-2775) i [źródło karty](../../project/design-source/ProjectDetail.tsx). Użyj stanów „Typowy”, „Nowy projekt”, „Wszystkie kroki wykonane”, „Konflikt zapisu”, „Błąd zapisu” i menu „…” kroku.
- [S-002](../../project/screen-spec.md#s-002---wszystkie-projekty), [VR-003 desktop](https://designs.magicpath.ai/v1/smartly-evening-3311), [VR-004 telefon](https://designs.magicpath.ai/v1/sunny-peak-3815) i [źródło listy](../../project/design-source/ProjectList.tsx). Użyj typowych wierszy listy i [systemu projektu](../../project/design-system.md) dla obu motywów.
- [Odbiór edycji karty DL-015](../../project/delivery-log.md#dl-015---m-003-task-002--revision-2) i [kontrakt pól karty](M-003-TASK-002-project-card-editing.md).

## Preconditions And Current State

- Baza implementacji to `de58650` na `dev`. Migracja `004` i edycja pól są zaakceptowane. Obecne odczyty karty i listy pokazują stany zastępcze kroków.

## Temporary Arrangements

- Sekcja historii i obecna informacja o ostatniej zmianie zachowują zachowanie poprzednich zadań do M-003-TASK-004 i M-003-TASK-005. Metadane potwierdzonych zmian kroków mają być dostępne dla późniejszej projekcji ostatniej aktywności.

## Required Implementation Behavior

1. Migracja `005` dodaje kroki do istniejących projektów zachowując projekty, metadane, wersje i rejestry ponowień. Krok ma stałe ID, należy do jednego projektu i ma niepustą treść, stan otwarty albo wykonany oraz wersję kroku. Pozycja i wersja kolejności projektu są niezależne od wersji kroku. Dodanie wpisuje nowy otwarty krok na końcu i aktualizuje wersję kolejności. Wykonanie utrwala autora z sesji i czas UTC, a ponowne otwarcie usuwa oznaczenie bieżącego wykonania. Zmiana statusu projektu zachowuje kroki, ich stany i kolejność.
2. Udostępnij chronione operacje dodania kroku, edycji treści, ustawienia jawnego stanu i zmiany kolejności. Identyfikuj istniejący krok po parze ID projektu i kroku. Ponowienie wysyła żądany stan, np. „wykonany”, a nie polecenie przełączenia. Ponownie użyj ochrony sesji i mutacji z M-002 oraz atomowego wzorca zapisów z M-003-TASK-002. Waliduj treść, wersje i przynależność po stronie serwera. Przetwarzaj treść jako tekst. Kod domenowy ma służyć również późniejszemu transportowi MCP.
3. Edycja treści, wykonanie i ponowne otwarcie sprawdzają oczekiwaną wersję kroku oraz zwiększają ją po zaakceptowanej zmianie. Zmiana kolejności sprawdza oczekiwaną wersję kolejności i aktualizuje tylko porządek oraz jego wersję. Sprawdź kompletną permutację kroków projektu bez duplikatów i obcych ID albo wyznacz ją z wersjonowanej operacji przesunięcia w tej samej transakcji. Po przesunięciu zapis wykonania z wcześniejszego odczytu nadal trafia do wskazanego ID. Po ponownym otwarciu tego kroku stary zapis jest konfliktem nawet wtedy, gdy krok znów jest otwarty. Konflikt zachowuje nowsze dane.
4. Atomowo zapisz efekt, wersje, metadane i wynik polecenia. Ponowienie po utracie odpowiedzi z identycznym kluczem i treścią zwraca poprzedni wynik, także po restarcie, bez duplikatu i kolejnego zwiększenia wersji. Inne polecenie w obrębie tej samej operacji pod tym samym kluczem daje konflikt klucza. Odróżnij go od konfliktu wersji. Odmowa lub nieudany zapis nie zmieniają projekcji.
5. Wyznaczaj następny krok i liczniki po stronie wspólnego odczytu. Następny jest pierwszym otwartym w potwierdzonej kolejności, a postęp to liczba wykonanych i wszystkich. Odróżnij brak kroków od wykonania wszystkich. Pokaż to na karcie i w istniejących wierszach listy, bez osobnego pobrania karty dla każdego projektu. Wczytanie listy, wyszukiwanie i filtrowanie zachowują istniejące działanie.
6. Na karcie pokaż wiersze z numerem, nazwą, stanem, znacznikiem następnego kroku i autorem wykonania, zgodnie z S-003. „Dodaj pierwszy krok” i „Dodaj krok” prowadzą do pola dodawania. Akcja w pasie wznowienia oznacza dokładnie wyświetlony krok jako wykonany. W menu wiersza dostępne są „Edytuj treść”, „Przenieś wyżej” i „Przenieś niżej”. Przy krańcach niedostępny kierunek jest wyłączony. Dodaj przewidziane w S-003 przeciąganie ze zmianą tej samej kolejności. Wszystkie akcje można wykonać klawiaturą. Zachowaj widoczny fokus, dostępne nazwy, stany checkboxa i rozmiary kontrolek S-003.
7. Potwierdzony zapis odświeża kroki i ogłasza zmianę następnego kroku. Konflikt działania dyskretnego odświeża stan i pokazuje komunikat przy odpowiednim wierszu lub przy liście dla konfliktu kolejności. Kolejna próba wymaga świadomej akcji. Przy konflikcie treści zachowaj szkic i aktualną wartość do porównania zgodnie z istniejącym wzorcem S-003. Błąd techniczny zachowuje dane do ponowienia tym samym kluczem. Starszy wynik ponowienia nie cofa nowszego stanu widocznego w panelu.

## Constraints And Decision Boundaries

- Cursor dobiera nazwy tras i układ migracji w granicach wersjonowania, a w raporcie wskazuje kontrakt operacji i miejsce wspólnego obliczania następnego kroku. Użyj istniejących wzorców i zasobów panelu. Eskaluj potrzebę zmiany zasad autoryzacji lub brak rozstrzygnięcia w makiecie.

## Acceptance Criteria

- **A · AC-006 i S-002.** W projekcie bez planu można dodać pierwszy krok, a wykonanie pierwszego z dwóch otwartych przełącza następny krok na drugi. Karta i lista pokazują zgodny postęp. Pusta lista i wszystkie wykonane mają różne stany.
- **B · AC-019, część AC-002 i ADR-002.** Przesunięcie zachowuje tożsamość kroku, ponowne otwarcie blokuje zapis ze starej wersji, a stara kolejność nie nadpisuje nowszej. Ponowienie nie dubluje efektu. Restart i zmiana statusu projektu zachowują zapisane kroki.
- **C · S-003.** Edycja, zmiana stanu, przeciąganie i menu klawiaturowe działają w zatwierdzonym układzie. Interfejs odróżnia konflikt i błąd, zachowuje szkic oraz ogłasza potwierdzone zmiany.

## Allowed Cursor Self-Checks

- `npm run typecheck`, `npm run build` oraz `npm test -- <ścieżki zmienionych testów>` dla wąskich testów projekcji, wersjonowania, migracji i idempotencji na odseparowanej SQLite.

## Codex Verification Plan

- Sprawdzić build, świeżą bazę i migrację z próbnej bazy po `004`. Użyć dwóch niezależnych sesji na syntetycznym koncie i sprawdzić dane w SQLite po restarcie.
- Wykonać tymczasową próbę HTTP i Playwright dla AC-006, AC-019 i zachowania kroków po zmianie statusu. Przejść edycję, wykonanie, ponowne otwarcie, przeciąganie i menu, konflikt wersji kroku i kolejności, odrzucenie obcych ID, błąd oraz utratę odpowiedzi po zatwierdzeniu. Zweryfikować ponowienie i zgodną projekcję listy oraz karty, również dla zera i wszystkich wykonanych.
- Porównać VR-003–VR-006 w obu motywach przy 390 i 1440 px, sprawdzić granice 768 i 1280 px, axe, fokus, obszary dotyku i komunikaty na żywo. Zachować podglądy do odbioru. Pełna próba mobilnego Safari lub telefonu pozostaje w odbiorze M-003.

## Cursor Handoff Format

- Podaj `M-003-TASK-003`, zmienione pliki, kontrakt tras i migracji, wynik sprawdzeń, miejsca ponownego użycia logiki oraz zależności dla historii i dashboardu.

## Revision History

- Rewizja 1 — 2026-12-14. Pierwszy kontrakt dla Cursor.
- Rewizja 2 — 2026-12-14. Zatwierdzona korekta utrwalania i odtwarzania wyników poleceń dotyczących kroków.

## Codex Delivery History

### Verification Result — M-003-TASK-003 / revision 1

- Outcome: `changes-required`. [DL-016](../../project/delivery-log.md#dl-016---m-003-task-003--revision-1).
- Evidence A: w odrębnej kopii z `src/projects/routes.ts` z `de58650` przeszły `npm ci --offline --no-audit --no-fund`, typecheck, build i 37 testów Vitest, w tym aktualizacja SQLite. Na produkcyjnym starcie Chromium potwierdził dodanie do projektu bez planu, przeliczenie następnego kroku, osobne stany pustej listy i wszystkich wykonanych, ponowne otwarcie i zgodność podsumowań karty oraz listy.
- Evidence B: dwie sesje zachowały tożsamość kroku po zmianie kolejności, a stara kolejność i stara wersja ponownie otwartego kroku zwróciły konflikt. Próba odrzuciła cudze ID kroku. Przestawione kroki i ich stany przetrwały zmianę statusu projektu i restart. Po utracie odpowiedzi ponowienie użyło tego samego klucza bez duplikatu. Zmieniona treść pod tym kluczem zwróciła odrębny konflikt klucza.
- Evidence B, błąd: odpowiedź na dopisanie kroku „Trzeci” zwróciła kolejność „Drugi”, „Pierwszy”, „Trzeci”. Druga sesja przeniosła „Trzeci” na początek. Po restarcie powtórzenie pierwotnego polecenia z tym samym kluczem zwróciło `replayed` i to samo ID, ale w odpowiedzi podstawiło nową kolejność i jej wersję. `step-repository.ts` utrwala w wyniku tylko ID projektu i kroku, a `step-routes.ts` pobiera aktualną kartę zarówno dla zapisu, jak i dla ponowienia.
- Evidence C: próby zaliczyły zmianę kolejności z menu klawiaturowego i przez przeciąganie, edycję i zachowanie szkicu w konflikcie treści oraz ponowienie po utracie odpowiedzi. Fokus wracał z menu po Escape, a checkbox miał 44 × 44 px przy 390 px i 40 × 40 px przy 1440 px. Axe zgłosił zero naruszeń w czterech wariantach karty oraz w osobnej próbie konfliktu. Zebrano podglądy typowego stanu VR-003–VR-006 w obu motywach. Sprawdzenia układu wykonano przy 390, 767, 768, 1279, 1280 i 1440 px w Chromium.
- Required correction: utrwal atomowo wynik potwierdzonego polecenia wraz z danymi i wersją, które opisują jego skutek. Identyczne ponowienie ma zwrócić ten utrwalony wynik również po późniejszej zmianie i restarcie. Aktualną kartę można pobrać lub zwrócić osobno. Panel ma zachować nowszy stan. Dotyczy dodawania, edycji, ustawiania stanu i zmiany kolejności.
- Verification after revision: zapisać każde z poleceń, zmienić dane w drugiej sesji, zrestartować aplikację i ponowić identyczne polecenie. Porównać wynik operacji z pierwotnym, potwierdzić aktualną kartę osobnym odczytem i sprawdzić, że wersja i zapis nie zmieniają się od samego ponowienia. Powtórzyć próbę utraty odpowiedzi w panelu. Pełny odbiór Safari lub telefonu pozostaje w M-003.

### Verification Result — M-003-TASK-003 / revision 2

- Outcome: `accepted`. Kryteria A–C przeszły. [DL-017](../../project/delivery-log.md#dl-017---m-003-task-003--revision-2).
- W izolowanej kopii przeszły `npm ci --offline --no-audit --no-fund`, typecheck, build i 42 testy Vitest. Próby na świeżej SQLite, test migracji z wcześniejszych danych i restart potwierdziły trwałość.
- Dwie niezależne sesje na produkcyjnym starcie wykonały dodanie, edycję, wykonanie i zmianę kolejności, a następnie zmieniły ten sam krok lub kolejność. Po restarcie cztery ponowienia zwróciły identyczny `effect` i osobną bieżącą kartę w `currentCard`. Odczyt tego samego wyniku z SQLite potwierdził zgodność. Rejestr i karta pozostały identyczne przed i po ponowieniach. Zmienione polecenie z tym samym kluczem zwróciło konflikt klucza.
- Po potwierdzonym dopisaniu kroku przerwano odpowiedź. Druga sesja zmieniła jego treść. „Ponów” użyło pierwotnego klucza, UI pokazał nowszą treść, a lista kroków zawierała jeden wynik. Powtórzono wspólną projekcję listy i karty, konflikty wersji, menu klawiaturowe, przeciąganie i zachowanie szkicu.
- Axe zwrócił zero naruszeń w czterech wariantach karty oraz w osobnej próbie konfliktu. Powtórzono porównania VR-003–VR-006 w obu motywach przy 390 i 1440 px, kontrolę szerokości przy granicach układu i pomiar kontrolki checkboxa 44 × 44 oraz 40 × 40 px. Pełny odbiór Safari lub telefonu pozostaje w M-003.
