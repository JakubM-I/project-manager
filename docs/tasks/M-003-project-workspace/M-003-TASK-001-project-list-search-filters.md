---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-001
task_ref: M-003-TASK-001
revision: 2
milestone: M-003
created: 2026-12-13
updated: 2026-12-13
sources:
  - docs/project/implementation-plan.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
  - docs/project/design-brief.md
  - docs/project/design-source/ProjectList.tsx
  - docs/project/design-system.md
  - docs/project/delivery-log.md
  - docs/project/technical-architecture.md
related:
  - docs/project/implementation-plan.md
depends_on:
  - M-002-TASK-003
tags: [frontend, owner, search]
---

# M-003-TASK-001 - Wyszukiwanie i filtr statusu na liście projektów

## Objective

Właściciel na liście „Wszystkie projekty” znajduje projekt po fragmencie nazwy i statusie, a następnie otwiera jego kartę.

## Revision 2 Correction

- Właściciel zatwierdził zakres korekty z [DL-012](../../project/delivery-log.md#dl-012---m-003-task-001--revision-1) 2026-12-13. Punktem wyjścia jest implementacja rewizji 1 w katalogu roboczym na `dev`.
- Zapewnij widoczny, nieprzycięty obrys fokusu klawiatury na zaznaczonej opcji statusu. Kontrast obrysu względem przyległego tła ma wynosić co najmniej 3:1 w obu motywach przy 390 i 1440 px. W rewizji 1 ciemny motyw dał 2,32:1.
- Przy 390 px przewiń filtr do „Zakończony”, wpisz zapytanie bez wyników i wybierz „Wyczyść wyszukiwanie i filtr”. Akcja zeruje zapytanie, zaznacza „Wszystkie” i odsłania tę opcję w obrębie paska. Fokus po akcji pozostaje w polu wyszukiwania. Sprawdź również czyszczenie, gdy wybrany status jest już ustawiony na „Wszystkie”, a pasek przewinięto ręcznie.
- Korekta obejmuje style paska i obsługę czyszczenia w istniejących komponentach listy. Obowiązują kryteria A–C, zatwierdzone makiety, zachowanie wyszukiwania i liczników oraz obecny kontrakt API. Dozwolone samosprawdzenia podano poniżej. Codex powtórzy nawigację klawiaturą, pomiar kontrastu, próbę przewijania i fokusu oraz sprawdzenia funkcjonalne i axe.

## Scope

- Pasek wyszukiwania po nazwie, filtr z licznikami, stan braku wyników i czyszczenie obu kryteriów w S-002.
- Wykorzystanie listy zwróconej przez istniejące chronione API. Pozostają dostępne formularz dodawania, lista i karta po ID oraz stany odczytu z M-002.

## Completion Boundary And Dependencies

- Zadanie kończy się, gdy istniejąca lista działa z połączonymi kryteriami i można z wyniku otworzyć właściwą kartę. Dashboard, edycja, plan, kroki, historia i podłączenie ich danych do podsumowań mają osobne zadania w M-003.
- Dozwolone zmiany obejmują `web/src/screens/ListScreen.tsx`, style listy w `web/src/styles/app.css` i ewentualny komponent paska wyszukiwania i filtrów w `web/src/components/`.
- Kontrakt HTTP, backend, migracje, sesja, formularz dodawania, inne trasy i widoki, konfiguracja, zależności oraz źródła projektu i makiet są poza zakresem. Robocza zmiana `src/projects/routes.ts` jest odrębna od tego zadania.

## Context And Source Of Truth

- [F-002 i AC-005](../../project/functional-spec.md#f-002---przegląd-i-wyszukiwanie-projektów), [S-002](../../project/screen-spec.md#s-002---wszystkie-projekty) i [M-003](../../project/implementation-plan.md#m-003---prowadzenie-projektów-w-panelu).
- [VR-003 desktop](https://designs.magicpath.ai/v1/smartly-evening-3311) i [VR-004 telefon](https://designs.magicpath.ai/v1/sunny-peak-3815) określają stany „Typowy” i „Brak wyników”. Użyj [lokalnego źródła listy](../../project/design-source/ProjectList.tsx) dla dopasowania, liczników i etykiet. VR-007 określa ciemny motyw zgodnie z [systemem projektu](../../project/design-system.md).
- [Odbiór panelu DL-011](../../project/delivery-log.md#dl-011---m-002-task-003--revision-2) i [zaakceptowane HTTP projektów](../M-002-owner-flow/M-002-TASK-002-protected-project-http.md).

## Preconditions And Current State

- Baza implementacji to `423f9ac` na `dev`. M-002 jest zakończony. Panel korzysta z `GET /api/projects`, które zwraca projekty ze wszystkich czterech statusów w ustalonej kolejności.
- Lista ma stany ładowania, błędu i pustego rejestru. W repozytorium są zatwierdzone źródło S-002 i style obu motywów.

## Temporary Arrangements

- Do zadania M-003-TASK-005 lista pozostaje punktem wejścia do panelu. Obecne podsumowania kroków oraz czasu i autora zachowują zachowanie M-002 do podłączenia rzeczywistych danych w M-003-TASK-003 i M-003-TASK-005.

## Required Implementation Behavior

1. Dla wczytanego rejestru zawierającego projekty pokaż pole „Szukaj po nazwie” i filtr „Filtr statusu”. Domyślnie zapytanie jest puste, a filtr ustawiony na „Wszystkie”. Zmiana tekstu i statusu od razu aktualizuje listę na podstawie tych samych danych. Dopasuj fragment nazwy bez rozróżniania wielkości liter, zgodnie ze źródłem S-002. Uwzględnij polskie litery podczas składania wielkich i małych liter. Kryteria działają łącznie, a kolejność wierszy z API zostaje zachowana.
2. Wyświetl w kolejności „Wszystkie”, „W realizacji”, „Planowany”, „Wstrzymany”, „Zakończony”. Pokaż liczniki pełnego wczytanego rejestru dla każdej opcji, łącznie z zerem, zgodnie z makietą. Wyszukiwanie i przełączanie statusu nie zmienia liczników ani nie wysyła dodatkowych żądań odczytu.
3. Gdy w rejestrze są projekty, a kryteria nie dają wyniku, zachowaj widoczne kontrolki. Pokaż „Brak pasujących projektów”, zapytanie i status w zależności od użytych kryteriów oraz „Wyczyść wyszukiwanie i filtr”. Akcja zeruje oba kryteria i przenosi fokus do pola wyszukiwania, które zostaje na ekranie. Zachowaj osobne stany pustego rejestru z dodawaniem, ładowania, błędu i ponowienia odczytu. Wyświetl zapytanie jako tekst.
4. Nadaj polu trwałą dostępną etykietę i filtrowi semantykę pojedynczego wyboru z dostępną nazwą i wskazaniem zaznaczenia. Tab wchodzi do zaznaczonej opcji. Strzałki pozwalają przejść do następnej lub poprzedniej opcji i ją wybrać. Fokus ma pozostać widoczny, a wybrana opcja dostępna wewnątrz przewijanej grupy. Poinformuj technologię asystującą o zmianie liczby wyników bez przenoszenia fokusu podczas wpisywania. Na telefonie przewija się grupa filtrów, a strona mieści się w oknie.
5. Link wyniku działa myszą i klawiaturą oraz otwiera kartę po ID. Formularz dodawania pozostaje dostępny także przy braku wyników i po zapisie otwiera nową kartę. Powrót z karty nadal prowadzi do listy, zgodnie z M-002.

## Constraints And Decision Boundaries

- Użyj lokalnych ikon i tokenów istniejącego panelu. Zastosuj wzorzec z makiet dla hierarchii, liczników, obu motywów i przewijania. Bieżące kryteria mogą pozostać stanem widoku. Utrwalanie ich w adresie lub między wizytami nie należy do zakresu.
- Cursor dobiera podział komponentów i szczegóły stylów listy. Zgłasza rozbieżność z makietą, niezgodność danych z kontraktem lub potrzebę zmiany API do Codex przed zmianą zakresu.

## Acceptance Criteria

- **A · AC-005.** Zapytanie i status zwracają wspólnie właściwe projekty z zachowaniem kolejności. Liczniki pokazują pełny rejestr. Wynik otwiera kartę właściwego projektu.
- **B · S-002.** Brak wyników identyfikuje użyte kryteria, a wyczyszczenie pokazuje pełną listę. Pusty rejestr, błąd z ponowieniem i zapis projektu z samą nazwą zachowują odrębne zachowania.
- **C · S-002 i system projektu.** Stany typowy i brak wyników odpowiadają kartom referencyjnym w obu motywach. Poprawnie działają etykiety, strzałki, Tab, fokus i przewijanie filtrów na małym ekranie.

## Allowed Cursor Self-Checks

- `npm run typecheck`
- `npm run build`

## Codex Verification Plan

- Użyć produkcyjnego buildu i `npm start` z kontem testowym i osobną SQLite. Przygotować dane z każdym statusem, częściowo pokrywającymi się nazwami z polskimi znakami i niezależnym stanem pustym.
- Przejść w Playwright w Chromium scenariusze AC-005 i S-002. Sprawdzić zapytanie, osobno filtr i oba naraz, liczniki, kolejność i brak dodatkowych wywołań listy. Otworzyć wynik klawiaturą. Odróżnić brak wyników, pusty rejestr, ładowanie i błąd z ponowieniem. Sprawdzić dodawanie z samą nazwą przy aktywnych kryteriach i kartę pod zwróconym ID. Użyć tymczasowej wykonywalnej próby E2E i zachować wynik oraz podglądy do odbioru.
- Zestawić VR-003/004 z renderem przy 390 i 1440 px, w obu motywach. Sprawdzić granice 768 i 1280 px, przewijanie grupy, kontrast, obszary dotyku, kolejność fokusu, komunikaty oraz axe. Codex przygotowuje podglądy dla właściciela. Pełną próbę mobilnego Safari lub telefonu Codex przygotowuje w M-003 i przeprowadza przed jego zamknięciem, z ponownym sprawdzeniem filtrów.

## Cursor Handoff Format

- Podaj `M-003-TASK-001`, zmienione pliki, wdrożone zachowania A–C, wyniki dozwolonych sprawdzeń i ewentualne rozbieżności lub zależności dla późniejszych zadań.

## Revision History

- Rewizja 1 — 2026-12-13. Pierwszy kontrakt dla Cursor.
- Rewizja 2 — 2026-12-13. Zatwierdzona korekta kontrastu fokusu i widoczności opcji „Wszystkie” po czyszczeniu filtrów.

## Codex Delivery History

### Verification Result — M-003-TASK-001 / revision 1

- Outcome: `changes-required`. [DL-012](../../project/delivery-log.md#dl-012---m-003-task-001--revision-1).
- A i B przeszły w Playwright na produkcyjnym buildzie, z syntetycznym kontem i osobną SQLite. Zapytanie „łÓDŹ” działało ze statusem i osobno, w kolejności z API. Liczniki opisywały pełny rejestr, filtrowanie nie ponawiało odczytu, a Enter otworzył właściwe ID. Przeszły brak wyników, wyczyszczenie obu wartości i fokus w polu, pusty rejestr, opóźnienie, błąd z ponowieniem oraz utworzenie projektu Planowany z samą nazwą przy aktywnych kryteriach.
- C. Porównano stany typowy i brak wyników z VR-003/004 przy 390 i 1440 px, w obu motywach. Axe zgłosił zero naruszeń w ośmiu wariantach. Filtry miały 44 px przy 390 px i 40 px przy 1440 px. Strzałki zmieniały wybór i przewijały opcję. Strona nie przewijała się poziomo także przy 767, 768, 1279 i 1280 px. Test Safari lub telefonu pozostaje w odbiorze M-003.
- C wymaga korekty fokusu: po Tab i strzałce w lewo zaznaczona opcja ma 2 px obrys rysowany wewnątrz jasnego tła w ciemnym motywie. W obu szerokościach kontrast obrysu do tła wewnątrz opcji wynosi 2,32:1. W jasnym motywie pomiar dał 3,05:1. Zadbaj o widoczny, nieprzycięty fokus z kontrastem co najmniej 3:1 względem przyległego tła na zaznaczonej opcji w obu motywach. Dotyczy stylów w `web/src/styles/app.css`.
- C wymaga korekty przewijania: przy 390 px przejdź do „Zakończony”, wpisz zapytanie bez wyników i wybierz „Wyczyść wyszukiwanie i filtr”. Opcja „Wszystkie” odzyskuje zaznaczenie, ale grupa zachowuje `scrollLeft = 262` i opcja wypada całkowicie poza widoczny obszar. Po wyczyszczeniu zaznaczona opcja „Wszystkie” ma być od razu widoczna, a fokus pozostać w polu wyszukiwania. Korekta należy do komponentów listy.
- Zakres korekty ogranicza się do focusem zaznaczonej opcji i przewijania grupy przy czyszczeniu. Kontrakt API i zaakceptowane zachowania wyszukiwania, liczników i dodawania nadal obowiązują.
- Próba po rewizji: powtórzyć opisane sekwencje w obu motywach, zmierzyć kontrast po nawigacji klawiaturą i po czyszczeniu sprawdzić widoczność „Wszystkie” oraz fokus wyszukiwarki przy 390 px. Powtórzyć funkcjonalne scenariusze i axe.

### Verification Result — M-003-TASK-001 / revision 2

- Outcome: `accepted`. Kryteria A–C przeszły. [DL-013](../../project/delivery-log.md#dl-013---m-003-task-001--revision-2).
- Świeża kopia zachowała backend z `423f9ac`. Przeszły `npm ci --offline --no-audit --no-fund`, `npm run typecheck` i `npm run build`. Playwright na produkcyjnym starcie i osobnej SQLite potwierdził łączone kryteria, polskie litery, liczniki, kolejność i brak dodatkowych odczytów, otwarcie karty klawiaturą, stany odczytu oraz utworzenie projektu przy braku wyników.
- Obrys fokusu ma 2 px i jest widoczny poza opcją bez przycięcia przez przewijaną grupę. Kontrast do tła wyniósł 5,43:1 w jasnym i 7,11:1 w ciemnym motywie, przy 390 i 1440 px. Przy 390 px czyszczenie odsłoniło „Wszystkie” po wybraniu „Zakończony” i po ręcznym przewinięciu z opcją „Wszystkie” już zaznaczoną. Fokus w obu przypadkach pozostawał w polu wyszukiwania.
- Zestawiono widoki typowy i brak wyników z VR-003/004 w obu motywach. Axe zwrócił zero naruszeń w ośmiu wariantach. Granice układu nie powodowały poziomego przewijania strony. Pełna próba mobilnego Safari lub telefonu pozostaje do odbioru M-003.
