# KiCad 10 PCB Starter Generator — Implementation Plan

> Built from [brainstorming.md](./brainstorming.md), design review decisions, and empirically verified KiCad 10.0.9 reference projects under [example-projects/](./example-projects/).

---

## 1. Goals & Architectural Summary

Add end-to-end **Matrix Wiring** and **KiCad 10 PCB Starter Project Generation** workspaces to **Keyboard Planner** (`kb-planner`), turning any wired keyboard layout (or selected subgroup) into a ready-to-route **KiCad 10** project zipped as a clean Git repository with a pre-populated `MX_V2i.pretty` submodule and an initial starter commit.

### Core Design Invariants
1. **Strict Plate ↔ PCB Geometric Parity:**
   - Plate and PCB outputs share the exact same stem-center, `autoOriented`, `switchRotation`, `stabilizerRotation`, `mx-6u-offcenter`, Big-Ass Enter, stabilizer half-spacing, and local group orientation math. An unchanged `.kbplan.json` always produces physically aligned switch plates and PCBs.
2. **Native KiCad 10.0 Format (Empirically Verified):**
   - `.kicad_pcb` (`version 20260206`): string-only nets (`(net "COL0")`, no top-level numeric `(net N "name")` table), exact `B.Cu` flipped local geometry + `180° - cwDeg` horizontal flip rotation, locked footprints (`(locked yes)`), locked `Dwgs.User` key-bounds polygons (`gr_poly`, `(locked yes)` after `(fill no)`), and deduplicated board-level `(embedded_files ...)` for embedded `kicad-embed://` 3D STEP models.
   - `.kicad_sch` (`version 20260306`): hierarchical root sheet (`keyboard.kicad_sch`) composing `usb-*.kicad_sch`, `mcu-*.kicad_sch`, and generated `matrix.kicad_sch` (`A2` / auto-scaled), using `Switch:SW_Push`, `Device:D`, and `Mechanical:MountingHole` (with `in_bom no`, `in_pos_files no`) for stabilizers so `Update PCB from Schematic (F8)` stays 100% synchronized with zero orphaned footprints or `lib_footprint_mismatch` DRC warnings.
3. **Zero-Friction Out-of-the-Box Git Repository ZIP:**
   - Generated purely client-side using lazy-loaded `fflate` + Web Crypto `SHA-1`: produces a valid `.git/` directory with an initial starter commit, `.gitmodules`, and an **already-initialized depth-1 shallow submodule** at `MX_V2i.pretty/` (backed by `.git/modules/MX_V2i.pretty/`). Non-Git users unzip and open `keyboard.kicad_pro` immediately; Git users get a clean `git status` and a live submodule ready for `git submodule update --remote`.
4. **Bundle Budget & Documentation Hygiene:**
   - `fflate`, the `src/pcb/` generator, the synced `MX_V2i.pretty` + MCU/USB template asset bundles (`public/pcb-assets/`), and both new workspaces are **lazy-loaded** so the core layout editor bundle stays ~105 kB gzipped.
   - Update [kbplan-json-format.md](../../docs/kbplan-json-format.md), [thirdPartyLicenses.ts](../../src/data/thirdPartyLicenses.ts), and [project-context.md](../project-context.md).

---

## 2. Data Model, Schema & Inheritance Changes

All new fields are **optional**, preserving 100% backward compatibility with `schemaVersion: 1` `.kbplan.json` files and built-in presets.

### 2.1 New Types (`src/model/schema.ts` & `src/pcb/catalog.ts`)

```ts
export type PcbSwitchFootprintId =
  | "mx"
  | "mx-hotswap"
  | "alps-skcm"
  | "mx-skcm-hybrid"
  | "choc-v1"
  | "choc-v1-hotswap"
  | "choc-v2"
  | "choc-v2-hotswap"
  | "glp2-oval"
  | "glp2-round"
  | "glp2-hotswap"
  | "glp3"
  | "glp3-hotswap"
  | "omron-b3g"
  | "hitek-725";

export type DiodeDirection = "col2row" | "row2col";
export type DiodeFootprintId = "sod-123" | "sod-123w" | "do-35";
export type PcbSide = "F.Cu" | "B.Cu";

export type McuTemplateId =
  | "none"
  | "ch32x035c8t6"
  | "rp2040"
  | "stm32f072cbt6";

export type UsbTemplateId =
  | "none"
  | "usb-type-c-31-m-12"
  | "usb-udb";

export interface DiodePlacementSpec {
  /** Offset relative to switch stem center in switch-local Y-down mm (before key/switch rotation). */
  offsetXMm: DecimalStr;
  offsetYMm: DecimalStr;
  /** KiCad board-space rotation in degrees CCW when key+switch rotation is 0°. */
  rotationDeg: DecimalStr;
  side: PcbSide;
}

export interface PcbGenSettings {
  mcuTemplate: McuTemplateId;
  usbTemplate: UsbTemplateId;
  diodeFootprint: DiodeFootprintId;
  edgeCutsEnabled: boolean;
  edgeCutsPaddingMm: DecimalStr;
  useLocalGroupOrientation: boolean;
  deduplicateSwitches: boolean;
  deduplicateStabilizers: boolean;
  /** Optional per-switch-footprint overrides; omitted entries use built-in defaults for the active diodeFootprint. */
  diodePlacements?: Partial<Record<PcbSwitchFootprintId, DiodePlacementSpec>>;
}
```

### 2.2 Fields Added to Existing Schema Nodes

| Field | On `KeyboardDocument` | On `GroupNode` | On `KeyNode` | Type | Default / Inheritance |
| --- | --- | --- | --- | --- | --- |
| `switchRotation` | — | Optional | Optional | `DecimalStr` (`°` CW) | Nearest ancestor (`"0"`). Applied **after** `autoOriented`; rotates switch cutout/footprint only (not stabilizers). |
| `pcbFootprintType` | — | Optional | Optional | `PcbSwitchFootprintId` | Nearest ancestor valid for resolved `switchType`, else `switchType` default. |
| `diodeDirection` | — | Optional | — *(group-level)* | `DiodeDirection` | Nearest ancestor (`"col2row"` on root). PCB export blocks if keys in target group resolve to conflicting directions. |
| `matrixRow` | — | — | Optional | `number` (`int >= 0`) | Unassigned (`undefined`). |
| `matrixCol` | — | — | Optional | `number` (`int >= 0`) | Unassigned (`undefined`). |
| `pcbGen` | Optional | — | — | `Partial<PcbGenSettings>` | Saved directly in `.kbplan.json` so MCU/USB/diode/placement choices travel with the layout. |

### 2.3 Inheritance, Serialization, Operations & KLE Import
- **`src/model/resolve.ts`:**
  - Extend `ResolvedManufacturingAttributes` and `ResolvedKeyAttributes` with:
    - `switchRotation: InheritedValue<DecimalStr>`
    - `pcbFootprintType: InheritedValue<PcbSwitchFootprintId>` (guarded by `isValidPcbFootprintForSwitch(resolvedSwitch, val)`, matching `switchCutoutStyle` / `stabilizerType`)
    - `diodeDirection: InheritedValue<DiodeDirection>`
- **`src/model/serialize.ts`:**
  - Validate `switchRotation` (`DecimalStr`), `pcbFootprintType` (enum), `diodeDirection` (`"col2row" | "row2col"`), `matrixRow` / `matrixCol` (finite non-negative safe integers), and `doc.pcbGen` (valid enums, `DecimalStr` offsets/padding, booleans, valid `diodePlacements` keys).
  - Preserve all new fields in `cleanNodes` and top-level document serialization.
- **`src/engine/operations.ts`:**
  - `ungroupGroup`: propagate `switchRotation`, `pcbFootprintType` (guarded by `switchType`), and `diodeDirection` (when ungrouping subgroup into parent with different direction, preserve on child groups).
  - `mirrorNodes`: reflect `switchRotation` across the mirror axis identically to `stabilizerRotation` (H-mirror: `normalize(-angle)`, V-mirror: `normalize(180 - angle)`). Preserve `matrixRow` / `matrixCol` on in-place mirror.
  - `duplicateNodes` & `pasteClipboard`: clone `switchRotation` / `pcbFootprintType`; **clear** `matrixRow` / `matrixCol` on duplicated/pasted keys so duplicating a block never silently creates ghost duplicate matrix coordinates.
- **`src/importers/kle.ts`:**
  - Map legacy KLE `_rc` switch-rotation flags directly into `key.switchRotation` (replacing the prior ignored-`_rc` notice!).
- **`src/plate/catalog.ts` & `src/plate/builder.ts`:**
  - Pass `switchRotationDeg` into `CutoutGeneratorContext` and apply it **after** `autoOriented` around each switch stem center (for standard keys, `mx-6u-offcenter` around the shifted stem center, and Big-Ass Enter around each switch center) without affecting stabilizer cutouts.

---

## 3. Switch, Stabilizer & Diode Catalog (`src/pcb/catalog.ts`)

Single source of truth for all PCB footprints, compatibility rules, flip metadata, and extracted diode placement defaults.

### 3.1 Switch Footprint Catalog (`MX_V2i.pretty`)

| `PcbSwitchFootprintId` | `MX_V2i` Footprint Name | `SwitchType` | `flipToBottom` (`B.Cu`, `180°`) | Default for SwitchType |
| --- | --- | --- | --- | --- |
| `mx` | `MX` | Cherry MX | `false` | Yes |
| `mx-hotswap` | `MX-Hotswap` | Cherry MX | `true` | — |
| `mx-skcm-hybrid` | `MX-SKCM-Hybrid` | Cherry MX, Alps SKCM/L | `false` | — |
| `alps-skcm` | `Alps-SKCM` | Alps SKCM/L | `false` | Yes |
| `choc-v1` | `Kailh-Choc-V1` | Kailh Choc V1 (CPG13500) | `false` | Yes |
| `choc-v1-hotswap` | `Kailh-Choc-V1-Hotswap` | Kailh Choc V1 (CPG13500) | `true` | — |
| `choc-v2` | `Kailh-Choc-V2` | Kailh Choc V2 (CPG135301) | `false` | Yes |
| `choc-v2-hotswap` | `Kailh-Choc-V2-Hotswap` | Kailh Choc V2 (CPG135301) | `true` | — |
| `glp2-oval` | `Gateron-LP-2.0-OvalPads` | Gateron Low Profile 2.0 | `false` | Yes |
| `glp2-round` | `Gateron-LP-2.0-RoundPads` | Gateron Low Profile 2.0 | `false` | — |
| `glp2-hotswap` | `Gateron-LP-2.0-Hotswap` | Gateron Low Profile 2.0 | `true` | — |
| `glp3` | `Gateron-LP-3.0` | Gateron Low Profile 3.0 | `false` | Yes |
| `glp3-hotswap` | `Gateron-LP-3.0-Hotswap` | Gateron Low Profile 3.0 | `true` | — |
| `omron-b3g` | `Omron-B3G` | Omron B3G/-S | `false` | Yes |
| `hitek-725` | `Hitek-725` | NMB Hi-Tek 725 | `false` | Yes |

### 3.2 Stabilizer Footprint Mapping (`StabilizerTypeId → MX_V2i`)

Export half-spacing helpers from `src/plate/cutouts/stabilizers.ts` so plate and PCB share identical math (`Y = 0` relative to switch origin before rotation):

| `StabilizerTypeId` | `MX_V2i` Stabilizer Footprint | Half-Spacing Source | Notes |
| --- | --- | --- | --- |
| `mx-basic`, `mx-small`, `mx-spec` | `MX-PCB-Stabilizer` | `getMxStabilizerHalfSpacingMm` | Two halves at `(-s, 0)` and `(+s, 0)`. |
| `choc-v1` | `Choc-V1-Stabilizer-Clearance` | `getChocV1HalfSpacingMm` (`12` / `38 mm`) | Contains `Edge.Cuts` clearance slots. |
| `choc-v2-pcb` | `Choc-V2-Stabilizer-PCBMount` | `11.90435 mm` (`2U <= span < 3U`) | Contains `Edge.Cuts` + oval NPTHs. |
| `choc-v2-plate-a` | `Choc-V2-Stabilizer-PlateMountA-Clearance` | `getChocV2PlateVariantAHalfSpacingMm` (`11.9025` / `50 mm`) | Contains `Edge.Cuts` clearance slots. |
| `choc-v2-plate-b` | `Choc-V2-Stabilizer-PlateMountB-Clearance` | `getChocV2PlateVariantBHalfSpacingMm` (`12` / `50 mm`) | Contains `Edge.Cuts` clearance slots. |
| `gateron-lp` | `Gateron-LP-Stabilizer-Clearance` | `getGateronLpHalfSpacingMm` (`12` / `50 mm`) | Contains `Edge.Cuts` clearance slots. |
| `costar`, `alps-aek`, `alps-at101`, `hitek-725-4th`, `none` | `null` (none) | — | Plate-mount only; no PCB stabilizer footprint. |

### 3.3 Built-In Diode Footprints & Default Placement Table

| `DiodeFootprintId` | KiCad 10 Footprint | Pin-1 Origin → Visual Center (`0°`) |
| --- | --- | --- |
| `sod-123` *(default)* | `Diode_SMD:D_SOD-123` | `(0, 0)` |
| `sod-123w` | `Diode_SMD:Nexperia_CFP3_SOD-123W` | `(0, 0)` (reuses `sod-123` defaults) |
| `do-35` | `Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal` | `(+3.81, 0)` (origin at pin 1) |

Default offsets extracted directly from [diode-placement-test/keyboard.kicad_pcb](./example-projects/diode-placement-test/keyboard.kicad_pcb) (all `B.Cu`, `rotationDeg: "90"`):

| Switch Footprint | `sod-123` / `sod-123w` `(dx, dy)` mm | `do-35` `(dx, dy)` mm |
| --- | --- | --- |
| `alps-skcm` | `(7.14375, -3.175)` | `(9.525, 3.81)` |
| `glp2-hotswap` | `(8.73125, 5.55625)` | `(9.525, 2.2225)` |
| `glp2-oval` | `(7.9375, 5.55625)` | `(9.525, 3.81)` |
| `glp2-round` | `(7.9375, 5.55625)` | `(9.525, 3.81)` |
| `glp3` | `(7.9375, 4.7625)` | `(9.525, 3.81)` |
| `glp3-hotswap` | `(8.73125, 7.14375)` | `(-9.525, 3.81)` |
| `hitek-725` | `(8.73125, 5.55625)` | `(9.525, 6.19125)` |
| `choc-v1` | `(8.73125, 0)` | `(9.525, 3.81)` |
| `choc-v1-hotswap` | `(8.73125, 1.5875)` | `(9.525, 6.985)` |
| `choc-v2` | `(8.73125, 0)` | `(9.525, 3.81)` |
| `choc-v2-hotswap` | `(8.73125, 1.5875)` | `(9.525, 6.985)` |
| `mx` | `(7.9375, 0)` | `(9.525, 3.81)` |
| `mx-hotswap` | `(7.9375, 0)` | `(8.73125, 6.19125)` |
| `mx-skcm-hybrid` | `(7.9375, 0)` | `(9.525, 3.81)` |
| `omron-b3g` | `(9.525, 5.55625)` | `(9.525, 3.81)` |

---

## 4. Matrix Placement, Validation, Deduplication & Auto-Assign (`src/pcb/matrix.ts`)

Pure TypeScript module (zero UI imports) operating on `(doc, scene, targetGroupId, pcbGenSettings)`.

### 4.1 Key → Physical Switch & Stabilizer Resolution
For each included key (where `!attrs.effectiveIgnoreForManufacturing`):
1. Compute `keyPlateTransform` in the active frame (respecting `useLocalGroupOrientation`, identical to `src/plate/builder.ts`).
2. Compute `autoOriented = !attrs.disableAutoOrient && heightU > widthU`.
3. Compute effective switch rotation:
   - `switchCwDeg = normalize(keyPlateRotDeg + (autoOriented ? 90 : 0) + switchRotationDeg)`
   - Special cases matching plate generator:
     - **`mx-6u-offcenter`:** shift switch stem `+9.525 mm` along local `+X` (rotated by `keyPlateRotDeg + (autoOriented ? 90 : 0)`), while stabilizers remain centered at the key base center.
     - **Cherry MX Big-Ass Enter (`detectBigAssEnterLayout`):**
       - Wired switch placed at `bottomSwitchOffsetU` (2.25U enter position) + stabilizers at `bottomSwitchOffsetU` with `2.25U` spacing.
       - Upper `1.5U` pipe switch placed as a **mechanically-mounted, electrically-unbound dummy switch** (`SWn` with `no_connect` markers on pins 1 & 2 on the schematic so ERC stays clean and overlaid ANSI layouts can never short).
     - **Hi-Tek 725 Big-Ass Enter:** switch rotated `-90°` + `switchRotationDeg` at `columnCenterOffsetU + (-4.5125, -0.25) mm`.
4. Compute stabilizer halves (`(-s, 0)` and `(+s, 0)` rotated by `stabCwDeg = normalize(keyPlateRotDeg + (autoOriented && !isCustomBae ? 90 : 0) + stabilizerRotationDeg)`).
5. Collect unit bounds polygons (`plateUnitContours`) for `Dwgs.User` `gr_poly` emission and optional `Edge.Cuts` bounding rectangle.

### 4.2 Diagnostics (Blocking Errors vs. Warnings)
- **Blocking Errors (prevent ZIP export):**
  1. `unassigned-matrix`: one or more included keys are missing `matrixRow` or `matrixCol`.
  2. `mixed-diode-direction`: keys in the target group resolve to both `"col2row"` and `"row2col"`.
  3. `coincident-different-matrix`: two switches land at the exact same stem position (`<= 0.01 mm`) and rotation (`<= 0.01°`) with **different** `(matrixRow, matrixCol)` coordinates.
  4. `coincident-incompatible-footprint`: two switches land at the exact same position and rotation with different `pcbFootprintType` values while switch deduplication is enabled.
- **Non-Blocking Warnings (displayed in Wiring & PCB views):**
  1. `shared-matrix-coord`: multiple switches at different physical positions share the same `(matrixRow, matrixCol)` (valid multi-layout configuration; wired in parallel to one shared diode).
  2. `overlapping-edge-cuts-stabs`: two low-profile `Edge.Cuts` stabilizer clearance footprints overlap after deduplication.

### 4.3 Deduplication & Designator Assignment
- **Switch deduplication (`deduplicateSwitches`, default `true`):** Switches matching `(x, y, switchCwDeg, pcbFootprintType, matrixRow, matrixCol)` within `0.01 mm` / `0.01°` collapse to one `SWn`.
- **Stabilizer deduplication (`deduplicateStabilizers`, default `true`):** Stabilizer halves matching `(x, y, stabCwDeg, stabFootprint)` within `0.01 mm` / `0.01°` collapse to one `Hn`.
- **Sequential designators:**
  - Wired switches sorted deterministically by `(matrixRow, matrixCol, y, x)` → `SW1`, `SW2`, … (followed by any MX BAE dummy switches).
  - Diodes: one `Dn` per unique `(matrixRow, matrixCol)` group (sorted by `(row, col)` → `D1`, `D2`, …). When multiple switches share `(row, col)`, the single diode's PCB placement is anchored to the **first** switch in that coordinate group.
  - Stabilizer halves: `H1`, `H2`, … (sorted by `(y, x)`).
  - Guaranteed zero collision with MCU (`800`–`899`) and USB (`900`–`999`) template designators.

### 4.4 Auto-Assign Rows & Columns (`autoAssignMatrix`)
- Scoped to a selectable target group (matching Plate & PCB output; ignores `ignoreForManufacturing` keys).
- Projects each key's stem center into the target group's local frame (unrotated if the group is rotated).
- Clusters keys into rows by sorted `Y` using a configurable vertical tolerance (default `0.45 × pitchY`, e.g. `~8.5 mm` for 19.05 mm pitch — cleanly handles staggered/ergo rows while separating vertical rows).
- Within each row, sorts keys left-to-right by `X` and assigns `col = 0, 1, 2, …` (with optional column-alignment mode that clusters X into shared columns across rows for cleaner schematics on staggered layouts!).
- Pushes a single undoable history entry via `editorStore`.

---

## 5. Template & Library Asset Sync Pipeline (`scripts/sync-pcb-assets.ts`)

Instead of hand-copying giant S-expression strings into TypeScript source files, a maintainer script (`pnpm sync:pcb-assets`) extracts clean, reproducible, lazy-loadable bundles into `public/pcb-assets/`:

1. **`public/pcb-assets/mx-v2i-snapshot.json` (or `.bin`):**
   - Clones `https://github.com/ai03-2725/MX_V2i.pretty` at `--depth 1` (pinned SHA recorded in metadata).
   - Stores:
     - `commitSha`, `remoteUrl` (`https://github.com/ai03-2725/MX_V2i.pretty`)
     - Parsed/raw `.kicad_mod` contents for all 15 switch + 6 stabilizer footprints (including `embedded_files` STEP blobs & checksums) + lightweight 2D pad/drill/courtyard geometry summaries for the Canvas 2D Diode Placement Editor.
     - Shallow `.git/modules/MX_V2i.pretty/` files (packfile + `.idx`, `HEAD`, `shallow`, `config`, `refs/heads/main`, `index`) + working-tree files (README, LICENSE, THIRD_PARTY_LICENSES, `.kicad_mod`s) needed to emit a 100% real, clean Git submodule.
2. **`public/pcb-assets/kicad-std-assets.json`:**
   - Extracted from KiCad 10 standard libraries (or checked-in fixtures):
     - Symbols: `Switch:SW_Push`, `Device:D`, `Mechanical:MountingHole`
     - Footprints: `Diode_SMD:D_SOD-123`, `Diode_SMD:Nexperia_CFP3_SOD-123W`, `Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal` + 2D preview geometry.
3. **`public/pcb-assets/templates.json`:**
   - Extracted cleanly from [example-projects/](./example-projects/) (stripping `keyboard-backups/`, `*.kicad_prl`, `*.bak`, `~*.lck`, `.DS_Store`):
     - Base `keyboard.kicad_pro`, `.gitignore`, `kbplan-locallib.pretty/kbplan-locallib.kicad_sym`
     - MCU templates (`ch32x035c8t6`, `rp2040`, `stm32f072cbt6`): `.kicad_sch` subsheet + its PCB slice (footprints, segments, vias, zones belonging to that sheet, with sheet UUID parameterized)
     - USB templates (`usb-type-c-31-m-12`, `usb-udb`): `.kicad_sch` subsheet + its PCB slice.

All files in `public/pcb-assets/` are fetched on demand with in-memory caching only when the user visits the PCB Generator workspace.

---

## 6. KiCad 10 Generation & Git/ZIP Engine (`src/pcb/`)

### 6.1 Module Layout
```text
src/pcb/
├── types.ts                # MatrixPlan, PlacedSwitch, PlacedDiode, PlacedStabilizer, Diagnostics, PcbExportResult
├── catalog.ts              # 15 switch footprints, 6 stabilizer mappings, 3 diodes, extracted default offsets
├── matrix.ts               # Placement builder (plate-parity), validation, dedup, autoAssignMatrix
├── assets.ts               # Lazy fetcher/cache for public/pcb-assets/*.json + 2D footprint preview shapes
├── sexpr.ts                # S-expression tokenizer/parser/printer + AST query/mutation helpers
├── footprintTransform.ts   # .kicad_mod -> .kicad_pcb footprint placer, B.Cu flip math, net assignment, embedded_files hoisting
├── schematicGen.ts         # Root keyboard.kicad_sch + matrix.kicad_sch generator + template project-name rewriter
├── pcbGen.ts               # Full keyboard.kicad_pcb composer (USB + MCU slices + matrix + Dwgs.User gr_poly + Edge.Cuts + embedded_files)
├── gitZip.ts               # Pure-TS Git repo + initial commit + initialized MX_V2i.pretty submodule + fflate ZIP writer
└── exportProject.ts        # Top-level orchestrator returning { zipBytes, filename, summary }
```

### 6.2 Exact Transform & Generation Details
- **Coordinate Frame & Board Origin:**
  - Normalize matrix unit bounds so `(minX, minY)` maps to `(22.225, 22.225) mm` (matching `mcu-switch-placement-test`, where a standard 1U key at `(0, 0)` has its stem at `(31.75, 31.75)`), keeping the pre-routed USB (`Y ∈ [-23, -15.88]`) and MCU (`Y ∈ [-34, -3.8]`) templates cleanly above the key matrix without overlap.
- **Switch Footprint Placement (`footprintTransform.ts`):**
  - **Normal (`F.Cu`, `flipToBottom: false`):** board angle = `normalize(-switchCwDeg)`.
  - **Hotswap (`B.Cu`, `flipToBottom: true`):**
    1. Swap layers `F.* ↔ B.*` on footprint and all children (`*.Cu`, `*.Mask`, `Dwgs.User`, `Cmts.User`, `Edge.Cuts` unchanged).
    2. Mirror every child local coordinate `(x, y) → (x, -y)` (`pad`, `fp_line`, `fp_rect`, `fp_circle`, `fp_arc`, `fp_poly`, `fp_text`, `property`).
    3. Add `(justify mirror)` on `B.*` text/properties.
    4. Set board angle = `normalize(180 - switchCwDeg)`.
    5. Recompute board-global pad angles for every pad.
  - Apply `(locked yes)` immediately after `(footprint "...")`.
  - Assign KiCad 10 string-only nets to switch pads:
    - `col2row`: pad `"1"` → `COL<c>`, pad `"2"` → `Net-(D<n>-A)`
    - `row2col`: pad `"1"` → `ROW<r>`, pad `"2"` → `Net-(D<n>-A)` (or `Net-(D<n>-K)` matching schematic wiring)
  - Replace inline `(embedded_files (file ... (data |...|) ...))` with the 5-line checksum reference `(embedded_files (file (name ...) (type model) (checksum ...)))` and collect each unique `(data |...|)` entry for the single board-level `(embedded_files ...)` block.
- **Diode Footprint Placement:**
  - Compute local diode offset `(offsetXMm, offsetYMm)` rotated by `switchCwDeg` (CW in Y-down) around the owning switch stem center.
  - Board rotation = `normalize(diodeSpec.rotationDeg - switchCwDeg)`.
  - Apply `B.Cu` flip transform when `diodeSpec.side === "B.Cu"` (default), unlocked (`locked` omitted).
  - Assign KiCad 10 string-only nets:
    - `col2row`: pad `"1"` (`K`) → `ROW<r>`, pad `"2"` (`A`) → `Net-(D<n>-A)`
    - `row2col`: pad `"1"` (`K`) → `COL<c>`, pad `"2"` (`A`) → `Net-(D<n>-A)`
- **Stabilizer Footprint Placement:**
  - Placed on `F.Cu` at `normalize(-stabCwDeg)`, `(locked yes)`, linked via `(path "/<matrix_sheet_uuid>/<hole_sym_uuid>")` to `Mechanical:MountingHole` `Hn`.
- **Key Unit Bounds & Placeholder `Edge.Cuts`:**
  - Each included key emits one locked `gr_poly` on `"Dwgs.User"` (`stroke width 0.1 solid`, `(fill no)`, `(locked yes)`).
  - When `edgeCutsEnabled` is `true`, emit one unlocked `gr_rect` on `"Edge.Cuts"` (`stroke width 0.1 solid`, `(fill no)`) wrapping the matrix unit-bounds AABB expanded by `edgeCutsPaddingMm`.
- **Schematic (`matrix.kicad_sch`):**
  - Matrix laid out cleanly on `2.54 mm` grid with `COL0..` vertical buses + top global labels, `ROW0..` horizontal buses + left global labels, `Switch:SW_Push` + `Device:D` cells (parallel switch branches above/beside for shared `(row, col)`), dummy MX BAE switches with `no_connect` flags on both pins, and a neat "Stabilizers" box containing `Mechanical:MountingHole` (`H1..Hk`, `in_bom no`, `in_pos_files no`).
  - Auto-selects sheet paper (`A2`, expanding to `A1`/`A0` if a massive layout exceeds `A2` bounds).
  - Every symbol carries `(uuid ...)` + `(instances (project "<stem>" (path "/<root_uuid>/<matrix_sheet_uuid>" (reference "...") (unit 1))))` matching the PCB footprint's `(path "/<matrix_sheet_uuid>/<sym_uuid>")`.
- **Git Repo + Initialized Submodule + ZIP (`gitZip.ts`):**
  - Uses lazy-loaded `fflate` (MIT) + Web Crypto `crypto.subtle.digest("SHA-1", ...)`:
    - Writes all project files (`<stem>.kicad_pro`, `<stem>.kicad_sch`, `matrix.kicad_sch`, selected `mcu-*.kicad_sch` / `usb-*.kicad_sch`, `<stem>.kicad_pcb`, `fp-lib-table`, `sym-lib-table`, `.gitignore`, `.gitmodules`, `kbplan-locallib.pretty/kbplan-locallib.kicad_sym`).
    - Populates `MX_V2i.pretty/` working tree + `MX_V2i.pretty/.git` (`gitdir: ../.git/modules/MX_V2i.pretty`) + `.git/modules/MX_V2i.pretty/*` from the synced shallow snapshot.
    - Constructs loose zlib-compressed Git `blob`, `tree` (including mode `160000` gitlink for `MX_V2i.pretty`), and initial `commit` objects in `.git/objects/`, sets `.git/refs/heads/main`, `.git/HEAD`, `.git/config`, and writes a valid Git v2 `.git/index` (with matching SHA-1 hashes & file sizes; `stat` zeros or normalized timestamps so `git status` is clean after unzip!).
    - Packages everything under `<project-slug>/...` inside `<project-slug>-kicad.zip`.

---

## 7. User Interface Design (`src/ui/`)

### 7.1 Workspace Switcher (`AppShell.tsx` & `editorStore.ts`)
Extend `GlobalTab` to:
1. `editor` — Key Layout Editor
2. `wiring` — **Matrix Wiring** *(new)*
3. `plate-gen` — Plate Generator
4. `pcb-gen` — **PCB Generator** *(new)*
5. `print` — Print
6. `image-export` — Image Export
7. `about` — About

### 7.2 Manufacturing Inspector Updates (`DetailsPane.tsx` & `PlateGenView.tsx`)
In `DetailsPane`'s **Manufacturing Options** tab (and `PlateGenView`'s click-to-edit key popover):
- Add **Switch Rotation (°)** (`DecimalInput` with `90°` / `angleStep` stepper, `Inherited` badge & `Reset`, available on keys & groups).
- Add **PCB Footprint** (`RichSelect` filtered by resolved `SwitchType`, `Inherited` badge & `Reset`, available on keys & groups).
- Add **Diode Direction** (`Select`: `Column to Row (COL2ROW)` / `Row to Column (ROW2COL)`, inheritable on groups).
- Add **Matrix Row** & **Matrix Col** (integer inputs on keys, with clear button).

### 7.3 Matrix Wiring Workspace (`src/ui/modals/WiringView.tsx`)
- **Left Sidebar (`272px`):**
  - Target Group selector (shared `buildTargetGroupOptions`).
  - **Auto-Assign Matrix** section: Tolerance preset / input + *"Auto-Assign Rows & Columns"* button + *"Clear Group Wiring"* button.
  - **Interactive Assignment Tool** mode selector:
    - `Select` — click key to inspect/edit `(Row, Col)` directly
    - `Paint Row` — pick active Row `N`, click/drag across keys to assign Row `N` (with `−`/`+` quick increment & keyboard shortcuts)
    - `Paint Column` — pick active Column `N`, click/drag across keys to assign Column `N`
    - `Trace Sequence` — click keys sequentially along a row (`Row N, Col 0 → 1 → 2…`, press `Enter`/`Space` for next row)
  - Diode Direction summary for target group (with quick toggle on target group).
  - Overlay toggles: Show Row Wires, Show Column Wires, Show Key Legends.
- **Interactive Canvas 2D Viewport:**
  - Renders keys cleanly with stem dots, color-coded row polylines (distinct hue per row, connecting stems in ascending column order) and color-coded column polylines (dashed or offset hue per column, connecting stems in ascending row order), plus crisp `R0,C0` pill badges.
  - Keys with unassigned row/col show a red dashed indicator; shared `(row, col)` multi-layout groups get matching colored halos; coincident-position conflicting-matrix errors get a bold red warning ring.
  - Floating bottom-left **Wiring Diagnostics** card (mirroring `CanvasViewport`'s collision status box): expandable list of errors & shared-coordinate groups with click-to-jump + pan/zoom.

### 7.4 PCB Generator Workspace (`src/ui/modals/PcbGenView.tsx`)
- **Left Settings Rail (`296px`):**
  - Target Group selector + *Use local group orientation* checkbox (when target group is rotated).
  - Project Name / Filename stem (auto-derived from `doc.name`, editable).
  - **Microcontroller Template** (`RichSelect`: `None`, `CH32X035C8T6`, `RP2040`, `STM32F072CBT6`).
  - **USB Port Template** (`RichSelect`: `None`, `USB-C (HRO TYPE-C-31-M-12)`, `Unified Daughterboard (JST-SH)`).
  - **Diode Footprint** (`RichSelect`: `SOD-123`, `SOD-123W`, `DO-35 (7.62mm THT)`).
  - **Placeholder Board Outline (`Edge.Cuts`)** checkbox + padding (`mm`).
  - **Deduplication** checkboxes (Deduplicate identical switches / stabilizers).
  - **Export KiCad 10 Project (.zip)** primary button:
    - Disabled when any blocking error exists (e.g., unassigned matrix keys, mixed diode directions, coincident conflicting keys), displaying a clear inline summary with a *"Fix in Matrix Wiring"* button.
- **Main Area (2-tab interactive canvas):**
  1. **Board Preview tab:** Pan/zoom Canvas 2D preview of the generated PCB (MCU + USB footprints in `Y < 0`, switches color-coded `F.Cu` vs `B.Cu`, stabilizers, diodes, `User.Drawings` unit bounds, optional `Edge.Cuts` rect), click-to-edit key manufacturing popover, and expandable diagnostics banner.
  2. **Diode Placement tab:**
     - Switch footprint selector (filters to footprints used in the target group by default, with toggle to show all 15).
     - Zoomed interactive Canvas 2D editor rendering the exact switch pads, drills, hotswap socket outline, and courtyard alongside the selected diode footprint.
     - Direct pointer drag on the diode (snaps to `0.79375 mm` / `1/32"` grid by default, `Shift` for freeform), plus exact `Offset X (mm)`, `Offset Y (mm)`, `Rotation (°)`, `Layer (B.Cu / F.Cu)`, and **Reset to Default** controls. All edits save into `doc.pcbGen.diodePlacements` (undoable!).

---

## 8. Implementation Phases & Verification Plan

| Phase | Scope | Verification |
| --- | --- | --- |
| **Phase 1: Model, Inheritance & Plate Parity** | `schema.ts`, `defaults.ts`, `resolve.ts`, `serialize.ts`, `operations.ts`, `importers/kle.ts`, `plate/catalog.ts`, `plate/builder.ts` (`switchRotation` + exported stabilizer half-spacing helpers). | Unit tests in `tests/serialize.test.ts`, `tests/operations.test.ts`, `tests/plate.test.ts`, `tests/kle.test.ts`; `pnpm typecheck && pnpm test`. |
| **Phase 2: Asset Sync, Catalog & Matrix Engine** | `scripts/sync-pcb-assets.ts` → `public/pcb-assets/*.json`, `src/pcb/catalog.ts`, `src/pcb/matrix.ts` (placement, validation, dedup, auto-assign). | Unit tests in `tests/pcbMatrix.test.ts` covering all 15 footprints, BAE, `mx-6u-offcenter`, auto-orient, `switchRotation`, dedup, blocking errors, auto-assign. |
| **Phase 3: KiCad 10 & Git/ZIP Generator** | `sexpr.ts`, `footprintTransform.ts`, `schematicGen.ts`, `pcbGen.ts`, `gitZip.ts`, `exportProject.ts` + add `fflate` dependency. | Unit tests in `tests/pcbExport.test.ts` + automated **`kicad-cli sch erc`**, **`kicad-cli pcb drc`** (zero `lib_footprint_mismatch`, zero unexpected errors), and **`git status` / `git submodule status`** verification on unzipped output from `switch-placement-test.kbplan.json` and a full 60% preset! |
| **Phase 4: Wiring View & Inspector Updates** | `WiringView.tsx`, `DetailsPane.tsx` Manufacturing tab additions, `PlateGenView.tsx` popover additions, `AppShell.tsx` / `editorStore.ts` wiring. | `pnpm typecheck && pnpm build` + interactive verification of auto-assign, paint/trace modes, shared-coord highlights, undo/redo. |
| **Phase 5: PCB Output View & Diode Editor** | `PcbGenView.tsx` (Board Preview + interactive Diode Placement Editor + lazy export download). | `pnpm typecheck && pnpm build` (verify lazy chunks & zero chunk-size warnings) + visual/ZIP export smoke test opened in KiCad 10. |
| **Phase 6: Docs & Final Verification** | Update [kbplan-json-format.md](../../docs/kbplan-json-format.md), [thirdPartyLicenses.ts](../../src/data/thirdPartyLicenses.ts), [project-context.md](../project-context.md). | Full `pnpm test && pnpm build` green with zero errors/warnings. |
