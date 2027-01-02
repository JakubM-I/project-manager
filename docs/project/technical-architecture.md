---
artifact: technical-architecture
version: 1
status: ready-for-implementation-planning
stage: architecture
created: 2026-12-12
updated: 2026-12-27
sources:
  - docs/project/functional-spec.md
  - docs/project/design-source/
  - docs/project/assets/
  - ../ai-playground/index.html
  - ../ai-playground/app.js
  - https://nodejs.org/en/about/previous-releases
  - https://vite.dev/guide/
  - https://ts.sdk.modelcontextprotocol.io/v2/serving/express
  - https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28
  - https://ts.sdk.modelcontextprotocol.io/v2/servers/elicitation
  - https://learn.chatgpt.com/docs/extend/mcp?surface=cli
  - https://learn.chatgpt.com/docs/app-server
  - https://code.claude.com/docs/en/mcp
  - https://github.com/WiseLibs/better-sqlite3
  - https://lucide.dev/guide/react
  - https://fontsource.org/fonts/inter
  - https://playwright.dev/docs/browsers
  - https://sqlite.org/backup.html
  - https://caddyserver.com/docs/automatic-https
  - https://www.zimaspace.com/docs/zimaos/app-store/paperless-ai-install
related:
  - docs/project/brief.md
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
  - docs/project/design-brief.md
  - docs/project/screen-spec.md
  - docs/project/design-system.md
  - docs/project/asset-manifest.md
stack:
  application: [TypeScript, React, Vite, Node.js 26 LTS, Express 5, MCP TypeScript SDK v2]
  data: [SQLite, better-sqlite3, versioned SQL migrations]
  infrastructure: [macOS development, Docker Compose on Zima, LAN HTTPS]
  testing: [Vitest, Playwright, axe-core, real MCP client]
tags: [local-first, mcp, sqlite, zima]
---

# Technical Architecture: Project Manager

## Architecture Summary

Projektowana jest jedna aplikacja TypeScript. React obsługuje zatwierdzony panel, a serwer Node udostępnia jego wewnętrzny interfejs JSON i lokalny MCP. Oba wejścia używają tych samych usług domenowych i bazy SQLite. Na Macu aplikacja działa pod adresem loopback. Na Zimie ten sam serwer i zbudowany panel działają w jednym kontenerze aplikacji, z trwałą bazą i wejściem HTTPS z sieci lokalnej.

## Source Repository Findings

- Repozytorium Project Managera ma specyfikacje, SVG znaku i favicony oraz makiety z MagicPath w React i CSS. Brakuje rusztowania aplikacji, zależności i testów uruchomieniowych. W makietach stan i dane są demonstracyjne. Do implementacji przechodzą układy, tokeny, zatwierdzone zasoby i zachowania ze specyfikacji.
- Sąsiedni `ai-playground` udostępnia panel tematów w HTML, CSS i JS. Dane są wpisane do skryptu. Wzorzec przeglądu i filtrowania jest użyteczny jako kontekst produktu. Ten kod nie dostarcza warstwy zapisu, dostępu ani wdrożenia dla nowego projektu.
- DevBase i n8n są odniesieniami dla lokalnego sposobu pracy. W katalogach projektów i sprawdzonych wpisach DevBase nie znaleziono ich konfiguracji wdrożenia na Zimie. Właściciel potwierdził, że Zima zostanie przygotowana w fazie drugiej. Lokalna próba nie wymaga infrastruktury Zimy.

## Technical Requirements Derived From Product And Design

| Źródło | Wymaganie dla architektury |
| --- | --- |
| AC-001–AC-008, S-001–S-003 | Wspólne modele odczytu dla statusu, następnego kroku, postępu i dat. Autor i czas dla bieżącego stanu, ukończenia kroku i historii. Osobne stany ładowania, błędu i pustych danych. |
| AC-009, AC-012, AC-017–AC-019 | Ponowienie operacji musi być rozpoznawalne. Konflikt zachowuje nowszą wartość. Kolejność kroków jest niezależna od ID i wersji kroku. Zapis karty i powiązanie katalogu mają osobne wyniki. |
| AC-010–AC-013, AC-020–AC-023, S-004 | Kontrola tożsamości i zakresu zapisu na serwerze. Potwierdzenie konkretnej zmiany w kliencie agenta. Jedno aktywne powiązanie na katalog. Skopiowany identyfikator pozwala znaleźć źródło, a samodzielny zapis zależy od zweryfikowanego powiązania. |
| AC-014–AC-015 | Próba na Macu z faktycznym klientem MCP. Przeniesienie rejestru na Zimę zachowuje ID i historię. Panel i MCP są dostępne po restarcie i przy wyłączonym Macu. |
| A-001–A-005, design system | Znak i favicon z repozytorium, lokalne ikony i font, responsywność i dwa motywy. Panel działa po otwarciu z LAN także bez dostępu do zewnętrznych usług. |

## Stack Decision

### Selected Stack

- **Aplikacja** — Node.js 26 LTS, npm z lockfile, TypeScript, Express 5, React, Vite, React Router i CSS z tokenami. Walidacja wejścia i współdzielone kształty komunikatów przez Zod.
- **Dane** — SQLite przez `better-sqlite3`, migracje SQL numerowane i wersjonowane. Sprawdzić dostępność lub działający build sterownika na macOS arm64 i docelowym Linuxie w pierwszym etapie technicznym.
- **MCP** — oficjalny TypeScript SDK v2, jeden endpoint Streamable HTTP i jeden kontrakt narzędzi dla wszystkich klientów. Osobne konfiguracje Codexa i Claude Code różnią się podłączeniem, a logika uprawnień, danych i zapisu pozostaje wspólna.
- **Zasoby** — `lucide-react` z importem używanych ikon oraz Inter WOFF2 z `@fontsource-variable/inter`, z podzbiorami łacińskimi potrzebnymi do polskich znaków. Oba zasoby dostarcza build panelu.
- **Utrzymanie i weryfikacja** — Vitest, Playwright, axe-core i lokalna próba najpierw z Codexem. Docker Compose i prywatne HTTPS w drugiej fazie na Zimie.

### Rationale

- Node 26 jest lokalnie dostępny, a aktualna poprawka LTS będzie przypięta tak samo na Macu, w CI i w obrazie. Wspólny język ułatwia utrzymanie kontraktów panelu i MCP. Vite i React pasują do interakcji oraz lokalnych makiet. Express ma udokumentowaną ścieżkę montażu SDK MCP.
- SQLite odpowiada jednemu właścicielowi i jednemu procesowi zapisującemu. Spójna kopia bazy upraszcza przeniesienie. Osobne wersje pól pozwalają obsłużyć współbieżne zapisy bez blokowania całej karty przy niepowiązanych zmianach.
- Panel i API działają pod wspólnym adresem. Klienci MCP używają osobnego punktu wejścia i własnych poświadczeń. Kontener może działać bez procesu Vite i bez otwartego edytora.

### Alternatives Considered

- PostgreSQL zwiększa koszt operacyjny w V1. Ponowne rozważenie ma sens przy wielu procesach zapisujących lub odrębnych wymaganiach operacyjnych.
- SSR na serwerze nie wnosi istotnej wartości dla prywatnego panelu. Wybrany build statyczny wystarcza do trzech interaktywnych widoków.
- OAuth dla delegowanych urządzeń wymagałby serwera autoryzacji lub zewnętrznego dostawcy. Na potrzeby lokalnych, zaufanych klientów wystarczają odwoływalne poświadczenia wydawane przez właściciela. Klient wymagający wyłącznie OAuth wymaga ponownego rozpatrzenia tego założenia.

## Application Structure

- **Web** obsługuje Dashboard, Wszystkie projekty i Kartę projektu. Utrzymuje dane wyświetlane i niezapisane formularze oddzielnie. Po potwierdzonym zapisie pobiera aktualny stan, a po konflikcie pokazuje nowszą i wprowadzoną wartość. Zmiany MCP są widoczne po ponownym pobraniu danych.
- **HTTP i MCP** walidują wejście i ustalają tożsamość dla usług. Ich adaptery nie zapisują bezpośrednio do tabel. Błąd usługi zachowuje to samo znaczenie w obu kanałach.
- **Usługi domenowe** prowadzą projekty, kroki, historię, zapisy chronione potwierdzeniem i powiązania. Czytelnicy dashboardu oraz karty korzystają z tych samych reguł następnego kroku i ostatniej aktywności.
- **SQLite i administracja** odpowiadają za transakcje, migracje, sesje, rejestr poleceń, kopie oraz operacje konfiguracji właściciela. Małe polecenie lokalne do powiązań weryfikuje katalog po stronie urządzenia. Serwer Zimy nie odczytuje repozytoriów użytkownika.
- V1 nie wymaga synchronizacji offline, kolejki zdarzeń ani połączeń działających w tle. Końcowy stan i informacja o błędzie są pobierane z aplikacji przed pokazaniem wyniku.

```mermaid
flowchart LR
  Browser["Przeglądarka właściciela"] --> Web["Panel i wewnętrzne HTTP"]
  Agent["Zaufany klient MCP"] --> MCP["MCP: odczyt, zapis, potwierdzenie"]
  Agent --- Local["Odwołanie w katalogu i lokalna rejestracja"]
  Web --> Services["Usługi domenowe i autoryzacja"]
  MCP --> Services
  Local --> MCP
  Services --> DB[("SQLite na trwałym dysku")]
  DB --> Backup["Spójne kopie poza wolumenem aplikacji"]
```

## Data Architecture

- Projekt ma stałe ID UUID, opis i szczegóły, status, bieżący stan, uporządkowane kroki i odnośniki. Powiązanie z projektem źródłowym jest referencją po ID. Krok ma własne stałe ID. Kolejność i wykonanie są niezależnymi danymi. Następny krok i liczniki wynikają z listy kroków.
- Bieżący stan i wykonanie kroku zachowują autora oraz czas. Historia zachowuje autora, treść, datę i wersję pierwotną po korekcie. Projekcje dashboardu wykorzystują potwierdzone zapisy. Czas bazowy jest w UTC. Panel formatuje go po polsku w strefie właściciela, domyślnie Europe/Warsaw.
- Przy zapisie sprawdzana jest wersja zmienianego pola, wersja kroku lub wersja kolejności, zależnie od operacji. Serwer sprawdza aktualny status projektu w tej samej transakcji, która zapisuje efekt. Właściciel może zachować swoją wersję po porównaniu, składając nowy zapis na podstawie pokazanej wersji.
- Klucz ponowienia jest powiązany z uwierzytelnionym klientem i operacją. Wynik, zmiany domenowe i odpowiednie wpisy aktywności utrwalają się atomowo. Ponowienie tego samego polecenia zwraca poprzedni rezultat. Zmienione dane pod tym samym kluczem są odrzucane. W szczególności nie powstaje drugi projekt po utracie odpowiedzi.
- Włączyć klucze obce, WAL na lokalnym systemie plików i ograniczony czas oczekiwania na blokadę. Schemat i migracje są wersjonowane. Start po błędzie migracji zatrzymuje zapisy. Brak trwałego usuwania projektów i eksportu z panelu odpowiada zakresowi V1.
- Kopie tworzyć przez mechanizm spójnego snapshotu SQLite. Przeniesienie na Zimę zachowuje ID, dane, historię i referencje. Sesje przeglądarki i oczekujące potwierdzenia nie są przenoszone jako aktywne. Szczegóły rotacji poświadczeń i zakres kopii operacyjnej opisać razem z procedurą odtworzenia. [SQLite Online Backup API](https://sqlite.org/backup.html)

### Log zmian projektu i retencja (2026-12-27)

M-005-TASK-008 realizuje AC-026 i AC-027. Migracja 013 dodaje pustą tabelę SQLite z indeksem czasu zapisu i indeksem projektu, rodzaju zmiany i czasu. Warstwa repozytoriów dopisuje zmiany elementów w transakcji polecenia. Źródło i autor pochodzą z sesji lub uwierzytelnionego klienta MCP. Zapisujemy tylko jawnie wybrane dane domenowe. Log dziedziczy ochronę i kopie bazy. Proces serwera po migracjach i co 24 godziny usuwa pozycje starsze niż 30 × 24 godziny UTC. Kopie mają osobną retencję. Brak nowej usługi, narzędzia MCP i zmian wizualnych.

**Kolejność względem ADR-004 i R-02.** W TASK-008 zachować obecne poświadczenia i potwierdzenia. W M-005-TASK-009 przygotować marker formatu 2 i rozpoznawanie karty. Dopiero M-005-TASK-010 zmieni domyślną autoryzację zgodnie z [decyzjami właściciela](../mcp-autonomous-writes.md#41-zapis-i-formularz). Serwer nie potwierdzi wtedy katalogu dla direct. Właściciel akceptuje ryzyko skopiowania markera. Powiązania bound zachowują własne kontrole. Wygasły wpis logu nie stanowi dowodu nazwy.

### Tryb direct (2026-12-27)

M-005-TASK-010 realizuje AC-028 i AC-029. Domyślny `direct` opiera się na aktywnym tokenie, dokładnym ID i bieżącej nazwie karty. Nazwa chroni przed pomyleniem karty i nie jest poświadczeniem. Token, nazwa, status i wersja są sprawdzane ponownie w transakcji zapisu. `bound` ma te same reguły formularza i dodatkowo wymaga poświadczenia. Wywołanie z poświadczeniem i bez trybu pozostaje `bound`. Zapis `direct`, który wymaga decyzji, otwiera formularz w trybie `propose`, więc schemat bazy się nie zmienia. Po wdrożeniu zastępuje to wymóg poświadczenia z ADR-004 dla zwykłych zapisów. ADR-004 nadal opisuje `bound`.

## API, Contracts, And Integration Boundaries

- Wewnętrzny JSON dla panelu obsługuje projekcje dashboardu i listy, kartę oraz osobne operacje modyfikacji statusu, pól projektu, kroków i historii. Żądania mutacji przechodzą jedną walidację po stronie serwera. Korzysta z niej też MCP.
- MCP udostępnia wyszukanie projektu, odczyt pełnego kontekstu po ID, zapis postępu, aktualizację bieżącego stanu, wykonanie istniejącego kroku i ścieżki wymagające polecenia lub potwierdzenia. Kontrakty zwracają rozróżnialne wyniki dla nieznanego ID, konfliktu, odmowy, oczekiwania na właściciela i braku potwierdzenia zapisu. Brak obsługi potwierdzenia jest zgłaszany przed zapisem. Rozszerzenia transportu sprawdzić w kompatybilności z klientem. [MCP Streamable HTTP i wersje protokołu](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28)
- **Klienci MCP** — pierwszy lokalny przebieg z Codexem na Macu, z aplikacją desktopową jako domyślną powierzchnią próby i CLI do diagnostyki. Właściciel odebrał Claude Code na Zimie (DL-080). Integracja MCP Cursora jest zaplanowana na później (DL-081). Dokumentacja Codexa i Claude Code potwierdza dostępne opcje połączenia i interakcji. Działanie wybranego trybu, przekazywanie tokenu i faktyczne wyświetlenie potwierdzenia dla każdego podłączanego klienta sprawdzić empirycznie. [Codex MCP](https://learn.chatgpt.com/docs/extend/mcp?surface=cli) · [Claude Code MCP](https://code.claude.com/docs/en/mcp)
- **Dalsi klienci** — można podłączyć narzędzie, gdy ma dostęp sieciowy do usługi, obsługuje wspólny transport i uzyska poświadczenie właściciela. Zakres włącza się na podstawie sprawdzonych możliwości. Odczyt wymaga uwierzytelnienia. Samodzielny zapis wymaga również zweryfikowanego kontekstu katalogu lub jawnego wskazania zgodnego z F-005. Operacja wymagająca potwierdzenia jest dostępna po sprawdzeniu, że host prezentuje ją człowiekowi. Kolejna integracja powinna korzystać z konfiguracji i testów zgodności. Ewentualny adapter transportowy należy utrzymać poza usługami domenowymi i dodać tylko przy wykazanej potrzebie.
- **Powiązanie katalogu** — proponowany plik `.project-manager.json` zawiera wersję formatu i ID projektu. Lokalna rejestracja poza repozytorium wiąże go z urządzeniem, kanoniczną ścieżką i tożsamością katalogu w systemie plików. Sam plik służy do odczytu karty źródłowej po uwierzytelnieniu. Jawne ponowne powiązanie zmienia tylko wskazany katalog. Nowe urządzenie, kopia, utrata rejestracji lub nierozpoznana zmiana katalogu wymagają nowego jawnego wyboru przed samodzielnym zapisem.
- Zaufane narzędzie lokalne sprawdza aktualny katalog i wystawia krótkotrwałe, podpisane poświadczenie dla klienta, projektu, operacji i wyzwania serwera. Klucz urządzenia i ścieżki zostają lokalnie. Serwer weryfikuje je publicznym kluczem zarejestrowanego urządzenia i sprawdza aktywność powiązania przy każdym zapisie. Samo ID oraz ścieżka w argumentach narzędzia MCP nie potwierdzają katalogu. Rejestrację urządzenia i ustanowienie lub zmianę powiązania zatwierdza właściciel w zaufanej interakcji. Przy niezgodności pliku i rejestracji zapis zostaje zablokowany do ponowienia powiązania, zgodnie z AC-018.

### ADR-004 — korekta granicy zaufania po odbiorze Zimy (2026-12-19)

- Właściciel zaakceptował zaufanie do lokalnego agenta i narzędzia identyfikującego jego katalog pod warunkiem wcześniej zatwierdzonego, konkretnego powiązania z kartą. Produkcyjny MCP na Zimie pozostaje wspólnym transportem HTTP z tokenem klienta, tak jak w DevBase.
- Weryfikacja dotyczy aktywnego lokalnego powiązania, którego identyfikator oblicza narzędzie na urządzeniu klienta z rzeczywistego katalogu roboczego procesu, kanonicznej ścieżki i tożsamości systemu plików. Narzędzie uruchamia się z katalogu rozmowy; nie przyjmuje dowolnej ścieżki jako argumentu do poświadczenia. Nie używa `INIT_CWD`. Model korzysta z tej samej procedury w każdej świeżej rozmowie. MCP `roots` nie jest wymagane, ponieważ Codex Desktop i CLI go nie deklarowały, a Zima nie ma dostępu do systemu plików Maca.
- Zatwierdzony model zakłada zaufanego lokalnego agenta działającego w swoim katalogu. Złośliwy proces posiadający dostęp do lokalnego klucza lub zdolny świadomie uruchomić narzędzie w innym powiązanym katalogu nie jest odrębnym, izolowanym podmiotem. Poświadczenie określa lokalne powiązanie katalogu, a nie niezależny dowód tożsamości rozmowy Codexa. Chroni przed rutynowym pomyleniem karty, kopią katalogu i ponowieniem poświadczenia.
- Rozdzielenie maszyn jest wymagane: urządzenie klienta trzyma klucz prywatny, rejestr lokalnych ścieżek i marker; Zima przechowuje publiczny klucz, decyzje właściciela, nieprzezroczystą tożsamość katalogu, aktywne powiązanie i wyzwania. Pomocnik komunikuje się przez prywatny HTTPS i token klienta. Nie otwiera pliku SQLite Zimy przez udział sieciowy. Właściciel zatwierdza konkretny wniosek na Zimie w istniejącej administracyjnej interakcji z weryfikacją hasła; lokalne zakończenie powiązania następuje po potwierdzonym wyniku z serwera.
- Weryfikacja podpisu, zgodności urządzenia, aktywności powiązania, klienta, ID projektu, celu operacji oraz jednorazowego wyzwania pozostaje obowiązkowa. Dopiero obowiązujące poświadczenie umożliwia zwykłe aktualizacje projektu planowanego lub w realizacji (M-004-TASK-003). Zmiana statusu i zapisy w projektach wstrzymanych lub zakończonych nadal podlegają AC-021.

- W sesji bez weryfikowalnego powiązania jawny wybór właściciela może wskazać projekt dla tej sesji. Taki wybór nie nadpisuje pliku ani powiązania urządzenia. Polecenie utworzenia i powiązanie katalogu są osobnymi operacjami. Serwer przechowuje referencję źródła po ID, a klient może otworzyć historię źródła osobno.

### Rozszerzenie MCP o linki — decyzja 2026-12-20

- AC-024 rozszerza zaakceptowane mechanizmy MCP M-004 o linki. `project_link` nadal przechowuje uporządkowaną listę etykiet i adresów, a tekst sekcji i linki współdzielą wersję `details`. Mutacja linku operuje na konkretnej pozycji i oczekiwanej wersji całej sekcji, korzysta ze wspólnej walidacji etykiet i znormalizowanych HTTP/HTTPS, wspólnej transakcji pola oraz rejestru poleceń. Inne linki i tekst szczegółów są zachowane. Dodanie nie może nadpisać istniejącego odnośnika; przy niejednoznacznym celu trzeba poprosić o wyjaśnienie. Odczyt MCP udostępnia wersję i metadane szczegółów. Skutek i autor są widoczni w istniejącej sekcji S-003.
- Operacja linku rozróżnia dodanie od zmiany i usunięcia. Dodanie w trybie `bound` do `planned`/`active` wymaga prawidłowego świeżego poświadczenia celu; każda zmiana/usunięcie wymaga natywnego formularza R5, również przy aktywnym projekcie. Pozostałe granice pozostają zgodne z AC-021 i ADR-003/004. Podpis, request state i rejestr wiążą dokładną operację, akcję, propozycję, wersje, klienta i projekt; przy niezgodnym wznowieniu zastosować przyjęte reguły R2–R5 i R2-A M-004-TASK-004. Identyczną skuteczną operację można ponowić bez nowego podpisu lub zgody; konflikt i odmowa nie zmieniają danych. Nowe cele podpisu muszą być obsługiwane również przez lokalnego pomocnika.
- Opcjonalne linki przy `create_project` są częścią normalizowanej propozycji, formularza i atomowego zapisu tworzenia. Zachować rejestr `project_create_command`, niezmienny snapshot i dotychczasowe odciski żądań bez linków. Pierwotne linki są zapisane w porządku jawnym, a stan początkowej wersji `details` ma semantykę 0; autor wynika z utrwalonego utworzenia. Dalsza edycja korzysta z istniejącej wersji i autorstwa pola. Jeżeli rozszerzenie ograniczenia operacji w rejestrze wymaga migracji, stosuje się kolejną migrację z zachowaniem wszystkich istniejących danych, aktywnych powiązań i rejestrów potwierdzeń. Nie zmienia się granicy uprawnień innych pól.

### Uzupełnienie rejestracji i historii w M-005 (2026-12-20)

- Reguły jakości treści są wspólne dla klientów i znajdują się w instrukcjach MCP oraz opisach narzędzi `create_project`, `append_history_entry` i `update_current_state`. Istniejące tekstowe pola przechowują nowe linie; panel zachowuje je w widoku. Używać czytelnych akapitów i krótkich list w zwykłym tekście.
- Opcjonalne `plan` i `steps` przy tworzeniu należą do normalizowanego payloadu, natywnego formularza i atomowej transakcji tworzenia. Wykorzystują dotychczasowe tabele pól i kroków, wersje początkowe, autora z uwierzytelnionego klienta i rzeczywisty czas zapisu. Stan początkowy wykonanych kroków opisuje potwierdzone wykonanie, a metadane czasu dotyczą rejestracji. Zachować odciski żądań bez nowych pól oraz niezmienny snapshot przy ponowieniu. M-005-TASK-007 rozszerza tę transakcję o historię początkową.
- **M-005-TASK-007.** Osobne `append_history_entries` stosuje wzorzec chronionej komendy `update_project_context` z własnym celem poświadczenia, jednym potwierdzeniem i jednym wynikiem całej listy. Zapis początkowy i zbiorczy korzystają ze wspólnej walidacji oraz zapisu osobnych wpisów w transakcji wywołującego. Migracja 012 dodaje opcjonalny czas wydarzenia UTC. Historia korzysta z czasu wydarzenia lub zastępczo czasu zapisu, malejąco, następnie ID rosnąco. Rejestr aktywności mierzy rzeczywisty czas operacji. Zachować stare wyniki ponowień, dane i logiczne usunięcia. Kontrakt MCP rozszerza się z 12 do 13 narzędzi.
- Usuwanie wpisu historii stanowi odrębną chronioną komendę panelu z dokładnym ID wpisu i oczekiwaną wersją. Wymaga sesji właściciela i dotychczasowych kontroli mutacji, transakcji, ochrony przed konfliktem oraz idempotencji. Usunięcie logiczne zachowuje zapis decyzji i możliwość bezpiecznej odpowiedzi na ponowienie dawnego polecenia. Wspólne projekcje historii i aktywności pomijają usunięty wpis i jego korekty. Usunięty wpis nie jest dostępny do ponownej korekty; ponowienie starego polecenia nie wskrzesza wpisu. Nie udostępnia się operacji usuwania historii przez MCP.

### Uzupełnianie istniejącej karty przez MCP — 2026-12-22

- AC-025 wprowadza `update_project_context` jako odrębną chronioną komendę do opcjonalnej zmiany `description` i `plan` oraz dołączenia uporządkowanych brakujących kroków `open`/`done`. Wzorzec formularza i autoryzacji jest wspólny z uzgodnionymi zapisami M-004; każda propozycja wymaga decyzji właściciela, niezależnie od statusu i trybu. `bound` używa nowego, odrębnego celu poświadczenia `update_project_context`, który musi być dostępny również w helperze; `propose` nie ustanawia powiązania. Odczyty MCP udostępniają dodatkowe wersje `description`, `plan` i `stepOrder` obok wcześniejszych danych.
- Użyć istniejącej walidacji tekstu i kroków, `project_field_version`, `project_step`, `project_step_order` oraz rejestru `project_field_command` pod odrębną nazwą operacji z własnym typowanym snapshotem całej aktualizacji. Schema 010 już dopuszcza nowe nazwy operacji. Modyfikacja wielu pól, dopisanie kroków, rejestr wyniku i użycie potwierdzenia stanowią jedną transakcję; konflikt choćby jednego pola lub kolejności wstrzymuje całość. Zmiana tekstu podnosi odpowiednią wersję pola tylko gdy wartość się zmieniła. Dopisanie grupy kroków zwiększa wersję kolejności raz, nowe kroki otrzymują stabilne ID, wersję 0 i metadane rzeczywistego autora oraz czasu. Wykonane kroki zapisują metadane rejestracji wykonania. Istniejące kroki są zachowane.
- Odcisk propozycji obejmuje klienta, dokładne ID, operację, jawne pola, wartości, wersje i kolejność nowych kroków. Natywny formularz ujawnia wartości obecne i proponowane oraz nowe kamienie ze stanami. Wynik replay opiera się na utrwalonym efekcie, aktualna karta jest osobnym odczytem. Duplikat pozycji/konflikt wersji lub brak efektu jest rozróżnialny i nie tworzy zapisu sukcesu. Zachować bezpieczeństwo i zgodność zapisów sprzed rozszerzenia. Nie zmieniać panelu ani zasad jego zapisów.

## Authentication, Authorization, And Security

- **Właściciel w panelu** — jedno konto lokalne, uruchamiane przez polecenie administracyjne. Hasło jest weryfikowane bez przechowywania postaci jawnej, z użyciem solonego scrypt. Losowa sesja serwerowa jest przekazywana w ciasteczku `HttpOnly`, `SameSite` i `Secure` na Zimie. Mutacje przeglądarki mają kontrolę origin i ochronę CSRF. Brakuje publicznej rejestracji.
- **Agent** — odwoływalny token przypisany do zaufanego klienta z nazwą pokazywaną przy wpisach. Źródło i autor zapisu wynikają z uwierzytelnienia. Token ma wyłącznie operacje dopuszczone przez specyfikację. Właściciel zarządza tokenami spoza narzędzi MCP. Sekrety i tokeny pozostają w przeznaczonych do tego plikach lub magazynie systemowym. Żądania MCP przechodzą kontrolę Host i Origin przed obsługą SDK.
- **Potwierdzenie w kliencie agenta** — zaufany klient musi pokazać faktyczny formularz właścicielowi i zwrócić potwierdzenie protokołem MCP. Reguła dotyczy również czynności wymagających jawnego działania właściciela, takich jak wybór projektu dla niepowiązanej sesji, utworzenie projektu i zmiana powiązania. Serwer wiąże oczekujące potwierdzenie z klientem, projektem lub danymi nowego wpisu, operacją, wersjami danych i terminem ważności. Akceptacja dotyczy tej treści jeden raz. Odmowa, brak odpowiedzi, powtórzenie użytego potwierdzenia lub zmiana danych przed zapisem nie uprawniają do nowego zapisu. Identyczne ponowienie zatwierdzonej i wykonanej operacji zwraca dotychczasowy wynik. Dowolne pole wypełnione przez model nie stanowi potwierdzenia. Serwer polega na zaufanym hoście klienta przy ustaleniu, że odpowiedź pochodzi od człowieka. Bezpośrednie polecenie może zostać użyte tam, gdzie specyfikacja je dopuszcza, jeśli host przekazuje wiarygodny kontekst tego polecenia. W przeciwnym razie używa się formularza. Wstrzymany i Zakończony zawsze wymagają potwierdzenia konkretnej zmiany, zgodnie z AC-021. [MCP Elicitation](https://ts.sdk.modelcontextprotocol.io/v2/servers/elicitation) · [Codex App Server](https://learn.chatgpt.com/docs/app-server)
- Tożsamość środowiska, stan wpisu i token są sprawdzane przed ujawnieniem danych lub dokonaniem zapisu. Dane tekstowe trafiają do panelu jako tekst, a linki mają walidowany schemat. Odpowiedzi i logi błędów nie ujawniają poświadczeń ani treści projektów.
- Mac nasłuchuje na loopback. Zima udostępnia wejście HTTPS tylko w sieci lokalnej. Backend znajduje się za prywatnym wejściem proxy, bez niezabezpieczonego portu aplikacji w LAN. Certyfikaty muszą być zaufane przez używane przeglądarki i klienta MCP.

## UX And Design-System Implementation Constraints

- Zatwierdzone S-001–S-003, VR-001–VR-007, CSS i tokeny z `design-source/pm.css` są referencją. Zachować priorytet stanu i następnego kroku, powrót do właściwego widoku, wyróżnienie agenta, pokazanie „Na podstawie” i kopiowanie ID w bezpiecznym kontekście przeglądarki. S-004 pozostaje interakcją w kliencie agenta.
- Znak A-001 i favicon A-002 wykorzystują SVG już zapisane w repozytorium. Zestaw Lucide realizuje A-003, a lokalny Inter z przypiętej zależności A-004. Oba są budowane z panelem i dostępne bez żądań do CDN. Ikony akcji dostają dostępne nazwy, dekoracyjne są ukryte dla czytników.
- Układ działa przy 390 px, w okolicy 768 i 1280 px oraz na 1440 px, w trybie jasnym i ciemnym. Sprawdzić kontrast w renderze, fokus, obszary dotyku i obsługę reduced motion. Zmianę kolejności kroków da się wykonać z klawiatury przez menu. Konflikt pokazuje obie wartości, autora i czas nowszego zapisu.

## Validation, Testing, And Quality Strategy

| Test Layer Or Check | Owner | Scope | Evidence It Must Produce | Runs When | Related AC/Risk |
| --- | --- | --- | --- | --- | --- |
| Jednostkowe i domenowe, Vitest | Cursor | Następny krok, status i przejścia uprawnień, projekt źródłowy, próby wygaśnięcia potwierdzenia | Wynik regresji deterministycznych | Na bieżąco i w CI | AC-002, AC-004, AC-006, AC-010, AC-021–AC-024 |
| Integracyjne, rzeczywisty SQLite w świeżym katalogu | Cursor, niezależna weryfikacja Codex | HTTP i MCP trafiają do tych samych danych. Konflikt wersji, korekta, utworzenie i ponowienie, odmowa i zapis przy zmianie statusu | Wynik testów z dwoma klientami, jeden trwały rezultat na polecenie | Gdy pojawi się warstwa zapisu i w CI | AC-003, AC-007–AC-012, AC-016–AC-021 |
| Kontrakt MCP i demonstracja na kliencie | Codex, odbiór właściciela | Negocjacja protokołu, odczyt, dialog akceptacji i odmowy, brak obsługi i wygasłe potwierdzenie, próba zapisu z kopii przed powiązaniem, dwa jawnie powiązane katalogi, nowa sesja i pochodzenie zapisu | Odpowiedzi klienta, widoczny formularz, wynik zapisu albo potwierdzenie braku mutacji | Wczesny test zgodności, później próba na Macu | AC-013–AC-014, AC-018, AC-021–AC-024 |
| E2E, Playwright | Codex | Dodanie, dashboard, filtr, powrót, edycja, zmiana kolejności, korekta i konflikt z dwiema sesjami | Wynik E2E, trace przy awarii | Po uruchomieniu aplikacji i przed próbą | AC-001–AC-008, AC-012, AC-019 |
| Dostępność i zgodność wizualna | Codex, odbiór właściciela | axe, klawiatura i fokus. Porównanie ze stanami VR-001–VR-007 na 390 i 1440 px w obu motywach, granice układu 768 i 1280 px, sprawdzenie mobilnego Safari lub rzeczywistego telefonu | Zrzuty przy spójnych danych, ręczne porównanie i wynik klawiatury/axe | Przy gotowości każdego widoku i przed odbiorem | S-001–S-003, design system |
| Snapshot, migracja, przywrócenie i restart | Codex i właściciel Zimy | Odtworzenie do świeżego wolumenu, przeniesienie historii i powiązań, odczyt/zapis z innego urządzenia, kontrola zaufania certyfikatu | Wynik integralności, zgodność danych po ID, raport po restarcie i potwierdzony zapis | Przed migracją, po wdrożeniu i przy zmianie procedury | AC-015, AC-020, AC-022–AC-023 |

**Dane próbne.** Syntetyczne projekty we wszystkich statusach, pomysł bez planu, uporządkowane kroki, wpis z korektą, podstawowy projekt i kopia, dwa katalogi w tym samym i w odrębnym środowisku testowym, dwa klienty MCP, jeden odwołany token, awaria po zatwierdzeniu transakcji oraz snapshot sprzed migracji. Próba właściciela korzysta z jednego rzeczywistego projektu. Dane rzeczywiste pozostają poza fixtures, zrzutami uruchamianymi w CI i logami.

**Weryfikacja manualna.** Właściciel akceptuje próbę z Codexem na Macu oraz działanie na Zimie po restarcie z osobnego urządzenia. Właściciel potwierdził działanie Claude Code po aktualizacji serwera na Zimie (DL-080). Próba każdego klienta obejmuje połączenie, zapis, ponowienie i odrzucenie bez potwierdzenia. Obsługa dowolnych innych klientów nie jest warunkiem odbioru V1.

## Deployment, Environments, And Operations

- **Mac** — npm, uruchomienie lokalne i osobna baza dla pracy deweloperskiej. Testy tworzą izolowane katalogi. Przed przejściem na Zimę potrzebny jest start z produkcyjnego buildu i próba zgodności MCP.
- **Zima** — przypięty obraz aplikacji budowany dla potwierdzonej architektury hosta, trwały montowany katalog danych i automatyczny restart. Jeden proces posiada ścieżkę do zapisu SQLite. Baza na lokalnym dysku, poza warstwą zapisywalną kontenera i poza udziałem sieciowym. Budowa obrazu może odbyć się na Zimie, dzięki czemu lokalny Docker na Macu nie blokuje pierwszej fazy. Jeśli działa ZimaOS, Compose można zaimportować zgodnie z dokumentacją. [ZimaOS i Docker Compose](https://www.zimaspace.com/docs/zimaos/app-store/paperless-ai-install)
- **HTTPS** — sposób realizacji wybrać podczas przygotowania Zimy. Punktem odniesienia jest lokalny reverse proxy z zaufanym certyfikatem. Caddy z lokalnym CA pozostaje dostępną opcją, jeśli na Zimie nie będzie przygotowanego proxy. Aplikacja potrzebuje wyłącznie określonego adresu bazowego, konfiguracji zaufanego proxy oraz sprawdzenia łańcucha certyfikatu przez urządzenia. [Caddy Local HTTPS](https://caddyserver.com/docs/automatic-https#local-https)
- **Przeniesienie** — zatrzymać zapisy z Maca, wykonać spójny snapshot, przetestować odtworzenie i zweryfikować znane ID oraz historię. Następnie przełączyć panel i klientów MCP na Zimę. Mac zachowuje kopię wycofania na czas odbioru. Po przełączeniu Zima jest jedyną instancją przyjmującą zapisy rzeczywiste.
- **Kopie i rollback** — okresowy, sprawdzany snapshot poza katalogiem danych oraz druga kopia poza nośnikiem Zimy. Snapshot przed migracją lub aktualizacją. Odbiór Zimy zaczyna się przed dopuszczeniem rzeczywistych zapisów. Kopię z Maca można przywrócić na tym etapie. Po dopuszczeniu zapisów na Zimie odzyskiwanie zaczyna się od ich wstrzymania i zabezpieczenia aktualnego snapshotu. Poprzedni obraz może wrócić z tym snapshotem tylko przy zgodnym schemacie. Odtworzenie starszej kopii wymaga uzgodnionego sposobu zachowania nowszych danych. Nie uruchamiać obu wersji na tym samym wolumenie. Szczegółową częstotliwość i zasady retencji ustalić w przygotowaniu Zimy.
- **Obserwowalność** — prywatny sygnał gotowości po migracjach i otwarciu bazy, uporządkowane logi procesu i ID żądania, monitorowanie nieudanych snapshotów. Odczyt logów i stanu kontenera wystarcza na początek. Metryki i usługi poza siecią lokalną nie są potrzebne.

### Rejestr zmian przy przeniesieniu na Zimę

Uzupełniać w trakcie fazy pierwszej przy każdej zmianie zależnej od środowiska. Wpisy mają zawierać nazwę ustawienia, właściciela i sposób sprawdzenia, bez wartości sekretów.

| Obszar | Faza 1 na Macu | Zmiana w fazie 2 i sprawdzenie |
| --- | --- | --- |
| Runtime i start | Codex zweryfikował Node `26.8.1` i npm `11.19.0` na macOS arm64. `npm run build` buduje panel przez Vite. Proces Express uruchamiany przez `npm start` podaje statyczny panel i API pod wspólnym adresem. Gotowość na `/healthz`. | W M-006 ustalić OS i architekturę Zimy, przypiąć obraz oraz zweryfikować sterownik SQLite na docelowym Linuxie. Codex sprawdza pakiet panelu w obrazie, gotowość, wspólny adres HTTPS panelu i API oraz restart po uruchomieniu hosta. |
| Adres, sieć i TLS | Aplikacja domyślnie słucha na `127.0.0.1:3100`. `PM_PORT` zmienia port. | Ustalić adres LAN, proxy i zaufanie certyfikatu. Podmienić adres bazowy, dopuścić wymagane Host i Origin, włączyć ciasteczka Secure i sprawdzić telefon. |
| Dane, zasoby i backup | Domyślna baza to `.local-data/dev/project-manager.sqlite`. `PM_DB_PATH` przyjmuje ścieżkę bezwzględną. Codex sprawdził migracje `001`–`006` i aktualizację istniejących danych. Migracje `004`–`006` wnoszą wersje pól, kroki i ich kolejność, wpisy, korekty oraz wyniki poleceń. Dashboard wylicza aktywność z danych w SQLite. Font, SVG i ikony dostarcza ten sam build. | Ustalić wolumen, uprawnienia, miejsce kopii i harmonogram. Codex sprawdza migracje i odtworzenie całego snapshotu. Porównuje znane ID, wersje pól, stan i kolejność kroków, oryginały wpisów, korekty, autorów i czas ostatniej aktywności. Wyrywkowo sprawdza odtworzenie zapisanego wyniku ponowienia po restarcie. |
| Konto i sesja właściciela | `npm run owner:init` jednorazowo zakłada konto na pustej bazie, odczytując hasło ze standardowego wejścia. Sesja jest zapisana w SQLite i działa po restarcie. Lokalne ciasteczko ma `HttpOnly`, `SameSite=Strict` i ważność 12 godzin. | W M-006 Codex sprawdza zachowanie konta w odtworzonej bazie, unieważnienie przeniesionych sesji i ponowne logowanie przez HTTPS. Sprawdza nowe ciasteczko z `Secure`, wylogowanie i otwarcie bezpośredniego adresu karty w przeglądarce za proxy. |
| Właściciel, klienci i powiązania | Lokalne konfiguracje klientów, poświadczenia i rejestracje używane w próbie | Ustawić adres MCP i zaufanie TLS per klient. Zachować identyfikatory autorów w historii. Wznowić logowanie właściciela, a urządzenia lub tokeny zarejestrować ponownie, jeśli dokumentowana migracja nie zachowuje ich powiązań. Sprawdzić dotychczasowe ID i powiązania z katalogami bez tworzenia nowych kart. |
| Próba potwierdzenia MCP | `npm run start:mcp-probe` używa `PM_PORT`, jednorazowego `PM_MCP_PROBE_TOKEN` i osobnej tymczasowej SQLite. Codex przygotowuje próbę i usuwa jej dane oraz konfigurację klienta po odbiorze. | Na Zimie użyć docelowego MCP. Codex zweryfikuje usunięcie kodu próby po zastąpieniu go implementacją M-004. |
| Przełączenie i powrót | Udany odbiór aplikacji i zachowana kopia | Zamrozić zapisy, zachować kopię wycofania, przełączyć klientów i sprawdzić odczyt oraz zapis po restarcie przy wyłączonym Macu. Po rzeczywistych zapisach na Zimie chronić aktualny stan przed cofnięciem. |

Przebieg startu panelu, migracji i sesji na Macu potwierdzono w M-002. [DL-006 i DL-008](delivery-log.md), [odbiór panelu DL-011](delivery-log.md#dl-011---m-002-task-003--revision-2).

Na końcu M-003 potwierdzono działanie dashboardu i projekcji z zapisanych danych po restarcie oraz podstawowy przebieg w mobilnym Safari na symulatorze. [DL-020](delivery-log.md#dl-020---m-003-task-005--revision-2).

## Developer Tooling And Setup

| Capability | Type | Required / recommended | Why it is needed | Availability / setup owner | Used by | Needed by |
| --- | --- | --- | --- | --- | --- | --- |
| Node 26 LTS, npm i Git | CLI | Required | Wspólny runtime i powtarzalny build | Mac arm64: Node 26.8.1 i npm 11.19.0 wykryte. Codex przypina poprawkę LTS po sprawdzeniu zależności | Both | Fundament aplikacji |
| Express, Vite, React, Zod, SQLite driver i SDK MCP v2 | Zależności repozytorium | Required | Transporty i zapis wspólnych danych | Do dodania przez Cursor w repozytorium. Codex weryfikuje zgodność SDK i binariów sterownika na obu systemach | Both | Fundament i próba transportu |
| Codex na Macu | Środowisko testu | Required | Pierwsza próba realnego potwierdzenia, odmowy i powrotu do projektu | CLI Codex 0.174.0 wykryty. Aplikacja jest domyślnym miejscem pierwszej interaktywnej próby. Codex wykonuje test i rejestruje wersję oraz wynik | Both | Wczesna próba MCP |
| Claude Code | Środowisko testu | Required | Podłączenie do wspólnego serwera | Właściciel potwierdził działanie na Zimie (DL-080). Osobne poświadczenia dla klientów | Both | Po działającym przebiegu Codexa |
| Vitest, Playwright, Chromium i przeglądarka właściciela | SDK i runtime | Required | Jednostkowa, integracyjna, wizualna i mobilna weryfikacja | Do konfiguracji i pobrania środowiska testowego przez Codex. Właściciel udostępnia wynik próby na urządzeniu LAN | Both | Fundament testów i pierwsza powłoka UI |
| Zatwierdzone makiety, CSS, SVG, Lucide i Inter | Źródło i zasoby | Required | Odtworzenie projektu interfejsu | Kod i SVG są lokalne. Ikony i font w buildzie w pierwszym zadaniu UI. Codex dobiera przeglądarkę do porównania z zatwierdzonymi stanami | Both | Pierwsza powłoka UI |
| Lokalne zasady komponentów React, CSS i dostępności | Wytyczne repozytorium | Recommended | Rozdział wspólnych komponentów, stanów ekranu i tokenów | `.agents/skills/make-interfaces-feel-better/` oraz design system są dostępne. Specyficzny kontrakt React/CSS zostaje w repozytorium | Both | Pierwsza powłoka UI |
| Docker Compose, wolumen, adres i HTTPS na Zimie | Środowisko i dostęp | Required | Niezależna praca w LAN i odtwarzanie | `docker` nie jest w PATH na Macu. Właściciel potwierdza host i sposób dostępu. Codex weryfikuje runtime i certyfikat na docelowych klientach | Both | Przygotowanie wdrożenia |
| GitHub i walidator artefaktów | Repozytorium i skrypt | Required | Wersjonowanie, kontrola dokumentacji i późniejsze testy w CI | `origin` skonfigurowany. Walidator w `.agents/scripts/`. Codex potwierdza uruchomienie | Both | Bieżący etap i plan |

Do projektu nie potrzeba nowego płatnego dodatku, zewnętrznego hostingu, bazy w chmurze ani dostawcy AI dla serwera. MagicPath pozostaje źródłem zatwierdzonego wyglądu wraz z lokalnymi plikami. Mobbin i płatne narzędzia projektowe nie są zależnościami implementacji.

## Architecture Decisions

| ID | Decision | Status | Rationale | Owner |
| --- | --- | --- | --- | --- |
| ADR-001 | Monolit TypeScript z panelem React i dwiema warstwami transportu | accepted | Jedna logika i jedno wdrożenie dla wspólnego rejestru | Codex |
| ADR-002 | SQLite, wersje pól, atomowa idempotencja i przeniesienie snapshotem | accepted | Ochrona zmian i identyfikatorów w pojedynczej instancji | Codex |
| ADR-003 | Wspólny lokalny MCP dla Codexa, Claude Code i zgodnych klientów. Cursor jako klient opcjonalny (DL-081). Chronione zapisy z potwierdzeniem w zaufanym kliencie | accepted | Zachowuje zatwierdzony S-004 i AC-021 oraz kolejność ustaloną z właścicielem | Codex i właściciel |
| ADR-004 | Stałe ID w projekcie oraz prywatna rejestracja raz na katalog | accepted | Chroni projekt źródłowy przy kopiowaniu katalogów i pozwala używać jednej karty z kilku urządzeń | Codex |
| ADR-005 | Najpierw Mac, potem Zima z Docker Compose i prywatnym HTTPS | accepted | Dostęp niezależny od Maca i ochrona sesji oraz tokenów w LAN. Wybór proxy jest częścią przygotowania Zimy | Właściciel Zimy |
| ADR-006 | Lokalne Lucide, Inter, zatwierdzony znak i favicon | accepted | Realizuje przekazanie A-001–A-004 | Codex |

## Risks And Tradeoffs

- **R-01, potwierdzenie w kliencie.** Obsługa transportu nie przesądza o interaktywnym pokazaniu formularza. Wczesna próba ma pokazać akceptację, odmowę i brak obsługi na faktycznym kliencie. Zaufany host jest granicą wiarygodności odpowiedzi. Jeśli wymagane będzie potwierdzanie wobec niezaufanego klienta, trzeba uzgodnić niezależny kanał z właścicielem i Designerem.
- **R-02, kopia albo zmiana ścieżki.** Samo podobieństwo repozytorium nie identyfikuje katalogu. Zaufane lokalne narzędzie i zapis poza kopią ograniczają ryzyko zapisu do źródła. Gdy nie można dowieść ciągłości powiązania, agent prosi o decyzję. Codex sprawdza również wiele worktree oraz katalog pod inną ścieżką. W trybie `direct` właściciel przyjął to ryzyko: kopia z niezmienionym plikiem zapisuje do karty źródłowej.
- **R-03, częściowy zapis lub rozjazd danych przy migracji.** Idempotencja po stronie serwera, test snapshotu i zatrzymanie zapisów z Maca przed przełączeniem. Codex sprawdza losy migrowanych ID oraz odtworzenie.
- **R-04, prywatny certyfikat a urządzenia LAN.** Przy własnym CA klient musi weryfikować łańcuch zaufania. Przed odbiorem właściciel i Codex sprawdzają przeglądarkę telefonu i klienta MCP. Konkretna konfiguracja proxy może zmienić wymagania wdrożenia.

## Assumptions To Validate

- Zima uruchamia Docker Compose i ma lokalny dysk z zapisem i miejscem na kopię. Model, system, architekturę, dostępne porty i obecność reverse proxy potwierdzić przed przygotowaniem obrazu docelowego.
- Codex na Macu jest pierwszym klientem dla AC-014. Przyjęto aplikację desktopową jako domyślne miejsce próby. Dokumentacja wskazuje obsługę formularzy przez App Server, a działanie na rzeczywistym połączeniu pozostaje do sprawdzenia przed włączeniem chronionych zapisów.
- Właściciel ma w domu zaufane urządzenia umożliwiające dostęp przez HTTPS. Sposób dodania zaufania i odrębny nośnik backupu są do potwierdzenia przed wdrożeniem.

## Open Technical Decisions

- Na początku fazy drugiej wybrać adres, wolumen kopii i sposób terminacji HTTPS zgodnie z rejestrem zmian. Warunki dostępu pozostają stałe. Sprawdzony sposób ich realizacji zależy od przygotowania Zimy.
- Ewentualny adapter dla klienta, który nie spełnia warunków bezpośredniego podłączenia, rozpatrzyć po teście zgodności tego klienta. Bazowy serwer i pierwsza próba pozostają oparte na wspólnym kontrakcie MCP.

## Architecture Readiness Review

Niezależna recenzja standardowa objęła wspólne dane, zgodność z S-004, wiarygodność powiązań, migrację i warunki walidacji. Uwzględniono doprecyzowanie podpisu powiązania i potwierdzania poleceń uprzywilejowanych oraz ochronę nowych zapisów po przełączeniu na Zimę. Właściciel wybrał Codex do pierwszej próby, integrację kolejnych agentów przy wspólnym kontrakcie oraz przygotowanie Zimy w fazie drugiej. Ponowny przegląd potwierdził gotowość do planowania. Weryfikacja klientów i próba odtworzenia danych pozostają wymaganiami planu.

## Handoff To Implementation Plan

Najpierw potwierdzić runtime, uruchomienie SQLite i najprostszy przebieg MCP z Codexem, łącznie z odmową i brakiem obsługi potwierdzenia. Plan ma uzależnić chronione operacje od tej próby, uwzględnić osobne podłączenie Claude Code oraz weryfikację powiązań katalogów i odtwarzania kopii. Panel należy porównywać z zatwierdzonymi makietami od pierwszego funkcjonalnego widoku. W pierwszej fazie aktualizować rejestr zmian środowiskowych na podstawie tego, co powstaje w kodzie i konfiguracji. Właściciel odbiera próbę na Macu przed migracją. Odbiór Zimy obejmuje rzeczywiste HTTPS, odtworzenie danych po ID, próbę odzyskania nowszych zapisów, restart oraz zapis i odczyt z innego urządzenia przy wyłączonym Macu.
