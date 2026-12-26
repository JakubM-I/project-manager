# Samodzielne zapisy agentów bez wiązania katalogów: uwagi do poprawy

Data: 2026-12-26. Dotyczy: M-005. Odbiorca: Codex (specyfikacja, architektura, zadanie).

Status: materiał wejściowy, jeszcze nie zadanie. Zawiera decyzję właściciela o docelowym działaniu oraz błąd znaleziony przy aktualizacji podłączenia Claude Code do wersji `220fff3`.

## 1. Decyzja właściciela

1. Agent ma docelowo dopisywać postęp samodzielnie, bez zatwierdzania każdego wpisu w formularzu.
2. Nie może to wymagać dodatkowych czynności w terminalu ani wiązania katalogów.

Zastępuje to punkt 4 decyzji z [uwag o rejestracji](mcp-registration-improvements.md#1-decyzje-właściciela), według którego mechanizm powiązania zostaje bez zmian. Do czasu wdrożenia zapisy przez formularz są akceptowane.

## 2. Stan obecny

- Samodzielny zapis wymaga powiązania katalogu: rejestracji urządzenia, `request-bind`, zatwierdzenia w konsoli Zimy, `complete`, a potem podpisu `attest` przy każdym zapisie.
- Bez powiązania każdy zapis, także zwykły wpis postępu, otwiera formularz.
- Codex ma na Macu zarejestrowane urządzenie, ale żadnego powiązanego katalogu. Jego zapisy idą przez formularz.
- W lokalnym stanie Claude Code są dwa powiązania, oba z 2026-12-23: testowe `pm-mcp-test` i `python-adk-learning`. Oba są teraz nieważne z powodu błędu z sekcji 3.

## 3. Błąd: powiązanie traci ważność po zmianie numeru woluminu

**Objaw.** `pm-device status` zwraca `copy_or_moved` dla katalogów, których nikt nie przeniósł. Helper `2c69b7f` daje ten sam wynik, więc nie jest to regresja z `220fff3`.

**Przyczyna.** `directoryIdentity` w [directory-identity.ts](../src/mcp/directory-identity.ts) liczy skrót z ID urządzenia, ścieżki oraz `st_dev:st_ino`. Numer `st_dev` nie jest w macOS trwały.

**Dowód.** Dla obu katalogów zapisany skrót odtwarza się dokładnie przy `st_dev` = 16777232 i obecnym numerze i-węzła. Dziś `st_dev` wynosi 16777230. Od utworzenia powiązań Mac był uruchamiany ponownie 25 i 26 grudnia. Związek zmiany z restartem jest bardzo prawdopodobny, ale nie był odtwarzany osobną próbą.

**Skutek.** Tryb `bound` przestaje działać bez udziału właściciela. Ponowne powiązanie pomaga tylko do następnej zmiany numeru.

**Poprawka zależy od sekcji 4.** Jeśli powiązania przestaną być potrzebne do zapisu, naprawa może być zbędna. Jeśli zostaną, tożsamość trzeba oprzeć na trwałym identyfikatorze, np. UUID woluminu, i przewidzieć przejście z istniejących powiązań.

## 4. Propozycja docelowego rozwiązania

To propozycja do oceny przez Codexa, a nie decyzja właściciela.

1. **Uprawnienie po stronie serwera.** O samodzielnym zapisie decyduje token klienta i ustawienie w panelu, a nie podpis z katalogu. Właściciel włącza je raz dla klienta albo dla projektu.
2. **Wskazanie projektu.** Agent ustala kartę sam, np. po adresie repozytorium z `git remote` porównanym z linkiem „Repozytorium” na karcie. `search_projects` szuka dziś tylko po nazwie, więc potrzebne byłoby wyszukiwanie po adresie. Gdy pasuje kilka kart albo żadna, agent pyta w rozmowie.
3. **Zakres bez formularza.** Taki sam jak dziś w trybie `bound`, w projektach planowanych i w realizacji: wpis postępu, bieżący stan, wykonanie kroku, dodanie linku.
4. **Formularz zostaje** przy tworzeniu karty, zmianie statusu, zmianie opisu i planu, zmianie lub usunięciu linku oraz przy każdym zapisie w projekcie wstrzymanym lub zakończonym.
5. **Kontrola po fakcie.** Autor każdego zapisu jest widoczny, a błędny wpis właściciel poprawia lub usuwa w panelu.

**Koszt.** Serwer nie będzie już potwierdzał, z jakiego katalogu pochodzi zapis. Agent może pomylić kartę, a kopia repozytorium z tym samym adresem wskaże kartę źródłową. Dziś chroni przed tym powiązanie (AC-022, R-02).

## 5. Do rozstrzygnięcia

- Czy zgodę włącza się dla klienta, dla projektu, czy dla obu, i jaka jest wartość domyślna.
- Czy `append_history_entries` ma nadal zawsze wymagać formularza.
- Jak rozpoznać projekt bez repozytorium oraz kopię repozytorium.
- Czy powiązania, helper i `attest` usunąć, czy zostawić jako opcję.
- Kolejność względem odbioru klientów M-005-TASK-003 i M-005-TASK-004. Odbiór trybu `bound` przed tą decyzją może okazać się zbędny.

## 6. Odbiór

1. W katalogu bez powiązania i bez działań w terminalu agent dopisuje postęp do właściwej karty bez formularza.
2. To samo działa po restarcie Maca i w nowej sesji, w Claude Code i w Codexie.
3. Przy niejednoznacznym projekcie agent pyta i niczego nie zapisuje.
4. Po wyłączeniu zgody w panelu ten sam zapis znów wymaga formularza.
5. Operacje z punktu 4 sekcji 4 nadal wymagają formularza.

## 7. Miejsca do aktualizacji

- [Specyfikacja funkcjonalna](project/functional-spec.md): F-005, AC-013, AC-022, AC-023 i Flow-002.
- [Specyfikacja produktu](project/product-spec.md): zasady powiązania katalogu z kartą.
- [Architektura](project/technical-architecture.md): powiązanie katalogu, poświadczenia i ryzyko R-02.
- [Plan wdrożenia](project/implementation-plan.md): nowe zadanie i kolejność w M-005.
- [Serwer MCP](../src/mcp/server.ts): instrukcja oraz opisy narzędzi zapisu.
- Panel: ustawienie zgody na samodzielne zapisy.
