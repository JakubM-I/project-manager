---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-008
task_ref: M-005-TASK-008
revision: 1
milestone: M-005
created: 2026-12-27
updated: 2026-12-27
sources:
  - docs/mcp-autonomous-writes.md
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
  - docs/project/technical-architecture.md
  - docs/project/implementation-plan.md
  - docs/project/delivery-log.md
related:
  - docs/project/status.md
  - docs/project/zima-production.md
depends_on: [M-005-TASK-005]
tags: [sqlite, history, mcp, retention]
---

# M-005-TASK-008 - Log zmian kart z panelu i MCP z retencją 30 dni

## Objective

Po każdej zatwierdzonej zmianie danych projektu w SQLite można ustalić, kto, kiedy i co zmienił. Właściciel ustalił 30 dni od zapisu na serwerze. Wpis postępu z datą sprzed lat zachowuje swoją datę oraz miejsce na karcie.

## Scope

**W zakresie** są migracja 013, rejestracja rzeczywistych zmian z obu kanałów w istniejących transakcjach i automatyczne czyszczenie logu.

**Poza zakresem** są podgląd, cofanie, eksport, zmiany wyglądu i narzędzi MCP, samodzielny zapis direct, plik projektu, wyszukiwanie, naprawa bound, zmiany uprawnień, ustawień klientów i procedur wdrożenia.

## Completion Boundary And Dependencies

- Koniec zadania: na nowej i migrowanej bazie działają zapis i retencja według AC-026/027. Dowód pochodzi z odczytu testowej bazy. Publiczne odpowiedzi pozostają zgodne z 012.
- M-005-TASK-009 wykorzysta log zmian nazwy do sprawdzania karty. M-005-TASK-010 wprowadzi direct i próby natywne. Podgląd i przywracanie danych pozostają po stronie przyszłych prac nad panelem.
- Dozwolone: jedna nowa migracja w `migrations/`, moduł logu w `src/projects/`, repozytoria projektu, kroków i historii, `src/server.ts`. W `src/projects/{routes,field-routes,step-routes,history-routes}.ts` i `src/mcp/{create,write}.ts` wyłącznie przekazanie już uwierzytelnionego autora lub czasu, jeśli brakuje go na ścieżce zapisu.
- Zabronione: zmiany poprzednich migracji, testów, dokumentacji, web, kontraktów HTTP/MCP, helpera, sekretów, zależności, konfiguracji i produkcji. Bez commitu.

## Context And Source Of Truth

- [Decyzje właściciela](../../mcp-autonomous-writes.md) §4.4 i §6 pkt 8–9, [produkt](../../project/product-spec.md) „Zmiany danych”, [funkcje](../../project/functional-spec.md) AC-026/027, [architektura](../../project/technical-architecture.md) „Log zmian projektu i retencja” oraz macierze testów i narzędzi.
- [Plan M-005](../../project/implementation-plan.md) i [DL-078–082](../../project/delivery-log.md). DL-079 potwierdza bazę 012. DL-082 zamyka dotychczasowe próby. Formularze, kontrola stanu i wersji, ochrona ponowień, zapisy grupowe i semantyka usunięć nadal obowiązują.
- Punkty zapisu: `src/projects/repository.ts` (createProjectInTransaction, applyFieldCommand, applyContextCommand, applyLinkCommand), `step-repository.ts` (addStep, setStepText, setStepState, reorderSteps), `history-repository.ts` (addEntry, appendEntriesInTransaction, correctEntry, deleteEntry). Sprawdź również wspólne ścieżki wywołań przed wyborem miejsca zapisu. Nie loguj osobno zmian projekcji.

## Preconditions And Current State

- Na dev dostępna zaakceptowana implementacja M-005-TASK-007 i decyzja DL-082. SQLite ma migracje 001–012. Dotychczasowe wersje pól i korekty historii służą istniejącym operacjom. Nie odtwarzaj z nich wstecznego logu.
- Wymagane lokalnie: zależności z lockfile, Node i TypeScript według projektu. Kod powstaje bez połączenia z produkcją i bez danych właściciela.

## Temporary Arrangements

Brak. Retencja działa od pierwszego wdrożenia. Bez tymczasowego endpointu lub narzędzia diagnostycznego.

## Required Implementation Behavior

### A. Struktura i czas

1. Dodaj `migrations/013_project_change_log.sql` zgodnie z konwencją migratora. Pusta tabela `project_change_log`, rosnący całkowity klucz pozycji do rozstrzygania remisów, ID projektu z kluczem obcym, czas zapisu UTC w milisekundach od epoki, źródło panel/mcp, typ i stabilne ID autora, nazwa klienta MCP, operacja, rodzaj i identyfikator elementu, dane przed i po jako JSON lub SQL NULL. Indeks czasu do czyszczenia i złożony indeks projektu, rodzaju, operacji i czasu do weryfikacji wcześniejszej nazwy. Zachowaj istniejące dane i migracje.
2. Czas operacji pochodzi z serwera w chwili wykonania polecenia. Każdy element tej samej operacji otrzymuje ten sam czas. Użyj identyfikatora właściciela z sesji lub publicznego ID rekordu klienta i jego nazwy z autoryzacji MCP. Właściciel zatwierdzający formularz nie zastępuje autora MCP. Żadnych tokenów, skrótów poświadczeń, kluczy ponowień, podpisów, surowych żądań, ścieżek lokalnych ani formularzy w metadanych. Do treści trafiają wyłącznie zapisane pola domenowe z jawnej listy.
3. Zapisuj stabilne wartości domenowe, bez tekstów UI, wyliczonego następnego kroku, konfliktów, rejestrów i liczników technicznych. Rozróżnij brak strony zmiany (SQL NULL) od wyczyszczenia pola (wartość null wewnątrz JSON). Zachowaj dokładną treść i daty wynikające z zapisu. Wykorzystaj istniejące mapowania danych.

### B. Granularność i transakcja

1. Jedna pozycja na zmieniony element w ramach polecenia. Dodanie zawiera pełny stan po, usunięcie pełny stan przed, aktualizacja wyłącznie zmienione pola o tych samych kluczach po obu stronach. Porównuj stan utrwalony tuż przed zmianą z wynikiem z tej samej transakcji. Pomijaj zapisy bez faktycznej różnicy danych.
2. Utworzenie: jedna pozycja karty ze wszystkimi własnymi danymi, w tym nazwą, statusem, opisem, stanem, planem, odwołaniem do źródła i czasem utworzenia. Następnie osobne dodania początkowych linków, kroków i historii w kolejności wejściowej w każdej grupie. Bez dublowania tych kolekcji w JSON karty. Przy zmianie nazwy zapisuj dostępne do porównania pole `name` z obiema wartościami, przypisane do konkretnego ID projektu.
3. Edycja pojedynczego pola, statusu lub aktualizacja kontekstu: jedna różnica pól karty i po jednej pozycji dla każdego dodanego kroku. Krok identyfikuj po ID, uwzględnij tekst, stan i pozycję przy dodaniu. Zmiana kolejności to jedna pozycja z uporządkowanymi listami ID przed i po. Samo dodanie kroku nie wymaga drugiego wpisu o kolejności.
4. Linki identyfikuj przez ID projektu i pozycję w liście. Dla operacji na jednym linku zapisz dodanie, edycję lub usunięcie faktycznego celu z etykietą i URL według reguły zmian. Przesunięcie sąsiadów po usunięciu nie jest ich edycją. Przy zastąpieniu całego zbioru w jednym polu porównaj listy według pozycji, pomijaj takie same pozycje. Techniczne przepisanie tabeli nie generuje dodatkowych operacji.
5. Historia: pojedyncze i grupowe dodania loguj raz na wpis po jego ID z treścią, datą wydarzenia (również null), czasem dodania i autorem. Korekta rejestruje różnicę treści. Usunięcie logiczne rejestruje widoczny stan tuż przed usunięciem, także po korekcie. Zachowaj dotychczasowe wykluczenie usuniętych wpisów z odczytów, kolejność i daty.
6. Wstawiaj pozycje wewnątrz transakcji zmieniającej dane, po rozpoznaniu ponowienia i sprawdzeniu warunków. Użyj tej samej instancji bazy. Nie uruchamiaj niezależnego zapisu po odpowiedzi. Każdy błąd wpisu logu wycofuje całą operację wraz z wersjami, historią i rejestracją sukcesu. Zachowaj istniejącą obsługę decyzji i błędów. Bez dodatkowych pozycji przy replay także po retencji, konflikcie, odmowie, anulowaniu, braku autoryzacji lub po samym wyświetleniu formularza.

### C. Retencja

1. W procesie serwera po udanych migracjach wykonaj czyszczenie i ponawiaj je co 24 godziny. Timer ma działać raz na instancję serwera, poza konstrukcją aplikacji i poza CLI. Zwolnij timer przy zamknięciu i błędzie startu. Nie zatrzymuj zakończenia procesu. Funkcja czyszcząca przyjmuje czas, aby dało się sprawdzić granicę deterministycznie.
2. Usuń z tej tabeli wyłącznie rekordy o czasie zapisu mniejszym niż teraz minus 2 592 000 000 ms. Zachowaj równość. Po przestoju zaległości usuwa pierwsze czyszczenie. Błąd czyszczenia raportuj bez danych karty, zachowaj działanie kolejnej próby. Nie stosuj VACUUM, zmian polityki kopii ani czyszczenia innych tabel. Błąd migracji nadal blokuje start.

## Constraints And Decision Boundaries

- Jeden serwer, SQLite i aktualne transakcje. Bez nowych uprawnień, przełączników i zmian limitów formularzy. Log zawiera dane prywatne. Nie wypisuj treści do konsoli, odpowiedzi ani telemetrii.
- Cursor może wybrać lokalne nazwy, typy i podział funkcji oraz parametryzowane zapytania. Musi zgłosić konflikt z atomowością, brak wiarygodnego autora, nieobsłużoną drogę zapisu lub potrzebę rozszerzenia zakresu. Nie może sam zmieniać polityki zapisu ani retencji.

## Acceptance Criteria

- A (AC-026, §6.8): start od pustej bazy i migracja 012 zachowują dane oraz pusty log. Po zmianie starej karty dostępna jest poprzednia wartość. Panel i MCP zapisują rzeczywistego autora, czas i poprawny zakres danych dla wszystkich operacji B.
- B (AC-026, §4.4): po błędzie w środku grupy brak częściowego wyniku. Ponowienie po sukcesie, również po restarcie i czyszczeniu, zachowuje pierwotny wynik bez ponownego logowania. Odmowa i konflikt pozostawiają log bez zmian.
- C (AC-027, §6.9): czyszczenie zachowuje granicę i świeżo wprowadzony wpis historyczny, usuwa starsze pozycje również po przerwie, pozostawia historię i rejestry ponowień. Sprawdzenie dawnej nazwy przez agenta po wygaśnięciu wpisu należy do TASK-009/010.
- D (lokalne, §4.4 pkt 5 i 8): dotychczasowe odczyty i zapisy zachowują kontrakty. Brak podglądu i nowych powierzchni dostępu do logu, brak ujawnienia poświadczeń. Kontrola uprawnień pozostaje skuteczna.

## Allowed Cursor Self-Checks

- Wyłącznie `npm run typecheck:server` oraz `git diff --check`. Przejrzyj też własny diff i listę nowych plików. Zgłoś istniejące błędy oddzielnie.

Cursor nie tworzy ani nie uruchamia testów odbiorowych, integracyjnych, E2E, wizualnych, dostępności, runtime i wydania. Nie zmienia dokumentacji projektu, statusu ani rejestrów.

## Codex Verification Plan

- Źródła: AC-026/027 i A–D, regresje DL-078/079, macierz „Validation, Testing, And Quality Strategy” i „Developer Tooling And Setup”. Codex przygotuje trwałe regresje Vitest dla migracji, różnic i retencji oraz lokalne próby integracyjne z rzeczywistym SQLite, HTTP i MCP. Samokontrola Cursora obejmuje wyłącznie powyższe dwa polecenia.
- A: porównam schemat i dane wszystkich dotychczasowych tabel przed i po 012 → 013, ponowny start, integralność i klucze obce. Sprawdzę komendy z sesji właściciela i dwóch klientów MCP o różnych nazwach, propozycję i bound, elementy rejestracji, grupy, zmianę nazwy, kroków, linków, korektę i usunięcie. Porównam wiersze z niezależnym stanem bazy.
- B: wymuszę błąd SQLite przy kolejnym wpisie logu w transakcji, sprawdzę wycofanie i ponowienie. Dwie sesje, ten sam klucz, zmieniona treść, nieaktualna wersja, odwołany klient i odmowa. Porównam liczbę pozycji oraz odpowiedzi po restarcie i retencji.
- C: zegar kontrolowany, próg ±1 ms i równość, zmiana czasu, stara data wydarzenia, przerwa ponad 30 dni, cykl dobowy, błąd i wznowienie, zamknięcie procesu. Sprawdzę rejestry i historię po czyszczeniu.
- D: porównam listę 13 narzędzi, odczyt karty i odpowiedzi HTTP na danych syntetycznych. Przejrzę granice dostępu oraz diff. Uruchomię npm run typecheck, npm test, npm run build i walidator artefaktów. Brak zmian widoków, więc próby wizualne i dostępności nie należą do tego wycinka.
- Środowisko: Codex na Macu, Node i npm z repozytorium, Vitest, tymczasowa baza i sesje na localhost z fikcyjnymi danymi. Przed produkcją Codex z właścicielem przeprowadzą na izolowanej Zimie próbę kopii, odtworzenia, migracji i restartu. Właściciel zapewnia dostęp administracyjny. Próby na docelowych klientach dotyczą TASK-010.

## Cursor Handoff Format

- Task reference: `M-005-TASK-008`, revision 1.
- Zmienione pliki i zachowanie w odniesieniu do A–D.
- Wyniki obu dozwolonych kontroli.
- Odstępstwa, ryzyka, założenia, konflikty i skutki dla kolejnych zadań.
- Użyte rozwiązania tymczasowe i ich właściciel, jeśli wystąpiły.

## Revision History

- Revision 1 — 2026-12-27: pierwszy kontrakt. Log i retencja przed identyfikacją karty i rozszerzeniem zapisu.

## Codex Delivery History

### Verification Result — M-005-TASK-008 / revision 1

- Outcome: accepted
- Date: 2026-12-27
- Evidence: [DL-083](../../project/delivery-log.md#dl-083---m-005-task-008--revision-1). Zakres kodu odpowiada rewizji 1. Prace nad dokumentacją M-005 i decyzje właściciela poprzedzały weryfikację. Codex dodał osobno `src/projects/change-log.test.ts`. Weryfikacja oparta na stanie repozytorium bez osobnego raportu Cursora.
- A: migracja z 012 na syntetycznej bazie, porównanie definicji i rekordów 22 dotychczasowych tabel poza rejestrem migracji, kontrola integralności i FK. Vitest sprawdza poprzednią nazwę, stan przed/po i czyszczenie pola, kontekst, linki, kroki, kolejność i status. Próba HTTP/MCP sprawdziła źródło karty, początkowe kolekcje, dwóch klientów, dwie sesje panelu, grupy, korektę i logiczne usunięcie. Próba bound na podstawie src/mcp/write.test.ts potwierdziła podpisany zapis historii, bieżącego stanu i wykonania kroku z właściwym ID i nazwą klienta.
- B: wyzwalacz SQLite odrzucił drugi wpis logu, wycofując grupę i rejestr sukcesu. Ponowienie po wyłączeniu wyzwalacza, restarcie i retencji zachowało wynik. Konflikt treści, nieaktualna wersja, odwołanie klienta i odmowa bez przyrostu logu.
- C: zegar kontrolowany, próg 2 592 000 000 ms ±1 ms i równość, okres obejmujący zmianę czasu, wpis historyczny z 2022 r. Serwer po błędzie sprzątania wznowił pracę w symulowanym cyklu dobowym. Sprawdzono zamknięcie timera przy SIGTERM, ponowny start i zachowanie historii i ponowień.
- D: 13 narzędzi na obu transportach, odczyt karty po usunięciu, ochrona odczytu bez sesji, kontrola metadanych i brak nowego interfejsu logu. Polecenia i ograniczenia w DL-083.
- Next action: M-005 in-progress. `cc-task-spec M-005-TASK-009`. Przed wdrożeniem migracji 013 wymagana izolowana próba na Zimie.
