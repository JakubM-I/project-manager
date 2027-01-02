---
artifact: screen-spec
version: 1
status: approved-for-architecture
stage: design
created: 2026-12-10
updated: 2026-12-31
sources:
  - https://www.magicpath.ai/files/481890422722015232
related:
  - docs/project/brief.md
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
  - docs/project/design-brief.md
  - docs/project/design-system.md
  - docs/project/asset-manifest.md
---

# Screen Spec: Project Manager

## Screen Inventory Summary

Panel ma cztery widoki: Dashboard (S-001) jako punkt wejścia, Wszystkie projekty (S-002) z wyszukiwaniem, filtrem i dodawaniem projektu, Kartę projektu (S-003), na której wznawia się i prowadzi pracę, oraz Zadania (S-006, od M-009) z krokami wszystkich projektów. Interakcja agenta przez MCP (S-004) nie ma ekranu. W panelu jej skutki widać jako zapisy oznaczone autorem. Przed panelem jest ekran Logowania właściciela (S-005), dodany 2026-12-13 na potrzeby M-002-TASK-003.

## Navigation And Information Architecture

Nawigacja główna ma trzy pozycje: Dashboard, Wszystkie projekty i Zadania (od M-009). Na desktopie jest to boczny pasek z przełącznikiem motywu, a na telefonie górny pasek i dolne zakładki. Karta projektu otwiera się z karty na dashboardzie, z pozycji ostatniej aktywności, z wiersza listy lub z nazwy projektu przy zadaniu. Link powrotu wraca do widoku, z którego otwarto kartę („Dashboard”, „Wszystkie projekty” albo „Zadania”), i ta pozycja jest zaznaczona w nawigacji. Przy wejściu bezpośrednim (np. z zakładki) powrót prowadzi do listy. Odnośnik „Na podstawie” na karcie otwiera kartę projektu źródłowego. Bez ważnej sesji zamiast panelu widać Logowanie (S-005), bez nawigacji głównej.

```mermaid
flowchart TD
  S005[S-005 Logowanie] -->|poprawne hasło| S001
  S001[S-001 Dashboard] -->|karta / aktywność| S003[S-003 Karta projektu]
  S001 -->|Wszystkie projekty| S002[S-002 Wszystkie projekty]
  S002 -->|wiersz| S003
  S002 -->|Dodaj projekt| Add[Formularz dodawania]
  Add -->|zapisano| S003
  S001 -->|Zadania| S006[S-006 Zadania]
  S006 -->|nazwa projektu| S003
  S003 -->|powrót do widoku źródłowego| S006
  S003 -->|Na podstawie| S003b[S-003 Karta projektu źródłowego]
  S003 -->|powrót do widoku źródłowego| S001
  S003 -->|powrót do widoku źródłowego| S002
```

## Screen Map

| ID | Screen Or Area | Purpose | Primary Users | Related Flows | Status |
| --- | --- | --- | --- | --- | --- |
| S-001 | Dashboard | Szybki przegląd projektów w realizacji i ostatnich zmian | Właściciel | Flow-002, Flow-003 | approved-for-architecture |
| S-002 | Wszystkie projekty | Znalezienie dowolnego projektu i dodanie nowego | Właściciel | Flow-001, Flow-003 | approved-for-architecture |
| S-003 | Karta projektu | Wznowienie pracy, prowadzenie kroków, historii i kontekstu | Właściciel | Flow-001, Flow-002, Flow-004 | approved-for-architecture |
| S-004 | Interakcja przez MCP | Odczyt i zapis przez agenta, bez ekranu | Agent | Flow-002–Flow-004 | not-applicable (bez UI) |
| S-005 | Logowanie | Wejście właściciela do panelu | Właściciel | Wejście do Flow-001–Flow-004 | approved-for-architecture |
| S-006 | Zadania | Przegląd i zmiana stanu kroków ze wszystkich projektów | Właściciel | F-003 | approved-for-architecture |

## Screens And States

### S-001 - Dashboard

**M-008-TASK-003.** Właściciel zatwierdził układ v2 (VR-012, VR-013) 2026-12-31. Poniższy opis dotyczy układu v2.

Purpose:

Pokazać, czym właściciel się teraz zajmuje i gdzie ostatnio coś się zmieniło, oraz pozwolić przejść do karty jednym kliknięciem.

Primary Users:

- Właściciel.

Related Product Areas, Features, And Flows:

- Dashboard, F-002, AC-002, AC-003, AC-004.

Layout And Hierarchy:

- Nagłówek: tytuł „Dashboard”, podtytuł i przycisk „Dodaj projekt”.
- Sekcja „W realizacji” z licznikiem: siatka kart ułożonych od ostatnio zmienionej, dwie kolumny od 1024 px. Karta zawiera nazwę, pierwszy akapit bieżącego stanu (do 2 linii), wyróżniony panel „Następny krok”, postęp kroków (np. 3/7), autora z nazwą i czas ostatniej zmiany. Nie ma odznaki statusu, bo mówi o nim nagłówek sekcji.
- Karty w jednym rzędzie mają wspólne linie: nazwa, stan, następny krok i stopka zaczynają się na tej samej wysokości.
- Sekcja „Ostatnia aktywność”: lista ostatnich zmian, od ok. 1280 px w prawej kolumnie, a poniżej pod kartami. Pozycja zawiera znacznik autora, nazwę projektu, opis zmiany i czas. Odznaka statusu pojawia się tylko wtedy, gdy projekt nie jest w realizacji. Długa nazwa skraca się i nie wypycha czasu.
- Jeden link do „Wszystkich projektów”, w nagłówku sekcji W realizacji.

Primary Actions:

- Otwarcie karty projektu (cała karta lub pozycja aktywności jest linkiem).
- Przejście do listy. „Dodaj projekt” otwiera formularz dodawania na S-002.

Visible Information:

- Stan, następny krok lub komunikat „Wszystkie kroki wykonane” (ze znakiem wykonania) / „Brak zaplanowanego kroku”, postęp, autor i czas. Oba komunikaty są bez etykiety „Następny krok”.

States:

- Typowy (VR-012, VR-013).
- Brak projektów w realizacji: komunikat w sekcji, aktywność nadal widoczna.
- Brak aktywności: komunikat „Brak aktywności” w sekcji Ostatnia aktywność.
- Projekt bez opisu stanu: karta pokazuje „Bez opisu bieżącego stanu” wyciszonym tekstem.
- Pusty rejestr: komunikat „Nie masz jeszcze projektów” z akcją „Dodaj pierwszy projekt” i podpowiedzią o agencie, taki sam jak na S-002. Przycisk w nagłówku jest wtedy ukryty.
- Błąd odczytu: komunikat błędu z „Spróbuj ponownie” i informacją, że projekty nie zostały usunięte.
- Ładowanie: szkielety kart i wierszy w miejscu treści, bez komunikatu „pusto”. Opisane, bez osobnej makiety.

Interaction Notes:

- Karta podnosi cień przy najechaniu. Fokus klawiatury obejmuje całą kartę.
- Otwarcie karty nie zmienia kolejności w ostatniej aktywności (AC-004).

Responsive Notes:

- Telefon: jedna kolumna, karty jedna pod drugą, aktywność pod kartami, przycisk dodawania jako ikona „+”.

Accessibility Notes:

- Sekcje mają nagłówki `h2` powiązane z `aria-labelledby`. Lista aktywności jest uporządkowana (`ol`).
- Nazwą linku karty jest nazwa projektu, a następny krok, postęp i ostatnia zmiana są jego opisem.

References:

- Basecamp – siatka projektów z kolumną aktywności.

Open Questions:

- Brak.

### S-002 - Wszystkie projekty

**M-008-TASK-003.** Właściciel zatwierdził układ v2 (VR-014, VR-015) 2026-12-31. Poniższy opis dotyczy układu v2.

Purpose:

Dać dostęp do wszystkich projektów niezależnie od statusu, pozwolić je wyszukać i dodać nowy.

Primary Users:

- Właściciel.

Related Product Areas, Features, And Flows:

- Wszystkie projekty, F-001, F-002, Flow-001, AC-001, AC-005.

Layout And Hierarchy:

- Nagłówek z przyciskiem „Dodaj projekt”.
- Pasek: pole wyszukiwania po nazwie oraz filtr statusu jako grupa przełączników z licznikami (Wszystkie, W realizacji, Planowany, Wstrzymany, Zakończony).
- Lista ułożona od ostatnio zmienionego projektu: projekt (nazwa i pierwszy akapit stanu w jednej linii), status, następny krok (do 2 linii), postęp kroków, ostatnia zmiana (autor i czas).
- Od 1280 px lista jest tabelą z nagłówkami kolumn. Przy 768–1279 px wiersz ma dwie kolumny: treść po lewej, postęp i ostatnia zmiana po prawej.

Primary Actions:

- Wyszukiwanie i filtrowanie (łączone).
- Otwarcie karty z wiersza.
- Dodanie projektu: formularz rozwijany nad listą z polami Nazwa (wymagane), Status (domyślnie Planowany), Opis (opcjonalny) i Bieżący stan (opcjonalny). Zapis otwiera nową kartę.

Visible Information:

- Status, następny krok albo „Wszystkie kroki wykonane” / „Brak zaplanowanego kroku”, postęp, autor i czas.

States:

- Typowy (VR-014, VR-015).
- Dodawanie projektu: formularz z walidacją pustej nazwy przy polu. Przy błędzie zapisu formularz zostaje wypełniony z komunikatem i możliwością ponowienia (Flow-001).
- Podobny projekt: pod polem Nazwa podpowiedź „Podobny projekt już istnieje” z linkiem do karty. Zapis pozostaje możliwy.
- Brak wyników: komunikat z treścią zapytania i/lub nazwą filtra oraz przyciskiem „Wyczyść wyszukiwanie i filtr”.
- Pusty rejestr: ten sam komunikat i akcja co na S-001.
- Błąd odczytu: komunikat z informacją, że błąd nie oznacza pustego rejestru.
- Zapisywanie: przycisk zapisu zablokowany z etykietą postępu. Sukces dopiero po potwierdzeniu.

Interaction Notes:

- Filtr działa natychmiast. Wyszukiwanie filtruje podczas pisania.
- Podobna nazwa przy dodawaniu może wyświetlić podpowiedź „Podobny projekt już istnieje” z linkiem do karty. Zapis nie jest blokowany (F-001).

Responsive Notes:

- Telefon: wiersz zmienia się w blok (nazwa ze statusem, skrót stanu, następny krok, postęp, autor i czas). Filtry przewijają się poziomo bez widocznego paska.
- Poniżej 1280 px filtry są w osobnym wierszu pod wyszukiwaniem. Przy 768–1023 px zawijają się, żeby żaden nie był ucięty.

Accessibility Notes:

- Nazwą linku wiersza jest nazwa projektu, a status, następny krok, postęp i ostatnia zmiana są jego opisem.
- Filtr jako `radiogroup` z `aria-checked`. Pole wyszukiwania ma ukrytą etykietę. Komunikat walidacji jest powiązany z polem (`aria-invalid`).

References:

- Linear – zwarte wiersze projektów i odznaki statusu.

Open Questions:

- Brak.

### S-003 - Karta projektu

**M-005-TASK-007.** W istniejącym miejscu daty wiersza historii pokazujemy datę wydarzenia lub zastępczo zapisu, najnowsze u góry. Ta sama data identyfikuje wpis przy usuwaniu. Czas korekty pozostaje czasem korekty. Obowiązuje obecny układ VR-005 i VR-006.

**M-008-TASK-002.** Właściciel zatwierdził układ v2 (VR-010, VR-011) 2026-12-27. Poniższy opis dotyczy układu v2.

Purpose:

Pozwolić właścicielowi w kilka sekund ustalić, gdzie skończył i co zrobić dalej, a następnie prowadzić kroki, historię i kontekst projektu.

Primary Users:

- Właściciel (zapisy agenta są tu widoczne).

Related Product Areas, Features, And Flows:

- Karta projektu, F-001, F-003, F-004, F-005, Flow-001, Flow-002, Flow-004, AC-002, AC-006–AC-009, AC-012, AC-019, AC-022.

Layout And Hierarchy:

- Powrót do widoku źródłowego (Dashboard albo Wszystkie projekty).
- Nagłówek: nazwa, odznaka statusu (klikalna, menu zmiany statusu), metadane: ID z kopiowaniem, odwołanie „Na podstawie: …” (gdy istnieje), data utworzenia. Nie ma osobnego przycisku „Edytuj”: każda sekcja ma własną ikonę edycji. Obok tytułu jest ikona „Zmień nazwę projektu”, która włącza edycję nazwy w miejscu.
- Od 1024 px wszystkie pary sekcji mają te same kolumny 1.4fr / 1fr.
- Pas górny: „Bieżący stan” (treść, autor, czas, edycja) i obok „Opis” tej samej wysokości. Wysokość wyznacza Bieżący stan (minimum 208 px). Dłuższy opis jest przycięty, a „Czytaj całość” otwiera go w oknie nad stroną.
- „Technologie i szczegóły” na pełną szerokość: technologie z logotypami, wolny tekst i lista linków.
- „Kroki” po lewej i „Plan” po prawej, „Historia” pod Krokami.
- Kroki (licznik wykonanych, uporządkowana lista z uchwytem przeciągania, checkboxem, numerem, oznaczeniem „Następny”, znacznikiem autora przy wykonanych krokach, menu „…” i polem „Dodaj krok…”). Gdy przed następnym krokiem są więcej niż 3 wykonane, zwijają się do wiersza „Wykonane kroki: N · Pokaż”.
- Plan: numerowana lista pozycji, numer przed nazwą, opis pod nazwą. Numer wynika z kolejności i nie jest częścią zapisanej treści. Plan bez rozpoznawalnych pozycji pozostaje zwykłym tekstem.
- Historia (pole nowego wpisu i wpisy z autorem, czasem, oznaczeniem korekty i akcją „Koryguj”).
- Bieżący stan, Opis, Technologie i szczegóły oraz Plan mają ikonę edycji w nagłówku.

Primary Actions:

- Oznaczenie kroku jako wykonanego lub ponowne otwarcie, dodanie kroku, zmiana kolejności (przeciąganie albo „Przenieś wyżej/niżej” w menu kroku), edycja treści kroku (menu kroku → „Edytuj treść”, edycja w wierszu).
- Zmiana nazwy (ikona obok tytułu). Pusta nazwa blokuje zapis z komunikatem przy polu (F-001). Konflikt jest obsługiwany jak przy innych polach (AC-012).
- Edycja bieżącego stanu, opisu, planu, szczegółów i linków. Linki dodaje się i usuwa w trybie edycji sekcji (etykieta + adres).
- Dodanie wpisu do historii, korekta wpisu i usunięcie pojedynczego wpisu przez właściciela.
- Zmiana statusu, skopiowanie ID, przejście do projektu źródłowego.

Visible Information:

- ID projektu (do powiązania katalogu), odwołanie do źródła, autor i czas każdej zmiany, oznaczenie wpisów skorygowanych z możliwością podejrzenia pierwotnej treści.

States:

- Typowy (VR-010, VR-011).
- Nowy projekt (sama nazwa, AC-001): bieżący stan „Nie opisano jeszcze…” z akcją „Opisz bieżący stan”, pole „Dodaj pierwszy krok…”, pusta historia „Brak zapisanych aktualizacji”, puste Opis, Plan oraz Technologie i szczegóły z krótką podpowiedzią.
- Wszystkie kroki wykonane: przy liczniku „wszystkie wykonane”, a pod zwiniętą listą pole „Dodaj krok…”.
- Konflikt zapisu pola: w edytowanym polu komunikat i porównanie „Nowsza wersja” (autor i czas) obok „Twoja wersja (niezapisana)”, z akcjami „Zachowaj nowszą”, „Zapisz moją wersję” (świadomy nowy zapis na najnowszej wersji) i „Edytuj na bazie nowszej” (edytor z nowszą treścią, Twoja wersja pozostaje widoczna obok jako odniesienie) (AC-012).
- Konflikt działania dyskretnego (krok, status): komunikat w wierszu kroku lub przy odznace statusu, np. „Nie oznaczono kroku: w międzyczasie ktoś go ponownie otworzył”, oraz odświeżenie do aktualnego stanu (AC-019).
- Błąd zapisu: baner błędu nad pasem wznowienia z akcją „Ponów” i informacją, że zmiana jest zachowana (AC-009).
- Projekt wstrzymany lub zakończony: odznaka statusu w kolorze statusu. Dane pozostają edytowalne dla właściciela. Wpisy agenta po potwierdzeniu wyglądają jak zwykłe wpisy agenta.
- Ładowanie: szkielety paneli. Nieistniejący projekt: komunikat z powrotem do listy.

Interaction Notes:

- Zaznaczenie kroku przelicza „Następny krok” po potwierdzeniu zapisu. Zmiana jest ogłaszana w regionie `aria-live`.
- Bieżący stan, opis i plan zachowują odstępy między akapitami i podział na linie, także na telefonie. Agent dostarcza czytelną treść w zwykłym tekście.
- Usuwanie wpisu (rozszerzenie S-003, 2026-12-20) jest dostępne w prawym górnym rogu wiersza historii jako ikona kosza obok ołówka z dostępną nazwą „Usuń wpis”. Właściciel widzi potwierdzenie z treścią konkretnego wpisu, akcjami „Anuluj” i „Usuń wpis”. Po anulowaniu fokus wraca do wiersza, po udanym zapisie do kolejnego dostępnego wpisu lub pola dodawania. Błąd pozostawia wpis i czytelny komunikat.
- Korekta wpisu otwiera edycję w miejscu. Po zapisie wpis dostaje oznaczenie „Skorygowano”, a pierwotną treść można rozwinąć.
- Okno opisu: fokus trafia na tytuł, Esc zamyka, a po zamknięciu wraca na „Czytaj całość” lub ikonę edycji. Edycja, konflikt i błąd zapisu są w tym samym oknie. Kliknięcie w tło zamyka tylko czytanie i nie odrzuca edycji.
- Zmiana statusu przez odznakę otwiera menu z czterema statusami.
- Kopiowanie ID pokazuje krótkie potwierdzenie „Skopiowano”.

Responsive Notes:

- Poniżej 1024 px: jedna kolumna w kolejności: nagłówek, skrót „Następny: …”, stan, opis, technologie i szczegóły, kroki, plan, historia. Skrót przenosi do checkboxa następnego kroku. Opis ma najwyżej 112 px wysokości. Na telefonie okno opisu wysuwa się od dołu. Edycja kroku zajmuje cały wiersz (bez numeru, autora i menu), a przyciski Anuluj i Zapisz są pod polem.

Accessibility Notes:

- Checkbox kroku ma `role="checkbox"`, `aria-checked`, etykietę z treścią kroku i obszar 44×44 px na telefonie i 40×40 px na desktopie. Wszystkie kontrolki karty (powrót, odznaka statusu, kopiowanie ID, odnośnik źródła, pozycje menu, linki, „Skorygowano”) mają te same minima. Uchwyt przeciągania jest dekoracyjny dla czytników. Alternatywą klawiaturową jest menu kroku (`role="menu"`) z „Przenieś wyżej/niżej”. Uchwyt staje się widoczny także przy fokusie wiersza. Pola „Dodaj krok” i „Nowy wpis” mają widoczny fokus na kontenerze. Komunikaty konfliktu i błędu mają rolę `alert`.

References:

- Linear – nagłówek projektu z metadanymi i blok aktualizacji.

Open Questions:

- Brak.

### S-004 - Interakcja przez MCP

Purpose:

Odczyt i zapis kontekstu przez agenta. Nie ma ekranu w panelu.

Primary Users:

- Podłączony agent.

Related Product Areas, Features, And Flows:

- MCP, F-005, Flow-002–Flow-004.

Layout And Hierarchy:

- Nie dotyczy. Treść komunikatów dla agenta określa architektura.

Primary Actions:

- Nie dotyczy w panelu.

Visible Information:

- W panelu: wpisy, bieżący stan i kroki oznaczone przez agenta jako wykonane mają znacznik agenta z nazwą klienta, jeśli jest znana.

States:

- Oczekiwanie na potwierdzenie właściciela nie jest pokazywane w panelu w V1. Potwierdzenie odbywa się w kliencie agenta.

Interaction Notes:

- Brak.

Responsive Notes:

- Nie dotyczy.

Accessibility Notes:

- Nie dotyczy.

References:

- Brak.

Open Questions:

- Brak.

### S-005 - Logowanie

Purpose:

Wpuścić właściciela do panelu po podaniu hasła i jasno powiedzieć, co zrobić, gdy to się nie uda.

Primary Users:

- Właściciel.

Related Product Areas, Features, And Flows:

- AC-020, M-002-TASK-003. Wejście do Flow-001–Flow-004 w panelu.

Layout And Hierarchy:

- Jedna karta na tle `bg`, maks. 380 px szerokości, bez paska bocznego i nawigacji.
- Kolejność: znak aplikacji A-001 (48 px), nazwa „Project Manager” (`h1`, 24/600), pole „Hasło”, przycisk „Zaloguj się” na szerokość karty, niżej miejsce na komunikat o niedostępności.
- Karta jest zakotwiczona od góry, więc komunikaty wydłużają ją w dół, a pole hasła nie zmienia położenia.

Primary Actions:

- „Zaloguj się” przyciskiem lub klawiszem Enter. Po poprawnym logowaniu otwiera się panel.

Visible Information:

- Nazwa aplikacji, etykieta pola i komunikat dotyczący ostatniej próby.

States:

| Stan | Wygląd i zachowanie | Komunikat |
| --- | --- | --- |
| Początkowy | Puste pole, przycisk aktywny. | — |
| Fokus klawiatury | Pole: obrys 2 px w kolorze akcentu na krawędzi. Przycisk: obrys 2 px z odsunięciem 2 px. | — |
| Logowanie w toku | Pole tylko do odczytu. Przycisk na tle `accent-soft` nie przyjmuje kolejnego wysłania. | „Logowanie…” na przycisku |
| Błędne hasło | Pole z obrysem `danger`, komunikat pod nim. Fokus wraca do pola, a wpisana treść jest zaznaczona, więc pisanie ją zastępuje. | „Nieprawidłowe hasło. Spróbuj ponownie.” |
| Aplikacja niedostępna | Komunikat na tle `danger-soft` pod przyciskiem. Wpisane hasło zostaje w polu, ponowienie tym samym przyciskiem. | „Aplikacja jest niedostępna” / „Sprawdź, czy Project Manager działa, i spróbuj ponownie.” |
| Puste pole po wysłaniu | Wygląd jak przy błędnym haśle, bez wysyłania żądania. | „Wpisz hasło.” |

Makiety: VR-008 (desktop) i VR-009 (telefon). Ostatni stan widać po wysłaniu pustego formularza.

Interaction Notes:

- Niedostępność oznacza brak odpowiedzi lub błąd po stronie serwera. Nie wolno jej pokazać jako błędnego hasła.
- Serwer odpowiada tak samo przy błędnym haśle i przy braku konta, dlatego komunikat nie rozróżnia tych przypadków.
- Komunikat znika po zmianie treści pola lub ponownym wysłaniu.
- Ekran nie ustawia fokusu automatycznie. Pierwszy Tab prowadzi do pola, drugi do przycisku.

Responsive Notes:

- Desktop: karta wyśrodkowana w poziomie, odstęp od góry 16% wysokości okna, odstęp wewnętrzny 32 px, pole i przycisk 40 px.
- Telefon: karta 32 px od góry, marginesy boczne 16 px, odstęp wewnętrzny 24 px, pole i przycisk 44 px. Tekst w polu ma 16 px, żeby iOS nie powiększał strony.

Accessibility Notes:

- Widoczna etykieta powiązana z polem, `autocomplete="current-password"`.
- Błąd pola ma `aria-invalid` i `aria-describedby`. Oba komunikaty mają rolę `alert`.
- W trakcie logowania formularz ma `aria-busy`, a przycisk `aria-disabled`, dzięki czemu nie traci fokusu.
- Motyw zgodny z ustawieniem systemu lub wcześniejszym wyborem w panelu. Przełącznik motywu w makiecie należy do narzędzi przeglądu.

References:

- Zatwierdzony znak [A-001](assets/app-mark.svg) i [system projektu](design-system.md).

Open Questions:

- Brak. Właściciel zatwierdził ekran 2026-12-13.

### S-006 - Zadania

**M-009.** Właściciel zatwierdził ekran (VR-016, VR-017) 2026-12-31. Zakres i zasady: [plan M-009](tasks-board-plan.md).

Purpose:

Pokazać w jednym miejscu, co jest zaplanowane, co trwa i co zakończono we wszystkich projektach, oraz pozwolić zmienić stan zadania bez otwierania karty.

Primary Users:

- Właściciel (zapisy agenta są tu widoczne).

Related Product Areas, Features, And Flows:

- F-003. Zadanie i krok to ten sam zapis: karta pokazuje go jako krok, a tablica jako zadanie. Trzy stany zadania Codex dopisze do specyfikacji funkcjonalnej w ramach M-009.

Layout And Hierarchy:

- Nagłówek: tytuł „Zadania”, podtytuł „Kroki ze wszystkich projektów w jednym miejscu” i przycisk „Dodaj zadanie”.
- Pasek: wyszukiwanie po treści zadania i nazwie projektu oraz wybór projektów: „Planowane i prowadzone projekty” (domyślnie), „Wszystkie projekty” albo jeden projekt.
- Trzy kolumny z licznikami: Planowane (krok otwarty, nierozpoczęty), W realizacji (otwarty i rozpoczęty), Zakończone (wykonany).
- Planowane mają dwie grupy: „Następne w projektach” (następny krok każdego projektu, jeśli nie jest rozpoczęty) i „Dalsze”. Projekty od ostatnio zmienionego, zadania w kolejności kroków. Przy wyborze jednego projektu jest jedna lista, a następny krok ma odznakę „Następny”.
- W realizacji i Zakończone są ułożone od najnowszej zmiany. Zakończone pokazują 10 pozycji i „Pokaż starsze (N)”.
- Karta zadania: nazwa projektu, menu „…”, treść (do 4 linii), stopka. W Planowanych stopka ma „Krok 3 z 8” i „Rozpocznij”, w W realizacji autora, czas rozpoczęcia i „Zakończ”, a w Zakończonych autora i czas zakończenia.
- Zadanie projektu wstrzymanego lub zakończonego ma odznakę statusu projektu.

Primary Actions:

- Zmiana stanu przyciskiem, z menu zadania lub przeciągnięciem do innej kolumny (od 1024 px). Dozwolone są przejścia między dowolnymi kolumnami.
- „Cofnij” w komunikacie po zmianie.
- Otwarcie karty projektu z nazwy projektu lub z menu.
- Dodanie zadania: formularz nad paskiem z polami Projekt i Zadanie. Zadanie trafia na koniec listy kroków projektu.

Visible Information:

- Projekt, treść, stan, miejsce w kolejności kroków, autor i czas rozpoczęcia lub zakończenia.

States:

- Typowy (VR-016, VR-017).
- Pierwsze otwarcie: kolumna W realizacji jest pusta z podpowiedzią, żeby wybrać „Rozpocznij”.
- Pusta kolumna: krótki tekst w kolumnie. Brak zadań: „Nie masz jeszcze zadań” z akcją „Dodaj pierwsze zadanie”.
- Brak wyników: komunikat z zapytaniem i „Wyczyść wyszukiwanie i filtr”.
- Dodawanie: pusta treść blokuje zapis z komunikatem przy polu.
- Konflikt: komunikat przy zadaniu, a tablica pokazuje aktualny stan. Błąd zapisu: zadanie zostaje w dotychczasowej kolumnie z akcją „Ponów”.
- Ładowanie: szkielety kart. Błąd odczytu: komunikat, że zadania nie zostały usunięte, i „Spróbuj ponownie”.

Interaction Notes:

- Przeciąganie zmienia tylko stan. Kolejność kroków ustala się na karcie projektu.
- Zaznaczenie kroku na karcie przenosi zadanie do Zakończonych, a ponowne otwarcie do Planowanych. Nowy krok, także dodany przez agenta, jest od razu zadaniem.
- Rozpoczęcie lub zakończenie zadania nie zmienia statusu projektu ani zasady wyboru następnego kroku.
- Stan jest ostateczny po potwierdzeniu zapisu. Makieta przenosi zadanie od razu, bo nie ma serwera.

Responsive Notes:

- Od 1024 px trzy kolumny. Poniżej jedna kolumna wybierana przełącznikiem z licznikami. Na początku jest to W realizacji, a gdy jest pusta, Planowane.
- Na telefonie przycisk dodawania jest ikoną „+”, a stan zmienia się przyciskiem lub z menu.

Accessibility Notes:

- Każde przejście działa z klawiatury bez przeciągania. Menu ma `role="menu"`, strzałki i Esc z powrotem fokusu na „…”.
- Przyciski „Rozpocznij”, „Zakończ” i „…” mają w nazwie dostępnej treść zadania. Zmianę ogłasza `role="status"`, a konflikt i błąd `role="alert"`.
- Przełącznik kolumn to `tablist` obsługiwany strzałkami. Kontrolki mają co najmniej 44 px na telefonie i 40 px na desktopie.
- Nie testowano makiety czytnikiem ekranu.

References:

- Prośba właściciela o tablicę kanban z 2026-12-31. Bez zewnętrznych referencji.

Open Questions:

- Brak.

## Cross-Screen Patterns

- Odznaka statusu i znacznik autora wyglądają tak samo na wszystkich ekranach.
- „Następny krok” ma ten sam akcent na dashboardzie i na karcie.
- Komunikaty: pusty, brak wyników i błąd mają wspólny komponent z tonem, opisem i jedną akcją.
- Sukces zapisu jest pokazywany dopiero po potwierdzeniu. Błąd nie czyści danych formularza.

## Deferred Or Out-Of-Scope Screens

- Ustawienia i zarządzanie dostępem agentów.
- Zakładanie konta, zmiana i odzyskiwanie hasła w panelu. Konto właściciela zakłada lokalne polecenie administracyjne.
- Widok powiązanych katalogów i zarządzanie powiązaniami w panelu (powiązanie jest zapisywane w katalogu przez agenta).
- Kolejka potwierdzeń agenta w panelu.
- Usuwanie projektów i eksport (poza V1).

## Handoff To Design System

Komponenty: AppShell, NavItem, StatusBadge, AuthorTag, ProjectCard, ActivityItem, ProjectRow, SearchField, StatusFilter, AddProjectForm, StatePanel, NextStepPanel, StepList/StepItem, HistoryComposer, HistoryEntry, ConflictCompare, Notice, Button, ThemeToggle.

## Handoff To Architecture

- Dashboard potrzebuje listy projektów w realizacji z bieżącym stanem, następnym krokiem, postępem i ostatnią zmianą oraz osobnej listy ostatnich istotnych zmian z opisem, autorem i czasem.
- Lista potrzebuje wyszukiwania po nazwie i filtra statusu z licznikami.
- Karta potrzebuje wersjonowania pól do wykrywania konfliktów i zachowania treści pierwotnej skorygowanych wpisów.
- Panel nie wymaga aktualizacji w czasie rzeczywistym. Wystarczy odświeżenie przy wejściu (Flow-002).
