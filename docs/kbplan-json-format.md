# Keyboard Planner JSON File Format Specification (`schemaVersion: 1`)

> [!WARNING]
> As the app is in heavy development, the schema is undergoing active changes and additions.  
> Please refrain from using this format in your app just yet unless you want to constantly rewrite your parser.  

**Format identifier:** `"tool": "ai03-kb-planner"`, `"schemaVersion": 1`  
**Recommended file extension:** `.kbplan.json`  
**Media type / encoding:** `application/json`, UTF-8

This specification defines the native JSON document schema exported and imported by **Keyboard Planner** (`ai03-kb-planner`). It is intended as a complete reference for both human developers and AI agents building parsers, CAD/CAM exporters (plates, PCBs, enclosures), layout generators, converters, or renderers that interoperate with `.kbplan.json` files.

Authoritative source files in this repository:
- Schema types & enums: `src/model/schema.ts`
- Defaults & presets: `src/model/defaults.ts`
- Inheritance & attribute resolution: `src/model/resolve.ts`
- Serialization & strict validator: `src/model/serialize.ts`
- Decimal arithmetic & transforms: `src/engine/decimal.ts`, `src/engine/transforms.ts`
- Physical key geometry & contours: `src/engine/geometry.ts`, `src/render/exportCommon.ts`, `src/render/legendWrap.ts`

---

## Quick-Start Summary (for Tool & Agent Authors)

1. **Detecting the format:** A valid file is a JSON **object** (never an array; array files are legacy KLE layouts) with `"tool": "ai03-kb-planner"` and `"schemaVersion": 1`.
2. **All numeric measurements are JSON strings (`DecimalStr`), NOT JSON numbers.** Keyboard Planner uses 30-significant-digit decimal math (`decimal.js`, `ROUND_HALF_EVEN`) to prevent IEEE-754 drift. Passing a JSON number (e.g., `19.05` instead of `"19.05"`) fails strict validation.
3. **Tree storage is normalized:** `nodes` is a flat map (`Record<NodeId, GroupNode | KeyNode>`) rooted at `rootGroupId`. Every group lists its direct children in `childIds`, and every non-root node points back via `parentId`.
4. **Coordinate system:** 2D screen coordinates (**+X right, +Y down**). Angles are in **degrees**, with **positive angles rotating clockwise**.
5. **Rigid U → mm rule (critical for non-square pitches):** Always multiply unit (`U`) coordinates by the enclosing group's `(pitchX, pitchY)` in `mm` **before** applying any key or group rotation. Never rotate in unit space.
6. **Switch/stem location:** A key's switch/stem center is ALWAYS the center of its **base element** (`(x + width / 2) * pitchX`, `(y + height / 2) * pitchY` in parent-group `mm`), regardless of any `secondary` L-shape or stepped extension. Key rotation ALWAYS pivots around this stem center.
7. **Manufacturing filter:** Skip any key whose effective `ignoreForManufacturing` is `true` (logical OR of the key and all non-root ancestor groups) when generating plates, PCBs, or BOMs.

---

## 1. Top-Level Document (`KeyboardDocument`)

```json
{
  "tool": "ai03-kb-planner",
  "schemaVersion": 1,
  "name": "My Keyboard",
  "canvasColor": "#1e1e1e",
  "rootGroupId": "root",
  "nodes": { ... }
}
```

| Field | JSON Type | Required | Constraints / Semantics |
| --- | --- | --- | --- |
| `tool` | `string` | **Yes** | Must be the exact literal `"ai03-kb-planner"`. |
| `schemaVersion` | `integer` | **Yes** | Must be the exact integer `1`. |
| `name` | `string` | **Yes** | Human-readable project name (may be empty `""`; editor default: `"Untitled Keyboard"`). |
| `canvasColor` | `string` | No | Optional viewport/export canvas background color (CSS hex string). When omitted, defaults to `"#1e1e1e"`. |
| `pcbGen` | `Partial<PcbGenSettings>` | No | Optional persisted KiCad 10 PCB generator settings (MCU/USB templates, diode footprint, placeholder `Edge.Cuts`, deduplication flags, and per-switch diode placement overrides). |
| `rootGroupId` | `string` (`NodeId`) | **Yes** | Non-empty ID pointing to a `GroupNode` in `nodes` whose `parentId` is `null` (typically `"root"`). |
| `nodes` | `object` | **Yes** | Flat map of `NodeId -> GroupNode | KeyNode` representing the entire scene tree. |

> **Unknown top-level properties:** `deserializeDocument` ignores and strips unknown top-level keys when loading a file. External tools should not rely on custom top-level metadata surviving a round-trip through Keyboard Planner.

---

## 2. Core Data Types & Enumerations

### 2.1 `DecimalStr`

Every coordinate, dimension, pitch, inset, corner radius, font size, angle, and opacity in the schema is stored as a JSON **string** (`DecimalStr`), never a JSON number.

- **Validator rule:** Must be a non-empty, non-whitespace JSON string parseable as a finite decimal number by `decimal.js` (`!NaN`, `!Infinity`).
- **Recommended canonical format:** Base-10 decimal notation without leading/trailing whitespace (e.g. `"0"`, `"-0.25"`, `"19.05"`, `"4.1234567890123456789012345"`). Do not emit JSON numbers, `"-0"`, `"NaN"`, `"Infinity"`, or hex/octal prefixes.
- **Precision emitted by Keyboard Planner:** 30 significant digits (`ROUND_HALF_EVEN`), values with `|x| <= 1e-24` snapped to `"0"`, fixed decimal notation for exponents in `[-20, 25]`.
- **Numeric domain classes referenced below:**
  - `DecimalStr` (any finite): any finite signed decimal value.
  - `DecimalStr (> 0)`: strictly greater than `0`.
  - `DecimalStr (>= 0)`: greater than or equal to `0`.
  - `DecimalStr ([0, 1])`: inclusive range `0 <= v <= 1`.

### 2.2 `NodeId`

Non-empty UTF-8 string uniquely identifying a node within `nodes`.

- **Editor naming convention:** Root group uses `"root"`; subgroups use `"grp_<uuid>"`; keys use `"key_<uuid>"`. Any unique non-empty string is accepted by the validator.
- **Map key invariant:** For every `[mapKey, node]` entry in `nodes`, `node.id === mapKey` is strictly enforced.

### 2.3 Color Strings

Used by `canvasColor`, `keycapColor`, `defaultLegendStyle.color`, `positionLegendStyles[pos].color`, and `legends[pos].color`.

- **Validator rule:** Must be a JSON `string`.
- **Expected format:** 3-digit or 6-digit CSS hex string with `#` prefix (`"#RGB"` or `"#RRGGBB"`, case-insensitive, e.g., `"#e2e6ec"`, `"#F00"`). If a renderer cannot parse a hex string, Keyboard Planner falls back to RGB `(226, 230, 236)` (`#e2e6ec`).

### 2.4 Enumerations

All enum values are case-sensitive exact string literals:

| Enum Type | Allowed Values | Notes |
| --- | --- | --- |
| `SecondaryMode` | `"keytop"`, `"stepped"` | `"keytop"` extends both outer skirt and raised keytop (e.g., ISO / Big-Ass Enter); `"stepped"` extends only the outer skirt while keeping the raised keytop restricted to the base element (e.g., Stepped Caps Lock). |
| `KeytopShading` | `"flat"`, `"spherical"`, `"cylindrical"` | Surface-only visual shading style inside the raised keytop contour. |
| `HomingType` | `"none"`, `"bar"`, `"dot"`, `"scoop"` | Tactile homing indicator rendered on the keytop. |
| `LegendFontId` | `"google-sans-flex"`, `"inter"`, `"outfit"`, `"line-seed-jp"`, `"noto-sans"` | Curated self-hosted typeface ID (see table below). |
| `SwitchType` | `"Cherry MX"`, `"Kailh Choc V1 (CPG13500)"`, `"Kailh Choc V2 (CPG135301)"`, `"Gateron Low Profile 2.0"`, `"Gateron Low Profile 3.0"`, `"Alps SKCM/L"`, `"Omron B3G/-S"`, `"NMB Hi-Tek 725"` | Manufacturing switch footprint identifier. |
| `SwitchCutoutStyleId` | `"mx-14"`, `"choc-v1-13.8"`, `"choc-v1-14"`, `"choc-v2-14"`, `"glp2-14"`, `"glp3-14"`, `"alps-skcm"`, `"omron-b3gs"`, `"hitek-725"` | Plate switch cutout style identifier (compatibility-filtered by resolved `SwitchType`). |
| `PcbSwitchFootprintId` | `"mx"`, `"mx-hotswap"`, `"mx-skcm-hybrid"`, `"alps-skcm"`, `"choc-v1"`, `"choc-v1-hotswap"`, `"choc-v2"`, `"choc-v2-hotswap"`, `"glp2-oval"`, `"glp2-round"`, `"glp2-hotswap"`, `"glp3"`, `"glp3-hotswap"`, `"omron-b3g"`, `"hitek-725"` | `MX_V2i.pretty` KiCad 10 switch footprint identifier (compatibility-filtered by resolved `SwitchType`). |
| `StabilizerTypeId` | `"none"`, `"mx-basic"`, `"mx-small"`, `"mx-spec"`, `"costar"`, `"choc-v1"`, `"choc-v2-pcb"`, `"choc-v2-plate-a"`, `"choc-v2-plate-b"`, `"gateron-lp"`, `"alps-aek"`, `"alps-at101"`, `"hitek-725-4th"` | Plate & PCB stabilizer cutout/footprint type identifier (compatibility-filtered by resolved `SwitchType`). |
| `DiodeDirection` | `"col2row"`, `"row2col"` | Matrix diode polarity direction (`"col2row"` = cathode toward row; `"row2col"` = cathode toward column). |
| `DiodeFootprintId` | `"sod-123"`, `"sod-123w"`, `"do-35"` | Built-in KiCad 10 diode footprint choice (`D_SOD-123`, `Nexperia_CFP3_SOD-123W`, `D_DO-35_SOD27_P7.62mm_Horizontal`). |
| `PcbSide` | `"F.Cu"`, `"B.Cu"` | PCB copper layer side for diode placement. |
| `McuTemplateId` | `"none"`, `"ch32x035c8t6"`, `"rp2040"`, `"stm32f072cbt6"` | Selectable KiCad 10 MCU starter template. |
| `UsbTemplateId` | `"none"`, `"usb-type-c-31-m-12"`, `"usb-udb"` | Selectable KiCad 10 USB interface starter template. |
| `SwitchQuirkId` | `"mx-6u-offcenter"` | Per-key manufacturing quirk identifier passed to switch/stabilizer cutout and PCB placement generators. |
| `LegendPosition` | `"top-left"`, `"top-center"`, `"top-right"`, `"center-left"`, `"center-center"`, `"center-right"`, `"bottom-left"`, `"bottom-center"`, `"bottom-right"`, `"front-left"`, `"front-center"`, `"front-right"` | 12 legend slots (9 top-surface + 3 front-bevel). |

#### Legend Font Metadata (`LegendFontId`)

| `LegendFontId` | Display Label | Primary Family | Weight |
| --- | --- | --- | --- |
| `"google-sans-flex"` | Google Sans Flex (Rounded) | `Google Sans Flex Rounded` | `500` |
| `"inter"` | Inter | `Inter` | `500` |
| `"outfit"` | Outfit | `Outfit` | `500` |
| `"line-seed-jp"` | LINE Seed JP | `LINE Seed JP` | `400` |
| `"noto-sans"` | Noto Sans (International) | `Noto Sans` | `500` |

#### 12-Slot Legend Layout (`LegendPosition`)

```text
+--------------------------------------------+
| top-left       top-center        top-right |
|                                            |  <- Top keytop surface
| center-left   center-center   center-right |     (keytopLocalBoundsMm)
|                                            |
| bottom-left   bottom-center   bottom-right |
+--------------------------------------------+
| front-left    front-center     front-right |  <- Front skirt bevel
+--------------------------------------------+     (between keytop bottom & keycap skirt bottom)
```

---

## 3. Tree Structure & Strict Validation Rules

The document stores a strict rooted tree inside `nodes`:

1. `nodes[rootGroupId]` MUST exist and have `type: "group"` and `parentId: null`.
2. Every other node (`id !== rootGroupId`) MUST have a non-empty string `parentId`.
3. **Key/ID match:** For every entry `nodes[k]`, `nodes[k].id === k`.
4. **Bidirectional parent/child consistency:**
   - Every ID listed in a group's `childIds` MUST exist in `nodes` and have `child.parentId === group.id`.
   - Every node other than `rootGroupId` MUST appear in its parent's `childIds` **exactly once**.
5. **Acyclic & connected:** Starting from `rootGroupId` and walking `childIds` recursively must visit every node in `nodes` exactly once. Cycles, duplicate child references, missing child references, and unreachable orphan nodes are all **rejected**.
6. **Root `geometry` completeness:** On the root group (`id === rootGroupId`), `geometry` MUST be present and contain all 8 `GridGeometry` fields. On subgroups, `geometry` is optional and may specify any subset of fields.
7. **Layer / traversal order:** The order of IDs in `childIds` is significant for layer listing and depth-first traversal (`collectDescendantKeyIds`).

> **Validator-required vs. Editor-emitted on Root:** `deserializeDocument` strictly requires `geometry` (all 8 fields) on the root group, while `keytop`, `keycapColor`, `legendFont`, `defaultLegendStyle`, `positionLegendStyles`, and `switchType` are technically optional and fall back to built-in defaults (Section 5.5) if omitted. Keyboard Planner itself always emits all of them on the root group (see `createRootGroup` in `src/model/defaults.ts`), and external generators are encouraged to do the same for explicitness.

---

## 4. Node & Sub-Object Schemas

### 4.1 `GroupNode` (`type: "group"`)

A group establishes a local coordinate frame (with its own grid pitch, origin, and rotation pivot) and provides inheritable physical, cosmetic, and manufacturing defaults for all descendant groups and keys. Groups may be arbitrarily nested.

| Field | Type | Required | Domain / Unit | Semantics |
| --- | --- | --- | --- | --- |
| `type` | `"group"` | **Yes** | literal | Discriminator. |
| `id` | `NodeId` | **Yes** | non-empty string | Must equal its key in `nodes`. |
| `parentId` | `NodeId \| null` | **Yes** | `null` on root; non-empty `NodeId` on subgroups | Enclosing group ID. |
| `name` | `string` | **Yes** | any string | Display name (e.g., `"Keyboard"`, `"Alphanumerics"`, `"Right Thumb"`). |
| `locked` | `boolean` | **Yes** | boolean | Prevents editing in UI; inherits via logical OR to descendants. |
| `childIds` | `NodeId[]` | **Yes** | array of `NodeId` | Ordered direct children (subgroups and/or keys). |
| `parentOriginX` | `DecimalStr` | **Yes** | finite, **parent group `U`** | X offset of this group's local `(0, 0)` in its parent group's unit grid. Zeroed/unused on root. |
| `parentOriginY` | `DecimalStr` | **Yes** | finite, **parent group `U`** | Y offset of this group's local `(0, 0)` in its parent group's unit grid. Zeroed/unused on root. |
| `rotationOriginX` | `DecimalStr` | **Yes** | finite, **this group's local `U`** | X coordinate of the group's rotation pivot in its own local grid (travels with `parentOrigin`). Zeroed/unused on root. |
| `rotationOriginY` | `DecimalStr` | **Yes** | finite, **this group's local `U`** | Y coordinate of the group's rotation pivot in its own local grid (travels with `parentOrigin`). Zeroed/unused on root. |
| `rotationAngle` | `DecimalStr` | **Yes** | finite, **degrees CW** | Group rotation around `(rotationOriginX, rotationOriginY)`. Zeroed/unused on root. |
| `ignoreCollisions` | `boolean` | **Yes** | boolean | Excludes all descendant keys from collision/clearance checks (logical OR, including root). |
| `geometry` | `GridGeometry` (root) / `Partial<GridGeometry>` (subgroup) | **Yes on root**; No on subgroups | object | Per-group pitch (`pitchX`, `pitchY`) and inheritable keycap skirt sizing/fillets. |
| `opacity` | `DecimalStr` | **Yes** | `[0, 1]` | Visual opacity multiplier for all descendants (`"1"` = opaque). |
| `keycapColor` | `string` | No | CSS hex color | Inheritable keycap surface color (skirt/stroke shades are derived from this). |
| `legendFont` | `LegendFontId` | No | enum | Inheritable legend typeface. |
| `defaultLegendStyle` | `LegendStyle` | No | object | Inheritable fallback legend `fontSize` / `color` for all 12 positions. May be `{}`. |
| `positionLegendStyles` | `Partial<Record<LegendPosition, LegendStyle>>` | No | object | Inheritable per-slot legend style overrides (e.g., smaller `"bottom-left"` sublegends). |
| `keytop` | `Partial<KeytopSettings>` | No | object | Inheritable raised-keytop inset, corner radius, and shading settings. |
| `ignoreForManufacturing` | `boolean` | **Yes** | boolean | Excludes descendants from manufacturing outputs (plates/PCBs/BOM). **Ignored when set on root group**; non-overridable OR on subgroups. |
| `switchType` | `SwitchType` | No | enum | Inheritable physical switch type. |
| `switchCutoutStyle` | `SwitchCutoutStyleId` | No | enum | Inheritable plate switch cutout style (ignored during resolution if incompatible with resolved `switchType`). |
| `switchRotation` | `DecimalStr` | No | finite, **degrees CW** | Inheritable switch-only rotation applied after `autoOriented` in both plate cutouts and PCB switch footprints (default `"0"`; does not rotate stabilizers). |
| `pcbFootprintType` | `PcbSwitchFootprintId` | No | enum | Inheritable KiCad `MX_V2i` switch footprint (ignored during resolution if incompatible with resolved `switchType`). |
| `stabilizerType` | `StabilizerTypeId` | No | enum | Inheritable plate & PCB stabilizer type (ignored during resolution if incompatible with resolved `switchType`). |
| `stabilizerRotation` | `DecimalStr` | No | finite, **degrees CW** | Inheritable stabilizer rotation relative to the key (default `"0"`; e.g., `"180"` flips wire north ↔ south). |
| `diodeDirection` | `DiodeDirection` | No | enum | Inheritable group-level matrix diode direction (`"col2row"` default on root, or `"row2col"`). |

### 4.2 `KeyNode` (`type: "key"`)

A key defines a single switch position (at the center of its base element) and keycap geometry in its parent group's local unit frame.

| Field | Type | Required | Domain / Unit | Semantics |
| --- | --- | --- | --- | --- |
| `type` | `"key"` | **Yes** | literal | Discriminator. |
| `id` | `NodeId` | **Yes** | non-empty string | Must equal its key in `nodes`. |
| `parentId` | `NodeId` | **Yes** | non-empty string | ID of enclosing `GroupNode`. |
| `locked` | `boolean` | **Yes** | boolean | Prevents editing in UI (combined via OR with ancestors). |
| `x` | `DecimalStr` | **Yes** | finite, **parent group `U`** | Upper-left X coordinate of the unrotated base element. |
| `y` | `DecimalStr` | **Yes** | finite, **parent group `U`** | Upper-left Y coordinate of the unrotated base element. |
| `width` | `DecimalStr` | **Yes** | `> 0`, **parent group `U`** | Width of the base element. |
| `height` | `DecimalStr` | **Yes** | `> 0`, **parent group `U`** | Height of the base element. |
| `rotation` | `DecimalStr` | **Yes** | finite, **degrees CW** | Individual key rotation around the **base element center** (switch/stem center). |
| `secondary` | `SecondaryElement` | No | object | Optional secondary rectangle for L-shaped (`"keytop"`) or stepped (`"stepped"`) keys. |
| `keycapSize` | `Partial<KeycapSizeSettings>` | No | object | Per-key overrides for keycap skirt inset and corner fillets (cannot override pitch). |
| `ignoreCollisions` | `boolean` | **Yes** | boolean | Excludes this key from collision/clearance checks (combined via OR with ancestors). |
| `keycapColor` | `string` | No | CSS hex color | Per-key override of keycap color. |
| `opacity` | `DecimalStr` | **Yes** | `[0, 1]` | Visual opacity multiplier (multiplied with all ancestor group opacities). |
| `legendFont` | `LegendFontId` | No | enum | Per-key override of legend typeface. |
| `defaultLegendStyle` | `LegendStyle` | No | object | Per-key default legend `fontSize` / `color` (takes priority over ancestor `positionLegendStyles`; see Section 5.2). May be `{}`. |
| `legends` | `Partial<Record<LegendPosition, LegendSlot>>` | **Yes** | object | Map of legend positions to `LegendSlot` objects. Use `{}` when the key has no legends. |
| `keytop` | `Partial<KeytopSettings>` | No | object | Per-key overrides of raised-keytop settings. |
| `homing` | `HomingType` | **Yes** | enum | Homing indicator (`"none"`, `"bar"`, `"dot"`, or `"scoop"`). |
| `ignoreForManufacturing` | `boolean` | **Yes** | boolean | Marks non-switch decorative/informational elements (e.g., layout title plaques, blockers). Combined via OR with non-root ancestor groups. |
| `switchType` | `SwitchType` | No | enum | Per-key override of physical switch type. |
| `switchCutoutStyle` | `SwitchCutoutStyleId` | No | enum | Per-key override of plate switch cutout style. |
| `switchRotation` | `DecimalStr` | No | finite, **degrees CW** | Per-key override of switch-only manufacturing rotation (applied after `autoOriented`). |
| `pcbFootprintType` | `PcbSwitchFootprintId` | No | enum | Per-key override of KiCad `MX_V2i` switch footprint. |
| `stabilizerType` | `StabilizerTypeId` | No | enum | Per-key override of plate & PCB stabilizer type. |
| `stabilizerRotation` | `DecimalStr` | No | finite, **degrees CW** | Per-key override of stabilizer rotation relative to the key. |
| `disableAutoOrient` | `boolean` | No | boolean | Per-key flag (default `false`). When `true`, disables automatic `+90°` CW manufacturing rotation on vertical keys (`height > width` in `U`). |
| `switchQuirks` | `SwitchQuirkId[]` | No | array of enum | Per-key list of edge-case manufacturing quirks (deduplicated & sorted; e.g. `["mx-6u-offcenter"]`). |
| `matrixRow` | `integer` | No | integer `>= 0` | Per-key electrical matrix row index (`0`-indexed) for PCB wiring/export. |
| `matrixCol` | `integer` | No | integer `>= 0` | Per-key electrical matrix column index (`0`-indexed) for PCB wiring/export. |

### 4.3 Sub-Object Definitions

#### `GridGeometry` (`GroupNode.geometry`) & `KeycapSizeSettings` (`KeyNode.keycapSize`)

`GridGeometry` contains `pitchX` and `pitchY` plus all 6 `KeycapSizeSettings` fields. Keys only accept `KeycapSizeSettings` (pitch is strictly group-level).

| Field | Available On | Type | Domain / Unit | Default | Semantics |
| --- | --- | --- | --- | --- | --- |
| `pitchX` | Group only | `DecimalStr` | `> 0`, **mm / U** | `"19.05"` | Horizontal physical unit pitch. |
| `pitchY` | Group only | `DecimalStr` | `> 0`, **mm / U** | `"19.05"` | Vertical physical unit pitch. |
| `insetX` | Group & Key | `DecimalStr` | `>= 0`, **mm** | `"0.475"` | Keycap skirt inward inset from unit bounds on left and right edges (total X shrinkage = `2 * insetX`). |
| `insetY` | Group & Key | `DecimalStr` | `>= 0`, **mm** | `"0.475"` | Keycap skirt inward inset from unit bounds on top and bottom edges. **Ignored when resolved `insetYLinked` is `true`**. |
| `insetYLinked` | Group & Key | `boolean` | boolean | `true` | When `true`, effective `insetY` equals effective `insetX`. |
| `outerCornerRadius` | Group & Key | `DecimalStr` | `>= 0`, **mm** | `"0.5"` | Circular fillet radius for convex (outer) corners of the keycap skirt. |
| `innerCornerRadius` | Group & Key | `DecimalStr` | `>= 0`, **mm** | `"0.5"` | Circular fillet radius for concave (inner) corners (e.g., the inner notch of an L-shaped key). **Ignored when resolved `innerRadiusLinked` is `true`**. |
| `innerRadiusLinked` | Group & Key | `boolean` | boolean | `true` | When `true`, effective `innerCornerRadius` equals effective `outerCornerRadius`. |

#### `KeytopSettings` (`GroupNode.keytop` / `KeyNode.keytop`)

Defines the raised keytop surface inset inward from the **keycap skirt** (not from the unit bounds).

| Field | Type | Domain / Unit | Default | Semantics |
| --- | --- | --- | --- | --- |
| `sideInset` | `DecimalStr` | `>= 0`, **mm** | `"2.6"` | Inward distance from left and right keycap skirt edges to keytop edges. |
| `topInset` | `DecimalStr` | `>= 0`, **mm** | `"0.5"` | Inward distance from top keycap skirt edge to keytop top edge. |
| `bottomInset` | `DecimalStr` | `>= 0`, **mm** | `"3.5136"` | Inward distance from bottom keycap skirt edge to keytop bottom edge (defines front bevel height). |
| `cornerRadius` | `DecimalStr` | `>= 0`, **mm** | `"1.325"` | Circular fillet radius for convex (outer) corners of the raised keytop. (Concave keytop corners use effective `innerCornerRadius`.) |
| `shading` | `KeytopShading` | enum | `"flat"` | Surface shading style (`"flat"`, `"spherical"`, or `"cylindrical"`). |

#### `SecondaryElement` (`KeyNode.secondary`)

When present, **all 5 fields are required**. The secondary rectangle is defined in the key's own local unit frame relative to the base element's upper-left corner `(0, 0)` (which sits at `(key.x, key.y)` in parent-group `U`).

| Field | Type | Domain / Unit | Semantics |
| --- | --- | --- | --- |
| `mode` | `SecondaryMode` | `"keytop" \| "stepped"` | `"keytop"` includes the secondary region in the raised keytop; `"stepped"` includes it in unit bounds and skirt only (raised keytop remains on base element only). |
| `width` | `DecimalStr` | `> 0`, **parent group `U`** | Width of the secondary rectangle. |
| `height` | `DecimalStr` | `> 0`, **parent group `U`** | Height of the secondary rectangle. |
| `offsetX` | `DecimalStr` | finite, **parent group `U`** | X offset of the secondary rectangle's upper-left corner from the base element's upper-left corner. |
| `offsetY` | `DecimalStr` | finite, **parent group `U`** | Y offset of the secondary rectangle's upper-left corner from the base element's upper-left corner. |

**Built-in special key definitions (`SPECIAL_KEY_PRESETS`):**

| Preset | Base (`width × height`) | `secondary.mode` | `secondary.width × height` | `secondary.offsetX, offsetY` | Stem Center (key-local `U`) |
| --- | --- | --- | --- | --- | --- |
| **ISO Enter** | `1.25 × 2` | `"keytop"` | `1.5 × 1` | `"-0.25", "0"` | `(0.625, 1.0)` |
| **Big-Ass Enter** | `1.5 × 2` | `"keytop"` | `2.25 × 1` | `"-0.75", "1"` | `(0.75, 1.0)` |
| **Stepped Caps Lock** | `1.25 × 1` | `"stepped"` | `1.75 × 1` | `"0", "0"` | `(0.625, 0.5)` |
| **Center-Stepped 1.5U** | `1 × 1` | `"stepped"` | `1.5 × 1` | `"-0.25", "0"` | `(0.5, 0.5)` |

#### `LegendStyle` & `LegendSlot`

- **`LegendStyle`** (`defaultLegendStyle`, `positionLegendStyles[pos]`):
  - `fontSize`?: `DecimalStr (> 0)` — legend font height in **mm**.
  - `color`?: `string` — CSS hex text color.
- **`LegendSlot`** (`KeyNode.legends[pos]`):
  - `text`: `string` (**required**) — legend text. Both real newlines (`"\n"`, `"\r\n"`) and literal two-character `"\\n"` sequences are interpreted as forced line breaks. Empty strings (`""`) may appear in exported files and render nothing.
  - `fontSize`?: `DecimalStr (> 0)` — per-slot font size override in **mm**.
  - `color`?: `string` — per-slot text color override.

---

## 5. Inheritance & Attribute Resolution Rules

Every key resolves its effective attributes by walking its **ancestor chain** `[key, parentGroup, ..., rootGroup]`.

### 5.1 Standard Nearest-Override Inheritance

For the following properties, walk from the inspected node up to `rootGroup` and take the **first defined (`!== undefined`)** value; if none is defined anywhere in the chain, use the built-in fallback default:

| Property | Searched On | Fallback Default |
| --- | --- | --- |
| `pitchX`, `pitchY` | Ancestor **groups only** (`group.geometry.*`) | `"19.05"`, `"19.05"` |
| `insetX`, `insetY`, `insetYLinked`, `outerCornerRadius`, `innerCornerRadius`, `innerRadiusLinked` | Key (`key.keycapSize.*`) → Groups (`group.geometry.*`) | `"0.475"`, `"0.475"`, `true`, `"0.5"`, `"0.5"`, `true` |
| `keytop.sideInset`, `topInset`, `bottomInset`, `cornerRadius`, `shading` | Key (`key.keytop.*`) → Groups (`group.keytop.*`) | `"2.6"`, `"0.5"`, `"3.5136"`, `"1.325"`, `"flat"` |
| `keycapColor` | Key → Groups | `"#e2e6ec"` |
| `legendFont` | Key → Groups | `"google-sans-flex"` |
| `switchType` | Key → Groups | `"Cherry MX"` |
| `switchCutoutStyle` | Key → Groups *(compatibility-filtered by resolved `switchType`)* | Switch default (`"mx-14"`, `"choc-v1-13.8"`, `"choc-v2-14"`, `"glp2-14"`, `"glp3-14"`, `"alps-skcm"`, `"omron-b3gs"`, `"hitek-725"`) |
| `switchRotation` | Key → Groups | `"0"` |
| `pcbFootprintType` | Key → Groups *(compatibility-filtered by resolved `switchType`)* | Switch default (`"mx"`, `"choc-v1"`, `"choc-v2"`, `"glp2-oval"`, `"glp3"`, `"alps-skcm"`, `"omron-b3g"`, `"hitek-725"`) |
| `stabilizerType` | Key → Groups *(compatibility-filtered by resolved `switchType`)* | Switch default (`"mx-basic"` for Cherry MX, `"choc-v1"` for Kailh Choc V1, `"choc-v2-plate-b"` for Kailh Choc V2, `"gateron-lp"` for Gateron Low Profile 2.0 / 3.0, `"alps-aek"` for Alps SKCM/L, `"alps-at101"` for Omron B3G/-S, `"hitek-725-4th"` for Hi-Tek 725) |
| `stabilizerRotation` | Key → Groups | `"0"` |
| `diodeDirection` | Ancestor **groups only** | `"col2row"` |

#### Linked-Field Post-Processing (Important!)

Each of the 6 `KeycapSizeSettings` fields is inherited **independently**, and then the linked-field rules are applied to the resolved values:

```text
effective.insetY            = resolved.insetYLinked      ? resolved.insetX            : resolved.insetY
effective.innerCornerRadius = resolved.innerRadiusLinked ? resolved.outerCornerRadius : resolved.innerCornerRadius
```

> **Pitfall:** If a subgroup or key sets `insetY: "0.3"` without also setting `insetYLinked: false`, and an ancestor (such as root) has `insetYLinked: true`, then `effective.insetY` will still equal `effective.insetX`, ignoring `"0.3"`. Always set `insetYLinked: false` when specifying an independent `insetY`, and `innerRadiusLinked: false` when specifying an independent `innerCornerRadius`.

### 5.2 Legend Style Resolution Precedence

For each `LegendPosition` `pos` and each style field `F ∈ { fontSize, color }`, resolution follows this exact 5-step priority order:

1. **`key.legends[pos]?.[F]`** — key's per-slot override
2. **`key.defaultLegendStyle?.[F]`** — key's own default legend style *(note: takes precedence over ancestor `positionLegendStyles`)*
3. **Nearest ancestor group's `group.positionLegendStyles?.[pos]?.[F]`** — walking from direct parent up to root
4. **Nearest ancestor group's `group.defaultLegendStyle?.[F]`** — walking from direct parent up to root
5. **Built-in fallback:** `"3.4"` mm for `fontSize`, `"#1e2430"` for `color`

### 5.3 Multiplicative Opacity

```text
effectiveOpacity = Π_{n in [key, ...ancestorGroups]} clamp(D(n.opacity), 0, 1)
```

For example, a key with `opacity: "0.5"` inside a subgroup with `opacity: "0.5"` inside a root with `opacity: "0.5"` has `effectiveOpacity = 0.125`.

### 5.4 Logical-OR Boolean Flags (Non-Overridable Downward)

| Effective Flag | Rule | Root Group Included? |
| --- | --- | --- |
| `effectiveLocked` | `true` if the key OR **any** ancestor group has `locked: true`. | **Yes** |
| `effectiveIgnoreCollisions` | `true` if the key OR **any** ancestor group has `ignoreCollisions: true`. | **Yes** |
| `effectiveIgnoreForManufacturing` | `true` if the key OR **any non-root** ancestor group has `ignoreForManufacturing: true`. | **No** (`root.ignoreForManufacturing` is ignored) |

A key with `ignoreForManufacturing: false` inside a subgroup with `ignoreForManufacturing: true` **still resolves to `true`**.

### 5.5 Built-In Defaults & Reference Presets

| Constant | Value |
| --- | --- |
| `DEFAULT_CANVAS_COLOR` | `"#1e1e1e"` |
| `DEFAULT_KEYCAP_COLOR` | `"#e2e6ec"` |
| `DEFAULT_LEGEND_COLOR` | `"#1e2430"` |
| `DEFAULT_LEGEND_FONT_SIZE` | `"3.4"` (mm) |
| `DEFAULT_LEGEND_FONT` | `"google-sans-flex"` |
| `DEFAULT_SWITCH_TYPE` | `"Cherry MX"` |
| Pitch presets | Standard `19.05 × 19.05`, Choc V1 Wide `18 × 17`, Metric `19 × 19`, 356 Mini `18.9 × 18.9` (mm) |
| Keycap inset presets | Standard `0.475 × 0.475`, Choc Narrow `0.25 × 0.25` (mm) |
| Keytop presets | Default (`side: 2.6, top: 0.5, bottom: 3.5136, r: 1.325`), Cherry (`side: 3, top: 0.5, bottom: 3.6, r: 1.375`) (mm) |

---

## 6. Coordinate System, Transforms & Physical Geometry

### 6.1 Coordinate System & Rigid 2D Transform Convention

- **World frame:** Root group's local millimeter frame. `+X` points right, `+Y` points down.
- **Angles:** Degrees, **positive = clockwise** in Y-down coordinates, normalized to `(-180, 180]`.
- **Rigid 2D transform `T = (angleDeg, cos, sin, tx, ty)`** maps a point `(x, y)` in mm to:

```text
x' = cos(θ) * x - sin(θ) * y + tx
y' = sin(θ) * x + cos(θ) * y + ty
```

- **Composition `outer ∘ inner`:**

```text
θ  = normalize_(-180,180](outer.θ + inner.θ)
tx = outer.cos * inner.tx - outer.sin * inner.ty + outer.tx
ty = outer.sin * inner.tx + outer.cos * inner.ty + outer.ty
```

> **Cardinal angle exactness:** Keyboard Planner evaluates `sin`/`cos` at exact multiples of `90°` (`0°`, `±90°`, `±180°`, `±270°`) as exact `0`, `1`, `-1` without trigonometric residue.

### 6.2 Group Local-to-Parent & Group-to-World Transforms

For the root group (`parentId === null`), `T_root_to_world = Identity`.

For any subgroup `G` with parent `P`:
- Let `(gpx, gpy)` be `G`'s effective `(pitchX, pitchY)` in `mm`.
- Let `(ppx, ppy)` be `P`'s effective `(pitchX, pitchY)` in `mm`.
- Convert origins to `mm` **before** rotating:
  - `pxMm = G.parentOriginX * ppx`, `pyMm = G.parentOriginY * ppy` *(in parent `P`'s grid)*
  - `rxMm = G.rotationOriginX * gpx`, `ryMm = G.rotationOriginY * gpy` *(in group `G`'s own grid)*
- Let `θ = normalize(G.rotationAngle)`, `c = cos(θ)`, `s = sin(θ)`.
- Then a point `p_local` (in `G`'s local `mm`) maps into `P`'s local `mm` by:

```text
p_parent = R(θ) * (p_local - rotOrigin_mm) + rotOrigin_mm + parentOrigin_mm
```

Equivalently, `T_{G -> P}` has angle `θ` and translation:

```text
tx = rxMm + pxMm - (c * rxMm - s * ryMm)
ty = ryMm + pyMm - (s * rxMm + c * ryMm)
```

Walking up from `G` to `root` gives `T_{G -> world} = T_{parent(G) -> world} ∘ T_{G -> parent(G)}`.

### 6.3 Key-to-World Transform & Switch/Stem Center

Let `K` be a key inside parent group `P` with effective pitch `(px, py)` in `mm`.

- **Key-local `mm` frame:** `(0, 0)` is the upper-left corner of `K`'s base element.
- **Base dimensions in `mm`:** `baseW = K.width * px`, `baseH = K.height * py`.
- **Switch/stem center in key-local `mm`:** `(cx, cy) = (baseW / 2, baseH / 2)`.
- **Switch/stem center in parent-group `mm`:**

```text
stemParentX = (K.x + K.width  / 2) * px
stemParentY = (K.y + K.height / 2) * py
```

- **Key-to-parent rigid transform `T_{K -> P}`** (pivots around base center with angle `α = normalize(K.rotation)`):

```text
tx = stemParentX - (cos(α) * cx - sin(α) * cy)
ty = stemParentY - (sin(α) * cx + cos(α) * cy)
```

- **Key-to-world rigid transform:** `T_{K -> world} = T_{P -> world} ∘ T_{K -> P}`.
- **Exact world-space switch/stem center (mm):**

```text
stemWorld = applyTransform(T_{P -> world}, (stemParentX, stemParentY))
```

- **World-space switch rotation (degrees CW):** `T_{K -> world}.angleDeg` (i.e. `normalize(T_{P -> world}.angleDeg + K.rotation)`).

> **Note for KiCad / PCB / Plate exporters:** `stemWorld` is in Y-down coordinates (matching KiCad PCB `.kicad_pcb` natively, where +X is right and +Y is down; check sign convention for rotation: KiCad PCB footprint rotation is counter-clockwise in Y-down, so `kicad_angle = -worldRotationDeg`). For Y-up CAD formats (e.g., DXF / FreeCAD / Fusion), negate Y (`y_cad = -stemWorld.y`) and adjust rotation accordingly.

### 6.4 Key Outline & Contour Derivation Pipeline

In key-local `mm` coordinates (before applying `T_{K -> world}`):

1. **Base & Secondary Rectangles:**
   - `baseRect = [0, 0, K.width * px, K.height * py]`
   - If `K.secondary` is present:
     `secRect = [ox * px, oy * py, (ox + sw) * px, (oy + sh) * py]`
2. **Unit Bounds (`unitContours`):**
   - Exact boolean union of `[baseRect]` (or `[baseRect, secRect]` if `secondary` is present) into clockwise Y-down orthogonal polygon(s) (interior is always to the right of each directed edge).
   - Used for `"unit"` collision checking (zero overlap tolerance).
3. **Keycap Outer Skirt (`keycapContours`):**
   - Inset each unit polygon inward by `left = right = effective.insetX`, `top = bottom = effective.insetY`.
   - Apply circular arc fillets: convex/outer corners (`cross(e_in, e_out) > 0`) use `effective.outerCornerRadius`; concave/inner corners (`cross < 0`) use `effective.innerCornerRadius`. Each corner radius is clamped to `min(r, inEdgeLen / 2, outEdgeLen / 2)`.
   - Used for `"keycap"` clearance checking (against configurable minimum clearance, default `0.35 mm`).
4. **Raised Keytop Surface (`keytopContours`):**
   - Source polygon before keytop inset:
     - If `K.secondary?.mode === "keytop"`: use the **unioned keycap skirt polygon** (step 3, pre-fillet).
     - Otherwise (no secondary, OR `K.secondary.mode === "stepped"`): use only the **inset base rectangle** (`inset(baseRect, insetX, insetY)`).
   - Inset the source polygon by `left = right = keytop.sideInset`, `top = keytop.topInset`, `bottom = keytop.bottomInset`.
   - Apply circular arc fillets: convex corners use `keytop.cornerRadius`; concave corners use `effective.innerCornerRadius`.
5. **Edge-collapse safeguard:** When insetting any orthogonal polygon, X and Y insets are independently scaled down if necessary so no edge shrinks below `min(0.05 mm, origEdgeLen * 0.25)`.
6. **Transform to world `mm`:** Apply `T_{K -> world}` to all contour vertices, arc centers, and arc angles (`angle + worldRotationRad`).

### 6.5 Legend Placement & Wrapping Rules (for Renderers)

- Let `kt` be the key-local axis-aligned bounding box of the keytop polygon(s) (`keytopLocalBoundsMm`), and `kc` be the key-local AABB of the keycap skirt (`keycapLocalBoundsMm`).
- Inner padding on top surface: `padX = min(0.95, ktWidth * 0.1)`, `padY = min(0.85, ktHeight * 0.1)`.
- Top 9 positions align to `{left, centerX, right} × {top, centerY, bottom}` inside `kt` inset by `(padX, padY)`, with `maxWidthMm = max(2, ktWidth - 2 * padX)`.
- Front 3 positions (`front-*`) sit vertically centered on the front bevel (`frontBevelH = max(0.6, kc.maxY - kt.maxY)`, `y = kt.maxY + frontBevelH * 0.52`), with effective font size scaled to `min(rawFontSize * 0.72, frontBevelH * 0.72)`.
- Minimum font size is clamped to `1.0 mm`.
- Line wrapping follows CSS `overflow-wrap: break-word` (never horizontally squishes glyphs), respects explicit `\n` and literal `\\n` line breaks, and uses a line height of `1.18 * fontSizeMm`.

---

## 7. Formal JSON Schema (Draft 2020-12)

The schema below captures all structural, type, enum, and string-format constraints of `.kbplan.json` (`schemaVersion: 1`).

> **Note on cross-field invariants:** JSON Schema alone cannot enforce numeric range comparisons on stringified decimals (`> 0`, `>= 0`, `[0, 1]`), root-specific `parentId: null` + complete `geometry`, `nodes[k].id === k`, bidirectional `parentId`/`childIds` symmetry, or tree acyclicity / zero orphans. Validators must verify those rules (listed in Sections 2.1, 3, and 4) in addition to schema matching.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://kbplan.ai03.com/schemas/kbplan-v1.schema.json",
  "title": "Keyboard Planner Document (v1)",
  "type": "object",
  "required": ["tool", "schemaVersion", "name", "rootGroupId", "nodes"],
  "additionalProperties": false,
  "properties": {
    "tool": { "const": "ai03-kb-planner" },
    "schemaVersion": { "const": 1 },
    "name": { "type": "string" },
    "canvasColor": { "type": "string" },
    "pcbGen": { "$ref": "#/$defs/PcbGenSettingsPartial" },
    "rootGroupId": { "type": "string", "minLength": 1 },
    "nodes": {
      "type": "object",
      "minProperties": 1,
      "additionalProperties": {
        "oneOf": [
          { "$ref": "#/$defs/GroupNode" },
          { "$ref": "#/$defs/KeyNode" }
        ]
      }
    }
  },
  "$defs": {
    "DecimalStr": {
      "type": "string",
      "pattern": "^[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?$",
      "description": "Base-10 finite decimal string (30 significant digits recommended)."
    },
    "NodeId": {
      "type": "string",
      "minLength": 1
    },
    "KeytopShading": {
      "type": "string",
      "enum": ["flat", "spherical", "cylindrical"]
    },
    "HomingType": {
      "type": "string",
      "enum": ["none", "bar", "dot", "scoop"]
    },
    "SecondaryMode": {
      "type": "string",
      "enum": ["keytop", "stepped"]
    },
    "LegendFontId": {
      "type": "string",
      "enum": ["google-sans-flex", "inter", "outfit", "line-seed-jp", "noto-sans"]
    },
    "SwitchType": {
      "type": "string",
      "enum": [
        "Cherry MX",
        "Kailh Choc V1 (CPG13500)",
        "Kailh Choc V2 (CPG135301)",
        "Gateron Low Profile 2.0",
        "Gateron Low Profile 3.0",
        "Alps SKCM/L",
        "Omron B3G/-S",
        "NMB Hi-Tek 725"
      ]
    },
    "SwitchCutoutStyleId": {
      "type": "string",
      "enum": [
        "mx-14",
        "choc-v1-13.8",
        "choc-v1-14",
        "choc-v2-14",
        "glp2-14",
        "glp3-14",
        "alps-skcm",
        "omron-b3gs",
        "hitek-725"
      ]
    },
    "StabilizerTypeId": {
      "type": "string",
      "enum": [
        "none",
        "mx-basic",
        "mx-small",
        "mx-spec",
        "costar",
        "choc-v1",
        "choc-v2-pcb",
        "choc-v2-plate-a",
        "choc-v2-plate-b",
        "gateron-lp",
        "alps-aek",
        "alps-at101",
        "hitek-725-4th"
      ]
    },
    "SwitchQuirkId": {
      "type": "string",
      "enum": ["mx-6u-offcenter"]
    },
    "PcbSwitchFootprintId": {
      "type": "string",
      "enum": [
        "mx",
        "mx-hotswap",
        "mx-skcm-hybrid",
        "alps-skcm",
        "choc-v1",
        "choc-v1-hotswap",
        "choc-v2",
        "choc-v2-hotswap",
        "glp2-oval",
        "glp2-round",
        "glp2-hotswap",
        "glp3",
        "glp3-hotswap",
        "omron-b3g",
        "hitek-725"
      ]
    },
    "DiodeDirection": {
      "type": "string",
      "enum": ["col2row", "row2col"]
    },
    "DiodeFootprintId": {
      "type": "string",
      "enum": ["sod-123", "sod-123w", "do-35"]
    },
    "PcbSide": {
      "type": "string",
      "enum": ["F.Cu", "B.Cu"]
    },
    "McuTemplateId": {
      "type": "string",
      "enum": ["none", "ch32x035c8t6", "rp2040", "stm32f072cbt6"]
    },
    "UsbTemplateId": {
      "type": "string",
      "enum": ["none", "usb-type-c-31-m-12", "usb-udb"]
    },
    "DiodePlacementSpec": {
      "type": "object",
      "required": ["offsetXMm", "offsetYMm", "rotationDeg", "side"],
      "additionalProperties": false,
      "properties": {
        "offsetXMm": { "$ref": "#/$defs/DecimalStr" },
        "offsetYMm": { "$ref": "#/$defs/DecimalStr" },
        "rotationDeg": { "$ref": "#/$defs/DecimalStr" },
        "side": { "$ref": "#/$defs/PcbSide" }
      }
    },
    "PcbGenSettingsPartial": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "mcuTemplate": { "$ref": "#/$defs/McuTemplateId" },
        "usbTemplate": { "$ref": "#/$defs/UsbTemplateId" },
        "diodeFootprint": { "$ref": "#/$defs/DiodeFootprintId" },
        "edgeCutsEnabled": { "type": "boolean" },
        "edgeCutsPaddingMm": { "$ref": "#/$defs/DecimalStr" },
        "useLocalGroupOrientation": { "type": "boolean" },
        "deduplicateSwitches": { "type": "boolean" },
        "deduplicateStabilizers": { "type": "boolean" },
        "diodePlacements": {
          "type": "object",
          "additionalProperties": { "$ref": "#/$defs/DiodePlacementSpec" }
        }
      }
    },
    "KeycapSizeSettingsPartial": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "insetX": { "$ref": "#/$defs/DecimalStr" },
        "insetY": { "$ref": "#/$defs/DecimalStr" },
        "insetYLinked": { "type": "boolean" },
        "outerCornerRadius": { "$ref": "#/$defs/DecimalStr" },
        "innerCornerRadius": { "$ref": "#/$defs/DecimalStr" },
        "innerRadiusLinked": { "type": "boolean" }
      }
    },
    "GridGeometryPartial": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "pitchX": { "$ref": "#/$defs/DecimalStr" },
        "pitchY": { "$ref": "#/$defs/DecimalStr" },
        "insetX": { "$ref": "#/$defs/DecimalStr" },
        "insetY": { "$ref": "#/$defs/DecimalStr" },
        "insetYLinked": { "type": "boolean" },
        "outerCornerRadius": { "$ref": "#/$defs/DecimalStr" },
        "innerCornerRadius": { "$ref": "#/$defs/DecimalStr" },
        "innerRadiusLinked": { "type": "boolean" }
      }
    },
    "KeytopSettingsPartial": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "sideInset": { "$ref": "#/$defs/DecimalStr" },
        "topInset": { "$ref": "#/$defs/DecimalStr" },
        "bottomInset": { "$ref": "#/$defs/DecimalStr" },
        "cornerRadius": { "$ref": "#/$defs/DecimalStr" },
        "shading": { "$ref": "#/$defs/KeytopShading" }
      }
    },
    "LegendStyle": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "fontSize": { "$ref": "#/$defs/DecimalStr" },
        "color": { "type": "string" }
      }
    },
    "LegendSlot": {
      "type": "object",
      "required": ["text"],
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string" },
        "fontSize": { "$ref": "#/$defs/DecimalStr" },
        "color": { "type": "string" }
      }
    },
    "PositionLegendStyles": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "top-left": { "$ref": "#/$defs/LegendStyle" },
        "top-center": { "$ref": "#/$defs/LegendStyle" },
        "top-right": { "$ref": "#/$defs/LegendStyle" },
        "center-left": { "$ref": "#/$defs/LegendStyle" },
        "center-center": { "$ref": "#/$defs/LegendStyle" },
        "center-right": { "$ref": "#/$defs/LegendStyle" },
        "bottom-left": { "$ref": "#/$defs/LegendStyle" },
        "bottom-center": { "$ref": "#/$defs/LegendStyle" },
        "bottom-right": { "$ref": "#/$defs/LegendStyle" },
        "front-left": { "$ref": "#/$defs/LegendStyle" },
        "front-center": { "$ref": "#/$defs/LegendStyle" },
        "front-right": { "$ref": "#/$defs/LegendStyle" }
      }
    },
    "KeyLegends": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "top-left": { "$ref": "#/$defs/LegendSlot" },
        "top-center": { "$ref": "#/$defs/LegendSlot" },
        "top-right": { "$ref": "#/$defs/LegendSlot" },
        "center-left": { "$ref": "#/$defs/LegendSlot" },
        "center-center": { "$ref": "#/$defs/LegendSlot" },
        "center-right": { "$ref": "#/$defs/LegendSlot" },
        "bottom-left": { "$ref": "#/$defs/LegendSlot" },
        "bottom-center": { "$ref": "#/$defs/LegendSlot" },
        "bottom-right": { "$ref": "#/$defs/LegendSlot" },
        "front-left": { "$ref": "#/$defs/LegendSlot" },
        "front-center": { "$ref": "#/$defs/LegendSlot" },
        "front-right": { "$ref": "#/$defs/LegendSlot" }
      }
    },
    "SecondaryElement": {
      "type": "object",
      "required": ["mode", "width", "height", "offsetX", "offsetY"],
      "additionalProperties": false,
      "properties": {
        "mode": { "$ref": "#/$defs/SecondaryMode" },
        "width": { "$ref": "#/$defs/DecimalStr" },
        "height": { "$ref": "#/$defs/DecimalStr" },
        "offsetX": { "$ref": "#/$defs/DecimalStr" },
        "offsetY": { "$ref": "#/$defs/DecimalStr" }
      }
    },
    "GroupNode": {
      "type": "object",
      "required": [
        "type",
        "id",
        "parentId",
        "name",
        "locked",
        "childIds",
        "parentOriginX",
        "parentOriginY",
        "rotationOriginX",
        "rotationOriginY",
        "rotationAngle",
        "ignoreCollisions",
        "opacity",
        "ignoreForManufacturing"
      ],
      "additionalProperties": false,
      "properties": {
        "type": { "const": "group" },
        "id": { "$ref": "#/$defs/NodeId" },
        "parentId": { "oneOf": [{ "$ref": "#/$defs/NodeId" }, { "type": "null" }] },
        "name": { "type": "string" },
        "locked": { "type": "boolean" },
        "childIds": { "type": "array", "items": { "$ref": "#/$defs/NodeId" } },
        "parentOriginX": { "$ref": "#/$defs/DecimalStr" },
        "parentOriginY": { "$ref": "#/$defs/DecimalStr" },
        "rotationOriginX": { "$ref": "#/$defs/DecimalStr" },
        "rotationOriginY": { "$ref": "#/$defs/DecimalStr" },
        "rotationAngle": { "$ref": "#/$defs/DecimalStr" },
        "ignoreCollisions": { "type": "boolean" },
        "geometry": { "$ref": "#/$defs/GridGeometryPartial" },
        "opacity": { "$ref": "#/$defs/DecimalStr" },
        "keycapColor": { "type": "string" },
        "legendFont": { "$ref": "#/$defs/LegendFontId" },
        "defaultLegendStyle": { "$ref": "#/$defs/LegendStyle" },
        "positionLegendStyles": { "$ref": "#/$defs/PositionLegendStyles" },
        "keytop": { "$ref": "#/$defs/KeytopSettingsPartial" },
        "ignoreForManufacturing": { "type": "boolean" },
        "switchType": { "$ref": "#/$defs/SwitchType" },
        "switchCutoutStyle": { "$ref": "#/$defs/SwitchCutoutStyleId" },
        "switchRotation": { "$ref": "#/$defs/DecimalStr" },
        "pcbFootprintType": { "$ref": "#/$defs/PcbSwitchFootprintId" },
        "stabilizerType": { "$ref": "#/$defs/StabilizerTypeId" },
        "stabilizerRotation": { "$ref": "#/$defs/DecimalStr" },
        "diodeDirection": { "$ref": "#/$defs/DiodeDirection" }
      }
    },
    "KeyNode": {
      "type": "object",
      "required": [
        "type",
        "id",
        "parentId",
        "locked",
        "x",
        "y",
        "width",
        "height",
        "rotation",
        "ignoreCollisions",
        "opacity",
        "legends",
        "homing",
        "ignoreForManufacturing"
      ],
      "additionalProperties": false,
      "properties": {
        "type": { "const": "key" },
        "id": { "$ref": "#/$defs/NodeId" },
        "parentId": { "$ref": "#/$defs/NodeId" },
        "locked": { "type": "boolean" },
        "x": { "$ref": "#/$defs/DecimalStr" },
        "y": { "$ref": "#/$defs/DecimalStr" },
        "width": { "$ref": "#/$defs/DecimalStr" },
        "height": { "$ref": "#/$defs/DecimalStr" },
        "rotation": { "$ref": "#/$defs/DecimalStr" },
        "secondary": { "$ref": "#/$defs/SecondaryElement" },
        "keycapSize": { "$ref": "#/$defs/KeycapSizeSettingsPartial" },
        "ignoreCollisions": { "type": "boolean" },
        "keycapColor": { "type": "string" },
        "opacity": { "$ref": "#/$defs/DecimalStr" },
        "legendFont": { "$ref": "#/$defs/LegendFontId" },
        "defaultLegendStyle": { "$ref": "#/$defs/LegendStyle" },
        "legends": { "$ref": "#/$defs/KeyLegends" },
        "keytop": { "$ref": "#/$defs/KeytopSettingsPartial" },
        "homing": { "$ref": "#/$defs/HomingType" },
        "ignoreForManufacturing": { "type": "boolean" },
        "switchType": { "$ref": "#/$defs/SwitchType" },
        "switchCutoutStyle": { "$ref": "#/$defs/SwitchCutoutStyleId" },
        "switchRotation": { "$ref": "#/$defs/DecimalStr" },
        "pcbFootprintType": { "$ref": "#/$defs/PcbSwitchFootprintId" },
        "stabilizerType": { "$ref": "#/$defs/StabilizerTypeId" },
        "stabilizerRotation": { "$ref": "#/$defs/DecimalStr" },
        "disableAutoOrient": { "type": "boolean" },
        "switchQuirks": {
          "type": "array",
          "items": { "$ref": "#/$defs/SwitchQuirkId" },
          "uniqueItems": true
        },
        "matrixRow": { "type": "integer", "minimum": 0 },
        "matrixCol": { "type": "integer", "minimum": 0 }
      }
    }
  }
}
```

---

## 8. Worked Examples & Ground-Truth Verification Vectors

### 8.1 Minimal Valid Document (1 Key)

The smallest valid `.kbplan.json` accepted by Keyboard Planner's strict importer:

```json
{
  "tool": "ai03-kb-planner",
  "schemaVersion": 1,
  "name": "Single Key",
  "rootGroupId": "root",
  "nodes": {
    "root": {
      "type": "group",
      "id": "root",
      "parentId": null,
      "name": "Keyboard",
      "locked": false,
      "childIds": ["key_esc"],
      "parentOriginX": "0",
      "parentOriginY": "0",
      "rotationOriginX": "0",
      "rotationOriginY": "0",
      "rotationAngle": "0",
      "ignoreCollisions": false,
      "geometry": {
        "pitchX": "19.05",
        "pitchY": "19.05",
        "insetX": "0.475",
        "insetY": "0.475",
        "insetYLinked": true,
        "outerCornerRadius": "0.5",
        "innerCornerRadius": "0.5",
        "innerRadiusLinked": true
      },
      "opacity": "1",
      "ignoreForManufacturing": false
    },
    "key_esc": {
      "type": "key",
      "id": "key_esc",
      "parentId": "root",
      "locked": false,
      "x": "0",
      "y": "0",
      "width": "1",
      "height": "1",
      "rotation": "0",
      "ignoreCollisions": false,
      "opacity": "1",
      "legends": {
        "top-left": { "text": "Esc" }
      },
      "homing": "none",
      "ignoreForManufacturing": false
    }
  }
}
```

### 8.2 Full-Featured Multi-Pitch, Rotated, Special-Key Test Vector

This document exercises:
- Special keys (`stepped` Caps Lock + `keytop` ISO Enter)
- A rotated subgroup (`grp_thumb`) with **non-square Choc V1 pitch (`18 × 17 mm`)**, **non-zero `rotationOrigin` (`0.5, 0.5`)**, independent `insetX`/`insetY` (`insetYLinked: false`), and a different `switchType`
- A rotated key (`key_t2`) inside a rotated subgroup
- A non-manufacturing informational plaque (`key_badge`) with `ignoreForManufacturing: true`
- Legend inheritance (`positionLegendStyles`, `defaultLegendStyle`, per-slot overrides)

```json
{
  "tool": "ai03-kb-planner",
  "schemaVersion": 1,
  "name": "Mixed-Pitch Reference Vector",
  "canvasColor": "#20242c",
  "rootGroupId": "root",
  "nodes": {
    "root": {
      "type": "group",
      "id": "root",
      "parentId": null,
      "name": "Keyboard",
      "locked": false,
      "childIds": ["key_caps", "key_iso", "grp_thumb", "key_badge"],
      "parentOriginX": "0",
      "parentOriginY": "0",
      "rotationOriginX": "0",
      "rotationOriginY": "0",
      "rotationAngle": "0",
      "ignoreCollisions": false,
      "geometry": {
        "pitchX": "19.05",
        "pitchY": "19.05",
        "insetX": "0.475",
        "insetY": "0.475",
        "insetYLinked": true,
        "outerCornerRadius": "0.5",
        "innerCornerRadius": "0.5",
        "innerRadiusLinked": true
      },
      "opacity": "1",
      "keycapColor": "#e2e6ec",
      "legendFont": "google-sans-flex",
      "defaultLegendStyle": {
        "fontSize": "3.4",
        "color": "#1e2430"
      },
      "positionLegendStyles": {
        "front-center": {
          "fontSize": "2.6",
          "color": "#475569"
        }
      },
      "keytop": {
        "sideInset": "2.6",
        "topInset": "0.5",
        "bottomInset": "3.5136",
        "cornerRadius": "1.325",
        "shading": "flat"
      },
      "ignoreForManufacturing": false,
      "switchType": "Cherry MX"
    },
    "key_caps": {
      "type": "key",
      "id": "key_caps",
      "parentId": "root",
      "locked": false,
      "x": "0",
      "y": "0",
      "width": "1.25",
      "height": "1",
      "rotation": "0",
      "secondary": {
        "mode": "stepped",
        "width": "1.75",
        "height": "1",
        "offsetX": "0",
        "offsetY": "0"
      },
      "ignoreCollisions": false,
      "opacity": "1",
      "legends": {
        "top-left": { "text": "Caps\nLock" }
      },
      "homing": "none",
      "ignoreForManufacturing": false
    },
    "key_iso": {
      "type": "key",
      "id": "key_iso",
      "parentId": "root",
      "locked": false,
      "x": "2",
      "y": "0",
      "width": "1.25",
      "height": "2",
      "rotation": "0",
      "secondary": {
        "mode": "keytop",
        "width": "1.5",
        "height": "1",
        "offsetX": "-0.25",
        "offsetY": "0"
      },
      "ignoreCollisions": false,
      "keycapColor": "#334155",
      "opacity": "1",
      "legends": {
        "top-right": { "text": "↵", "color": "#f8fafc", "fontSize": "4.2" }
      },
      "homing": "none",
      "ignoreForManufacturing": false
    },
    "grp_thumb": {
      "type": "group",
      "id": "grp_thumb",
      "parentId": "root",
      "name": "Choc Thumb Cluster",
      "locked": false,
      "childIds": ["key_t1", "key_t2"],
      "parentOriginX": "4",
      "parentOriginY": "2",
      "rotationOriginX": "0.5",
      "rotationOriginY": "0.5",
      "rotationAngle": "15",
      "ignoreCollisions": false,
      "geometry": {
        "pitchX": "18",
        "pitchY": "17",
        "insetX": "0.25",
        "insetY": "0.35",
        "insetYLinked": false
      },
      "opacity": "0.9",
      "ignoreForManufacturing": false,
      "switchType": "Kailh Choc V1 (CPG13500)"
    },
    "key_t1": {
      "type": "key",
      "id": "key_t1",
      "parentId": "grp_thumb",
      "locked": false,
      "x": "0",
      "y": "0",
      "width": "1",
      "height": "1",
      "rotation": "0",
      "ignoreCollisions": false,
      "opacity": "1",
      "legends": {
        "center-center": { "text": "Fn" },
        "front-center": { "text": "L1" }
      },
      "homing": "bar",
      "ignoreForManufacturing": false
    },
    "key_t2": {
      "type": "key",
      "id": "key_t2",
      "parentId": "grp_thumb",
      "locked": false,
      "x": "1",
      "y": "0",
      "width": "1.5",
      "height": "1",
      "rotation": "5",
      "ignoreCollisions": false,
      "opacity": "1",
      "legends": {
        "center-center": { "text": "Space" }
      },
      "homing": "none",
      "ignoreForManufacturing": false
    },
    "key_badge": {
      "type": "key",
      "id": "key_badge",
      "parentId": "root",
      "locked": false,
      "x": "0",
      "y": "2",
      "width": "2.5",
      "height": "1",
      "rotation": "0",
      "ignoreCollisions": true,
      "opacity": "1",
      "legends": {
        "center-center": { "text": "Rev 1.0" }
      },
      "homing": "none",
      "ignoreForManufacturing": true
    }
  }
}
```

#### Exact Derived Outputs for Example 8.2 (Use to Verify Your Implementation)

| Key ID | Effective Pitch (`mm`) | Effective Insets (`X, Y mm`) | World Stem X (`mm`) | World Stem Y (`mm`) | World Rot (`deg CW`) | Switch Type | Manufacturing? |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `key_caps` | `19.05 × 19.05` | `0.475, 0.475` | `11.90625` | `9.525` | `0` | `Cherry MX` | Yes |
| `key_iso` | `19.05 × 19.05` | `0.475, 0.475` | `50.00625` | `19.05` | `0` | `Cherry MX` | Yes |
| `key_t1` | `18 × 17` | `0.25, 0.35` | `85.2` | `46.6` | `15` | `Kailh Choc V1 (CPG13500)` | Yes |
| `key_t2` | `18 × 17` | `0.25, 0.35` | `106.9333310915...` | `52.4234285148...` | `20` | `Kailh Choc V1 (CPG13500)` | Yes |
| `key_badge` | `19.05 × 19.05` | `0.475, 0.475` | `23.8125` | `47.625` | `0` | `Cherry MX` | **No** (skip) |

Notice why `key_t1` lands at exact `(85.2, 46.6)`:
- `grp_thumb.parentOrigin = (4, 2)` in root `U` = `(4 × 19.05, 2 × 19.05) = (76.2, 38.1) mm`.
- `grp_thumb.rotationOrigin = (0.5, 0.5)` in `grp_thumb` local `U` = `(0.5 × 18, 0.5 × 17) = (9, 8.5) mm`.
- `key_t1` center in `grp_thumb` local `mm` is `(0.5 × 18, 0.5 × 17) = (9, 8.5) mm` — coinciding with the pivot, so rotating `15°` leaves its stem at `(76.2 + 9, 38.1 + 8.5) = (85.2, 46.6) mm`.
- `key_t2` center in `grp_thumb` local `mm` is `(1.75 × 18, 0.5 × 17) = (31.5, 8.5) mm`, which is `+22.5 mm` along local `+X` from the pivot: `(85.2 + 22.5 cos 15°, 46.6 + 22.5 sin 15°) = (106.933331..., 52.423429...) mm`, with cumulative rotation `15° + 5° = 20°`.

---

## 9. Interoperability Recipes & Common Pitfalls

### 9.1 Minimal Reference Algorithm: Extracting Physical Switch Positions

Use this algorithm in any language (Python, TypeScript, Rust, Go, CAD scripts) to extract every manufacturable switch's exact world position, rotation, and switch type:

```ts
// Pseudocode (use arbitrary-precision Decimal for exact CAD parity; float64 is sub-nanometer accurate for typical boards)
function extractSwitches(doc) {
  if (doc.tool !== "ai03-kb-planner" || doc.schemaVersion !== 1) {
    throw new Error("Unsupported kbplan document");
  }

  const out = [];

  function walkGroup(groupId, parentWorldT, inherited) {
    const g = doc.nodes[groupId];
    const isRoot = g.parentId === null;

    const pitchX = Number(g.geometry?.pitchX ?? inherited.pitchX);
    const pitchY = Number(g.geometry?.pitchY ?? inherited.pitchY);
    const switchType = g.switchType ?? inherited.switchType;
    const ignoreMfg = isRoot ? false : (inherited.ignoreMfg || g.ignoreForManufacturing);

    // Compute rigid group-to-world transform (Identity for root)
    let worldT = parentWorldT;
    if (!isRoot) {
      const pxMm = Number(g.parentOriginX) * inherited.pitchX;
      const pyMm = Number(g.parentOriginY) * inherited.pitchY;
      const rxMm = Number(g.rotationOriginX) * pitchX;
      const ryMm = Number(g.rotationOriginY) * pitchY;
      const deg = Number(g.rotationAngle);
      const rad = (deg * Math.PI) / 180;
      const c = Math.cos(rad), s = Math.sin(rad);
      const localToParent = {
        deg, c, s,
        tx: rxMm + pxMm - (c * rxMm - s * ryMm),
        ty: ryMm + pyMm - (s * rxMm + c * ryMm),
      };
      worldT = composeRigid(parentWorldT, localToParent);
    }

    const nextInherited = { pitchX, pitchY, switchType, ignoreMfg };

    for (const childId of g.childIds) {
      const child = doc.nodes[childId];
      if (child.type === "group") {
        walkGroup(childId, worldT, nextInherited);
      } else {
        if (ignoreMfg || child.ignoreForManufacturing) continue;

        const localStemX = (Number(child.x) + Number(child.width) / 2) * pitchX;
        const localStemY = (Number(child.y) + Number(child.height) / 2) * pitchY;
        const worldX = worldT.c * localStemX - worldT.s * localStemY + worldT.tx;
        const worldY = worldT.s * localStemX + worldT.c * localStemY + worldT.ty;
        const worldRotDeg = normalizeAngleDeg(worldT.deg + Number(child.rotation));

        out.push({
          id: child.id,
          xMm: worldX,
          yMm: worldY,
          rotationDegCW: worldRotDeg,
          widthU: Number(child.width),
          heightU: Number(child.height),
          pitchXMm: pitchX,
          pitchYMm: pitchY,
          switchType: child.switchType ?? switchType,
          secondary: child.secondary ?? null,
        });
      }
    }
  }

  const rootGeom = doc.nodes[doc.rootGroupId].geometry;
  walkGroup(
    doc.rootGroupId,
    { deg: 0, c: 1, s: 0, tx: 0, ty: 0 },
    {
      pitchX: Number(rootGeom.pitchX),
      pitchY: Number(rootGeom.pitchY),
      switchType: "Cherry MX",
      ignoreMfg: false,
    },
  );
  return out;
}
```

### 9.2 Checklist for Generating Valid `.kbplan.json` Files

When programmatically generating a `.kbplan.json` for import into Keyboard Planner:

- [ ] Set `"tool": "ai03-kb-planner"` and `"schemaVersion": 1`.
- [ ] Format **every** numeric field (except `schemaVersion`) as a finite base-10 string (`"19.05"`, not `19.05`).
- [ ] Ensure `rootGroupId` points to a `GroupNode` with `parentId: null` and a complete 8-field `geometry` object.
- [ ] Populate all required fields on every `GroupNode` and `KeyNode` (including `locked`, `ignoreCollisions`, `ignoreForManufacturing`, `opacity`, `homing`, `legends: {}`, and the 5 origin/rotation fields on groups).
- [ ] Keep `nodes[k].id === k`, ensure every non-root node's `parentId` matches its enclosing group, and ensure every node is reachable from `rootGroupId` via `childIds` with no duplicates or orphans.
- [ ] Use exact enum strings (especially `switchType`, e.g., `"Kailh Choc V1 (CPG13500)"`, and `legendFont`, e.g., `"google-sans-flex"`).
- [ ] When setting an asymmetric `insetY` or `innerCornerRadius`, also set `insetYLinked: false` or `innerRadiusLinked: false`.

### 9.3 Common Pitfalls

| Pitfall | Why It Breaks | Correct Behavior |
| --- | --- | --- |
| Emitting JSON numbers (`"x": 1.5`) | Rejected by `isValidDecimalStr`. | Always quote numbers as strings (`"x": "1.5"`). |
| Rotating in `U` space before multiplying by `(pitchX, pitchY)` | Shears keys/groups whenever `pitchX !== pitchY` (e.g., `18 × 17 mm` Choc). | Multiply local `U` by `(pitchX, pitchY)` **first**, then apply rigid `mm` rotations. |
| Multiplying `rotationOrigin` by the *parent* group's pitch | Misplaces the rotation pivot when a subgroup overrides `pitchX`/`pitchY`. | `parentOrigin` uses the **parent's** pitch; `rotationOrigin` uses the **group's own** pitch. |
| Setting `insetY` without `insetYLinked: false` | Inherited `insetYLinked: true` overrides `insetY` with `insetX`. | Explicitly include `"insetYLinked": false` (and likewise `"innerRadiusLinked": false`). |
| Computing stem center from the union bounding box of a special key | Misaligns switch holes on ISO Enter, Big-Ass Enter, and Stepped Caps Lock. | Always compute switch/stem center from the **base element** (`x, y, width, height`) alone. |
| Treating `key.defaultLegendStyle` as lower priority than `group.positionLegendStyles` | Produces wrong legend colors/sizes compared to Keyboard Planner. | `key.defaultLegendStyle` overrides ancestor `positionLegendStyles` (Section 5.2). |
| Ignoring `ignoreForManufacturing` | Emits switch cutouts for decorative plaques, blockers, or reference markers. | Skip keys where `key.ignoreForManufacturing` or any non-root ancestor group's `ignoreForManufacturing` is `true`. |
| Treating `root.ignoreForManufacturing: true` as excluding all keys | Root group's `ignoreForManufacturing` is intentionally ignored during resolution. | Only apply `ignoreForManufacturing` from keys and non-root subgroups. |
