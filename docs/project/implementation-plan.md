---
artifact: implementation-plan
version: 1
status: ready-for-task-specification
stage: implementation-plan
created: 2026-12-12
updated: 2026-12-31
sources:
  - docs/project/functional-spec.md
  - docs/project/asset-manifest.md
  - docs/project/technical-architecture.md
  - docs/project/design-source/
  - ../ai-playground/app.js
  - docs/mcp-card-content.md
related:
  - docs/project/brief.md
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
  - docs/project/design-brief.md
  - docs/project/screen-spec.md
  - docs/project/design-system.md
  - docs/project/asset-manifest.md
  - docs/project/technical-architecture.md
plan_depth: standard
tags: [mac, mcp, zima]
---

# Implementation Plan: Project Manager

## Plan Summary

### Obowiązująca kolejność prac od 2026-12-15

1. **Mac.** Dokończyć samodzielną aplikację i odebrać produkcyjny build panelu z logowaniem, obsługą projektów, trwałą SQLite i sprawdzonym odtworzeniem danych. Można wcześniej przygotować elementy integracji MCP.
2. **Zima.** Wdrożyć i odebrać działającą aplikację, łącznie z dostępem w LAN, trwałością danych po restarcie i kopiami zapasowymi.
3. **MCP na docelowej instancji.** Wrócić do M-004-TASK-002 i pozostałych prac MCP, skonfigurować klientów i odebrać integracje dla Codexa i Claude Code.

Ta decyzja zastępuje wcześniejszą kolejność i bramki MCP w opisach M-004–M-007, diagramie zależności i tabeli odbiorów poniżej. M-006 może się rozpocząć po lokalnym odbiorze samodzielnej aplikacji. Kryteria dotyczące połączeń, powiązań i zapisów agentów obowiązują przy późniejszym odbiorze MCP.

Złożoność planowania jest standardowa. Kilka widoków i klientów pracuje na tej samej bazie, a próby zapisu, potwierdzeń oraz odtworzenia danych mają osobne warunki zaliczenia.

## Source And Reference Findings

- Repozytorium zawiera zatwierdzone wymagania, architekturę, makiety i zasoby. Nie ma jeszcze uruchamialnej aplikacji ani skonfigurowanego środowiska testowego. Pierwsza praca musi przygotować powtarzalny start.
- `docs/project/design-source/` przedstawia zachowania na danych przykładowych. Przy pierwszym widoku trzeba powiązać zatwierdzony wygląd z rzeczywistym zapisem i pokazać stany błędu oraz pustych danych.
- W sąsiednim `ai-playground/app.js` filtrowanie i stan pusty pomagają zrozumieć punkt odniesienia użytkownika. Dane są wpisane do kodu. Pierwszy użyteczny przebieg Project Managera opiera się na trwałej bazie.

## Planning Principles

- Weryfikacja potwierdzeń w Codexie jest wczesnym warunkiem pracy nad chronionymi operacjami. Przebieg panelu może powstawać, gdy potrzebne jest wyjaśnienie problemu z klientem.
- Każdy etap domyka obserwowalny wynik z perspektywy właściciela lub zespołu weryfikującego. Funkcje panelu i MCP korzystają z tych samych usług przechowywania i zapisu.
- Narzędzia testowe, zatwierdzone zasoby i źródła porównania muszą być gotowe przed odpowiadającym im testem. Dowód działania nie wynika z samego istnienia kodu.
- Od pierwszego zadania w M-001 Cursor opisuje nowe ustawienia zależne od środowiska w przekazaniu zadania. Przed zamknięciem każdego z M-001–M-005 Codex uzgadnia te informacje z [rejestrem przeniesienia na Zimę](technical-architecture.md#rejestr-zmian-przy-przeniesieniu-na-zimę) i uzupełnia go, gdy coś się zmieniło. Faza 1 korzysta z Maca.

## Milestones

### M-001 - Lokalny fundament i próba potwierdzeń w Codexie

**Cel.** Zbudować minimalny fundament uruchamialny po świeżym checkout i wcześnie sprawdzić, czy Codex pokazuje właścicielowi rzeczywisty dialog MCP.

**Zakres i wynik.** Przypięty runtime i odtwarzalne uruchomienie na loopback, izolowana SQLite po pierwszej migracji, podstawowy build i test z użyciem rzeczywistej bazy. Osobna, ograniczona próba MCP z danymi syntetycznymi rejestruje efekt w bazie testowej tylko po potwierdzeniu. Próba nie dotyka rzeczywistych projektów. Przy wczesnym sprawdzeniu MCP można użyć jednorazowego testowego poświadczenia zgodnego z architekturą.

**Zależności i przygotowanie.** Czyste `dev`, Node i npm na Macu, sprawdzenie sterownika SQLite na macOS, SDK MCP oraz aplikacja Codex z otwartą lokalną sesją. Przed próbą Codex przygotowuje odwoływalny token ograniczony do środowiska testowego i dodatkowego klienta testowego, który nie zgłasza obsługi potwierdzeń. CLI służy do diagnostyki. Kontener dla Zimy powstanie w M-006.

**Ślad wymagań.** AC-014, AC-020 i AC-021 jako wczesne sprawdzenie wykonalności. S-004, ADR-001–ADR-003.

**Weryfikacja.** Cursor sprawdza start, build, wykonanie migracji i odczyt z testowej bazy. Codex rejestruje wersję klienta, połączenie oraz rzeczywistą akceptację i odmowę właściciela. Osobna próba z klientem bez potwierdzeń wykazuje brak mutacji. Dopóki próba nie przejdzie, M-004 może rozwijać operacje niewymagające potwierdzenia. Włączenie tworzenia projektu, jawnego wyboru projektu dla niepowiązanej sesji, ustanowienia lub zmiany powiązania, zmian statusu wymagających polecenia lub potwierdzenia oraz zapisów w projektach wstrzymanych i zakończonych czeka na wynik zgodny z ADR-003. Bez tego nie można zaliczyć Flow-003 ani odbioru AC-014.

**Wskazówka do specyfikacji zadań.** Zacząć od minimalnego startu z izolowaną SQLite i dowodem działania. Osobny pakiet domknie próbę interaktywnego MCP.

Task Delivery Register:

- Delivery status: complete
- [M-001-TASK-001](../tasks/M-001-local-foundation/M-001-TASK-001-local-start-sqlite-migration.md) — lokalny start, izolowana SQLite i pierwsza migracja; depends on: None; status: accepted
- [M-001-TASK-002](../tasks/M-001-local-foundation/M-001-TASK-002-mcp-confirmation-probe.md) — interaktywna próba potwierdzeń MCP w Codexie na danych testowych; depends on: M-001-TASK-001; status: accepted
- Completion rule: każde zadanie w rejestrze zostało zaakceptowane przez `cc-task-verify` i żaden otwarty wpis w delivery log nie blokuje następnego kamienia.

### M-002 - Pierwszy użyteczny przebieg właściciela

**Cel.** Pozwolić właścicielowi zalogować się lokalnie, założyć projekt z samą nazwą i odnaleźć tę samą kartę po odświeżeniu lub ponownym starcie.

**Zakres i wynik.** Sesja właściciela i autoryzacja wewnętrznego HTTP, zapis projektu pod stałym ID, lista i przejście do karty, podstawowa nawigacja oraz pusty, ładowany i błędny stan użytych widoków. Obowiązuje zatwierdzona powłoka i działająca edycja formularza dodawania.

**Zależności i przygotowanie.** Start, build i migracja z M-001. Codex potwierdza zasoby i źródła przed pierwszym zadaniem powłoki. Cursor w tym zadaniu dołącza zatwierdzone A-001 i A-002, A-003 jako ikony Lucide oraz A-004 jako lokalny Inter WOFF2 z polskimi znakami, zanim użyje ich w widokach. Przed tym zadaniem Codex przygotowuje Playwright, Chromium, axe, testowe konto i bazę, dostęp do VR-003–VR-006 oraz podgląd makiet na 390 i 1440 px. Brak podglądu wymaga przywrócenia dostępu do zatwierdzonej wersji lub uzgodnienia z Designerem równoważnego materiału.

**Ślad wymagań.** AC-001, AC-020. F-001, Flow-001, S-002–S-003, ADR-001, ADR-002, ADR-006.

**Weryfikacja.** Cursor sprawdza formularz i zapis w izolowanej bazie SQLite. Codex uruchamia E2E logowania, odmowy bez sesji i dodania z ponownym otwarciem. Już przy odbiorze pierwszego widoku sprawdza axe, kontrast, fokus, klawiaturę, obszary dotyku oraz wygląd desktop/mobile w obu motywach względem zatwierdzonych makiet. Dowód obejmuje wynik axe, kontrolę kontrastu i porównanie wizualne użytych stanów, w tym błędu formularza.

**Wskazówka do specyfikacji zadań.** Zapewnić środowisko weryfikacji przed pierwszym zadaniem UI, a zatwierdzone zasoby dołączyć w zadaniu powłoki. Dostarczyć przebieg tworzenia, zapisu i odczytu jako działającą całość.

Task Delivery Register:

- Delivery status: complete
- [M-002-TASK-001](../tasks/M-002-owner-flow/M-002-TASK-001-local-owner-session.md) — lokalne konto właściciela, sesja i ochrona wewnętrznego HTTP; depends on: M-001-TASK-001; status: accepted
- [M-002-TASK-002](../tasks/M-002-owner-flow/M-002-TASK-002-protected-project-http.md) — trwałe tworzenie, lista i odczyt projektu po ID przez chronione HTTP; depends on: M-002-TASK-001; status: accepted
- [M-002-TASK-003](../tasks/M-002-owner-flow/M-002-TASK-003-owner-panel.md) — powłoka z A-001–A-004 i przebieg od logowania przez dodanie projektu do karty; depends on: M-002-TASK-001, M-002-TASK-002; status: accepted
- Completion rule: każde zadanie w rejestrze zostało zaakceptowane przez `cc-task-verify` i żaden otwarty wpis w delivery log nie blokuje następnego kamienia.

Właściciel zatwierdził [S-005 Logowanie](screen-spec.md#s-005---logowanie), VR-008 i VR-009. Codex potwierdził, że obie makiety renderują się odpowiednio przy 1440 i 390 px w Chromium.

13 grudnia 2026 Codex potwierdził dostęp do kodu i renderów VR-003–VR-006 w MagicPath przy 390 i 1440 px oraz do plików A-001 i A-002. W odrębnej kopii na Macu Playwright `1.64.0` uruchomił Chromium `156.0.8078.4`. Przeszła próba narzędzia axe `4.14.1`, a wysłanie żądania logowania z Chromium pozwoliło odczytać pustą listę w jednorazowej bazie. To potwierdza gotowość narzędzi i danych do odbioru panelu. A-003 i A-004 są do dołączenia w zadaniu powłoki zgodnie z architekturą.

### M-003 - Prowadzenie projektów w panelu

**Cel.** Zamknąć codzienną pracę właściciela od otwarcia dashboardu przez wyszukanie projektu po zapis i korektę zmian.

**Zakres i wynik.** Dashboard, wyszukiwanie i filtrowanie listy, wszystkie sekcje karty, zmiany statusu, plan i kroki, historia z autorami i korektami, porównanie konfliktów oraz stan błędu i ponowienia zapisu. Uprawnione zapisy są widoczne na tych samych widokach. Podpis autora pochodzi z uwierzytelnienia.

**Zależności i przygotowanie.** M-002, wspólne modele odczytu, testy UI z M-002 i dane testowe obejmujące wszystkie statusy, różne plany, dwa konteksty sesji oraz zatwierdzone stany VR-001–VR-007. Codex przygotowuje środowisko mobilnego Safari lub uzgadnia z właścicielem dostęp do jego telefonu przed sprawdzeniem mobilnym. Właściciel udostępnia urządzenie lub wykonuje uzgodnioną próbę.

**Ślad wymagań.** AC-002, AC-004–AC-006, AC-008–AC-009, AC-012, AC-019. F-002–F-004, S-001–S-003, ADR-001, ADR-002 i ADR-006.

**Weryfikacja.** Cursor uruchamia testy logiki i rzeczywistych zapisów. Codex przechodzi główne przepływy w dwóch sesjach, sprawdza konflikt pola i kroku, ponowienie zapisu oraz porównuje gotowe widoki z VR-001–VR-007. Dowód obejmuje zrzuty, axe, kontrolę fokusu i klawiatury, wymiary 390 i 1440 px oraz zachowanie przy zmianach układu 768 i 1280 px.

**Wskazówka do specyfikacji zadań.** Grupować wokół użycia widoków i powiązanych zapisów. Sprawdzić regułę pierwszego otwartego kroku zarówno na karcie, jak i w skrócie projektu.

Task Delivery Register:

- Delivery status: complete
- [M-003-TASK-001](../tasks/M-003-project-workspace/M-003-TASK-001-project-list-search-filters.md) — wyszukiwanie po nazwie i filtr statusu na liście; depends on: M-002-TASK-003; status: accepted
- [M-003-TASK-002](../tasks/M-003-project-workspace/M-003-TASK-002-project-card-editing.md) — edycja pól karty, planu i statusu oraz konflikty pól i statusu; depends on: M-003-TASK-001; status: accepted
- [M-003-TASK-003](../tasks/M-003-project-workspace/M-003-TASK-003-project-steps.md) — prowadzenie kroków, ich kolejność, konflikty i wspólny następny krok na karcie i liście; depends on: M-003-TASK-002; status: accepted
- [M-003-TASK-004](../tasks/M-003-project-workspace/M-003-TASK-004-project-history.md) — historia, autorzy, korekty i bezpieczne ponawianie aktualizacji; depends on: M-003-TASK-003; status: accepted
- [M-003-TASK-005](../tasks/M-003-project-workspace/M-003-TASK-005-owner-dashboard.md) — dashboard jako wejście, ostatnia aktywność, podsumowania i powrót do widoku źródłowego; depends on: M-003-TASK-001, M-003-TASK-003, M-003-TASK-004; status: accepted
- Completion rule: każde zadanie w rejestrze zostało zaakceptowane przez `cc-task-verify` i żaden otwarty wpis w delivery log nie blokuje następnego kamienia.

### M-004 - Wspólne dane, powiązania katalogów i zapisy MCP w Codexie

**Cel.** Pokazać na Macu pełny przebieg od identyfikacji projektu w świeżej sesji przez kontrolowany zapis aż po widoczny rezultat w panelu.

**Zakres i wynik.** Jeden kontrakt MCP i wspólne usługi, odczyt oraz utworzenie projektu na polecenie, wydawanie i odwoływanie tokenów, rejestracja urządzenia i lokalne narzędzie poświadczające katalog zgodnie z ADR-004. Zakres obejmuje również projekt pochodny, identyfikację autora, idempotencję, konflikt zapisu i kontrolę potwierdzeń.

**Zależności i przygotowanie.** Wynik próby z M-001 dla chronionych zapisów. M-002 umożliwia wcześniejszy odczyt po ID. Do pełnego sprawdzenia zapisu potrzebne są widoki i usługi M-003. Przed próbą Codex przygotowuje testowe tożsamości i tokeny, urządzenie lub kontrolowane drugie środowisko, projekty źródłowy i pochodny, dwa katalogi i kopię oraz stan konfliktu i utraconej odpowiedzi.

**Ślad wymagań.** AC-003, AC-007–AC-013, AC-016–AC-024. F-005, Flow-002–Flow-004, S-004, ADR-002–ADR-004.

**Weryfikacja.** Cursor sprawdza uprawnienia, transakcje, ponowienie i konflikty w testach z rzeczywistą bazą. Codex odbiera trzy wyniki pośrednie:

1. **Odczyt i dostęp.** Wynik odczytu po ID zgadza się z panelem. Odwołany token nie pozwala odczytać ani zmienić danych.
2. **Powiązanie.** Świeża sesja w zarejestrowanym katalogu rozpoznaje projekt. Kopia, dodatkowe worktree i katalog pod zmienioną ścieżką są sprawdzane oddzielnie. Brak zweryfikowanego powiązania blokuje samodzielny zapis. Przepięcie jednego z dwóch jawnie powiązanych katalogów zachowuje drugie powiązanie.
3. **Zapis.** Wynik narzędzia zgadza się ze stanem bazy i karty, także dla utworzenia karty pochodnej. Odmowa, wygasłe potwierdzenie lub wstrzymanie projektu między odczytem a zapisem dają dowód braku niedozwolonej mutacji. Ponowienie po utracie odpowiedzi daje ten sam rezultat.

**Wskazówka do specyfikacji zadań.** Dzielić według wspólnego odczytu, powiązania i kontrolowanego zapisu. Odbiór obejmuje ich połączenie w rzeczywistym kliencie.

Task Delivery Register:

- Delivery status: complete
- [M-004-TASK-001](../tasks/M-004-codex-mcp/M-004-TASK-001-authenticated-mcp-reads.md) — chroniony odczyt MCP i cykl życia tokenów; depends on: M-003-TASK-005; status: accepted
- [M-004-TASK-002](../tasks/M-004-codex-mcp/M-004-TASK-002-directory-bindings.md) — rejestracja urządzeń, lokalne poświadczenie katalogu i odczyt kontekstu powiązania na Zimie; depends on: M-004-TASK-001; status: accepted
- [M-004-TASK-003](../tasks/M-004-codex-mcp/M-004-TASK-003-controlled-progress-writes.md) — wiarygodne potwierdzenia właściciela i kontrolowane zapisy postępu; depends on: M-004-TASK-002; status: accepted
- [M-004-TASK-004](../tasks/M-004-codex-mcp/M-004-TASK-004-project-creation-and-source-bindings.md) — utworzenie i powiązanie projektu na polecenie, projekt pochodny oraz odbiór przebiegu Codexa; depends on: M-004-TASK-003; status: accepted
- [M-004-TASK-005](../tasks/M-004-codex-mcp/M-004-TASK-005-project-links-mcp.md) — linki podczas tworzenia i kontrolowane dodawanie, aktualizacja oraz usuwanie przez MCP (rozszerzenie zatwierdzone przez właściciela po produkcyjnej próbie, AC-024); depends on: M-004-TASK-004; status: accepted
- Completion rule: każde zadanie w rejestrze zostało zaakceptowane przez `cc-task-verify` i żaden otwarty wpis w delivery log nie blokuje następnego kamienia.

> Aktualizacja kolejności wykonania (2026-12-20): właściciel uruchomił już M-006 i M-007, a działający produkcyjny serwer MCP opisano w [zima-production.md](zima-production.md). Pozostałe historyczne bramki fazy lokalnej w planie dokumentują pierwotną kolejność; aktualny przebieg M-005 poniżej korzysta z Zimy i osobnych środowisk testowych.

### M-005 - Jakość rejestracji, odbiór Codexa i Claude Code

**Cel.** Dopracować dane zapisywane przez agentów po pierwszej produkcyjnej rejestracji projektu i potwierdzić działanie jednej aplikacji z Codexem i Claude Code.

**Zakres i wynik.** Na podstawie uwag właściciela z 2026-12-20 najpierw ujednolicić zasady tworzenia i aktualizowania karty przez MCP, rozszerzyć tworzenie o początkowy plan i kroki, umożliwić agentowi zatwierdzane uzupełnienie opisu, planu i brakujących kroków już istniejącej karty (doprecyzowanie 2026-12-22) oraz dodać usuwanie pojedynczego wpisu historii w panelu. Po próbach Claude Code wprowadzamy pełną rejestrację z historią, daty wydarzeń, grupowe uzupełnianie i krótsze instrukcje (M-005-TASK-007). Właściciel odebrał Claude Code na produkcyjnym MCP na Zimie (DL-080). Właściciel zakończył próby obecnej wersji na rzeczywistym projekcie (DL-082). Kolejna zmiana obejmuje zapisy bez formularza dla aktywnych tokenów w zakresie sekcji 4.1, opcjonalne powiązanie katalogu i log zmian z panelu i MCP. Podgląd logu oraz naprawa identyfikacji woluminu w trybie bound pozostają na później. Ewidencja odróżnia wyniki poszczególnych klientów od ogólnych testów serwera.

**Zależności i przygotowanie.** M-003 i M-004 są zaakceptowane. M-006 i M-007 wykonano wcześniej na podstawie decyzji właściciela; działa produkcyjny serwer Zima z MCP i zweryfikowaną kopią (zob. [wdrożenie](zima-production.md)). Nowe zmiany przechodzą odbiór lokalny oraz izolowaną próbę na Zimie, potem aktualizację produkcyjną po sprawdzonej kopii. Konfiguracje klientów wykorzystują docelowe HTTPS i oddzielne poświadczenia. Próby zapisu i odmowy na projekcie testowym są oddzielone od rzeczywistej karty.

**Ślad wymagań.** AC-006–AC-014, AC-020–AC-025, F-003–F-005 w tym rozszerzenia z 2026-12-20 i 2026-12-22, S-003, Flow-002–Flow-004, ADR-003–ADR-005.

**Weryfikacja.** Sprawdzić jeden formularz, kolejność dat wydarzeń, odmowę i ponowienie całej grupy, domyślne limity instrukcji oraz jakość karty rejestrowanej na podstawie istniejącego repozytorium i planu, oddzielne wpisy historii, plan i stan kamieni milowych, zatwierdzone uzupełnienie istniejącej karty oraz usuwanie wpisów wyłącznie w panelu. Codex uwzględnia odbiór Claude Code przez właściciela (DL-080). Dla Codexa notuje wersję, rozpoznany transport, odczyt, uprawniony zapis, ponowienie i ochronę przy odmowie lub braku obsługi potwierdzeń. Pierwotny scenariusz AC-014 (zakres odbioru ograniczony w DL-082). Właściciel wybiera i powiązuje rzeczywisty katalog, uruchamia świeżą sesję Codexa, sprawdza aktualny stan, następny krok i samodzielny zapis postępu w kolejnych rozmowach. Rzeczywista rejestracja `python-sdk` dostarcza uwag do odbioru; ponowna próba następuje po poprawkach bez tworzenia duplikatu tej karty.

**Ścieżka w przypadku problemu kompatybilności.** Gdy klient nie zaliczy próby, Codex ustala przyczynę i przedstawia zakres działania, brakujące funkcje oraz ewentualną potrzebę adaptera. Operacje zależne od niezweryfikowanej możliwości klienta pozostają wyłączone. AC-014, bezpieczeństwo danych, dostęp i potwierdzanie zapisów są wymagane.

Task Delivery Register:

- Delivery status: complete
- [M-005-TASK-001](../tasks/M-005-agent-integration/M-005-TASK-001-project-registration-quality.md) — wspólne instrukcje treści i uzupełnianie planu/kroków przy rejestracji; depends on: M-004-TASK-005; status: accepted
- [M-005-TASK-006](../tasks/M-005-agent-integration/M-005-TASK-006-existing-project-context.md) — aktualizacja opisu, planu i dodawanie brakujących kroków do istniejącej karty przez MCP (AC-025); depends on: M-005-TASK-001; status: accepted
- [M-005-TASK-002](../tasks/M-005-agent-integration/M-005-TASK-002-owner-history-deletion.md) — usuwanie pojedynczego wpisu historii z panelu właściciela; depends on: M-005-TASK-006; status: accepted
- [M-005-TASK-007](../tasks/M-005-agent-integration/M-005-TASK-007-mcp-registration-history.md) — atomowa rejestracja projektu z historią, zbiorcze uzupełnianie historii, daty wydarzeń i skrócenie instrukcji MCP ([decyzje właściciela](../mcp-registration-improvements.md)); depends on: M-005-TASK-002; status: accepted
- M-005-TASK-003 — konfiguracja i odbiór Claude Code na docelowym MCP; depends on: M-005-TASK-007; status: accepted (DL-080)
- M-005-TASK-005 — próba na rzeczywistym projekcie zakończona decyzją właściciela po edycji wpisu (DL-082). Właściciel przyjął ograniczony zakres AC-014 dla obecnej wersji; depends on: M-005-TASK-003; status: accepted
- [M-005-TASK-008](../tasks/M-005-agent-integration/M-005-TASK-008-project-change-log.md) — wspólny log zmian kart z panelu i MCP oraz retencja 30 dni ([decyzje](../mcp-autonomous-writes.md) §4.4 i §6.8–9). Log musi działać przed rozszerzeniem praw zapisu; depends on: M-005-TASK-005; status: accepted
- [M-005-TASK-009](../tasks/M-005-agent-integration/M-005-TASK-009-project-identity.md) — identyfikacja karty, marker formatu 2, adres panelu, wyszukiwanie repozytorium i sprawdzenie poprzedniej nazwy. Wymaga zapisanego logu; depends on: M-005-TASK-008; status: accepted
- [M-005-TASK-010](../tasks/M-005-agent-integration/M-005-TASK-010-direct-writes.md) — tryb direct i reguły formularzy, zgodność bound i propose, odbiór sekcji 6 w Codexie i Claude Code po restarcie i w nowych sesjach. Wymaga jednoznacznego wskazania karty; depends on: M-005-TASK-009; status: accepted (DL-090)
- Completion rule: poprawki zaakceptowane przez `cc-task-verify`, wdrożone na Zimie, odbiór Claude Code i Codexa udokumentowany i próba rzeczywistego projektu przyjęta w zakresie DL-082. M-005-TASK-010 wymaga osobnego odbioru w Codexie i Claude Code. Żadna otwarta implikacja nie blokuje odbioru.

**Plan na później poza główną ścieżką (DL-081).** Właściciel prowadzi projekty w Codexie i Claude Code. Cursor wykonuje zlecone prace programistyczne. Integrację MCP Cursora można podjąć niezależnie po decyzji właściciela. Odbiór M-005 i dalsze etapy mogą zakończyć się wcześniej.

- M-005-TASK-004 — konfiguracja i odbiór Cursora na docelowym MCP z osobnym poświadczeniem i sprawdzeniem potwierdzeń. Wymaga M-005-TASK-007. Status: planned.

### M-006 - Przygotowanie Zimy i próba odtworzenia

**Cel.** Sprawdzić gotowość Zimy i pełny przebieg migracji w odrębnym środowisku przed przełączeniem pracy.

**Zakres i wynik.** Host, architektura systemu, Compose, prywatny HTTPS, trwały wolumen, konfiguracja dostępu, kopia poza nośnikiem i uruchomienie z przygotowanego obrazu. Codex i właściciel ustalają harmonogram, retencję oraz sposób wykrywania i zgłaszania nieudanej kopii. Próbna migracja i odtworzenie na osobnym wolumenie weryfikują dane, powiązania, autorów i historię. Rejestr zmian z architektury jest podstawą weryfikacji hosta.

**Zależności i przygotowanie.** Bramka odbioru fazy lokalnej M-005. Właściciel potwierdza sprzęt, dostęp administracyjny, system, port, lokalny adres, sposób HTTPS, urządzenia do testu i miejsce kopii. W M-001 sprawdzamy SQLite na Macu. Pierwsze sprawdzenie na docelowym Linuxie jest pierwszym sprawdzeniem technicznym fazy 2, po ustaleniu architektury hosta i przed przygotowaniem finalnego obrazu. Codex potrzebuje dostępu do hosta i Compose przed próbą.

**Ślad wymagań.** Próbka dla AC-015, AC-020, AC-022 i AC-023. ADR-002–ADR-005, rejestr zmian przy przeniesieniu na Zimę.

**Weryfikacja.** Cursor sprawdza uruchomienie obrazu i kontrolę gotowości. Codex oraz właściciel potwierdzają zaufanie TLS, prywatny dostęp, integralność snapshotu i zgodność identyfikatorów oraz historii. Próba odzyskania obejmuje nowsze zapisy testowe i ich zachowanie przed cofnięciem. Codex symuluje nieudaną kopię i sprawdza, czy błąd jest sygnalizowany oraz czy ostatnia poprawna kopia nadaje się do odtworzenia.

**Wskazówka do specyfikacji zadań.** Oddzielić przygotowanie obrazu i środowiska od próby odtworzenia. Przygotować instrukcję faktycznego przełączenia dopiero po wyniku próby.

**Wynik M-006 (2026-12-18).** Pozytywny odbiór próby na Zimie, bez przekazywania zadań Cursorowi. [Raport prób i kopii](zima-rehearsal.md). Zamiast Compose wykorzystano osobne kontenery i skrypt Docker CLI. Zamiast cron działa timer systemd. Właściciel odłożył drugą kopię poza fizycznym nośnikiem do instalacji dysku zewnętrznego. Zachowano pozostałe kryteria odbioru panelu i odtworzenia.

### M-007 - Przełączenie rejestru i odbiór na Zimie

**Cel.** Uruchomić docelowy rejestr w sieci lokalnej i zachować ciągłość pracy niezależnie od Maca.

**Zakres i wynik.** Uzgodnione okno przełączenia, zatrzymanie zapisów na Macu, spójna kopia i jej odtworzenie, ustawienie adresów klientów, ewentualna ponowna rejestracja urządzeń z zachowaniem ID kart i autorów oraz odbiór po restarcie i rzeczywistym, kontrolowanym zapisie.

**Zależności i przygotowanie.** Udane M-006, akceptacja właściciela i ustalone okno migracji. Przygotowane urządzenie w LAN, którego test nie zależy od uruchomionego Maca, docelowy klient MCP, sprawdzony snapshot sprzed przełączenia i rozdzielenie kopii od danych aktywnych.

**Ślad wymagań.** AC-015, AC-020, AC-022–AC-023, ADR-002–ADR-005.

**Weryfikacja.** Przed dopuszczeniem rzeczywistych zapisów Codex przekazuje właścicielowi dowód gotowości, zaufania TLS, odczytu po restarcie oraz zachowania danych, ID, historii i powiązań. Na docelowej instancji sprawdza też, czy uzgodniony harmonogram kopii jest aktywny, pierwsza kopia rejestru poza nośnikiem Zimy ma potwierdzoną integralność, a symulowany błąd kopii jest sygnalizowany. Przejście na nowy adres sprawdza się oddzielnie dla każdej konfiguracji klienta dopuszczonej do wdrożenia. Właściciel decyduje, czy dopuścić zapis na Zimie. Jeżeli sprawdzenie zawiedzie przed jego dopuszczeniem, Zima pozostaje bez rzeczywistych zapisów, a po przywróceniu lokalnego adresu i ustawień klientów pracę wznawia się z zachowanego rejestru na Macu. Po zgodzie właściciel z innego urządzenia sprawdza odczyt i kontrolowany zapis MCP przy wyłączonym Macu. Jeśli Zima przyjęła nowe wpisy, przed ewentualnym cofnięciem należy wstrzymać zapisy, zabezpieczyć aktualny snapshot i zastosować sprawdzoną ścieżkę odzyskania nowszych danych.

**Wskazówka do specyfikacji zadań.** Przełączenie oddzielić od wcześniejszej próby. Wejście w rzeczywiste dane wymaga ustalonej kopii, dowodu odtworzenia i zgody właściciela na wykonanie migracji.

**Wynik M-007 (2026-12-18).** Pozytywny odbiór samodzielnej instancji produkcyjnej. Właściciel wybrał pustą bazę, potwierdził logowanie i działanie po restarcie. [Raport produkcyjny](zima-production.md). Integracje MCP i kopia na drugi fizyczny nośnik pozostają odłożone zgodnie z decyzjami właściciela.

## Rozwój po V1

Główny zakres (M-001–M-007) ukończono 27.12.2026. Poniższe etapy rozwijają działającą aplikację i nie otwierają ponownie jego odbioru. Zachowują numerację `M-`, ponieważ `R-` oznacza w tym workflow etapy poprawek po weryfikacji.

### M-008 - Jakość kart projektów

**Cel.** Karta zapisana przez agenta wystarcza do wznowienia pracy bez otwierania repozytorium.

**Zakres i wynik.** Pełny opis z technologiami, Plan i Kroki oparte na tych samych kamieniach milowych oraz trwała informacja o ukończeniu głównego zakresu. Zasady treści przechodzą z instrukcji serwera do opisów pól, a serwer sprawdza kompletność i zgodność przy rejestracji. Następnie technologie otrzymują osobne pole, a karta zatwierdzony układ v2 (VR-010, VR-011). Na końcu dashboard i lista projektów dostają układ v2 (VR-012–VR-015), który pokazuje treść tych kart w skrócie. [Uzgodnione zasady](../mcp-card-content.md).

**Zależności i przygotowanie.** M-005 i M-007 są zaakceptowane. Pierwsze zadanie nie wymaga migracji, drugie dodaje migrację 014, a trzecie nie zmienia bazy. Właściciel zdecydował 2026-12-27, że drugie zadanie nie czeka na formalny odbiór pierwszego (T1-10).

**Ślad wymagań.** F-002, F-005, AC-004, AC-005, AC-021, AC-025.

**Weryfikacja.** Testy lokalne i rejestracja projektu testowego w nowych sesjach Codexa i Claude Code na tymczasowej bazie, bez podpowiedzi o treści pól. Następnie próba powrotu do poprzedniej wersji na kopii bazy i wdrożenie na Zimie. Na produkcji tylko uzupełnienie istniejącej karty Project Managera za zgodą właściciela i jej odczyt po ID w obu klientach.

Task Delivery Register:

- Delivery status: in-progress
- [M-008-TASK-001](../tasks/M-008-card-quality/M-008-TASK-001-card-content.md) — definicje pól, krótsza instrukcja serwera oraz kontrola kompletności i zgodności przy rejestracji; depends on: M-005-TASK-010; status: blocked
- [M-008-TASK-002](../tasks/M-008-card-quality/M-008-TASK-002-card-layout-technologies.md) — nowy układ karty i osobne pole technologii w bazie, panelu i MCP; depends on: M-008-TASK-001; status: accepted (DL-092)
- [M-008-TASK-003](../tasks/M-008-card-quality/M-008-TASK-003-dashboard-list-layout.md) — nowy układ dashboardu i listy projektów, kolejność według ostatniej zmiany; depends on: M-008-TASK-002; status: draft
- Completion rule: wszystkie trzy zadania zaakceptowane przez `cc-task-verify`, wdrożone na Zimie i sprawdzone w obu klientach. Karta Project Managera jest uzupełniona według nowych zasad.

## Dependency Map

- Lokalny start i SQLite z M-001 umożliwiają pierwszy trwały przebieg w M-002. Wczesny dialog MCP z M-001 jest warunkiem chronionego zapisu w M-004.
- Zapis, odczyt i sesja właściciela z M-002 umożliwiają dalsze widoki i operacje w M-003 oraz początkowy odczyt MCP. M-004 korzysta z ukończonych zachowań M-003 przy końcowej weryfikacji wspólnych zapisów i konfliktów.
- M-005 łączy działający panel, pełny przebieg Codexa i odbiór Claude Code przez właściciela. Ochrona oddzielnego rejestru jest warunkiem próby na rzeczywistym projekcie. Faza 2 standardowo zaczyna się po odbiorze lokalnym i odbiorze obu klientów. Ewentualny wyjątek wymaga osobnej decyzji właściciela według ścieżki awaryjnej M-005.
- M-006 dostarcza odtworzenie i gotowość hosta. Dopiero potem właściciel może zatwierdzić przełączenie w M-007.

```mermaid
flowchart TD
  M001["M-001 Start lokalny i próba MCP"] -->|SQLite i uruchomienie| M002["M-002 Pierwszy zapis z panelu"]
  M001 -->|Potwierdzenie w Codexie| M004["M-004 Zapis i powiązania przez MCP"]
  Assets["A-001–A-004 i środowisko testów UI"] --> M002
  M002 --> M003["M-003 Pełny panel"]
  M003 --> M004
  M004 --> M005["M-005 Codex i Claude Code"]
  Data["Oddzielna baza właściciela i sprawdzona kopia"] --> M005
  M005 -->|AC-014 i odbiór obu klientów| M006["M-006 Zima i próba odtworzenia"]
  M005 -. Wyłącznie awaryjnie po osobnej zgodzie właściciela .-> M006
  Zima["Host, dysk, adres i HTTPS"] --> M006
  M006 -->|Dowód odtworzenia i zgoda właściciela| M007["M-007 Przełączenie i odbiór AC-015"]
```

## Validation And Review Gates

| Przejście | Wymagany dowód | Odpowiedzialność |
| --- | --- | --- |
| Fundament → pierwszy zapis | Świeży start, migracja, build i odczyt z izolowanej bazy SQLite | Cursor wykonuje samokontrolę. Codex powtarza podstawowe sprawdzenie. |
| Próba → włączenie chronionych operacji | Dialog Codexa z akceptacją i odmową oraz brak mutacji w próbie klienta bez obsługi potwierdzeń | Codex przygotowuje środowisko i dowód. Właściciel odpowiada w faktycznej sesji. |
| Pierwszy i kolejne widoki → odbiór | E2E, axe i porównanie z właściwym stanem VR, kontrast, fokus, klawiatura i obszary dotyku | Codex dysponuje przeglądarką, axe i wzorcem przed pierwszym zadaniem UI. Właściciel ocenia zgodność w ramach odbioru. |
| Przed rzeczywistym wpisem na Macu | Oddzielna baza właściciela, sprawdzona procedura kopii i udane odtworzenie danych próbnych | Codex dokumentuje sprawdzenie przed działaniem z realnymi danymi. |
| Mac → faza 2 | AC-014 i pełna zgodność uzgodnionego zakresu Codexa i Claude Code. Awaryjnie wymagana jest osobna zgoda właściciela na opisane ograniczenie według M-005 | Codex dokumentuje wyniki. Właściciel akceptuje odbiór i podejmuje odrębną decyzję w sytuacji awaryjnej. |
| Przygotowanie Zimy → odtworzenie docelowe | Próbne odtworzenie na osobnym wolumenie, sprawdzenie ID i nowszych zapisów po próbie odzyskania, wykrycie nieudanej kopii, osiągalność w prywatnym HTTPS | Codex i właściciel Zimy. Właściciel zleca właściwe przełączenie. |
| Odtworzenie docelowe → dopuszczenie zapisów | Odczyt po restarcie, sprawdzone dane, ID i powiązania oraz zaufany HTTPS. Na docelowej Zimie działa harmonogram kopii, pierwsza kopia poza nośnikiem ma potwierdzoną integralność, a błąd kopii jest sygnalizowany. Mac pozostaje możliwą ścieżką powrotu do czasu zapisu na Zimie | Codex przedstawia dowód. Właściciel podejmuje decyzję o dopuszczeniu rzeczywistych zapisów. |
| Pierwsze zapisy na Zimie → gotowość | AC-015 po restarcie, sprawdzone kopie, panel i potwierdzony zapis z innego urządzenia | Codex i właściciel. W razie powrotu zachowują aktualny stan Zimy przed odzyskaniem danych. |

## Tooling, Accounts, And Setup Prerequisites

- Node 26 LTS, npm, Git, SDK MCP i sterownik SQLite trzeba potwierdzić na Macu w M-001, a sterownik i obraz na docelowym Linuxie w M-006. Cursor przygotowuje podstawę build/test, Codex weryfikuje odtwarzalność.
- Runner Vitest i odizolowane fixtures należą do fundamentu. Codex przygotowuje Playwright, Chromium, axe, podgląd VR i testowe logowanie przed M-002. Mobilne Safari lub telefon jest gotowy do pełnego sprawdzenia M-003.
- Konta i konfiguracje agentów pozostają lokalne. M-001 wymaga interaktywnego dostępu właściciela do Codexa. M-004 wymaga testowych poświadczeń i katalogów. W M-005 właściciel zapewnia dostęp do Codexa i Claude Code. Żaden sekret nie trafia do Git.
- Właściciel przygotowuje dostęp do Zimy, HTTPS i urządzenie do odbioru w fazie 2. Konfiguracje wdrożenia, obszar kopii i próba odtwarzania są w M-006. Poświadczenia i prywatne certyfikaty przetwarza się oddzielnie od dokumentacji.

## Launch Or Release Readiness

Pierwszy rzeczywisty projekt na Macu należy do AC-014 w M-005 i wymaga oddzielnej bazy oraz sprawdzenia odtworzenia przed zapisem. Rozpoczęcie fazy 2 w zwykłym trybie wymaga akceptacji AC-014 i działających integracji Codexa i Claude Code w uzgodnionym zakresie. Stałe użycie w sieci lokalnej zaczyna się po próbie odtworzenia, dopuszczeniu zapisów przez właściciela i sprawdzeniu AC-015.

## Risks And Sequencing Tradeoffs

- **MCP i potwierdzenie.** Sam transport nie gwarantuje prawdziwego dialogu. Wczesna próba w M-001 oddziela ryzyko kompatybilności od pracy nad panelem. Codex odnotowuje warunki, w których zapis był zablokowany.
- **Zapis do źródłowej karty z kopii.** M-004 wymaga dowodu poprawnego wyboru projektu i braku nieuprawnionej mutacji przed lokalnym odbiorem.
- **Brak źródeł wizualnych w pierwszym zadaniu UI.** Sprawdzić zasoby i zatwierdzone stany przed zadaniem zależnym od tych materiałów. Brak materiału wraca do właściciela designu.
- **Utrata danych przy przełączeniu.** Sprawdzić odtworzenie i odzyskanie nowszych zapisów na kopii próbnej. Zapisy na Macu zamrozić przed snapshotem docelowym. Po zaakceptowaniu zapisów na Zimie chronić aktualny stan przed cofnięciem.

## Assumptions To Validate

- Zainstalowany runtime Maca i wybrana aplikacja Codex pozwolą odtworzyć próbę. M-001 potwierdzi to na syntetycznej bazie.
- Zatwierdzone stany VR są dostępne do porównania. Codex sprawdza dostęp przed pierwszym zadaniem UI.
- Zima udostępni lokalny wolumen, Compose i prywatne HTTPS. Warunki te zostaną sprawdzone w M-006, kiedy host będzie przygotowywany.

## Open Planning Decisions

- Szczegóły hosta, adresu, certyfikatu, kopii oraz urządzenia do odbioru właściciel potwierdza przed M-006. Datę i zgodę na właściwe przełączenie ustala przed M-007.
- Wynik testu możliwości poszczególnego klienta rozstrzyga, czy podłączenie będzie bezpośrednie. Jeśli wynik wymaga zmiany architektury lub uzgodnionego zakresu, Codex przedstawia właścicielowi dowód. Potrzebę skorzystania ze ścieżki awaryjnej ocenia się dopiero po wystąpieniu konkretnego problemu.

## Handoff To Task Specification

Pierwszy kandydat dla `cc-task-spec` to najmniejszy fragment M-001, który daje uruchomienie na loopback z izolowaną SQLite, pierwszą migracją i sprawdzeniem na świeżym checkout. Pakiet startowy powinien dziedziczyć ADR-001 i ADR-002, zapisać powtarzalne polecenie weryfikacji oraz przypisać niezależne sprawdzenie Codexowi. Od pierwszego pakietu przekazanie zadania obejmuje użyte ustawienia zależne od środowiska do rejestru zmian dla Zimy. Interaktywny test MCP z właścicielem jest kolejnym fragmentem M-001. Pełny UI, chronione operacje na danych projektów i Zima mają swoje późniejsze warunki wejścia w tym planie.
