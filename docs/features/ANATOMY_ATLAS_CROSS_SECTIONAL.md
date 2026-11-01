# Anatomy Atlas — Cross-Sectional Reference & Self-Quiz Engine

## 1. Overview & Architecture
The **Anatomy Atlas** in `rad-suite-core` provides high-resolution, multi-planar anatomical cross-sections (axial, sagittal, coronal) with normalized structure pinpoints, scout lines, and color-coded segmentation layer masks sourced from official IMAIOS eAnatomy datasets.

- **Primary Route**: `/atlas` (Integrated in Command Center & Imaging Navigation).
- **Workstation Companion**: Directly accessible as an on-canvas cross-sectional reference during clinical reporting (`ZenCompanionPanel` tab 6).
- **Database Engine**: `better-sqlite3` querying `anatomy_clean.db` (49 modules, ~3,500 slices, 15,000+ labeled structures).
- **Geometry & Layout Engine**: Sub-pixel 1D vertical spring collision relaxation, elbow leader lines, and margin brackets (`src/lib/anatomy-layout.ts`).

---

## 2. API Hierarchy
All endpoints are serviced with sub-millisecond responses and high-performance HTTP caching:

| Endpoint | Method | Purpose | Cache Policy |
| :--- | :--- | :--- | :--- |
| `/api/anatomy/status` | `GET` | Service health, SQLite database path, module count | None (`no-store`) |
| `/api/anatomy/modules` | `GET` | Module library grouped by anatomical region | 1 hour |
| `/api/anatomy/module/[code]` | `GET` | Series planes, slice catalogs, filters, and mask layers | 1 hour |
| `/api/anatomy/slice/[sliceId]` | `GET` | Normalized annotation coordinates `(x_norm, y_norm)` & scout lines | 24 hours |
| `/api/anatomy/structures?q=` | `GET` | Indexed text search across Latin and English nomenclature | 1 hour |
| `/api/anatomy/image` | `GET` | High-res diagnostic cross-section JPEG streaming | Immutable (1 yr) |
| `/api/anatomy/mask` | `GET` | Segmentation overlay PNG mask (Hepatic, Prostate, Lobes) | Immutable (1 yr) |
| `/api/anatomy/icon/[name]` | `GET` | Anatomical category and structure glyphs | Immutable (1 yr) |

---

## 3. Interactive Clinical & Pedagogical Capabilities
1. **Responsive Smart Leader Lines & Margin Brackets**:
   - Sub-pixel 1D vertical collision relaxation (`minGap = 22px`) prevents label overlap regardless of zoom, aspect ratio, or slice density.
   - SVG elbow routing (`M px py L elbowX targetY L bracketX targetY`) smoothly connects image pinpoints to margin brackets framing permanent outlined text.
   - High-contrast text outline (`stroke: rgba(0,0,0,0.95)`, `strokeWidth: 2.5px`, `paint-order: stroke fill`) ensures legibility against dark, bright, or bone-window CT/MRI contrast.
2. **Category Enable/Disable Switches ("Anatomical Parts")**:
   - Themed toggle switches for structure categories (Arteries, Bones, Viscera, Muscles, Nerves, Veins, etc.).
   - "Select All" / "Deselect All" quick toggle and double-click or Solo button to isolate any category.
3. **Adjustable Layer Mask Transparency**:
   - 0% to 100% interactive slider control with real-time updates on both the viewport HUD and the Segmentation sidebar tab.
4. **Pedagogical Solo Focus Mode**:
   - Hovering or selecting any anatomical structure solo-isolates that structure, dimming other pins to 15% opacity to eliminate visual clutter.
5. **Fixed Screen & Non-Passive Scroll Lock**:
   - Canvas wheel events use native `{ passive: false }` event listeners with `e.preventDefault()`, strictly locking wheel navigation to slice scrolling with zero page bounce.
6. **Floating Canvas HUD & Dynamic Viewport Tools**:
   - Right-aligned floating HUD cluster with Pan/Drag mode, vertical cine scrub mode, zoom controls (+/- from 0.75x to 3.0x), reset/fit view (1.0x), pin visibility toggle, and mask opacity slider popover.
   - Dynamic annotation tracking: SVG callout leader lines and margin brackets dynamically follow the live panned/zoomed screen coordinates with automatic margin flipping when boundary space is reduced.
7. **Dual Nomenclature (*Terminologia Anatomica*)**:
   - Instant toggle between standardized English and official Latin (*Terminologia Anatomica*) terminology.
8. **Interactive Self-Quiz & Target Challenge**:
   - Masks structure pins into `[ ? ]` badges.
   - Prompts the user to locate specific target structures on live cross-sections with instant visual feedback and cumulative accuracy scoring.
9. **Universal Responsive Breakpoint Drawer & Dynamic Series Bar**:
   - Automatically adapts sidebar into a slide-over sheet on screens $\le 1024\text{px}$ (tablets) and mobile ($\le 768\text{px}$) with dedicated trigger button `[ 📋 Parts ]` and backdrop overlay.
   - Responsive horizontal series switcher strip on mobile and desktop displaying dynamic planes (Axial, Coronal, Sagittal, 3D, Oblique) and verified cross-section counts.
10. **Workstation Companion Reporting Tab (`ZenCompanionPanel`)**:
    - Integrated as the 6th companion tab with smart leader lines and automated modality matching.

---

## 4. Source Files & Responsibilities (<300 lines limit)
- `src/lib/anatomy-layout.ts`: Pure geometric 1D collision relaxation, SVG path routing, and dark-mode color luminance booster (182 lines).
- `src/lib/__tests__/anatomy-layout.test.ts`: Automated Vitest test suite for callout relaxation, path routing, and color normalization (136 lines).
- `src/components/atlas/atlas-callout-overlay.tsx`: SVG canvas overlay and coordinate projection orchestrator (199 lines).
- `src/components/atlas/atlas-callout-item.tsx`: High-visibility callout item with dark glassmorphism text badge, dark halos, and luminous pinpoint markers (154 lines).
- `src/components/atlas/atlas-canvas-hud.tsx`: Floating canvas tool cluster with pan, zoom, fit, pins, and mask transparency popup (160 lines).
- `src/components/atlas/atlas-series-switcher.tsx`: Responsive on-canvas plane switcher HUD constrained to 30-36% width with smooth horizontal scrolling (57 lines).
- `src/components/atlas/atlas-viewport-actions.tsx`: Top-right viewport HUD for quick Pins, Nomenclature, and Practice/Quiz mode (69 lines).
- `src/components/atlas/atlas-category-filter-list.tsx`: Category switches, structure counts, select-all, and solo buttons (92 lines).
- `src/components/atlas/atlas-segmentation-layer-list.tsx`: Layer mask selector and opacity slider (82 lines).
- `src/components/atlas/atlas-structure-sidebar.tsx`: Tabbed sidebar, quiz dashboard, and mobile drawer wrapper (281 lines).
- `src/components/atlas/atlas-slice-viewer.tsx`: Diagnostic viewport, non-passive scroll lock, pan/zoom transforms, and graceful mask fallback (275 lines).
- `src/components/atlas/atlas-header.tsx`: Header controls and verified slice subtitle (140 lines).
- `src/components/atlas/atlas-view.tsx`: Unified state orchestrator (289 lines).
- `src/components/atlas/atlas-module-selector.tsx`: Searchable 49-module library grouped by region (161 lines).
- `src/components/atlas/atlas-scrubber-bar.tsx`: Cine auto-scroll and timeline scrubbing (79 lines).
- `src/components/workstation/zen-atlas-companion-pane.tsx`: Workstation companion with smart leader lines (209 lines).
- `src/services/anatomy-assets.service.ts`: Clean disk path resolution and buffer streaming for slices, masks, and icons (140 lines).
- `src/services/anatomy.service.ts`: SQLite repository, series/slice aggregations, and annotation loaders (211 lines).
- `src/services/__tests__/anatomy.test.ts`: Vitest test suite covering DB status, modules, slice annotations, PNG masks, and RadAtlas (143 lines).
- `src/constants/anatomy-layers.json`: Catalog of 79 verified on-disk segmentation layers across 32 modules.
- `src/types/anatomy.ts`: TypeScript contracts for modules, series, slices, and annotations (105 lines).
