---
artifact: asset-manifest
version: 1
status: ready-for-implementation
stage: design
created: 2026-12-10
updated: 2026-12-27
sources:
  - https://www.magicpath.ai/files/481890422722015232
  - docs/project/design-source/kit.tsx
related:
  - docs/project/design-brief.md
  - docs/project/screen-spec.md
  - docs/project/design-system.md
---

# Asset Manifest: Project Manager

## Asset Strategy

Panel nie używa zdjęć ani ilustracji. Potrzebne zasoby to prosty znak aplikacji (flaga na tle akcentu), favicon, zestaw ikon konturowych i font. Znak z makiety został zatwierdzony jako docelowy. Ikony w makietach są tymczasowymi wektorami SVG wewnątrz kodu. Font Inter jest ładowany z Google Fonts tylko w środowisku MagicPath.

## Asset Inventory

| ID | Asset | Purpose and screens | Source / owner | Format and variants | License / usage note | Status | Required by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A-001 | Znak aplikacji | Pasek boczny i górny pasek (S-001–S-003) | Flaga z makiety, zatwierdzona przez właściciela 2026-12-10: [assets/app-mark.svg](assets/app-mark.svg) | SVG; ten sam znak w obu motywach | Własny | ready | Pierwsze zadanie UI |
| A-002 | Favicon | Karta przeglądarki | Pochodna A-001: [assets/favicon.svg](assets/favicon.svg) | SVG (PNG 32/180 można wygenerować z SVG przy implementacji) | Własny | ready | Pierwsze zadanie UI |
| A-003 | Zestaw ikon | Nawigacja, akcje, metadane | Open source, zestaw konturowy (kandydat: Lucide); pakiet wybiera Architect | SVG, `currentColor`, kreska 1.5/2 px | Kandydat Lucide: licencja ISC | deferred | Architect (wybór pakietu); dołączyć w pierwszym zadaniu powłoki aplikacji |
| A-004 | Font Inter | Cały interfejs | Open source (Inter) | WOFF2, hostowany lokalnie | SIL Open Font License | deferred | Architect (sposób hostowania); dołączyć w pierwszym zadaniu powłoki aplikacji |
| A-006 | Logotypy technologii i GitHuba | Karta projektu (S-003), sekcja „Technologie i szczegóły” | Simple Icons 16.42.0 oraz własne symbole dla SwiftUI, PDFKit, Vision, AppKit, XcodeGen, Swift Package Manager, Make, Swift Testing i XCTest [assets/tech-logos.json](assets/tech-logos.json) | Ścieżki SVG 24×24 z kolorem dla jasnego i ciemnego motywu; bez koloru używać `currentColor` | Simple Icons na CC0-1.0. Znaki należą do ich właścicieli i służą tylko do wskazania technologii. Część kolorów dostosowano do kontrastu 3:1 | ready | M-008-TASK-002 |
| A-005 | Zdjęcia, ilustracje | — | — | — | — | not-needed | — |

## Delivery Decision

Decyzja właściciela z 2026-12-10: prosta flaga z makiety jest docelowym znakiem i faviconem V1 (pliki gotowe w `docs/project/assets/`). Ikony konturowe i font Inter pochodzą ze źródeł open source. Konkretny pakiet ikon i sposób hostowania fontu wybiera Architect, a Implementation Plan dołącza je do pierwszego zadania powłoki aplikacji.

## Handoff To Implementation

Cursor otrzymuje `docs/project/assets/app-mark.svg` i `docs/project/assets/favicon.svg`. Ikony i font są dołączane w pierwszym zadaniu powłoki aplikacji, zgodnie z wyborem Architekta i regułami z [design-system.md](design-system.md). Kod makiet w [design-source/](design-source/) jest jedynie referencją wizualną. Implementacja nie może zastępować A-001–A-004 zasobami spoza tej listy bez zgody właściciela.
