import type { LegendFontId } from "../model/schema";

export interface FontMeta {
  id: LegendFontId;
  label: string;
  primaryFamily: string;
  weight: number;
  cssFamily: string;
  /** Optional static TTF URL used in Phase 4 for opentype.js SVG outlining & pdf-lib. */
  staticTtfUrl?: string;
}

const SYMBOL_FALLBACK_STACK =
  '"Noto Sans Symbols 2", "Noto Sans Symbols", "Noto Sans Math", system-ui, sans-serif';

export const LEGEND_FONT_CATALOG: readonly FontMeta[] = [
  {
    id: "google-sans-flex",
    label: "Google Sans Flex (Rounded)",
    primaryFamily: "Google Sans Flex Rounded",
    weight: 500,
    cssFamily: `"Google Sans Flex Rounded", ${SYMBOL_FALLBACK_STACK}`,
    staticTtfUrl: "/fonts/GoogleSansFlex-Rounded.ttf",
  },
  {
    id: "inter",
    label: "Inter",
    primaryFamily: "Inter",
    weight: 500,
    cssFamily: `"Inter", ${SYMBOL_FALLBACK_STACK}`,
    staticTtfUrl: "/fonts/Inter-Medium.ttf",
  },
  {
    id: "outfit",
    label: "Outfit",
    primaryFamily: "Outfit",
    weight: 500,
    cssFamily: `"Outfit", ${SYMBOL_FALLBACK_STACK}`,
    staticTtfUrl: "/fonts/Outfit-Medium.ttf",
  },
  {
    id: "line-seed-jp",
    label: "LINE Seed JP",
    primaryFamily: "LINE Seed JP",
    weight: 400,
    cssFamily: `"LINE Seed JP", ${SYMBOL_FALLBACK_STACK}`,
    staticTtfUrl: "/fonts/LINESeedJP-Latin.ttf",
  },
  {
    id: "noto-sans",
    label: "Noto Sans (International)",
    primaryFamily: "Noto Sans",
    weight: 500,
    cssFamily: `"Noto Sans", ${SYMBOL_FALLBACK_STACK}`,
    staticTtfUrl: "/fonts/NotoSans-Medium.ttf",
  },
];

export const SYMBOL_FALLBACK_TTF_URLS: readonly string[] = [
  "/fonts/NotoSansSymbols2-Keyboard.ttf",
  "/fonts/NotoSansSymbols-Keyboard.ttf",
  "/fonts/NotoSansMath-Keyboard.ttf",
];

export function getLegendFontMeta(id: LegendFontId): FontMeta {
  return (
    LEGEND_FONT_CATALOG.find((f) => f.id === id) ?? LEGEND_FONT_CATALOG[0]!
  );
}

export function getLegendFontCss(id: LegendFontId): string {
  return getLegendFontMeta(id).cssFamily;
}

export function getLegendFontWeight(id: LegendFontId): number {
  return getLegendFontMeta(id).weight;
}
