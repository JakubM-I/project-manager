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
related:
  - docs/project/status.md
---

# Designer External Review

## Review Context

- Owner: Claude Code, `cc-designer`
- Reviewer instruction: `.antigravity/agents/design-critic.md`
- Scope and exclusions: brief, product and functional specs, the four design artifacts, `assets/app-mark.svg`, and the mockup source in `design-source/` (same code as the MagicPath links). Excluded: status, earlier reviews, workflow files, stack choice. The reviewer was told that the owner had already approved the visual direction and the asset decision.
- CLI result: completed (`agy --mode plan --model gemini-4-neon-high -p`, exit 0)
- Model evidence: requested `gemini-4-neon-high`. `agy models` lists it as available. The CLI did not report the model separately in its output.
- Limitation: The reviewer read the mockup source code, not the rendered MagicPath components.

## Findings

### Must Fix


- **WCAG 2.2 AA contrast failures in light and dark token pairs ([pm.css](../design-source/pm.css#L8-L50), [kit.tsx](../design-source/kit.tsx#L100-L101), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L140), [design-system.md](../design-system.md#L38-L42))**:
  - In dark mode, white text on primary buttons (`--pm-accent: oklch(0.7 0.14 262)`) yields ~2.7:1 contrast (fails 4.5:1 AA), and the white checkmark on completed steps (`--pm-st-active: oklch(0.76 0.13 155)`) yields ~2.1:1 (fails 3:1 UI contrast). No foreground (`on-accent` / `on-status`) token is specified in [design-system.md](../design-system.md#L38).
  - In light mode, `--pm-text-3: oklch(0.58 0.01 265)` falls below 4.5:1 AA on `--pm-surface` (~4.3:1), `--pm-bg` (~4.1:1), and `--pm-surface-2` (~3.9:1), affecting timestamps, metadata, section labels, inactive mobile nav tabs, and expanded original history text.
  - In light mode, all four `StatusBadge` foreground tokens fail 4.5:1 AA on their `-soft` backgrounds: `--pm-st-paused` (~3.6:1 on soft; ~4.1:1 even on white where reused for the "Skorygowano" link in [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L178)), `--pm-st-planned` (~4.1:1), `--pm-st-done` (~4.2:1), and `--pm-st-active` (~4.3:1).
- **Missing accessible names and missing keyboard focus indicators in mockups ([Dashboard.tsx](../design-source/Dashboard.tsx#L31), [ProjectList.tsx](../design-source/ProjectList.tsx#L30), [kit.tsx](../design-source/kit.tsx#L69-L84), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L154-L165))**:
  - On mobile (`< 640px`), the primary "Dodaj projekt" button hides its text with `hidden sm:inline`, marks `<IconPlus>` `aria-hidden="true"`, and omits `ariaLabel`, leaving the main CTA unlabeled for assistive technology.
  - `AuthorTag` in `compact` mode (used across Dashboard cards, Activity, and Project List) omits alternative text: agent renders only an `aria-hidden` icon with no label, and owner renders only `"J"`, contradicting [design-system.md](../design-system.md#L152).
  - The inline "Dodaj krok…" input ([ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L154)) and "Nowa aktualizacja" textarea ([ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L164)) apply `outline-none` with no replacement focus ring on the field or parent container, violating keyboard focus visibility ([design-brief.md](../design-brief.md#L92)).
- **Hit-area standard violations and overlapping touch targets ([design-system.md](../design-system.md#L82), [kit.tsx](../design-source/kit.tsx#L107), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L45-L51), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L136-L142))**:
  - [design-brief.md](../design-brief.md#L93) and [design-system.md](../design-system.md#L294) mandate ≥40×40 px on desktop and ≥44×44 px on mobile, yet `Button` in [design-system.md](../design-system.md#L82) drops to `36–40 px` and the mockups size most controls at 20–36 px (`Button` `h-9`, `StatusFilter` `h-9`, clickable `StatusBadge` ~24 px, copy-ID ~20 px, source link ~16 px, link chips `h-8`, sidebar nav `h-9`).
  - In `StepItem` ([ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L137-L142)), the drag handle (`w-6`, 24 px wide) and checkbox (`before:-inset-2.5`, extending 10 px left) are separated only by `gap-2` (8 px), causing the checkbox hit area to overlap the drag handle by 2 px.
- **Missing functional-spec fields, controls, and empty states on S-002 and S-003 ([functional-spec.md](../functional-spec.md#L35), [functional-spec.md](../functional-spec.md#L90), [functional-spec.md](../functional-spec.md#L111))**:
  - **Optional `Opis` missing from `AddProjectForm`** ([screen-spec.md](../screen-spec.md#L134), [ProjectList.tsx](../design-source/ProjectList.tsx#L33-L59)): F-001 and Flow-001 explicitly include optional description (`opis`) during project creation alongside status and current state.
  - **Empty history (and bare idea) states missing on S-003** ([screen-spec.md](../screen-spec.md#L203-L211), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L160-L190)): F-004 explicitly requires *"Pusta historia pokazuje brak zapisanych aktualizacji"*, and AC-001 allows opening a newly registered name-only project, yet S-003 defines no empty states for History, Current State, Description, or Details/Links (and [Dashboard.tsx](../design-source/Dashboard.tsx#L63) leaves an empty `<p>` when `state` is blank).
  - **Step text editing and keyboard reorder control missing from S-003** ([screen-spec.md](../screen-spec.md#L189-L226), [design-system.md](../design-system.md#L192-L221), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L133-L148)): F-005 requires owner editing of step content (`zmiana treści`) and [screen-spec.md](../screen-spec.md#L226) cites a keyboard-accessible "menu kroku" (move up/down), but neither the step menu nor step-text editing is designed in `StepItem` or S-003 primary actions.

### Owner Assessment Required

- **Conflict UX incomplete for merge workflow and discrete mutations ([screen-spec.md](../screen-spec.md#L208), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L73-L90), AC-012 / AC-019)**:
  - `ConflictCompare` omits the timestamp on "Nowsza wersja" (required alongside author by [design-brief.md](../design-brief.md#L36)) and does not specify whether "Edytuj na bazie nowszej" keeps "Twoja wersja (niezapisana)" visible as a reference while editing (or whether a direct overwrite action should be available).
  - Conflict feedback is only specified for free-text fields; define how conflicts surface for discrete actions like toggling/reopening a step (AC-019) or changing project status.
- **Step authorship contradiction between handoffs and `StepItem` ([design-brief.md](../design-brief.md#L140), [screen-spec.md](../screen-spec.md#L260) vs [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L133-L148))**: Both [design-brief.md](../design-brief.md#L140) and S-004 state that agent-updated steps display an author tag (with client name), but `StepItem` in [screen-spec.md](../screen-spec.md#L189), [design-system.md](../design-system.md#L192-L221), and `ProjectDetail.tsx` has no author/time slot. Align either by adding a subtle agent-completed cue on completed steps or clarifying that step authorship is shown only in History and Recent Activity.
- **Unspecified edit triggers and header actions on S-003 ([screen-spec.md](../screen-spec.md#L187-L197), [design-system.md](../design-system.md#L286), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L55))**: Clarify what the header `Edytuj` button and `Więcej działań` (`...`) menu do given that state/description/plan/entries edit inline and delete/export are out of V1 scope. Add edit affordances for `Opis`, `Plan`, and `Szczegóły i linki`, and specify how details and links are added/edited/removed so Architecture does not have to invent the UX.
- **Authorship and History composer details ([kit.tsx](../design-source/kit.tsx#L73), [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L162-L176))**:
  - `HistoryEntry` renders optional `kind` pills (`Postęp`, `Decyzja`, `Blokada`), but `HistoryComposer` has no control to pick a type; either add an optional selector or remove `kind` from the default composer/entry spec.
  - `AuthorTag` uses a hardcoded `"J"` initial for the owner even though V1 has no user profile settings; consider a neutral owner icon (`IconUser`) or document the single-owner glyph explicitly. Also confirm whether hiding the agent client name in `compact` mode on Dashboard/Activity/List is intentional (and note [ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L174) would render `Agent · undefined` when `author.name` is omitted).
- **Navigation, state-matrix, and reference-code polish**:
  - **S-003 return link ([screen-spec.md](../screen-spec.md#L27-L37))**: Entering a card from Dashboard highlights `Wszystkie projekty` and offers `< Wszystkie projekty`; assess whether returning to Dashboard when opened from Dashboard better serves the fast resume loop.
  - **Minor state/spec/mockup mismatches**: add "Brak aktywności" to S-001 states in [screen-spec.md](../screen-spec.md#L81-L87) (required by [functional-spec.md](../functional-spec.md#L164)); add the `similar-match` warning state ([screen-spec.md](../screen-spec.md#L152)) to `AddProjectForm` in [design-system.md](../design-system.md#L90); fix empty-query filter message rendering literal `„…”` in [ProjectList.tsx](../design-source/ProjectList.tsx#L94); decide whether the undocumented `"Lokalnie · Mac"` footer in [kit.tsx](../design-source/kit.tsx#L175) is part of the product (including mobile/Zima) or mockup-only; align hover-only vs visible-at-rest rules for `Koryguj` and keyboard focus reveal on `IconGrip` ([ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L137), [design-system.md](../design-system.md#L238)); add `aria-expanded` to the original-text toggle ([ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L178)) and `@media (prefers-reduced-motion: reduce)` in [pm.css](../design-source/pm.css#L67-L70) (removing unused `translate` from `.pm-card-hover`).
  - **Optical centering of `app-mark.svg` ([app-mark.svg](../assets/app-mark.svg#L3-L4))**: The flag spans `x=5..16` (center `10.5` rather than `12`), shifting it ~2.25 px left of center inside the 64×64 badge; a minor `translate(16.25 14)` adjustment would center it optically without changing the approved flag mark.

### User Decision Required

- No blocking visual-direction decision is required (visual direction, flag mark, and open-source icons/font are already approved).
- **Optional confirmation on `Szczegóły i linki` structure ([ProjectDetail.tsx](../design-source/ProjectDetail.tsx#L204-L215))**: Confirm whether project details should support structured key-value pairs (as mocked: `Repozytorium`, `Środowisko`) or stay simpler as free-text notes plus link chips (label + URL). This affects both the inline edit UX on S-003 and the Architecture data model.

### Defer Or Route

- **Route to Architecture (with feedback loop to Design if needed)**: Local-network authentication/access control (AC-020) is deferred from screens ([screen-spec.md](../screen-spec.md#L295)); if Architecture chooses an in-app login or token entry instead of network/proxy gating, route back a minimal auth/401 UI state before implementation.
- **Route to Architecture**: Optimistic concurrency versioning for fields, steps, and status (AC-012, AC-019); storing original vs corrected history text across repeated corrections (F-004); and idempotent retry semantics for failed project/entry saves (AC-009, AC-017).
- **Route to Architecture / Implementation Plan**: Selecting the open-source outline icon package (A-003), local/offline WOFF2 hosting for Inter without external CDN dependency (A-004, [design-system.md](../design-system.md#L326)), and generating PNG favicon derivatives from [favicon.svg](../assets/favicon.svg) (A-002).
- **Route to Implementation Plan / Later UI Review**: Automated WCAG contrast testing in both themes on real rendered components, keyboard-only step reordering verification, single-item activity border-radius edge case ([Dashboard.tsx](../design-source/Dashboard.tsx#L90)), skeleton anti-flicker timing, and real touch ergonomics at 390 px.

### Clear Areas

- **Information architecture and resume-first hierarchy**: The three-screen model (S-001 Dashboard, S-002 All Projects, S-003 Project Detail) and top-of-card resume band (Current State + Next Step above Steps, History, and Context) directly serve `brief.md`, `product-spec.md`, and `functional-spec.md` without scope creep.
- **Empty vs error state separation**: Dashboard and All Projects clearly distinguish empty registry, no active projects, no search/filter matches (with clear-filter action), and read errors with reassurance against data loss, matching F-002 and Cross-Cutting Behavior.
- **Reference discipline and stack neutrality**: Basecamp and Linear inspirations explicitly state what to adopt and what to exclude (no team/people cards, priority, or health meters), and `design-source/` is properly framed as MagicPath visual reference without smuggling frontend stack choices into Architecture.
- **Approved brand asset readiness**: [app-mark.svg](../assets/app-mark.svg) and [favicon.svg](../assets/favicon.svg) are present and match [asset-manifest.md](../asset-manifest.md).

## Handoff To Owner

Resume cc-designer with docs/project/reviews/design-review-2026-12-10.md. You can add notes or limits for the fixes.

## Owner Assessment

Ocena `cc-designer` z 2026-12-10, po wznowieniu przez właściciela. Poprawki wprowadzono w `design-source/`, we wszystkich sześciu komponentach MagicPath (VR-001–VR-006) oraz w dokumentach projektowych.

**Must Fix – zastosowano wszystkie:**

- Kontrast: ściemniono `text-3`, kolory statusów, agenta i błędu w jasnym motywie. Dodano tokeny `on-accent` i `on-status` (ciemny tekst i znak na jasnym akcencie i statusie w ciemnym motywie). Obliczone pary tekst–tło mają ≥5.2:1 w obu motywach.
- Nazwy dostępne i fokus: przycisk „Dodaj projekt” ma `aria-label`. `AuthorTag` w trybie compact ma ukryty tekst i `title`. Pola „Dodaj krok” i „Nowy wpis” pokazują fokus na kontenerze (`focus-within`).
- Obszary klikalne: przyciski, filtry i pola mają 40 px na desktopie i 44 px na telefonie. Odznaka statusu, kopiowanie ID, odnośnik źródła i linki mają min. 40 px. Checkbox kroku to osobny przycisk 40×40 px, a uchwyt ma osobny obszar 32 px, bez nakładania.
- Braki względem specyfikacji: pole „Opis” w formularzu dodawania. Stan „Nowy projekt (sama nazwa)” z pustym stanem, historią, opisem, planem i szczegółami. Menu kroku z „Edytuj treść”, „Przenieś wyżej/niżej” i „Otwórz ponownie” (edycja w wierszu). Pusty opis stanu na dashboardzie pokazuje „Bez opisu bieżącego stanu”.

**Owner Assessment Required:**

- Konflikt: dodano czas przy nowszej wersji i akcję „Zapisz moją wersję”. Opisano, że „Edytuj na bazie nowszej” zostawia Twoją wersję jako odniesienie. Dodano komunikat konfliktu dla działań dyskretnych (krok, status), pokazany w stanie „Konflikt zapisu” przy kroku 4. — zastosowano.
- Autor kroków: wykonane kroki pokazują znacznik autora. Specyfikacje ujednolicono. — zastosowano.
- „Edytuj” i „…” w nagłówku usunięto. Każda sekcja ma ikonę edycji, a nazwę edytuje się przez kliknięcie tytułu. Edycję linków opisano (etykieta + adres). — zastosowano.
- Typ wpisu usunięto z wpisów, bo specyfikacja go nie wymaga. Właściciel ma neutralną ikonę osoby zamiast inicjału. Etykieta agenta bez nazwy to „Agent”, co naprawiło „Agent · undefined”. — zastosowano.
- Powrót z karty prowadzi do widoku źródłowego (Dashboard albo lista). — zastosowano w screen-spec. Makieta pokazuje wariant wejścia z listy.
- Drobne: dodano stan „Brak aktywności” i stan „similar-match” w formularzu. Komunikat filtra działa bez zapytania. Usunięto stopkę „Lokalnie · Mac”, bo nie jest częścią produktu. „Koryguj” jest zawsze widoczny, a uchwyt kroku widoczny przy fokusie. Dodano `aria-expanded`, `prefers-reduced-motion`, usunięto nieużywany `translate`. Znak w `app-mark.svg` i `favicon.svg` jest wyśrodkowany optycznie. — zastosowano.

**User Decision Required:** właściciel wybrał dla „Szczegółów i linków” wolny tekst z listą linków (etykieta + adres). Makieta i dokumenty zostały zaktualizowane.

**Defer Or Route:** uwierzytelnianie i ewentualny stan 401, wersjonowanie przy konfliktach, przechowywanie pierwotnej treści korekt, idempotencja ponowień, wybór pakietu ikon, hostowanie Inter i favicony PNG należą do Architect. Testy kontrastu na wyrenderowanych komponentach, weryfikacja zmiany kolejności z klawiatury, przypadek jednej pozycji aktywności, czas pokazywania szkieletów i ergonomia dotyku należą do Implementation Plan i późniejszego przeglądu UI.

Zmiany są materialne (dostępność, stany, układ nagłówka karty), dlatego potrzebny jest nowy przegląd zewnętrzny.
