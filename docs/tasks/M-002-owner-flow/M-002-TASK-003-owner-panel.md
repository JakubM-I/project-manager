---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-003
task_ref: M-002-TASK-003
revision: 2
milestone: M-002
created: 2026-12-13
updated: 2026-12-13
sources:
  - docs/project/implementation-plan.md
  - docs/project/functional-spec.md
  - docs/project/technical-architecture.md
  - docs/project/design-brief.md
  - docs/project/screen-spec.md
  - docs/project/design-system.md
  - docs/project/asset-manifest.md
  - docs/project/delivery-log.md
  - docs/tasks/M-002-owner-flow/M-002-TASK-001-local-owner-session.md
  - docs/tasks/M-002-owner-flow/M-002-TASK-002-protected-project-http.md
related:
  - docs/project/implementation-plan.md
depends_on:
  - M-002-TASK-001
  - M-002-TASK-002
tags:
  - frontend
  - owner
  - local
---

# M-002-TASK-003 - Panel właściciela od logowania do karty projektu

## Objective

Właściciel otwiera adres lokalny, loguje się, dodaje projekt z samą nazwą i widzi tę samą kartę po odświeżeniu lub restarcie procesu. Interfejs na desktopie i telefonie odpowiada zatwierdzonym makietom użytych stanów.

## Revision 2 Correction

- Właściciel zatwierdził korektę z [DL-009](../../project/delivery-log.md#dl-009---m-002-task-003--revision-1) 2026-12-13. Punktem wyjścia jest implementacja rewizji 1 w katalogu roboczym na `dev`. Zakres zmian tej rewizji to kod panelu w `web/src/` związany z formularzem tworzenia, stylami przycisków i semantyką logowania oraz karty. Obowiązują zaakceptowane trasy backendu z `8026881` i zatwierdzone makiety poniżej.
- Przy tworzeniu projektu pomiń w JSON `description` i `currentState`, jeśli odpowiednie pole po przycięciu jest puste. Każde pole wypełnione przekaż jako tekst. Z samą nazwą ma powstać projekt `planned`. Zachowaj regułę tego samego `Idempotency-Key` dla ponowienia z tą samą treścią oraz nowego klucza po zmianie treści.
- Popraw kaskadę w stylach panelu tak, żeby główne przyciski logowania i tworzenia projektu miały zatwierdzone tło akcentu, kontrast i odstępy. Zweryfikuj także ich wygląd z fokusem i w trakcie wysyłania według S-005 oraz VR-003, VR-004, VR-008 i VR-009. Układ i rozmiary obowiązują w obu motywach przy 390 i 1440 px.
- Zapewnij główny region `main` na logowaniu. Dostępna nazwa przycisku kopiowania na karcie ma zawierać widoczny tekst `ID <wartość>`. Potwierdzenie kopiowania pozostaje dostępne dla technologii asystujących. Regiony uzupełniające desktopowej karty mają rozróżnialną semantykę. Zachowaj przewidzianą kolejność fokusu, komunikaty S-005 i działanie kopiowania.
- Cursor może uruchomić `npm run typecheck` i `npm run build`. Po przekazaniu Codex sprawdzi zapis z samą nazwą i z każdym opcjonalnym polem osobno, status Planowany, kartę po restarcie oraz ponowienie po utracie odpowiedzi. Powtórzy axe i porównania renderów obu motywów, z weryfikacją kontrastu, klawiatury, rozmiarów i lokalnych zasobów. Pełne kryteria A–C obowiązują przy odbiorze.

## Scope

- Powłoka React, lokalne A-001–A-004, motyw jasny i ciemny, logowanie S-005, lista z formularzem dodawania S-002 oraz karta projektu do odczytu S-003.
- Panel korzysta z zaakceptowanych sesji oraz `GET /api/projects`, `POST /api/projects` i `GET /api/projects/:id`. Lista jest wejściem do panelu w M-002. Dashboard, filtrowanie, wyszukiwanie i edycja projektu, kroków oraz historii pojawią się w M-003.

## Completion Boundary And Dependencies

- Zbudowany panel działa spod tego samego adresu co API po zwykłym `npm run build` i `npm start`. Rzeczywista sesja oraz SQLite obsługują cały przebieg od logowania do zapisanej karty. M-002-TASK-001 i M-002-TASK-002 są zaakceptowane.
- Dozwolone obszary to kod i konfiguracja nowego frontendu, `package.json` z lockfile, skrypty buildu potrzebne do dostawy panelu, własne kopie zasobów oraz montaż statycznego panelu w `src/app.ts` i `src/server.ts`. Dozwolone zależności tej części to React, React DOM, React Router, Vite i potrzebne typy, `lucide-react` i `@fontsource-variable/inter`. Przypnij wersje kompatybilne z bieżącym runtime.
- Zatwierdzone makiety, dokumentacja, sesja HTTP, trasy projektów, wcześniejsze migracje i próba MCP są punktami odniesienia. Zmiany w `src/projects/routes.ts` są odrębną pracą roboczą. Bazą tego zadania dla backendu jest commit `8026881`.

## Context And Source Of Truth

- [M-002](../../project/implementation-plan.md#m-002---pierwszy-użyteczny-przebieg-właściciela), [Flow-001 i kryteria funkcjonalne](../../project/functional-spec.md), [architektura i ADR-001, ADR-002, ADR-006](../../project/technical-architecture.md). Kontrakty HTTP obowiązują zgodnie z [sesją](M-002-TASK-001-local-owner-session.md) i [projektami](M-002-TASK-002-protected-project-http.md).
- **S-005**. Logowanie, fokus pola i przycisku, wysyłanie, błędne hasło, niedostępność, puste zgłoszenie oraz oba motywy. Lokalne źródła `design-source/Login.tsx` i `Login.css` są referencją, a opis tekstów, fokusu i działania jest w [S-005](../../project/screen-spec.md#s-005---logowanie). [VR-008 desktop](https://designs.magicpath.ai/v1/fresh-meadow-9966), [VR-009 telefon](https://designs.magicpath.ai/v1/glad-room-2552).
- **S-002**. Typowa i pusta lista, formularz dodawania oraz błąd odczytu. [VR-003 desktop](https://designs.magicpath.ai/v1/smartly-evening-3311), [VR-004 telefon](https://designs.magicpath.ai/v1/sunny-peak-3815).
- **S-003**. W tym zadaniu wzorcem karty jest stan „Nowy projekt” wraz z danymi odczytywanymi z API. Układ nagłówka i sekcji czerpie z typowego stanu. [VR-005 desktop](https://designs.magicpath.ai/v1/steadily-storm-1138), [VR-006 telefon](https://designs.magicpath.ai/v1/happily-sky-2775).
- [System projektu](../../project/design-system.md), lokalne `design-source/pm.css` i VR-007 określają tokeny i oba motywy. [Manifest A-001–A-004](../../project/asset-manifest.md).

## Preconditions And Current State

- Zatwierdzony backend to `8026881`, z Node `26.8.1`, npm `11.19.0`, Express i migracjami `001`–`003`. Aplikacja używa `127.0.0.1`, `PM_PORT` i `PM_DB_PATH`. Konto testowe inicjuje `npm run owner:init` przez standardowe wejście.
- Właściciel zatwierdził S-005. Kod i podglądy VR-003–VR-006 oraz VR-008–VR-009 są dostępne. Codex sprawdził render przy 1440 i 390 px oraz Playwright `1.64.0`, Chromium i axe `4.14.1`, w tym próbne logowanie i pobranie listy w przeglądarce na izolowanej bazie.

## Temporary Arrangements

- Wejściem po logowaniu bez wskazanej karty jest lista, która przejmuje punkt wejścia do panelu do czasu dostawy dashboardu w M-003. Główna nawigacja pokazuje dostępną listę. Pola i sekcje karty związane z przyszłymi funkcjami mogą pokazać zatwierdzony stan pusty. Kontrolki przewidziane dla M-003 pojawią się wraz z obsługą tych działań. Codex przeniesie kolejność docelowych widoków do specyfikacji M-003.

## Required Implementation Behavior

1. Zbuduj frontend przez Vite i podaj go przez Express spod tego samego originu co API. Otwórz `/`, `/projects` i `/projects/:id` także po odświeżeniu lub bezpośrednim wejściu. Pobieranie nieistniejącej trasy `/api` nadal zwraca odpowiedź API. `/healthz`, `/api/session` i MCP zachowują swój kontrakt. Do zwykłego użycia wystarcza zbudowana aplikacja i jeden proces `npm start`.
2. Przed wczytaniem danych panelu rozpoznaj sesję przez `GET /api/session`. Na `401` pokaż S-005 bez głównej nawigacji. Gdy API jest niedostępne, pokaż stan niedostępności z ponowieniem. Po poprawnym logowaniu otwórz listę lub kartę wskazaną we własnym adresie aplikacji. Po `401` z chronionej trasy wróć do S-005 z możliwością powrotu do tej karty po logowaniu. Korzystaj z ciasteczka `HttpOnly` i względnych adresów HTTP. Hasło jest trzymane wyłącznie w stanie formularza. Wylogowanie dostępne z powłoki wykonuje `DELETE /api/session`, po potwierdzeniu czyści dane panelu i pokazuje S-005.
3. Logowanie wysyła `POST /api/session` z JSON i wymaganym `X-Project-Manager-Request: 1`. Zastosuj zachowanie i polskie komunikaty z S-005. Puste pole zatrzymuje żądanie. Podczas wysyłania przycisk zachowuje fokus i blokuje kolejne wysłanie. `401` oznacza odmowę i zaznaczenie wartości w polu, a błąd transportu lub serwera oznacza niedostępność. Pierwsze wejście na ekran zachowuje kolejność Tab bez automatycznego fokusu. Hasło przekazuj w dokładnej postaci wpisanej przez właściciela.
4. Lista pokazuje wszystkie projekty zwrócone przez API, odpowiedni status i dostępne informacje, z osobnymi stanami ładowania, pustej listy oraz błędu i ponowienia odczytu. Otwieranie karty działa z wiersza lub jego odpowiadającego odnośnika przy użyciu klawiatury. Formularz „Dodaj projekt” ma te same cztery pola co S-002. Z samą nazwą zapisuje projekt jako Planowany. Błędy pozostawiają wpisaną treść. Czekając na wynik, blokuj wielokrotne wysłanie. Komunikaty o błędzie są po polsku i dostępne dla technologii asystujących.
5. Zapis wysyła wymagane nagłówki sesji/CSRF i `Idempotency-Key`. Przy ponowieniu bez zmiany danych po utracie odpowiedzi zachowaj klucz. Dla świadomie zmienionej treści użyj nowego klucza. Rozróżnij odrzuconą walidację, `409` oraz błąd techniczny i pozostaw formularz do poprawy. Na `201` lub `200` z poprawnym wynikiem otwórz kartę po zwróconym ID. Nie pokazuj sukcesu na podstawie samego wysłania żądania.
6. Karta pokazuje nazwę, status, ID z kopiowaniem, opis, bieżący stan oraz dostępne metadane utworzenia z API. Jeśli data lub autor są `null`, nie przypisuj im fikcyjnych danych. Użyj stanów „Nowy projekt”, ładowanie, błąd z ponowieniem i nieistniejący projekt z powrotem do listy. Link powrotny prowadzi do listy także po wejściu bezpośrednim. Renderuj nazwy i opisy jako tekst.
7. Dołącz A-001 i A-002 z repozytorium, używane ikony Lucide i Inter WOFF2 z lokalnymi podzbiorami łacińskimi zapewniającymi polskie znaki. Wygląd ma działać przy 390 i 1440 px, również przy granicach 768 i 1280 px. Użyj preferencji systemu jako domyślnej i zachowaj wybór motywu dokonany w panelu. Ekran logowania przyjmuje ten sam motyw. Narzędzia wyboru stanów w makietach służą wyłącznie do porównań.

## Constraints And Decision Boundaries

- Cursor dobiera układ modułów, sposób składania buildu i implementację routingu w ramach zatwierdzonego stosu. Właściwe stany, treści S-005, wizualny zakres widoków, istniejące API i zapis po ID są wiążące.
- Zgłoś konflikt makiet z danymi lub kontraktem HTTP do Codex. Decyzje o wyglądzie nowych widoków wracają do Designera. Produkcyjny panel korzysta z lokalnych zasobów i rzeczywistych danych panelu.

## Acceptance Criteria

- **A. Logowanie i ochrona (AC-020).** Po starcie z buildu anonimowe wejście prowadzi do S-005. Działają stany odmowy i niedostępności, sukces i wylogowanie. Wygasła sesja i odświeżenie chronionego adresu dają przewidywalny powrót do właściwej karty.
- **B. Pierwszy zapis (AC-001, Flow-001).** Da się dodać projekt z samą nazwą, zobaczyć status Planowany na liście i otworzyć tę samą kartę po odświeżeniu i restarcie. Błąd zachowuje formularz, a ponowienie po utracie odpowiedzi wykorzystuje ten sam klucz. Sprawdzone są stany pusty, ładowanie, błąd i nieistniejący projekt.
- **C. Zgodność z makietami i dostępność.** Codex potwierdza odniesienia VR-003–VR-009 dla użytych stanów, oba motywy, kontrast, fokus, etykiety, komunikaty, obsługę klawiatury oraz rozmiary obszarów dotyku. Zasoby pozostają dostępne przy zablokowanych odwołaniach zewnętrznych. Działa start z buildu bez Vite jako procesu obsługującego panel.

## Allowed Cursor Self-Checks

- `npm run typecheck`
- `npm run build`
- Próby w przeglądarce, testy integracyjne, dostępność i porównania wizualne należą do Codex.

## Codex Verification Plan

- W świeżym checkoutcie użyć `npm ci`, typecheck i build oraz `npm start` z syntetycznym kontem i oddzielną SQLite. Sprawdzić również gotowość, zachowanie tras API, brak zmiany w `/mcp` zwykłego startu oraz bezpośrednie i odświeżone otwarcie kart.
- Playwright z Chromium przechodzi A–B na rzeczywistym HTTP. Osobno symuluje utratę odpowiedzi po zatwierdzonym zapisie, spowolnienie i błąd odczytu oraz niedostępność logowania. Potwierdza zachowane wartości formularza, status, idempotencję, restart, wygaśnięcie sesji, wylogowanie i wynik w SQLite. Dla przypadków błędu używa izolowanej bazy i kontrolowanych odpowiedzi w próbie.
- Sprawdzić axe, kontrast w renderze, fokus i klawiaturę, dostępne nazwy, rozmiary obszarów dotyku i zredukowany ruch. Zapisać porównania z właściwymi stanami VR na 390 i 1440 px w obu motywach, w tym błędu logowania oraz formularza zapisu. Na granicach 768 i 1280 px sprawdzić układ i poziome przewijanie. Właściciel ocenia zgodność wizualną na podstawie podglądu. Pełny odbiór mobilnego Safari lub telefonu pozostaje w M-003 zgodnie z planem.

## Cursor Handoff Format

- Referencja `M-002-TASK-003`, zmienione pliki, zachowania A–C oraz wyniki dozwolonych sprawdzeń.
- Polecenia buildu i uruchomienia, ścieżka dostawy panelu, wersje nowych zależności, użyte zasoby i wskazane odroczenia do M-003.

## Revision History

- Rewizja 1 — 2026-12-13. Pierwszy kontrakt dla Cursor po zatwierdzeniu S-005.
- Rewizja 2 — 2026-12-13. Zatwierdzona korekta formularza, stylów głównych przycisków i dostępności na podstawie DL-009.

## Codex Delivery History

### Verification Result — M-002-TASK-003 / revision 1

- Outcome: `changes-required`. [DL-009](../../project/delivery-log.md#dl-009---m-002-task-003--revision-1).
- Evidence B: wpisanie wyłącznie nazwy „Tylko nazwa Łódź” wysyła `description: null` i `currentState: null` w `POST /api/projects`. API zwraca `400 invalid_request`, a tabela pozostaje pusta. Bezpośrednie żądanie z samą nazwą zwraca `201`. Z wypełnionym opisem i stanem działają zapis, powrót z listy i ponowienie po utracie odpowiedzi bez duplikatu.
- Evidence C: w Chromium przycisk „Zaloguj się” ma w spoczynku przezroczyste tło. Reset `.pm-root button` w `web/src/styles/app.css` wygrywa z regułą `.pm-btn--primary`. Na zrzutach przy 390 i 1440 px, w obu motywach, przyciski logowania i zapisu tracą akcent względem VR-003/004 i VR-008/009. Axe zgłosił brak regionu `main` na logowaniu, rozbieżną nazwę dostępną przycisku kopiowania ID i nierozróżnialne regiony uzupełniające na karcie desktopowej.
- Required correction: w żądaniu utworzenia pominąć opcjonalne pola tekstowe, które są puste po przycięciu. Zachować kontrakt API, wartości wypełnionych pól i klucz przy ponowieniu tej samej treści. Poprawić kaskadę stylów tak, żeby główne przyciski miały zatwierdzony akcent, kontrast i odstępy w obu motywach. Dodać semantyczny główny region logowania. Nazwa dostępna przycisku kopiowania ma obejmować widoczny tekst `ID <wartość>`, a regiony uzupełniające karty muszą dać się rozróżnić.
- Verification after revision: użyć formularza do zapisu samej nazwy oraz wariantów z każdym polem opcjonalnym. Potwierdzić `201`, status Planowany, kartę po restarcie i ponowienie bez duplikatu. Powtórzyć axe i porównania renderów przy 390 i 1440 px, w obu motywach. Zweryfikować prywatność sesji, fokus, klawiaturę, kontrast i lokalne zasoby zgodnie z kontraktem.

### Verification Result — M-002-TASK-003 / revision 2

- Outcome: `accepted`. Sprawdzenia A–C przeszły. Właściciel zatwierdził wygląd wdrożonego panelu 2026-12-13 po udostępnieniu podglądów logowania, formularza i karty. [Odbiór DL-011](../../project/delivery-log.md#dl-011---m-002-task-003--revision-2).
- Środowisko. W odrębnej kopii na Macu przeszły `npm ci --offline --no-audit --no-fund`, `npm run typecheck` i `npm run build`. Kod tras projektów pochodził z `8026881`. Zainicjowano konto testowe przez `npm run owner:init` i uruchomiono sam proces `npm start` z izolowaną SQLite. `/healthz` zwróciło `200`, nieznane API zwróciło JSON `404`, a `POST /mcp` pozostało niedostępne w zwykłym procesie.
- A. Playwright przeszedł logowanie przy pustym polu, błędnym haśle i symulowanej niedostępności. Sprawdzono fokus, zachowanie hasła, blokadę wysłania w trakcie żądania i brak nawigacji bez sesji. Hasło ze spacjami na obu końcach pozwoliło zalogować się bez modyfikacji. Po wygaśnięciu sesji bezpośredni adres karty prowadził do logowania i z powrotem do tej samej karty. Wylogowanie ponownie pokazało logowanie bez nawigacji.
- B. Formularz z samą nazwą wysłał nazwę i status `planned`. Po zapisaniu `201` przerwano dostarczenie odpowiedzi do przeglądarki. Dane pozostały w formularzu, powtórzenie użyło tego samego klucza i zwróciło `200`, a niezależny odczyt SQLite wykazał jeden projekt Planowany. Ta sama karta działała po odświeżeniu i restarcie. Każde opcjonalne pole osobno przeszło jako tekst i nie wysyłało drugiego pola. Po symulowanym `409` zmiana treści użyła nowego klucza. Sprawdzono otwieranie projektu z listy klawiaturą, stany pusty, ładowanie i błąd z ponowieniem oraz nieistniejący projekt.
- C. W Chromium `156.0.8078.4` axe `4.14.1` zwrócił zero naruszeń dla logowania, listy, formularza i karty w obu motywach oraz przy 390 i 1440 px. Potwierdzono `main` logowania, dostępną nazwę i działanie kopiowania ID oraz rozróżnialne regiony uzupełniające. Kontrast tekstu głównych przycisków wyniósł co najmniej 5,66:1. Przyciski miały 44 px wysokości przy 390 px i 40 px przy 1440 px, a obrys fokusu klawiatury miał 2 px. Przeszły preferencja zredukowanego ruchu, zachowanie wybranego motywu oraz ładowanie zasobów przy blokadzie połączeń zewnętrznych. Przy 390, 767, 768, 1279, 1280 i 1440 px lista i karta nie przewijały się poziomo.
- Podglądy. Zapisano zestawienia z odpowiednimi stanami VR-003–VR-006 i VR-008–VR-009 w obu motywach i rozmiarach. VR-007 stanowi źródło stylów. Próba mobilna używała Chromium w wąskim oknie. Pełny odbiór Safari lub telefonu pozostaje w M-003.
