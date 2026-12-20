# New Project Flow, Presets & Keyboard Overwrite Safeguards

> Original draft preserved in [plan.original.md](./plan.original.md).

---

## 1. New Project Modal & Preset Flow

Clicking **New Project** in the toolbar opens the **New Project** modal (gated first by the Keyboard Overwrite Safeguard in §4 when the current document has unsaved changes).

### Modal Layout & Behavior
- **Pinned top action:** Full-width button: `Start new blank layout`
  - Creates an empty 0-key layout (`createEmptyDocument("Untitled Keyboard")`).
- **Separator:** Subtle label divider reading `...or start from a preset`.
- **Searchbox:** Filters the preset list below (case-insensitive substring match against preset display name and optional `searchTerms` aliases such as `"100%"`, `"tenkeyless"`, `"ortho"`, `"40%"`).
- **Scrolling preset list:** Fixed-height scrollable region (`overflow-y-auto`) so the top blank button, searchbox, and bottom load buttons stay pinned inside the modal.
  - Presets start **unselected** when the modal opens.
  - Clicking a preset selects it; **double-clicking does nothing special** (loading requires clicking one of the explicit load buttons to prevent accidental loads).
  - If typing in the searchbox filters out the currently selected preset, clear the selection immediately so hidden presets cannot be loaded.
  - Show a clean empty-state message when 0 presets match the search query.
- **Pinned bottom two-button group:**
  - `Load preset grouped` — loads the selected preset as-is.
  - `Load preset ungrouped` — runs the reusable bottom-up flattening function (§2) on the preset before loading.
  - Both buttons are **disabled** while no preset is selected (and while a preset payload is loading).
  - Loading a preset preserves the preset's `name` as the project title.

### Initial Preset Catalog (in explicit display order)
1. `Fullsize - ANSI, 7U`
2. `Fullsize - ANSI, 6.25U`
3. `TKL - ANSI, 7U`
4. `TKL - ANSI, 6.25U`
5. `65% - ANSI, 7U, Blockered`
6. `65% - ANSI, 6.25U, Blockered`
7. `60% - ANSI, 7U`
8. `60% - ANSI, 6.25U`
9. `Planck (Original 19.00mm keypitch)`
10. `Equinox`

*(Source `.kbplan.json` files live alongside this plan and will be moved/copied into `src/data/presets/` with clean filenames.)*

### Viewport & Transient State on Load
When starting a blank layout, loading a preset, or importing a `.kbplan.json` / KLE file:
- Cancel any active `moveMode` and clear `hoveredNodeId`, `selectedIds`, and `isolationPath` (reset to `[doc.rootGroupId]`).
- Reset undo/redo history to the loaded document.
- **Camera framing:**
  - Blank layout (0 keys): reset camera to default origin framing (`{ panX: 80, panY: 80, zoom: 3.0 }`).
  - Preset or imported layout: auto-fit the keyboard to the viewport (`zoomToFit`).
- **Modal keyboard fix:** Update `CanvasViewport.tsx`'s global `Space` keydown listener to ignore events while `editorStore.pendingModal() !== null` so Spacebar works normally on focused buttons/controls inside modals.

---

## 2. Reusable Universal Flattening & Lossless `ungroupGroup`

### Lossless `ungroupGroup` Fixes (`src/engine/operations.ts`)
Ungrouping a group must be completely lossless — promoted keys and child subgroups must retain identical visual, geometric, cosmetic, editing, and manufacturing behavior. Audit and extend `propagateGroupModifiersToChild` / `ungroupGroup` to cover all group-level properties:
1. **Keycap-size `geometry` overrides:** Propagate `insetX`, `insetY`, `insetYLinked`, `outerCornerRadius`, `innerCornerRadius`, and `innerRadiusLinked` from `group.geometry` onto `child.keycapSize` (for keys) or `child.geometry` (for child subgroups) whenever undefined on the child.
2. **OR-inherited boolean flags:** Propagate `locked` and `ignoreCollisions` in addition to `ignoreForManufacturing` (matching `resolveKeyAttributes` in `src/model/resolve.ts`).
3. **Legend style precedence across nested groups:** When `group.defaultLegendStyle` (`fontSize` / `color`) is propagated onto a promoted key, ensure any ancestor group *above* `group` that defines `positionLegendStyles[pos][field]` (and was not overridden by `group.positionLegendStyles[pos][field]`) is preserved onto `key.legends[pos]` so the newly promoted `key.defaultLegendStyle` does not shadow the ancestor's per-position override.
4. **Already handled (verify via tests):** Exact rigid world position/rotation preservation, cross-pitch U conversion, multiplicative `opacity`, `keycapColor`, `legendFont`, `positionLegendStyles`, `defaultLegendStyle`, `keytop`, `switchType`, and `ignoreForManufacturing`.

### Reusable `flattenDocument` (`src/engine/operations.ts`)
- Export a pure, framework-agnostic `flattenDocument(doc: KeyboardDocument): KeyboardDocument` function (suitable for both `Load preset ungrouped` and future manufacturing/export pipelines).
- Iteratively dissolves all non-root groups from **bottom-up** (deepest nested subgroups first, in deterministic post-order) using `ungroupGroup` until every key is a direct child of `doc.rootGroupId` and no non-root groups remain.
- Preserves exact visual/geometric/cosmetic/manufacturing state (including mixed-pitch subgroups converted cleanly into the root group's pitch).

---

## 3. Preset Storage, Lazy Loading & Extensibility

Designed so both human contributors and AI agents can easily add presets without bloating the main bundle:
- **Location:** Store preset files in `src/data/presets/files/*.kbplan.json` (clean kebab-case filenames) with a lightweight manifest in `src/data/presets/index.ts` (plus a short `src/data/presets/README.md` or header comment explaining how to add a preset in 2 steps).
- **Lazy loading:** Use Vite's lazy `import.meta.glob("./files/*.kbplan.json", { query: "?raw", import: "default" })` so preset JSON payloads are code-split into separate async chunks and **never bundled into the initial JS bundle** (preserving the ~105 kB gzipped main bundle and zero Vite chunk-size warnings).
- **Manifest entry shape:**
  ```ts
  export interface KeyboardPresetMeta {
    id: string;
    name: string;
    file: string; // filename in ./files/
    searchTerms?: readonly string[]; // optional aliases like ["100%", "tenkeyless", "ortho"]
  }
  ```
- **Validation on load:** Run loaded preset JSON through `deserializeDocument()` so corrupted presets surface a clear error rather than crashing.
- **Automated Vitest suite:** Add tests verifying:
  - Every manifest entry points to an existing file and passes `deserializeDocument()`.
  - Every `.kbplan.json` file in `src/data/presets/files/` is registered in the manifest (no forgotten files).
  - Manifest `name` matches the JSON file's `name`.
  - `flattenDocument()` succeeds on every preset, leaves 0 non-root groups, preserves key count, and preserves every key's resolved attributes (`resolveKeyAttributes`) and world geometry (`buildResolvedScene`).

---

## 4. Keyboard Overwrite Safeguards

Before replacing or discarding the current keyboard document, check whether the document has been edited since it was last exported to JSON (or loaded/created clean).

### Dirty-State Tracking (Low-Cost Hash + Reload Persistence)
- **Clean-state fingerprint:** Compute a fast, synchronous 64-bit hash (e.g., dual 32-bit FNV-1a over `JSON.stringify(doc)`) representing the current document.
  - **No per-edit overhead:** Only compute the hash when marking a state clean (on export / load / init) and on-demand when checking `hasUnsavedChanges()` (before New Project or Import).
  - **Tiny storage footprint:** Persist only the ~16-byte hash string in `localStorage` (`ai03-kb-planner:clean-hash:v1`) alongside the existing autosaved document.
  - **Handles page reload & undo naturally:**
    - If a user edits a layout and refreshes the page (restoring from autosave), the restored document's hash still differs from `clean-hash` → still protected!
    - If a user edits and then undoes (`Cmd/Ctrl+Z`) back to the exact clean/exported state, the hash matches `clean-hash` → no false warning!
- **States treated as clean (update `clean-hash` to current doc's hash):**
  - First-visit default starter layout (`createStarterDocument()` when no autosave exists).
  - Newly created blank layout (`Start new blank layout`).
  - Newly loaded preset (grouped or ungrouped).
  - Newly imported `.kbplan.json` layout.
  - Newly imported KLE layout (user can always re-upload the original KLE file if needed).
  - Any JSON export (toolbar timestamped export, toolbar non-timestamped export, or the safeguard modal's `Save current data to JSON and continue`).
  - *(Legacy upgrade case: if an existing user already has an autosaved document in `localStorage` with no `clean-hash` key yet, treat it as dirty unless it matches a freshly generated empty doc, so existing users' autosaved work is never silently overwritten on first upgrade.)*
- **Always enabled:** Do not add an opt-out toggle in Options (prevents accidental data loss).

### Safeguard Dialog & Ordering
- **Unified pre-flow gating:**
  - Triggered **before** opening the **New Project** modal (when clicking `New Project`).
  - Triggered **before** opening the OS file picker for **Import** (both KB Planner JSON and KLE JSON).
  - Also guard the `import-error` modal's one-click **"Import as KLE JSON"** fallback just in case the document is dirty when invoked.
- **Dialog title & copy:** Clear warning that the current keyboard has unsaved changes since the last JSON export and continuing will discard them if not saved.
- **Buttons:**
  1. `Cancel and return` — closes the dialog and stays on the current keyboard.
  2. `Save current data to JSON and continue` — exports the current keyboard using the default **timestamped** `.kbplan.json` filename (via a shared export helper used by both `Toolbar` and the modal), marks the document clean, closes the dialog, and immediately continues the pending action.
  3. `Discard unsaved changes and continue` — closes the dialog and immediately continues the pending action without exporting.
- **Browser user-activation note for Import:** When continuing into an import action from the safeguard modal (`Save ... and continue` or `Discard ... and continue`), invoke `fileInputRef.click()` / `kleFileInputRef.click()` **synchronously** inside the modal button's `onClick` handler (not inside a `setTimeout` or `Promise.then`) so browsers preserve transient user activation and open the OS file picker reliably.
- **Note on browser downloads:** Standard Blob downloads (`a.click()`) cannot detect if a user cancels a browser's "Save As" prompt when "Ask where to save each file" is enabled; this matches the existing JSON export behavior in `Toolbar.tsx`.

---

## 5. Verification Plan (for Implementation)
- Unit tests (`pnpm test`):
  - Lossless `ungroupGroup` (keycapSize geometry, `locked`, `ignoreCollisions`, nested `positionLegendStyles` vs `defaultLegendStyle`, cross-pitch, opacity, keytop, switchType, manufacturing).
  - `flattenDocument` (multi-level nested groups, mixed pitch, idempotency on already-flat docs, deep-equality check on resolved attributes and geometry before vs. after flattening).
  - Dirty-state hash helper (clean after init/export/import/preset, dirty after edit, clean again after undo, survives simulated reload).
  - Preset integrity suite (all manifest entries valid, all files registered, names match, flattening works on every preset).
- Build & typecheck (`pnpm build`): zero TypeScript errors and zero Vite chunk-size warnings.
- Update [project-context.md](../project-context.md) after implementation with the new preset module, flattening operation, and safeguard behavior.
