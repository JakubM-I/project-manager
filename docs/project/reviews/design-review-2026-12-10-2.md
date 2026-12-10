---
artifact: stage-review
version: 1
status: awaiting-owner-review
stage: design
reviewer: antigravity
reviewer_cli: agy
reviewer_model: gemini-4-neon-high
review_depth: standard
created: 2026-12-10
sources:
  - docs/project/design-brief.md
  - docs/project/screen-spec.md
  - docs/project/design-system.md
  - docs/project/asset-manifest.md
  - docs/project/assets/app-mark.svg
  - docs/project/design-source/
  - docs/project/reviews/design-review-2026-12-10.md
related:
  - docs/project/status.md
---

# Designer External Review (follow-up)

## Review Context

- Owner: Claude Code, `cc-designer`
- Reviewer instruction: `.antigravity/agents/design-critic.md`
- Scope and exclusions: przegląd po poprawkach. Recenzent dostał artefakty projektowe, kod makiet, znak aplikacji oraz poprzedni raport z oceną właściciela. Poza zakresem: status projektu, pliki workflow, wybór stosu.
- CLI result: completed (`agy --mode plan --model gemini-4-neon-high -p`, exit 0)
- Model evidence: requested `gemini-4-neon-high`. Model jest dostępny według `agy models`. CLI nie podało modelu osobno w odpowiedzi.
- Limitation: Recenzent ocenił kod źródłowy makiet, a nie wyrenderowane komponenty MagicPath.

## Findings

### Must Fix


- None. All four previous Must Fix findings from [design-review-2026-12-10.md](../reviews/design-review-2026-12-10.md#L35-L52) are resolved at the specification and token level (semantic contrast tokens including `--pm-on-accent`/`--pm-on-status` in [pm.css](../design-source/pm.css#L8-L54), accessible names and `focus-within` indicators, removal of the step checkbox/drag-handle overlap and core 40/44 px control sizing, plus `Opis` in `AddProjectForm`, S-003 bare-idea/empty-history states, blank-state copy on Dashboard, and step text editing + keyboard reorder menu).

### Owner Assessment Required

- **Project-name editing on S-003 lacks an accessible trigger and interaction spec ([screen-spec.md](../screen-spec.md#L191-L201), [design-system.md](../design-system.md#L288), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L61))**:
  - Removing the header `Edytuj` button left project renaming described only as *"Nazwę edytuje się przez kliknięcie tytułu"* in [screen-spec.md](../screen-spec.md#L191), while [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L61) renders a plain non-interactive `<h1>`, and both S-003 Primary Actions and [design-system.md](../design-system.md#L288) omit name editing.
  - Specify a keyboard-focusable, visually discoverable trigger (e.g., an edit icon button beside the title matching the other editable sections, or an explicit interactive button with edit affordance) along with empty-name validation (F-001) and conflict handling parity (AC-012).
- **Mobile inline step editing and touch cancellation ([ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L164-L186), [design-system.md](../design-system.md#L210), [design-system.md](../design-system.md#L288))**:
  - In [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L174-L180), inline editing keeps the drag handle, checkbox, step number, `Zapisz` button, and `…` menu button on a single horizontal flex row—leaving ~100 px for the text input at 390 px mobile width—and relies solely on `Escape` to cancel (`Esc anuluje`), with no visible `Anuluj` control for touch users.
  - Clarify mobile edit layout (e.g., stacking/expanding the edit row and hiding non-essential row chrome while editing) and include an explicit `Anuluj` button for inline edits alongside `Esc`.
- **Two localized contrast slips in reference mockup code ([ProjectList.tsx](../design-source/ProjectList.tsx#L87), [kit.tsx](../design-source/kit.tsx#L162), [kit.tsx](../design-source/kit.tsx#L181))**:
  - Unselected `StatusFilter` counts apply `opacity-70` to `--pm-text-2` on `--pm-surface` ([ProjectList.tsx](../design-source/ProjectList.tsx#L87)), reducing light-mode contrast to ~3.4:1 (below WCAG 2.2 AA 4.5:1 and the ≥5.2:1 claim in [design-system.md](../design-system.md#L42)). Use `--pm-text-3` without opacity reduction on unselected chips.
  - The mockup header/sidebar flag badge in [kit.tsx](../design-source/kit.tsx#L162) and [kit.tsx](../design-source/kit.tsx#L181) uses `text-white` over `var(--pm-accent)` (~2.7:1 in dark mode). While the approved production asset [app-mark.svg](../assets/app-mark.svg) is unaffected (fixed `#3b5bd6` + `#ffffff`), aligning the mockup prevents implementers from copying the broken dark-mode pair.
- **Remaining target-size inconsistencies against the 44 px mobile / 40 px desktop rule ([design-brief.md](../design-brief.md#L93), [design-system.md](../design-system.md#L297), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L57-L70), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L166-L276), [Dashboard.tsx](../design-source/Dashboard.tsx#L49), [Dashboard.tsx](../design-source/Dashboard.tsx#L105))**:
  - `Skorygowano · pokaż pierwotną treść` ([ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L242)) is `min-h-8` (32 px), and Dashboard's two `"Wszystkie projekty"` links ([Dashboard.tsx](../design-source/Dashboard.tsx#L49), [Dashboard.tsx](../design-source/Dashboard.tsx#L105)) have no min-height or vertical padding (~20 px).
  - Most non-`Button` controls on S-003 (return link, clickable status badge, copy ID, source link, step checkbox `size-10`, step menu items, add-step input, and `LinkList` links) stay at 40 px (`h-10`/`min-h-10`) on mobile instead of `44 px`, and [design-brief.md](../design-brief.md#L93) states 44 px on mobile immediately before specifying a 40×40 px step checkbox. Either apply `min-h-11 md:min-h-10` / `size-11 md:size-10` consistently on mobile or document intentional exceptions explicitly.
- **Minor residual documentation drift after owner fixes ([design-brief.md](../design-brief.md#L80), [design-brief.md](../design-brief.md#L86), [screen-spec.md](../screen-spec.md#L190))**:
  - [design-brief.md](../design-brief.md#L86) still lists entry type (*"typem (postęp, decyzja, blokada)"*) as adopted from Linear even though entry types were intentionally removed from `HistoryEntry`, [screen-spec.md](../screen-spec.md), and [ProjectDetail.tsx](../design-source/ProjectDetail.tsx); remove the mention so Architecture does not model an unused enum.
  - [design-brief.md](../design-brief.md#L80) (*"z powrotem do listy"*) and [screen-spec.md](../screen-spec.md#L190) (*"Powrót do listy"*) should match [screen-spec.md](../screen-spec.md#L27) (return to source view: Dashboard or All Projects). (Minor mockup note: [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L67) hardcodes `pm-7f3k2` in `aria-label` for `newProject`, and [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L186) omits `aria-haspopup="menu"` / `aria-expanded` on the step menu trigger.)

### User Decision Required

- None. Visual direction, brand assets, and the free-text details plus link-list structure are already approved by the owner.

### Defer Or Route

- **Route to Architecture (with feedback loop to Design if needed)**: Local-network authentication/access control (AC-020) remains deferred from screens ([screen-spec.md](../screen-spec.md#L300)); if Architecture selects an in-app login or token gate rather than proxy/network gating, route back a minimal auth/401 UI state before implementation.
- **Route to Architecture**: Optimistic concurrency versioning for fields, steps, and status (AC-012, AC-019); storing original vs corrected history text across repeated corrections (F-004); idempotent retry semantics (AC-009, AC-017); open-source outline icon package selection (A-003); and offline/local Inter font hosting without external CDN dependency (A-004, [design-system.md](../design-system.md#L330)).
- **Route to Implementation Plan / Later UI Review**: Automated WCAG contrast checks on rendered light/dark components (including soft status badges and filter counts), keyboard-only step menu (`aria-expanded`/focus return) and reordering verification, single-item activity border-radius edge case ([Dashboard.tsx](../design-source/Dashboard.tsx#L90)), skeleton anti-flicker timing, and real touch ergonomics at 390 px.

### Clear Areas

- **Core color tokens and dark-mode foregrounds**: Updated tokens in [pm.css](../design-source/pm.css#L2-L57) (including `--pm-text-3`, light status/agent/danger tokens, `--pm-on-accent`, and `--pm-on-status`) resolve the previous AA contrast failures cleanly across both themes.
- **Functional-spec coverage and conflict workflows**: S-001 through S-003 cover F-001–F-005 and AC-001–AC-022 UI expectations, including `Opis` during project creation, bare-idea empty states, step authorship and menu controls, `ConflictCompare` with timestamp and explicit three-option resolution, and inline discrete-action conflicts (AC-019).
- **Approved brand assets and free-text details + links**: [app-mark.svg](../assets/app-mark.svg) and [favicon.svg](../assets/favicon.svg) are optically centered (`translate(16.25 13.25) scale(1.5)` places the flag exactly at `(32, 32)`), and `Szczegóły i linki` matches the owner's approved structure across [design-brief.md](../design-brief.md#L144), [screen-spec.md](../screen-spec.md#L194-L199), [design-system.md](../design-system.md#L98), and [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L268-L286).
- **Architecture handoff readiness**: Design artifacts remain stack-neutral while providing clear data expectations (author, timestamps, source project link, original history text, and field/step versioning) without forcing Architecture to invent UX flows.

## Handoff To Owner

Resume cc-designer with docs/project/reviews/design-review-2026-12-10-2.md. You can add notes or limits for the fixes.

## Owner Assessment

Ocena `cc-designer` z 2026-12-10. Poprawki są w `design-source/`, we wszystkich sześciu komponentach MagicPath i w dokumentach. Must Fix: brak.

- Zmiana nazwy projektu: obok tytułu jest ikona „Zmień nazwę projektu”. Dodano komponent ProjectTitle (edycja, pusta nazwa, konflikt). — zastosowano.
- Edycja kroku na telefonie: na czas edycji pole zajmuje cały wiersz, a numer, autor i menu są ukryte. Przyciski „Anuluj” i „Zapisz” są pod polem. Sprawdzono w przeglądarce przy szerokości 390 px. — zastosowano.
- Kontrast: liczniki w filtrach mają `text-3` bez przezroczystości. Flaga w nagłówku i pasku bocznym ma `on-accent` na `accent`. — zastosowano.
- Obszary klikalne: linki „Wszystkie projekty” na dashboardzie, „Skorygowano”, powrót, odznaka statusu, kopiowanie ID, odnośnik źródła, checkbox, pozycje menu, pole „Dodaj krok” i linki mają 44 px na telefonie i 40 px na desktopie. — zastosowano.
- Dokumenty: usunięto wzmiankę o typach wpisów i ujednolicono powrót do widoku źródłowego. `aria-label` kopiowania ID zależy od projektu. Przycisk menu kroku ma `aria-haspopup` i `aria-expanded`. — zastosowano.
- Defer Or Route: bez zmian względem pierwszej oceny (Architect i Implementation Plan).

Zmiany są niewielkie i nie naruszają zatwierdzonego kierunku. Przed zamknięciem etapu zaplanowano krótki przegląd potwierdzający.
