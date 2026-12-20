import { DEFAULT_EDITOR_PREFERENCES } from "../model/defaults";
import { deserializeDocument, serializeDocument } from "../model/serialize";
import type { EditorPreferences, KeyboardDocument } from "../model/schema";

const DOC_STORAGE_KEY = "ai03-kb-planner:autosave:v1";
const PREFS_STORAGE_KEY = "ai03-kb-planner:prefs:v1";

function safeGetItem(key: string): string | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetItem(key: string, value: string): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or private-mode restrictions gracefully
  }
}

export function loadAutosavedDocument(): KeyboardDocument | null {
  const raw = safeGetItem(DOC_STORAGE_KEY);
  if (!raw) return null;
  const res = deserializeDocument(raw);
  return res.ok ? res.document : null;
}

export function saveAutosavedDocument(doc: KeyboardDocument): void {
  safeSetItem(DOC_STORAGE_KEY, serializeDocument(doc));
}

export function loadEditorPreferences(): EditorPreferences {
  const raw = safeGetItem(PREFS_STORAGE_KEY);
  if (!raw) return structuredClone(DEFAULT_EDITOR_PREFERENCES);
  try {
    const parsed = JSON.parse(raw) as Partial<EditorPreferences>;
    return {
      ...DEFAULT_EDITOR_PREFERENCES,
      ...parsed,
      uiTheme: parsed.uiTheme === "dark" ? "dark" : "light",
      layersSidebarOpen:
        typeof parsed.layersSidebarOpen === "boolean"
          ? parsed.layersSidebarOpen
          : DEFAULT_EDITOR_PREFERENCES.layersSidebarOpen,
      snap: {
        ...DEFAULT_EDITOR_PREFERENCES.snap,
        ...(parsed.snap ?? {}),
      },
    };
  } catch {
    return structuredClone(DEFAULT_EDITOR_PREFERENCES);
  }
}

export function saveEditorPreferences(prefs: EditorPreferences): void {
  safeSetItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
}
