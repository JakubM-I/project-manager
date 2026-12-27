---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-009
task_ref: M-005-TASK-009
revision: 5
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
  - docs/tasks/M-005-agent-integration/M-005-TASK-008-project-change-log.md
depends_on: [M-005-TASK-008]
tags: [mcp, project-identity, sqlite, helper]
---

# M-005-TASK-009 - Identyfikacja karty projektu w nowej sesji agenta

## Revision 5 — R4-A po DL-087

Właściciel zatwierdził R4-A i poniższą macierz ID 2026-12-27. [Wynik rewizji 4](../../project/delivery-log.md#dl-087---m-005-task-009--revision-4) i kroki odtworzenia w Codex Delivery History dotyczą roboczego `dev` po rewizji 4. TASK-008 odebrane. Bieżący zakres to wyłącznie R4-A (§C). Zachowaj A–E, poprawki wcześniejszych rewizji, w tym ochronę markera, zmiany właściciela i testy Codexa. Poprzednie noty opisują historię.

### R4-A · C — klucz wyszukiwania z oryginalnego adresu

Cursor może zmienić tylko `src/mcp/server.ts` i `src/projects/repository.ts`. W obsłudze `search_projects` użyj wyniku `readRepositoryUrl` dla oryginalnego argumentu. Przekaż do `searchProjectsByRepository` obliczony `canonical.key` albo obiekt `CanonicalRepository` zawierający ten klucz. W repozytorium porównuj go bezpośrednio z `stored.key` wyliczonym z oryginalnego linku każdej karty. Usuń ponowne parsowanie adresu zapytania. Pole `canonical.httpsUrl` służy wyłącznie do prezentacji w odpowiedzi. Parser HTTPS usuwa domyślny port 443, więc odtworzenie klucza z tego pola zmienia zbiór trafień.

Zachowaj dotychczasowe reguły §C, w tym walidację, pomijanie wadliwych linków, deduplikację, kolejność i limit. Bez zmian w parserze URL, schemacie MCP, uprawnieniach, bazie i helperze. Jeśli poprawka wymaga szerszej zmiany lub innego kontraktu publicznego, zgłoś konflikt. Obowiązują Allowed Cursor Self-Checks i Cursor Handoff Format poniżej.

### Kryteria odbioru R4-A i próby Codexa

W izolowanej bazie utwórz cztery różne karty. Każda ma jeden link „Repozytorium” z drugiej kolumny. Przez MCP wywołaj `search_projects` z każdym z tych adresów jako jedynym argumentem `repositoryUrl`. Litery oznaczają rzeczywiste ID utworzonych kart. Dla każdego wiersza wymagaj `outcome: ok`, dokładnego zbioru ID bez duplikatów, zgodnego `totalMatches`, `truncated: false` i podanego pola odpowiedzi.

| Karta | Zapisany link i adres zapytania | Oczekiwane ID | totalMatches | repositoryUrl w odpowiedzi |
|---|---|---|---:|---|
| A | `ssh://git@git.example:443/Repo` | A, B | 2 | `https://git.example:443/Repo` |
| B | `http://git.example:443/Repo` | A, B | 2 | `https://git.example:443/Repo` |
| C | `https://git.example/Repo` | C | 1 | `https://git.example/Repo` |
| D | `ssh://git@git.example:444/Repo` | D | 1 | `https://git.example:444/Repo` |

W osobnej bazie zawierającej **wyłącznie kartę C** zapytania A i B muszą dać `ok`, `matches: []`, `totalMatches: 0`, `truncated: false` oraz `https://git.example:443/Repo` w odpowiedzi. Zapytania C i `https://git.example:443/Repo` muszą znaleźć wyłącznie C. Port 443 podany na wejściu HTTPS pozostaje domyślny. Nie stosuj wyszukiwania zastępczego po nazwie ani po samym hoście i ścieżce.

Codex uruchomi regresję „keeps explicit HTTP” w `src/mcp/server.test.ts`, obie próby SQLite przez MCP, kontrole domyślnych portów i pełny plan A–E, w tym ponowienie po restarcie i macierz 16 KiB. Cursor pozostawia testy i dokumentację Codexowi.

## Revision 4 — poprawki po DL-086

Właściciel zatwierdził R3-A i R3-B 2026-12-27. [Wynik rewizji 3](../../project/delivery-log.md#dl-086---m-005-task-009--revision-3) i kroki odtworzenia w Codex Delivery History dotyczą bieżącego roboczego `dev` po rewizji 3. W tej próbie Cursor poprawia wyłącznie poniższe dwa przypadki. Poprzednie noty dokumentują historię. Zachowaj kryteria A–E, wcześniejsze poprawki, zmiany właściciela i testy Codexa. Obowiązują Allowed Cursor Self-Checks i Cursor Handoff Format poniżej.

### R3-A · D5, D8 — porównanie przed zapisem z dowodem pierwszej prośby

W `src/mcp-device.ts` przekaż pierwotny dowód z oczekującej prośby do końcowej kontroli w `storeBinding`. W `prepareApprovedMarker` usuń ponowne ustalanie oczekiwanego stanu z późniejszego odczytu `readMarkerBytes`. Zachowaj pierwszą kontrolę po zgodzie. Bezpośrednio przed `writeMarker` sprawdź ponownie ten sam dowód przez `markerStillMatchesProof`. Jeśli pomocniczy eksport `readMarkerBytes` straci ostatnie użycie, wolno usunąć go z `src/mcp/local-state.ts` po sprawdzeniu wywołań.

Gdy podczas odczytu rejestru pojawi się marker formatu 1 o zatwierdzonym ID, zachowaj jego bajty, odmów zapisu i aktywacji oraz pozostaw możliwość ponowienia po przywróceniu braku. Tak samo chroń pierwotnie istniejący plik przed podmianą lub usunięciem. Zachowaj dotychczasowe reguły błędów odczytu, symlinków, restartu, migracji formatu 1 i przepięcia. Dowód pozostaje prywatny. Test regresyjny Codexa w `src/mcp-device.test.ts` odtwarza zmianę w trakcie odczytu rejestru.

### R3-B · C — jawny port 443 dla HTTP i SSH

W `src/projects/repository-url.ts` rozdziel regułę portu domyślnego protokołu źródłowego od sprawdzenia wyniku przez parser HTTPS w `publishedHttpsUrl`. Dla `ssh://git@git.example:443/Repo` oraz `http://git.example:443/Repo` zachowaj port w kluczu i zwróć dokładnie `https://git.example:443/Repo`. Przy walidacji tego wyniku uwzględnij, że parser HTTPS zwraca pusty port dla 443. Oba wejścia mają znaleźć ten sam zbiór kart, odrębny od domyślnego HTTPS i portu 444. Zachowaj dotychczasowe usuwanie domyślnych portów źródłowych 22 dla SSH, 80 dla HTTP i 443 dla HTTPS oraz kontrolę hosta i ścieżki. Bez zmian w MCP, bazie i uprawnieniach.

Codex powtórzy plan A–E. Dla R3-A sprawdzi obie próby DL-086, zmianę i usunięcie istniejącego pliku, brak aktywacji, naprawę i ponowienie po restarcie. Dla R3-B sprawdzi przez `search_projects` oba kierunki dopasowania SSH i HTTP, treść wyniku i osobne karty dla domyślnego HTTPS oraz portu 444. Do odbioru pozostają także pełna macierz limitu 16 KiB i konfiguracje 2/4/13.

## Revision 3 — poprawki po DL-085

Właściciel zatwierdził R2-A–C 2026-12-27. [Wynik rewizji 2](../../project/delivery-log.md#dl-085---m-005-task-009--revision-2) i kroki odtworzenia w Codex Delivery History wyznaczają zakres tej próby. Kontynuuj na roboczym `dev` po rewizji 2. Zachowaj zmiany właściciela, testy Codexa, kryteria A–E i wcześniejsze poprawki. Cursor zmienia wyłącznie poniższe cztery pliki w zakresie R2-A–C. Obowiązują dotychczasowe Allowed Cursor Self-Checks i Cursor Handoff Format.

### R2-A · D5, D8 — stan markera od pierwszego zgłoszenia

W `src/mcp-device.ts` i `src/mcp/local-state.ts` usuń wyjątek w `markerStillMatchesProof` dla pliku, który pojawił się po zgłoszeniu z dowodem braku, nawet gdy ID jest zgodne z zatwierdzonym. Powtórzenie i restart zachowują pierwotny dowód. Po zgodzie i tuż przed zapisem wymagaj nadal braku albo zgodności z pierwotnymi bajtami. W razie konfliktu zachowaj plik, odmów aktywacji i zwróć instrukcję rozwiązania konfliktu zgodnie z D5. Marker formatu 1 obecny już przed zgłoszeniem i zgodny z regułami D5 nadal można uaktualnić.

Obliczaj skrót bezpośrednio z bufora pliku. Oddziel dekodowanie JSON od dowodu zgodności. Pliki z bajtem 0x80 i 0x81 muszą dać różne dowody albo zostać odrzucone przy walidacji. Zachowaj zasady dla starszych próśb, symlinków i przepięcia z rewizji 2 oraz prywatność dowodu i format rejestru.

### R2-B · C — puste segmenty i host SCP

W `src/projects/repository-url.ts` sprawdź segmenty przed normalizacją i wymagaj nazwy repozytorium po zdjęciu sufiksu. Odrzuć `https://git.example/Repo//`, `https://git.example/Repo/.git` i `git@bad[host:Org/Repo`. Sprawdź poprawność hosta SCP przed utworzeniem klucza i poprawność wynikowego adresu HTTPS. Zachowaj dokładną ścieżkę, prawidłowe `Repo.git/`, porty i obsługiwane formy §C. Błędne wejście daje invalid_input bez echa, wadliwy zapisany link pomiń.

### R2-C · D1 — host i port karty

W `src/mcp/project-url.ts` sprawdzaj składnię bezwzględnego URL oraz host i port także bez skonfigurowanego origin. Odrzuć `https://pm.example:65536/projects/p1` i `https://[bad/projects/p1` przy odczycie markera i odpowiedzi helpera. Zachowaj kontrole surowej ścieżki, ID i zgodności ze skonfigurowanym origin oraz dozwolone adresy lokalne z §A.

Codex powtórzy próby DL-085 przez publiczne wejścia oraz plan A–E. Sprawdzi identyczne ID po ponowieniu i restarcie, zachowanie pliku i brak aktywacji, różne bajty, poprawną migrację istniejącego markera, wyszukiwanie po obu stronach porównania i odczyt URL z konfiguracją oraz bez niej. W starszym teście naprawy Codex przywróci pierwotny brak pliku przed ponowieniem. Sprawdzi też limity 16 KiB i konfiguracje 2/4/13.

## Revision 2 — poprawki po DL-084

Właściciel zatwierdził R1-A–F 2026-12-27. [Dowody i przykłady z rewizji 1](../../project/delivery-log.md#dl-084---m-005-task-009--revision-1) są też poniżej w Codex Delivery History. Kontynuuj na bieżącym roboczym `dev`, w tym na obu nowych modułach URL. Zachowaj testy Codexa i wcześniejsze zmiany właściciela. Zakres tej próby to wyłącznie sześć poniższych poprawek. Pierwotne kryteria A–E i ograniczenia pozostają w mocy.

### R1-D · D5, D8 — ochrona pliku przez cały czas zgody

W `src/mcp-device.ts` i `src/mcp/local-state.ts` ustal stan markera przed pierwszym wysłaniem `request-bind`. Rozróżnij brak pliku od błędu odczytu. Zachowaj w prywatnym stanie oczekującej prośby dowód braku albo zgodności dokładnych bajtów, np. skrót SHA-256. Powtórzenie i restart nie mogą przesunąć tej granicy. Nie wysyłaj dowodu na serwer. Nie zmieniaj podpisu, kluczy ani wersji prywatnego rejestru. Starsze oczekujące żądanie bez dowodu nie pozwala zastąpić pliku w ciemno. Wyjaśnij potrzebę ręcznego rozwiązania konfliktu lub nowej prośby.

Przy `complete` ponownie sprawdź stan po zgodzie i bezpośrednio przed atomowym zapisem. Jeśli po zgłoszeniu plik się pojawił, zniknął, zmienił, jest uszkodzony, niedostępny lub jest symlinkiem, wstrzymaj operację. Nie nadpisuj go, nie ogłaszaj bound ani nie umożliwiaj podpisania dla złej karty. Nie traktuj braku wpisu w rejestrze jako zgody na podmianę obcego ID. Przy przepięciu p1 → p2 wymagaj ważnego markera p1 zgodnego z rejestrem katalogu i aprobaty dokładnie dla p2. Zachowaj pierwsze wiązanie pustego katalogu, odczyt 1/2, odmowę, cofnięcie i bezpieczne ponowienie po naprawie lub aktualizacji serwera. Nie zastępuj uszkodzonego pliku nowym. Dwie próby DL-084 muszą kończyć się bez nadpisania i bez sukcesu.

### R1-A · A, D1 — adres musi otworzyć dokładnie tę kartę

W `src/mcp/project-url.ts` sprawdzaj odwracalność przez istniejącą trasę panelu, także dla literalnego ciągu `%2F`. Gdy istnieją równocześnie `foo%2Fbar` i `foo/bar`, pierwsza karta nie może dostać linku do drugiej. ID nieodwracalne zachowuje odczyt z dokładnym ID, `projectUrl: null` i wyjaśnienie. Dla `one?two`, `a#b` i `foo/bar` panel poprawnie odczytuje segmenty `one%3Ftwo`, `a%23b` i `foo%2Fbar`. Zwróć te linki, zachowaj kropki pojedynczą i podwójną jako przypadki bez adresu. Stosuj tę samą regułę w odczycie, utworzeniu, replay i wiązaniu. Bez drugiego kodowania, zmian snapshotu i routera.

### R1-B · C — adres repozytorium przed normalizacją

W `src/projects/repository-url.ts` odrzuć zabronione znaki i segmenty przed trimowaniem oraz przetworzeniem przez URL. Dotyczy też zakodowanych kropek tworzących całe segmenty, sterowania na końcu i niejednoznacznego hosta SCP. `https://git.example/group/../Repo` nie może znaleźć karty z repozytorium `https://git.example/Repo`. Sprawdź również `/Org/%2e%2e/Repo`, `/Org/./Repo` i `git@bad%40evil.test:Org/Repo`. Dla błędnego wejścia zwróć invalid_input bez echa, wadliwy link zapisany pomiń. Zachowaj prawidłowe przypadki §C, limity, dokładność ścieżki i brak wywołań sieciowych.

### R1-C · B, C, E — błąd widoczny dla klienta MCP

W `src/mcp/server.ts` skoordynuj rejestrację, schematy i walidację dwóch odczytów. Na obu transportach zwróć narzędziowy błąd `invalid_input` w obecnej postaci JSON z `isError: true`, także gdy SDK odrzuca argumenty przed wejściem do repozytorium. Przypadki: `projectName` równy null albo 5 przy poprawnym projectId, `repositoryUrl` równy 4 lub pusty, dodatkowy klucz obok query, oba kryteria albo żadne. Bez echa wartości, zgadywania typów, osłabiania reguł ani globalnej zmiany obsługi protokołu. Jeżeli SDK wymaga rozszerzenia zakresu, zgłoś konflikt zgodnie z kontraktem.

### R1-E · D1 — niepoprawny link w formacie 2

W `src/mcp/project-url.ts` sprawdź surowy adres przed zmianami wprowadzanymi przez parser URL. Odrzuć dodatkowe segmenty, również `/extra/../projects/p1`, znaki sterujące w ID oraz puste delimitery `?` i `#` po `/projects/p1`. Zastosuj tę samą walidację w markerze i pomocniku. Rozróżnij delimiter od poprawnie zakodowanego znaku w ID według R1-A. Zachowaj kontrolę origin przy complete i możliwość odświeżenia hosta lub portu przez agenta po sprawdzeniu ID.

### R1-F · D7, E — ponowny odczyt po zmianie

W `src/mcp/server.ts` doprecyzuj start nowej sesji od sprawdzenia pliku w głównym katalogu. Po utworzeniu pokaż dokładny przykład z kluczami `format`, `projectId`, `projectName`, `projectUrl` i wartością format 2. Poleć porównać adresy repozytorium, gdy oba istnieją, według tych samych reguł co wyszukiwanie. Po aktualizacji pliku ponownie odczytaj kartę po ID z aktualną nazwą. Przy kolejnej zmianie zatrzymaj pracę i zapytaj właściciela. Zachowaj §D–E, ostrzeżenie o kopii, podział obowiązków i granicę 4096 znaków.

**Granice i odbiór.** Zostają §A–E oraz wcześniej dopuszczone obszary. Bez zmian autoryzacji bound/propose, panelu, migracji, testów, zależności, dokumentacji, wdrożenia i TASK-010. Cursor wykonuje wyłącznie samokontrolę opisaną poniżej. W raporcie dopasuj pliki i wyniki do R1-A–F. Codex powtórzy plan A–E, wszystkie przypadki z DL-084 i obie próby konfliktu katalogu także po ponowieniu. W Chrome sprawdzi dwie odrębne karty i ich dokładne ID. Sprawdzi błędy na przewodzie obu protokołów, prywatny stan helpera, poprawne podpisy, pełną macierz formularzy 16 KiB, initialize 2/4/13 oraz scenariusze instrukcji. DL-083 nadal wymaga oddzielnej próby odtworzenia na Zimie przed produkcją.

## Objective

Agent ma odczytać z katalogu, do której karty wrócić, sprawdzić nazwę i adres repozytorium oraz otrzymać z serwera gotowy link do panelu. Ma umieć rozpoznać zmianę nazwy z ostatnich 30 dni i zatrzymać się przy niepewności. Właściciel nie musi w tym celu uruchamiać poleceń wiązania.

## Scope

W zakresie są odpowiedzi odczytu i tworzenia, wyszukiwanie po repozytorium, porównanie nazwy po stronie serwera, instrukcje dla agenta i obsługa lokalnego markera przez opcjonalny helper.

Poza zakresem są tryb direct, zmiany walidacji zapisów kart i uprawnień, rozszerzenie formularzy, naprawa st_dev, automatyczne rozpoznawanie kopii, podgląd logu, panel, konfiguracja klientów i wdrożenie. To kontrakt MCP i helpera. Nie projektuj widoku.

## Completion Boundary And Dependencies

- Koniec: klient odróżnia nazwę aktualną, dawną i nieznaną, odczytuje kanoniczne dane markera, znajduje kandydatów po repozytorium i dostaje jednoznaczne instrukcje. Helper odczytuje oba formaty i po zatwierdzonym wiązaniu zapisuje format 2. Bieżące formularze i lokalne poświadczenia działają jak wcześniej.
- M-005-TASK-008 przyjęte w DL-083. Korzystaj z tabeli project_change_log po migracji 013. Nie wymaga wdrożenia na produkcję.
- M-005-TASK-010 wykorzysta wynik rozpoznania przy zapisie, wymusi zgodność aktualnej nazwy przy mutacji i sprawdzi świeże sesje obu klientów po restarcie. To osobny odbiór.
- Dozwolone pliki produkcyjne: `src/projects/{repository,search}.ts`, `src/mcp/{app,server,read,create,create-tools,helper-api,helper-routes,helper-client,local-state}.ts`, `src/mcp-device.ts`. W razie potrzeby mały współdzielony moduł w `src/mcp/` do składania i sprawdzania adresu karty oraz w `src/projects/` do porównania adresów repozytoriów. `src/server.ts` wyłącznie do przekazania istniejącej konfiguracji.
- Nie zmieniaj migracji, zapisu logu, rejestrów ponowień, web, sesji ani guardów, podpisów, CLI poza obsługą markera, testów, pakietów, środowiska, dokumentacji i konfiguracji wdrożenia. Nie dotykaj aktywnych poświadczeń, prawdziwych plików projektów ani danych na Zimie. Nie commituj.

## Context And Source Of Truth

- [Decyzje właściciela](../../mcp-autonomous-writes.md) §1 pkt 5–11, §4.2–4.4 i §6 pkt 3–5. [Produkt](../../project/product-spec.md) „Zmiany danych i samodzielna praca agentów”, [funkcje](../../project/functional-spec.md) F-005, Flow-002, AC-013/018/022–024 oraz uzupełnienie z 27 grudnia. Zachowaj istniejący przepływ tworzenia karty pochodnej. Poniższe warunki A–E konkretyzują zakres tego wycinka.
- [Architektura](../../project/technical-architecture.md) „Log zmian projektu i retencja”, ADR-004, R-02 oraz macierze testów i narzędzi. [Plan M-005](../../project/implementation-plan.md), [DL-078–083](../../project/delivery-log.md). DL-083 wymaga sprawdzania wieku dowodu już przy odczycie.
- Punkty wejścia: `searchProjects`, `readProjectCard` i instrukcje w `src/mcp/server.ts`, `projectCardAnswer` i `readProjectId` w read.ts, `createdAnswer` w create.ts, `ProjectRepository.searchProjects/findCard`, `approvalBody` w helper-routes.ts, `readHelperApproval` w helper-api.ts, `finishBinding/storeBinding` w mcp-device.ts oraz `readMarker/writeMarker` i inspekcja w local-state.ts.

## Preconditions And Current State

- Punkt odniesienia: dev po odbiorze DL-083. M-005 w toku. Panel obsługuje `/projects/:projectId`. MCP na Zimie używa HTTPS. W lokalnym składzie MCP publicOrigin jest opcjonalny. Wyszukiwanie nazwy ma limit 20. Plik formatu 1 zawiera wyłącznie format i ID. Prywatny rejestr i podpisy mają własne wersjonowanie.
- Próby lokalne wymagają Node i zależności lockfile. Do implementacji wystarczą pliki repozytorium. Dotychczasowe, niezależne zmiany w planie i architekturze należą do właściciela/Codexa.

## Temporary Arrangements

Do odbioru TASK-010 odczyt i marker pomagają rozpoznać kartę, a serwer utrzymuje obecne reguły bound i propose. Żadnej flagi, dodatkowej zgody ani zastępczej bazy. Przed produkcją obowiązuje próba z DL-083.

## Required Implementation Behavior

### A. Adres karty

- W `read_project_card` dołącz `project.projectUrl`. W `create_project` dla created oraz replayed zwracaj `projectUrl` na głównym poziomie i ten sam adres w `currentCard.projectUrl`. Źródłem jest bieżące ID karty. Nie modyfikuj utrwalonego snapshotu, odcisku komendy, formularza ani danych replay. Nie zmieniaj struktury panelu ani pozostałych narzędzi korzystających ze wspólnej projekcji.
- Buduj adres z już sprawdzonego `PM_PUBLIC_ORIGIN`, np. `https://zima.example:3100/projects/abc`. Bez niego w trybie lokalnym użyj `http://127.0.0.1:<port>` z konfiguracji procesu, dla samodzielnego serwera SDK bez portu użyj DEFAULT_PORT z config.ts. Nie korzystaj z Host, Origin, X-Forwarded-*, markera ani danych klienta do wyznaczania serwera. ID jako jeden segment kodowany raz przez encodeURIComponent. Zachowaj dokładną postać ID, w tym spacje na brzegach. Dla ID, których router nie potrafi odwracalnie obsłużyć (np. kropka lub dwie kropki), zachowaj odczyt po ID, zwróć projectUrl null i instrukcję wyjaśnienia. Bez zapisu markera lub zgadywania adresu.
- Zachowaj istniejące odmowy i brak karty. Nie dodawaj linku do odpowiedzi bez skutecznego odczytu lub utworzenia. Instrukcja informuje agenta o gotowym adresie i o tym, że nie może go składać samodzielnie.

### B. Sprawdzenie nazwy po dokładnym ID

- Rozszerz wyłącznie wejście `read_project_card` o opcjonalne `projectName` (nazwa z pliku). Bez parametru zwróć kartę z adresem bez wyniku porównania. Jeżeli parametr występuje, wymagaj niepustej nazwy bez znaków sterujących zgodnie z walidacją nazwy przy rejestracji. Nie przycinaj jej do pozornego dopasowania. Typ niepoprawny, null i same odstępy to invalid_input. Zachowaj dotychczasowe zachowanie dla nieznanego ID.
- Dodaj wtedy do wyniku obok `project` wyłącznie `nameMatch` o wartości `current`, `previous` lub `unknown`. current oznacza dokładną równość z bieżącą nazwą. previous oznacza, że w tym samym projekcie istnieje w ostatnich 30 dniach rzeczywista zmiana nazwy elementu project z podaną nazwą w before_json.name oraz inną nazwą w after_json.name. Sprawdzaj wyłącznie zmianę pola name, dokładny element i projekt. Ignoruj utworzenie, odwołanie do karty źródłowej, treść historii i inne pola. Użyj parametryzacji. Nie stosuj LIKE, wyszukiwania fragmentu ani normalizacji używanej do wyszukiwania.
- Porównaj stan i dowód w jednym spójnym odczycie SQLite. Użyj czasu serwera z istniejącego zegara MCP. Dolna granica włącznie `nowMs - 2_592_000_000`, górna `nowMs`. Wpis starszy o 1 ms jest już niedostępny, także między przebiegami sprzątania. Brak dowodu, uszkodzony JSON lub zmiana sprzed 013 nie potwierdzają nazwy. Przy błędzie bazy zwróć istniejący błąd odczytu i przerwij. Nie ujawniaj logu, poprzednich nazw, aktorów, liczników ani czasów jego wpisów. Zwykła karta zachowuje dotychczasowe pola.
- Wynik stanowi informację do rozmowy, nigdy poświadczenie ani zgodę. Każdy odczyt podlega obecnemu uwierzytelnieniu. Żadne narzędzie mutujące nie zaczyna przyjmować nowego trybu.

**Spójność odczytu.** Wersję nazwy rozstrzyga serwer. `nameMatch` pojawia się wyłącznie w odpowiedzi sukcesu dla jawnego projectName. Opcjonalność pola służy zgodności dotychczasowych klientów. Zamknięcie dawnych poświadczeń i rejestrów pozostaje poza zakresem.

### C. Szukanie po repozytorium

- `search_projects` przyjmuje dokładnie jedno z `query` (bez zmiany fragmentu, polskiej wielkości liter, znaków diakrytycznych, limitu, kolejności i treści odpowiedzi) albo `repositoryUrl` (pełny adres). Schemat SDK, opis i ręczna walidacja mają być zgodne. Brak obu, oba naraz, pusty, błędny, nadmiarowy parametr albo nieobsługiwany adres dają invalid_input. Nie zmieniaj wyszukiwania nazw przy tworzeniu ani wykrywania duplikatów.
- Porównaj z linkami o etykiecie dokładnie „Repozytorium”. Szukaj w całym zbiorze przed limitem. Nie używaj tekstu opisu ani innych linków. Zwróć `repositoryUrl` w kanonicznej, bezpiecznej postaci HTTPS oraz dotychczasowe limit, totalMatches, truncated, matches z id, name, status. Licz unikalne projekty, stosuj dotychczasowe sortowanie i limit 20. Bez ścieżek z Maca, listy pozostałych linków i poświadczeń.
- Dla porównania obsłuż HTTPS, HTTP, SSH Git (`ssh://git@host/organizacja/repo.git`) i postać `git@host:organizacja/repo.git`. Zamień na wspólny klucz host + port niestandardowy + dokładna ścieżka. Host małymi literami, usuwaj port domyślny danego protokołu, końcowy slash i pojedynczy sufiks .git. Zachowaj wielkość liter ścieżki, granice segmentów i podgrupy. Nie łącz różnych hostów, portów niestandardowych lub ścieżek. Zabroń userinfo w HTTP(S), użytkownika SSH innego niż git, haseł, query, fragmentu, ścieżki lokalnej, sterowania, backslash, pustej ścieżki, segmentów . i .. oraz zakodowanych separatorów. Odrzuć niejednoznaczne warianty zamiast zgadywać. Bez żądań sieciowych, DNS i uruchamiania Git. Błędny zapisany link pomiń przy szukaniu, przy kojarzeniu sprzeczność wymaga rozmowy. Nie wypisuj odrzuconego wejścia.
- Agent porównuje dostępne dane, wysyła wyłącznie oczyszczony adres. Przy braku markera szuka niezależnie po nazwie i dostępnym repozytorium. Jedno dokładne dopasowanie po nazwie lub jeden zgodny adres przy braku sprzecznych danych pozwala odczytać kartę i utworzyć plik. Fragment nazwy służy wyłącznie do listy kandydatów. Gdy oba kryteria wskazują różne karty, lista jest ucięta, wyniki są wieloznaczne, nie ma trafienia lub repozytoria się różnią, zapytaj właściciela przed zapisem. Projekt bez repozytorium działa po nazwie. Nigdy automatycznie nie twórz drugiej karty.

**Kontrakt wyszukiwania.** W odpowiedzi po adresie pole `repositoryUrl` zastępuje `query`. Zachowaj `limit`, `totalMatches`, `truncated`, `matches` i opcjonalny `detail`. Użytkownik SSH git jest stałym prefiksem transportu. Przykład: `git@github.com:Owner/Repo.git` i `https://github.com/Owner/Repo/` dają `https://github.com/Owner/Repo`. Agent odczytuje remote z dostępnego kontekstu lub lokalnych narzędzi. Do MCP wysyła wyłącznie oczyszczony adres. Właściciel nie musi wykonywać poleceń.

### D. Marker, agent i opcjonalne wiązanie

1. Lokalny `.project-manager.json` w katalogu głównym przyjmuje dokładnie `{"format":1,"projectId":"…"}` lub `{"format":2,"projectId":"…","projectName":"…","projectUrl":"…"}`. Bez pola dodatkowego, sekretu, nazwy klienta, danych urządzenia czy katalogu. Zachowaj walidację starego ID przez readProjectId. Wersja 2 wymaga niepustej nazwy i absolutnego URL HTTPS (HTTP wyłącznie lokalny 127.0.0.1 lub localhost z portem). Odrzuć credentials, query, fragment, dodatkowe segmenty, niepoprawne kodowanie i inne ID po jednokrotnym dekodowaniu segmentu /projects/<ID>. Nie otwieraj adresu z pliku. Używaj zaufanego połączenia MCP. Zmiana samego hosta lub portu panelu przy zgodnym ID pozwala odświeżyć URL zwróconym przez serwer.
2. Dla ścieżki bez wiązania plik zapisuje agent własnymi narzędziami zgodnie z instrukcją MCP. Zima nie czyta dysku Maca. W formacie 1 odczytaj po ID i po sprawdzeniu dostępnego repozytorium uzupełnij dane. W formacie 2 najpierw sprawdź ID w linku i na karcie. Przy current zachowaj nazwę karty, przy previous uaktualnij plik przed dalszą pracą. Przy unknown, uszkodzeniu, niedostępnym ID, sprzeczności albo braku pewności zapytaj właściciela i nic nie zapisuj. Sprzeczne repozytorium ma pierwszeństwo przed automatycznym odświeżeniem. Nie zgaduj po nazwie, gdy istniejący plik wskazuje nieznaną kartę.
3. Po jawnej rejestracji lub wskazaniu istniejącej karty użyj danych serwera. Zmiana ID wymaga decyzji właściciela. Przy wyraźnym zleceniu utworzenia nowego projektu z kopii po zatwierdzeniu nowej karty podmień dane wyłącznie w kopii. Do poprawnego zapisu markera wstrzymaj postęp. Po awarii podaj ID i ponów wyłącznie zapis pliku. Informuj o pliku przeznaczonym do Git, bez sekretów, bez dopisywania do .gitignore lub samoczynnego commitu.
4. W lokalnym helperze zachowaj dotychczasową obsługę plików 1 i podpisywania oraz wersję prywatnego rejestru. Rozszerz odczyt statusu zatwierdzonego wiązania w istniejącym `GET /requests/:approvalId` routera helpera. Po sprawdzeniu klienta i zgodności aktywnego wiązania dodaj do binding bieżące projectName i projectUrl z tej samej karty oraz reguły A. Nie zmieniaj danych podpisywanych, pending ani danych historycznych w SQLite. Bez nowych tras. Para metadanych w parserze helper-api jest opcjonalna dla zgodności wstecznej. Odrzuć połowę pary i niezgodne dane. Nie ujawniaj danych karty przy obcym tokenie, braku decyzji, odmowie, unieważnieniu lub zastąpieniu wiązania.
5. Przy `complete` po obowiązujących kontrolach sprawdź ID i zgodność URL ze skonfigurowanym serwerem. Zapisz atomowo format 2 z danymi zatwierdzonej karty. Wcześniejszy plik z innym ID wolno zastąpić tylko po jawnie zatwierdzonym przepięciu dokładnie na tę kartę. Brak pliku jest poprawny przy nowym wiązaniu. Nie podążaj za symlinkiem, nie nadpisuj uszkodzonego pliku. Błąd nie może dać wyniku bound. Zachowaj możliwość ponowienia `complete`, unikaj nadpisania pliku zmienionego w trakcie zatwierdzania i pozostaw stan bez możliwości podpisania dla niewłaściwej karty.
6. Zgodność: nie zmieniaj starych kluczy i rekordów katalogów. Obecne testy formatu 1 mogą nadal tworzyć poprawną próbkę przez dotychczasową funkcję niskiego poziomu. W działającym helperze z nowym serwerem każdy nowy marker ma format 2. Gdy starszy serwer nie podaje obu pól, rozpoznaj brak możliwości zapisu formatu 2 i zwróć czytelny błąd z możliwością ponowienia po aktualizacji. Nie fabrykuj nazwy ani adresu. Aktualizację atrap starej odpowiedzi do scenariusza nowego serwera przy odbiorze wykonuje Codex.

7. Po odświeżeniu markera odczytaj ponownie kartę z aktualną nazwą. Przy kolejnej zmianie zatrzymaj pracę i zapytaj. Brak repozytorium po jednej stronie nie stanowi konfliktu. Gdy pliku nie ma, dwa identyczne trafienia po nazwie lub ucięta lista wymagają wyjaśnienia. Bez dopasowania poproś o wskazanie karty lub osobną decyzję o rejestracji. Nie zmieniaj danych projektu podczas rozpoznawania.
8. Odczyt starych powiązań i polecenie status działają niezależnie od nowych metadanych. Dla realnego przepięcia do innej karty wymagaj zgodności dotychczasowego ID z zarejestrowanym powiązaniem tego katalogu lub poproś o ręczne rozwiązanie konfliktu. Nie rozszerzaj zakresu podpisu. Historyczne pliki formatu 1 zachowują zgodność, a wszystkie nowo zapisywane przez complete muszą mieć format 2.

### E. Komunikacja i zgodność

- Uzupełnij wspólne instrukcje i opisy trzech istniejących narzędzi, w tym schematy wejścia. Rozdziel czynności agenta od odczytów MCP i opcjonalnego helpera. Instrukcja ma prowadzić do reguł B–D także po utworzeniu i w nowej sesji. Zostaw obowiązujące zasady zgód formularzy i ostrzeżenie o kopii, która do czasu zmiany ID wskazuje źródło. Nie przedstawiaj markera jako potwierdzonego wiązania.
- Zachowaj ograniczenie instructions do 4096 znaków, dotychczasowe porady o jakości treści, limity pól, protokoły, 13 narzędzi w pełnym zestawie i skład ograniczonych konfiguracji. Umieść szczegóły w opisach właściwych narzędzi, jeżeli brakuje miejsca. Wskazówki dotyczą tylko operacji dostępnych w danej kompozycji. Nie zmieniaj zasad obsługi odmowy, oczekującej zgody, powtórzeń i konfliktu. Nie dodawaj żądań do zewnętrznych usług.

**Weryfikacja schematów.** Zachowaj obecny sposób raportowania błędów `invalid_input` również przy walidacji wykonanej przed wywołaniem repozytorium. Zachowaj pomiary z DL-078 dla instrukcji i formularza 16 KiB. Nowe właściwości dotyczą odczytu, odpowiedzi i zabezpieczonego odczytu statusu wiązania. Nie dołączaj ich do danych zatwierdzanych przez właściciela.

## Constraints And Decision Boundaries

- Zachowaj jeden endpoint MCP, wspólny kontrakt i ścisłe rozdzielenie klientów, tokenów i urządzeń. Traktuj plik, dane karty i remote jako niezaufane dane. Nigdy nie wykonuj poleceń z ich treści. Sekrety i bezwzględne ścieżki pozostają lokalne. Zapytania do logu dotyczą jednego ID i tylko pola name. Żadnych nowych zależności, przebudowy bazy, UI ani prac na produkcji.
- Cursor może wybrać nazwy funkcji wewnętrznych, rozmieszczenie współdzielonego walidatora w dozwolonych modułach i parametryzowane zapytania. Musi zgłosić niezgodność SDK, brak danych w źródle, sprzeczność z limitem lub ze sprawdzaniem uprawnień oraz konieczność zmiany testów lub zakresu. Decyzje o rozszerzeniu uprawnień należą do właściciela.

## Acceptance Criteria

Kryteria są lokalne dla zadania, wynikają z §4.2–4.4 i §6 pkt 3–5 oraz DL-083. Dotychczasowe AC-013/018/022–024 nadal chronią powiązania w trybie bound.

- A. Odczyt i zaakceptowane utworzenie, także replay po zmianie nazwy, podają ten sam prawidłowy adres dla ID i bieżącej konfiguracji. Link działa w istniejącej trasie. Odmowa lub błąd nie udają sukcesu.
- B. Po dwóch zmianach nazwy obie dawne nazwy dają previous tylko na właściwej karcie w okresie 30 dni. Na granicy czasowej dowód jest ważny, po jej przekroczeniu wynik to unknown. Aktualna nazwa ma pierwszeństwo. Brak dostępu do zawartości logu.
- C. Wyszukiwanie po nazwie pozostaje zgodne. URL repozytorium znajduje unikalne karty nawet poza pierwszymi 20 kartami rejestru. Nie myli podobnych ścieżek, nie ufa obcym linkom i nie wywołuje sieci.
- D. Agent dostaje komplet danych i instrukcji do rozpoznania projektu bez terminala. Helper czyta oba formaty, zapisuje 2 po aprobacie i utrzymuje dotychczasowe zabezpieczenia. Konflikty, odmowa i błąd zapisu są bezpieczne. Skopiowany marker nie daje uprawnienia bound.
- E. Odczyt nie zmienia kart ani logu. Dotychczasowe formularze, nazwy narzędzi i działanie starych żądań pozostają zgodne. Właściciel może wykonać próbę lokalną bez zmian produkcyjnych.

## Allowed Cursor Self-Checks

- Wyłącznie `npm run typecheck:server` oraz `git diff --check`. Przejrzyj listę nowych plików i własny diff. Zgłoś rozbieżności osobno.

Cursor nie pisze i nie uruchamia testów odbiorowych, integracyjnych, E2E, wizualnych, dostępności, runtime ani wydania. Nie modyfikuje zapisów dostarczenia, dokumentacji ani statusu.

## Codex Verification Plan

- Źródła: A–E, §6 pkt 3–5, AC-013/018/022–024 dla bound, DL-078, DL-079 i DL-083. Codex przygotuje trwałe regresje Vitest dla kontraktu odczytu, porównania nazw, repozytoriów i markera oraz niezależną próbę SQLite, obu transportów MCP i lokalnego helpera. Codex aktualizuje tylko te atrapy i asercje, które dotyczą rozszerzonego kontraktu. Zachowuje osobną próbę braku metadanych starego serwera.
- A: docelowy HTTPS z portem, localhost, próba podszycia się przez nagłówki, długie ID ze spacjami i znakami zastrzeżonymi, odczyt linku w istniejącym panelu przez Playwright, potwierdzenie, odmowa i replay po zmianie nazwy. Porównanie snapshotu przed i po.
- B: baza SQLite 013 po migracji 012, dawna nazwa przed wdrożeniem, zmiany A → B → C, powrót do A, drugi projekt o tej samej nazwie, równość i ±1 ms, niesprzątnięty i usunięty wpis, zła struktura JSON. Sprawdzę odpowiedzi i brak treści logu, metadanych i sekretów.
- C: test nazwy Łódź, etykiety Repozytorium, HTTP(S), SSH i SCP, .git, pełna ścieżka podgrupy, różne porty, pomyłka hosta, token w URL, niepoprawne schematy, duplikaty, ucięcie 21 wyników i przecięcie niezgodnych zbiorów. Kontrola braku połączeń wychodzących.
- D: dwa tymczasowe katalogi i stan prywatny, realny zapis helpera po zgodzie, odczyt 1 i 2, błędny format, nieznane pola, inny identyfikator, symlink, cofnięcie dostępu, wiązanie zastąpione, ponowienie po błędzie pliku i podpis. Scenariusze instrukcji agenta: brak repozytorium, niejednoznaczność, rejestracja kopii, awaria po utworzeniu. Rzeczywiste zachowanie klientów po restarcie odbiera TASK-010.
- E: testy listy narzędzi i initialize dla 2, 4 i 13, granica 4096, porównanie formularzy, próba odmowy, kontrola diff i uprawnień. Uruchomię npm run typecheck, npm test z localhost, npm run build, git diff --check oraz walidację artefaktów. Istniejąca trasa panelu bez zmian wizualnych. Podgląd logu zostaje na później.
- Środowisko: Codex na Macu, Node i npm z repozytorium, SQLite i klienci testowi w katalogach tymczasowych, lokalny port, Playwright i Chrome oraz syntetyczne konta i repozytoria. Bez danych produkcyjnych. Izolowana próba Zimy i aktualizacja helpera na Macu należą do przygotowania wdrożenia z właścicielem.

## Cursor Handoff Format

- Task reference: `M-005-TASK-009`, revision 5.
- Pliki zmienione i dodane.
- Zachowanie i kryteria A–E z dowodami samokontroli.
- Wyniki obu dozwolonych poleceń.
- Odstępstwa, ryzyka, założenia, konflikty i obserwacje dla TASK-010.
- Rozwiązania tymczasowe oraz właściciel ich usunięcia, jeżeli wystąpiły.

## Revision History

- Revision 5 — 2026-12-27: właściciel zatwierdził R4-A z DL-087. Doprecyzowano przekazanie klucza źródłowego i odbiór po ID dla czterech kart oraz samej karty C.

- Revision 4 — 2026-12-27: właściciel zatwierdził R3-A i R3-B z DL-086. Zakres obejmuje końcowe sprawdzenie pierwotnego dowodu markera i port 443 dla repozytoriów HTTP i SSH.

- Revision 3 — 2026-12-27: właściciel zatwierdził R2-A–C z DL-085. Doprecyzowano ochronę markera oraz walidację adresów repozytorium i karty.

- Revision 2 — 2026-12-27: właściciel zatwierdził poprawki R1-A–F z DL-084. Pierwsza próba ujawniła ryzyko zapisu do niewłaściwej karty i utraty markera. Zachowano zakres, kryteria A–E i podział odpowiedzialności.

- Revision 1 — 2026-12-27: pierwszy kontrakt. Weryfikacja tożsamości karty przed rozszerzeniem zapisu.

## Codex Delivery History

### Verification Result — M-005-TASK-009 / revision 1

- Outcome: changes-required
- Date: 2026-12-27
- Evidence: [DL-084](../../project/delivery-log.md#dl-084---m-005-task-009--revision-1). Przed próbami zmiany obejmowały 9 dozwolonych plików produkcyjnych i dwa dozwolone moduły URL. Bez osobnego raportu Cursor. Zmiany w architekturze i wcześniejsze zmiany planu zastane przed kontrolą. Testy dopisał Codex. Kontrakt rewizji 1 pozostaje zamrożony.
- Lokalnie: npm run build, npm run typecheck i git diff --check OK. Początkowo 411/416. Pięć odpowiedzi helpera ze starej atrapy nie zawierało metadanych. Codex uzupełnił atrapę i zachował osobny przypadek starego serwera z ponowieniem. Po dodaniu regresji w src/mcp-device.test.ts i src/mcp/{server,helper-routes,local-state}.test.ts npm test z dostępem do loopback 422/422. Pokryte m.in. nazwy A → B → C → A, druga karta, próg i przekroczenie 30 dni, uszkodzony JSON, wyczyszczenie dowodu i brak zapisów przy odczycie, 21 unikalnych kart, HTTPS z portem, formaty 1/2, odmowa i ponowienie, symlink, unieważnienie, obcy klient i skopiowany katalog.
- Próby niezależne po buildzie: w katalogu głównym node .local-data/verification/m005-task009-r1/http.mjs (live5.log), następnie w tym katalogu ../../../node_modules/.bin/vitest run (check.log, 13 nieudanych asercji z 32 razem z próbami pomocniczymi). Pliki tymczasowe poza Git. SQLite 012 → 013, syntetyczny klient MCP, HTTP localhost, Playwright i Chrome. Oba transporty MCP zwróciły 13 narzędzi, pełne instructions 3938 znaków. Odmowa bez linku, utworzenie i replay po zmianie nazwy z tym samym URL oraz zachowany snapshot. Ignorowanie X-Forwarded-Host, odrzucenie obcego origin 403. Bez zmian produkcji i bez prób TASK-010.
- R1-A (A, D1). W Chrome utwórz dwie różne karty o ID foo/bar i foo%2Fbar. Odczyt MCP drugiej zwraca jej ID i adres /projects/foo%252Fbar. Po wejściu pod ten adres panel pokazał pierwszą kartę. W drugą stronę one?two, a#b i foo/bar otwierają własne karty pod ścieżką z jednym encodeURIComponent, ale serwer zwraca null. W src/mcp/project-url.ts:29–55 uzależnić adres od rzeczywistej odwracalności trasy, zachować dokładne ID i null z objaśnieniem dla utraty tożsamości. Uwzględnić read, create, replay i helper. Bez zmian routera web.
- R1-B (C). W bazie z jednym linkiem Repozytorium https://git.example/Repo wejście https://git.example/group/../Repo zwróciło ok, 1 i ID tej karty. Również /Org/%2e%2e/Repo i /Org/./Repo zostały przyjęte. src/projects/repository-url.ts:95–125 traci niepoprawne segmenty i znaki sterujące zanim je sprawdzi. Odrzucać niedozwolone elementy na wejściu przed normalizacją, także końcowy LF i niejednoznaczny host SCP git@bad%40evil.test:Org/Repo. Oczekiwane invalid_input, bez echa. Pominąć niepoprawny zapisany link. Zachować prawidłowe warianty SSH, SCP i HTTP(S).
- R1-C (B, C, E). Na obu transportach protokół zwraca isError i tekst SDK Input validation error zamiast umówionego invalid_input dla read_project_card z poprawnym projectId i projectName null lub 5 oraz search_projects z repositoryUrl 4, pustym adresem albo dodatkowym kluczem obok query. W src/mcp/server.ts:146–189 i rejestracji obu narzędzi ujednolicić kontrakt na łączu i walidację, w tym dokładnie jedno kryterium wyszukiwania. Zachować restrykcje i dotychczasowe poprawne wywołania. Testować surowe odpowiedzi po negocjacji, także przy niewłaściwych typach i nadmiarowych polach.
- R1-D (D5 i D8, priorytet ochrony pliku). W pustym katalogu wywołaj request-bind dla p1, przed zgodą utwórz plik formatu 1 z ID different-card. Po zgodzie complete zwróciło bound i zastąpiło go markerem p1. W drugiej próbie po wiązaniu p1 i zleceniu przepięcia do p2 usunięto marker przed zgodą. Helper również zakończył przepięcie sukcesem. W src/mcp-device.ts:614–641, 864–884, 951–1015 porównanie zaczyna się dopiero podczas complete, a dwie niemal równoważne kontrole pomijają brak pliku. Zabezpieczyć stan od zgłoszenia przez ponowienia aż po zapis, w tym pojawienie się, zmianę i zniknięcie pliku. Przy konflikcie nie nadpisywać ani nie zgłaszać bound, nie dopuścić podpisu dla obcej karty. Zachować nowe wiązanie pustego katalogu, jawne przepięcie zgodnego markera i retry po naprawie. Nie zmieniać zakresu podpisu ani prywatnych kluczy.
- R1-E (D1). Dla formatu 2 z ID p1 readMarker zwraca valid m.in. dla https://pm.example/extra/../projects/p1, /projects/p1? i /projects/p1# na tym samym hoście oraz tabulatora wewnątrz ID w linku. src/mcp/project-url.ts:73–123 traci te informacje w new URL. Odrzucać dodatkowe segmenty, kontrolki i puste delimitery query/fragmentu w surowym adresie przed kanonizacją. Stosować tę samą granicę w markerze i pomocniku. Zachować dozwoloną zmianę hosta i portu przy zgodnym ID oraz kontrolę origin dla complete.
- R1-F (D7, E). W src/mcp/server.ts:623,649,661,1076 brakuje jednoznacznego powtórnego odczytu po odświeżeniu pliku i zatrzymania przy kolejnej zmianie. Opis po utworzeniu wymienia ID i nazwę słownie, bez dokładnego przykładu czterech kluczy. Instrukcje powinny prowadzić od wejścia w sesję przez odczyt markera w głównym katalogu, porównanie obu dostępnych adresów po tej samej kanonizacji, aż po ponowny odczyt aktualnej nazwy i pytanie w razie kolejnej zmiany. Zachować rozdzielenie roli agenta i helpera oraz limit 4096.
- Unchanged scope: rewizja 1 §A–E, bez modyfikacji panelu, autoryzacji bound i propose, bez direct, migracji, wdrożenia i pracy nad TASK-010. Codex odpowiada za testy. Poprawki dotyczą wyłącznie warunków zapisanych w kontrakcie.
- Verification after revision: Codex powtórzy R1-A–F, w tym dwa odrębne ID w panelu, rzeczywiste fałszywe trafienie, negatywne adresy i obsługę zmian podczas zgody. Powtórzy A–E, obie wersje MCP, status HTTP wiązania, podpis, ponowienie, formularze i initialize 2/4/13. Dotychczasowe próby nie potwierdzają pełnej macierzy formularzy 16 KiB, wszystkich stanów wycofania ani pełnej demonstracji działania instrukcji. Klienci docelowi po restarcie i próba Zimy mają osobne granice odbioru.
- Next action: decyzja właściciela o R1-A–F. Po zgodzie `cc-task-spec M-005-TASK-009` przygotuje rewizję 2, po implementacji `cc-task-verify`. M-005 in-progress, M-005-TASK-010 oczekuje.

### Verification Result — M-005-TASK-009 / revision 2

- Outcome: changes-required
- Date: 2026-12-27
- Evidence: [DL-085](../../project/delivery-log.md#dl-085---m-005-task-009--revision-2). Lokalna baza syntetyczna 012 → 013, HTTP MCP 2025-11-25 i 2026-07-28, Chrome, helper i niezależne próby Vitest. Panel otworzył właściwe foo/bar, dla dosłownego foo%2Fbar serwer zwrócił null. Próby z DL-084 dla obcego ID i usunięcia markera przy przepięciu przeszły.
- R2-A (D5/D8). Wyślij request-bind dla p1 w pustym katalogu. Zapisz {"format":1,"projectId":"p1"}, powtórz prośbę, zatwierdź i wykonaj complete. Wynik bound, plik zmieniony na format 2. W src/mcp-device.ts markerStillMatchesProof dopuszcza nowy plik o zgodnym ID. Zachować dowód braku przez ponowienia i restart, odmówić zapisu i aktywacji. W src/mcp/local-state.ts markerProofOf dał identyczny skrót dla plików jednobajtowych 0x80 i 0x81 wskutek dekodowania UTF-8. Porównywać surowe bajty od pierwszej prośby aż do zapisu. Codex przy ponownej weryfikacji dostosuje starszy test naprawy do przywrócenia faktycznego braku pliku.
- R2-B (C). W dist/projects/repository-url.js readRepositoryUrl dla https://git.example/Repo// oraz https://git.example/Repo/.git zwróciło klucz https://git.example/Repo. Sprawdzić puste segmenty przed usuwaniem końcówek. git@bad[host:Org/Repo dało niepoprawne https://bad[host/Org/Repo. Odrzucić wadliwy host SCP. Sprawdzić invalid_input i pomijanie wadliwego linku w bazie.
- R2-C (D1). readProjectCardUrl(raw, 'p1') w dist/mcp/project-url.js przyjęło https://pm.example:65536/projects/p1 oraz https://[bad/projects/p1. Sprawdzać poprawność hosta i portu również bez skonfigurowanego origin, zachować kontrolę surowej ścieżki. Próba dotyczy parsera.
- Next action: po zgodzie właściciela przygotować rewizję 3 w dotychczasowym zakresie. Po poprawkach ponowić A–E, w tym restart, pełną macierz 16 KiB i konfiguracje 2/4/13.

### Verification Result — M-005-TASK-009 / revision 3

- Outcome: changes-required
- Date: 2026-12-27
- Evidence: [DL-086](../../project/delivery-log.md#dl-086---m-005-task-009--revision-3). npm run build, npm run typecheck i git diff --check przeszły. npm test na loopback 422/423. Próby lokalne SQLite, HTTP MCP i Chrome na syntetycznych danych. Brak osobnego raportu Cursora. Zakres ustalony z kodu roboczego dev. Codex zmienił test naprawy i dodał regresję w src/mcp-device.test.ts.
- R3-A (D5/D8). Uruchom node_modules/.bin/vitest run src/mcp-device.test.ts. Test „preserves a marker created after initial validation during completion” w pustym katalogu po zgodzie wykonuje rzeczywisty odczyt readLocalRegistry i tuż po nim tworzy plik formatu 1 dla p1 przez wx. Helper zastąpił go formatem 2. Druga próba przy wejściu do readMarkerBytes dała sukces i format 2. W src/mcp-device.ts prepareApprovedMarker po markerStillMatchesProof pobiera nowe expectedBytes. storeBinding porównuje plik z tym późniejszym odczytem. Aż do ostatniej kontroli przed zapisem wymagaj zgodności z pierwotnym markerProof, także dla braku. W razie zmiany zachowaj plik, odmów aktywacji i zachowaj możliwość bezpiecznego ponowienia.
- R3-B (C). W search_projects z repositoryUrl równym ssh://git@git.example:443/Repo lub http://git.example:443/Repo wynik invalid_input, podczas gdy SSH z portem 444 dało ok i zero trafień. W src/projects/repository-url.ts publishedHttpsUrl wymaga parsed.port równego portowi wejściowemu po zmianie protokołu. Parser HTTPS usuwa domyślny port 443. Zachowaj jawny port 443 w kluczu i publikowanym adresie dla SSH i HTTP. Dopasuj te dwa warianty do siebie, odróżnij od domyślnego HTTPS i portu 444.
- Passed probes: plik o tym samym ID utworzony przed ponowieniem został zachowany. Osobne bajty 0x80 i 0x81 dały różne skróty. Repo//, Repo/.git i błędny host SCP dały invalid_input, Repo.git/ dało jedno trafienie. Parser karty odrzucił port 65536 i uszkodzony nawias hosta, przyjął 65535. Próba Chrome objęła zastrzeżone znaki ID. Dodatkowy Vitest 36/37 z drugą próbą R3-A.
- Unchanged scope: A–E, dotychczasowe uprawnienia, brak wdrożenia. Pełny odbiór po restarcie i kompletna macierz limitów pozostają otwarte.
- Verification after revision: powtórzyć oba momenty zmiany, sprawdzić brak aktywacji, ponowienie po naprawie, porty po stronie zapytania i bazy oraz plan A–E.
- Next action: zgoda właściciela na R3-A i R3-B, następnie cc-task-spec M-005-TASK-009, rewizja 4.

### Verification Result — M-005-TASK-009 / revision 4

- Outcome: changes-required
- Date: 2026-12-27
- Evidence: [DL-087](../../project/delivery-log.md#dl-087---m-005-task-009--revision-4). Roboczy dev po rewizji 3, bez osobnego raportu Cursora. Przegląd helpera i obu warstw wyszukiwania. npm run build i npm run typecheck przeszły. npm test na loopback 423/423, po dodaniu regresji Codexa 423/424. Dodatkowy Vitest 39/39. Syntetyczne SQLite, HTTP MCP obu wersji i panel Chrome. Bez produkcji.
- R3-A passed: zachowany dowód pierwszego zgłoszenia aż do storeBinding. Utworzenie pliku po odczycie rejestru i przy końcowej kontroli zachowało format 1. Usunięcie i zmiana bajtów przy końcowej kontroli dały odmowę i pusty rejestr. Przywrócenie pierwotnych bajtów pozwoliło ponowić complete.
- R4-A (C, niedomknięte R3-B). Uruchom node_modules/.bin/vitest run src/mcp/server.test.ts -t 'keeps explicit HTTP'. W czterech kartach umieść po jednym linku Repozytorium dla tej samej ścieżki /Repo i hosta git.example kolejno przez SSH :443, HTTP :443, domyślny HTTPS i SSH :444. W niezależnej próbie HTTP MCP z dodatkową kartą domyślnego HTTPS oba zapytania SSH i HTTP :443 zwróciły obie karty domyślnego HTTPS i żadnej z dwóch właściwych. Pole repositoryUrl poprawnie pokazało https://git.example:443/Repo. Kontrole domyślnego HTTPS i :444 dały prawidłowe ID.
- Required correction: src/mcp/server.ts przekazuje canonical.httpsUrl do searchProjectsByRepository w src/projects/repository.ts. Ponowne parsowanie usuwa 443 jako domyślny port HTTPS. Zachować klucz z protokołu źródłowego przez całe wyszukiwanie, także dla obu kierunków dopasowania SSH i HTTP. Używać publikowanego HTTPS wyłącznie do prezentacji. Domyślne HTTPS i jawne HTTPS :443 pozostają równoważne.
- Unchanged scope: A–E, brak zmian zasad autoryzacji i wdrożenia. Pełny restart klientów należy do TASK-010. Próby helpera wykorzystywały kolejne wywołania z dyskowym stanem. Granice 16384/16385 w create i write przeszły, pełna macierz pozostaje do odbioru.
- Verification after revision: powtórzyć test regresyjny, HTTP z oddzielnymi kartami, kontrole portów, ochronę markera i plan A–E.
- Next action: zgoda właściciela na R4-A przed przygotowaniem rewizji 5.

### Verification Result — M-005-TASK-009 / revision 5

- Outcome: accepted
- Date: 2026-12-27
- Evidence: [DL-088](../../project/delivery-log.md#dl-088---m-005-task-009--revision-5). Roboczy dev po rewizji 4. Bez osobnego raportu Cursora. W R4-A sprawdzono przekazanie canonical w server.ts i porównanie stored.key z wanted.key w repository.ts. Codex rozszerzył src/mcp/server.test.ts o przypadek jedynej karty HTTPS. Zmiany planu i architektury związane z opcjonalnym Cursorem pozostają poza odbiorem.
- Commands: npm run build, npm run typecheck, npm test na loopback 425/425 w 30 plikach, git diff --check, python3 .agents/scripts/validate-project-artifacts.py. Dodatkowe lokalne próby po buildzie w .local-data/verification/m005-task009-r2 (katalog roboczy od rewizji 2, poza Git). node r5.mjs oraz node r5.mjs C z katalogu prób odtwarzają macierze §R4-A. node r5all.mjs sprawdza HTTP i panel. Z tego katalogu ../../../node_modules/.bin/vitest run --config r5.config.mjs 114/114, w tym powtórzenia testów projektu.
- A: migracja lokalnej kopii syntetycznej 012 → 013, localhost, ochrona przed nagłówkami proxy, testy HTTPS z portem. Chrome otworzył właściwe karty z długim ID, spacją, ukośnikiem, ? i #. Dla dosłownego foo%2Fbar serwer zwrócił null. Odmowa bez linku, zatwierdzenie i replay z tą samą trasą po zmianie nazwy.
- B: src/mcp/server.test.ts i próba SQLite sprawdziły nazwy bieżące i dawne, odrębne ID, powrót nazwy, granicę 30 dni z dokładnością 1 ms, wadliwe i usunięte dowody. Porównanie tabel po odczytach bez zmian. Brak ekspozycji treści logu.
- C: 14 zapytań HTTP MCP na dwóch syntetycznych bazach. A i B zwróciły dokładnie ID A i B oraz HTTPS z :443. C zwróciło C, D wyłącznie D. W bazie tylko z C zapytania A, B i D dały zero. Domyślne HTTPS, HTTPS :443, SSH :22 i HTTP :80 dały C w obu bazach. Sprawdzono URL, outcome, totalMatches, truncated i komplet ID. Vitest obejmuje też 21 kart, podwójne linki, nazwy i błędne argumenty. Porównanie lokalne bez wywołań Git i sieci.
- D: src/mcp-device.test.ts, helper-routes.test.ts, local-state.test.ts oraz dodatkowy Vitest. Zgoda, odmowa, podpis, kopia, cofnięcie, zastąpienie, format 1/2 i brak metadanych. Późne utworzenie, zmiana i usunięcie pliku zatrzymały wiązanie. Dwa nowe procesy Node z tym samym stanem na dysku i syntetycznym statusem zgody odmówiły nadpisania pliku i po przywróceniu braku zakończyły migrację do formatu 2.
- E: oba transporty MCP, konfiguracje 2/4/13, 3998 znaków w pełnej konfiguracji przy limicie 4096. Dla create i write powtórzono próby z wielobajtowym wypełnieniem o rozmiarze całego formularza 16383 i 16384 bajtów oraz odmowę przy 16385. Zachowane dotychczasowe formularze, prawa bound/propose i mechanizm ponowienia.
- Limitations: odbiór lokalny na danych syntetycznych. Zachowanie klientów natywnych po restarcie i w nowych sesjach sprawdza TASK-010. Przed produkcją obowiązuje próba DL-083 na izolowanej Zimie.
- Delivery decision: przyjęto A–E i zamknięto R4-A z DL-087. W razie braku dowodów lub sprzecznych kandydatów agent pyta właściciela.
- Next action: cc-task-spec M-005-TASK-010. M-005 pozostaje w toku.
