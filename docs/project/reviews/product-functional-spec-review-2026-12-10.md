---
artifact: stage-review
version: 1
status: awaiting-owner-review
stage: product-functional-spec
reviewer: claude-code
reviewer_cli: claude
reviewer_model: sonnet
review_depth: standard
created: 2026-12-10
sources:
  - docs/project/brief.md
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
related:
  - docs/project/status.md
---

# Product / Functional Specification External Review

## Review Context

- Owner: Codex (`cc-spec`)
- Reviewer instruction: `.claude/agents/requirements-critic.md`
- Scope and exclusions: zgodność briefu i obu specyfikacji, uprawnienia, główne przepływy, przypadki błędów i kryteria akceptacji. Projekt wizualny, wybory techniczne, plan zadań i badania zewnętrzne pozostawały poza zakresem.
- Review depth: standard ze względu na panel i MCP, dwie role, kilka przepływów i zapisy do wspólnych danych.
- CLI result: completed
- Model evidence: żądany alias `sonnet`, model zgłoszony przez CLI `claude-sonnet-5-5`.

## Findings

Poniżej zapisano ustalenia recenzenta w skrócie. Ocena po wznowieniu `cc-spec` jest w sekcji Owner Assessment.

### Must Fix

Brak.

### Owner Assessment Required

- **Zakres zmiany kroków i pól karty.** F-004 opisuje zmianę następnego kroku jako istotną aktualizację, a F-005 i AC-011 zezwalają samodzielnie oznaczyć istniejący krok jako wykonany. Recenzent proponuje odróżnić zapis propozycji w historii od edycji samego planu. Brakuje jawnych reguł dla szczegółów, linków, planu i ponownego otwierania kroków.
- **Zapisy przy różnych statusach.** AC-004 pokazuje aktualizację projektu wstrzymanego, ale bez wskazania autora. Opis produktu mówi o odczycie zakończonych projektów. Recenzent prosi o decyzję i kryterium zapisu w projektach planowanych, wstrzymanych i zakończonych.
- **Błędy i ponowienia przy dodawaniu projektu.** F-001 i Flow-003 opisują brak bieżącego stanu, podobne istniejące projekty i potwierdzenie utworzenia. AC-003 sprawdza głównie ścieżkę pozytywną. AC-009 dotyczy wpisów, a nie ponowionego utworzenia projektu po utracie odpowiedzi.
- **Odmowa dostępu.** Sekcja Roles And Permissions przewiduje odmowę bez uprawnień. Brakuje obserwowalnego kryterium odmowy i zachowania danych.
- **Konflikty i duplikaty.** AC-009 i AC-012 nie zawsze wskazują jednoznaczny wynik testu. Recenzent zwraca uwagę też na konflikt w panelu oraz na przypadek zmiany kolejności lub ponownego otwarcia kroku przed zapisem jego wykonania przez agenta.
- **Tożsamość autora i korekta.** AC-008 rozróżnia właściciela i agenta. Należy ustalić, czy historia rozpoznaje poszczególnych agentów i czy agent może korygować własne wpisy.
- **Robocze reguły.** Statusy projektów, stany kroków i zachowanie korekty wpływają na AC-001–AC-009. Przed zamknięciem trzeba je potwierdzić lub jawnie odnotować jako otwarte tam, gdzie wpływają na działanie produktu.
- **Przeniesienie na Zimę.** Brief wymaga dostępności rzeczywistych wpisów po przeniesieniu, a specyfikacja produktu mówi o wpisach wybranych przez właściciela. Trzeba uzgodnić to z zachowaniem ID w AC-015, zwłaszcza gdy zapisane powiązanie mogłoby wskazywać projekt spoza przeniesionych danych.

### User Decision Required

- Recenzent wskazuje do ustalenia zachowania poza potwierdzonymi trzema samodzielnymi operacjami, np. edycję planu, szczegółów, linków oraz dodawanie, porządkowanie i ponowne otwieranie kroków. Wskazuje też statusy, dla których zapis agenta jest dostępny.
- Dla powiązania katalogu wskazano liczbę kart na katalog i katalogów na kartę, dziedziczenie ID po skopiowaniu lub sklonowaniu katalogu, zakres polecenia rejestracji oraz zachowanie po nieudanym zapisie powiązania.
- Recenzent wskazuje zakres przenoszenia danych na Zimę oraz rozpoznawanie poszczególnych agentów jako tematy do rozstrzygnięcia przez właściciela etapu, jeśli decyzja produktowa nie wynika z dotychczasowych ustaleń.

### Defer Or Route

- Architektura: zapis ID w katalogu i jego widoczność w repozytorium, odróżnianie ponowienia od nowej operacji, uwierzytelnianie i zakres uprawnień, przeniesienie danych, kopie zapasowe i odtwarzanie.
- Projekt interfejsu: liczba widocznych pozycji w sekcjach dashboardu, sposób pokazania konfliktu i dostęp do ID na karcie.
- Plan wdrożenia i wykonanie próby: wybór klienta MCP przed AC-014. Do roli wcześniejszego panelu warto wrócić, jeśli projekty będą w nim nadal prowadzone równolegle.

### Clear Areas

- Rejestracja na wyraźne polecenie, potwierdzony zakres samodzielnych aktualizacji i zmiana statusu na polecenie są zgodne z briefem i decyzjami właściciela.
- Stałe ID powiązanego projektu, obsługa braku lub niezgodności ID oraz zachowanie powiązania po zmianie nazwy są spójne.
- Dashboard, lista, wyszukiwanie, ostatnia aktywność i logika następnego kroku mają obserwowalne zachowania. Nieudany zapis nie jest przedstawiany jako udany.
- Zakres pierwszej wersji jest spójny pod względem lokalnego MCP, dwóch faz dostarczenia i wyłączeń dotyczących dostępu publicznego, REST API, importu zbiorczego i pracy zespołowej.

## Handoff To Owner

Resume cc-spec with docs/project/reviews/product-functional-spec-review-2026-12-10.md. You can add notes or limits for the fixes.

## Owner Assessment

- Doprecyzowano uzgodniony zakres samodzielnych zmian agenta. Nowe kroki i zmiany w planie agent może zgłaszać w historii. W V1 edycja tych danych pozostaje po stronie właściciela. Odróżniono od tego samodzielne oznaczenie istniejącego kroku jako wykonanego.
- Uzupełniono kryteria dla brakujących danych i podobnych projektów przy rejestracji, ponowienia dodania projektu, częściowego niepowodzenia powiązania, odmowy dostępu i konfliktu równoległych zmian. Zlecenie dodania wpisu nie obejmuje samo w sobie zapisu ID w katalogu. Właściciel może wyraźnie zlecić oba działania razem.
- Usunięto sugestię wybiórczego przenoszenia kart. Specyfikacja przywraca zachowanie rejestru i dotychczasowych ID na Zimie zgodnie z briefem. Mechanizm migracji zostaje w architekturze.
- Liczba pozycji dashboardu i sposób pokazania konfliktu lub ID należą do projektu interfejsu. Wiarygodność nazwy agenta, format zapisu ID, wykrywanie ponowień, mechanizm dostępu i kopie zapasowe należą do architektury. Wybór klienta pozostaje do ustalenia przed próbą.
- Właściciel potwierdził zasady zapisu i kopii. Zmiana statusu następuje na polecenie albo po potwierdzeniu propozycji. Wstrzymane i zakończone projekty wymagają potwierdzenia przed każdą zmianą agenta. W kopii ID jest odwołaniem do źródła, a projekt utworzony na jej podstawie otrzymuje własne ID. Obie decyzje uwzględniono w przepływach i kryteriach akceptacji.
