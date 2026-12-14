---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-004
task_ref: M-003-TASK-004
revision: 1
milestone: M-003
created: 2026-12-14
updated: 2026-12-14
sources:
  - docs/project/implementation-plan.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
  - docs/project/design-source/ProjectDetail.tsx
  - docs/project/technical-architecture.md
  - docs/project/delivery-log.md
related:
  - docs/project/implementation-plan.md
depends_on:
  - M-003-TASK-003
tags: [owner, history, sqlite]
---

# M-003-TASK-004 - Historia aktualizacji i korekty wpisów

## Objective

Właściciel dopisuje aktualizację na karcie projektu, rozpoznaje autora i czas wpisu, a po korekcie widzi aktualną treść oraz może rozwinąć pierwotną. Ponowienie po utracie odpowiedzi nie duplikuje aktualizacji ani korekty.

## Scope

- Historia S-003, trwałe dodawanie i korekta wpisu przez właściciela, wersjonowanie, ponawianie i prezentacja autorów.
- Model odczytu rozróżnia autora właściciela i agenta. W tej dostawie zapis przez panel pochodzi z sesji właściciela. Wariant agenta sprawdza się na danych syntetycznych. Zapis przez MCP należy do M-004.
- Dashboard i projekcja ostatniej aktywności należą do M-003-TASK-005. Ten etap dostarcza im trwałe dane z potwierdzonych zapisów.

## Completion Boundary And Dependencies

- Wpisy i kolejne korekty są trwałe po restarcie i widoczne na karcie. Konflikt zachowuje nowszą treść oraz szkic. Korekta nie aktualizuje bieżącego stanu, planu, kroków ani statusu.
- Dozwolone obszary to `src/projects/` z wyjątkiem `src/projects/routes.ts`, wpięcie historii w `src/app.ts` i `src/server.ts`, migracja `006` i rejestracja w `src/db/migrations.ts`, karta S-003, używane przez nią komponenty i style, klient HTTP panelu oraz wąskie testy. Istniejące odczyty można rozszerzyć o dane historii bez zmiany ich dotychczasowych pól.
- Lokalna zmiana w `src/projects/routes.ts` jest odrębną pracą. Zachowaj istniejące migracje, sesje, kontrakty tworzenia projektów, pól i kroków oraz zależności. Usuwanie wpisów i zmiany w innych widokach są poza zakresem.

## Context And Source Of Truth

- [F-004, AC-008 i AC-009](../../project/functional-spec.md#f-004---historia-aktualizacji-i-korekty), [AC-012 dla współbieżnej korekty w panelu](../../project/functional-spec.md#f-005---ustalanie-projektu-i-zapisy-przez-mcp) i [ADR-002 oraz ADR-006](../../project/technical-architecture.md).
- [S-003](../../project/screen-spec.md#s-003---karta-projektu), [VR-005 desktop](https://designs.magicpath.ai/v1/steadily-storm-1138), [VR-006 telefon](https://designs.magicpath.ai/v1/happily-sky-2775) i [źródło makiety karty](../../project/design-source/ProjectDetail.tsx). Użyj sekcji „Historia” w stanie typowym i nowego projektu, rozwijanego „Skorygowano” oraz istniejącego wzorca konfliktu i błędu zapisu. Edycja korekty odbywa się w miejscu. Oba motywy wynikają z [systemu projektu](../../project/design-system.md).
- [DL-017](../../project/delivery-log.md#dl-017---m-003-task-003--revision-2) ustala przykład rozdzielenia utrwalonego wyniku polecenia od aktualnej projekcji karty.

## Preconditions And Current State

- Baza implementacji to `a00f7f1` na `dev`. Migracja `005`, operacje na krokach i edycja pól są zaakceptowane. Sekcja historii obecnie wyświetla stan pusty.

## Temporary Arrangements

- Do M-003-TASK-005 pozostaje obecny sposób prezentowania ostatniej aktywności poza historią. Zapisane wpisy i korekty udostępniają metadane potrzebne do późniejszego odczytu aktywności.

## Required Implementation Behavior

1. Migracja `006` zachowuje istniejące dane i rejestry ponowień. Historia ma stałe ID wpisu i powiązanie z projektem. Przechowuje pierwotną oraz aktualnie obowiązującą treść, wersję, autora, źródło i czas dodania. Każda korekta zachowuje poprzednią treść i własnego autora, czas oraz numer wersji. Druga i dalsze korekty nie zastępują pierwotnej treści ani tożsamości oryginalnego autora. Odczyt historii zwraca najnowszą treść każdego wpisu w deterministycznej kolejności według czasu utworzenia malejąco i stałego ID dla remisów. Korekta pozostaje przy pierwotnym wpisie.
2. Udostępnij chronione operacje odczytu historii, dodania aktualizacji i korekty. Zastosuj istniejące zabezpieczenia hosta, sesji i mutacji. Serwer ustala autora, typ i źródło z uwierzytelnionego kontekstu oraz czas UTC. W panelu autor i czas mają polskie etykiety, a czas jest formatowany w Europe/Warsaw. Autor agenta jest rozpoznawalny po zapisanym typie i nazwie klienta, kiedy jest znana. Panel nie może przypisać sobie tożsamości agenta. Właściciel może skorygować wpis niezależnie od jego pierwotnego autora.
3. Waliduj niepustą po przycięciu treść i poprawny Unicode według istniejącego wzorca tekstowego. Przyjmij limit 4000 punktów kodowych, taki jak dla dłuższych pól karty. Sprawdzaj parę ID projektu i wpisu. Renderuj treść jako tekst. Korekta wymaga oczekiwanej wersji wpisu. Nieaktualna wersja zwraca bieżącą treść, wersję, autora i czas do porównania, bez zmiany danych.
4. Dla każdej mutacji atomowo zapisz efekt, metadane i wynik polecenia związany z uwierzytelnionym autorem, operacją oraz kluczem ponowienia. Identyczny klucz i polecenie zwracają utrwalony wynik także po późniejszej korekcie i restarcie. Inna treść, projekt, wpis lub wersja pod tym samym kluczem w ramach tej samej operacji powodują konflikt klucza. Dwa świadomie złożone polecenia z różnymi kluczami mogą utworzyć dwa wpisy o tej samej treści. Konflikt wersji i awaria przed zatwierdzeniem nie zmieniają historii.
5. Na karcie pokaż pole „Nowy wpis w historii”, akcję „Dodaj wpis” i stan pusty. Wiersz pokazuje aktualny tekst, autora i czas wpisu. „Koryguj” otwiera edytor w miejscu. Po zapisie „Skorygowano” pozwala rozwinąć pierwotną treść. Przy konflikcie pokaż nowszą wartość i zachowany szkic oraz użyj istniejących działań S-003. „Zapisz moją wersję” wymaga nowego klucza i podstawy z porównania. Zachowaj fokus po otwarciu, przejściu do porównania i zamknięciu edycji.
6. Przy błędzie zachowaj szkic. Ogłoś błąd i udostępnij „Ponów”, które wysyła tę samą treść, wersję i klucz. Zmiana treści lub świadoma zmiana podstawy rozpoczyna nowe polecenie. Aktualizuj widok dopiero po potwierdzonym zapisie. Rozróżnij utrwalony wynik ponowienia i bieżący odczyt, żeby starsza odpowiedź nie cofnęła widocznej korekty ani nie zamknęła innego szkicu. Użyj obszarów interakcji i obsługi klawiatury S-003.

## Constraints And Decision Boundaries

- Cursor dobiera układ migracji, nazwy nowych operacji i podział komponentów. W raporcie wskazuje kontrakt odpowiedzi, wzorzec wspólnego zapisu dla M-004 i dane aktywności dla M-003-TASK-005.
- Zachowaj obowiązujące zasady sesji, współbieżności i makiety. Zgłoś rozbieżności wymagające zmiany zakresu albo projektu interfejsu.

## Acceptance Criteria

- **A · AC-008 i S-003.** Historia odróżnia autora właściciela i agenta oraz pokazuje czas. Dwie kolejne korekty zachowują oryginał i metadane, a odczyt po restarcie pokazuje ostatnią korektę. Inne pola projektu pozostają zgodne z zapisanym stanem.
- **B · AC-009, AC-012 i ADR-002.** Konkurencyjna korekta zgłasza konflikt bez utraty szkicu. Ponowienie dodania i korekty po utracie odpowiedzi zwraca pierwszy efekt bez dublowania. Niezależne dodanie o tej samej treści tworzy odrębny wpis.
- **C · S-003.** Stany pusty, typowy, skorygowany, konflikt i błąd są czytelne w obu motywach. Dodawanie, korekta, akcje po konflikcie i rozwinięcie oryginału działają klawiaturą.

## Allowed Cursor Self-Checks

- `npm run typecheck`, `npm run build` i `npm test -- <ścieżki zmienionych testów>` dla wąskich prób migracji, walidacji, wersji korekt i atomowego ponowienia na izolowanej SQLite.

## Codex Verification Plan

- Sprawdzić build, świeżą bazę i migrację z próbnej SQLite po `005`. Na produkcyjnym starcie użyć dwóch niezależnych sesji i testowych danych właściciela oraz syntetycznego autora agenta.
- Użyć tymczasowej wykonywalnej próby HTTP i Playwright. Sprawdzić dwa zapisy tej samej treści z różnymi kluczami, dwie korekty jednego wpisu, wyścig sesji, odrzucenie wpisu obcego projektu, utratę odpowiedzi po dodaniu i korekcie oraz ponowienie po późniejszej zmianie i restarcie. Porównać odpowiedzi, aktualny odczyt i rekordy SQLite. Sprawdzić zachowanie wartości karty oraz kroków.
- Porównać sekcję historii z VR-005/006 przy 390 i 1440 px w obu motywach. Sprawdzić granice 768 i 1280 px, axe, fokus, obszary interakcji oraz rozwijanie pierwotnej treści. Zachować podglądy do odbioru. Pełna próba mobilnego Safari lub telefonu pozostaje w odbiorze M-003.

## Cursor Handoff Format

- Podaj `M-003-TASK-004`, zmienione pliki, kontrakt HTTP i migracji, wyniki dozwolonych sprawdzeń i informacje potrzebne dashboardowi oraz MCP.

## Revision History

- Rewizja 1 — 2026-12-14. Pierwszy kontrakt dla Cursor.

## Codex Delivery History

### Verification Result — M-003-TASK-004 / revision 1

- Outcome: `accepted`. Kryteria A–C przeszły. [DL-018](../../project/delivery-log.md#dl-018---m-003-task-004--revision-1).
- W izolowanej kopii przeszły instalacja, typecheck, build i 66 testów Vitest, w tym migracja `005 → 006`. Próby na świeżej SQLite potwierdziły zapis z sesji i odrzucenie danych próbujących narzucić autora. Syntetyczny wpis agenta „Codex” pokazał nazwę oraz czas Europe/Warsaw. Korekta właściciela zachowała autora wpisu. SQLite potwierdziła dwa rekordy korekt i poprzednie wersje tekstu. Po restarcie odczyt zwrócił aktualną treść oraz oryginał. Pozostałe wartości karty nie zmieniły się.
- Dwie sesje potwierdziły konflikt korekt, zachowany szkic i wszystkie trzy działania po konflikcie. Obce ID zostało odrzucone. Osobne polecenia z tą samą treścią utworzyły różne wpisy. Ponowienia dodania i korekty po późniejszej zmianie i restarcie zwróciły pierwotny efekt i osobną bieżącą kartę. W Chromium po przerwaniu odpowiedzi za potwierdzonym zapisem oba ponowienia użyły własnych pierwotnych kluczy i pozostawiły jeden wpis w wersji 2.
- Klawiatura otworzyła korektę, rozwinęła oryginał, wykonała akcje konfliktu i przeniosła fokus do edytora lub akcji w wierszu. Kontrolki „Koryguj” i „Skorygowano” spełniły minima 44 × 44 i 40 × 40 px. Porównano VR-005/006 w obu motywach przy 390 i 1440 px, również granice 768 i 1280 px. Axe zgłosił zero naruszeń w czterech wariantach historii. Pełna próba mobilnego Safari lub telefonu pozostaje w M-003.
