---
artifact: design-system
version: 1
status: approved-for-architecture
stage: design
created: 2026-12-10
updated: 2026-12-31
sources:
  - https://www.magicpath.ai/files/481890422722015232
  - docs/project/design-source/pm.css
  - .agents/skills/make-interfaces-feel-better/
related:
  - docs/project/brief.md
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
  - docs/project/design-brief.md
  - docs/project/screen-spec.md
  - docs/project/asset-manifest.md
---

# Design System: Project Manager

## System Summary

Mały, semantyczny system: kilka ról kolorów w dwóch motywach, jeden krój pisma, jeden zestaw ikon konturowych i kilkanaście komponentów. Najważniejsze komponenty niosą znaczenie: status, autor zapisu, następny krok, komunikat. Reszta ma być cicha. Wzorcowe wartości tokenów są w [design-source/pm.css](design-source/pm.css).

## Design Principles

- Znaczenie przed dekoracją: kolor jest używany dla statusu, autora-agenta, akcji głównej i błędu, nie do ozdoby.
- Jedna informacja, jeden wygląd: status, autor i następny krok wyglądają tak samo na każdym ekranie.
- Powierzchnie unoszone cieniem, struktura oznaczana separatorem.
- Każdy stan asynchroniczny (ładowanie, zapis, błąd, konflikt) ma zaprojektowany wygląd.

## Token Direction

### Color

- Role: `bg`, `surface`, `surface-2`, `text`, `text-2`, `text-3`, `line`, `accent` (+`accent-soft`, `accent-text`, `on-accent`), `agent` (+`agent-soft`), `danger` (+`danger-soft`), `on-status` (znak na wypełnionym statusie) oraz statusy `planned`, `active`, `paused`, `done`, każdy z wariantem miękkim na tło.
- Jasny motyw: ciepła neutralna baza (oklch ~0.985, odcień 85), białe karty, akcent niebiesko-fioletowy (oklch 0.52 0.16 262).
- Ciemny motyw: chłodna, ciemna baza (oklch ~0.17), powierzchnie o 0.04 jaśniejsze, rozjaśnione akcenty.
- Fiolet jest zastrzeżony dla agenta i nie może być użyty jako akcent ogólny.
- Kontrast: obliczony dla wartości z `design-source/pm.css`. Wszystkie pary tekst–tło w obu motywach mają ≥5.2:1 (np. `text-3` na `surface-2` 5.5:1, `on-accent` na `accent` 5.6:1 jasny / 7.1:1 ciemny, `on-status` na `active` 9.3:1 ciemny). Przy implementacji zweryfikować na wyrenderowanych komponentach.

### Typography

- Inter z fallbackiem `system-ui, -apple-system, Segoe UI, sans-serif`.
- Skala: 24/600 (tytuł ekranu), 18/600 (następny krok na karcie), 16/600 (tytuł karty projektu, nagłówek formularza), 15/400 (bieżący stan), 14 (treść i przyciski), 13 (opis w wierszach i aktywności), 12 (metadane), 11/600 wersalikami (etykiety paneli).
- Cyfry tabelaryczne dla liczników, postępu i czasów. Nagłówki z `text-wrap: balance`, krótkie akapity z `pretty`.
- Wygładzanie fontów `antialiased` na poziomie korzenia.

### Spacing And Layout

- Skala 4 px: 4, 6, 8, 12, 16, 20, 24, 32, 40.
- Kontener treści maks. ok. 1150 px. Odstępy boczne 40 px na desktopie i 16 px na telefonie.
- Desktop: pasek boczny 240 px. Karta projektu ma kolumny robocza i kontekstu (320 px), dashboard ma karty i aktywność (340 px od 1280 px). Karty W realizacji są w dwóch kolumnach od 1024 px.
- Przełamanie nawigacji ok. 768 px.

### Radius, Borders, Shadows, And Surfaces

- Promienie: karta i komunikat 14 px, przycisk i pole 10 px, wewnętrzne panele w karcie 10 px, odznaki i filtry w pełni zaokrąglone. Elementy zagnieżdżone zachowują koncentryczność.
- Cień karty: warstwowy, przezroczysty (pierścień 1 px + dwa miękkie cienie), mocniejszy przy najechaniu.
- Obramowania tylko jako separatory wierszy i podziały układu (`line`).
- Fokus: obrys 2 px w kolorze akcentu z odsunięciem 2 px. W wierszach listy i aktywności odsunięcie wynosi −2 px, bo ich kontener przycina zawartość.

### Motion

- Przejścia tylko na konkretnych właściwościach (kolor, cień, skala), 120–150 ms, ease-out. Nigdy `transition: all`.
- Skala 0.96 przy naciśnięciu przycisków, chipów i checkboxów.
- Brak animacji wejścia przy ładowaniu i częstych interakcjach. Przy `prefers-reduced-motion` skala naciśnięcia jest wyłączona.

### Iconography And Imagery

- Jeden zestaw ikon konturowych: kreska 1.5 px, 2 px w aktywnym elemencie nawigacji i przy pogrubionym tekście. Kolor `currentColor`, stany przez kolor i przezroczystość.
- Rozmiary: 16 px w przyciskach, 18 px w nawigacji, 12–14 px w metadanych.
- Brak zdjęć i ilustracji w V1.

## Component Inventory

| Component | Purpose | Variants | Required States | Notes |
| --- | --- | --- | --- | --- |
| AppShell | Nawigacja i ramy widoku | desktop (pasek boczny), mobile (górny pasek + dolne zakładki) | aktywna pozycja | Zawiera ThemeToggle |
| Button | Akcje | primary, secondary, ghost, tylko ikona | default, hover, focus, active, disabled, loading | Wysokość 40 px desktop / 44 px telefon. Wariant z ukrytą etykietą ma `aria-label` |
| StatusBadge | Status projektu | sm, md, klikalna (menu) | default, focus (gdy klikalna) | Kropka + etykieta tekstowa |
| AuthorTag | Autor zapisu | owner (ikona osoby), agent (z nazwą lub bez), compact | — | Agent zawsze fioletowy z ikoną. Compact ma etykietę dla czytników i podpowiedź |
| ProjectCard | Projekt w realizacji na dashboardzie | z krokiem, wszystkie wykonane, bez kroku | default, hover, focus | Cała karta jest linkiem. Bez odznaki statusu. Pierwszy akapit stanu do 2 linii, wspólne linie kart w rzędzie, widoczna nazwa autora (VR-012) |
| ActivityItem | Pozycja ostatniej aktywności | — | default, hover, focus | Opis zmiany do 2 linii. Odznaka statusu tylko poza „W realizacji” |
| ProjectRow | Wiersz listy | tabela (od 1280 px), dwie kolumny (768–1279 px), blok (telefon) | default, hover, focus | Następny krok do 2 linii, postęp w każdym wariancie |
| SearchField | Wyszukiwanie po nazwie | — | empty, filled, focus | Ukryta etykieta |
| StatusFilter | Filtr statusu z licznikami | — | selected, unselected, focus | `radiogroup` |
| AddProjectForm | Dodanie projektu | — | default, invalid, similar-match, saving, save-error | Pola: nazwa, status, opis, bieżący stan. Zapis otwiera kartę |
| StatePanel | Bieżący stan na karcie | — | view, edit, saving, conflict, error | Autor i czas pod treścią |
| NextStepPanel | Następny krok | — | — | Wycofany z karty w układzie v2 (M-008-TASK-002). Zastępuje go NextStepJump i zwijanie wykonanych kroków |
| NextStepJump | Skrót do następnego kroku poniżej 1024 px | — | focus | Przewija do kroku i ustawia fokus na jego checkboxie |
| DescriptionPanel | Skrót opisu na karcie | pełny, przycięty, pusty | — | „Czytaj całość” tylko wtedy, gdy tekst się nie mieści |
| DescriptionDialog | Cały opis nad stroną | okno, arkusz od dołu (telefon) | read, edit, saving, conflict, error | Natywny `dialog`, do 680 px szerokości |
| TechChip | Technologia | z logotypem, z literą, edytowalna | focus (usuwanie) | Logotypy z A-006. Nazwa jest zawsze widoczna, logotyp ukryty dla czytników |
| PlanList | Plan jako numerowana lista | lista, zwykły tekst | — | Numer przed nazwą, opis pod nazwą |
| StepItem | Krok w liście | open, done (z autorem), next | hover, focus, dragging, editing, menu-open, saving, error, conflict | Checkbox 44/40 px, menu kroku: edytuj, przenieś wyżej/niżej, otwórz ponownie. Edycja: pole na pełną szerokość, Anuluj + Zapisz |
| HistoryComposer | Nowy wpis | — | empty, filled, saving, error | — |
| HistoryEntry | Wpis historii | owner, agent, skorygowany | default, hover, expanded (pierwotna treść), editing | Akcja „Koryguj” zawsze widoczna (wyciszona) |
| ConflictCompare | Porównanie wersji | — | — | Nowsza wersja (autor, czas) + twoja wersja. Akcje: zachowaj nowszą, zapisz moją, edytuj na bazie nowszej |
| SectionHeader | Nagłówek sekcji z edycją | — | — | Etykieta + ikona edycji (Opis, Plan, Szczegóły i linki, Bieżący stan) |
| ProjectTitle | Nazwa projektu na karcie | view, editing, invalid (pusta nazwa), conflict | — | Ikona „Zmień nazwę projektu” obok tytułu; edycja w miejscu jak inne pola |
| LinkList | Linki projektu | — | view, edit (dodaj/usuń: etykieta + adres) | Wiersz 40 px z ikoną, etykietą i domeną |
| Notice | Komunikat sekcji/ekranu | empty, warn, error | — | Jedna akcja |
| Skeleton | Ładowanie | karta, wiersz, panel | — | Bez migotania przy szybkich odpowiedziach |
| TaskBoard | Tablica zadań (S-006) | trzy kolumny (od 1024 px), jedna z przełącznikiem | loading, empty, no-results, error | Reguły CSS: [tasks.css](design-source/tasks-v1/tasks.css) |
| TaskColumn | Kolumna stanu | planned (z grupami), active, done (z „Pokaż starsze”) | default, empty, drag-over | Tło `surface-2`, w ciemnym motywie `bg`, żeby karty pozostały uniesione. Kropka w kolorze statusu i etykieta |
| TaskCard | Krok jako zadanie | planned, active, done, z odznaką statusu projektu | hover, focus, dragging, menu-open, saving, conflict, error | Nazwa projektu zawsze widoczna. Cała karta nie jest linkiem |
| ColumnTabs | Wybór kolumny poniżej 1024 px | — | selected, unselected, focus | `tablist` z licznikami |
| AddTaskForm | Dodanie zadania | — | default, invalid, saving, save-error | Pola: projekt, zadanie. Ten sam zapis co „Dodaj krok” |
| UndoToast | Potwierdzenie zmiany z „Cofnij” | — | visible, hidden | `role="status"`. Na telefonie nad dolną nawigacją |

## Core Components

### StatusBadge

Purpose:

Jednoznacznie pokazać status projektu.

Usage:

- Karty, wiersze, aktywność, nagłówek karty projektu.

Variants:

- `sm` w listach, `md` w nagłówku, klikalna w nagłówku karty.

States:

- Default, focus i active dla wariantu klikalnego.

Accessibility:

- Etykieta tekstowa zawsze widoczna. Wariant klikalny ma etykietę „Zmień status (…)”.

Responsive Behavior:

- Bez zmian. W wierszu mobilnym przenosi się obok nazwy.

Implementation Constraints:

- Kolory statusów pochodzą z tokenów, nie z wartości wpisanych w komponencie.

### AuthorTag

Purpose:

Odróżnić zapisy właściciela od zapisów agenta (AC-008).

Usage:

- Bieżący stan, wpisy historii, aktywność, karty i wiersze.

Variants:

- Właściciel (neutralna ikona osoby, etykieta „Ty”), agent (ikona iskry, fiolet, opcjonalnie nazwa klienta), compact (tylko znak).

States:

- Brak stanów interaktywnych.

Accessibility:

- Wersja compact ma ukryty tekst dla czytników i podpowiedź `title` („Agent · Codex”, „Ty”). Bez nazwy klienta etykieta to „Agent”.

Responsive Behavior:

- Compact w listach na telefonie.

Implementation Constraints:

- Wymaga autora i opcjonalnej nazwy klienta przy każdej zmianie.

### NextStepPanel

Wycofany z karty projektu w układzie v2 (M-008-TASK-002). Opis poniżej dotyczy wersji sprzed tej zmiany.

Purpose:

Wskazać, co zrobić dalej, i pozwolić to odhaczyć.

Usage:

- Karta projektu (duży) i karta na dashboardzie (kompaktowy, bez akcji).

Variants:

- Z krokiem (akcent), wszystkie kroki wykonane, brak kroków (neutralne tło).

States:

- Saving po kliknięciu „Oznacz jako wykonany”, error przy braku potwierdzenia.

Accessibility:

- Nagłówek sekcji „Następny krok”. Zmiana kroku jest ogłaszana przez region `aria-live="polite"`.

Responsive Behavior:

- Na telefonie pod panelem stanu, na pełną szerokość.

Implementation Constraints:

- Następny krok to pierwszy otwarty krok w ustalonej kolejności (F-003).

### StepItem

Purpose:

Prowadzenie kroków projektu.

Usage:

- Lista kroków na karcie projektu.

Variants:

- Otwarty, wykonany (przekreślony, wyciszony, ze znacznikiem autora), następny (pogrubiony z oznaczeniem).

States:

- Hover i focus-within (widoczny uchwyt), dragging, editing (pole na pełną szerokość wiersza bez numeru, autora i menu; na telefonie przyciski Anuluj i Zapisz pod polem; Enter zapisuje, Esc anuluje), menu-open, saving, error, conflict (komunikat w wierszu).

Accessibility:

- Checkbox z etykietą kroku, obszar 44×44 px (telefon) / 40×40 px (desktop) nienachodzący na uchwyt. Przycisk menu ma `aria-haspopup` i `aria-expanded`. Zmiana kolejności z klawiatury przez menu kroku (`role="menu"`).

Responsive Behavior:

- Na dotyku uchwyt jest zawsze widoczny.

Implementation Constraints:

- Zmiana kolejności nie przenosi stanu wykonania na inny krok (AC-019).

### HistoryEntry

Purpose:

Zachować przebieg pracy i pochodzenie zmian.

Usage:

- Sekcja Historia na karcie projektu.

Variants:

- Właściciel, agent, skorygowany.

States:

- Default, hover, expanded (pierwotna treść przekreślona), editing. Akcja „Koryguj” jest zawsze widoczna.

Accessibility:

- Przycisk „pokaż pierwotną treść” ma `aria-expanded`.

Responsive Behavior:

- Na telefonie akcja korekty jest zawsze widoczna.

Implementation Constraints:

- Korekta zachowuje pierwotną treść. Korekta wpisu nie przelicza innych pól (F-004).

### Notice

Purpose:

Wspólny wzór dla stanów pustych, braku wyników i błędów.

Usage:

- Sekcje dashboardu, lista, karta.

Variants:

- `empty`, `warn`, `error`.

States:

- Brak stanów własnych. Akcja jest zwykłym przyciskiem.

Accessibility:

- `error` ma rolę `alert`.

Responsive Behavior:

- Treść wyśrodkowana, maks. ok. 380 px szerokości tekstu.

Implementation Constraints:

- Treść błędu nie może sugerować utraty danych ani pustego rejestru.

## Interaction Patterns

- **Zapis potwierdzony:** po akcji element przechodzi w stan „zapisywanie”, a nowa wartość jest ostateczna dopiero po potwierdzeniu. Przy błędzie wartość wraca z banerem „Nie zapisano” i akcją „Ponów”.
- **Konflikt:** zapis na starszej wersji pokazuje ConflictCompare w miejscu edycji. Nic nie jest nadpisywane automatycznie.
- **Edycja w miejscu:** stan, opis, plan, szczegóły i linki, treść kroku i wpisy edytuje się w ich panelach (ikona edycji w nagłówku sekcji). Zapis przyciskiem lub skrótem ⌘/Ctrl+Enter, anulowanie klawiszem Esc.
- **Konflikt działania dyskretnego:** zaznaczenie kroku lub zmiana statusu na starym stanie pokazuje komunikat przy elemencie i odświeża go do aktualnego stanu.
- **Filtrowanie:** wyszukiwanie i filtr działają razem. Brak wyników zawsze daje akcję „Wyczyść”.
- **Kopiowanie ID:** jeden klik i krótkie potwierdzenie tekstowe.

## Accessibility Rules

- WCAG 2.2 AA dla kontrastu w obu motywach.
- Pełna nawigacja klawiaturą, widoczny fokus, logiczna kolejność (pas wznowienia przed listami).
- Obszary dotyku ≥44 px na telefonie, ≥40 px na desktopie, bez nakładania się sąsiednich obszarów.
- Pola wpisywane bez własnej ramki pokazują fokus na kontenerze (`focus-within`).
- Status i autor nigdy wyłącznie kolorem.
- `prefers-reduced-motion` i `prefers-color-scheme` respektowane.

## UI Polish Rules

- Koncentryczne promienie w zagnieżdżonych powierzchniach.
- Cienie warstwowe zamiast obramowań dla elewacji.
- Cyfry tabelaryczne w licznikach i czasach.
- `text-wrap: balance` dla nagłówków, `pretty` dla krótkich akapitów.
- Skala 0.96 przy naciśnięciu, bez animacji wejścia na częstych interakcjach.
- Jedna grubość kreski ikon na powierzchni. Ikony w kolorze `currentColor`.

## Optional Library Or Framework Considerations

- Makiety używają React i Tailwind, bo tak działa MagicPath. Nie jest to decyzja o stosie.
- Jeśli architektura wybierze bibliotekę komponentów, musi ona pozwalać na własne tokeny w dwóch motywach, dostępne menu i checkboxy oraz przeciąganie z alternatywą klawiaturową.
- Zestaw ikon: dowolny zestaw konturowy o kreskach 1.5/2 px (np. Lucide jako kandydat). Wybór należy do architektury.

## Assumptions To Validate

- Inter jest akceptowalny jako krój docelowy. Alternatywą jest sam stos systemowy.
- Kontrast tekstu na miękkich tłach statusów w ciemnym motywie spełnia AA. Do sprawdzenia narzędziem przy implementacji.

## Open Design-System Decisions

- Brak blokujących.

## Handoff To Architecture

- Tokeny jako zmienne CSS z wariantem ciemnym przełączanym klasą lub preferencją systemu.
- Ikony w kolorze `currentColor`, bez rastrowych zasobów.
- Font Inter: lokalnie hostowany lub systemowy fallback. Panel działa w sieci lokalnej, więc nie powinien zależeć od zewnętrznego CDN fontów.

## Handoff To Implementation Plan

- Najpierw tokeny, AppShell, StatusBadge, AuthorTag i Notice, bo są współdzielone.
- Stany zapisu, błędu i konfliktu to część zakresu każdego komponentu edycyjnego, nie późniejsze usprawnienie.
- Każda karta zadania UI powinna cytować etykietę VR z [design-brief.md](design-brief.md#visual-review-evidence) i stan z przełącznika „Podgląd stanu”.
