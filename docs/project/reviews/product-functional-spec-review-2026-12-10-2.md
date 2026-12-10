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
  - docs/project/reviews/product-functional-spec-review-2026-12-10.md
---

# Product / Functional Specification External Review

## Review Context

- Owner: Codex (`cc-spec`)
- Reviewer instruction: `.claude/agents/requirements-critic.md`
- Scope and exclusions: ponowny przegląd obu specyfikacji po ocenie pierwszego raportu i decyzjach właściciela. Projekt wizualny, wybory techniczne, plan zadań i badania zewnętrzne pozostawały poza zakresem.
- CLI result: completed
- Model evidence: żądany alias `sonnet`, model zgłoszony przez CLI `claude-sonnet-5-5`.

## Findings

Poniżej zapisano ustalenia recenzenta w skrócie.

### Must Fix

Brak.

### Owner Assessment Required

- **Polecenie a potwierdzenie.** F-005 i AC-021 wymagają potwierdzenia konkretnej zmiany dla projektu wstrzymanego lub zakończonego. Recenzent prosi o doprecyzowanie, czy konkretne polecenie zmiany jest wystarczającym potwierdzeniem, czy agent zawsze pyta jeszcze raz.
- **Początkowy status.** F-001 określa domyślny status w panelu. W Flow-003 trzeba doprecyzować, skąd agent bierze status rejestrowanego, już prowadzonego projektu. Ma to znaczenie dla sekcji W realizacji i weryfikacji AC-003.
- **Statusy w V1.** Product Lifecycle i F-001 opisują cztery statusy jako robocze, choć są podstawą kryteriów. Recenzent prosi o odnotowanie ich jako otwartej kwestii lub potwierdzenie.

### User Decision Required

- **Liczba powiązań.** Recenzent wskazuje brak reguły określającej, ile kart może wskazywać jeden katalog i czy jedną kartę można jawnie powiązać z kilkoma katalogami, np. na różnych urządzeniach. Zachowanie wpływa na AC-013 i AC-022. Mechanizm rozpoznawania katalogu pozostaje w architekturze.

### Defer Or Route

- Architektura: identyfikacja i weryfikacja powiązania katalogu, odróżnienie kopii, powiązanie potwierdzenia z konkretną zmianą, sprawdzenie statusu przed zapisem, kontrola dostępu, migracja i odtwarzanie.
- Wykonanie próby: wybór klienta MCP przed AC-014. Do roli wcześniejszego panelu wrócić, jeśli dane będą nadal prowadzone równolegle.

### Clear Areas

- Potwierdzanie zmian w projektach wstrzymanych i zakończonych obejmuje zmianę statusu między odczytem karty a zapisem.
- Skopiowane ID identyfikuje źródło. Nowy projekt utworzony na polecenie dostaje własne ID i odwołanie do zachowanej karty źródłowej.
- Rejestracja i powiązanie mają osobne potwierdzenia wyniku. Niepowodzenie powiązania i ponowienia operacji omówiono w AC-016–AC-018.
- Lokalny MCP, obie fazy uruchomienia i zachowanie ID przy przenoszeniu na Zimę są spójne. Kryteria obejmują odmowę dostępu i konflikty zapisu.

## Handoff To Owner

Resume cc-spec with docs/project/reviews/product-functional-spec-review-2026-12-10-2.md. You can add notes or limits for the fixes.

## Owner Assessment

- Właściciel potwierdził jedno powiązanie na katalog oraz możliwość osobnego, jawnego powiązania tej samej karty z kilkoma katalogami. Regułę opisano w obu specyfikacjach i dodano AC-023. Kopia z odziedziczonym ID nadal wymaga własnego powiązania.
- Doprecyzowano wcześniejszą decyzję o potwierdzaniu każdej zmiany projektu wstrzymanego lub zakończonego. Agent przedstawia zmianę do potwierdzenia również po bezpośrednim poleceniu zmiany statusu takiego projektu.
- W Flow-003 uzupełniono sposób ustalania statusu przy rejestracji. Pierwsza wersja używa czterech statusów już przyjętych w przepływach i kryteriach, z domyślnym Planowany dla nowych pomysłów. Przy niejasnym stanie istniejącego projektu agent pyta przed zapisaniem karty.
- Format i weryfikacja powiązań oraz sposób obsługi potwierdzeń pozostają w architekturze. Wybór klienta pozostaje do przygotowania lokalnej próby. Potwierdzoną regułę liczby powiązań przekazano do ukierunkowanego ponownego przeglądu.
