import {
  DEFAULT_EDITOR_PREFERENCES,
  DEFAULT_PLATE_GEN_PREFERENCES,
} from "../model/defaults";
import { deserializeDocument, serializeDocument } from "../model/serialize";
import {
  ALL_DXF_LAYER_MODES,
  ALL_PLATE_OUTLINE_MODES,
  type DxfLayerMode,
  type EditorPreferences,
  type KeyboardDocument,
  type PlateOutlineMode,
} from "../model/schema";
import { clampZoomSensitivity } from "../state/zoom";

const DOC_STORAGE_KEY = "ai03-kb-planner:autosave:v1";
const CLEAN_HASH_STORAGE_KEY = "ai03-kb-planner:clean-hash:v1";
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

/**
 * Computes a fast, deterministic 64-bit fingerprint (16 hex chars) of a
 * KeyboardDocument for low-cost dirty-state tracking across edits, undo/redo,
 * and page reloads.
 */
export function hashDocument(doc: KeyboardDocument): string {
  const str = JSON.stringify(doc);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(8, "0")
  );
}

export function loadCleanDocumentHash(): string | null {
  return safeGetItem(CLEAN_HASH_STORAGE_KEY);
}

export function saveCleanDocumentHash(hash: string): void {
  safeSetItem(CLEAN_HASH_STORAGE_KEY, hash);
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
      acceptKleExportRisksByDefault:
        typeof parsed.acceptKleExportRisksByDefault === "boolean"
          ? parsed.acceptKleExportRisksByDefault
          : DEFAULT_EDITOR_PREFERENCES.acceptKleExportRisksByDefault,
      layersSidebarOpen:
        typeof parsed.layersSidebarOpen === "boolean"
          ? parsed.layersSidebarOpen
          : DEFAULT_EDITOR_PREFERENCES.layersSidebarOpen,
      zoomSensitivity: clampZoomSensitivity(parsed.zoomSensitivity),
      snap: {
        ...DEFAULT_EDITOR_PREFERENCES.snap,
        ...(parsed.snap ?? {}),
      },
      plateGen: {
        ...DEFAULT_PLATE_GEN_PREFERENCES,
        ...(parsed.plateGen ?? {}),
        outlineMode:
          parsed.plateGen?.outlineMode &&
          (ALL_PLATE_OUTLINE_MODES as readonly string[]).includes(parsed.plateGen.outlineMode)
            ? (parsed.plateGen.outlineMode as PlateOutlineMode)
            : DEFAULT_PLATE_GEN_PREFERENCES.outlineMode,
        dxfLayerMode:
          parsed.plateGen?.dxfLayerMode &&
          (ALL_DXF_LAYER_MODES as readonly string[]).includes(parsed.plateGen.dxfLayerMode)
            ? (parsed.plateGen.dxfLayerMode as DxfLayerMode)
            : DEFAULT_PLATE_GEN_PREFERENCES.dxfLayerMode,
      },
    };
  } catch {
    return structuredClone(DEFAULT_EDITOR_PREFERENCES);
  }
}

export function saveEditorPreferences(prefs: EditorPreferences): void {
  safeSetItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
}
