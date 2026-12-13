---
artifact: cursor-task-spec
version: 1
status: accepted
stage: task-specification
task_id: TASK-002
task_ref: M-003-TASK-002
revision: 2
milestone: M-003
created: 2026-12-13
updated: 2026-12-13
sources:
  - docs/project/implementation-plan.md
  - docs/project/functional-spec.md
  - docs/project/screen-spec.md
  - docs/project/design-brief.md
  - docs/project/design-source/ProjectDetail.tsx
  - docs/project/design-system.md
  - docs/project/technical-architecture.md
  - docs/project/delivery-log.md
related:
  - docs/project/implementation-plan.md
depends_on:
  - M-003-TASK-001
tags: [owner, project-card, sqlite, concurrency]
---

# M-003-TASK-002 - Edycja karty projektu i rozwiązywanie konfliktów

## Objective

Właściciel zmienia pola projektu bezpośrednio na karcie. Gdy w drugiej sesji zapisano nowszą wartość tego samego pola, właściciel widzi aktualną treść oraz swój szkic i wybiera dalsze działanie.

## Revision 2 Correction

- Właściciel zatwierdził korektę opisaną w [DL-014](../../project/delivery-log.md#dl-014---m-003-task-002--revision-1) 2026-12-13. Punktem wyjścia jest implementacja rewizji 1 w katalogu roboczym na `dev`.
- Po wybraniu „Edytuj na bazie nowszej” przenieś fokus do aktywnego pola edytora. W szczegółach i linkach celem jest pole tekstu sekcji. Po przejściu nowa wartość z serwera stanowi bazę, a poprzedni szkic pozostaje widoczny jako odniesienie. Zachowaj istniejące działania pozostałych przycisków konfliktu.
- Dostępna nazwa przycisku rozwijającego menu statusu ma zawierać dokładny widoczny tekst statusu i identyfikować akcję zmiany. Sprawdź wszystkie cztery wartości statusu, zachowując obsługę menu i powrót fokusu do przycisku.
- Usuń z dostawy rewizji 1 zmianę w `web/src/components/AddProjectForm.tsx`, która przenosiła generator klucza. Zachowaj działający pomocnik używany przez edycję karty. Lokalna zmiana w `src/projects/routes.ts` pozostaje odrębna od zadania.
- Obowiązują kryteria A–C oraz istniejące kontrakty zapisu i ponawiania. Codex powtórzy przejście z konfliktu do edytora klawiaturą dla pola tekstowego i szczegółów, sprawdzi nazwy przycisku statusu i axe oraz powtórzy główne scenariusze zapisu, ponowienia i tworzenia projektu.

## Scope

- Edytowalne pola: nazwa, opis, bieżący stan, plan, sekcja „Szczegóły i linki” oraz status. Sekcja szczegółów obejmuje tekst i listę linków z etykietą oraz adresem zapisywane razem.
- Migracja SQLite, wspólne operacje domenowe, odczyt karty z wersjami, chronione HTTP mutacji i obsługa wersjonowania, ponawiania i konfliktu w panelu.
- Kroki i ich konflikty należą do M-003-TASK-003. Historia i korekty wpisów należą do M-003-TASK-004. Projekcja ostatniej aktywności, dashboard i docelowa nawigacja należą do M-003-TASK-005. MCP i powiązanie katalogu należą do M-004.

## Completion Boundary And Dependencies

- Zadanie kończy się, gdy właściciel może zapisać każde z wymienionych pól, odczytać je po restarcie i rozwiązać konflikt bez utraty szkicu. Zmieniona nazwa i status są widoczne na istniejącej liście po ponownym odczycie.
- Dozwolone obszary to `src/projects/` z wyjątkiem `src/projects/routes.ts`, wpięcie osobnego modułu tras edycji w `src/app.ts`, migracja `004` i jej rejestracja w `src/db/migrations.ts`, karta S-003, używane przez nią komponenty i style, klient HTTP panelu oraz wąskie testy opisane poniżej.
- Lokalne zmiany w `src/projects/routes.ts` stanowią odrębną pracę. Wykorzystaj istniejące mechanizmy ochrony, pozostawiając ten plik poza zmianą. Zależności, istniejące migracje, sesje, MCP, dokumentacja i makiety są poza zakresem.

## Context And Source Of Truth

- [M-003](../../project/implementation-plan.md#m-003---prowadzenie-projektów-w-panelu), [F-001 i F-003](../../project/functional-spec.md), [AC-012](../../project/functional-spec.md#f-005---ustalanie-projektu-i-zapisy-przez-mcp) w części dotyczącej właściciela, [S-003](../../project/screen-spec.md#s-003---karta-projektu) oraz [ADR-002 i ADR-006](../../project/technical-architecture.md).
- [VR-005 desktop](https://designs.magicpath.ai/v1/steadily-storm-1138), [VR-006 telefon](https://designs.magicpath.ai/v1/happily-sky-2775) i [lokalne źródło karty](../../project/design-source/ProjectDetail.tsx). Stany dla tego zadania to „Typowy”, „Nowy projekt”, „Konflikt zapisu” i „Błąd zapisu”. Układ edytorów w miejscu, menu statusu i listy linków opisuje S-003. Użyj [systemu projektu](../../project/design-system.md), lokalnego źródła i VR-007 dla obu motywów.
- [Odbiór listy DL-013](../../project/delivery-log.md#dl-013---m-003-task-001--revision-2), [trwałe tworzenie projektów](../M-002-owner-flow/M-002-TASK-002-protected-project-http.md) i [działający panel](../M-002-owner-flow/M-002-TASK-003-owner-panel.md).

## Preconditions And Current State

- Baza implementacji to `02d6d5c` na `dev`. Lista i filtrowanie są zaakceptowane. Obecna implementacja karty pozwala odczytać dane, skopiować ID i wrócić do listy.
- SQLite po migracji `003` ma projekty z ID, nazwą, statusem, opisem i bieżącym stanem. Starsze rekordy mogą nie mieć daty i autora utworzenia. Role sesji i zasady tworzenia projektu istnieją w M-002.

## Temporary Arrangements

- Karta utrzymuje obecne stany kroków i historii do M-003-TASK-003 i M-003-TASK-004. Rzeczywiste metadane zapisów pól i statusu są dostępne dla późniejszej projekcji ostatniej aktywności w M-003-TASK-005. Właściciel może edytować projekty o wszystkich czterech statusach, zgodnie z S-003.

## Required Implementation Behavior

1. Migracja `004` zachowuje dotychczasowe ID, wartości, metadane i wyniki ponowień tworzenia. Dodaj opcjonalne dane karty i osobne wersje dla nazwy, opisu, bieżącego stanu, planu, szczegółów z linkami oraz statusu. Stan początkowy wersji musi być jednoznaczny dla nowych i istniejących projektów. Brak danych, autora lub daty pozostaje jawny. Po zmianie pole niesie wersję, czas UTC i autora rozpoznanego z sesji. Zapis jednego pola nie zmienia wersji pozostałych. Czas na karcie formatuj po polsku w strefie Europe/Warsaw.
2. Odczyt karty udostępnia wartości i metadane potrzebne do edycji. Zachowaj istniejące pola odpowiedzi, zachowanie listy, odczyt po starszym ID i odtwarzanie wyników tworzenia. Dodaj osobne operacje HTTP dla pola i statusu. Każda przyjmuje bieżącą dla szkicu wersję i `Idempotency-Key`, stosuje ochronę hosta, sesji oraz mutacji według wzorca M-002. Klient podaje wyłącznie edytowaną wartość i oczekiwaną wersję. Czas i autora ustala serwer.
3. Waliduj dane w usłudze domenowej do ponownego użycia w M-004. Nazwa po przycięciu jest wymagana i zachowuje limit 200 punktów kodowych. Opis, bieżący stan, plan i tekst szczegółów stosują limit 4000 na pole, a wyczyszczenie oznacza brak wartości. Stosuj obowiązującą walidację tekstu i cztery istniejące wartości statusu. Link wymaga etykiety oraz bezwzględnego adresu `http:` lub `https:`. Listę zachowaj w kolejności z edytora. Tekst renderuj jako tekst. Link pokazuje etykietę i domenę, korzystając ze zwalidowanego adresu. Błędne dane nie zmieniają zapisanych wartości.
4. Atomowo odczytaj aktualny stan, sprawdź wersję pola lub statusu i zapisz nową wartość, metadane oraz wynik polecenia. Identyczny klucz i polecenie tego samego uwierzytelnionego właściciela zwracają zapamiętany wynik bez ponownej zmiany wersji, nawet po restarcie lub późniejszej edycji. Ten sam klucz z inną treścią, kartą lub oczekiwaną wersją w obrębie tej samej operacji zwraca konflikt klucza. Ten konflikt jest rozróżnialny od konfliktu wersji. Niezależne pola można zapisać z dwóch sesji bez fałszywego konfliktu całej karty. Nieudana mutacja lub konflikt wersji nie zmienia danych i nie zostawia wyniku sukcesu.
5. Starsza wersja pola zwraca konflikt z nowszą wartością, wersją, autorem i czasem. Pokaż „Nowsza wersja” i „Twoja wersja (niezapisana)”. „Zachowaj nowszą” przyjmuje stan serwera i zamyka konflikt. „Zapisz moją wersję” wysyła nowe polecenie na pokazanej nowszej wersji. „Edytuj na bazie nowszej” zaczyna edycję z aktualną treścią i zachowuje poprzedni szkic jako odniesienie. Gdy w międzyczasie przyjdzie kolejna zmiana tego pola, pokaż nowy konflikt. Konflikt statusu odświeża status i pokazuje komunikat przy odznace. Kolejna zmiana wymaga ponownego wyboru przez właściciela.
6. W S-003 otwieraj właściwy edytor ikoną przy nazwie lub sekcji. Odznaka otwiera menu z czterema statusami. Pokazuj walidację przy polu. W czasie zapisu blokuj powtórne wysłanie danego polecenia. Po błędzie transportu lub serwera zachowaj szkic i pokaż baner „Ponów”. Ponowienie tej samej treści na tej samej wersji używa pierwotnego klucza. Świadoma zmiana treści lub bazy konfliktu rozpoczyna nowe polecenie z nowym kluczem. Dopiero odpowiedź sukcesu pozwala zamknąć edytor. Odśwież kartę po potwierdzonym zapisie, tak żeby odtworzony wynik polecenia nie cofnął widocznej nowszej zmiany ani nie wyczyścił niezależnego szkicu.
7. Zachowaj kolejność sekcji karty, nawigację, kopiowanie ID i stany odczytu. Edytory, menu i panel konfliktu działają klawiaturą z widocznym fokusem. Zamknięcie menu lub edytora przywraca fokus do kontrolki, która go otworzyła. Błędy i konflikty są ogłaszane. Użyj obszarów interakcji przewidzianych w S-003 przy 390 i 1440 px, w obu motywach.

## Constraints And Decision Boundaries

- Cursor dobiera układ migracji, nazwy nowych tras i szczegóły komponentów w granicach opisanego kontraktu. Raport ma podać docelowe ścieżki, żądania, odpowiedzi oraz miejsce operacji domenowych dla następnych zadań.
- Zachowaj reguły właścicielskie, warunki ponowienia oraz wizualne wzorce S-003. Eskaluj rozbieżności z makietą lub potrzebę zmiany istniejącej sesji, kontraktu tworzenia albo modelu uprawnień.

## Acceptance Criteria

- **A · S-003, trwała edycja.** Każde pole zapisuje się i przetrwa odczyt po restarcie. Nazwa i status aktualizują istniejącą listę. Migracja zachowuje wcześniejsze projekty i ponowienia tworzenia, a nieprawidłowe dane są odrzucane.
- **B · AC-012 i S-003.** Dwie sesje wykazują konflikt tego samego pola i niezależny zapis różnych pól. Trzy działania konfliktu pola działają na poprawnej wersji, zachowując odpowiedni szkic. Konflikt zmiany statusu odświeża odznakę i pozostawia decyzję właścicielowi.
- **C · ADR-002 i S-003.** Po utracie odpowiedzi ponowienie zwraca jeden wynik bez kolejnej zmiany wersji. Zmienione polecenie z tym samym kluczem jest odrzucone. UI odróżnia sukces, błąd i konflikt, zgodnie z VR-005/006 i wymaganiami klawiatury oraz dostępności.

## Allowed Cursor Self-Checks

- `npm run typecheck` i `npm run build`.
- `npm test -- <ścieżki zmienionych testów>` wyłącznie dla wąskich testów walidacji, wersji i atomowego ponowienia na izolowanej SQLite, zgodnie z macierzą architektury. W raporcie podaj użyte ścieżki.

## Codex Verification Plan

- Na produkcyjnym buildzie sprawdzić świeżą bazę i aktualizację próbnej bazy po `003`, w tym wcześniejsze ID, brak metadanych i ponowienie utworzenia. Użyć dwóch niezależnych sesji na syntetycznym koncie i rzeczywistej SQLite. Zweryfikować odczyt po restarcie, walidację oraz zachowanie chronionego HTTP.
- Wykonać tymczasową próbę HTTP i Playwright: każde pole, linki, niezależne wersje, trzy rozstrzygnięcia konfliktu pola, powtórny konflikt i konflikt statusu. Zasymulować utratę odpowiedzi po zatwierdzeniu zapisu, ponowić po restarcie i odczytać efekt oraz wersje bezpośrednio z SQLite. Sprawdzić tę samą zmianę pod tym samym kluczem, zmienione polecenie, awarię przed sukcesem oraz odświeżenie listy.
- Porównać VR-005/006 dla użytych stanów w Chromium przy 390 i 1440 px oraz granicach 768 i 1280 px. Sprawdzić oba motywy, axe, obsługę klawiatury, skupienie po konflikcie i komunikaty. Przygotować podglądy do odbioru. Pełna próba mobilnego Safari lub telefonu pozostaje w odbiorze M-003.

## Cursor Handoff Format

- Podaj `M-003-TASK-002`, pliki, implementację A–C, kontrakt nowych operacji i migracji, sprawdzenia i wynik oraz zależności dla M-003-TASK-003–005.

## Revision History

- Rewizja 1 — 2026-12-13. Pierwszy kontrakt dla Cursor.
- Rewizja 2 — 2026-12-13. Zatwierdzona korekta fokusu, dostępnej nazwy przycisku statusu i zakresu dostawy.

## Codex Delivery History

### Verification Result — M-003-TASK-002 / revision 1

- Outcome: `changes-required`. [DL-014](../../project/delivery-log.md#dl-014---m-003-task-002--revision-1).
- Evidence A: w odrębnej kopii z `src/projects/routes.ts` z `02d6d5c` przeszły `npm ci --offline --no-audit --no-fund`, typecheck, build i 19 testów Vitest. Test migracji `003 → 004` potwierdził zachowanie istniejących projektów, metadanych i wyników tworzenia. Próby HTTP i Chromium na osobnej SQLite zaliczyły zapisy wszystkich pól, dodawanie i usuwanie linków, pustą nazwę, odrzucony niedozwolony schemat linku, odczyt po restarcie i widoczność nazwy i statusu na liście.
- Evidence B i ponowienie: dwie sesje zachowały niezależne wersje pól. Przeszły wszystkie trzy działania wobec konfliktu, ponowny konflikt po kolejnej zmianie i komunikat konfliktu statusu przy aktualnej odznace. Przechwycono potwierdzony zapis opisu i przerwano dostarczenie odpowiedzi. „Ponów” wysłało identyczny klucz, wersja wzrosła tylko raz, a otwarty szkic planu zachował treść. Próba HTTP po restarcie zwróciła zapamiętany wynik. Niezależny odczyt SQLite wykazał jeden wpis dla klucza. Zmienione polecenie z tym kluczem zwróciło `idempotency_conflict`.
- Evidence C: Playwright po wybraniu klawiaturą „Edytuj na bazie nowszej” widzi nowe pole z aktualną wartością i kopię szkicu, ale `document.activeElement` wskazuje `body`. W `CardField.tsx` efekt szuka aktywnego pola przez ref przypięty do porównania, który przestaje wskazywać element przy przejściu do edytora. Axe zgłosił `label-content-name-mismatch` dla `.pm-status-trigger` we wszystkich ośmiu wariantach typowy/konflikt, jasny/ciemny, 390/1440 px. Zebrano też podglądy stanów błędu i nowej karty oraz VR-005/006. Karta mieściła się przy sprawdzanych szerokościach 390, 767, 768, 1279, 1280 i 1440 px.
- Required correction: po przejściu z porównania do edytora ustaw fokus w aktywnym polu edytora, a przy szczegółach w polu tekstu sekcji. Zachowaj nowszą wartość jako bazę i poprzedni szkic jako odniesienie. Dopasuj dostępną nazwę wyzwalacza menu tak, aby obejmowała dokładny widoczny tekst statusu i identyfikowała akcję. Sprawdź każdy z czterech statusów i działanie menu z klawiatury.
- Scope correction: przeniesienie generatora klucza zmieniło `AddProjectForm.tsx`, chociaż formularz tworzenia nie jest używany przez kartę i pozostaje poza granicą zadania. Usuń z dostawy zmianę tego formularza. Zostaw pomocnik używany przez edycję i dotychczasowe zachowanie tworzenia. Lokalna zmiana w `src/projects/routes.ts` pozostaje odrębna od zadania.
- Verification after revision: powtórzyć przejście z konfliktu do edytora klawiaturą dla pola tekstowego i szczegółów, sprawdzić fokus oraz zachowany szkic, przetestować axe i nazwy wyzwalacza menu, a potem powtórzyć główne scenariusze zapisu, konfliktu, ponowienia i regresję tworzenia. Pełny odbiór Safari lub telefonu pozostaje w M-003.

### Verification Result — M-003-TASK-002 / revision 2

- Outcome: `accepted`. Kryteria A–C przeszły. [DL-015](../../project/delivery-log.md#dl-015---m-003-task-002--revision-2).
- Świeża kopia zachowała `src/projects/routes.ts` z `02d6d5c`. Przeszły instalacja, typecheck, build i 19 testów Vitest, w tym migracja z wcześniejszymi projektami i wynikami tworzenia. Próby na produkcyjnym starcie i osobnych bazach SQLite potwierdziły wszystkie edytory karty, linki, walidację, listę i odczyt po restarcie.
- Dwie sesje potwierdziły niezależne wersje pól, trzy działania po konflikcie i kolejny konflikt przy ponownej zmianie. Status po konflikcie pokazał aktualną wartość bez powtórzenia polecenia. Po przerwaniu odpowiedzi za zatwierdzonym zapisem ponowienie użyło tego samego klucza i zmieniło wersję tylko raz. Osobny odczyt SQLite pokazał jeden wynik dla klucza, a szkic innego pola pozostał otwarty. Ponowienie po restarcie zwróciło utrwalony wynik.
- Wybór „Edytuj na bazie nowszej” klawiaturą przesunął fokus do pola opisu i osobno do pola tekstowego szczegółów. Oba edytory przyjęły nowszą treść i zachowały poprzedni szkic jako odniesienie. Przy czterech wartościach statusu dostępna nazwa zawierała widoczny tekst statusu i akcję. Sprawdzono także fokus na zaznaczonej pozycji po otwarciu menu oraz powrót do odznaki po Escape.
- Axe zwrócił zero naruszeń w ośmiu wariantach karty typowej i konfliktu oraz w dodatkowych próbach każdego statusu. Powtórzono porównania z VR-005/006, w tym układ w obu motywach przy 390 i 1440 px. Formularz tworzenia jest zgodny z bazą. Próba w przeglądarce utworzyła projekt z samą nazwą i po utracie odpowiedzi ponowiła zapis z tym samym kluczem bez duplikatu. Pełna próba mobilnego Safari lub telefonu pozostaje do odbioru M-003.
