# Keyboard Layout Presets

Presets listed in the **New Project** modal live in this directory and are lazy-loaded on demand so the main application bundle stays small as the preset library grows.

## How to Add a New Preset

1. **Sanitize and drop the `.kbplan.json` file into `src/data/presets/files/`**
   - Schema
      - Export the layout from Keyboard Planner (without timestamp in filename) and save it with a clean kebab-case filename, e.g. `75-ansi-6-25u.kbplan.json`.
      - Ensure the top-level `"name"` field in the JSON matches the display name you want shown in the New Project modal (and used as the project title when loaded).
      - If including any "label keys" (such as the one at the bottom of the Equinox template), make sure that it is marked `Ignore for manufacturing outputs` in the manufacturing tab.
   - Scope and rights
      - If the layout is not generic (i.e. unique to a design/designer rather than being a generic standard like `60% 7U`), ensure that the layout is safe to add to this tool - whether open-source under a compatible license or via explicit permission from its author.
      - If the layout is attributable to specific designer(s), ensure that proper credit is given as necessary - an easy method is to place a large ignored-for-manufacturing key at the bottom with text written within.
      - Ensure that the layout is an actual keyboard layout used on a real-world keyboard project with reasonably sufficient reach which can serve as a meaningful preset - avoid adding one-off personal projects, trivial layouts and macropads, non-keyboard mockups, brainstorming plans for a non-produced keyboard, etc.
      - Ensure that the layout matches the source layout design as precisely as possible - for example by referencing key positions and angles from the KiCad source data for open-source projects.
      - Ensure that the data contains no extra information beyond the key layout and required context - personal information and passwords, offensive/political/religious messages, excess notes, etc. will all be rejected.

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

4. **Submit a PR**
   - For the sake of identification, name the PR `[New Template] The name of the keyboard/layout`.

## Notes
- While I do not foresee it happening in the near future, an extreme amount of presets may end up weighing the app down or downgrading user experience; if such a situation occurs, ai03 reserves the right to prune preset layouts as necessary for the function and progress of the app.  