# Mechanical Keyboard Plate Generator — Implementation Plan

> Built from [brainstorming.md](./brainstorming.md) and review decisions, referencing prior art in `../yet-another-keyboard-builder`.

---

## 1. Goals & Architectural Summary

Add a built-in **Plate Generator** workspace to **Keyboard Planner** (`kb-planner`) that turns the authoritative `decimal.js` keyboard document into CAD-ready 2D **DXF** and **SVG** plate files—with live interactive preview, per-switch/stabilizer cutout styles, per-key quirks, kerf compensation, concave/convex corner fillets, and optional cutout merging.

### Core Design Invariants
1. **Pipeline Order (Unfilleted → Combined → Kerfed → Filleted):**
   Cutout generators emit simple, nominal, unfilleted closed polygons. Combining overlapping cutouts and applying kerf operate on straight-edged polygons (via lazy-loaded `clipper2-ts` with exact integer scaling), and analytical circular-arc fillets (`LINE` + `ARC`) are applied once at the very end—eliminating sharp intersection corners and keeping hand-authored generators trivial to write.
2. **Coordinate System & Origin Synchronization:**
   - Internal generator and plate coordinates stay **Y-down in `mm`** (`+X` right, `+Y` down, clockwise-positive angles), synchronized with `kb-planner`, SVG, and future KiCad outputs.
   - **Only the DXF exporter** flips Y (`(x, y) → (x, -y)`) and arc winding to match Y-up CAD convention while preserving the exact `(0, 0)` layout origin.
3. **Uncombined, Sharp, Un-Kerfed Reference Outer Bounds:**
   - Combining merges **switch and stabilizer cutouts only**. The outer plate outline remains a separate, deterministic geometry layer (`OUTLINE` in DXF, `#outline` in SVG) with **sharp corners (`0 mm` fillet) and no kerf applied**, acting as a reliable CAD reference for post-processing. Overhanging cutouts are preserved losslessly and flagged with a non-blocking preview warning.
4. **Bundle Budget & License Hygiene:**
   - `clipper2-ts` (BSL-1.0, zero runtime deps) and the Plate Generator workspace/exporters are lazy-loaded so the main layout editor bundle stays ~105 kB gzipped.
   - Update [thirdPartyLicenses.ts](../../src/data/thirdPartyLicenses.ts), [kbplan-json-format.md](../../docs/kbplan-json-format.md), and [project-context.md](../project-context.md).

---

## 2. Data Model, Schema & Inheritance Changes

All new fields on `GroupNode` and `KeyNode` are **optional** so `schemaVersion: 1` remains 100% backward compatible with existing `.kbplan.json` files and built-in presets.

### 2.1 New Fields (`src/model/schema.ts`)

```ts
export type SwitchCutoutStyleId =
  | "mx-14"
  | "choc-v1-13.8"
  | "choc-v1-14"
  | "choc-v2-14"
  | "glp2-14"
  | "glp3-14"
  | "alps-skcm";

export type StabilizerTypeId =
  | "none"
  | "mx-basic"
  | "mx-small"
  | "mx-spec"
  | "alps-aek"
  | "alps-at101";

export type SwitchQuirkId = "mx-6u-offcenter";
```

| Field | On `GroupNode` | On `KeyNode` | Type | Default / Inheritance |
| --- | --- | --- | --- | --- |
| `switchType` *(existing)* | Optional (emitted on root) | Optional | `SwitchType` | Nearest ancestor (`"Cherry MX"`) |
| `switchCutoutStyle` | Optional | Optional | `SwitchCutoutStyleId` | Nearest ancestor valid for resolved `switchType`, else `switchType` default |
| `stabilizerType` | Optional | Optional | `StabilizerTypeId` | Nearest ancestor valid for resolved `switchType`, else `switchType` default |
| `stabilizerRotation` | Optional | Optional | `DecimalStr` (`°` CW) | Nearest ancestor (`"0"`) |
| `disableAutoOrient` | — *(key-only)* | Optional | `boolean` | `false` |
| `switchQuirks` | — *(key-only)* | Optional | `SwitchQuirkId[]` | `[]` (sorted & deduplicated on write) |

*(Note: Independent per-switch rotation `_rc` is intentionally omitted because `kb-planner` supports arbitrary key rotation natively.)*

### 2.2 Inheritance & Resolution (`src/model/resolve.ts`)
- Extend `ResolvedKeyAttributes` with:
  - `switchCutoutStyle: InheritedValue<SwitchCutoutStyleId>`
  - `stabilizerType: InheritedValue<StabilizerTypeId>`
  - `stabilizerRotation: InheritedValue<DecimalStr>`
- **Compatibility guard:** When walking the ancestor chain for `switchCutoutStyle` and `stabilizerType`, skip any ancestor value that is incompatible with the node's resolved `switchType`. If no compatible value exists in the chain, return the canonical default for that `switchType` with `inheritedFrom: null`.
- Also add a reusable `resolveGroupManufacturing(doc, groupId)` helper so `DetailsPane` can resolve group-level manufacturing inheritance cleanly without duplicating chain walks.

### 2.3 Serialization, Operations & KLE Import
- **`src/model/serialize.ts`:**
  - Validate `switchCutoutStyle`, `stabilizerType`, `stabilizerRotation` (valid `DecimalStr`), `disableAutoOrient` (boolean), and `switchQuirks` (array of valid `SwitchQuirkId`, deduplicated & sorted on load).
  - Copy all new fields in `cleanNodes`.
- **`src/engine/operations.ts`:**
  - `ungroupGroup` (`propagateGroupModifiersToChild`): propagate `switchCutoutStyle`, `stabilizerType`, and `stabilizerRotation` (respecting `switchType` compatibility so ungrouping never leaves an incompatible cutout/stabilizer style).
  - `mirrorNodes`: reflect `stabilizerRotation` across the mirror axis (H-mirror: `angle → normalize(-angle)` so `90° ↔ 270°` and `0°/180°` stay fixed; V-mirror: `angle → normalize(180 - angle)` so `0° ↔ 180°` and `90°/270°` stay fixed).
  - Verify `duplicateNodes`, `copySelected`/`pasteClipboard`, and `flattenDocument` clone `switchQuirks` cleanly.
- **`src/importers/kle.ts`:**
  - Parse legacy `kbplate` KLE flags on key decorators:
    - `_rs` → `key.stabilizerRotation` (normalized `DecimalStr`)
    - `_so: true` → `key.disableAutoOrient = true`
    - `_ss: true` → `key.switchQuirks = ["mx-6u-offcenter"]`
    - `_rc` (non-zero) → record count in import `stats.ignoredSwitchRotationCount` so the UI displays a non-blocking toast informing the user that `_rc` flags were skipped and keys can be rotated directly.
- **Preferences (`src/model/schema.ts`, `src/model/defaults.ts`, `src/commands/persistence.ts`):**
  - Persist plate generator manufacturing settings under `EditorPreferences.plateGen`:
    - `outlineMode`: `"bounding-box" | "tight" | "none"` (default `"bounding-box"`)
    - `outlinePaddingMm`: `DecimalStr` (default `"0"`)
    - `concaveFilletMm`: `DecimalStr` (default `"0.5"`)
    - `convexFilletMm`: `DecimalStr` (default `"0.25"`)
    - `kerfMm`: `DecimalStr` (default `"0"`)
    - `combineCutouts`: `boolean` (default `false`)
    - `useLocalGroupOrientation`: `boolean` (default `true`)
    - `showKeyOverlay`: `boolean` (default `true`)
    - `showStabDirection`: `boolean` (default `true`)

---

## 3. Declarative Cutout Catalog & Human-Writable Generators

Create `src/plate/` as a pure, framework-agnostic TypeScript module (zero UI imports, mirroring `src/engine/`).

### 3.1 Reusable Geometry Primitives (`src/plate/primitives.ts`)
All cutout generators work in **key-local Y-down `mm`** centered at `(0, 0)` (the key's base element center / stem center), where `+X` is right and `+Y` is south (down):

- `type Poly2D = Point2D[]` (closed polygon vertices, clockwise in Y-down)
- `rectCutout(widthMm, heightMm, offsetX = 0, offsetY = 0): Poly2D` — exact `PrecDecimal` construction converted to `Point2D[]`
- `polygonCutout(points: readonly (readonly [string | number, string | number])[]): Poly2D`
- `translatePolys(polys, dx, dy)`, `rotatePolys(polys, degCw)`, `mirrorPolysX(polys)`, `mirrorPolysY(polys)`
- `createRectSwitchGenerator(config)`:
  ```ts
  export function createRectSwitchGenerator(config: {
    widthMm: DecimalStr;
    heightMm: DecimalStr;
    offsetXMm?: DecimalStr;
    offsetYMm?: DecimalStr;
    applyQuirks?: (ctx: CutoutGeneratorContext) => {
      widthMm?: DecimalStr;
      heightMm?: DecimalStr;
      offsetXMm?: DecimalStr;
      offsetYMm?: DecimalStr;
    } | void;
  }): CutoutGenerator
  ```
  Automatically handles `ctx.autoOriented` (rotating by `+90°` CW when `ctx.autoOriented` is true) so adding a new rectangular switch cutout is a 1–5 line declaration.

### 3.2 Generator Context & Interface (`src/plate/types.ts`)
```ts
export interface CutoutGeneratorContext {
  widthU: PrecDecimalValue;
  heightU: PrecDecimalValue;
  /** Effective horizontal span in U after auto-orient (heightU when autoOriented, else widthU). */
  effectiveWidthU: PrecDecimalValue;
  /** Effective vertical span in U after auto-orient (widthU when autoOriented, else heightU). */
  effectiveHeightU: PrecDecimalValue;
  /** True when !disableAutoOrient && heightU > widthU (compared in unit space). */
  autoOriented: boolean;
  pitchXMm: PrecDecimalValue;
  pitchYMm: PrecDecimalValue;
  secondary?: SecondaryElement;
  quirks: ReadonlySet<SwitchQuirkId>;
}

export interface CutoutGenerator {
  /** Returns zero or more closed Y-down mm polygons centered on key base center (0, 0). */
  generate(ctx: CutoutGeneratorContext): Poly2D[];
}
```
Each generator receives `autoOriented` directly so it owns its own orientation and sizing logic (including vertical stabilizer spacing on `1×2U` / ISO Enter keys).

### 3.3 MVP Switch Cutout, Stabilizer & Quirk Catalog (`src/plate/catalog.ts`)

| `SwitchType` | Switch Cutout Styles (`id` → dimensions) | Default Cutout Style | Available Stabilizers | Default Stabilizer |
| --- | --- | --- | --- | --- |
| `Cherry MX` | `mx-14`: Standard (`14.0 × 14.0 mm`) | `mx-14` | `mx-basic` (Basic), `mx-small` (Tight Fit), `mx-spec` (Cherry Spec), `none` | `mx-basic` |
| `Kailh Choc V1 (CPG13500)` | `choc-v1-13.8`: Tight (`13.8 × 13.8 mm`)<br>`choc-v1-14`: Spec (`14.0 × 14.0 mm`) | **`choc-v1-13.8`** | `none` *(0 documented stabs in MVP)* | `none` |
| `Kailh Choc V2 (CPG135301)` | `choc-v2-14`: Standard (`14.0 × 14.0 mm`) | `choc-v2-14` | `none` | `none` |
| `Gateron Low Profile 2.0` | `glp2-14`: Standard (`14.0 × 14.0 mm`) | `glp2-14` | `none` | `none` |
| `Gateron Low Profile 3.0` | `glp3-14`: Standard (`14.0 × 14.0 mm`) | `glp3-14` | `none` | `none` |
| `Alps SKCM/L` | `alps-skcm`: Standard (`15.5 × 12.8 mm`) | `alps-skcm` | `alps-aek` (Alps AEK), `alps-at101` (Alps AT101), `none` | `alps-aek` |

#### Stabilizer Porting Notes (from `../yet-another-keyboard-builder`)
All dimensions ported in exact `PrecDecimal` with Y-up → Y-down negation (`y_down = -y_up`) so south-facing stabilizer wires sit at `+Y` (bottom of key):
- **`mx-basic`**: `7 × 15 mm` rects (`y ∈ [-6, +9]`) at standard MX spacing table (`>=8U: 66.675`, `>=7U: 57.15`, `>=6.25U: 50`, `>=6U: 47.625`, `>=4.5U: 35`, `>=4.25U: 30`, `>=3U: 19.05`, `>=2U: 11.938 mm`).
- **`mx-small`**: `6.75 × 14 mm` rects (`y ∈ [-6, +8]`) at the same MX spacing table.
- **`mx-spec`**: Cherry datasheet dumbbell contour assembled as a **single closed polygon** (joining left housing, top/bottom wire channel, and right housing cleanly—fixing the two open half-loops from old `StabilizerMXSpec.js`), with the `<3U` vs `>=3U` bar heights (`[-4.8768, +5.8166]` vs `[-2.3, +2.3]` in Y-down).
- **`alps-aek`**: `2.67 × 5.21 mm` rects (`y ∈ [+3.875, +9.085]`) at `>=6.5U: 45.3`, `>=6.25U: 41.86`, `>=2U: 14`, `>=1.75U: 12 mm`.
- **`alps-at101`**: Same rect size at `>=6.5U: 45.3`, `>=6.25U: 41.86`, `>=2.75U: 20.5`, `>=2U: 14`, `>=1.75U: 12 mm`.

#### MVP Switch Quirks (`src/plate/catalog.ts`)
Each quirk registers `{ id, title, description, applicableSwitchTypes, isApplicable(ctx), conflictsWith? }`:
- **`mx-6u-offcenter`**: *"Off-center 6U spacebar stem"* — Applies to `Cherry MX` keys where `6 <= effectiveWidthU < 6.25`. Shifts the **switch cutout** `+9.525 mm` (`+0.5U`) along the key's local X axis while keeping stabilizers symmetric at `±47.625 mm` (`±2.5U`) relative to the keycap center, preserving the key's position in `kb-planner`.

---

## 4. 2D Plate Generation Pipeline & Exporters

### 4.1 Pipeline Stages (`src/plate/builder.ts`)
Use **Plan A** (direct per-key generation; `< 1 ms` for 150 keys, zero cache-invalidation hazards):

1. **Collect Manufacturable Keys:**
   - Reuse `collectDescendantKeyIds(doc, targetGroupId)` and exclude any key with `effectiveIgnoreForManufacturing === true`.
   - If 0 manufacturable keys remain, return an empty `PlateBuildResult` cleanly (UI disables downloads and shows an empty state).
2. **Coordinate Frame Selection:**
   - Default: world `mm` (`getKeyToWorldTransform`).
   - If `targetGroupId !== doc.rootGroupId`, target group has non-zero cumulative rotation, and `useLocalGroupOrientation` is checked: pre-multiply every key transform by `invertTransform(getGroupToWorldTransform(doc, targetGroupId))` so the plate lies upright in the subgroup's local frame.
3. **Cutout Generation & Placement:**
   - For each key:
     - Compute `autoOriented = !key.disableAutoOrient && D(key.height).gt(D(key.width))`.
     - Generate switch polygons via resolved `switchCutoutStyle` generator; place at stem center with key's frame rotation.
     - Generate stabilizer polygons via resolved `stabilizerType` generator; place at stem center with `keyRotation + stabilizerRotation`.
4. **Boolean Union (`src/plate/boolean.ts`, lazy `clipper2-ts`):**
   - Scale coordinates by `SCALE = 1e5` (`0.00001 mm` exact precision, well within JS safe integer range for meter-wide boards).
   - If `combineCutouts === true`: run `Clipper.union` (`FillRule.NonZero`) returning a `PolyTree` separating **cutout holes** (depth 0) and any **nested floating islands** (depth 1). Record a warning diagnostic if floating islands occur.
   - If `combineCutouts === false`: keep polygons tagged as `"switch"` or `"stabilizer"`.
5. **Kerf Compensation (`src/plate/boolean.ts`):**
   - `halfKerf = kerfMm / 2` (`kerfMm` = total material removed by the laser beam).
   - When `halfKerf > 0`:
     - Inset hole polygons by `-halfKerf` (miter join, `miterLimit = 4`) via `ClipperOffset`.
     - Outset any nested floating islands by `+halfKerf`.
     - Record a warning diagnostic if any cutout collapses/disappears due to excessive kerf.
   - **Do NOT apply kerf to the outer reference outline.**
6. **Analytical Circular-Arc Filleting (`src/plate/fillet.ts`):**
   - Convert every cutout polygon into an exact `ContourPath` (`line` + `arc` segments) supporting arbitrary corner angles (not just 90°):
     - Classify each corner from the signed turn angle and contour role (`hole` vs. `island`):
       - **Plate-material Concave corner** (e.g., convex corner of a hole polygon, concave corner of an island) → `concaveFilletMm` (default `0.5 mm`).
       - **Plate-material Convex corner** (e.g., concave corner of a hole polygon such as `mx-spec` tabs or merged switch+stab peninsulas, convex corner of an island) → `convexFilletMm` (default `0.25 mm`).
     - Tangent pullback `d_i = r_i / tan(θ_i / 2)`.
     - **Pairwise edge-budget clamping:** For each edge `(i, i+1)` of length `L`, if `d_i + d_{i+1} > L - EPS`, proportionally scale down both adjacent corner radii on that edge so arcs never overlap or self-intersect; increment `clampedCornerCount` in diagnostics.
   - **Do NOT fillet the outer reference outline.**
7. **Deterministic Reference Outer Outline & Diagnostics:**
   - Compute deterministic unit-bound corners of all included keys in the active plate frame.
   - `outlineMode === "bounding-box"`: exact AABB of unit-bound corners expanded by `outlinePaddingMm` on all 4 sides, emitted as a sharp 4-segment `ContourPath`.
   - `outlineMode === "tight"`: union of included key unit-bound rectangles (via `clipper2-ts`, dilated/padded by `outlinePaddingMm` with miter join), emitted uncombined and sharp.
   - `outlineMode === "none"`: empty outline list.
   - **Overhang check:** Test every cutout's bounding box/vertices against the outer outline (when present) and record overhanging cutout IDs + warning diagnostic.

### 4.2 Exporters (`src/plate/exportDxf.ts`, `src/plate/exportSvg.ts`)
- **DXF Exporter (`exportPlateDxf`):**
  - Pure TypeScript AutoCAD R12/R2000 ASCII DXF serializer (`HEADER`, `TABLES`/`LAYER`, `ENTITIES`, `EOF`).
  - Header sets `$INSUNITS = 4` (Millimeters) and `$MEASUREMENT = 1` (Metric).
  - Layers:
    - `OUTLINE` (color 7 / white)
    - When uncombined: `SWITCHES` (color 1 / red) and `STABILIZERS` (color 5 / blue)
    - When combined: `CUTOUTS` (color 1 / red)
  - Geometry transform: map every point `(x, y) → (x, -y)` (synchronizing `(0, 0)` with `kb-planner`), emit `LINE` entities for line segments and `ARC` entities (with CCW `startAngle`/`endAngle` in `[0, 360)`) for arc segments.
- **SVG Exporter (`exportPlateSvg`):**
  - True 1:1 millimeter SVG (`width="<W>mm" height="<H>mm" viewBox="<minX> <minY> <W> <H>"`) in native Y-down coordinates reusing `contourToSvgPath` from [svgPath.ts](../../src/render/svgPath.ts).
  - Clean semantic groups (`<g id="outline">`, `<g id="switches">`, `<g id="stabilizers">` / `<g id="cutouts">`) with `fill="none"` and crisp CAD hairline strokes (`stroke-width="0.1"`).
- **Download Filenames:**
  - `${getExportBaseFilename(doc, targetGroupId)}-plate-YYYYMMDD-HHMMSS.{dxf,svg}` (no colons, safe on macOS/Windows/Linux).

---

## 5. UI & Workspace Changes

### 5.1 Editor Bottom Details Pane (`src/ui/layout/DetailsPane.tsx`)
1. **Default to Active Group when nothing is selected:**
   - When `editorStore.selectedIds().length === 0`, resolve `inspectedNodes` to `[doc.nodes[editorStore.activeGroupId()]]` (Root Group at top level; active isolated subgroup when inside isolation mode).
   - Keep `editorStore.selectedIds()` empty so `Delete`, arrow nudge, `Ctrl+D`, etc. remain safe no-ops.
   - Show a clear header indicator: e.g., `No selection — editing Keyboard (Root)` or `No selection — editing <GroupName> (Active Group)`.
   - Hide the `Locked` checkbox when inspecting the root group via fallback (matching current `!includesRoot()` logic).
2. **Expanded Manufacturing Options Tab:**
   - **Switch Type** (existing, inheritable)
   - **Switch Cutout Style** (inheritable `<Select>` filtered to styles valid for resolved `switchType`; if mixed `switchType` across multi-selection, disable with clear tooltip)
   - **Stabilizer Type** (inheritable `<Select>` filtered to stabilizers valid for resolved `switchType`, always including `None`; disabled with `"No stabilizers available for this switch type"` when only `None` exists)
   - **Stabilizer Rotation** (inheritable `<DecimalInput suffix="°" step="90">` with normalized angle commits)
   - **Disable Auto-Orient for Vertical Keys** (per-key `<Checkbox>`, `?` tooltip explaining `height > width` 90° auto-rotation; disabled with tooltip on group/mixed selection)
   - **Switch Quirks** (new portaled `<QuirksMultiSelect>` primitive in `src/ui/primitives/QuirksMultiSelect.tsx`):
     - Renders via `@solidjs/web` `<Portal>` with `position: fixed` (avoiding `DetailsPane` `overflow-auto` clipping).
     - Searchable input filtering by title, ID, and description.
     - Applicable quirks (matching current key's `switchType` and dimensions) listed first in normal styling; inapplicable quirks listed below in muted/greyed styling **but still toggleable**.
     - Each row displays title + muted description.
     - Shows selected quirk chips/count on the trigger button; disabled with tooltip on group or mixed key+group selection.
   - **Ignore for manufacturing outputs** (existing)
3. **`FieldWrapper.tsx` & `PhIcon.tsx`:**
   - Add optional `helpTooltip?: string` prop to [FieldWrapper.tsx](../../src/ui/primitives/FieldWrapper.tsx) rendering a compact `?` (`question`) icon with hover tooltip.
   - Add `"question"` and `"blueprint"` / `"grid-four"` (or `"sliders-horizontal"`) Phosphor icons to [PhIcon.tsx](../../src/ui/primitives/PhIcon.tsx) for the Plate Generator workspace entry and help icons.

### 5.2 Plate Generator Workspace (`src/ui/modals/PlateGenView.tsx`)
- Add `"plate-gen"` to `GlobalTab` in [editorStore.ts](../../src/state/editorStore.ts) and add **Plate Generator** to `WORKSPACE_TOOLS` in [AppShell.tsx](../../src/ui/layout/AppShell.tsx) (between `Key Layout Editor` and `Print`).
- Layout follows [PrintView.tsx](../../src/ui/modals/PrintView.tsx) and [ImageExportView.tsx](../../src/ui/modals/ImageExportView.tsx): left settings sidebar (`~320px`, scrollable) + right live interactive preview viewport.
- **Left Sidebar Controls:**
  1. **Target Group:** Hierarchical dropdown (`buildTargetGroupOptions(..., excludeIgnoredForManufacturing = true)`), plus key count summary (`N keys (M ignored)`).
  2. **Group Orientation:** Conditional checkbox `"Use group's local orientation"` shown whenever the selected non-root target group has non-zero cumulative rotation.
  3. **Plate Outline:** `Outline Mode` (`Bounding Rectangle`, `Tight Outline`, `None`) + `Outline Padding (mm)` (disabled when `None`).
  4. **Corner Fillets:**
     - `Concave Fillet (mm)` (default `0.5`, `?` tooltip: *"Inside corners of the plate material, such as switch cutout corners"*)
     - `Convex Fillet (mm)` (default `0.25`, `?` tooltip: *"Protruding corners and tabs of the plate material"*)
  5. **Laser / Tool Compensation:**
     - `Kerf (mm)` (default `0`, `?` tooltip: *"Total material width removed by the laser/tool. Cutouts are inset by half this value per edge. Does not apply to the reference outer bounding box."*)
     - `Combine Overlapping Cutouts` checkbox (with brief note that combining merges switch & stabilizer cutouts while keeping the reference outer outline separate).
  6. **Preview Overlay:** `Show keycap overlay` toggle + `Show stabilizer orientation` toggle + `Reset View / Fit` button.
  7. **Export Actions:** `Download DXF` and `Download SVG` primary buttons (disabled when 0 manufacturable keys or engine loading).
- **Right Preview Viewport (Interactive Canvas 2D):**
  - Smooth pan (drag / middle-click) and zoom (scroll wheel reusing `src/state/zoom.ts` sensitivity) + auto-fit on open / target group change.
  - Renders:
    - Reference outer outline (dashed or subtle distinct stroke, sharp corners)
    - Switch cutouts, stabilizer cutouts (or unified merged cutouts), and any overhanging cutouts highlighted in amber
    - Optional semi-transparent keycap overlay (reusing `drawSingleKey` from `src/render/canvas2d.ts`) + stabilizer wire-side indicator arrows
  - Top bar shows plate bounding dimensions (`W × H mm`), manufacturable key count, and cutout loop count.
  - Non-blocking diagnostics strip (amber/orange pill expandable into details) for overhanging cutouts, clamped fillet corners, collapsed kerf shapes, or floating islands.

---

## 6. Phased Execution Breakdown

| Phase | Scope | Key Files |
| --- | --- | --- |
| **Phase 1: Schema, Inheritance & Operations** | Add optional manufacturing fields, defaults, compatibility-aware resolution, strict validation, lossless `ungroupGroup` / `mirrorNodes`, KLE `_rs`/`_so`/`_ss`/`_rc` import, and update [kbplan-json-format.md](../../docs/kbplan-json-format.md). | `src/model/{schema,defaults,resolve,serialize}.ts`, `src/engine/operations.ts`, `src/importers/kle.ts`, `docs/kbplan-json-format.md` |
| **Phase 2: Cutout Catalog & Generators** | Implement Y-down cutout primitives (`rectCutout`, `polygonCutout`, `createRectSwitchGenerator`), all 6 MVP switch types (with `13.8 mm` default + `14.0 mm` for Choc V1), 5 ported stabilizers (`mx-basic`, `mx-small`, `mx-spec` closed polygon, `alps-aek`, `alps-at101`), and `mx-6u-offcenter` quirk. | `src/plate/{types,primitives,catalog}.ts`, `src/plate/cutouts/*.ts` |
| **Phase 3: Plate Geometry Pipeline & Exporters** | Install `clipper2-ts`, implement lazy-loaded boolean union (`PolyTree`) + half-kerf offsetting, analytical general-angle concave/convex `LINE`+`ARC` filleting with edge clamping, uncombined sharp reference outlines, custom metric Y-up DXF writer, and 1:1 mm SVG writer. | `package.json`, `src/plate/{boolean,fillet,builder,exportDxf,exportSvg}.ts`, `src/data/thirdPartyLicenses.ts` |
| **Phase 4: Editor Manufacturing UI** | Add `helpTooltip` to `FieldWrapper`, build portaled `<QuirksMultiSelect>`, default `DetailsPane` empty selection to active group, and wire all new fields in the Manufacturing Options tab. | `src/ui/primitives/{FieldWrapper,PhIcon,QuirksMultiSelect}.tsx`, `src/ui/layout/DetailsPane.tsx` |
| **Phase 5: Plate Generator Workspace** | Add `"plate-gen"` tab to `AppShell` & `editorStore`, build `PlateGenView.tsx` with interactive pan/zoom Canvas 2D preview, key overlay, diagnostics banner, and DXF/SVG downloads. | `src/state/editorStore.ts`, `src/ui/layout/AppShell.tsx`, `src/ui/modals/PlateGenView.tsx` |
| **Phase 6: Stretch Goals (Post-MVP)** | (a) Click-on-key popover directly in `PlateGenView` preview (using `hitTestKeyAtPoint` + `Popover.tsx`, enabling `Cmd/Ctrl+Z`/`Shift+Z` undo/redo in `shortcuts.ts` on `plate-gen`); (b) Pure-TS ISO-10303-21 (AP214) 2.5D STEP exporter (`src/plate/exportStep.ts`) requiring `combineCutouts: true`, non-`"none"` outline, and zero overhanging cutouts. | `src/plate/exportStep.ts`, `src/state/shortcuts.ts`, `src/ui/modals/PlateGenView.tsx` |

---

## 7. Verification Plan

1. **Automated Unit Tests (`pnpm test`):**
   - `tests/serialize.test.ts` & `tests/operations.test.ts`: round-trip serialization of all new manufacturing fields, v1 backward compatibility when omitted, `switchType` → `switchCutoutStyle`/`stabilizerType` inheritance compatibility fallback, lossless `ungroupGroup`, `mirrorNodes` `stabilizerRotation` reflection, and KLE `_rs`/`_so`/`_ss`/`_rc` import.
   - `tests/plate-cutouts.test.ts`: verify exact dimensions & Y-down polarity of every switch cutout (`mx-14`, `choc-v1-13.8`, `choc-v1-14`, `alps-skcm`, etc.), every stabilizer spacing tier, `mx-spec` single closed polygon topology, vertical key `autoOriented` sizing/rotation (`1×2U`, ISO Enter, non-square `18×17 mm` 1U NOT auto-orienting), and `mx-6u-offcenter` switch shift (`+9.525 mm` X) with centered `±47.625 mm` stabs.
   - `tests/plate-pipeline.test.ts`: verify uncombined vs. combined union (including overlapping 2U `mx-spec` + `mx-14` and rotated Alice clusters), half-kerf inset on cutouts with zero kerf on outer bounds, concave (`0.5 mm`) vs. convex (`0.25 mm`) arc polarity & edge-budget clamping on short `mx-spec` edges, sharp unfilleted outer bounding box, overhanging cutout detection, local-orientation rotated subgroup export, and 0-key empty group safety.
   - `tests/plate-export.test.ts`: verify DXF structure (`$INSUNITS = 4`, `$MEASUREMENT = 1`, layers, Y-flip & arc sweep correctness on asymmetric layouts like ISO Enter + south-facing stab) and 1:1 mm SVG structure & viewBox.
2. **Build & Bundle Check (`pnpm build`):**
   - Zero TypeScript errors, zero Vite chunk-size warnings, and verify `clipper2-ts` + plate generator code are split out of the initial main chunk.
3. **CAD Smoke Verification (Manual):**
   - Open exported DXF and SVG files (both combined and uncombined, including rotated keys + ISO Enter + 6U off-center spacebar) in Fusion 360 / FreeCAD / KiCad / Inkscape to verify 1:1 mm scale, Y-up orientation, true tangent arcs, and clean layer separation.
4. **Documentation Sync:**
   - Update [kbplan-json-format.md](../../docs/kbplan-json-format.md) (schema fields, inheritance rules, Formal JSON Schema).
   - Update [project-context.md](../project-context.md) (module map, shipped features, test count).
