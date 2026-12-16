import type opentype from "opentype.js";
import type { LegendPlacement } from "../render/exportCommon";
import { computeWrappedLineYs, wrapLegendText } from "../render/legendWrap";

function fmt(n: number): string {
  const s = n.toFixed(3);
  if (s === "-0.000") return "0";
  return s.replace(/\.?0+$/, "");
}

export interface OutlinedTextResult {
  /** Combined SVG path `d` string for all covered glyphs (empty if none covered). */
  pathD: string;
  /** True when every non-whitespace codepoint in `text` had a real glyph in primary or fallback fonts. */
  allCovered: boolean;
}

interface ResolvedGlyphItem {
  font: opentype.Font | null;
  glyph: opentype.Glyph | null;
  advance1: number;
}

function resolveLineGlyphs(
  line: string,
  primaryFont: opentype.Font | null,
  candidates: readonly opentype.Font[],
): { items: ResolvedGlyphItem[]; totalAdvance1: number; allCovered: boolean } {
  const items: ResolvedGlyphItem[] = [];
  let totalAdvance1 = 0;
  let allCovered = true;

  for (const ch of Array.from(line)) {
    if (ch === " ") {
      const f = primaryFont ?? candidates[0]!;
      const spGlyph = f.charToGlyph(" ");
      const adv = (spGlyph.advanceWidth || f.unitsPerEm * 0.3) / (f.unitsPerEm || 1000);
      items.push({ font: f, glyph: null, advance1: adv });
      totalAdvance1 += adv;
      continue;
    }

    let matchedFont: opentype.Font | null = null;
    for (const f of candidates) {
      if (f.charToGlyphIndex(ch) !== 0) {
        matchedFont = f;
        break;
      }
    }

    if (!matchedFont) {
      allCovered = false;
      items.push({ font: null, glyph: null, advance1: 0.55 });
      totalAdvance1 += 0.55;
      continue;
    }

    const glyph = matchedFont.charToGlyph(ch);
    const adv =
      (glyph.advanceWidth || matchedFont.unitsPerEm * 0.6) / (matchedFont.unitsPerEm || 1000);
    items.push({ font: matchedFont, glyph, advance1: adv });
    totalAdvance1 += adv;
  }

  return { items, totalAdvance1, allCovered };
}

/**
 * Outlines a legend string with CSS `break-word` wrapping, forced `\n` newlines,
 * and automatic per-glyph fallback through `fallbackFonts` (Noto Sans Symbols 2,
 * Noto Sans Symbols, Noto Sans Math). Never horizontally squishes legends.
 */
export function outlineTextWithFallback(params: {
  text: string;
  primaryFont: opentype.Font | null;
  fallbackFonts: readonly opentype.Font[];
  placement: LegendPlacement;
  transformPt?: (x: number, y: number) => [number, number];
}): OutlinedTextResult {
  const { text, primaryFont, fallbackFonts, placement, transformPt } = params;
  const candidates: opentype.Font[] = [];
  if (primaryFont) candidates.push(primaryFont);
  for (const fb of fallbackFonts) {
    if (fb && !candidates.includes(fb)) candidates.push(fb);
  }
  if (candidates.length === 0) {
    return { pathD: "", allCovered: false };
  }

  const size = placement.fontSizeMm;
  const measureWidthMm = (str: string) =>
    resolveLineGlyphs(str, primaryFont, candidates).totalAdvance1 * size;

  const lines = wrapLegendText(text, placement.maxWidthMm, measureWidthMm);
  const lineYs = computeWrappedLineYs(placement, lines.length);

  const mapPt = (x: number, y: number): [string, string] => {
    if (!transformPt) return [fmt(x), fmt(y)];
    const [tx, ty] = transformPt(x, y);
    return [fmt(tx), fmt(ty)];
  };

  let allCovered = true;
  const pathParts: string[] = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
    const line = lines[lineIdx]!;
    if (line.length === 0) continue;

    const resolved = resolveLineGlyphs(line, primaryFont, candidates);
    if (!resolved.allCovered) allCovered = false;

    const lineWidth = resolved.totalAdvance1 * size;
    let cursorX = placement.x;
    if (placement.align === "center") cursorX -= lineWidth / 2;
    else if (placement.align === "right") cursorX -= lineWidth;

    const metricFont =
      resolved.items.find((r) => r.font === primaryFont)?.font ??
      resolved.items.find((r) => r.font !== null)?.font ??
      candidates[0]!;
    const metricUpem = metricFont.unitsPerEm || 1000;
    const ascender = (metricFont.ascender / metricUpem) * size;
    const descender = (metricFont.descender / metricUpem) * size; // negative

    const anchorY = lineYs[lineIdx]!;
    let baselineY = anchorY;
    if (placement.baseline === "top") {
      baselineY = anchorY + ascender * 0.88;
    } else if (placement.baseline === "middle") {
      baselineY = anchorY + (ascender + descender) * 0.5;
    } else {
      baselineY = anchorY + descender * 0.25;
    }

    for (const item of resolved.items) {
      if (item.glyph && item.font) {
        const otPath = item.glyph.getPath(cursorX, baselineY, size);
        for (const cmd of otPath.commands) {
          if (cmd.type === "M") {
            const [x, y] = mapPt(cmd.x, cmd.y);
            pathParts.push(`M ${x} ${y}`);
          } else if (cmd.type === "L") {
            const [x, y] = mapPt(cmd.x, cmd.y);
            pathParts.push(`L ${x} ${y}`);
          } else if (cmd.type === "Q") {
            const [x1, y1] = mapPt(cmd.x1, cmd.y1);
            const [x, y] = mapPt(cmd.x, cmd.y);
            pathParts.push(`Q ${x1} ${y1} ${x} ${y}`);
          } else if (cmd.type === "C") {
            const [x1, y1] = mapPt(cmd.x1, cmd.y1);
            const [x2, y2] = mapPt(cmd.x2, cmd.y2);
            const [x, y] = mapPt(cmd.x, cmd.y);
            pathParts.push(`C ${x1} ${y1} ${x2} ${y2} ${x} ${y}`);
          } else if (cmd.type === "Z") {
            pathParts.push("Z");
          }
        }
      }
      cursorX += item.advance1 * size;
    }
  }

  return {
    pathD: pathParts.join(" "),
    allCovered,
  };
}
