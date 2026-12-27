# Jakość kart projektów po ukończeniu V1

Notatka rozwojowa po rejestracji Project Managera 27.12.2026. Propozycje można wdrażać i sprawdzać niezależnie, wybierając potrzebne elementy dotychczasowego workflow.

## Co pokazała rejestracja

Karta Project Managera zawierała dwa zdania opisu bez informacji o technologiach, dwa zdania planu i siedem ukończonych kroków. Bieżący stan podawał datę zakończenia głównego zakresu i potwierdzał działanie aplikacji na Zimie.

W [definicji create_project](../src/mcp/server.ts#L1136) pole plan prosi o „skrót głównych etapów i ich kolejności”. Agent może więc połączyć kilka kamieni milowych w jednym zdaniu. Na karcie trudno wtedy dopasować fragment planu do konkretnego kroku. Instrukcja opisu wymienia cel, zakres i główne elementy projektu, ale pomija technologie.

## Krótka instrukcja ogólna

Do obecnej procedury rejestracji proponujemy dodać jedną regułę.

> Przed zapisem porównaj kartę z dokumentacją projektu. Przy rejestracji Plan i Kroki zawierają te same kamienie milowe w tej samej kolejności. Później Kroki mogą mieć dodatkowe pozycje właściciela.

Zasady wypełniania poszczególnych pól przenosimy z instrukcji ogólnej do opisów pól. Obecna instrukcja zbliża się do limitu 4096 znaków. Określenie „skrót głównych etapów” usuwamy z instrukcji ogólnej, `create_project` i `update_project_context`, żeby nie przeczyło nowej regule.

## Treść instrukcji przy polach MCP

- **Opis.** Wyjaśnij, kto korzysta z projektu, jaki problem rozwiązuje, jak działa i co obejmuje. Wymień główne funkcje i integracje. Do czasu wydzielenia osobnego pola dodaj akapit „Technologie” na podstawie konfiguracji i kodu.
- **Plan.** Wypisz wyłącznie kamienie milowe z planu implementacji, także ukończone. Zachowaj ich nazwy i kolejność, bez kodów typu `M-001`. Przy każdym dodaj 1–2 zdania o tym, czego dotyczy lub jaki efekt ma przynieść. Pomiń zadania i podzadania techniczne. Jeśli brakuje wiarygodnego źródła, pomiń plan.
- **Kroki.** Dla każdego kamienia milowego z Planu dodaj jeden krok o tej samej nazwie i w tej samej kolejności. Opis zostaw w Planie. Oznacz krok jako wykonany tylko po potwierdzeniu realizacji całego kamienia milowego. Krok, którego nie ma w Planie, jest celowym dodatkiem właściciela. Nie usuwaj go, nie zgłaszaj jako błędu i nie dopisuj do Planu bez polecenia.
- **Bieżący stan.** Przed aktualizacją przeczytaj dotychczasowy stan. Zachowaj jedno zdanie o ukończeniu podstawowej wersji wraz z datą, jeśli jest znana. Dalej opisz aktualne prace, potwierdzone wyniki i blokady.

Każde pole powinno mieć jedną definicję współdzieloną przez narzędzia, które je zapisują. Przy aktualizacji przez update_project_context agent powinien zachować wcześniejsze kamienie milowe i dopisać tylko brakujące kroki. Reguła o ukończeniu V1 powinna trafić również do update_current_state.

## Kontrola przy rejestracji

Instrukcja nie gwarantuje wyniku, dlatego `create_project` sprawdza prowadzony projekt przed otwarciem formularza zgody.

- **Kompletność.** Karta wymaga opisu, planu i kroków. Gdy projekt nie ma wiarygodnego planu, agent podaje powód, a właściciel widzi go w formularzu. Tak samo działa dziś brak historii.
- **Zgodność.** Nazwy kamieni milowych w Planie i lista Kroków są identyczne: ta sama liczba, nazwy i kolejność. Nazwa jest pierwszą linią bloku w Planie, a pusta linia oddziela kolejne kamienie. Przy niezgodności serwer wskazuje różnicę i nie otwiera formularza.

Kontrola dotyczy tylko pierwszej rejestracji.

| Sytuacja | Zachowanie |
| --- | --- |
| Agent rejestruje prowadzony projekt | Serwer sprawdza kompletność oraz pełną zgodność Planu i Kroków |
| Właściciel dodaje lub przestawia krok w panelu | Bez kontroli |
| Agent dopisuje krok na polecenie właściciela | Bez kontroli zgodności, krok widać w formularzu zgody |
| Agent później aktualizuje kartę | Zostawia dodatkowe kroki bez zmian |

Agent dopisuje kroki na końcu listy. Właściciel może przesunąć krok w panelu.

## Karta Project Managera

Nazwy obecnych kroków różnią się od planu implementacji. Pierwszy krok to „Lokalne uruchomienie i próba potwierdzeń w Codexie”, a kamień milowy „Lokalny fundament i próba potwierdzeń w Codexie”. Agent nie zmienia treści istniejących kroków, więc nazwy poprawia właściciel w panelu. Opis i Plan uzupełnia agent po zgodzie w formularzu.

## Przejście do dalszego rozwoju

Po wznowieniu prac proponowany status to „W realizacji”. Datę ukończenia V1 zachowujemy w historii, a krótką informację o tym osiągnięciu także w bieżącym stanie. Przykład dla Project Managera po rozpoczęciu prac rozwojowych:

> Główny zakres V1 ukończono 27.12.2026. Aplikacja działa na Zimie.
>
> Obecnie doprecyzowujemy, jak agenci mają uzupełniać karty projektów przez MCP.

Jeśli informacja ma być widoczna na liście także po wstrzymaniu prac, warto rozważyć osobne oznaczenie „V1 ukończona”.

## Jak sprawdzić efekt

1. W środowisku testowym przygotować projekt z udokumentowanym stosem technologicznym i planem z siedmioma kamieniami milowymi i zadaniami technicznymi. Przekazać agentowi wyłącznie polecenie „Dodaj ten projekt do bazy”.
2. Porównać opis z kodem i konfiguracją. Sprawdzić, czy Plan i Kroki zawierają dokładnie siedem kamieni milowych o identycznych nazwach i kolejności zgodnej ze źródłem. Każda pozycja w Planie powinna mieć 1–2 zdania opisu. W Krokach sprawdzić stan wykonania. Oba pola powinny pomijać zadania techniczne.
3. Dodać ósmy kamień milowy do planu źródłowego i zlecić aktualizację karty. Sprawdzić, czy w Planie pojawiła się jedna nowa pozycja z opisem, a w Krokach jeden odpowiadający jej krok. Zweryfikować zachowanie siedmiu wcześniejszych pozycji.
4. Dodać w panelu krok spoza Planu, pomiędzy istniejącymi. Zlecić aktualizację karty i sprawdzić, czy krok pozostał na swoim miejscu, a Plan się nie zmienił.
5. Zlecić zwykłą aktualizację postępu bez przypominania o V1. Odczytać tę samą kartę i sprawdzić, czy zachowała datę ukończenia V1 oraz pokazuje nowe prace.

Zakres pierwszego zadania opisuje [specyfikacja M-008-TASK-001](tasks/M-008-card-quality/M-008-TASK-001-card-content.md). Osobne pole technologii jest kolejnym zadaniem.

Jeżeli agenci nadal będą pomijać istotne informacje, rozważyć osobną instrukcję pobieraną przy rejestracji. Wyniki porównać z [wcześniejszymi uwagami do rejestracji](mcp-registration-improvements.md).
