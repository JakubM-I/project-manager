---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-002
task_ref: M-004-TASK-002
revision: 4
milestone: M-004
created: 2026-12-15
updated: 2026-12-19
sources:
  - docs/project/implementation-plan.md
  - docs/project/functional-spec.md
  - docs/project/technical-architecture.md
  - docs/project/screen-spec.md
  - docs/project/delivery-log.md
related:
  - docs/project/implementation-plan.md
depends_on:
  - M-004-TASK-001
tags: [mcp, codex, directory-binding, device]
---

# M-004-TASK-002 - Rejestracja urządzeń i powiązania katalogów

## Objective

Właściciel wiąże istniejący katalog z istniejącą kartą projektu. Świeża sesja Codexa rozpoznaje kartę, a kopia katalogu z tym samym plikiem może odczytać kartę źródłową bez potwierdzania prawa do samodzielnego zapisu.

## Revision 4 Correction — obowiązujące uzupełnienie rewizji 3

Właściciel zatwierdził korekty z [DL-026](../../project/delivery-log.md#dl-026---m-004-task-002--revision-3) 2026-12-19. Punktem wyjścia jest robocza implementacja rewizji 3 na `dev` po zaakceptowanym wdrożeniu odczytu MCP na Zimie. Rewizja 3 i jej kryteria A–D nadal obowiązują. Ta rewizja jest ograniczona do poniższych korekt.

1. **Odwołanie urządzenia a powiązanie.** W transakcji akceptacji i ustanowienia powiązania sprawdź, czy urządzenie wskazane we wniosku nadal istnieje i jest aktywne. Odwołanie między zgłoszeniem a decyzją musi uniemożliwić zastosowanie efektu; nie zapisuj aktywnego powiązania ani nie oznaczaj wniosku jako zastosowanego. Zwróć rozróżnialną odmowę, np. `device_revoked`. Odczyt wyniku dla pomocnika, gdy urządzenie jest już odwołane lub powiązanie przestało być aktywne, nie może umożliwić zapisania nowego lokalnego markera. Powtórzenie skutecznie zastosowanej operacji zachowuje jej historyczny wynik, ale nie przywraca nieaktywnego powiązania. Serwerowy odczyt kontekstu nadal odrzuca każde odwołane urządzenie.

2. **Odzyskanie lokalnego stanu.** Jeśli lokalne zakończenie zaakceptowanego wniosku jest trwale niemożliwe, np. katalog zniknął lub zmienił tożsamość, udostępnij jawne i bezpieczne zakończenie/porzucenie oczekującej lokalnej operacji. Po nim można złożyć nowy wniosek dla faktycznego katalogu; zatwierdzanie nowego powiązania pozostaje konieczne. Nie kasuj ani nie przepinaj aktywnych powiązań w bazie przy porzuceniu lokalnego wniosku. Zwykła chwilowa awaria HTTPS zachowuje wniosek i klucz ponowienia, żeby odzyskać tę samą operację. Po serwerowym odwołaniu urządzenia pomocnik ma umożliwić jawne ponowne zarejestrowanie tego urządzenia z nowym kluczem i nowym zatwierdzeniem właściciela, bez ręcznego kasowania plików. Stan aktywności sprawdzaj przez uwierzytelniony serwerowy odczyt, rozróżniając odwołanie od awarii sieci. Żadna z tych operacji nie może automatycznie przenieść powiązań albo nadpisać markera.

3. **Dokładne ID projektu.** Przenieś identyfikator od użytkownika/markera przez polecenie lokalne, żądanie, podpis, wniosek, akceptację, rejestr oraz odczyt dokładnie w otrzymanej postaci. Wartość całkowicie pusta lub złożona z białych znaków nadal jest błędna. Nie przycinaj spacji ani nie normalizuj dopuszczalnych ID, również starszych, włącznie z lokalną walidacją i routerem pomocnika. Dwie istniejące karty `" exact-legacy-id "` i `"exact-legacy-id"` muszą pozostać różne w całym przebiegu.

4. **Powtarzalna konfiguracja TLS i tokenu.** Podaj działający przykład lokalnego uruchomienia pomocnika z weryfikacją zaufanego CA Zimy na macOS, np. Node `--use-system-ca`. Jeżeli pomocnik uruchamiany jest przez npm, zachowaj poprawny rzeczywisty katalog rozmowy dla `attest` (por. rewizja 3). Zapewnij ścieżkę konfiguracji bez wpisywania jawnego tokenu w poleceniu/historii terminala, np. odczyt tokenu ze standardowego wejścia albo z chronionego pliku. Zapisany token pozostaje poza Git, z uprawnieniami tylko dla właściciela; zwracaj jedynie informację o wyniku konfiguracji. Nie wyłączaj ani nie obchodź weryfikacji TLS.

### Odbiór korekty

- **R4-A / C:** odwołaj urządzenie po zgłoszeniu wniosku, przed akceptacją. Oczekuj odmowy z serwera, braku nowego aktywnego powiązania i braku lokalnego markera po próbie `complete`. Analogicznie po odwołaniu pomiędzy serwerową akceptacją a lokalnym zakończeniem. Istniejące odczyty bez poświadczenia pozostają chronione i działają.
- **R4-B / B,C:** zasymuluj przeniesienie katalogu po akceptacji i przed `complete`; odmowa, jawne odblokowanie stanu, nowy wniosek i nowe zatwierdzenie pozwalają powiązać faktyczny katalog. Przerwane połączenie z HTTPS pozwala powtórzyć tę samą operację bez dubla. Odwołanie urządzenia pozwala po jawnej czynności i zgodzie ponownie zarejestrować urządzenie; stary klucz nie daje zweryfikowanego wyniku.
- **R4-C / A:** sprawdź pełne powiązanie i odczyt obu odrębnych starszych ID z powyższej próby. Każda operacja wskazuje dokładnie właściwy projekt.
- **R4-D / D:** pokaż powtarzalny przebieg konfiguracji i korzystania z pomocnika z zaufanym certyfikatem. Skonfigurowanie tokenu nie wymaga jawnego sekretu w argumentach polecenia. Codex sprawdzi też rzeczywiste połączenie oraz świeże rozmowy i odrębne testowe wdrożenie.
- Dozwolone obszary pozostają jak w rewizji 3 (pomocnik, jego wąski router, stan lokalny, repozytoria urządzeń/powiązań, administracja, formaty żądań, ograniczone testy). Dozwolone self-checks: typecheck, build i wąskie testy zmienionych modułów. Cursor podaje dokładne polecenia konfiguracji i odzyskania. Nie zmieniaj reguł zapisów projektów, interfejsu panelu ani produkcji. Lokalna zmiana w `src/projects/routes.ts` jest odrębna. Codex odpowiada za niezależny odbiór A–D i R4-A–D.

## Revision 3 Correction — obowiązujący kontrakt

Właściciel zaakceptował skorygowany ADR-004, gdy katalog ma potwierdzone powiązanie z konkretnym projektem. Produkcja na Zimie działa z natywnym HTTPS MCP, odczyt rzeczywistej karty został potwierdzony. Wcześniejsza rewizja jest zachowana niżej jako historia. Rewizja 3 zastępuje wymóg niezależnego dowodu kontekstu sesji z hosta oraz założenie wspólnej SQLite klienta i serwera, zachowując pozostałe wymagania, zwłaszcza w zakresie zgody właściciela.

### Wymagania korekty

1. **Rozdzielenie urządzenia i serwera.** Rozdziel istniejące polecenia lokalne i serwerowe `mcp:device`. Lokalny pomocnik na Macu (lub innym wspieranym systemie) trzyma klucz prywatny, pliki oczekujących operacji, rejestr kanonicznych ścieżek/tożsamości katalogów i marker `.project-manager.json`. Serwer Zimy trzyma rejestry i migrację 008. Klient korzysta z HTTPS, dedykowanego tokenu klienta oraz standardowego zaufania TLS. Nie stosuj współdzielonego pliku SQLite ani wyłączenia weryfikacji TLS. Lokalną konfigurację URL i tokenu przechowuj poza repozytorium z uprawnieniami tylko dla właściciela. Nie wymagaj globalnej instalacji dodatkowego MCP dla odczytu karty.

2. **Jawne powiązanie i zatwierdzenie.** Zapewnij wąski, chroniony tokenem MCP interfejs HTTP dla lokalnego pomocnika do złożenia wniosku rejestracji (etykieta, klucz publiczny), wniosku powiązania (aktywne urządzenie, dokładne ID projektu, nieprzezroczysta tożsamość katalogu podpisana kluczem urządzenia) i odczytu statusu własnego wniosku. Zastosuj istniejący guard MCP także do tych żądań. Powiąż wniosek z klientem, zakresem danych i istniejącą decyzją właściciela, odczyt statusu tylko dla tego klienta. Serwerowe polecenie administracyjne `pending/approve/decline` na Zimie pokazuje konkretny wniosek, weryfikuje hasło właściciela przy akceptacji i atomowo stosuje efekt. Rejestrację i przepięcie zatwierdza się oddzielnie. Pomocnik pobiera wynik przez uwierzytelnione HTTPS i dopiero wtedy zapisuje lokalny rejestr lub marker. Ponowienie po przerwaniu komunikacji kończy tę samą operację. Nie przesyłaj ścieżek lokalnych, kluczy prywatnych ani haseł w żądaniach pomocnika. Ręczne zatwierdzanie administracyjne jest rozwiązaniem V1 dla tej czynności, zgodnym z dotychczasowym mechanizmem decyzji właściciela.

3. **Poświadczenie lokalnego powiązania.** `get_context_challenge` nadal wydaje krótkotrwałe jednorazowe wyzwanie dla uwierzytelnionego klienta, dokładnego ID i celu odczytu. Lokalny `attest` otrzymuje nonce i pobiera dane wyzwania przez uwierzytelnione HTTPS (wąski odczyt wyzwania dla właściwego tokenu); z faktycznego `process.cwd()` sprawdza marker i prywatną rejestrację, w tym kanoniczną ścieżkę i tożsamość systemu plików. Nie przyjmuje ścieżki do poświadczenia, nie używa `INIT_CWD`. Podpisuje tylko spójne własne powiązanie, dokładny projekt i aktualne wyzwanie. Agent uruchamia pomocnik z katalogu rozmowy. Kopia, worktree, nowa ścieżka i sprzeczne ID przechodzą w odczyt źródła lub odmowę poświadczenia.

4. **Weryfikacja zdalna.** `read_project_context` weryfikuje podpis, termin, token, cel operacji, aktywne urządzenie i powiązanie, zgodność projektu i wyzwania oraz jego jednorazowość. Zwraca `verified: true` dla zatwierdzonej i podpisanej lokalnej tożsamości katalogu oraz informację `verificationMethod: local_directory`. Nie żądaj `roots/list` od klientów ani nie próbuj odczytać ścieżki klienta z Zimy. Nie zwracaj lokalnej ścieżki w wyniku. Nieaktualny, brakujący, ponowiony lub niezgodny podpis nadal zwraca `verified: false`. Usuń z aktywnego kontraktu zależność od `session_context_missing` wywołanej samym brakiem MCP roots. Model zaufania oznacza weryfikację powiązania, nie kryptograficzne powiązanie z identyfikatorem rozmowy.

5. **Konfiguracja agentów.** Przekaż jeden powtarzalny przykład przebiegu (administrowanie poświadczeniem, zatwierdzenie konkretnego ID i katalogu, uruchomienie pomocnika z katalogu rozmowy, wyzwanie i odczyt przez już zarejestrowany MCP). Nie wprowadzaj automatycznej rejestracji projektów, zmiany statusu ani zapisu pól, kroków lub historii. Te operacje należą do M-004-TASK-003/004. Zachowaj produkcyjne `PM_PUBLIC_ORIGIN`, `PM_MCP_ENABLED=true`, zabezpieczenia tokenów, panel oraz poprzedni odczyt MCP.

### Kryteria dodatkowe rewizji 3

- **A/B**: dwie powiązane ścieżki na Macu przechodzą `verified: true` w świeżych rozmowach Codex Desktop z serwerem w odrębnym środowisku testowym; niepowiązana kopia i worktree mają `verified: false` lub lokalną odmowę podpisu, lecz odczyt źródła po ID działa. Przepięcie jednej nie zmienia drugiej.
- **C**: serwer nie wymaga dostępu do dysku klienta. Brak lub odmowa zatwierdzenia, niewłaściwy token, podpis, cel, inny projekt, odwołane urządzenie, stare powiązanie i ponowione wyzwanie nie dają zweryfikowanego wyniku ani nowych aktywnych powiązań. Weryfikacja nie przyznaje prawa do modyfikacji danych projektu.
- **D**: osobna testowa baza po migracji 007→008, produkcyjny build z HTTPS i konfiguracją MCP oraz oddzielny stan klienta. Powtórzenie udanych odczytów i jawnej odmowy. Sprawdzenie na testowym kontenerze lub osobnej instancji Zimy przed aktualizacją produkcji. Nie używaj rzeczywistego projektu właściciela jako fixture.

Dozwolone dodatkowo: wąskie endpointy administracyjne pomocnika, konfiguracja jego zdalnego dostępu, spięcie w `src/app.ts` i `src/server.ts`, wąskie testy. Cursor może uruchomić dotychczasowe dozwolone self-checks i sprawdzenia jednostkowe nowego protokołu. Codex wykonuje niezależny odbiór z rzeczywistym klientem, rozdzieleniem urządzenia i serwera oraz regułami A–D. Nie wdrażaj ani nie zmieniaj produkcji w ramach implementacji Cursor. Baza Git to `531e585` na `dev` z zachowaną roboczą implementacją rewizji 2 i zaakceptowanymi zmianami wdrożeniowymi. Lokalna zmiana w `src/projects/routes.ts` jest odrębna.

## Revision 2 Correction

- Właściciel zatwierdził korekty z [DL-023](../../project/delivery-log.md#dl-023---m-004-task-002--revision-1) 2026-12-15. Punktem wyjścia jest implementacja rewizji 1 w katalogu roboczym na `dev`.
- Poświadczenie rozpoznaje katalog na podstawie wiarygodnego kontekstu zaufanego hosta, powiązanego z konkretną sesją klienta. Dane podane procesowi przez wywołującego, w tym `INIT_CWD`, argument ścieżki i sam katalog uruchomienia procesu, nie zastępują dowodu z hosta. Przy braku dowodu operacja pozostaje bez zweryfikowanego powiązania. Uwierzytelniony odczyt karty źródłowej po dokładnym ID nadal działa.
- Rejestracja urządzenia i ustanowienie lub zmiana powiązania wymagają odrębnej, wiarygodnej akcji właściciela w zaufanej interakcji. Powiąż tę akcję z konkretną operacją i jej danymi. Dostęp do lokalnego polecenia lub plików procesu nie stanowi potwierdzenia. Przy braku zgody albo niezgodnym kontekście rejestry i plik powiązania pozostają bez zmian.
- Korekta pozostaje w granicach ADR-004 i nie udostępnia zapisów projektu przez MCP. Jeśli Codex nie zapewnia potrzebnego zaufanego kontekstu albo oddzielnego kanału decyzji właściciela, zgłoś to z konkretnym ograniczeniem do Codex przed zmianą architektury. W takim przypadku zachowaj opcję odczytu bez zweryfikowanego powiązania.
- Codex powtórzy próby dwóch katalogów, kopii, worktree i przepięcia. Sprawdzi odmowę bez wiarygodnego kontekstu lub zgody właściciela oraz brak zmian w rejestrze. Po wdrożeniu powtórzy odbiór w świeżej sesji Codexa.

## Scope

- Rejestracja i odwołanie urządzenia, lokalne ustanowienie i zmiana powiązania, wersjonowane odwołanie w katalogu, odczyt kontekstu oraz lokalne poświadczenie według ADR-004.
- Weryfikacja poświadczenia na potrzeby odczytu kontekstu. Zapis danych projektu przez agenta, zatwierdzanie operacji w kliencie i tworzenie karty pochodnej są zadaniami M-004-TASK-003 i M-004-TASK-004.

## Completion Boundary And Dependencies

- Dwa niezależne katalogi mogą wskazywać tę samą kartę. Przepięcie jednego zachowuje drugie powiązanie. Kopia, dodatkowe worktree i nierozpoznana zmiana ścieżki pozostają bez zweryfikowanego powiązania do jawnego działania właściciela.
- Dozwolone obszary to moduły powiązań i administracyjne polecenia lokalne, migracja `008` i jej rejestracja, wymagane podłączenie w konfiguracji i starcie aplikacji, moduł MCP oraz wąskie testy. Dozwolone jest odczytowe użycie istniejącego repozytorium projektów.
- Zachowaj istniejące kontrakty odczytu karty i tokenów, sesje panelu oraz zapisy projektów. Lokalna zmiana w `src/projects/routes.ts` pozostaje odrębna. W repozytorium nie umieszczaj prywatnych danych urządzenia, lokalnego rejestru ani konfiguracji osobistych klientów.

## Context And Source Of Truth

- [F-005 i AC-010, AC-013, AC-018, AC-022, AC-023](../../project/functional-spec.md#f-005---ustalanie-projektu-i-zapisy-przez-mcp) w części dotyczącej odczytu, tożsamości katalogu i powiązań.
- [ADR-004 oraz granica urządzenia i serwera](../../project/technical-architecture.md#api-contracts-and-integration-boundaries), [S-004](../../project/screen-spec.md#s-004---interakcja-przez-mcp) i [M-004](../../project/implementation-plan.md#m-004---wspólne-dane-powiązania-katalogów-i-zapisy-mcp-w-codexie).
- [DL-022](../../project/delivery-log.md#dl-022---m-004-task-001--revision-2) potwierdza odczyt MCP i cykl życia tokenów.

## Preconditions And Current State

- Baza to `7a9c9d7` na `dev`. MCP jest odczytowy i korzysta z osobnych tokenów klientów. Testy użyją odrębnej SQLite, syntetycznych kart i tymczasowych katalogów oraz odizolowanych tożsamości urządzeń.

## Temporary Arrangements

- Właściciel rejestruje urządzenie i potwierdza powiązanie w lokalnej interakcji administracyjnej poza narzędziami agenta. Do czasu odbioru zapisu MCP zweryfikowany kontekst służy wyłącznie do odczytu.

## Required Implementation Behavior

1. Rejestracja urządzenia po działaniu właściciela zapisuje stabilne ID, klucz publiczny i stan rejestracji. Klucz prywatny oraz zapis ścieżek i tożsamości katalogów pozostają lokalne poza repozytorium. Odwołanie urządzenia unieważnia możliwość dalszego potwierdzania jego powiązań bez restartu.
2. Jawne powiązanie istniejącego projektu z katalogiem weryfikuje ID w rejestrze i zapisuje `.project-manager.json` z wersją formatu i dokładnym ID. Oddzielny rejestr lokalny rozpoznaje urządzenie, kanoniczną ścieżkę i tożsamość faktycznego katalogu. Jest najwyżej jedno aktywne powiązanie na katalog. Powiązanie drugiego katalogu ani przepięcie pierwszego nie zmienia karty i nie modyfikuje innych powiązań. Rozbieżność pliku i rejestru, w tym po przerwanym zapisie, zwraca jednoznaczny stan do ponowienia. Ponowienie dotyczy istniejącego projektu.
3. Narzędzie lokalne sprawdza katalog z zaufanego kontekstu uruchomienia. Sam argument ścieżki, tekst podany przez model ani posiadanie pliku lub tokenu MCP nie stanowią dowodu. Narzędzie podpisuje krótkotrwałe poświadczenie związane z klientem, urządzeniem, projektem, aktywnym powiązaniem, celem operacji i wyzwaniem serwera. Serwer wiąże wyzwanie z uwierzytelnionym klientem i sprawdza podpis, ważność, zgodność kontekstu i bieżący stan rejestracji oraz powiązania. Wyzwanie użyte do weryfikacji nie autoryzuje kolejnej operacji. Poświadczenie odczytu kontekstu nie może zostać użyte w przyszłym zapisie.
4. Rozróżnij odczyt ze zweryfikowanego powiązania, odczyt źródła z samego ID, brak powiązania, błędny plik, nieznane ID i niezgodną rejestrację. Kopia, oddzielne worktree i katalog po nierozpoznanej zmianie ścieżki mogą odczytać kartę po ID, jeśli klient ma ważny token. Odczyt nie przepisuje pliku, nie rejestruje katalogu i nie modyfikuje karty. Nie udostępniaj tokenów, prywatnego klucza ani lokalnych ścieżek w odpowiedziach lub logach.

## Constraints And Decision Boundaries

- Cursor dobiera format lokalnego rejestru, nazwy poleceń, reprezentację poświadczenia i sposób przechowania klucza w granicach ADR-004. Handoff opisuje granicę zaufania oraz dokładny przebieg konfiguracji i weryfikacji.
- Jeśli klient nie dostarcza wiarygodnego kontekstu uruchomienia, zwróć kontekst bez zweryfikowanego powiązania. Eskaluj potrzebę zmiany tej granicy lub modelu zatwierdzania przez właściciela.

## Acceptance Criteria

- **A · AC-013 i AC-023.** Świeża sesja rozpoznaje dokładne ID z każdego z dwóch jawnie powiązanych katalogów. Przepięcie jednego zmienia tylko jego powiązanie.
- **B · część odczytowa AC-018 i AC-022.** Kopia, oddzielne worktree, nierozpoznane przeniesienie i niespójny plik nie dają zweryfikowanego powiązania. Ważny token pozwala odczytać źródło po znanym ID. Nie powstają dodatkowe karty ani powiązania.
- **C · ADR-004.** Poświadczenie jest weryfikowane dla konkretnego klienta i kontekstu. Nieaktualne lub niezgodne poświadczenie i odwołane urządzenie nie potwierdzają powiązania. Działają istniejące odczyty MCP.

## Allowed Cursor Self-Checks

- `npm run typecheck`, `npm run build` i `npm test -- <ścieżki zmienionych testów>` do wąskich prób migracji, tożsamości katalogów, powiązań, ważności poświadczeń i spójności rejestru na izolowanej SQLite.

## Codex Verification Plan

- Sprawdzić build, świeżą bazę i aktualizację próbnej SQLite po `007`. Użyć syntetycznego projektu i dwóch tożsamości urządzenia. Przygotować dwa niezależne katalogi, rzeczywistą kopię, oddzielne worktree i próbę zmiany ścieżki.
- Przejść jawne powiązanie, odczyt w świeżych sesjach Codexa, ponowienie po przerwaniu operacji, zmianę jednego powiązania i odwołanie urządzenia. Porównać aktywne powiązania przed i po próbie oraz potwierdzić brak zmiany kart. Sprawdzić odmowy przy brakującym lub nieważnym kontekście i zachowanie dotychczasowego odczytu.
- Zweryfikować granicę lokalnych i serwerowych danych. Po próbie odwołać testowe poświadczenia i usunąć tymczasową konfigurację klienta.

## Cursor Handoff Format

- Podaj `M-004-TASK-002`, pliki, sposób lokalnej konfiguracji, kontrakt stanów, wyniki dozwolonych sprawdzeń i zaobserwowane ograniczenia.

## Revision History

- Rewizja 1 — 2026-12-15. Pierwszy kontrakt dla Cursor.
- Rewizja 2 — 2026-12-15. Zatwierdzona korekta poświadczenia katalogu i zatwierdzania zmian przez właściciela.
- Rewizja 3 — 2026-12-19. Właściciel zaakceptował korektę ADR-004 dla powiązanego katalogu i rozdzielenie urządzenia klienta oraz Zimy.
- Rewizja 4 — 2026-12-19. Właściciel zatwierdził zakres korekty z DL-026: odwołanie, odzyskanie lokalnego stanu, dokładne ID i konfigurację TLS/tokena.

## Codex Delivery History

### Verification Result — M-004-TASK-002 / revision 1

- Outcome: `changes-required`. [DL-023](../../project/delivery-log.md#dl-023---m-004-task-002--revision-1).
- W izolowanej kopii przeszły instalacja, typecheck, build i 176 testów Vitest, w tym migracja z wcześniejszej bazy. Proces produkcyjny na osobnej SQLite zweryfikował kontekst dwóch powiązanych katalogów, odmowę poświadczenia dla kopii, dodatkowego worktree i przeniesionego katalogu, odczyt źródła po ID, jawne przepięcie i odmowę lokalnego poświadczenia po odwołaniu urządzenia.
- Evidence C: przegląd `src/mcp-device.ts` wykazał, że poświadczenie opiera katalog na zmiennej środowiskowej `INIT_CWD`, którą może ustalić wywołujący. Test jednostkowy potwierdza wybór tej zmiennej zamiast katalogu procesu. W tej postaci serwer potwierdza podpis i powiązanie wskazanego katalogu bez dowodu, że to kontekst konkretnej sesji klienta.
- Evidence C: lokalne `register` i `bind` wykonują operację bez odrębnego potwierdzenia tożsamości albo działania właściciela w zaufanej interakcji. Sam lokalny dostęp do polecenia i pliku klucza nie oddziela właściciela od procesu agenta działającego na tym samym koncie.
- Required correction: oprzyj poświadczenie na kontekście przekazanym przez zaufany host i powiązanym z konkretną sesją. Gdy host nie daje takiego dowodu, wynik ma pozostać bez zweryfikowanego powiązania. Rejestrację i zmianę powiązania dopuść po wiarygodnym działaniu właściciela poza narzędziami agenta. Jeśli bieżący klient nie udostępnia potrzebnej granicy zaufania, zgłoś to do rozstrzygnięcia w ADR-004 przed proponowaniem innego mechanizmu.
- Verification after revision: powtórzyć zwykłe przypadki katalogów i sprawdzić, czy brak zaufanego kontekstu lub potwierdzenia powoduje odmowę bez modyfikacji danych. Świeża sesja Codexa pozostaje do odbioru z poprawioną granicą zaufania. Lokalna zmiana w `src/projects/routes.ts` była poza próbą.

### Verification Result — M-004-TASK-002 / revision 2

- Outcome: `blocked`. [DL-024](../../project/delivery-log.md#dl-024---m-004-task-002--revision-2).
- W izolowanej kopii przeszły instalacja, typecheck, build i 200 testów Vitest. Testy z kontrolowanym hostem potwierdziły odczyt kontekstu dla zgodnego katalogu oraz odmowę przy braku lub niezgodności deklaracji hosta. Próba na produkcyjnym starcie i osobnej SQLite potwierdziła odmowę zatwierdzenia po błędnym haśle, rejestrację dwóch urządzeń i jawne powiązania, odmowę dla kopii, worktree i przeniesionego katalogu, odczyt źródła, przepięcie i lokalną odmowę po odwołaniu urządzenia.
- Codex CLI `0.177.4`, uruchomiony w powiązanym katalogu z testową konfiguracją, wynegocjował Streamable HTTP `2025-06-18` i wykonał `read_project_card`. Jego komunikat inicjalizacji nie deklarował `roots`. Przy poprawnym lokalnym poświadczeniu kontrolowana sesja bez `roots` zwróciła `verified: false` i `session_context_missing`, zgodnie z kontraktem. Brakuje dowodu pozytywnego zweryfikowania kontekstu w rzeczywistym kliencie Codex. Próba dotyczyła CLI, osobnej próby aplikacji desktopowej nie wykonano.
- Weryfikacja korzystała z jednorazowego logowania nazwy klienta, wersji protokołu i obecności zdolności `roots` w kopii buildu. Do logu nie trafiały tokeny ani dane projektów. Tokeny testowe odwołano. Lokalna zmiana w `src/projects/routes.ts` była poza próbą.
- Brakujące wejście do odbioru: potwierdzony kanał zaufanego kontekstu dla obsługiwanego hosta Codex. Właścicielem decyzji pozostaje etap architektury i ADR-004. Do tego czasu powiązanie nie stanowi podstawy samodzielnego zapisu w M-004-TASK-003.


### Verification Result — M-004-TASK-002 / revision 3

- Outcome: `changes-required`. [DL-026](../../project/delivery-log.md#dl-026---m-004-task-002--revision-3).
- Evidence: `npm run typecheck`, `npm run build` i 188 testów Vitest (21 plików) przeszły. Na produkcyjnym buildzie z odrębnymi katalogami serwera i klienta, świeżą SQLite oraz testowym proxy HTTPS z zaufanym certyfikatem, rzeczywiste polecenia pomocnika i administracji serwera wykazały poprawną rejestrację, odmowę przy błędnym haśle, brak efektu przed akceptacją, ograniczenie odczytu wniosku do jego klienta, podpisany odczyt dwóch powiązanych katalogów bez roots, odmowę poświadczania kopii, odczyt źródła, odmowę ponowienia wyzwania oraz przepięcie jednego katalogu z zachowaniem drugiego. Pomocnik nie otworzył lokalnego pliku bazy. Serwer po odwołaniu urządzenia odrzucił jego podpisane poświadczenie. Kryteria A/B zakładają jeszcze rzeczywisty Codex Desktop i odrębne testowe wdrożenie na Zimie; ich odbiór pozostaje do powtórzenia po korekcie.
- Evidence C — po złożeniu wniosku powiązania i odwołaniu urządzenia przed akceptacją, `mcp:device:admin approve` odpowiedziało `bound`. Następnie lokalne `complete` odpowiedziało `bound` i utworzyło marker. Repozytorium `src/mcp/bindings.ts` sprawdza akceptację, ale w transakcji ustanowienia nie weryfikuje aktywnego urządzenia. To narusza wymóg C, że odwołane urządzenie nie tworzy nowego aktywnego powiązania.
- Evidence B/C — po zatwierdzeniu wniosku, a przed jego lokalnym zakończeniem przeniesiono katalog. `complete` odmówiło (`the directory for this request can no longer be read`). Ponowny `request-bind` dla nowej ścieżki odmówił (`a bind request is already waiting`), a serwer nie pozwala odrzucić zatwierdzonego wniosku. Lokalny stan pozostaje zablokowany bez dostępnej ścieżki naprawy. Po odwołaniu zarejestrowanego urządzenia serwer odrzuca jego poświadczenia, ale pomocnik odmawia `request-register` w tym stanie, błędnie żądając odwołania już odwołanego urządzenia. Zdalne odwołanie nie aktualizuje lokalnego stanu i brak jawnej ścieżki ponownej rejestracji.
- Evidence A — na syntetycznej bazie zawierającej dwie karty o odrębnych ID `" exact-legacy-id "` i `"exact-legacy-id"`, wniosek powiązania pierwszej zwrócił ID drugiej, a akceptacja związała katalog z drugą kartą. `src/mcp-device.ts` (readIdentifier) i `src/mcp/helper-routes.ts` przycinają ID. M-004-TASK-001 definiuje ID jako nieprzezroczyste, w tym dla starszych danych. Weryfikacja powiązania musi używać dokładnej wartości.
- Evidence D — na Macu z systemowym zaufaniem do lokalnego CA Zimy, zwykły `node` 26.8.1 przy `fetch("https://192.168.0.5:3100/healthz")` zgłosił `UNABLE_TO_GET_ISSUER_CERT_LOCALLY`. Ten sam odczyt przy `node --use-system-ca` zwrócił 200. Bieżące przykłady uruchomienia pomocnika nie zawierają wymaganego sposobu użycia zaufania systemowego. Nie ma potrzeby wyłączania TLS; wymagany jest powtarzalny przykład konfiguracji i wywołań, działający z rzeczywistym certyfikatem.
- Required correction: sprawdzaj aktywność urządzenia przed ustanowieniem powiązania w tej samej transakcji co decyzja i efekt; odmowa po odwołaniu nie może zapisać powiązania ani markera. Zapewnij jednoznaczną, odtwarzalną ścieżkę zakończenia lub porzucenia lokalnego oczekującego wniosku, którego efekt nie może zostać zapisany po zmianie katalogu, oraz bezpiecznego ponownego zarejestrowania urządzenia po stwierdzeniu odwołania przez serwer. Nie akceptuj nowego katalogu ani nie zastępuj czynnego powiązania bez osobnego zatwierdzenia właściciela. Zachowuj dokładne ID projektu w całym przebiegu, od lokalnego polecenia i żądania przez wniosek do powiązania i odczytu. Dołącz działający przebieg z systemowym CA (np. jawne `--use-system-ca` w odpowiednim poleceniu albo równoważne standardowe zaufanie TLS); nie sugeruj wyłączania weryfikacji TLS. Zadbaj, by instrukcja konfiguracji tokenu nie umieszczała jego jawnej wartości w historii poleceń, logach lub repozytorium.
- Unchanged scope: poprawki pozostają w rewizji 3 i zatwierdzonym ADR-004. Brak zapisów danych projektów; panel i istniejące odczyty MCP, produkcyjne HTTPS i odrębne backendy pozostają zgodne. Lokalna zmiana w `src/projects/routes.ts` była poza oceną. Nie modyfikowano produkcji.
- Verification after revision: powtórzyć build, testy i izolowane scenariusze HTTPS, w tym odwołanie pomiędzy złożeniem i zatwierdzeniem wniosku, przeniesienie katalogu pomiędzy akceptacją i zakończeniem, ponowną rejestrację po odwołaniu, oba dokładne starsze ID oraz uruchomienie pomocnika z zaufanym prywatnym CA. Następnie rzeczywisty Codex Desktop w dwóch świeżych rozmowach, kopia/worktree, zdalna próba na odrębnej instancji Zimy. Odbiór dopiero po A–D.


### Verification Result — M-004-TASK-002 / revision 4

- Outcome: `blocked` (środowisko końcowego odbioru). [DL-027](../../project/delivery-log.md#dl-027---m-004-task-002--revision-4).
- Evidence: `npm run typecheck`, `npm run build` i 205 testów Vitest (21 plików) przeszły. Niezależny test produkcyjnego buildu na świeżej SQLite, za osobnym testowym HTTPS, z prywatnym stanem klienta, potwierdził podpisany odczyt dwóch powiązanych katalogów bez roots, odmowę kopii i oddzielnego worktree, odczyt źródła, odmowę powtórzenia wyzwania i przepięcie jednego katalogu.
- R4-A/C: odwołanie urządzenia po zgłoszeniu, przed akceptacją zwróciło `refused/device_revoked`, bez rekordu powiązania i markera; odwołanie po akceptacji przed `complete` nie zapisało markera. Serwer odrzucił stare poświadczenie. R4-B: po zmianie ścieżki `complete` odmówiło, `abandon --binding` odblokowało lokalny stan, a nowy wniosek i oddzielna akceptacja pozwoliły powiązać faktyczny katalog. `re-register` potwierdziło odwołanie serwerowe, następnie nowa rejestracja i jawne powiązanie skutkowały `verified: true`. R4-C: obie karty `" exact-legacy-id "` i `"exact-legacy-id"` zostały oddzielnie powiązane oraz odczytane po swoich dokładnych ID. R4-D: konfiguracja tokenu przez stdin nie wyświetliła sekretu; lokalny Node z `--use-system-ca` potwierdził HTTP 200 na zaufanym HTTPS Zimy.
- Nowe defekty: brak stwierdzonych w powyższym zakresie. Próby na Macu użyły syntetycznych danych. `src/projects/routes.ts` pozostaje odrębny; do paczki testowej na Zimę wzięto ten plik z HEAD.
- Brakujące wejście: osobny kontener testowy i HTTPS na Zimie (port 3102) oraz dwie świeże rozmowy Codex Desktop w powiązanych katalogach. Codex przygotował lokalną paczkę `.local-data/zima-release/project-manager-zima-binding-r4-test.tar.gz` ze skryptem `deploy/zima/r4-test.sh`, poprosił właściciela o przeniesienie i uruchomienie jej, ponieważ właściciel sam wykonuje polecenia na Zimie. Próba gotowości portu 3102 jeszcze nie przeszła. Produkcja na 3100 działa. Potwierdzenie wdrożenia i zgoda na dwie rozmowy testowe to brakujące dane potrzebne do zakończenia odbioru przez Codex. Nie ma podstawy do kolejnej rewizji Cursor przy obecnym wyniku.


### Verification Result — M-004-TASK-002 / revision 4 — odbiór końcowy

- Outcome: `accepted`. [DL-028](../../project/delivery-log.md#dl-028---m-004-task-002--revision-4).
- Evidence: lokalne próby R4-A–D (205 testów, typecheck, produkcyjny build i niezależny test HTTPS) opisane przy DL-027 przeszły. Na Zimie uruchomiono osobny kontener testowy z migracjami, syntetycznym kontem, dwiema syntetycznymi kartami, odrębnymi danymi i Caddy pod portem 3102. Produkcyjne 3100 działało równolegle. Node z `--use-system-ca` zwrócił HTTP 200 na testowym HTTPS bez wyłączania TLS; konfiguracja tokena pomocnika użyła stdin.
- A/B/D: właściciel zatwierdził testowe urządzenie i dwa niezależne powiązania katalogów. Dwie świeże rozmowy Codex Desktop w powiązanych katalogach, z natywnym serwerem `pm_binding_r4`, rzeczywistym pomocnikiem uruchomionym z katalogu rozmowy i `read_project_context` zakończyły narzędziem MCP oraz zwróciły `verified: true`, `verificationMethod: local_directory` i odpowiednio kartę `R4 synthetic A` oraz `R4 synthetic B`. Niezależna próba faktycznej kopii markera z Maca przeciwko tej samej odrębnej instancji Zimy: odmowa lokalnego podpisu, `verified: false/no_credential`; `read_project_card` zwróciło poprawnie kartę źródłową po dokładnym ID. Oddzielny worktree i przepięcie katalogu sprawdzono w poprzedniej lokalnej próbie HTTPS rewizji 4.
- C: lokalna próba odwołań przed akceptacją oraz przed zapisaniem markera, odmowy i powtórzenia wyzwania zaliczona. Właściciel po odbiorze odwołał testowy token i urządzenie oraz zatrzymał testowe kontenery. Codex usunął testowe konfiguracje, markery i stan pomocnika. Port 3102 przestał odpowiadać, produkcyjny 3100 nadal zwraca HTTP 200.
- Limitation: potwierdzenie dotyczy weryfikacji powiązania lokalnego, zgodnie z zaakceptowanym ADR-004, i nie daje nowych narzędzi zapisu projektów. Rewizja 4 jest przyjęta do `dev`; nie przełączano produkcji na nią w ramach odbioru. Lokalna zmiana w `src/projects/routes.ts` była poza zadaniem i wyłączona z paczki wdrożeniowej testu.
- Next: M-004-TASK-003, kontrolowane zapisy postępu i potwierdzanie operacji. Odbiór M-004 pozostaje w toku.
