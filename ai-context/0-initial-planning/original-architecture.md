# Keyboard Planner — Tech Stack & Architecture Plan

This document defines the finalized tech stack, module boundaries, precision math architecture, rendering/export pipelines, and phased implementation roadmap for **Keyboard Planner** (`ai03-kb-planner`), implementing the specification in [brainstorming.md](./brainstorming.md).

## Warning
Last updated 2026-12-16 - scope and structure of the project have shifted after the very initial planning and implementation.  
For the most up-to-date context, see `../project-context.md`.

---

## 1. Finalized Tech Stack

| Layer | Choice | Rationale |
| :--- | :--- | :--- |
| **Runtime / Package Manager** | Node.js `>=22.12` (local `v24.16`) + `pnpm` | Meets Solid 2.0 runtime requirements; fast, strict lockfiles. |
| **Language** | TypeScript (`strict: true`, `noUncheckedIndexedAccess: true`) | Maximum safety and legibility across geometry, transforms, and UI. |
| **Build & Dev Tooling** | Vite + `@solidjs/vite-plugin` (`^3.0`) | Fast HMR, native WASM/asset bundling, official Solid 2.0 plugin. |
| **UI Framework** | **Solid.js 2.0** (`solid-js@^2.0`, `@solidjs/web@^2.0`) | Fine-grained reactivity, tiny runtime, long-term performance; custom lightweight UI primitives avoid Solid 1.x ecosystem churn. |
| **Styling** | **Tailwind CSS v4** (`@tailwindcss/vite`) + `@theme` design tokens | Fast layout iteration for bespoke editor controls while enforcing visual consistency strictly via shared UI primitives. |
| **Interactive Viewport** | **HTML5 Canvas 2D** (pure TypeScript renderer) | 60fps pan/zoom/marquee/overlays, pixel-crisp hairlines, direct code reuse with high-DPI raster exports, decoupled from UI framework. |
| **Precision Math** | `decimal.js` | Authoritative exact decimal storage and transforms (zero float drift like `0.49999999U`). |
| **KLE Import** | `@ijprest/kle-serial` | Proven KLE JSON parser; feeds into our subgroup-by-rotation-origin converter. |
| **AVIF Export** | `@jsquash/avif` (lazy-loaded WASM via dynamic `import()`) | Reliable cross-browser AVIF encoding with zero initial bundle overhead. |
| **1:1 Vector PDF Print** | `pdf-lib` + `@pdf-lib/fontkit` | Pure JS client-side true-scale vector PDF generation with multi-page tiling and embedded fonts. |
| **SVG Legend Outlining** | `opentype.js` | Converts legend glyphs to exact SVG `<path>` elements for universal offline portability. |
| **Testing** | Vitest | Fast unit testing for geometry, `decimal.js` transforms, collision/clearance `mm` math, and importers. |

### TypeScript & Vite Configuration Notes (Solid 2.0)
- `tsconfig.json` uses `"jsx": "preserve"` and `"jsxImportSource": "@solidjs/web"`.
- `vite.config.ts` registers `@solidjs/vite-plugin` and `@tailwindcss/vite`, plus excludes WASM packages (`@jsquash/avif`) from pre-bundling if needed so worker/WASM assets resolve cleanly.

---

## 2. Core Architectural Principles

1. **Framework-Agnostic Engine:** Everything under `src/model/`, `src/engine/`, `src/commands/`, `src/render/`, `src/importers/`, and `src/fonts/` has **zero imports from `solid-js` or `@solidjs/web`**. Business logic and geometry stay easy to test, read, and maintain indefinitely.
2. **Authoritative Exact Model vs. Derived Fast Cache:**
   - The document stores exact decimal strings (parsed into `Decimal` instances for edits, transforms, serialization, SVG/PDF exports, and future manufacturing).
   - A reactive memo derives a `Float64` render/collision scene graph (`ResolvedScene`) whenever the document changes, keeping interactive canvas redraws and collision checks well under 1–2 ms per frame.
3. **Single Geometry Pipeline for All Outputs:** Canvas 2D viewport, PNG/JPG/WebP/AVIF raster exports, SVG vector exports, and 1:1 tiled PDFs all consume the exact same `ResolvedKeyGeometry` contours (line + circular arc primitives), guaranteeing WYSIWYG parity.
4. **Disciplined Tailwind Usage:** Feature views compose reusable primitives in `src/ui/primitives/` (`Button`, `SplitButton`, `NumberInput`, `Checkbox`, `Select`, `Popover`, `Modal`, `Tooltip`, `Tabs`, `PanelSection`, `ColorSwatch`) styled through centralized `@theme` tokens in `src/ui/styles/theme.css`—avoiding repeated ad-hoc utility strings.

---

## 3. Directory Structure

```text
kb-planner/
├── ai-context/
│   ├── project-context.md          # Overview of the project for quick understanding of the context of the project.
│   ├── brainstorming.md
│   ├── brainstorming.archive.md
│   └── architecture.md
├── public/
│   └── fonts/                      # Static/bundled legend fonts (incl. instanced Google Sans Flex ROND=100)
├── src/
│   ├── main.tsx                    # App bootstrap (mount via @solidjs/web)
│   ├── model/
│   │   ├── schema.ts               # Authoritative types (Document, GroupNode, KeyNode, Settings, etc.)
│   │   ├── defaults.ts             # Default root values, presets (pitch, inset, special keys)
│   │   ├── serialize.ts            # JSON export/import + strict tool/schemaVersion validation
│   │   └── resolve.ts              # Inheritance resolution (group -> subgroup -> key)
│   ├── engine/
│   │   ├── decimal.ts              # Decimal.js config (precision, rounding) + helpers
│   │   ├── transforms.ts           # Rigid U->mm transforms, nested group matrices, inverse projections
│   │   ├── geometry.ts             # Base+secondary orthogonal union, X/Y inset, outer/inner arc fillets, keytop
│   │   ├── operations.ts           # Pure doc ops: group, ungroup, reparent, mirror H/V, nudge, duplicate
│   │   ├── collision.ts            # AABB broadphase + convex OBB SAT & exact mm clearance/overlap
│   │   └── hitTest.ts              # Point click & CAD marquee (L->R enclosed, R->L crossing) hit-testing
│   ├── commands/
│   │   ├── history.ts              # Undo/redo stack + action coalescing (nudges, sliders)
│   │   └── persistence.ts          # Debounced localStorage autosave + editor prefs storage
│   ├── importers/
│   │   └── kle.ts                  # KLE JSON -> Keyboard Planner document (grouped by rx/ry/r)
│   ├── fonts/
│   │   ├── registry.ts             # Curated font list, lazy font loader, opentype.js font cache
│   │   └── unicodeGlyphs.ts        # Common keyboard Unicode symbols catalog for picker
│   ├── render/
│   │   ├── types.ts                # Shared PathSegment (line/arc), ResolvedKey, ViewportState
│   │   ├── canvas2d.ts             # Interactive Canvas 2D renderer (keys, shading, homing, legends, overlays)
│   │   ├── exportRaster.ts         # Offscreen Canvas 2D -> PNG/JPG/WebP + lazy @jsquash/avif
│   │   ├── exportSvg.ts            # Exact vector SVG exporter (path-outlined default + <text> toggle)
│   │   └── exportPdf.ts            # True-scale 1:1 tiled PDF (pdf-lib) + direct print HTML/SVG fallback
│   ├── state/
│   │   ├── editorStore.ts          # Solid 2.0 store: document, selection, isolationPath, camera, tool mode
│   │   ├── derivedScene.ts         # Solid 2.0 memo: ResolvedScene + CollisionReport
│   │   └── shortcuts.ts            # Cross-platform Cmd/Ctrl hotkey dispatcher
│   └── ui/
│       ├── styles/
│       │   └── theme.css           # Tailwind v4 @import + @theme design tokens (selection cyan, warning red/orange)
│       ├── primitives/             # Shared, consistent UI building blocks
│       │   ├── Button.tsx
│       │   ├── SplitButton.tsx
│       │   ├── NumberInput.tsx     # Supports Decimal text, "Mixed" placeholder, "Inherited" badge + revert
│       │   ├── Checkbox.tsx
│       │   ├── Select.tsx
│       │   ├── Popover.tsx
│       │   ├── Modal.tsx
│       │   ├── Tooltip.tsx
│       │   ├── Tabs.tsx
│       │   ├── ColorPicker.tsx
│       │   └── UnicodeGlyphPicker.tsx
│       ├── layout/
│       │   ├── AppShell.tsx        # Top global tabs (Editor / Print & Export)
│       │   ├── Toolbar.tsx         # Add key/special, group ops, mirror, undo/redo, import/export, popups
│       │   ├── CanvasViewport.tsx  # Canvas host, wheel/pan/marquee events, breadcrumbs, zoom/clearance HUD
│       │   ├── LayerTree.tsx       # Affinity-style tree: subgroups first, lock toggle, DnD reparenting
│       │   └── DetailsPane.tsx     # Bottom 3-tab inspector (Physical, Cosmetic, Manufacturing)
│       └── modals/
│           ├── SpecialKeyModal.tsx
│           ├── PitchConversionModal.tsx
│           ├── DeleteGroupModal.tsx
│           ├── EmptyGroupModal.tsx
│           └── PrintExportView.tsx # Print / Image Export global tab UI
└── tests/
    ├── transforms.test.ts
    ├── geometry.test.ts
    ├── operations.test.ts
    ├── collision.test.ts
    ├── serialize.test.ts
    └── kle.test.ts
```

---

## 4. Authoritative Data Model & JSON Schema (`v1`)

### Root Document Envelope
```ts
export type DecimalStr = string; // Full-precision base-10 decimal string (e.g. "19.05", "0.475")
export type NodeId = string;     // Stable UUID / nanoid

export interface KeyboardDocument {
  tool: "ai03-kb-planner";
  schemaVersion: 1;
  name: string;
  rootGroupId: NodeId;
  nodes: Record<NodeId, GroupNode | KeyNode>; // Normalized map for O(1) lookup & clean tree ops
}
```
> **Why a normalized `nodes` map with `parentId` + `childIds`?**
> Compared to deeply nested recursive JSON objects, a normalized map makes O(1) selection lookup, ancestor/inheritance walks, drag-reparenting, lock checking, and fine-grained Solid 2.0 store updates dramatically simpler and cleaner while remaining trivial to read and serialize.

### Geometry, Keytop & Cosmetic Value Types
```ts
export type KeytopShading = "flat" | "spherical" | "cylindrical";
export type HomingType = "none" | "bar" | "dot" | "scoop";
export type SecondaryMode = "keytop" | "stepped";
export type LegendFontId = "google-sans-flex" | "inter" | "outfit" | "line-seed-jp" | "noto-sans";
export type SwitchType =
  | "Cherry MX"
  | "Kailh Choc V1 (CPG13500)"
  | "Kailh Choc V2 (CPG135301)"
  | "Gateron Low Profile 2.0"
  | "Gateron Low Profile 3.0"
  | "Alps SKCM/L";

export type LegendPosition =
  | "top-left" | "top-center" | "top-right"
  | "center-left" | "center-center" | "center-right"
  | "bottom-left" | "bottom-center" | "bottom-right"
  | "front-left" | "front-center" | "front-right";

export interface GridGeometry {
  pitchX: DecimalStr;              // mm, default "19.05"
  pitchY: DecimalStr;              // mm, default "19.05"
  insetX: DecimalStr;              // mm, default "0.475"
  insetY: DecimalStr;              // mm, default "0.475"
  insetYLinked: boolean;           // default true
  outerCornerRadius: DecimalStr;   // mm, default "0.5"
  innerCornerRadius: DecimalStr;   // mm, default "0.5"
  innerRadiusLinked: boolean;      // default true
}

export interface KeytopSettings {
  sideInset: DecimalStr;           // mm from keycap outer bounds (left & right), e.g. "2.2"
  topInset: DecimalStr;            // mm from keycap top edge, e.g. "1.6"
  bottomInset: DecimalStr;         // mm from keycap bottom edge (wider for front legends), e.g. "3.2"
  shading: KeytopShading;          // default "flat"
}

export interface LegendStyle {
  fontSize?: DecimalStr;           // pt / mm-scaled relative font size
  color?: string;                  // hex color
}

export interface LegendSlot {
  text: string;
  fontSize?: DecimalStr;           // override
  color?: string;                  // override
}

export interface SecondaryElement {
  mode: SecondaryMode;             // "keytop" | "stepped"
  width: DecimalStr;               // U
  height: DecimalStr;              // U
  offsetX: DecimalStr;             // U, relative to base upper-left
  offsetY: DecimalStr;             // U, relative to base upper-left
}
```

### `GroupNode` and `KeyNode`
Inheritable fields are stored as optional (`T | undefined`) on non-root groups and keys. When `undefined`, `resolve.ts` walks upward through `parentId` to the root group (which always defines complete concrete defaults), returning both `{ value, inheritedFrom: NodeId | null }` so the UI can show **"Inherited"** indicators and a **"Revert"** button.

```ts
export interface GroupNode {
  type: "group";
  id: NodeId;
  parentId: NodeId | null;         // null only for rootGroupId
  name: string;
  locked: boolean;
  childIds: NodeId[];              // Mixed group & key IDs (LayerTree displays subgroups first)

  // Physical (ignored/zeroed on root)
  parentOriginX: DecimalStr;       // Parent U
  parentOriginY: DecimalStr;       // Parent U
  rotationOriginX: DecimalStr;     // Local U (moves with parentOrigin)
  rotationOriginY: DecimalStr;     // Local U
  rotationAngle: DecimalStr;       // Degrees clockwise (screen Y-down)
  ignoreCollisions: boolean;

  // Inheritable Grid & Keycap Geometry (required on root, optional overrides on subgroups)
  geometry?: Partial<GridGeometry>;

  // Cosmetic
  opacity: DecimalStr;             // 0..1, multiplies downward
  keycapColor?: string;
  legendFont?: LegendFontId;
  defaultLegendStyle?: LegendStyle;
  positionLegendStyles?: Partial<Record<LegendPosition, LegendStyle>>;
  keytop?: Partial<KeytopSettings>;

  // Manufacturing
  ignoreForManufacturing: boolean; // Non-root only; if true, children cannot override to false
  switchType?: SwitchType;
}

export interface KeyNode {
  type: "key";
  id: NodeId;
  parentId: NodeId;
  locked: boolean;

  // Physical
  x: DecimalStr;                   // Local U (base upper-left)
  y: DecimalStr;                   // Local U (base upper-left)
  width: DecimalStr;               // Local U (base width)
  height: DecimalStr;              // Local U (base height)
  rotation: DecimalStr;            // Degrees clockwise, always pivoted at base center
  secondary?: SecondaryElement;    // Optional single secondary element
  ignoreCollisions: boolean;

  // Cosmetic (optional fields inherit from ancestor group)
  keycapColor?: string;
  opacity: DecimalStr;             // 0..1, multiplies with ancestor group opacities
  legendFont?: LegendFontId;
  defaultLegendStyle?: LegendStyle;
  legends: Partial<Record<LegendPosition, LegendSlot>>;
  keytop?: Partial<KeytopSettings>;
  homing: HomingType;              // default "none"

  // Manufacturing
  ignoreForManufacturing: boolean;
  switchType?: SwitchType;
}
```

### Editor Preferences (`localStorage`, separate from Document JSON)
- `nudgeStepU` (default `"0.25"`), `fineNudgeStepU` (default `"0.05"`)
- `collisionMode` (`"unit" | "keycap" | "none"`, default `"unit"`)
- `keycapMinClearanceMm` (default `"0.35"`)
- `confirmDeleteGroup` (`boolean`, default `true`)
- `emptyGroupBehavior` (`"ask" | "keep" | "delete"`, default `"ask"`)
- `activeDetailsTab` (`"physical" | "cosmetic" | "manufacturing"`, default `"physical"`)

---

## 5. Precision Math, Transforms & Geometry Engine

### 5.1 `decimal.js` Configuration
- Configure `Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_EVEN })` so chained trig transforms (`sin`/`cos`) and cross-pitch divisions maintain full precision well beyond float64 and never accumulate drift.
- Serialize numbers with full precision (`Decimal.toString()`) in the JSON document; format cleanly for UI display only (e.g., showing up to 4–6 trimmed decimals in inputs while revealing full value on focus/edit).

### 5.2 Rigid Transform Pipeline (Non-Square Pitch Safe)
All physical geometry is evaluated in **millimeters (mm)** before rotation so keys never shear when rotated on non-square pitches (`pitchX ≠ pitchY`):

1. **Key local `U` → Key local `mm`** (using resolved group `(pitchX, pitchY)`):
   - Base rectangle in local `mm`: `[x*px, y*py]` to `[(x+w)*px, (y+h)*py]`.
   - Base center (switch/stem center & key rotation pivot):
     `C_base = ((x + w/2) * px, (y + h/2) * py)`.
   - Secondary rectangle (if present) in local `mm`:
     `[(x + ox)*px, (y + oy)*py]` to `[(x + ox + sw)*px, (y + oy + sh)*py]`.
2. **Apply key rotation** `R(key.rotation)` around `C_base` in `mm`.
3. **Walk up group hierarchy** from immediate parent to root:
   - For each non-root group `G` with its own resolved pitch `(gpx, gpy)` and parent's resolved pitch `(ppx, ppy)`:
     - `rotOrigin_mm = (G.rotationOriginX * gpx, G.rotationOriginY * gpy)`
     - `parentOrigin_mm = (G.parentOriginX * ppx, G.parentOriginY * ppy)`
     - Rigid 2D transform `T_G(p_mm)`:
       `p_parent_mm = R(G.rotationAngle) * (p_mm - rotOrigin_mm) + rotOrigin_mm + parentOrigin_mm`
   - Because every `T_G` is an exact Euclidean isometry (translation + rotation in `mm`), key dimensions stay physically invariant across any nesting depth or mixed pitch!

### 5.3 Inverse Transforms (Group, Ungroup, Reparent, Mirror)
- **Group (`Ctrl/Cmd + G`)**:
  - Compute the selection's axis-aligned bounding box in the current parent's local `U` (using key base/secondary bounds or child group bounds).
  - Create new subgroup with `parentOrigin = (minX, minY)` and `rotationOrigin = (0, 0)` (top-left, avoiding mid-U fractions), `rotationAngle = 0`.
  - Subtract `(minX, minY)` from each selected child's position/`parentOrigin` (exact `Decimal` subtraction, zero visual shift).
- **Ungroup (`Ctrl/Cmd + Shift + G`) & Drag-Reparenting**:
  - Check if source group's effective `(pitchX, pitchY)` differs from target group's effective `(pitchX, pitchY)`.
  - If differing: pause and show **`PitchConversionModal`** warning that key dimensions and positions will be converted to equivalent `U` in the target pitch (confirm or cancel).
  - For each moved key: compute its world `mm` base center `C_world` and cumulative world angle `θ_world`; project `C_world` through the inverse of target group's world transform `T_target^-1` to get `C_target_mm`, convert to target `U` via `(C_target_mm.x / tpx, C_target_mm.y / tpy)`, scale `width/height/secondary` by `(srcPitch / targetPitch)` if pitches differed, compute new top-left `(x, y)` from center, and set `rotation = θ_world - θ_target_world`.
- **Mirror Horizontal / Vertical**:
  - Compute selection bounding box center `(cx, cy)` in the active group's local `mm`.
  - Reflect each key's base center across `cx` (or `cy`), negate its `rotation`, and mirror `secondary.offsetX` (or `offsetY`) relative to the base (`newOffsetX = baseWidth - secondaryWidth - oldOffsetX`). For subgroups, reflect their transformed bounds/children cleanly and negate `rotationAngle`.

### 5.4 Contour Builder (Union → Inset → Outer/Inner Fillets → Keytop)
Given a key's local-`mm` base rect `B` and optional secondary rect `S`:
1. **Orthogonal Boolean Union (`B ∪ S`)**:
   - Since `B` and `S` are axis-aligned rectangles in the key's pre-rotation local `mm` frame, exact union is computed analytically via coordinate compression (at most 4 X-cuts × 4 Y-cuts = 9 grid cells) and boundary edge tracing into a simple closed CCW orthogonal polygon (or 2 polygons if intentionally disjoint, handled gracefully).
   - Correctly handles all standard shapes: pure rectangles, L-shapes (ISO Enter, Big-Ass Enter), T/cross shapes, and containment (Stepped Caps Lock where `S` encloses `B`, Center-Stepped 1.5U).
2. **Inward Keycap Inset (`insetX`, `insetY`)**:
   - Offset every vertical edge inward by `insetX` and every horizontal edge inward by `insetY`.
   - Clamp `insetX` and `insetY` against half the minimum positive wall thickness of the polygon so extreme insets degrade cleanly without inverting geometry.
3. **Outer & Inner Corner Fillets**:
   - At each polygon vertex `(prev → curr → next)`, determine corner convexity via the 2D cross product `(curr - prev) × (next - curr)`.
   - Convex vertex → use `outerCornerRadius`; concave vertex → use `innerCornerRadius` (equals `outerCornerRadius` when linked).
   - Clamp each vertex radius `r <= 0.5 * min(|e_in|, |e_out|)` and emit exact `LineSegment` + `ArcSegment` primitives.
4. **Keytop Surface Contour**:
   - Source polygon = `B ∪ S` if `secondary.mode === "keytop"`, otherwise **`B` only** (for `stepped` or single-rect keys).
   - Compute keytop inset from the keycap contour using `sideInset` (left/right), `topInset` (top), and `bottomInset` (bottom), clamped safely on small keys, with proportional corner filleting.

---

## 6. Collision & Clearance Engine (`src/engine/collision.ts`)

1. **Convex Decomposition:** Each key (unless `ignoreCollisions` is true on the key or any ancestor group) produces 1 or 2 world-space oriented bounding boxes (OBBs) in `mm`:
   - In `unit` mode: OBBs of the base (and secondary) unit bounds.
   - In `keycap` mode: OBBs representing the inset keycap footprint (for L-shapes, 2 OBBs covering the unioned inset footprint).
2. **Broadphase:** Compute world AABB for each key expanded by `threshold / 2` (where `threshold = 0` in `unit` mode, `keycapMinClearanceMm` in `keycap` mode) and test overlapping AABB pairs.
3. **Narrowphase (exact `mm` distance / overlap):**
   - Run 2D Separating Axis Theorem (SAT) between OBB pairs:
     - If overlapping with penetration depth `> 1e-4 mm` (ignoring flush edge touches): flag **Collision** with negative clearance (`-penetrationMm`) and compute the exact intersection polygon for red/orange overlay highlighting.
     - If separated (in `keycap` mode with `minClearanceMm > 0`): compute exact minimum Euclidean distance between the two OBBs (minimum vertex-to-edge distance across both polygons) and the closest witness points `(pA, pB)`. If `distance < keycapMinClearanceMm - 1e-4`, flag **Clearance Warning** with exact `distance` in `mm`.
4. **Interactive Measurement Readout:**
   - Hovering a flagged pair (or selecting any 2 keys) computes and displays the exact clearance or overlap in `mm` (e.g., `Clearance: 0.22 mm` or `Overlap: 0.45 mm`) along with a subtle caliper line between `(pA, pB)`.

---

## 7. Unified Render, Export & Print Pipelines

### 7.1 Interactive Canvas 2D (`src/render/canvas2d.ts`)
- DPR-scaled (`window.devicePixelRatio`) with camera transform `(panX, panY, zoomPxPerMm)`.
- **Draw order:**
  1. Subtle background grid (aligned to active group's local `(pitchX, pitchY)` and rotated frame).
  2. Keys outside current isolation group (rendered at dimmed alpha).
  3. Keys inside active group:
     - Unit bounding box (subtle hairline; **blue/cyan** when selected).
     - Keycap outer skirt (filled with shaded skirt tone + rounded `Path2D` from `LineSegment`/`ArcSegment`).
     - Keytop surface (`flat` fill, `spherical` radial gradient, or `cylindrical` horizontal linear gradient clipped to keytop path).
     - Homing indicator (`bar` subtle raised pill near bottom of keytop, `dot` centered dot, `scoop` deeper radial inner shadow).
     - 12-position legends (top/center/bottom clipped inside keytop; front legends positioned in the bottom skirt bevel with vertical auto-fit if bevel is tight).
  4. Isolation group overlay (dotted bounding box around active group + corner group name pill & "Leave group" control).
  5. Collision / clearance overlay (red/orange outlines, translucent overlap fill, witness caliper line + `mm` badge).
  6. CAD Marquee selection box (solid blue border for L→R enclosed, dashed cyan border for R→L crossing).

### 7.2 Raster Image Export (`src/render/exportRaster.ts`)
- Renders the target group (or root) onto an offscreen Canvas 2D using the exact `canvas2d.ts` key renderer (with unit bounds & UI overlays suppressed).
- Supports configurable **scale** (`1x`, `2x`, `4x`, or custom output pixel width) and **transparent background** toggle (for PNG/WebP/AVIF; solid background for JPG).
- Encoding:
  - PNG / JPG / WebP: `canvas.toBlob(mime, quality)`.
  - **AVIF**: Lazy-loads `@jsquash/avif` (`const { encode } = await import('@jsquash/avif')`) on first AVIF export, passing `ImageData` for consistent cross-browser output.

### 7.3 SVG Export (`src/render/exportSvg.ts`)
- Emits `viewBox` in exact `mm` units (`width="...mm" height="...mm"`).
- Emits keycap outer skirt, keytop, shading `<defs>` gradients, and homing indicators directly from the shared `LineSegment`/`ArcSegment` path builder (`M`, `L`, `A`, `Z`).
- **Legends toggle:**
  - **Vector paths (default):** Uses `opentype.js` with the loaded font binary to convert each legend string into exact `<path d="..."/>` outlines (zero missing-font issues in Illustrator/Inkscape/Figma).
  - **Editable `<text>`:** Emits positioned `<text>` elements with `font-family`, `font-size`, and `fill`.
- Supports transparent vs. solid background toggle.

### 7.4 True-Scale 1:1 Print & PDF (`src/render/exportPdf.ts`)
- **Primary (Recommended) — True-Scale Vector PDF (`pdf-lib`)**:
  - Converts exact `mm` coordinates to PDF points (`1 mm = 72 / 25.4 pt`).
  - Page size presets: `A4 (210×297 mm)`, `Letter (215.9×279.4 mm)`, `A3 (297×420 mm)`, with portrait/landscape orientation (auto-picked to minimize tile count, overridable).
  - **Multi-page tiling:** Computes printable area (page minus safe margin, e.g., `10 mm`) with tile overlap (e.g., `10 mm`), drawing crisp corner crosshairs / alignment registration marks, tile coordinates (`Row 1, Col 2`), and subtle glue/cut guides.
  - **Calibration scale:** Draws a `100 mm` (and `50 mm` tick) ruler bar with verification note (*"Verify 100.0 mm with ruler — print at 100% / Actual Size"*) on the first tile.
  - **Style toggle:**
    - *Wireframe / Ink-saving*: Thin black outlines for unit bounds & keycap contours + switch/stem center crosshairs (`+`) + optional minimal legends.
    - *Full cosmetic colors*: Keycap colors, keytop fills, and legends.
- **Secondary (Not Recommended) — Direct Browser Print**:
  - Renders the same tiled SVG sheets into a dedicated `@media print` container, prefixed by an explicit warning callout about browser print margins and "Fit to Page" scaling drift.

---

## 8. Font Pipeline (`src/fonts/`)

Curated open-source font families (inheritable from group):
1. **`Google Sans Flex` (max roundness `ROND=100`)** — *Default*
2. **`Inter`**
3. **`Outfit`**
4. **`LINE Seed JP`** (Latin + Japanese)
5. **`Noto Sans` + `Noto Sans Symbols 2`** (Option & universal fallback for international scripts and keyboard Unicode symbols like `⌘`, `⌥`, `⇧`, `⌫`, `↵`, `⇥`, media icons)

### Crucial Technical Detail for `Google Sans Flex (ROND=100)`
Because Canvas 2D `ctx.font`, `opentype.js`, and `pdf-lib` do not reliably apply CSS variable-font axis overrides (`font-variation-settings: 'ROND' 100`), we will **pre-instance a static `GoogleSansFlex-Rounded.ttf` / `.woff2` at `ROND=100`** (using `fonttools varLib.instancer` once as a checked-in/bundled asset) and load it via `FontFace` + `ArrayBuffer` for `opentype.js` / `pdf-lib`. This guarantees 100% identical rounded legends across Canvas 2D, SVG vector-path exports, and 1:1 PDFs.

- **Lazy loading:** Only the default font is loaded eagerly; other curated fonts (especially heavier CJK/Noto sets) load on demand when selected or encountered in an imported layout, with a reactive trigger to redraw the canvas once ready.

---

## 9. Solid.js 2.0 State & UI Strategy

### State Architecture (`src/state/`)
- **Document Store:** Managed via Solid 2.0 reactive store (`createStore`) holding `KeyboardDocument`, wrapped by `dispatchCommand(cmd)` which records undo/redo entries (`history.ts`) and triggers debounced `localStorage` persistence (`persistence.ts`).
- **Session State:** Selection set (`Set<NodeId>`), isolation path (`NodeId[]`, root → active subgroup), hover target, camera (`panX`, `panY`, `zoom`), active modal queue, and active Move mode (stretch goal).
- **Derived Scene Memo:** `createMemo` resolves inheritance, executes `decimal.js` → `Float64` geometry construction, and runs collision/clearance checks. The Canvas 2D host subscribes via a single `createEffect` + `requestAnimationFrame` coalescer so multiple state edits in one tick produce exactly one canvas redraw.

### Custom UI Primitives & Styling Rules (`src/ui/`)
- Define semantic design tokens in `src/ui/styles/theme.css` using Tailwind v4 `@theme`:
  - Surface tiers (`--color-canvas`, `--color-panel`, `--color-panel-elevated`, `--color-border`)
  - Accents (`--color-selection: #06b6d4` / cyan-blue, `--color-warning: #f97316`, `--color-collision: #ef4444`)
  - Text tiers (`--color-text`, `--color-text-muted`, `--color-inherited`)
- Build lightweight, keyboard-accessible primitives in `src/ui/primitives/` using native browser features where possible (`<dialog>` / portal modals, `popover` / floating positioning, ARIA attributes for tabs/tree) so we carry **zero heavy Solid 1.x component libraries**.
- `NumberInput` and other inspector controls natively support 3 states:
  - Concrete local value
  - **Inherited** (muted styling + subtle `Inherited` badge; editing creates a local override; overridden fields show a compact **Revert** icon button)
  - **Mixed** (multi-select with differing values shows `"Mixed"` placeholder; committing writes the new value to all selected targets)
  - **Disabled with Tooltip** (for incompatible fields when keys + groups are selected simultaneously)

---

## 10. Phased Implementation Roadmap

### Phase 1 — Project Scaffold & Pure Precision Core
- Initialize Vite + Solid.js 2.0 (`solid-js`, `@solidjs/web`, `@solidjs/vite-plugin`) + TypeScript (strict) + Tailwind CSS v4 + Vitest.
- Implement `src/model/` (schema, defaults, strict JSON serialization/validation, inheritance resolver).
- Implement `src/engine/` (`decimal.js` rigid transforms, base+secondary orthogonal union, X/Y inset, outer/inner fillets, keytop insets, inverse transforms for group/ungroup/reparent/mirror, collision/clearance `mm` math, hit-testing).
- Write comprehensive Vitest suites covering non-square pitch rotations, L-shapes, stepped keys, cross-pitch conversions, and clearance accuracy.

### Phase 2 — Interactive Canvas, State & Core Editing
- Wire `editorStore.ts`, `history.ts` (undo/redo with `Cmd/Ctrl+Z`, `Y`, `Shift+Z`), `persistence.ts` (`localStorage` autosave), and cross-platform hotkeys.
- Build `CanvasViewport.tsx` + `canvas2d.ts` (pan/zoom, blue/cyan selection, CAD L→R / R→L marquee, isolation dimming + dotted bounds + breadcrumbs, red/orange collision & `mm` clearance overlay, shading, homing indicators, 12-position legends).
- Build `src/ui/primitives/` and the editor chrome (`AppShell`, `Toolbar`, `LayerTree` with lock & drag-reparenting, 3-tab `DetailsPane` with inherited/revert/mixed/tooltip rules, and confirmation modals).

### Phase 3 — Fonts, Legends, Special Keys & KLE Import
- Bundle/integrate curated fonts (including pre-instanced static `Google Sans Flex ROND=100` + lazy CJK/Noto fallback) and `UnicodeGlyphPicker`.
- Implement `SpecialKeyModal` presets (ISO Enter, Big-Ass Enter, Stepped Caps Lock, Center-Stepped 1.5U).
- Implement `src/importers/kle.ts` via `@ijprest/kle-serial` (grouping by `(rx, ry, r)`) and Import split-dropdown UI.

### Phase 4 — Print (1:1 PDF) & Image Export Tab
- Build `PrintExportView.tsx` (group target selector, live preview).
- Implement `exportRaster.ts` (PNG, JPG, WebP, lazy-loaded WASM `@jsquash/avif`, scale & transparency controls).
- Implement `exportSvg.ts` (exact vector paths + `opentype.js` legend outlining default & `<text>` toggle).
- Implement `exportPdf.ts` (true-scale 1:1 vector PDF with A4/Letter/A3 tiling, registration marks, `100 mm` calibration bar, wireframe/color toggle, plus warned direct-print option).

### Phase 5 — Polish & Stretch Goal
- End-to-end QA across Chrome, Firefox, and Safari (including real ruler verification on exported 1:1 PDFs).
- Implement Stretch Goal: **`M` Move Mode** (auto-anchor nearest corner/center delta move with snap reticle, global/group grid & key corner/edge/center snap filters, `Shift` free-form override, `Esc` cancel).
