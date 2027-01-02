---
artifact: design-brief
version: 1
status: approved-for-architecture
stage: design
created: 2026-12-10
updated: 2026-12-31
sources:
  - Rozmowa z właścicielem projektu w sesji Claude Code, 2026-12-10
  - https://www.magicpath.ai/files/481890422722015232
  - https://linear.app/docs/projects
  - https://linear.app/docs/initiative-and-project-updates
  - https://basecamp.com/features
related:
  - docs/project/brief.md
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
  - docs/project/design-system.md
  - docs/project/asset-manifest.md
---

# Design Brief: Project Manager

## Design Summary

Project Manager to spokojny, narzędziowy panel do wznawiania pracy. Każdy widok zaczyna się od tego, co jest teraz i co zrobić dalej. Dashboard zestawia karty projektów w realizacji z kolumną ostatniej aktywności. Lista daje szybkie wyszukiwanie i filtr statusu. Karta projektu na samej górze pokazuje bieżący stan i następny krok, a niżej kroki, historię i szczegóły. Zapisy agenta są wyraźnie odróżnione od zapisów właściciela.

## Design Working Mode

Tryb **Full visual design**, wybrany przez właściciela 2026-12-10. Makiety powstały w MagicPath (konto prywatne właściciela) jako interaktywne komponenty: trzy ekrany w wersji desktop i mobile, z przełącznikiem stanów do przeglądu. Mobbin był podłączony, ale wymaga płatnego planu. Właściciel wybrał zamiast niego publiczne strony produktów jako źródło referencji.

## Experience Principles

- **Najpierw wznowienie.** Bieżący stan i następny krok są zawsze nad zakładkami, listami i historią.
- **Pochodzenie zapisu jest widoczne.** Bieżący stan, wykonane kroki i wpisy pokazują autora (Ty albo Agent z nazwą klienta). Stan i wpisy pokazują też czas zmiany.
- **Błąd nie wygląda jak pusto.** Brak danych, brak wyników i błąd odczytu mają osobne, jednoznaczne komunikaty.
- **Mało ceremonii.** Projekt powstaje z samej nazwy. Plan, kroki i szczegóły są opcjonalne i dodawane w miejscu ich wyświetlania.
- **Spokojna gęstość.** Kilka aktywnych projektów naraz, czytelne bez przewijania. Bez dekoracji, które nie niosą informacji.

## Audience And Use Context

Jeden właściciel prowadzący kilka projektów równolegle, często po przerwie lub zaraz przed sesją z agentem. Typowe użycie to krótkie wejście: sprawdzić stan, przeczytać ostatni wpis agenta, oznaczyć krok, wyjść. Panel jest otwierany na Macu, a po wdrożeniu także z innych urządzeń w sieci lokalnej, w tym z telefonu.

## Platform And Viewport Assumptions

- Przeglądarka desktopowa jako widok główny, projektowany dla szerokości 1280–1440 px. Treść ma maksymalnie ok. 1150 px szerokości.
- Telefon (390 px) jako pełnoprawny widok do przeglądu i drobnych zmian: górny pasek, dolna nawigacja z dwiema zakładkami, jedna kolumna.
- Punkt przełamania układu nawigacji: ok. 768 px. Kolumna aktywności na dashboardzie pojawia się obok kart od ok. 1280 px, a poniżej trafia pod karty.
- Wejście: mysz i klawiatura na desktopie, dotyk na telefonie.

## Visual Direction

### Personality

Rzeczowy notatnik projektowy: ciepła, jasna baza i jeden chłodny akcent. Bliżej Basecampa (czytelny tekst, spokojne karty) niż gęstego narzędzia deweloperskiego, ale z precyzją Linear w metadanych (ID, statusy, autorzy).

### Typography

Inter z systemowym fallbackiem. Tytuł ekranu 24 px półgruby, nagłówki sekcji 14 px półgrube, etykiety paneli (Bieżący stan, Następny krok) 11–12 px wersalikami ze zwiększonym odstępem. Treść 14–15 px z wysokością linii ok. 1.6. Liczby (postęp, czasy) z cyframi tabelarycznymi. Nagłówki zawijane z `balance`, akapity z `pretty`.

### Color

Ciepła neutralna baza z białymi powierzchniami kart. Jeden akcent (niebiesko-fioletowy) dla akcji głównych i następnego kroku, z osobnym kolorem tekstu na akcencie (biały w jasnym, ciemny w ciemnym motywie). Fiolet zarezerwowany dla agenta. Statusy mają stałe kolory semantyczne: Planowany – niebieski, W realizacji – zielony, Wstrzymany – bursztynowy, Zakończony – szary. Status zawsze ma też etykietę tekstową. Ciemny motyw używa tych samych ról z obniżoną jasnością powierzchni.

### Spacing, Density, And Layout Rhythm

Średnia gęstość: karty z wewnętrznym odstępem 20 px, odstępy między sekcjami 32 px, wiersze listy ok. 56 px. Dashboard ma dwie kolumny kart plus kolumnę aktywności, lista to zwarte wiersze, a karta projektu ma szeroką kolumnę roboczą i węższą kolumnę kontekstu.

### Imagery, Iconography, And Surfaces

Bez zdjęć i ilustracji. Jeden zestaw ikon konturowych o grubości kreski 1.5 px; w aktywnej nawigacji 2 px. Powierzchnie uniesione warstwowym cieniem zamiast obramowań. Obramowania są tylko strukturalne, np. separatory wierszy. Promienie: karty 14 px, przyciski i pola 10 px, odznaki w pełni zaokrąglone.

### Motion And Feedback

Ruch ograniczony do krótkich przejść koloru i cienia (≤150 ms, ease-out) oraz skali 0.96 przy naciśnięciu przycisków. Bez animacji wejścia na częstych interakcjach. Każda zmiana stanu ma też sygnał statyczny: kolor, ikonę lub etykietę. Zapis potwierdzony pokazuje wynik dopiero po odpowiedzi usługi.

## UX Structure

Trzy miejsca w nawigacji głównej: Dashboard, Wszystkie projekty i Zadania (od M-009). Karta projektu jest widokiem szczegółowym otwieranym z każdego z nich, z powrotem do widoku, z którego ją otwarto. Dodawanie projektu odbywa się na liście, w rozwijanym formularzu. Przed panelem właściciel widzi osobny ekran logowania z jednym polem hasła. Szczegóły w [screen-spec.md](screen-spec.md).

## References And Inspiration

- [Basecamp – ekran główny](https://basecamp.com/features). Przejmujemy: siatkę kart projektów obok kolumny „najnowszej aktywności”. Unikamy: kart zespołów i ludzi, które w V1 nie istnieją.
- [Linear – strona projektu](https://linear.app/docs/projects). Przejmujemy: nagłówek z nazwą, statusem i paskiem metadanych oraz linki jako „chipy”. Unikamy: wielu właściwości (lead, priorytet, etykiety, cele), które w V1 są zbędne.
- [Linear – aktualizacje projektu](https://linear.app/docs/initiative-and-project-updates). Przejmujemy: wpis z autorem i czasem. Unikamy: typów wpisów, bo V1 ich nie wymaga. Unikamy też wskaźnika „health” – w V1 stan opisuje tekst.
- Wszystkie referencje są inspiracją, nie wzorcem do odtworzenia.

## Accessibility And Inclusive Design

- Kontrast tekstu co najmniej WCAG AA w obu motywach (wartości tokenów sprawdzone obliczeniowo: wszystkie pary tekst–tło ≥5.2:1). Kolor statusu nigdy nie jest jedynym nośnikiem informacji.
- Pełna obsługa klawiaturą, widoczny pierścień fokusu w kolorze akcentu.
- Obszary klikalne co najmniej 40×40 px na desktopie i 44×44 px na telefonie. Checkbox kroku ma przycisk 44×44 px na telefonie i 40×40 px na desktopie, z polem 20 px w środku. Odstępowe linki w tekście (np. „Skorygowano”, „Wszystkie projekty”) mają ten sam minimalny obszar. Uchwyt przeciągania jest osobnym, nienachodzącym obszarem.
- Komunikaty błędów z rolą `alert`. Pola formularzy mają etykiety i komunikat walidacji przy polu.
- Ciemny motyw zgodny z ustawieniem systemu, z ręcznym przełącznikiem. Ograniczony ruch respektuje `prefers-reduced-motion`.
- Język interfejsu: polski. Daty i czasy względne w formie polskiej.

## Design Tooling And Deliverables

- MagicPath, projekt „Project Manager – UI”: https://www.magicpath.ai/files/481890422722015232 (konto prywatne właściciela). Właściciel przegląda canvas w zwykłej przeglądarce.
- Kod źródłowy makiet (React + Tailwind w środowisku MagicPath) jest skopiowany do [design-source/](design-source/) jako materiał referencyjny. Nie jest kodem produkcyjnym i nie przesądza o stosie.
- Mobbin: niedostępny bez płatnego planu. Figma, Adobe i Canva nie są potrzebne w V1.

## Visual Review Evidence

Każdy komponent ma u góry przerywaną ramkę „Podgląd stanu”. Służy ona wyłącznie do przeglądu i nie jest częścią produktu.

| ID | Widok i stan | Link |
| --- | --- | --- |
| VR-001 | S-001 Dashboard, desktop, typowy (także: brak projektów w realizacji, pusty rejestr, błąd odczytu) | https://designs.magicpath.ai/v1/clearly-house-4998 |
| VR-002 | S-001 Dashboard, mobile, te same stany | https://designs.magicpath.ai/v1/fine-castle-4582 |
| VR-003 | S-002 Wszystkie projekty, desktop, typowy (także: dodawanie projektu, brak wyników, pusty rejestr, błąd odczytu) | https://designs.magicpath.ai/v1/smartly-evening-3311 |
| VR-004 | S-002 Wszystkie projekty, mobile, te same stany | https://designs.magicpath.ai/v1/sunny-peak-3815 |
| VR-005 | S-003 Karta projektu, desktop, typowy (także: nowy projekt – sama nazwa, wszystkie kroki wykonane, konflikt zapisu, błąd zapisu; menu kroku przez „…”) | https://designs.magicpath.ai/v1/steadily-storm-1138 |
| VR-006 | S-003 Karta projektu, mobile, te same stany | https://designs.magicpath.ai/v1/happily-sky-2775 |
| VR-007 | Ciemny motyw – przełącznik w każdym komponencie (ikona księżyca/słońca) | jak wyżej |
| VR-008 | S-005 Logowanie, desktop 1440 px, początkowy (także: fokus pola, fokus przycisku, logowanie w toku, błędne hasło, aplikacja niedostępna) | https://designs.magicpath.ai/v1/fresh-meadow-9966 |
| VR-009 | S-005 Logowanie, mobile 390 px, te same stany | https://designs.magicpath.ai/v1/glad-room-2552 |
| VR-010 | S-003 Karta projektu, układ v2, desktop (także: krótki opis, wszystkie kroki wykonane, nowy projekt, ładowanie, edycja, konflikt i błąd zapisu opisu oraz technologii) | https://designs.magicpath.ai/v1/luckily-second-5978 |
| VR-011 | S-003 Karta projektu, układ v2, mobile, te same stany | https://designs.magicpath.ai/v1/eagerly-path-5737 |
| VR-012 | S-001 Dashboard v2, desktop, typowy (także: wszystkie statusy, nic w realizacji, pusty rejestr) | https://designs.magicpath.ai/v1/cozily-dusk-5923 |
| VR-013 | S-001 Dashboard v2, mobile, te same stany | https://designs.magicpath.ai/v1/keen-creek-8657 |
| VR-014 | S-002 Wszystkie projekty v2, desktop, te same stany | https://designs.magicpath.ai/v1/steadily-pool-5660 |
| VR-015 | S-002 Wszystkie projekty v2, mobile, te same stany | https://designs.magicpath.ai/v1/serene-hour-9501 |
| VR-016 | S-006 Zadania, desktop, typowy (także: pierwsze otwarcie, wszystkie projekty, menu, dodawanie, po przeniesieniu, konflikt, błąd zapisu, brak wyników, brak zadań, ładowanie, błąd odczytu) | https://designs.magicpath.ai/v1/crisp-room-8167 |
| VR-017 | S-006 Zadania, mobile, te same stany | https://designs.magicpath.ai/v1/fine-tower-4652 |

Przy cytowaniu stanu używaj formy `VR-005 / Konflikt zapisu`.

Właściciel zatwierdził VR-008 i VR-009 2026-12-13. Ich stany można otworzyć bezpośrednio, dopisując do linku `?embed=true#stan=<stan>`, a dla ciemnego motywu także `&motyw=dark`. Wartości: `initial`, `focus-field`, `focus-button`, `loading`, `wrong`, `unavailable`. Przykład: [VR-008 / Błędne hasło, ciemny](https://designs.magicpath.ai/v1/fresh-meadow-9966?embed=true#stan=wrong&motyw=dark).

Właściciel zatwierdził VR-010 i VR-011 2026-12-27, z uwagą o numerach przed nazwami pozycji Planu (uwzględniona). Zastępują VR-005 i VR-006 w układzie karty. Zmiana nazwy, menu statusu, menu kroku i edycja historii działają jak w VR-005 i VR-006. Kod makiety: [design-source/card-v2/index.html](design-source/card-v2/index.html). Stany otwiera `?embed=true#stan=<stan>`, a ciemny motyw `&motyw=dark`. Wartości: `typowy`, `krotki`, `wykonane`, `nowy`, `ladowanie`, `edycja-opisu`, `konflikt-opisu`, `blad-opisu`, `edycja-tech`, `konflikt-tech`, `blad-tech`. Obowiązują kolorowe logotypy.

Właściciel zatwierdził VR-012–VR-015 2026-12-31, razem z dwiema zmianami wcześniejszych ustaleń: projekty na obu ekranach są ułożone według ostatniej zmiany, a karty w sekcji W realizacji nie mają odznaki statusu. Makiety powstały po przeglądzie działającego panelu na prawdziwych kartach, bez zewnętrznego przeglądu. Zastępują VR-001–VR-004 w układzie obu ekranów. Ładowanie, błąd odczytu, brak wyników i formularz dodawania pozostają według VR-001–VR-004 i działającego panelu. Kod makiety: [design-source/lists-v2/index.html](design-source/lists-v2/index.html). Stany otwiera `?embed=true#stan=<stan>`, a ciemny motyw `&motyw=dark`. Wartości: `typowy`, `wszystkie`, `bez-aktywnych`, `pusty`.

Właściciel zatwierdził VR-016 i VR-017 2026-12-31 razem z [planem M-009](tasks-board-plan.md), bez zewnętrznego przeglądu. Dane w makietach są przykładowe, a Zakończone pokazują 5 pozycji zamiast docelowych 10. Kod: [design-source/tasks-v1/index.html](design-source/tasks-v1/index.html). Stany otwiera `?embed=true#stan=<stan>`, a ciemny motyw `&motyw=dark`. Wartości: `typowy`, `start`, `wszystkie`, `menu`, `dodawanie`, `przeniesiono`, `konflikt`, `blad-zapisu`, `brak-wynikow`, `pusty`, `ladowanie`, `blad`.

## Assumptions To Validate

- Dwie kolumny kart w sekcji W realizacji wystarczają dla typowej liczby aktywnych projektów (3–6). Sprawdzone 2026-12-27 na pięciu prawdziwych kartach. Przy 768–1023 px karty są w jednej kolumnie, bo dwie łamały nazwy nawet na sześć linii.
- Wersaliki etykiet „Bieżący stan” i „Następny krok” wystarczająco odróżniają te panele od historii. Do sprawdzenia przy przeglądzie makiet.

## Open Design Decisions

- Brak. Właściciel zatwierdził kierunek wizualny i końcowe makiety 2026-12-10, a ekran logowania S-005 (VR-008, VR-009) 2026-12-13. Karta v2 (VR-010, VR-011) jest zatwierdzona 2026-12-27, a dashboard i lista v2 (VR-012–VR-015) oraz Zadania (VR-016, VR-017) 2026-12-31.

## Handoff To Screen Spec

Utrzymać kolejność: wznowienie (stan, następny krok), praca (kroki, historia), kontekst (opis, plan, linki). Każdy ekran ma osobne stany pusty, brak wyników i błąd. Autor i czas są widoczne przy każdej zmianie.

## Handoff To Design System

Tokeny kolorów jako role semantyczne (powierzchnie, tekst, akcent, agent, statusy, błąd) z wartościami dla obu motywów. Komponenty: powłoka aplikacji, odznaka statusu, znacznik autora, karta projektu, wiersz listy, panel stanu, panel następnego kroku, lista kroków z menu kroku, wpis historii, porównanie konfliktu, komunikaty.

## Handoff To Architecture

- Panel musi otrzymywać autora (właściciel/agent, opcjonalnie nazwa klienta) i czas dla bieżącego stanu, oznaczenia kroku jako wykonanego i wpisów.
- Widok konfliktu wymaga dostępu jednocześnie do nowszej wartości i zachowanej próby edycji.
- Korekta wpisu wymaga przechowywania treści pierwotnej, żeby dało się ją pokazać.
- Ciemny motyw i responsywność muszą działać bez osobnej aplikacji mobilnej.
- Czasy względne liczone w strefie czasowej właściciela.
- „Szczegóły i linki” to wolny tekst i lista linków (etykieta + adres), decyzja właściciela z 2026-12-10.
