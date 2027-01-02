---
artifact: change-proposal
version: 1
status: approved
stage: design
milestone: M-009
created: 2026-12-31
updated: 2026-12-31
sources:
  - docs/project/functional-spec.md
  - docs/project/design-system.md
  - docs/project/design-source/tasks-v1/index.html
related:
  - docs/project/implementation-plan.md
  - docs/tasks/M-008-card-quality/M-008-TASK-003-dashboard-list-layout.md
---

# M-009 - Zadania: tablica kroków ze wszystkich projektów

Właściciel zatwierdził całość 2026-12-31. Specyfikację funkcjonalną, architekturę i plan wdrożenia uzupełnia Codex.

## Cel

Właściciel widzi w jednym miejscu, co jest zaplanowane, co trwa i co zostało zakończone we wszystkich projektach. Może też zmienić stan zadania bez otwierania karty.

## Zasada

Zadanie i krok to ten sam zapis. Karta projektu pokazuje go jako krok, a tablica jako zadanie. Nie ma kopiowania ani synchronizacji, a istniejące kroki pojawią się na tablicy od razu po wdrożeniu.

| Kolumna | Znaczenie | Na karcie projektu |
| --- | --- | --- |
| Planowane | Krok otwarty, nierozpoczęty | Otwarty, jak dziś |
| W realizacji | Krok otwarty i rozpoczęty (nowa informacja) | Otwarty, jak dziś |
| Zakończone | Krok wykonany | Wykonany, jak dziś |

Rejestracja projektu działa jak dotąd: agent tworzy plan i kroki na podstawie planu implementacji. Każdy krok, także dodany później ręcznie lub przez agenta, jest od razu zadaniem. Otwarty trafia do Planowanych, a wykonany do Zakończonych. Sam tekst w polu Plan nie tworzy zadania.

Po wdrożeniu kolumna „W realizacji” będzie pusta, bo dziś nikt nie zapisuje rozpoczęcia kroku.

## Zachowanie

- **Karta, dashboard i lista projektów** nie zmieniają wyglądu. „Następny krok” to nadal pierwszy otwarty krok, także gdy rozpoczęto późniejszy.
- **Zmiana stanu:** przycisk „Rozpocznij” lub „Zakończ”, menu zadania albo przeciągnięcie do innej kolumny (od 1024 px). Można przejść między dowolnymi kolumnami. Po zmianie jest „Cofnij”.
- **Karta a tablica:** zaznaczenie kroku na karcie przenosi zadanie do Zakończonych. Ponowne otwarcie kroku na karcie przenosi je do Planowanych.
- **Status projektu** nie zmienia się przy rozpoczęciu ani zakończeniu zadania. Nadal ustala go właściciel.
- **Zakres:** domyślnie zadania projektów planowanych i w realizacji. Można wybrać wszystkie projekty albo jeden. Zadanie projektu wstrzymanego lub zakończonego ma odznakę statusu projektu.
- **Kolejność w Planowanych:** najpierw po jednym następnym zadaniu z każdego projektu, potem dalsze. Projekty od ostatnio zmienionego, zadania w kolejności kroków. Przeciąganie zmienia tylko stan, a kolejność ustala się na karcie.
- **Kolejność w pozostałych:** od najnowszej zmiany. Zakończone pokazują 10 pozycji i „Pokaż starsze”.
- **Dodaj zadanie:** wybór projektu i treść. Zadanie trafia na koniec listy kroków projektu.
- **Konflikt i błąd zapisu:** komunikat przy zadaniu. Tablica pokazuje stan potwierdzony przez serwer.

## Widok (S-006)

| Makieta | Link |
| --- | --- |
| Desktop | https://designs.magicpath.ai/v1/crisp-room-8167 |
| Telefon | https://designs.magicpath.ai/v1/fine-tower-4652 |

- Stany wybiera „Podgląd stanu” albo adres `?embed=true#stan=<stan>`, a ciemny motyw `&motyw=dark`. Wartości: `typowy`, `start`, `wszystkie`, `menu`, `dodawanie`, `przeniesiono`, `konflikt`, `blad-zapisu`, `brak-wynikow`, `pusty`, `ladowanie`, `blad`.
- Kod: [tasks-v1](design-source/tasks-v1/index.html), nowe reguły w [tasks.css](design-source/tasks-v1/tasks.css). Dane są przykładowe. Makieta pokazuje 5 zakończonych zamiast 10, żeby było widać „Pokaż starsze”.
- Trzecia pozycja nawigacji: „Zadania”. Od 1024 px trzy kolumny, poniżej jedna kolumna wybierana przełącznikiem.
- Widok używa istniejących tokenów i komponentów. Nowe są kolumna, karta zadania, przełącznik kolumn i komunikat z „Cofnij”.
- Sprawdzono lokalnie 12 stanów na sześciu szerokościach (320–1440 px): bez poziomego przewijania, uciętych kart i zbyt małych przycisków. Nie było zewnętrznego przeglądu ani testu czytnikiem ekranu.

## Zalecenia techniczne

Do potwierdzenia przez Codexa na etapie architektury.

- **Baza:** tylko dodać do `project_step` kolumny z czasem i autorem rozpoczęcia (`started_at`, `started_by`, typ i nazwa). „W realizacji” oznacza `state = 'open'` z wypełnionym `started_at`. Nowa wartość `state` wymagałaby przebudowy tabeli z ograniczeniem CHECK, a poprzednia wersja aplikacji nie odczytałaby takich wierszy.
- **Powrót do poprzedniej wersji:** starsza wersja pominie nowe kolumny. Jeśli zakończy i ponownie otworzy krok, zostanie w nim stary czas rozpoczęcia. Próba powrotu ma objąć ten przypadek.
- **Zapis:** rozszerzyć istniejące polecenie zmiany stanu o rozpoczęcie, z tą samą kontrolą wersji i powtórzeń. Przejście Zakończone → W realizacji to jeden zapis.
- **Wersja kroku:** rozpoczęcie ją podnosi. Agent, który odczytał kartę wcześniej, dostanie konflikt przy oznaczaniu wykonania i musi ją odświeżyć.
- **Odczyt:** jeden nowy, chroniony sesją adres z zadaniami wszystkich projektów, zamiast pobierania każdej karty osobno.
- **Starsze zapisy:** zapamiętane wyniki poleceń nie mają nowych pól. Ich brak oznacza „nie rozpoczęto”.
- **Ostatnia aktywność:** osobny opis „Rozpoczęto krok”. Bez tego zmiana wyglądałaby jak edycja treści.

## Zadania

Numer migracji to 015, jeśli wcześniej nie pojawi się inna. Każde zadanie można wdrożyć osobno.

| Zadanie | Zakres | Zależy od |
| --- | --- | --- |
| M-009-TASK-001 — Stan „W realizacji” | Migracja, polecenie zmiany stanu, odczyt zadań, dziennik zmian i ostatnia aktywność. Bez nowego ekranu | Odbiór M-008-TASK-002 |
| M-009-TASK-002 — Widok Zadania | Nawigacja, tablica, filtr, wyszukiwanie, przenoszenie, „Cofnij”, wszystkie stany z makiety | TASK-001 i M-008-TASK-003 (wspólny `app.css`) |
| M-009-TASK-003 — Rozpoczynanie zadań przez agentów | Narzędzie MCP do rozpoczęcia kroku na zasadach `complete_project_step`, rozpoczęcie widoczne w odczycie karty, instrukcja serwera | TASK-001 |
| M-009-TASK-004 — Dodawanie zadania z tablicy | Formularz korzystający z istniejącego dodawania kroku | TASK-002 |

TASK-003 warto zrobić zaraz po TASK-002. Większość pracy wykonują agenci, więc bez niego kolumna „W realizacji” zależałaby od ręcznego klikania.

## Kryteria odbioru

- T-1: po migracji liczba, treść, kolejność, autorzy i wersje kroków są takie same. Otwarte są w Planowanych, wykonane w Zakończonych.
- T-2: rozpoczęcie kroku nie zmienia karty, licznika postępu, następnego kroku ani statusu projektu.
- T-3: zmiana z karty jest widoczna na tablicy i odwrotnie po odświeżeniu.
- T-4: zapis na starej wersji nic nie zmienia i pokazuje komunikat oraz aktualny stan. Ponowione żądanie nie tworzy drugiej zmiany.
- T-5: „Cofnij” przywraca poprzednią kolumnę. Jeśli ktoś zmienił zadanie w międzyczasie, pokazuje konflikt.
- T-6: każde zadanie pokazuje nazwę projektu i prowadzi do jego karty.
- T-7: wszystkie przejścia działają z klawiatury i na telefonie bez przeciągania. Zmiana jest ogłaszana czytnikowi.
- T-8: tablica odpowiada makietom na 390, 768, 1024 i 1440 px w obu motywach.
- T-9: agent w projekcie planowanym lub w realizacji rozpoczyna krok bez formularza. W pozostałych potrzebny jest formularz.
- T-10: próba powrotu na kopii bazy z Zimy przechodzi przed wdrożeniem.

## Poza pierwszą wersją

- Zadania bez projektu, terminy, priorytety, etykiety i przypisywanie osób.
- Własna kolejność zadań między projektami.
- Opis zadania i komentarze. Ustalenia trafiają do historii projektu.
- Na później najbardziej przydatne byłoby oznaczenie „Zablokowane” z krótkim powodem, bo pokazałoby, co czeka na decyzję właściciela.

## Dalsze kroki

1. Gotowe: Claude Code uzupełnił dokumenty projektowe o ekran S-006, komponenty i VR-016–VR-017.
2. Codex aktualizuje specyfikację funkcjonalną (F-003: trzy stany zadania i nowy widok), architekturę oraz plan wdrożenia o M-009.
3. Powstają specyfikacje zadań. Implementacja zaczyna się po odbiorze M-008-TASK-002.
