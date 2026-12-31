# Keyboard Planner (`ai03-kb-planner`) — Project Context & Handoff Guide

Read this document at the start of a new session to understand the project's purpose, architecture, invariants, module layout, and framework specifics without inspecting every file.

For full original design rationale and requirements, see [original-brainstorming.md](./0-initial-planning/original-brainstorming.md) and [original-architecture.md](./0-initial-planning/original-architecture.md) - note that these documents may be out of date due to adjustments to project goals and spec after initial bringup.  

---

## 1. Project Overview & Current Status

**Keyboard Planner** is a local-first, CAD-minded web app for designing mechanical and low-profile computer keyboard layouts—built as a modern, precision-exact alternative to legacy Keyboard Layout Editor (KLE).

### Shipped (v1 Complete — Phases 1–5 + Refinements)
- **Exact Precision Engine:** 30-digit `decimal.js` coordinate/transform storage (`0.49999999U` drift eliminated), rigid `U → mm` transforms (no shear on non-square pitches like `18 × 17 mm` Choc), nested rotated groups with local `rotationOrigin`.
- **Key Geometry:** Base element (defines switch/stem center & rotation pivot) + single optional secondary element (`keytop` for L-shapes like ISO/Big-Ass Enter, `stepped` for Stepped Caps Lock / Center-Stepped 1.5U), analytical union-before-inset, independent X/Y keycap insets (linked by default), outer + optional separate inner corner fillets, and inheritable keytop insets/corner radius/surface-only shading (`flat` / `spherical` / `cylindrical`) with presets.
- **Full Inheritance:** Root → Subgroup → Key inheritance with `Inherited` badges, `Reset` buttons, `"Mixed"` multi-select editing, and disabled+tooltip controls on mixed key+group selections. Pitch is per-group; keycap size & fillets, keytop settings, colors, fonts, legend styles, and switch type inherit down to individual keys.
- **Collision & Clearance Checking:** `Unit Bounds` (default), `Keycap Clearance` (configurable `mm` threshold, default `0.35 mm`), or `None`, with always-visible status dialog (green when clean, expandable red/orange issue list with click-to-jump), live 2-key clearance calipers, and mode-aware live clearance feedback during `M` Move Mode.
- **Interactive Editor:** 60fps Canvas 2D viewport (scroll zoom, middle/`Space+drag` pan, marquee-only canvas drag with CAD L→R enclosed / R→L crossing selection, double-click/Enter group isolation with breadcrumbs + dotted box), Affinity-style Layer Tree (subgroups first, padlock toggles, drag-reparenting with cross-pitch conversion warning modal), 3-tab Bottom Details Pane (`Physical`, `Cosmetic`, `Manufacturing Options`), `M` Move Mode (auto-anchor delta with exact `decimal.js` grid/corner/edge/center snapping + `Shift` free-form), H/V mirroring, copy/paste/duplicate, undo/redo with coalescing, `localStorage` autosave.
- **Legends, Fonts & Symbols:** 12-position legends with CSS `break-word` wrapping and `\n` / `Enter` forced line breaks (no horizontal squishing), homing indicators (`none | bar | dot | scoop`), curated self-hosted fonts (`Google Sans Flex` pre-instanced static `ROND=100`, `Inter`, `Outfit`, `LINE Seed JP`, `Noto Sans` + `Noto Sans Symbols / Symbols 2 / Math`), and portaled Unicode keyboard glyph picker.
- **Import, Export, Print, Presets & About:** Strict native JSON (`"tool": "ai03-kb-planner"`, `"schemaVersion": 1`), KLE JSON/JSON5 importer + dedicated KLE `"Raw data"` tab paste modal (`importKleRawData` + `KleRawImportModal.tsx`, fixing `rx`/`ry` cursor reset & auto-grouping rotated clusters) and lossy KLE exporter (`src/exporters/kle.ts` + `KleExportModal.tsx`, accessible from the Export JSON split-button dropdown with lossy-risk confirmation & persisted "accept by default" preference in Options, Choice 1 arbitrary root-pitch vs. Choice 2 `19.05 mm` rescaling, positive-coordinate shifting, `ignoreForManufacturing` decal vs. exclude toggle, rotated-cluster grouping with 6-decimal cursor-compensated precision, and both `.kle.json` download and KLE `"Raw data"` clipboard copy), **New Project** modal with blank layout + searchable lazy-loaded built-in presets (`Load preset grouped` / `Load preset ungrouped` via reusable bottom-up `flattenDocument`), always-on **Unsaved Changes** overwrite safeguard (64-bit FNV-1a dirty-state hash persisted alongside autosave) gating New Project and JSON/KLE imports, separate **Print** and **Image Export** workspace views (both accessible from the top navbar workspace switcher and the Export JSON split-button dropdown, each with a toggle to exclude keys/groups marked `Ignore for manufacturing outputs`), PNG/JPG/WebP/lazy-WASM AVIF raster export, exact vector SVG export (`opentype.js` path outlining default + `<text>` toggle), true-scale 1:1 multi-page tiled PDF (`pdf-lib`, A4/Letter/A3, `10 mm` overlap + registration crosshairs + `100.0 mm` calibration bar + wireframe/color toggle + warned direct browser print), and an **About** tab with third-party open-source licenses.

- **Plate Generator (`src/plate/` + `PlateGenView.tsx`):** Dedicated workspace under the top navbar switcher generating CAD-ready 2D **DXF** (metric `$INSUNITS = 4`, Y-up flip synchronized with layout `(0, 0)` origin, semantic `OUTLINE`/`SWITCHES`/`STABILIZERS`/`CUTOUTS` layers, true `LINE`+`ARC` entities) and true-scale 1:1 mm **SVG** switch plates. Supports per-group selection (with optional local orientation for rotated subgroups), uncombined sharp un-kerfed reference outlines (`Bounding Rectangle`, `Tight Outline`, `None` + padding), lazy-loaded `clipper2-ts` cutout union & total-kerf compensation (`kerf / 2` per cutout edge), analytical general-angle **Concave** (`0.5 mm`) & **Convex** (`0.25 mm`) circular-arc fillets with symmetric edge-budget clamping, declarative `createRectSwitchGenerator` + ported MX/Alps/Choc/Gateron LP/Hi-Tek 725 stabilizers, per-switch cutout styles, inheritable `switchRotation` (rotates switch only, synced with PCB output), per-key `disableAutoOrient` & searchable `Switch Quirks` (`mx-6u-offcenter`), legacy KLE flag import (`_rs`/`_so`/`_ss`/`_rc`), active-group default in `DetailsPane` when nothing is selected, interactive pan/zoom preview with diagnostics banner, and click-to-edit per-key manufacturing popovers.

- **Matrix Wiring & KiCad 10 PCB Starter Generator (`src/pcb/` + `WiringView.tsx` + `PcbGenView.tsx`):** Two dedicated lazy-loaded workspaces for electrical matrix assignment and native **KiCad 10** starter project export:
  - **Matrix Wiring (`WiringView.tsx`):** Interactive pan/zoom canvas drawing color-coded row & column traces, stem dots, and `R/C` badges, with target-group **Auto-Assign Rows & Columns**, `Select` / `Trace Row` / `Paint Row` / `Paint Col` tools, group-level `COL2ROW` / `ROW2COL` diode direction, multi-layout shared-coordinate halos, and blocking diagnostics for unassigned keys, conflicting diode directions, or coincident differing-matrix keys.
  - **PCB Generator (`PcbGenView.tsx` + `src/pcb/`):** Exports a client-side `.zip` (`fflate` + Web Crypto `SHA-1`) containing a real `.git/` repository with an initial starter commit and an already-initialized depth-1 shallow `MX_V2i.pretty` submodule (`public/pcb-assets/`, synced via `pnpm sync:pcb-assets`). Generates native KiCad 10 hierarchical schematics (`keyboard.kicad_sch`, `matrix.kicad_sch` with `Switch:SW_Push`, `Device:D`, and `Mechanical:MountingHole` stabilizers, plus selectable MCU templates `CH32X035C8T6` / `RP2040` / `STM32F072CBT6` and USB templates `USB-C TYPE-C-31-M-12` / `Unified Daughterboard JST-SH`) and `.kicad_pcb` (string-only nets, exact `B.Cu` flip transform for SMD hotswap sockets, locked switches/stabilizers/`Dwgs.User` `gr_poly` unit bounds, deduplicated board-level `embedded_files` for embedded 3D STEP models, optional `Edge.Cuts` bounding box, switch/stabilizer deduplication, and interactive zoomed **Diode Placement Editor** with per-switch defaults persisted in `doc.pcbGen`).

### Planned Future Work (Post-v1)
- **Manufacturing extensions:** 3D STEP AP214 plate extrusion export, additional MCU/dev-board PCB templates (`Pro Micro`, `RP2040 Pico`), firmware configuration export (QMK/ZMK using shared matrix & diode direction metadata), additional keytop presets, and optional adaptive legend sizing for single-char vs. multi-char legends.

---

## 2. Tech Stack, Scripts & Solid.js 2.0 Specifics

- **Environment:** Node.js `>=22.12` (local `v24.16.0`), `pnpm`.
- **Core Stack:** **Solid.js 2.0** (`solid-js@^2.0.5`, `@solidjs/web@^2.0.5`, `@solidjs/vite-plugin@^3.0.1`), **Vite 8**, **TypeScript** (`strict: true`, `noUncheckedIndexedAccess: true`), **Tailwind CSS v4** (`@tailwindcss/vite`), **HTML5 Canvas 2D**, **Vitest 5**.
- **Key Libraries:** `decimal.js`, `json5`, `@phosphor-icons/core` (selective `?raw` SVG imports), `clipper2-ts` (lazy-imported), `fflate` (lazy-imported), `pdf-lib` (lazy-imported), `opentype.js` (lazy-imported), `@jsquash/avif` (lazy-imported WASM, excluded from Vite `optimizeDeps`).
- **Commands:**
  - `pnpm dev` — start Vite dev server
  - `pnpm test` / `pnpm test:watch` — run Vitest suite (**15 files, 103 tests**, including KiCad 10 CLI ERC/DRC/netlist & Git submodule integration checks)
  - `pnpm build` — run `tsc --noEmit && vite build` (must pass with zero errors and zero chunk-size warnings)
  - `pnpm typecheck` — `tsc --noEmit`
  - `pnpm sync:pcb-assets` — refresh `public/pcb-assets/*.json` from `MX_V2i.pretty`, KiCad 10 stdlib, and `kicad-templates/` (pass `-- --templates-only` to rebuild only `templates.json` + `previews.json`)

### Crucial Solid.js 2.0 Gotchas (Do Not Use Solid 1.x APIs)
1. **Imports:** Core reactivity (`createSignal`, `createMemo`, `createEffect`, `For`, `Show`, `onCleanup`) comes from `"solid-js"`. DOM mounting (`render`, `Portal`, `JSX` types) comes from `"@solidjs/web"`. There is no `solid-js/web` or `solid-js/store` subpath.
2. **Two-phase `createEffect`:** Solid 2.0's `createEffect(compute, effectFn)` tracks reactive reads ONLY in `compute` and runs untracked side effects in `effectFn(next, prev)` (which may return a cleanup function). There is no `onMount` — use `createEffect(() => undefined, () => { /* mount */; return () => { /* cleanup */ }; })`.
3. **Strict lowercase HTML attributes in JSX:** Use `inputmode="decimal"`, `tabindex={-1}`, `draggable={cond ? "true" : "false"}` (not camelCase `inputMode`, `tabIndex`, or boolean `draggable`).
4. **Heavy libraries stay lazy-loaded:** Keep `pdf-lib`, `opentype.js`, `@jsquash/avif`, and non-default Fontsource CSS behind dynamic `import()` so the main bundle stays ~105 kB gzipped.

---

## 3. Directory & Module Map

```text
kicad-templates/                       # Standalone contributor-friendly KiCad 10 PCB starter templates
  README.md                            # Authoring conventions & contributor guide
  manifest.json                        # Declarative template registry read by scripts/sync-pcb-assets.mjs
  base/                                # Shared base keyboard.kicad_pro, starter .gitignore & kbplan-locallib.pretty
  mcu/{ch32x035c8t6,rp2040,stm32f072cbt6}/  # Standalone MCU template projects (800-series refdes)
  usb/{usb-type-c-31-m-12,usb-udb}/         # Standalone USB / daughterboard template projects (900-series refdes)

scripts/
  sync-pcb-assets.mjs                  # Builds public/pcb-assets/*.json (supports --templates-only & KICAD_SHARED_DIR)

public/fonts/
  DINish-Variable.woff2                # Self-hosted DINish variable UI typeface (slnt, wdth, wght)
  GoogleSansFlex-Rounded.{woff2,ttf}   # Pre-instanced fully static ROND=100, wght=500
  Inter-Medium.ttf, Outfit-Medium.ttf, LINESeedJP-Latin.ttf, NotoSans-Medium.ttf
  NotoSansSymbols2-Keyboard.ttf        # Subsetted keyboard symbol fallback TTFs for SVG/PDF
  NotoSansSymbols-Keyboard.ttf
  NotoSansMath-Keyboard.ttf

src/
├── main.tsx, App.tsx                  # Solid 2.0 mount & root wrapper
├── model/                             # Framework-agnostic authoritative data model
│   ├── schema.ts                      # KeyboardDocument (v1), GroupNode, KeyNode, Settings types
│   ├── defaults.ts                    # Defaults, presets (pitch, inset, keytop, special keys), factories
│   ├── resolve.ts                     # Ancestor inheritance chain resolution (inheritedFrom tracking)
│   └── serialize.ts                   # JSON export/import + strict tool/schema/tree validation
├── engine/                            # Pure TypeScript math, geometry & operations (zero UI imports)
│   ├── decimal.ts                     # Isolated 30-digit PrecDecimal, exact cardinal degSinCos
│   ├── transforms.ts                  # Rigid U->mm transforms, nested group matrices, exact inverses
│   ├── geometry.ts                    # Orthogonal union -> inset -> outer/inner fillets -> keytop + OBBs
│   ├── operations.ts                  # Pure doc ops: add, nudge, group, ungroup (lossless), flattenDocument, reparent, mirror, dup, delete
│   ├── collision.ts                   # Broadphase + SAT/distance mm checks, overlap polygons, Move clearance
│   ├── hitTest.ts                     # Canvas point click & CAD L->R enclosed / R->L crossing marquee
│   └── snapping.ts                    # M Move Mode auto-anchor picker & exact decimal grid/object snaps
├── commands/
│   ├── history.ts                     # Undo/redo stack (max 200) with 450ms coalescing window
│   └── persistence.ts                 # Debounced localStorage autosave, 64-bit dirty-state hash, & EditorPreferences storage
├── importers/
│   └── kle.ts                         # Exact Decimal + JSON5 KLE importer (fixes rx/ry bug, auto-subgroups)
├── exporters/
│   └── kle.ts                         # Lossy KLE JSON & Raw Data exporter (cluster grouping, 6-dec cursor compensation)
├── plate/                             # Framework-agnostic 2D plate generator, cutout catalog & CAD exporters
│   ├── types.ts                       # CutoutGeneratorContext, PlateBuildOptions, PlateBuildResult, diagnostics
│   ├── primitives.ts                  # Human-writable Y-down cutout builders & createRectSwitchGenerator factory
│   ├── catalog.ts                     # Switch cutout styles (Choc V1 13.8mm default), stabilizers & Switch Quirks
│   ├── cutouts/stabilizers.ts         # Ported MX Basic/Small/Spec, Costar, Choc V1/V2, Gateron LP, Alps & Hi-Tek 725
│   ├── boolean.ts                     # Lazy clipper2-ts boolean union (PolyTree), half-kerf offset & tight outline
│   ├── fillet.ts                      # General-angle analytical concave/convex LINE+ARC filleting w/ edge clamping
│   ├── builder.ts                     # Plan A plate builder, local subgroup orientation, overhang diagnostics
│   ├── exportDxf.ts                   # Pure-TS metric Y-up AutoCAD R12 DXF writer (LINE + ARC + layers)
│   └── exportSvg.ts                   # True-scale 1:1 mm SVG plate writer with semantic groups
├── pcb/                               # Framework-agnostic KiCad 10 PCB starter project generator & Git/ZIP packager
│   ├── types.ts                       # Matrix plan, placed switches/diodes/stabs, preview geometry & asset types
│   ├── catalog.ts                     # 15 MX_V2i switch footprints, 6 stab mappings, 3 diodes, MCU/USB catalog & diode defaults
│   ├── matrix.ts                      # Plate-parity placement builder, validation, dedup & autoAssignMatrix
│   ├── assets.ts                      # Lazy loader for public/pcb-assets/*.json (previews + full export bundles)
│   ├── sexpr.ts                       # Lossless KiCad 10 S-expression parser/printer (supports |...| data blocks)
│   ├── footprintTransform.ts          # .kicad_mod -> .kicad_pcb placer, B.Cu flip math, net assignment & embedded_files hoisting
│   ├── schematicGen.ts                # Hierarchical root + matrix.kicad_sch generator & template subsheet rewriter
│   ├── pcbGen.ts                      # Complete KiCad 10 .kicad_pcb composer (USB + MCU + matrix + Dwgs.User + Edge.Cuts)
│   ├── gitZip.ts                      # Pure-TS Git repo + initial commit + initialized MX_V2i.pretty submodule ZIP builder
│   └── exportProject.ts               # Top-level lazy-loaded KiCad 10 starter project export orchestrator
├── fonts/
│   ├── fontStacks.ts                  # Curated font catalog, CSS stacks, static TTF URLs
│   ├── registry.ts                    # On-demand CSS font loader, opentype.js font & fallback cache
│   ├── textOutliner.ts                # Per-character fallback vector outliner + word-wrapping (SVG & PDF)
│   └── unicodeGlyphs.ts               # Categorized keyboard Unicode symbol catalog
├── render/                            # Shared geometry-consuming render & export backends
│   ├── types.ts                       # Point2D, Rect2D, ContourPath, OBB2D, ResolvedKeyGeometry
│   ├── svgPath.ts                     # ContourPath -> SVG `M/L/A/Z` serializer
│   ├── legendWrap.ts                  # CSS break-word wrapping, `\n` handling, vertical line layout
│   ├── canvas2d.ts                    # Interactive Canvas 2D renderer (keys, grid, collisions, Move reticle)
│   ├── exportCommon.ts                # Shared group-key collector, color math, legend placement
│   ├── exportRaster.ts                # Offscreen Canvas 2D -> PNG/JPG/WebP + lazy @jsquash/avif WASM
│   ├── exportSvg.ts                   # Exact mm SVG exporter (vector-path default + <text> toggle)
│   └── exportPdf.ts                   # Lazy pdf-lib 1:1 tiled PDF + cubic-Bezier arcs + direct print
├── state/
│   ├── editorStore.ts                 # Central Solid 2.0 reactive store (doc, scene, collisions, move, camera)
│   ├── shortcuts.ts                   # Cross-platform Cmd/Ctrl hotkey dispatcher
│   └── zoom.ts                        # Cross-platform wheel delta normalization & sensitivity zoom math
├── data/
│   ├── presets/                       # Lazy-loaded built-in presets (index.ts manifest + files/*.kbplan.json + README.md)
│   └── thirdPartyLicenses.ts          # Third-party runtime library & font license catalog (keep updated!)
└── ui/
    ├── styles/theme.css               # Tailwind v4 @import, DINish + Google Sans Flex @font-face, Light default + [data-theme="dark"] tokens
    ├── primitives/                    # Shared consistent UI components (avoid ad-hoc Tailwind sprawl)
    │   ├── Button.tsx                 # Button + SplitButton (26px CAD controls)
    │   ├── Checkbox.tsx               # Supports indeterminate (mixed multi-select)
    │   ├── ColorInput.tsx             # Hex input + native swatch
    │   ├── DecimalInput.tsx           # Exact Decimal input, optional −/+ steppers, Mixed/Inherited states
    │   ├── FieldWrapper.tsx           # Label + Inherited badge + Reset button + disabledReason tooltip
    │   ├── Modal.tsx                  # Portaled dialog with Esc/backdrop close
    │   ├── PhIcon.tsx                 # Selective Phosphor Icons SVG wrapper (@phosphor-icons/core)
    │   ├── Popover.tsx                # Portaled fixed-position click popover (bottom or right side)
    │   ├── QuirksMultiSelect.tsx      # Portaled searchable multi-select for per-key Switch Quirks
    │   ├── RichSelect.tsx             # Portaled multi-line single-select with descriptions & badges
    │   ├── Select.tsx                 # Styled select with Mixed/Inherited states
    │   ├── Slider.tsx                 # CAD-styled range slider with active fill, default detent tick, and scale labels
    │   └── UnicodeGlyphPicker.tsx     # Portaled fixed-position symbol picker (escapes overflow-auto)
    ├── layout/
    │   ├── AppShell.tsx               # Top Navbar (ai03 mark, centered workspace switcher pill, About + Light/Dark toggle) + toasts
    │   ├── Toolbar.tsx                # Top Toolbar: Project Name, Clearance Check, Step Increment dialog, Options (canvasColor, zoom sensitivity, safeguards), I/O, Layers toggle
    │   ├── ToolsSidebar.tsx           # Left 231px Tools rail: Keys, Groups, Transform, Modify, Per-Group Sizing (selected or active group)
    │   ├── CanvasViewport.tsx         # DPR RAF canvas (#1E1E1E default / doc.canvasColor), pan/zoom/marquee/Move, breadcrumbs, issue jumper
    │   ├── LayerTree.tsx              # Right collapsible 231px Layers Browser: subgroups first, lock toggle, DnD reparent
    │   └── DetailsPane.tsx            # Persistent 240px 3-tab bottom inspector + steppers + keytop presets
    └── modals/
        ├── EditorModals.tsx           # NewProject (blank + preset picker), UnsavedChanges safeguard, SpecialKey (live SVG), PitchConversion, DeleteGroup, EmptyGroup, ImportError, KleRawImport, KleExport
        ├── KleRawImportModal.tsx      # KLE "Raw data" tab paste-and-import modal with inline parse error display
        ├── KleExportModal.tsx         # Lossy KLE export modal (risk confirmation, Choice 1/2 scaling, shift/decal toggles, Raw Data copy & JSON download)
        ├── exportViewShared.ts        # Shared target group option builder, filename helper, and key count summary for Print & Image Export
        ├── PlateGenView.tsx           # Plate Generator workspace: settings, interactive pan/zoom preview, click-to-edit key popover, DXF/SVG download
        ├── WiringView.tsx             # Lazy-loaded Matrix Wiring workspace: color-coded row/col traces, auto-assign, paint/trace tools & diagnostics
        ├── PcbGenView.tsx             # Lazy-loaded KiCad 10 PCB Generator workspace: Board Preview, draggable Diode Placement Editor & ZIP export
        ├── PrintView.tsx              # 1:1 PDF / Direct Print workspace + live tiled preview + Ignore-for-manufacturing exclusion toggle
        ├── ImageExportView.tsx        # Raster/SVG Image Export workspace + live preview + Ignore-for-manufacturing exclusion toggle
        └── AboutView.tsx              # Overview, shortcut cheat sheet, collapsible Third-Party Licenses

tests/                                 # Vitest unit suites (103 tests) + tests/fixtures/
  collision.test.ts, export.test.ts, geometry.test.ts, history.test.ts, kle.test.ts,
  operations.test.ts, pcbExport.test.ts, pcbMatrix.test.ts, plate.test.ts, presets.test.ts,
  serialize.test.ts, shortcuts.test.ts, snapping.test.ts, transforms.test.ts, zoom.test.ts

docs/
  kbplan-json-format.md                # Public human- & agent-readable spec for .kbplan.json (schemaVersion 1); keep in sync with src/model/
```

---

## 4. Core Architectural Invariants & Subtle Details

### Data Model & Serialization
- **Envelope:** `{ tool: "ai03-kb-planner", schemaVersion: 1, name, canvasColor?, rootGroupId, nodes }` (optional `canvasColor` overrides default `#1e1e1e` canvas background).
- **Normalized tree:** `nodes: Record<NodeId, GroupNode | KeyNode>` with bidirectional `parentId` + `childIds`. Root group always has `parentId: null` and complete default `geometry` & `keytop`.
- **Full-precision decimals:** All coordinates, dimensions, angles, insets, and pitches are stored as base-10 `DecimalStr` strings produced by `PrecDecimal` (30 significant digits, `ROUND_HALF_EVEN`). Display inputs round to 4 decimals while blurred and reveal full precision on focus.
- **Current defaults (`src/model/defaults.ts`):**
  - Pitch: `19.05 × 19.05 mm`; Keycap inset: `0.475 mm` (X/Y linked); Outer/inner fillet: `0.5 mm` (linked).
  - Keytop presets:
    - `Default`: side `2.6 mm`, top `0.5 mm`, bottom `3.5136 mm`, corner radius `1.325 mm`
    - `Cherry`: side `3 mm`, top `0.5 mm`, bottom `3.6 mm`, corner radius `1.375 mm`
  - Legend font: `google-sans-flex`, size `3.4` (`mm`), color `#1e2430`; Keycap color: `#e2e6ec`.
  - Editor prefs (`localStorage` keys `ai03-kb-planner:autosave:v1`, `ai03-kb-planner:clean-hash:v1` & `ai03-kb-planner:prefs:v1`): nudge step `0.25U`, fine step `0.05U`, rotation step `15°`, collision mode `"unit"`, keycap min clearance `0.35 mm`, UI theme `"light"` (default on first load; toggleable to `"dark"` without affecting canvas color), Layers sidebar open `true`, scroll zoom sensitivity `1.0×` (`0.1`–`2.0` in `0.1` steps).

### Geometry, Transforms & Contours
- **Coordinate system:** Y-down screen coordinates; positive rotation is **clockwise**.
- **Rigid non-square pitch rule (`transforms.ts`):** Convert local `U` to physical `mm` **before** applying key or group rotations. Group transform: `p_parent_mm = R(angle) * (p_local_mm - rotOrigin_mm) + rotOrigin_mm + parentOrigin_mm`, where `rotationOrigin` is in the group's own local `U` (so moving `parentOrigin` carries the pivot along).
- **Base-centered key rotation:** Key rotation always pivots around the **center of its base element** (which is also its switch/stem center).
- **Winding & fillet classification (`geometry.ts`):** `unionAxisAlignedRects` emits clockwise Y-down orthogonal polygons where the **interior is always to the RIGHT of every edge**. Thus `cross(e_in, e_out) > 0` = convex/outer corner (`outerCornerRadius`, SVG `sweep=1`, Canvas `anticlockwise=false`) and `cross < 0` = concave/inner corner (`innerCornerRadius`, SVG `sweep=0`, Canvas `anticlockwise=true`).
- **Stepped vs. Keytop secondary:** Unit/keycap skirt bounds ALWAYS union `base ∪ secondary` before insetting. Raised keytop bounds come from `base ∪ secondary` when `secondary.mode === "keytop"`, and from **`base` only** when `secondary.mode === "stepped"`.
- **Cross-pitch operations (`operations.ts`):** Ungrouping or drag-reparenting across differing pitches checks `checkPitchMismatch` / `willNodeReparentChangePitch`, prompts `PitchConversionModal`, and converts U dimensions/positions at full 30-digit precision while preserving exact world `mm` stem centers and physical sizes.

### Fonts, Legends & Exports
- **Why static TTFs exist in `kicad-templates/                       # Standalone contributor-friendly KiCad 10 PCB starter templates
  README.md                            # Authoring conventions & contributor guide
  manifest.json                        # Declarative template registry read by scripts/sync-pcb-assets.mjs
  base/                                # Shared base keyboard.kicad_pro, starter .gitignore & kbplan-locallib.pretty
  mcu/{ch32x035c8t6,rp2040,stm32f072cbt6}/  # Standalone MCU template projects (800-series refdes)
  usb/{usb-type-c-31-m-12,usb-udb}/         # Standalone USB / daughterboard template projects (900-series refdes)

scripts/
  sync-pcb-assets.mjs                  # Builds public/pcb-assets/*.json (supports --templates-only & KICAD_SHARED_DIR)

public/fonts/`:** Canvas 2D, `opentype.js`, and `pdf-lib` do not reliably apply CSS variable-font axes (`ROND: 100`) or decode WOFF2 directly. Pre-instancing `GoogleSansFlex-Rounded.{woff2,ttf}` (`ROND=100, wght=500`) and subsetted `NotoSans{Symbols2,Symbols,Math}-Keyboard.ttf` via `fontTools` ensures identical rounded Latin + keyboard Unicode symbols (`⏏`, `⌘`, `⌥`, `⇧`, `⌫`, `↵`, `⇥`, arrows, media icons) across Canvas 2D, outlined SVG paths, and 1:1 PDFs.
- **Legend wrapping (`legendWrap.ts` + `textOutliner.ts`):** Never horizontally squeeze legends. Wrap using CSS `break-word` semantics + forced `\n` / `\\n` breaks across Canvas 2D, SVG `<text>`, SVG `<path>`, and 1:1 PDF.
- **KLE Importer (`src/importers/kle.ts`):** Uses `json5` + exact `PrecDecimal` directly (intentionally replaced `@ijprest/kle-serial` due to its known `rx`/`ry` cursor-reset omission). Supports bracketless KLE raw data and auto-groups rotated `(rx, ry, r)` clusters into subgroups with `parentOrigin = (rx, ry)` and `rotationOrigin = (0, 0)`.
- **PDF 1:1 arcs (`exportPdf.ts`):** Converts `ContourPath` circular arcs into exact cubic Beziers (`k = (4/3) * tan(Δ/4)`) scaled by `MM_TO_PT = 72 / 25.4` for sub-micron accuracy across multi-page tiled sheets.

### UI & Styling Conventions
- **Consistent Tailwind v4:** Define colors/tokens in `src/ui/styles/theme.css` (`@theme`) and compose shared primitives in `src/ui/primitives/` rather than duplicating utility classes.
- **Portals for popups inside scrollable panes:** Any popup inside `DetailsPane` (which uses `overflow-auto`) must render via `@solidjs/web`'s `<Portal>` with `position: fixed` (see `UnicodeGlyphPicker.tsx`) so it is never clipped.
- **Stepper buttons (`DecimalInput`):** Only enabled via `step` prop on coarse-adjusted fields (key/group positions, origins/pivots, widths/heights, rotations, opacity, legend sizes); all other numeric fields remain direct typed input.
- **License compliance:** Whenever adding or upgrading a runtime package or bundled font, update `src/data/thirdPartyLicenses.ts` so the **About** tab stays accurate.
