# Samodzielne zapisy agentów bez wiązania katalogów: uwagi do poprawy

Data: 2026-12-26, uzupełniono 2026-12-27. Dotyczy: M-005. Odbiorca: Codex (specyfikacja, architektura, zadanie).

Status: decyzje właściciela i materiał do zadań M-005-TASK-008–010. Kontrakt [M-005-TASK-008](tasks/M-005-agent-integration/M-005-TASK-008-project-change-log.md) obejmuje sekcję 4.4. Sekcje 4.1 i 4.3 w zakresie zapisu realizuje [M-005-TASK-010](tasks/M-005-agent-integration/M-005-TASK-010-direct-writes.md), zaimplementowane lokalnie i jeszcze niewdrożone. Sekcja 2 opisuje stan sprzed tych zadań. Zawiera decyzje właściciela o docelowym działaniu oraz błąd znaleziony przy aktualizacji podłączenia Claude Code do wersji `220fff3`.

## 1. Decyzje właściciela

Z 2026-12-26:

1. Agent ma docelowo dopisywać postęp samodzielnie, bez zatwierdzania każdego wpisu w formularzu.
2. Nie może to wymagać dodatkowych czynności w terminalu ani wiązania katalogów.

Z 2026-12-27:

3. Samodzielny zapis działa od razu dla każdego aktywnego tokenu klienta. Nie wymaga włączania zgody w panelu.
4. Grupa wpisów historii (`append_history_entries`) też zapisuje się bez formularza.
5. Wiązanie katalogów zostaje jako opcja i nie wpływa na główną ścieżkę zapisu.
6. ID karty trafia do pliku w katalogu projektu przy dodaniu projektu do rejestru albo przy połączeniu go z istniejącą kartą. Plik podlega Git, więc zmianę ID widać w historii repozytorium.
7. Właściwy projekt potwierdzają ID, nazwa karty i, jeśli istnieje, link do repozytorium. Brak repozytorium nie blokuje zapisu.
8. Zamiast kopii poprzedniego stanu powstaje log zmian: kto, co i z czego na co zmienił. Dodanie zapisuje pełne dane, a aktualizacja tylko zmienione dane, w stanie przed i po.
9. Plik w projekcie zawiera ID, nazwę karty i link do jej strony w panelu.
10. Gdy ID i link się zgadzają, a nazwa jest inna, jest to sygnał do zaktualizowania nazwy w pliku. Sama zmiana nazwy karty jest odnotowana w logu.
11. Na razie powstaje tylko mechanizm zapisu logu. Odczyt i podgląd będą kolejnym krokiem, razem z planowanymi poprawkami wizualnymi panelu.

Zastępuje to punkt 4 decyzji z [uwag o rejestracji](mcp-registration-improvements.md#1-decyzje-właściciela), według którego mechanizm powiązania zostaje bez zmian. Do czasu wdrożenia zapisy przez formularz są akceptowane.

## 2. Stan obecny

- Samodzielny zapis wymaga powiązania katalogu: rejestracji urządzenia, `request-bind`, zatwierdzenia w konsoli Zimy, `complete`, a potem podpisu `attest` przy każdym zapisie.
- Bez powiązania każdy zapis, także zwykły wpis postępu, otwiera formularz.
- Codex ma na Macu zarejestrowane urządzenie, ale żadnego powiązanego katalogu. Jego zapisy idą przez formularz.
- W lokalnym stanie Claude Code są dwa powiązania, oba z 2026-12-23: testowe `pm-mcp-test` i `python-adk-learning`. Oba są teraz nieważne z powodu błędu z sekcji 3.
- Mechanizm pliku z ID już istnieje: `.project-manager.json` z polami `format` i `projectId` ([local-state.ts](../src/mcp/local-state.ts)). Zapisuje go jednak tylko lokalny helper po zakończonym powiązaniu. Samo `create_project` go nie tworzy.
- Baza przechowuje wersję, autora i czas ostatniej zmiany pola (`project_field_version`), ale nie jego poprzednią treść. Wcześniejsze wersje treści mają tylko korekty wpisów historii.

## 3. Błąd: powiązanie traci ważność po zmianie numeru woluminu

**Objaw.** `pm-device status` zwraca `copy_or_moved` dla katalogów, których nikt nie przeniósł. Helper `2c69b7f` daje ten sam wynik, więc nie jest to regresja z `220fff3`.

**Przyczyna.** `directoryIdentity` w [directory-identity.ts](../src/mcp/directory-identity.ts) liczy skrót z ID urządzenia, ścieżki oraz `st_dev:st_ino`. Numer `st_dev` nie jest w macOS trwały.

**Dowód.** Dla obu katalogów zapisany skrót odtwarza się dokładnie przy `st_dev` = 16777232 i obecnym numerze i-węzła. Dziś `st_dev` wynosi 16777230. Od utworzenia powiązań Mac był uruchamiany ponownie 25 i 26 grudnia. Związek zmiany z restartem jest bardzo prawdopodobny, ale nie był odtwarzany osobną próbą.

**Skutek.** Tryb `bound` przestaje działać bez udziału właściciela. Ponowne powiązanie pomaga tylko do następnej zmiany numeru.

**Poprawka nie blokuje głównej ścieżki.** Samodzielny zapis nie będzie zależał od powiązania. Błąd nadal dotyczy opcjonalnego trybu `bound`. Jego naprawa wymaga trwałego identyfikatora, np. UUID woluminu, i przejścia z istniejących powiązań. Może być osobnym, późniejszym zadaniem.

## 4. Propozycja docelowego rozwiązania

Propozycja realizuje decyzje z sekcji 1. Szczegóły techniczne ocenia Codex.

### 4.1. Zapis i formularz

1. **Tryb `direct`, domyślny.** Serwer sprawdza token, ID i nazwę projektu, status, wersję i klucz ponowienia. `get_write_challenge` i `attest` nie są potrzebne. `bound` zostaje jako opcja, a `propose` pozwala nadal poprosić o formularz.
2. **Bez formularza**, w projektach planowanych i w realizacji: wpis postępu, grupa wpisów, bieżący stan, wykonanie kroku, dodanie linku.
3. **Formularz zostaje** przy tworzeniu karty, zmianie statusu, zmianie opisu i planu, zmianie lub usunięciu linku oraz przy każdym zapisie w projekcie wstrzymanym lub zakończonym.
4. **Odcięcie dostępu** następuje przez unieważnienie tokenu, tak jak dziś.

### 4.2. Plik z ID projektu

1. Plikiem pozostaje `.project-manager.json` w głównym katalogu projektu. Nowy `format` 2 zawiera `projectId`, `projectName` i `projectUrl`, bez tokenu i innych sekretów:

   ```json
   {
     "format": 2,
     "projectId": "<ID karty>",
     "projectName": "<nazwa karty>",
     "projectUrl": "https://<adres panelu>/projects/<ID karty>"
   }
   ```

2. Zapisuje go agent własnymi narzędziami, po otrzymaniu ID z `create_project` albo po ustaleniu istniejącej karty. Serwer MCP na Zimie nie ma dostępu do katalogu na Macu. Instrukcja serwera musi więc nakazywać ten krok, także bez wiązania.
3. Agent nie nadpisuje po cichu pliku z innym ID. Pokazuje różnicę i pyta właściciela. Gdy właściciel wyraźnie zleca rejestrację kopii jako nowego projektu, agent po zatwierdzeniu i utworzeniu nowej karty zastępuje w kopii ID, nazwę i link danymi nowej karty. Do czasu aktualizacji pliku wstrzymuje zapisy postępu z kopii.
4. Nieudany zapis pliku nie cofa utworzenia karty. Agent podaje jej ID i ponawia sam zapis pliku.
5. Plik ma trafić do Git. Agent nie dodaje go do `.gitignore` i informuje o nowym pliku, a commit wykonuje według zasad danego projektu.
6. `create_project` i odczyt karty zwracają gotowy `projectUrl`. Dziś MCP go nie podaje, a agent nie powinien go składać sam. Panel ma już trasę `/projects/<ID>`, a adres publiczny serwera jest w `PM_PUBLIC_ORIGIN`.
7. Obecny helper przyjmuje tylko `format` 1 z dwoma polami. Musi czytać oba formaty i zapisywać nowy, żeby opcjonalne wiązanie działało dalej. Pliki w formacie 1 agent uzupełnia przy najbliższym użyciu.

### 4.3. Ustalenie właściwej karty

1. Gdy plik istnieje, agent czyta kartę po ID i porównuje ją z plikiem oraz, jeśli oba adresy istnieją, link „Repozytorium” z `git remote`:

   | ID i link do karty | Nazwa | Działanie |
   |---|---|---|
   | zgodne | zgodna | zapis |
   | zgodne | inna, a log potwierdza, że karta tak się nazywała | aktualizacja nazwy w pliku, potem zapis |
   | zgodne | inna i nieznana z logu | pytanie do właściciela |
   | link wskazuje inne ID | dowolna | pytanie do właściciela |

   Porównanie z logiem wykonuje serwer i zwraca sam wynik, więc nie wymaga to odczytu logu przez agenta. Odróżnia zmianę nazwy od podmiany ID razem z linkiem na inną kartę. Zmiana samego adresu panelu przy tym samym ID oznacza tylko odświeżenie linku.
2. Gdy pliku nie ma, agent szuka karty po nazwie lub adresie repozytorium. `search_projects` szuka dziś tylko po nazwie, więc wyszukiwanie po adresie trzeba dodać. Po jednoznacznym dopasowaniu agent zapisuje plik.
3. Zapis przekazuje ID i nazwę z pliku. Serwer odrzuca zapis, gdy nazwa nie jest bieżącą nazwą tej karty. Odpowiedź rozróżnia dawną nazwę od nieznanej.
4. Przy sprzeczności, kilku dopasowaniach albo ich braku agent pyta w rozmowie i niczego nie zapisuje.

### 4.4. Log zmian

1. Log obejmuje każdą zmianę danych karty, z panelu i z MCP: pola, status, linki, kroki i ich kolejność oraz wpisy historii.
2. Każda pozycja zawiera czas, ID projektu, autora (właściciel albo nazwa klienta), źródło (`panel` albo `mcp`), operację i zmieniany element.
3. Dodanie zapisuje pełne dane nowej karty, kroku, linku lub wpisu. Aktualizacja zapisuje tylko zmienione dane w stanie przed i po. Usunięcie zapisuje stan przed.
4. Zmiana i jej pozycja w logu powstają w jednej transakcji. Ponowienie z tym samym kluczem i odrzucony zapis nie dodają pozycji.
5. Pozycji logu nie edytuje ani nie usuwa ani agent, ani zwykła operacja w panelu.
6. Log jest oddzielony od historii projektu. Historia opisuje postęp prac, a log rejestruje techniczne zmiany danych.
7. Dla istniejących kart log zaczyna się od wdrożenia. Pierwsza zmiana zachowa ich dotychczasową treść jako stan przed.
8. Pierwszy etap obejmuje sam zapis. Panel i MCP nie udostępniają jeszcze treści logu.
9. Serwer przechowuje log w aktywnej bazie przez 30 dni od chwili zapisu zmiany, niezależnie od daty wydarzenia. Raz dziennie serwer usuwa pozycje starsze niż 30 dni. Czyszczenie obejmuje tylko log techniczny. Historia projektu i rejestry ponowień zachowują własne zasady.

**Decyzja właściciela.** Pomijamy automatyczne wykrywanie kopii. Właściciel rejestruje kopię przeznaczoną do dalszej pracy jako nowy projekt.

**Koszt.** Serwer nie będzie już potwierdzał, z jakiego katalogu pochodzi zapis. Kopia katalogu ma to samo ID, więc do czasu utworzenia dla niej nowej karty i podmiany ID jej zapisy trafią do karty źródłowej. Dziś chroni przed tym powiązanie (AC-022, R-02). Po udostępnieniu podglądu log pomoże ustalić poprzednie wartości w okresie retencji.

## 5. Ustalenia i dalsze decyzje

- Gdy dawna nazwa pochodzi sprzed wdrożenia lub jej zmiana wypadła już z logu, obowiązuje pytanie do właściciela zgodnie z sekcją 4.3.
- Przywracanie poprzedniej wartości jednym działaniem można ocenić razem z podglądem.

**Decyzja o odbiorze (DL-082).** Właściciel zakończył M-005-TASK-005 po edycji wpisu na rzeczywistym projekcie. Próby z sekcji 6 dotyczą nowego mechanizmu w M-005-TASK-008 (log), M-005-TASK-009 (identyfikacja) i M-005-TASK-010 (zapisy i próby klientów).

## 6. Odbiór

1. W katalogu bez powiązania i bez działań w terminalu agent dopisuje postęp, także grupę wpisów, do właściwej karty bez formularza.
2. To samo działa po restarcie Maca i w nowej sesji, w Claude Code i w Codexie.
3. Po dodaniu projektu katalog zawiera plik z ID, nazwą i linkiem do nowej karty. Link otwiera tę kartę, a nowa sesja trafia do niej bez wyszukiwania.
4. Projekt bez repozytorium zapisuje się tak samo.
5. Po zmianie nazwy karty w panelu agent aktualizuje nazwę w pliku i zapisuje postęp bez pytania. Przy nazwie nieznanej z logu, linku z innym ID, sprzecznym adresie repozytorium lub niejednoznacznym projekcie pyta i niczego nie zapisuje.
6. Po unieważnieniu tokenu zapis jest odrzucony.
7. Operacje z punktu 3 sekcji 4.1 nadal wymagają formularza.
8. Dodanie jest w logu z pełnymi danymi, a aktualizacja, także nazwy karty, z autorem i stanem przed i po, zarówno z panelu, jak i z MCP. Ponowienie nie tworzy drugiej pozycji. Do czasu podglądu sprawdza się to bezpośrednio w bazie.
9. Czyszczenie usuwa zmianę sprzed ponad 30 dni, zachowuje zmianę dokładnie na granicy oraz dzisiejszy zapis wydarzenia sprzed lat. Wpisy historii pozostają na karcie. Po wygaśnięciu dowodu dawnej nazwy agent pyta zgodnie z punktem 5.

## 7. Miejsca do aktualizacji

- [Specyfikacja funkcjonalna](project/functional-spec.md): F-005, AC-013, AC-018, AC-022–AC-024 i Flow-002 oraz nowe kryteria dla logu zmian.
- [Specyfikacja produktu](project/product-spec.md): zasady powiązania katalogu z kartą, plik z ID i log zmian.
- [Architektura](project/technical-architecture.md): powiązanie katalogu, poświadczenia, ADR-004, ryzyko R-02 oraz model logu i migracja.
- [Plan wdrożenia](project/implementation-plan.md): nowe zadanie i kolejność w M-005.
- [Serwer MCP](../src/mcp/server.ts): instrukcja, opisy narzędzi zapisu i `projectUrl` w odpowiedziach.
- [Lokalny helper](../src/mcp/local-state.ts): odczyt i zapis pliku w formacie 2.
- Panel: podgląd logu i poprawki wizualne w kolejnym kroku, od etapu Designer. Poza zakresem tego zadania.
