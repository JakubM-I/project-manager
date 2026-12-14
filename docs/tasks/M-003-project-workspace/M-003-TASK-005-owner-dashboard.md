---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-005
task_ref: M-003-TASK-005
revision: 2
milestone: M-003
created: 2026-12-14
updated: 2026-12-15
sources:
  - docs/project/implementation-plan.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
  - docs/project/design-source/Dashboard.tsx
  - docs/project/technical-architecture.md
  - docs/project/delivery-log.md
related:
  - docs/project/implementation-plan.md
depends_on:
  - M-003-TASK-001
  - M-003-TASK-003
  - M-003-TASK-004
tags: [owner, dashboard, activity, navigation]
---

# M-003-TASK-005 - Dashboard, ostatnia aktywność i nawigacja panelu

## Objective

Po zalogowaniu właściciel widzi projekty w realizacji i ostatnie potwierdzone zmiany. Z obu sekcji może otworzyć kartę, wrócić do dashboardu albo przejść do listy i dodać projekt.

## Revision 2 Correction

- Właściciel zatwierdził korektę z [DL-019](../../project/delivery-log.md#dl-019---m-003-task-005--revision-1) 2026-12-15. Punktem wyjścia jest implementacja rewizji 1 w katalogu roboczym na `dev`.
- W projekcji ostatniej aktywności dobieraj tekst, autora i czas z tego samego zdarzenia. Gdy dwie korekty tego samego wpisu mają identyczny czas, wybierz wyższą wersję korekty. Zachowaj deterministyczne rozstrzygnięcie remisu między projektami oraz wspólną projekcję dashboardu i listy.
- Korekta dotyczy odczytu ostatniej zmiany i wąskich testów projekcji. Obowiązują kryteria A–C. Codex powtórzy próbę z korektami o tym samym czasie i różnych autorach oraz sprawdzi zgodność treści, autora i czasu na karcie, liście i dashboardzie.
- Symulator iPhone’a z iOS 27.1 uruchomił się po konfiguracji Xcode. Próba w mobilnym Safari nadal należy do odbioru Codex przed zamknięciem M-003.

## Scope

- Dashboard S-001 z chronioną projekcją projektów w realizacji i ostatniej aktywności, wykorzystującą już zapisane dane projektów, pól, kroków i historii.
- Główna nawigacja panelu, powrót z karty do widoku źródłowego oraz otwarcie istniejącego formularza dodawania na liście S-002.
- Wspólny odczyt czasu i autora ostatniej zmiany w podsumowaniach S-001 i S-002. Zapisy MCP, powiązania katalogów i wdrożenie na Zimie pozostają w późniejszych kamieniach.

## Completion Boundary And Dependencies

- Zadanie kończy się, gdy dashboard działa pod adresem wejściowym produkcyjnego panelu, odtwarza dane po restarcie i spełnia AC-004. Lista i karta zachowują wcześniej odebrane operacje.
- Dozwolone obszary to moduły odczytu w `src/projects/` z wyjątkiem `src/projects/routes.ts`, wpięcie chronionego odczytu w `src/app.ts` i potrzebne podłączenie zależności w `src/server.ts`, routing i powłoka panelu, klient HTTP, widoki S-001–S-003 i ich komponenty oraz style, a także wąskie testy. Istniejący odczyt listy można rozszerzyć o ostatnią zmianę z zachowaniem jego dotychczasowych pól, kolejności i kontraktu.
- Wykorzystaj dane utrwalane od migracji `003` do `006`. Zmiany schematu, zapisu domenowego, uwierzytelniania, zależności i makiet są poza zakresem. Robocza zmiana `src/projects/routes.ts` pozostaje odrębna.

## Context And Source Of Truth

- [F-002 i AC-004](../../project/functional-spec.md#f-002---przegląd-i-wyszukiwanie-projektów), [S-001](../../project/screen-spec.md#s-001---dashboard) oraz nawigacja S-001–S-003 opisana w [specyfikacji ekranów](../../project/screen-spec.md).
- [VR-001 desktop](https://designs.magicpath.ai/v1/clearly-house-4998), [VR-002 telefon](https://designs.magicpath.ai/v1/fine-castle-4582) i [źródło dashboardu](../../project/design-source/Dashboard.tsx) dla stanów typowego, bez aktywnych projektów, pustego rejestru i błędu. Stan ładowania i brak aktywności opisuje S-001. [System projektu](../../project/design-system.md) oraz VR-007 obowiązują dla obu motywów.
- [DL-013](../../project/delivery-log.md#dl-013---m-003-task-001--revision-2), [DL-015](../../project/delivery-log.md#dl-015---m-003-task-002--revision-2), [DL-017](../../project/delivery-log.md#dl-017---m-003-task-003--revision-2) i [DL-018](../../project/delivery-log.md#dl-018---m-003-task-004--revision-1) są bazą istniejącej listy, pól, kroków i historii.

## Preconditions And Current State

- Baza implementacji to `bfc0508` na `dev`. Poprzednie cztery zadania M-003 są przyjęte. Lista jest dotychczasowym punktem wejścia, a karta ma trwałe pola, kroki i historię.

## Temporary Arrangements

- Brak. Dashboard zastępuje listę jako domyślny punkt wejścia, a lista pozostaje odrębnym widokiem.

## Required Implementation Behavior

1. Chroń odczyt dashboardu istniejącą sesją właściciela. Zwróć liczbę projektów w rejestrze, projekty ze statusem `active` i ostatnią aktywność. Użyj danych z tej samej bazy i wspólnej reguły następnego kroku używanej na karcie i liście. Projekcja ma działać bez pobierania w przeglądarce osobnej karty dla każdego projektu.
2. Wyznacz najnowszą potwierdzoną zmianę na projekt na podstawie zapisanych zdarzeń utworzenia, edycji pól lub statusu, operacji kroków oraz wpisów i korekt historii. Pokaż maksymalnie pięć różnych projektów w „Ostatniej aktywności”, zgodnie z wielkością listy w makiecie. Sortuj malejąco po czasie zmiany, z ustaloną kolejnością przy remisie. Wiersz pokazuje bieżącą nazwę i status projektu, rodzaj lub zapisany opis zmiany, autora i czas. Korzystaj z zapisanej tożsamości i czasu, bez uzupełniania braków fikcyjnymi wartościami. Starszy projekt bez daty może pozostać w rejestrze i sekcji aktywnej bez pozycji aktywności, dopóki nie ma zdarzenia z zapisaną datą.
3. Lista i karty aktywnych projektów korzystają z tej samej informacji o ostatniej zmianie. Odczyt, przejście do karty, odrzucony zapis i ponowienie zatwierdzonego polecenia nie odświeżają czasu aktywności. Po ponownym wejściu lub odświeżeniu panel pokazuje nowe dane. Zmiana wstrzymanego projektu może przenieść go na początek aktywności, a wstrzymanie lub zakończenie projektu usuwa go z sekcji „W realizacji”. W liście pozostają wszystkie statusy.
4. Odwzoruj S-001: karty ze stanem i postępem, następny krok albo rozróżnienie „Wszystkie kroki wykonane” i „Brak zaplanowanego kroku”, linki do listy, uporządkowana lista aktywności i wyraźne stany ładowania, błędu z ponowieniem, pustego rejestru, braku aktywnych i braku aktywności. Komunikaty o pustych danych nie zastępują błędu. W widoku telefonu karty tworzą jedną kolumnę, a aktywność jest pod nimi. Od ok. 768 px karty układają się w dwóch kolumnach. Od ok. 1280 px aktywność jest w osobnej prawej kolumnie.
5. Ustaw Dashboard pod `/` jako punkt wejścia po zalogowaniu bez wskazanego adresu. Zachowaj bezpośredni adres listy i karty oraz powrót do chronionego widoku po ponownym logowaniu. Nawigacja ma dwie pozycje zgodnie z S-001–S-003. Wejście w kartę z dashboardu albo listy ustawia odpowiedni link powrotny i aktywną pozycję nawigacji. Bez wskazanego widoku źródłowego powrót prowadzi do listy. Z dashboardu „Dodaj projekt” i „Dodaj pierwszy projekt” otwierają istniejący formularz na liście. Po utworzeniu karta otwiera się w kontekście listy. Zachowaj zachowanie istniejącego formularza i ponowienia.
6. Karty i pozycje aktywności są odnośnikami po ID. Zapewnij widoczny fokus, dostępną nazwę ikony dodawania, czytelne stany ładowania oraz nagłówki sekcji powiązane semantycznie. Nawigacja i akcje działają klawiaturą i mieszczą się przy ustalonych szerokościach.

## Constraints And Decision Boundaries

- Cursor dobiera strukturę projekcji, zapytania i szczegóły routingu w tej granicy. Wybrany sposób rozstrzygnięcia remisu musi być deterministyczny. Handoff podaje ścieżkę odczytu, kontrakt i źródła danych aktywności.
- Wykorzystaj zapisane dane i obecne wzorce sesji, tokenów stylu oraz dostępności. Jeśli wymagany opis zdarzenia nie występuje w zapisanym wyniku, użyj krótkiej etykiety potwierdzonej operacji. Zgłoś konieczność zmiany modelu zapisu albo projektu interfejsu.

## Acceptance Criteria

- **A · AC-004 i część AC-002.** W realizacji są wyłącznie aktywne projekty. Zmiana wstrzymanego projektu pojawia się w aktywności i nie przenosi go do aktywnych. Odczyt, nieudany zapis i ponowienie nie zmieniają kolejności. Autor, czas, następny krok i postęp są spójne z zapisanymi danymi.
- **B · S-001–S-003.** Po zalogowaniu działa dashboard. Linki do kart, listy i formularza działają, a karta wraca do właściwego widoku. Wejście bezpośrednie i odnowienie sesji zachowują właściwy adres.
- **C · S-001.** Stany ładowania, błędu, pustego rejestru, braku aktywnych i braku aktywności są rozróżnialne. Oba motywy, widoczny fokus i układ desktopowy oraz mobilny odpowiadają przyjętemu wzorcowi.

## Allowed Cursor Self-Checks

- `npm run typecheck`, `npm run build` i `npm test -- <ścieżki zmienionych testów>` do wąskich prób projekcji, sortowania i zachowania danych podczas odczytu.

## Codex Verification Plan

- Użyć produkcyjnego buildu i izolowanej SQLite z projektami wszystkich statusów, wpisem testowym agenta, projektami sprzed metadanych oraz pustym rejestrem. Przygotować ponad pięć projektów z aktywnością, przypadek remisu, potwierdzone zdarzenia oraz próby odczytu, odrzuconego zapisu i ponowienia. Porównać HTTP i SQLite przed odświeżeniem panelu oraz po restarcie.
- W Playwright przejść logowanie, zmianę projektu wstrzymanego, przejścia z obu sekcji dashboardu i listy do karty, powroty, adres bezpośredni i wygaśnięcie sesji. Sprawdzić dodawanie z obu stanów dashboardu, błąd z ponowieniem i zachowanie istniejących wyszukiwania oraz filtrów.
- Zestawić VR-001/002 z renderami przy 390 i 1440 px w obu motywach, zweryfikować granice 768 i 1280 px, axe i klawiaturę. Przed zamknięciem M-003 Codex przeprowadzi przewidzianą próbę w mobilnym Safari lub na rzeczywistym telefonie, obejmując również listę, kartę, kroki i historię. Wynik migracji `004`–`006` i warunki odtworzenia ująć w rejestrze Zimy przy odbiorze kamienia.

## Cursor Handoff Format

- Podaj `M-003-TASK-005`, pliki, kontrakt projekcji, wynik dozwolonych sprawdzeń i zaobserwowane rozbieżności.

## Revision History

- Rewizja 1 — 2026-12-14. Pierwszy kontrakt dla Cursor.
- Rewizja 2 — 2026-12-15. Zatwierdzona korekta przypisania autora ostatniej zmiany przy remisie czasu.

## Codex Delivery History

### Verification Result — M-003-TASK-005 / revision 1

- Outcome: `changes-required`. [DL-019](../../project/delivery-log.md#dl-019---m-003-task-005--revision-1).
- W izolowanej kopii z `src/projects/routes.ts` z `bfc0508` przeszły instalacja, typecheck, build i 78 testów Vitest. Produkcyjny start na osobnej SQLite potwierdził chroniony odczyt, maksymalnie pięć różnych projektów, aktywność wstrzymanego projektu i zgodność następnego kroku z kartą. Odczyt, odrzucony zapis i ponowienie nie zmieniły kolejności. Starszy rekord bez metadanych pozostał w rejestrze i sekcji aktywnej bez fikcyjnej aktywności. Projekcja przetrwała restart.
- Chromium potwierdził start po logowaniu, przejścia z dashboardu i listy, powrót z karty, wejście bezpośrednie i otwarcie formularza z obu stanów dashboardu. Sprawdzono stan pustego rejestru, ładowanie i błąd z ponowieniem. Porównano VR-001/002 w obu motywach przy 390 i 1440 px, a przy granicach 768 i 1280 px strona mieściła się w oknie. Axe zgłosił zero naruszeń w czterech wariantach dashboardu.
- Evidence A, błąd: w izolowanej SQLite zapisano dwie korekty tego samego wpisu z identycznym znacznikiem czasu: wersję 2 autora `Test Agent` i wersję 3 właściciela. Karta zwróciła tekst „Druga korekta” i autora wersji 3. Dashboard zwrócił ten sam tekst pod nazwą `Test Agent`. W `src/projects/change-repository.ts` sortowanie przy remisie wybiera niższy numer wersji, a treść pochodzi z bieżącego wpisu niezależnie od wybranej korekty.
- Required correction: dopasuj treść i atrybucję do tego samego zdarzenia w projekcji ostatniej zmiany. Przy tym samym czasie dwóch korekt jednego wpisu pierwszeństwo ma wyższa wersja wpisu. Zachowaj deterministyczne rozstrzygnięcie remisu między projektami oraz wspólną projekcję dashboardu i listy.
- Verification after revision: odtworzyć remis z różnymi autorami, sprawdzić tekst, autora i czas na karcie, liście i dashboardzie oraz powtórzyć główne scenariusze i stany dotąd niesprawdzone. Próba iOS pozostaje warunkiem zamknięcia M-003. Lokalny symulator iPhone był dostępny na liście, ale instalacja składników Xcode potrzebnych do startu wymagała uwierzytelnienia. Testy przy 390 px wykonano w Chromium.

### Verification Result — M-003-TASK-005 / revision 2

- Outcome: `accepted`. Kryteria A–C przeszły. [DL-020](../../project/delivery-log.md#dl-020---m-003-task-005--revision-2).
- W izolowanej kopii z `src/projects/routes.ts` z `bfc0508` przeszły instalacja, typecheck, build i 82 testy Vitest. W niezależnej próbie SQLite dwie korekty tego samego wpisu miały równy czas i różnych autorów. Dashboard i lista zwróciły zgodną ostatnią zmianę, a karta potwierdziła czas, treść i autora wyższej wersji.
- Na produkcyjnym starcie i w Chromium przeszły sekcja aktywnych projektów, pięć różnych pozycji aktywności, aktualizacja projektu wstrzymanego, zgodny następny krok, odczyt po restarcie i stabilna kolejność po odczycie, odmowie oraz ponowieniu. Przeszły powrót z karty, odnowienie wygasłej sesji na bezpośrednim adresie karty, oba wejścia do formularza, filtrowanie, pusty rejestr, brak aktywnych, brak aktywności i błąd z ponowieniem. Porównano VR-001/002 w obu motywach przy 390 i 1440 px, również granice 768 i 1280 px. Axe zgłosił zero naruszeń w czterech wariantach.
- W mobilnym Safari na symulatorze iPhone’a z iOS 27.1, przy obszarze strony 382 px, przeszły logowanie, formularz projektu, karta, dodanie i wykonanie kroku, dodanie i korekta wpisu, rozwinięcie oryginału, wyszukiwanie, filtr z czyszczeniem oraz otwarcie karty z aktywności i powrót. W sprawdzanych widokach strona nie przewijała się poziomo. Test używał syntetycznego konta i SQLite na loopback z inspekcją WebKit, na symulatorze.
