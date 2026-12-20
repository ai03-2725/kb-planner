# Keyboard Layout Presets

Presets listed in the **New Project** modal live in this directory and are lazy-loaded on demand so the main application bundle stays small as the preset library grows.

## How to Add a New Preset

1. **Drop the `.kbplan.json` file into `src/data/presets/files/`**
   - Export the layout from Keyboard Planner (without timestamp in filename) and save it with a clean kebab-case filename, e.g. `75-ansi-6-25u.kbplan.json`.
   - Ensure the top-level `"name"` field in the JSON matches the display name you want shown in the New Project modal (and used as the project title when loaded).

2. **Register an entry in `src/data/presets/index.ts`**
   - Add an entry to `KEYBOARD_PRESETS` in the desired display order:
     ```ts
     {
       id: "75-ansi-6-25u",
       name: "75% - ANSI, 6.25U",
       file: "75-ansi-6-25u.kbplan.json",
       searchTerms: ["75%", "ansi", "6.25u", "compact"],
     },
     ```

3. **Run `pnpm test`**
   - `tests/presets.test.ts` automatically verifies that every file in `files/` is registered, every manifest entry resolves to a valid schema-v1 document, manifest names match JSON `"name"` fields, and bottom-up flattening (`flattenDocument`) preserves all keys and attributes losslessly.
