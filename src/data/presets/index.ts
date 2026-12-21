import { deserializeDocument } from "../../model/serialize";
import type { KeyboardDocument } from "../../model/schema";

export interface KeyboardPresetMeta {
  /** Stable unique identifier */
  id: string;
  /** Display name in the New Project modal (must match the JSON document's "name") */
  name: string;
  /** Filename inside `./files/` */
  file: string;
  /** Optional extra search keywords/aliases */
  searchTerms?: readonly string[];
}

/**
 * Ordered catalog of built-in keyboard presets.
 *
 * To add a preset:
 * 1. Place `<slug>.kbplan.json` in `src/data/presets/files/`
 * 2. Add an entry below in the desired display order
 * 3. Run `pnpm test` to validate schema integrity & flattening
 */
export const KEYBOARD_PRESETS: readonly KeyboardPresetMeta[] = [
  {
    id: "fullsize-ansi-7u",
    name: "Fullsize - ANSI, 7U",
    file: "fullsize-ansi-7u.kbplan.json",
    searchTerms: ["100%", "full-size", "numpad", "tsangan", "wkl"],
  },
  {
    id: "fullsize-ansi-6-25u",
    name: "Fullsize - ANSI, 6.25U",
    file: "fullsize-ansi-6-25u.kbplan.json",
    searchTerms: ["100%", "full-size", "numpad", "standard"],
  },
  {
    id: "tkl-ansi-7u",
    name: "TKL - ANSI, 7U",
    file: "tkl-ansi-7u.kbplan.json",
    searchTerms: ["80%", "tenkeyless", "tsangan", "wkl"],
  },
  {
    id: "tkl-ansi-6-25u",
    name: "TKL - ANSI, 6.25U",
    file: "tkl-ansi-6-25u.kbplan.json",
    searchTerms: ["80%", "tenkeyless", "standard"],
  },
  {
    id: "65-ansi-7u-blockered",
    name: "65% - ANSI, 7U, Blockered",
    file: "65-ansi-7u-blockered.kbplan.json",
    searchTerms: ["65", "blocker", "tsangan"],
  },
  {
    id: "65-ansi-6-25u-blockered",
    name: "65% - ANSI, 6.25U, Blockered",
    file: "65-ansi-6-25u-blockered.kbplan.json",
    searchTerms: ["65", "blocker", "standard"],
  },
  {
    id: "60-ansi-7u",
    name: "60% - ANSI, 7U",
    file: "60-ansi-7u.kbplan.json",
    searchTerms: ["60", "tsangan", "wkl"],
  },
  {
    id: "60-ansi-6-25u",
    name: "60% - ANSI, 6.25U",
    file: "60-ansi-6-25u.kbplan.json",
    searchTerms: ["60", "standard"],
  },
  {
    id: "numpad-6-row",
    name: "Numpad - 6-Row",
    file: "numpad-6-row.kbplan.json",
    searchTerms: ["numpad"],
  },
  {
    id: "numpad-5-row",
    name: "Numpad - 5-Row",
    file: "numpad-5-row.kbplan.json",
    searchTerms: ["numpad"],
  },
  {
    id: "planck-original-19-00mm-keypitch",
    name: "Planck (Original 19.00mm keypitch)",
    file: "planck-original-19-00mm-keypitch.kbplan.json",
    searchTerms: ["40%", "ortho", "ortholinear", "19mm", "grid"],
  },
  {
    id: "equinox",
    name: "Equinox",
    file: "equinox.kbplan.json",
    searchTerms: ["40%"],
  },
];

// Lazy Vite glob loader: each preset JSON is code-split into its own async chunk
// and only fetched when the user explicitly loads that preset.
const presetRawLoaders = import.meta.glob<string>("./files/*.kbplan.json", {
  query: "?raw",
  import: "default",
});

export function matchesPresetQuery(preset: KeyboardPresetMeta, query: string): boolean {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return true;
  const tokens = trimmed.split(/\s+/);
  const haystack = [preset.name, ...(preset.searchTerms ?? [])].join(" ").toLowerCase();
  return tokens.every((tok) => haystack.includes(tok));
}

export type LoadPresetResult =
  | { ok: true; document: KeyboardDocument; preset: KeyboardPresetMeta }
  | { ok: false; error: string };

export async function loadPresetDocument(presetId: string): Promise<LoadPresetResult> {
  const preset = KEYBOARD_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    return { ok: false, error: `Unknown preset: "${presetId}".` };
  }

  const loader = presetRawLoaders[`./files/${preset.file}`];
  if (!loader) {
    return { ok: false, error: `Preset file not found: "${preset.file}".` };
  }

  try {
    const raw = await loader();
    const res = deserializeDocument(raw);
    if (!res.ok) {
      return { ok: false, error: `Preset "${preset.name}" is invalid: ${res.error}` };
    }
    return { ok: true, document: res.document, preset };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to load preset "${preset.name}": ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
