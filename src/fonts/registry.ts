import type opentype from "opentype.js";
import type { LegendFontId } from "../model/schema";
import { getLegendFontMeta, SYMBOL_FALLBACK_TTF_URLS } from "./fontStacks";

type FontListener = () => void;

const loadedFonts = new Set<string>();
const inflight = new Map<string, Promise<void>>();
const listeners = new Set<FontListener>();

function notifyListeners(): void {
  for (const fn of listeners) fn();
}

/**
 * Subscribe to font-load completions so the Canvas 2D viewport redraws
 * immediately once a lazy-loaded legend font becomes available.
 */
export function subscribeFontLoads(listener: FontListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function waitDocumentFont(family: string, weight: number): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;
  try {
    await document.fonts.load(`${weight} 16px "${family}"`);
  } catch {
    // Ignore browser font-loading errors (e.g. offline/jsdom)
  }
}

async function importFontCss(fontId: LegendFontId): Promise<void> {
  switch (fontId) {
    case "google-sans-flex":
      // Bundled via @font-face in theme.css from /fonts/GoogleSansFlex-Rounded.woff2
      return;
    case "inter":
      await import("@fontsource/inter/500.css");
      return;
    case "outfit":
      await import("@fontsource/outfit/500.css");
      return;
    case "line-seed-jp":
      await import("@fontsource/line-seed-jp/400.css");
      return;
    case "noto-sans":
      await import("@fontsource/noto-sans/500.css");
      return;
  }
}

/**
 * Lazily loads the CSS and font face for a curated legend font on demand.
 */
export function ensureLegendFontLoaded(fontId: LegendFontId): Promise<void> {
  if (loadedFonts.has(fontId)) return Promise.resolve();
  const existing = inflight.get(fontId);
  if (existing) return existing;

  const meta = getLegendFontMeta(fontId);
  const task = (async () => {
    try {
      await importFontCss(fontId);
      await waitDocumentFont(meta.primaryFamily, meta.weight);
      loadedFonts.add(fontId);
      notifyListeners();
    } finally {
      inflight.delete(fontId);
    }
  })();

  inflight.set(fontId, task);
  return task;
}

/**
 * Loads Noto Sans Symbols 2 fallback so keyboard Unicode symbols (⌘, ⌥, ⇧, ⌫, etc.)
 * render crisply across all operating systems.
 */
export function ensureSymbolsFallbackLoaded(): Promise<void> {
  const key = "__symbols__";
  if (loadedFonts.has(key)) return Promise.resolve();
  const existing = inflight.get(key);
  if (existing) return existing;

  const task = (async () => {
    try {
      await Promise.all([
        import("@fontsource/noto-sans-symbols-2/400.css"),
        import("@fontsource/noto-sans-symbols/400.css"),
        import("@fontsource/noto-sans-math/400.css"),
      ]);
      await Promise.all([
        waitDocumentFont("Noto Sans Symbols 2", 400),
        waitDocumentFont("Noto Sans Symbols", 400),
        waitDocumentFont("Noto Sans Math", 400),
      ]);
      loadedFonts.add(key);
      notifyListeners();
    } finally {
      inflight.delete(key);
    }
  })();

  inflight.set(key, task);
  return task;
}

const opentypeCache = new Map<LegendFontId, opentype.Font | null>();

/**
 * Lazily fetches and parses the static TTF binary for a curated font via
 * `opentype.js` for portable vector SVG legend outlining.
 */
export async function loadOpentypeFont(fontId: LegendFontId): Promise<opentype.Font | null> {
  if (opentypeCache.has(fontId)) {
    return opentypeCache.get(fontId) ?? null;
  }
  const meta = getLegendFontMeta(fontId);
  if (!meta.staticTtfUrl || typeof fetch === "undefined") {
    opentypeCache.set(fontId, null);
    return null;
  }
  try {
    const [ot, resp] = await Promise.all([
      import("opentype.js"),
      fetch(meta.staticTtfUrl),
    ]);
    if (!resp.ok) {
      opentypeCache.set(fontId, null);
      return null;
    }
    const buf = await resp.arrayBuffer();
    const font = ot.parse(buf);
    opentypeCache.set(fontId, font);
    return font;
  } catch {
    opentypeCache.set(fontId, null);
    return null;
  }
}

let symbolFallbackFontsPromise: Promise<opentype.Font[]> | null = null;

/**
 * Lazily fetches and caches static keyboard-symbol fallback TTFs
 * (Noto Sans Symbols 2, Noto Sans Symbols, Noto Sans Math) for `opentype.js`
 * vector outlining in both SVG and 1:1 PDF exports.
 */
export function loadSymbolFallbackOpentypeFonts(): Promise<opentype.Font[]> {
  if (symbolFallbackFontsPromise) return symbolFallbackFontsPromise;
  if (typeof fetch === "undefined") {
    symbolFallbackFontsPromise = Promise.resolve([]);
    return symbolFallbackFontsPromise;
  }

  symbolFallbackFontsPromise = (async () => {
    const ot = await import("opentype.js");
    const results = await Promise.all(
      SYMBOL_FALLBACK_TTF_URLS.map(async (url) => {
        try {
          const resp = await fetch(url);
          if (!resp.ok) return null;
          const buf = await resp.arrayBuffer();
          return ot.parse(buf);
        } catch {
          return null;
        }
      }),
    );
    return results.filter((f): f is opentype.Font => f !== null);
  })();

  return symbolFallbackFontsPromise;
}
