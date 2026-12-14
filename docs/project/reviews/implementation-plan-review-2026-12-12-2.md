---
artifact: stage-review
version: 1
status: awaiting-owner-review
stage: implementation-plan
reviewer: claude-code
reviewer_cli: claude
reviewer_model: sonnet
review_depth: standard
created: 2026-12-12
sources:
  - docs/project/implementation-plan.md
  - docs/project/brief.md
  - docs/project/product-spec.md
  - docs/project/functional-spec.md
  - docs/project/design-brief.md
  - docs/project/screen-spec.md
  - docs/project/design-system.md
  - docs/project/asset-manifest.md
  - docs/project/technical-architecture.md
related:
  - docs/project/status.md
  - docs/project/reviews/implementation-plan-review-2026-12-12.md
---

# Implementation Plan External Review

## Review Context

- Owner: Codex (`cc-plan`)
- Reviewer instruction: `.claude/agents/planning-critic.md`
- Scope and exclusions: kolejność, zakres kamieni, warunki odbioru i spójność z zatwierdzonymi dokumentami. Przegląd tylko do odczytu, bez projektowania architektury, tworzenia zadań i sprawdzania dostępności makiet w przeglądarce.
- CLI result: completed after the owner authorized the stated scope.
- Model evidence: żądany alias `sonnet`, model zgłoszony przez CLI `claude-sonnet-5-5`.

## Findings

Poniżej zapisano ustalenia recenzenta w skrócie. Wynik wznowienia `cc-plan` opisano w sekcji Owner Assessment.

### Must Fix

- **Ochrona rzeczywistych danych na Macu, M-005–M-007.** Rzeczywiste wpisy zaczynają się w AC-014, a plan przewiduje pierwsze odtworzenie w M-006. Recenzent wymaga przed próbą oddzielenia tej bazy od środowiska deweloperskiego i testowego, sprawdzonej kopii oraz kopii przed migracją lub aktualizacją.
- **Odbiór pierwszego widoku, M-002.** Architektura wymaga sprawdzenia dostępności i zgodności wizualnej dla każdego widoku. W planie axe pojawia się dopiero przed M-003, a odbiór M-002 nie wymienia kontrastu. Recenzent wskazuje przesunięcie środowiska i dowodu do pierwszego widoku.

### Owner Assessment Required

- **Przełączenie i cofnięcie na Zimie, M-007.** Wskazać decyzję i dowód przed dopuszczeniem rzeczywistych zapisów. Doprecyzować powrót na Maca po nieudanym sprawdzeniu przed zapisem oraz odzyskiwanie po pojawieniu się nowszych wpisów.
- **Chronione operacje, M-001 i M-004.** Przypisać wprost do warunku potwierdzeń tworzenie kart, wybór dla niepowiązanej sesji i zmianę powiązania oraz zmiany w projektach wstrzymanych lub zakończonych. Opisać zależność Flow-003 i AC-014 od wyniku próby.
- **Próba braku obsługi potwierdzeń, M-001.** Wskazać testowego klienta lub przyrząd bez tej możliwości i właściciela przygotowania tokenu.
- **Tożsamość i revocation, M-004.** Uwzględnić rejestrację urządzenia, lokalne narzędzie poświadczające katalog, wydawanie i odwoływanie tokenu oraz próby z odwołanym tokenem, dodatkowymi worktree i zmianą ścieżki.
- **Wielkość M-004.** Rozważyć pośredni odbiór odczytu, powiązania i kontrolowanego zapisu, każdy z własnym dowodem.
- **Rejestr zmian dla Zimy, M-001–M-005.** Wskazać wykonawcę i moment aktualizacji przy zamykaniu kamieni, poczynając od przekazania do pierwszej specyfikacji zadania.
- **Kopie operacyjne, M-006–M-007.** Zaplanować wybór harmonogramu i retencji oraz próbę wykrywania błędnych kopii. Oddzielić kryterium sprawnej kopii od doboru jej harmonogramu.
- **Gotowość zasobów i urządzeń, M-002–M-003.** Wskazać wykonawcę A-003 i A-004 oraz właściciela dostępu do telefonu lub mobilnego Safari. Zachować przekazanie zasobów w pierwszym zadaniu powłoki zgodnie z manifestem.

### User Decision Required

- **Warunek przejścia z M-005 do M-006.** Recenzent wskazuje niejednoznaczność między celem działania trzech klientów a bramką odnotowania wyników ich prób. Ustalić, czy brak pełnego wsparcia Claude Code lub Cursor wstrzymuje wdrożenie na Zimie, czy dopuszcza się przejście po osobnym uzgodnieniu ograniczenia.

### Defer Or Route

- Próba sterownika SQLite na docelowym Linuxie jest zaplanowana na M-006, ponieważ docelowy host będzie znany w fazie drugiej. Recenzent proponuje wskazać tę kolejność jawnie względem zapisu w architekturze.
- Wartości harmonogramu i retencji kopii, adres oraz certyfikat ustalać w przygotowaniu Zimy.

### Clear Areas

- Kolejność Codex na Macu, potem Claude Code i Cursor, a następnie Zima jest zgodna z potwierdzonym kierunkiem.
- M-002 dostarcza pierwszy użyteczny przebieg bez zależności od Zimy. Wszystkie AC-001–AC-023 mają przynajmniej jedno odniesienie w kamieniach.
- Próbne odtworzenie poprzedza przełączenie, które wymaga zgody właściciela. Pierwszy fragment M-001 jest jasno wydzielony od interaktywnej próby MCP.

## Handoff To Owner

Resume cc-plan with docs/project/reviews/implementation-plan-review-2026-12-12-2.md. You can add notes or limits for the fixes.

## Owner Assessment

- **Ochrona rejestru.** W M-005 oddzielna baza właściciela, sprawdzona kopia i odtworzenie danych próbnych poprzedzają pierwszy rzeczywisty zapis. Plan wymaga kopii przed migracją lub aktualizacją. W M-006 zaplanowano ustalenie harmonogramu i retencji, test sygnalizacji nieudanej kopii oraz odtworzenie ostatniej poprawnej kopii.
- **Gotowość UI.** Axe, kontrast i porównanie dostępności obowiązują od pierwszego widoku w M-002. Codex przygotowuje środowisko dowodowe i zatwierdzone materiały. Cursor dołącza A-001–A-004 w zadaniu powłoki. Właściciel wraz z Codexem zapewnia mobilne Safari lub telefon przed pełnym sprawdzeniem M-003.
- **Próba MCP i M-004.** Nazwano operacje zależne od potwierdzeń oraz ich wpływ na Flow-003 i AC-014. Codex przygotowuje testowy token i klienta bez obsługi potwierdzeń. M-004 obejmuje sprawdzenie urządzenia, poświadczenia katalogu, odwołanego tokenu, kopii, worktree i zmiany ścieżki. Kamień zachował swój zakres i kolejność, z trzema pośrednimi wynikami odczytu, powiązania i zapisu.
- **Migracja.** M-007 ma osobną decyzję właściciela przed otwarciem zapisów, ze scenariuszem powrotu na Maca przed pierwszym zapisem i zabezpieczeniem nowszych danych po zapisie na Zimie. Codex aktualizuje rejestr zmian dla Zimy przy odbiorze M-001–M-005 na podstawie przekazań zadań. Próbę sterownika na docelowym Linuxie wskazano jako pierwszą techniczną weryfikację w fazie 2, po ustaleniu architektury hosta i przed przygotowaniem finalnego obrazu.
- **Warunek rozpoczęcia fazy 2.** Właściciel przyjął pełną zgodność wszystkich trzech integracji na Macu jako standard odbioru. Ewentualne wcześniejsze wdrożenie pozostaje wyłącznie ścieżką awaryjną, ocenianą na podstawie wyników prób i wymagającą osobnej zgody. Warunek zapisano w M-005, mapie zależności i warunkach odbioru.
