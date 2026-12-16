# Keyboard Planner

The goal of this project is to create a webapp to plan computer keyboard layouts via visual editor.

## Warning
Last updated 2026-12-16 - scope and structure of the project have shifted after the very initial planning and implementation.  
For the most up-to-date context, see `../project-context.md`.

## Context
- The most often used community tool is keyboard-layout-editor (`https://www.keyboard-layout-editor.com`, or KLE for short), but it is a very legacy app at this point in 2026.
  - It only places arbitrary key shapes in arbitrary locations, making it unsuitable for exact planning and editing where real-world key clearances must be accounted for with rotated keys in ergonomic layouts.
  - Its format for key import/export is quite difficult to understand or parse.
  - It is not particularly visually pleasant, and is built on very obsolete technologies.
  - Its license is "please don't fork me as I want to work on it", but it has not seen meaningful updates in nearly a decade.
- A modern alternative exists (`https://editor.keyboard-tools.xyz`), but is designed more as an improvement upon keyboard-layout-editor rather than an editor which targets differing needs.

### Some additional keyboard context
- Keys are usually measured in "U" or "Units" - this is the size of the set grid.
  - The unit/grid size is usually 19.05 x 19.05 mm; however, the "key pitch" or grid size can be arbitrarily large or small, and can even differ in X and Y sizes (for example 18 x 17mm for certain low profile keyboards).
  - Key sizes are usually measured in unit multiples - for example a "2.25U key" is a key of 2.25 x 19.05 mm width (and inherently 1 unit height unless specified otherwise).
  - These units fit together without gaps - for example a set of three 1U width keys sitting in a row would have an outer unit bound size of 3 x 19.05 mm.
- The real-world keycaps (the plastic bit of the keyboard key which moves down when pressed by the fingers on the real-world manufactured keyboards) are sized slightly smaller than the unit sizes - usually around 0.5mm of inset gap from the outer bounds.
  - This gap prevents the moving keys from scraping against each other when in use.
  - The corners may or may not have a fillet/radius; usually this is fairly small (around 0.5~1mm).
- The keycaps have sloped side walls, and finally a "keytop" which is the flat pressable area primarily touched by the fingers when pressing.
  - This area usually has printed labels for the key (A, S, D, F..., Shift, Enter, etc.).
  - This area may also contain other physical attributes:
    - "Homing keys" have small bar/dot protrusions or may be sculpted with a deeper radius (scoop) to signify to the user where the hand goes via tactile feedback.
- Ergonomic key layouts can have columns placed staggered vertically, key groups rotated, and even individual keys rotated as necessary.
- Keys are not necessarily just rectangular. The most common exceptions are the following:
  - **ISO Enter** (inverted L-shaped enter key, 1.25U wide on bottom, 1.5U wide on top, 2U tall)
  - **Big-Ass Enter** (L-shaped enter key, 2.25U wide on bottom, 1.5U wide on top, 2U tall)
  - **Stepped Caps Lock** (1.75U wide base with a 1.25U raised keytop on the left and a 0.5U stepped-down right section; switch stem centered under the 1.25U raised section)
  - **Center-Stepped 1.5U** (1.5U wide base with a 1U raised keytop centered over the switch stem and stepped-down shoulders on both sides)

## Goals and scope
- For the first release (v1), focus on a versatile keyboard editor with the primary function being exact key placement, clearance checking, visual planning, and digital/physical export.
- In the future, the plan is to expand the tool with manufacturing outputs - generating plates, PCBs, custom/offset stem definitions (e.g., 6U off-center spacebars), switch orientations, stabilizers, etc.

## Desired Features and Spec

### Grid, Unit Pitch, Keycap & Keytop Geometry
- **Per-group inheritable geometry** (defined at the root group by default, overridable by subgroups to support mixed-pitch layouts such as MX + Choc on the same board):
  - **Unit / Grid Size (Key Pitch)**: Default `19.05 x 19.05 mm`, adjustable to any positive value for X and Y.
    - **Rigid transform rule**: Local `U` sizes and positions are converted to physical `mm` *before* applying key or group rotations so physical key dimensions never shear or change when rotated on non-square pitches (e.g., a `2x1U` Choc key rotated `90°` retains its `36 x 17 mm` dimensions rather than turning into a `1x2U` `18 x 34 mm` key).
  - **Keycap Inset (X / Y)**: Default `0.475 mm` (yielding an `18.10 mm` 1U keycap on the default `19.05 mm` pitch), adjustable down to `0` or any positive value (clamped gracefully if an inset exceeds half a key's dimension).
    - Stored as separate X and Y values, **linked by default** (Y inset textbox greyed out unless a checkbox for *"Define Y inset separately from X"* is checked).
  - **Keycap Corner Fillet Radius**:
    - Outer corner fillet radius defaults to `0.5 mm`, adjustable from `0` to any positive value.
    - Inner corner fillet radius (for concave corners on L-shaped keys) defaults to matching the outer fillet radius, with a checkbox-enabled setting to define a separate inner fillet radius.
  - **Keytop Settings** (inheritable from root group down to subgroups and individual keys):
    - Defined as **3 independent insets from the keycap outer bounds**: side inset (left/right), top inset, and bottom inset, allowing realistic vertical keytop shift and front-legend room.
    - Defaults to sensible values matching a typical cylindrical keycap viewed from above, with graceful clamping on small key sizes/pitches.
    - **Keytop Shading / Type** lives alongside these inset settings and applies *only* to the keytop surface (leaving the sloped outer keycap skirt shaded separately):
      - `Flat` (default flat fill)
      - `Spherical` (circular radial shadow simulating a spherically concave keytop)
      - `Cylindrical` (side-to-side shadow simulating a cylindrically concave keytop)
- **Separation of unit outer bounds and keycap outer bounds**:
  - Outer unit bounds are based on unit multiples (e.g., 1U = `19.05 mm`, 2U = `38.10 mm` on the default pitch).
  - Keycap bounds are inset from the unit outer bounds.
  - For keys with a secondary element, **unit bounds of the base and secondary elements are boolean-unioned first**, and the keycap inset and outer/inner corner fillets are applied afterward to produce a seamless unified outline.
  - Unit bounds make placing/aligning keys with uniform spacing quick, while keycap bounds enable accurate clearance checking in tight rotated/ergonomic layouts and realistic product/print graphics.

### Attributes for Each Key
- **General**
  - Lock toggle (prevents accidental selection/movement on the canvas; selectable and toggleable in both the layer tree and bottom details pane)
- **Physical**
  - Position `(X, Y)` in the parent group's coordinate system (in `U`)
  - Width / Height of the **base element** (in `U`)
    - The base element always defines the primary keytop area and establishes the **switch/stem center** at its center.
  - **Optional Secondary Element** (disabled by default; at most one secondary element per key in v1 to keep geometries standardized and stem positions unambiguous)
    - Has width, height, X offset, and Y offset (offsets are in `U` relative to the upper-left corner of the base element)
    - Mode toggle:
      - `Keytop`: Extends both the unit/keycap outer bounds and the raised keytop surface (e.g., ISO Enter = `1.25x2` base + `1.5x1` keytop secondary at `-0.25, 0`; Big-Ass Enter = `1.5x2` or `2.25x1` base + L-extension).
      - `Stepped`: Extends the unit/keycap skirt bounds as a stepped-down region while keeping the raised keytop restricted to the base element (e.g., Stepped Caps Lock = `1.25x1` base + `1.75x1` stepped secondary at `0, 0`; Center-Stepped 1.5U = `1x1` base + `1.5x1` stepped secondary at `-0.25, 0`).
  - Rotation angle (always pivots around the **center of the base element**, i.e., its switch/stem center)
  - Ignore collisions toggle (excludes this key from collision/clearance warnings)
- **Cosmetic** (inheritable from parent group where applicable, with per-key overrides)
  - **Text legends**
    - Legend font family (curated built-in open-source fonts: **Google Sans Flex** with roundness `ROND` axis maxed, **Inter**, **Outfit**, **LINE Seed JP**, and **Noto** as option/fallback for international scripts & symbols)
    - Default font size and color
    - Legend text can be defined for **12 positions** (left/center/right of top/center/bottom/front)
    - Each legend position can override color and font size
    - Unicode symbol support with a **common keyboard Unicode glyphs picker** (e.g., `⌘`, `⌥`, `⇧`, `⌫`, `↵`, `⇥`, arrows, media symbols)
  - **Keycap color**
  - **Keycap opacity** (multiplies with the parent group's opacity)
  - **Keytop settings** (side/top/bottom keytop insets + `Flat` / `Spherical` / `Cylindrical` keytop shading)
  - **Homing indicator** (`None` | `Bar` | `Dot` | `Scoop`)
- **Manufacturing** (stored in v1 for future manufacturing outputs; additional fields like switch orientation, stabilizers, and offset stems are deferred to future revisions)
  - Ignore key for manufacturing toggle (treats the key as nonexistent when generating manufacturing outputs)
  - Switch type (`Cherry MX`, `Kailh Choc V1 (CPG13500)`, `Kailh Choc V2 (CPG135301)`, `Gateron Low Profile 2.0`, `Gateron Low Profile 3.0`, `Alps SKCM/L`)

### Groups and Hierarchy
- By default, all keys start inside the root group.
- Keys and subgroups can be grouped into a subgroup so the entire cluster can be moved, rotated, styled, or given its own keypitch as a unit.
- Each group has a `children` list comprised of keys and/or subgroups.
- Each group has the following properties:
  - **General**
    - Name
    - Lock toggle (prevents accidental selection/movement of the group and its descendants on the canvas; toggleable in both the layer tree and bottom details pane)
    - *(Note: Visibility toggles are intentionally skipped for v1 to avoid accidentally losing keys or creating ambiguity with manufacturing ignore flags.)*
  - **Physical**
    - For non-root groups:
      - `parentOrigin` (defined in parent `U`; where local `(0, 0)` maps in the parent group)
      - `rotationOrigin` (defined in the **group's own local coordinates**, so moving `parentOrigin` carries the rotation pivot with the group)
      - `rotationAngle` (angle applied to the whole group around `rotationOrigin`)
    - Inheritable grid/keycap geometry (set on root, optionally overridden per subgroup):
      - Unit/grid size (`X`, `Y` in mm)
      - Keycap inset (`X`, `Y` in mm, linked by default)
      - Keycap outer corner fillet radius & optional separate inner corner fillet radius
    - Ignore collisions toggle (excludes all keys in the group from collision/clearance warnings, useful for dimmed reference overlays)
  - **Cosmetic**
    - Opacity (scales children opacity multiplicatively from `0` to group opacity; children cannot exceed parent opacity)
    - Inheritable defaults (overridable by children): legend font family, legend color/size (default and per 12 positions), keycap color, and keytop settings (side/top/bottom insets + shading type)
  - **Manufacturing**
    - Ignore group for manufacturing outputs (for non-root groups; cannot be overridden by children)
    - Switch type (inheritable, overridable by children)

### Property Inheritance & Multi-Select Behavior
- **Inherited fields UI**: Inheritable properties visually indicate when they are inherited (e.g., muted style or "Inherited" badge) and provide a **Revert / Reset to inherited** button whenever overridden.
- **Multi-select editing**: When multiple items are selected and have differing values for a property, the input displays a **"Mixed"** placeholder. Entering a new value overwrites that property on all selected items.
- **Mixed selection types (keys + groups)**: When both loose keys and groups are selected simultaneously, show only shared attributes and disable incompatible controls with a tooltip explaining that the setting cannot be applied to keys and groups simultaneously.

### Collision & Clearance Checking
- **Warning modes**:
  - Warn on **unit bounding box overlap** (default)
  - Warn on **keycap overlap / minimum clearance violation**
  - **None** (disabled)
- **Keycap minimum clearance setting**: Configurable minimum clearance threshold in `mm` (defaulting to a practical real-world value such as `0.35 mm`, adjustable down to `0 mm` for overlap-only).
- **Geometry rules**:
  - Flush adjacent keys sharing an edge (`0 mm` overlap in unit bounds mode, or when clearance = `0 mm`) do not trigger warnings (only strict positive-area overlap above a tiny epsilon tolerance).
  - Non-rectangular/L-shaped keys are decomposed into convex sub-rectangles for fast exact intersection and minimum-distance checks (AABB broadphase + convex polygon distance).
  - Keys or groups with **Ignore collisions** enabled are excluded from checks.
- **Visual feedback & readout**:
  - Selection highlights use **blue/cyan**; collision and clearance warnings use **red/orange** (plus optional highlighting of the overlapping region/closest gap).
  - Display an exact **minimum clearance / overlap readout in `mm`** (e.g., when hovering a warning or selecting two keys).

### Import / Export & Schema Versioning
- **Native JSON Export / Import**:
  - Root schema includes an explicit tool identifier (e.g., `"tool": "ai03-kb-planner"`) so unrelated keyboard JSON files are rejected cleanly on import, and a `"schemaVersion": 1` field for future schema migrations.
- **KLE JSON Import (v1)**:
  - Accessible via a dropdown arrow attached to the Import button (*"Import KLE JSON"*).
  - Parses KLE JSON (e.g., via `@ijprest/kle-serial` or equivalent) and automatically groups keys sharing a KLE `(rx, ry, r)` rotation origin into subgroups.

### Data Preservation & Safeguards
- Autosave to browser `localStorage` to prevent data loss on accidental navigation/refresh.
- Undo / redo history (`Ctrl/Cmd + Z` for undo; both `Ctrl/Cmd + Y` and `Ctrl/Cmd + Shift + Z` for redo).
- Warn when deleting a group via modal: **Cancel**, **Ungroup instead**, or **Delete** (with *"Always delete without confirmation"* checkbox saved in `localStorage`).
- When deleting all keys in a non-root group, show modal: **Cancel**, **Keep empty group**, or **Delete empty group** (with *"Remember my choice"* checkbox saved in `localStorage`).

### Precision Math Architecture
- All authoritative data model values, coordinate edits, grouping/ungrouping/reparenting transforms, U-to-mm conversions, and manufacturing/export geometry use **`decimal.js`** to eliminate float rounding drift (such as `0.49999999U`).
- Full decimal precision is preserved in the data model (including irrational trig results from rotated frame transforms).
- Derived `number` (float64) geometry is computed for 60fps interactive canvas rendering and real-time collision/clearance checks.

### Print to Physical (1:1) & Image Export
- **1:1 Physical Printing** (for any selected group or the entire root keyboard):
  - **Export True-Scale PDF (Recommended)**: Generates a true-scale 1:1 vector PDF for printing at 100% / "Actual Size".
  - **Direct Browser Print (Not Recommended)**: Available as a secondary option with a clear warning explaining browser print margin and auto-scaling caveats.
  - **Multi-page tiling**: Page size selection (e.g., A4, Letter, A3) with overlap/cut alignment registration marks for boards wider than a single sheet.
  - **Calibration scale**: Printed reference scale bar/box (e.g., `100 mm`) to verify 1:1 printer accuracy with a ruler.
  - **Style toggle**: Switch between **wireframe / ink-saving mode** (clean outlines + switch centers) and **full cosmetic colors**.
- **Image Export** (for any selected group or the root keyboard):
  - Formats: **PNG**, **JPG**, **WebP**, **AVIF**, **SVG**.
  - **AVIF**: Uses a **lazy-loaded WASM AVIF encoder** (e.g., `@jsquash/avif`) for reliable cross-browser AVIF output.
  - **SVG Legends**: Toggle between **converting legends to vector paths (default)** for universal portability and **keeping `<text>` elements** for editable text.
  - **Export controls**: Background transparency toggle (for PNG/WebP/AVIF/SVG) and resolution/scale controls (e.g., `1x / 2x / 4x` or custom pixel dimensions) where applicable.

### Controls, Usability & Visual Feedback
- **Cross-platform hotkeys**: All shortcuts support `Cmd` on macOS alongside `Ctrl` on Windows/Linux.
- **Canvas navigation**:
  - Scroll-wheel zoom centered on cursor
  - Middle-click drag or `Space + drag` to pan
  - Zoom-to-fit, zoom-to-selection, and zoom percentage indicator
- **Selection & dragging**:
  - Direct click-and-drag moving of keys/groups is **disabled** outside of Move mode to prevent accidental nudges.
  - Click-and-drag on the canvas performs **marquee selection box** following CAD conventions: left-to-right selects only fully enclosed items; right-to-left selects anything the box touches.
  - Clicking a key highlights its unit bounding box in **blue/cyan**.
  - Clicking a group selects the whole group; hovering briefly shows tooltip: *"Currently selecting the whole group; double-click or press enter to enter group"*.
- **Keyboard nudging**:
  - Arrow keys move selected keys/groups by the configured **step size** (default `0.25U`) within the active group's local coordinate axes (so moving inside a rotated group moves along the rotated axes).
  - `Shift + Arrow` nudges by `1U`.
  - `Alt/Option + Arrow` nudges by the **fine step** (default `0.05U`, configurable in Editing settings).
- **Clipboard, duplication & mirroring**:
  - `Ctrl/Cmd + C`, `Ctrl/Cmd + V`, `Ctrl/Cmd + D` (duplicate) for keys and groups.
  - Horizontal and vertical **mirror / flip** actions for selected keys or groups (mirroring positions and negating angles—especially useful for split/ergonomic layouts).
- **Grouping & ungrouping**:
  - `Ctrl/Cmd + G` groups selected items into a new subgroup:
    - Sets both `parentOrigin` and `rotationOrigin` to the **top-left** of the selection's bounding box (`rotationOrigin = (0, 0)` local) to avoid fractional mid-U pivot coordinates.
    - Translates child coordinates into the new group's frame so keys do not shift visually.
  - `Ctrl/Cmd + Shift + G` ungroups selected subgroup(s) into their parent:
    - Transforms each child key's base center into the parent frame and adds the group's rotation angle so keys do not shift visually.
    - If the subgroup's **keypitch differs from its parent**, shows a clear **warning modal** explaining that child key sizes and positions will be converted into equivalent `U` values in the parent's pitch (with the option to cancel or confirm).
- **Group isolation mode**:
  - Double-clicking a group or pressing `Enter` on a selected group enters isolation mode for that group.
  - Keys outside the active group are dimmed.
  - A dotted bounding box surrounds the group's keys with a corner label showing the group name and a **"Leave group"** button beside it.
  - A **breadcrumb trail** at the top of the canvas (e.g., `Root > Left Half > Thumb Cluster`) allows jumping directly to any ancestor level.
  - Pressing `Esc` or clicking "Leave group" moves up one group level.

## Stretch Goals
- **Move Mode (`M` hotkey)**: Moves selected items smoothly with cursor motion without browser cursor warping:
  - Pressing `M` immediately auto-selects the nearest corner or center of a selected key's unit bounds to the current cursor as the highlighted reference anchor (showing a snap reticle) and moves the selection relative to cursor delta until click to commit (`Esc` cancels).
  - Configurable snap filters:
    - Global grid or Group grid (mutually exclusive)
    - Key corners
    - Key edges
    - Key centers
  - Holding `Shift` disables snapping entirely for free-form placement.
  - Guard carefully against snapping math bugs that could introduce imprecise coordinates.

## Editor Page Layout
- **Very top - App global tabs**:
  - Key Layout Editor tab
  - Print / Image Export tab
  - Future tabs (Manufacturing outputs, etc.)
- **Center - Interactive keyboard canvas**:
  - Breadcrumb bar when inside a subgroup
  - Zoom/pan controls & clearance/overlap readout
- **Top or side toolbar**:
  - **Add key** (adds a 1x1 key into the currently active group) & **Add special key** (opens modal with presets: ISO Enter, Big-Ass Enter, Stepped Caps Lock, Center-Stepped 1.5U)
  - **Add group**, **Delete group**
  - **Group selected items**, **Ungroup**
  - **Mirror Horizontal**, **Mirror Vertical**
  - **Undo**, **Redo**
  - **Import** (with split dropdown for *"Import KLE JSON"*) & **Export JSON**
  - **Collision mode selector** (Unit bounds / Keycap clearance / None) & clearance threshold control
  - **Nudge step size selector** (default `0.25U`)
  - **Unit / Grid Size** (applies to current group / root):
    - Popup to customize unit grid X/Y size via textboxes
    - Dropdown presets: `19.05 mm (Standard)`, `18.00 x 17.00 mm (Choc V1 Wide)`, `19.00 mm (Metric Alternative)`, `18.90 mm (356 Mini)`
  - **Keycap Size** (applies to current group / root):
    - Popup to customize keycap inset X (and optionally Y via *"Define Y inset separately from X"* checkbox) and outer/inner corner fillet radii
    - Live 1U key preview showing the resulting keycap dimensions
    - Dropdown presets: `0.475 mm (Standard)`, `0.25 mm (Choc Narrow Keypitch)`
  - **Editing settings popup**:
    - Fine nudge step size (`Alt/Option + Arrow`, default `0.05U`)
    - Warn when deleting a group (yes / no)
    - Behavior when deleting all keys in a non-root group (ask / keep empty group / delete group)
- **Side navigation menu** (Affinity Designer–style layers pane showing the group/key tree):
  - Sorts each group's children to show subgroups first, then loose keys
  - Auto-scrolls / jumps to the selected item when selection changes on the canvas
  - Clicking an item selects it (even if locked, so locked items remain easy to inspect and unlock)
  - Per-item **Lock (padlock)** toggle
  - **Drag-and-drop reparenting** between groups with seamless coordinate translation; moving items between groups of differing keypitches intercepts with the same conversion warning modal (confirm or cancel) as ungrouping
- **Bottom details pane** (editing selected items):
  - Three tabs: **Physical**, **Cosmetic**, **Manufacturing Options**
  - Remembers the active tab and does not auto-switch when selecting/deselecting
  - Duplicates the **Lock** toggle for easy access alongside the layer tree
  - Shows **Inherited** indicators with **Revert to inherited** buttons, **"Mixed"** placeholders on multi-select, and disabled controls with explanatory tooltips on mixed key+group selections

## Tech Stack & Engineering Guidelines
- **Core priorities**: Simple, sustainable, maintainable, and legible codebase.
- **Language**: **TypeScript** (strict mode) throughout; keep precision geometry, transform math, collision/clearance checks, and import/export parsers in framework-agnostic TS modules so UI and engine stay cleanly decoupled.
- **UI Framework (to finalize before implementation)**:
  - **Solid.js** (e.g., Solid 2.0): High fine-grained reactivity performance and minimal runtime overhead for long-term responsiveness.
  - **React / Preact**: Broader ecosystem of mature, accessible headless UI primitives (tree views, popovers, dialogs, color pickers) that can accelerate editor UI development.
- **Styling**:
  - If using **Tailwind CSS** (practical for varied one-off editor controls), keep styling disciplined and consistent via centralized design tokens and shared reusable UI primitives so utility classes are not duplicated inconsistently across the app.
- **Key libraries aligned with spec**:
  - `decimal.js` for authoritative precision geometry & transforms
  - `@ijprest/kle-serial` (or lightweight custom parser) for KLE JSON import
  - Lazy-loaded WASM encoder (e.g., `@jsquash/avif`) for cross-browser AVIF export
  - Vector PDF generator (e.g., `pdf-lib` or `jsPDF`) for true 1:1 tiled printing
  - Font-to-path outlining (e.g., `opentype.js`) for portable SVG legend export
