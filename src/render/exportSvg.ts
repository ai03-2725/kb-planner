import type opentype from "opentype.js";
import type { ResolvedScene } from "../engine/geometry";
import { getLegendFontCss, getLegendFontWeight } from "../fonts/fontStacks";
import { loadOpentypeFont, loadSymbolFallbackOpentypeFonts } from "../fonts/registry";
import { outlineTextWithFallback } from "../fonts/textOutliner";
import {
  ALL_LEGEND_POSITIONS,
  type KeyboardDocument,
  type LegendFontId,
  type NodeId,
} from "../model/schema";
import {
  adjustHexBrightnessHex,
  collectExportKeys,
  computeLegendPlacement,
  isLightHex,
} from "./exportCommon";
import { computeWrappedLineYs, wrapLegendText } from "./legendWrap";
import { contoursToSvgPathD } from "./svgPath";
import type { ResolvedKeyGeometry } from "./types";

export interface SvgExportOptions {
  targetGroupId: NodeId;
  /** Default true: converts legends to portable vector `<path>` outlines via opentype.js. */
  outlineLegends: boolean;
  transparentBackground: boolean;
  backgroundColor: string;
  paddingMm: number;
  wireframe?: boolean;
  showUnitBounds?: boolean;
  showStemCrosshairs?: boolean;
  includeLegends?: boolean;
  excludeIgnoredForManufacturing?: boolean;
  /** Optional pre-loaded opentype fonts (useful for Node/Vitest tests). */
  fontOverrides?: Partial<Record<LegendFontId, opentype.Font | null>>;
  /** Optional pre-loaded symbol fallback fonts (useful for Node/Vitest tests). */
  symbolFallbackOverrides?: opentype.Font[];
}

function fmt(n: number): string {
  const s = n.toFixed(4);
  if (s === "-0.0000") return "0";
  return s.replace(/\.?0+$/, "");
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function renderLegendToSvg(
  text: string,
  placement: ReturnType<typeof computeLegendPlacement>,
  color: string,
  fontId: LegendFontId,
  outlineLegends: boolean,
  otFont: opentype.Font | null,
  fallbackFonts: readonly opentype.Font[],
): string {
  if (outlineLegends && (otFont || fallbackFonts.length > 0)) {
    const outlined = outlineTextWithFallback({
      text,
      primaryFont: otFont,
      fallbackFonts,
      placement,
    });
    if (outlined.allCovered && outlined.pathD) {
      return `<path d="${outlined.pathD}" fill="${escapeXml(color)}" />`;
    }
  }

  // Fallback or explicit <text> element mode (word-wrapped into positioned <text> lines)
  const textAnchor =
    placement.align === "center"
      ? "middle"
      : placement.align === "right"
        ? "end"
        : "start";
  const dominantBaseline =
    placement.baseline === "top"
      ? "text-before-edge"
      : placement.baseline === "bottom"
        ? "text-after-edge"
        : "central";
  const cssFamily = getLegendFontCss(fontId);
  const weight = getLegendFontWeight(fontId);

  const measureFallback = (str: string) => {
    if (otFont) {
      return otFont.getAdvanceWidth(str, placement.fontSizeMm);
    }
    return Array.from(str).length * placement.fontSizeMm * 0.58;
  };
  const lines = wrapLegendText(text, placement.maxWidthMm, measureFallback);
  const lineYs = computeWrappedLineYs(placement, lines.length);

  return lines
    .map((line, i) =>
      line.length === 0
        ? ""
        : `<text x="${fmt(placement.x)}" y="${fmt(lineYs[i]!)}" fill="${escapeXml(color)}" font-family="${escapeXml(cssFamily)}" font-weight="${weight}" font-size="${fmt(placement.fontSizeMm)}" text-anchor="${textAnchor}" dominant-baseline="${dominantBaseline}">${escapeXml(line)}</text>`,
    )
    .filter(Boolean)
    .join("");
}

export function buildKeySvgElements(
  keyGeom: ResolvedKeyGeometry,
  index: number,
  options: {
    wireframe: boolean;
    showUnitBounds: boolean;
    showStemCrosshairs: boolean;
    includeLegends: boolean;
    outlineLegends: boolean;
    fonts: Map<LegendFontId, opentype.Font | null>;
    symbolFallbacks: readonly opentype.Font[];
  },
): { defs: string[]; body: string } {
  const defs: string[] = [];
  const parts: string[] = [];
  const attrs = keyGeom.attributes;
  const opacity = attrs.effectiveOpacity.toNumber();
  const unitD = contoursToSvgPathD(keyGeom.unitContours);
  const keycapD = contoursToSvgPathD(keyGeom.keycapContours);
  const keytopD = contoursToSvgPathD(keyGeom.keytopContours);

  if (options.wireframe) {
    if (options.showUnitBounds && unitD) {
      parts.push(
        `<path d="${unitD}" fill="none" stroke="#94a3b8" stroke-width="0.15" stroke-dasharray="1 0.8" />`,
      );
    }
    if (keycapD) {
      parts.push(`<path d="${keycapD}" fill="none" stroke="#111827" stroke-width="0.28" />`);
    }
    if (keytopD) {
      parts.push(`<path d="${keytopD}" fill="none" stroke="#475569" stroke-width="0.16" />`);
    }
    if (options.showStemCrosshairs) {
      const c = keyGeom.stemCenterMm;
      parts.push(
        `<line x1="${fmt(c.x - 1.5)}" y1="${fmt(c.y)}" x2="${fmt(c.x + 1.5)}" y2="${fmt(c.y)}" stroke="#111827" stroke-width="0.2" />`,
        `<line x1="${fmt(c.x)}" y1="${fmt(c.y - 1.5)}" x2="${fmt(c.x)}" y2="${fmt(c.y + 1.5)}" stroke="#111827" stroke-width="0.2" />`,
      );
    }
  } else {
    const capColor = attrs.keycapColor.value;
    const skirtColor = adjustHexBrightnessHex(capColor, 0.82);
    const skirtStroke = adjustHexBrightnessHex(capColor, 0.52);
    const keytopStroke = adjustHexBrightnessHex(capColor, 0.72);
    const lightCap = isLightHex(capColor);

    if (options.showUnitBounds && unitD) {
      parts.push(
        `<path d="${unitD}" fill="none" stroke="#94a3b8" stroke-width="0.15" stroke-dasharray="1 0.8" />`,
      );
    }
    if (keycapD) {
      parts.push(
        `<path d="${keycapD}" fill="${escapeXml(skirtColor)}" stroke="${escapeXml(skirtStroke)}" stroke-width="0.22" />`,
      );
    }
    if (keytopD) {
      parts.push(`<path d="${keytopD}" fill="${escapeXml(capColor)}" />`);

      const shading = attrs.keytop.shading.value;
      const m = keyGeom.worldMatrix;
      const kt = keyGeom.keytopLocalBoundsMm;

      if (shading !== "flat") {
        const clipId = `kt-clip-${index}`;
        const gradId = `kt-grad-${index}`;
        defs.push(`<clipPath id="${clipId}"><path d="${keytopD}" /></clipPath>`);

        const ktCx = (kt.minX + kt.maxX) / 2;
        const ktCy = (kt.minY + kt.maxY) / 2;
        const ktW = Math.max(1, kt.maxX - kt.minX);
        const ktH = Math.max(1, kt.maxY - kt.minY);

        if (shading === "spherical") {
          const rOuter = Math.hypot(ktW, ktH) * 0.55;
          defs.push(
            `<radialGradient id="${gradId}" gradientUnits="userSpaceOnUse" cx="${fmt(ktCx)}" cy="${fmt(ktCy)}" r="${fmt(rOuter)}">` +
              `<stop offset="0%" stop-color="#000000" stop-opacity="${lightCap ? "0.13" : "0.34"}" />` +
              `<stop offset="65%" stop-color="#000000" stop-opacity="0.03" />` +
              `<stop offset="100%" stop-color="#ffffff" stop-opacity="${lightCap ? "0.22" : "0.10"}" />` +
              `</radialGradient>`,
          );
        } else {
          defs.push(
            `<linearGradient id="${gradId}" gradientUnits="userSpaceOnUse" x1="${fmt(kt.minX)}" y1="${fmt(ktCy)}" x2="${fmt(kt.maxX)}" y2="${fmt(ktCy)}">` +
              `<stop offset="0%" stop-color="#ffffff" stop-opacity="${lightCap ? "0.24" : "0.12"}" />` +
              `<stop offset="50%" stop-color="#000000" stop-opacity="${lightCap ? "0.11" : "0.30"}" />` +
              `<stop offset="100%" stop-color="#ffffff" stop-opacity="${lightCap ? "0.24" : "0.12"}" />` +
              `</linearGradient>`,
          );
        }

        const matrix = `matrix(${fmt(m.cos)} ${fmt(m.sin)} ${fmt(-m.sin)} ${fmt(m.cos)} ${fmt(m.tx)} ${fmt(m.ty)})`;
        parts.push(
          `<g clip-path="url(#${clipId})"><rect transform="${matrix}" x="${fmt(kt.minX - 1)}" y="${fmt(kt.minY - 1)}" width="${fmt(ktW + 2)}" height="${fmt(ktH + 2)}" fill="url(#${gradId})" /></g>`,
        );
      }

      parts.push(
        `<path d="${keytopD}" fill="none" stroke="${escapeXml(keytopStroke)}" stroke-width="0.16" />`,
      );
    }

    // Homing indicator (in key-local mm)
    if (keyGeom.homing !== "none") {
      const m = keyGeom.worldMatrix;
      const kt = keyGeom.keytopLocalBoundsMm;
      const ktCx = (kt.minX + kt.maxX) / 2;
      const ktCy = (kt.minY + kt.maxY) / 2;
      const ktW = Math.max(1, kt.maxX - kt.minX);
      const ktH = Math.max(1, kt.maxY - kt.minY);
      const matrix = `matrix(${fmt(m.cos)} ${fmt(m.sin)} ${fmt(-m.sin)} ${fmt(m.cos)} ${fmt(m.tx)} ${fmt(m.ty)})`;
      const fill = lightCap ? "#0f172a" : "#ffffff";
      const fillOp = lightCap ? "0.36" : "0.42";

      if (keyGeom.homing === "bar") {
        const barW = Math.min(4.6, ktW * 0.42);
        const barH = 0.55;
        const barY = kt.maxY - Math.min(2.1, ktH * 0.18);
        parts.push(
          `<rect transform="${matrix}" x="${fmt(ktCx - barW / 2)}" y="${fmt(barY - barH / 2)}" width="${fmt(barW)}" height="${fmt(barH)}" rx="${fmt(barH / 2)}" fill="${fill}" fill-opacity="${fillOp}" />`,
        );
      } else if (keyGeom.homing === "dot") {
        const dotY = kt.maxY - Math.min(2.4, ktH * 0.22);
        parts.push(
          `<circle transform="${matrix}" cx="${fmt(ktCx)}" cy="${fmt(dotY)}" r="0.65" fill="${fill}" fill-opacity="${fillOp}" />`,
        );
      } else if (keyGeom.homing === "scoop") {
        const r = Math.min(ktW, ktH) * 0.46;
        const scoopId = `scoop-grad-${index}`;
        defs.push(
          `<radialGradient id="${scoopId}" gradientUnits="userSpaceOnUse" cx="${fmt(ktCx)}" cy="${fmt(ktCy)}" r="${fmt(r)}">` +
            `<stop offset="10%" stop-color="#000000" stop-opacity="${lightCap ? "0.18" : "0.42"}" />` +
            `<stop offset="80%" stop-color="#000000" stop-opacity="0.04" />` +
            `<stop offset="100%" stop-color="#000000" stop-opacity="0" />` +
            `</radialGradient>`,
        );
        parts.push(
          `<circle transform="${matrix}" cx="${fmt(ktCx)}" cy="${fmt(ktCy)}" r="${fmt(r)}" fill="url(#${scoopId})" />`,
        );
      }
    }
  }

  // 12-position legends
  if (options.includeLegends) {
    const m = keyGeom.worldMatrix;
    const matrix = `matrix(${fmt(m.cos)} ${fmt(m.sin)} ${fmt(-m.sin)} ${fmt(m.cos)} ${fmt(m.tx)} ${fmt(m.ty)})`;
    const fontId = attrs.legendFont.value;
    const otFont = options.fonts.get(fontId) ?? null;
    const legendEls: string[] = [];

    for (const pos of ALL_LEGEND_POSITIONS) {
      const slot = attrs.legends[pos];
      if (!slot || slot.text.length === 0) continue;
      const placement = computeLegendPlacement(
        pos,
        keyGeom.keytopLocalBoundsMm,
        keyGeom.keycapLocalBoundsMm,
        Number(slot.fontSize.value) || 3.4,
      );
      const legendColor = options.wireframe ? "#111827" : slot.color.value;
      legendEls.push(
        renderLegendToSvg(
          slot.text,
          placement,
          legendColor,
          fontId,
          options.outlineLegends,
          otFont,
          options.symbolFallbacks,
        ),
      );
    }

    if (legendEls.length > 0) {
      parts.push(`<g transform="${matrix}">${legendEls.join("")}</g>`);
    }
  }

  const groupAttr = opacity < 0.999 ? ` opacity="${fmt(opacity)}"` : "";
  return {
    defs,
    body: `<g${groupAttr}>${parts.join("")}</g>`,
  };
}

/**
 * Generates a self-contained, exact mm-unit SVG string for the target group.
 * Defaults to outlining legends as vector `<path>` elements via `opentype.js`.
 */
export async function exportSvgString(
  doc: KeyboardDocument,
  scene: ResolvedScene,
  opts: SvgExportOptions,
): Promise<{ svg: string; widthMm: number; heightMm: number }> {
  const { keys, boundsMm } = collectExportKeys(
    doc,
    scene,
    opts.targetGroupId,
    Boolean(opts.wireframe || opts.showUnitBounds),
    Boolean(opts.excludeIgnoredForManufacturing),
  );

  const fontMap = new Map<LegendFontId, opentype.Font | null>();
  let symbolFallbacks: opentype.Font[] = [];
  if (opts.outlineLegends) {
    const needed = new Set<LegendFontId>();
    for (const k of keys) needed.add(k.attributes.legendFont.value);
    const [, loadedFallbacks] = await Promise.all([
      Promise.all(
        Array.from(needed).map(async (fid) => {
          if (opts.fontOverrides && fid in opts.fontOverrides) {
            fontMap.set(fid, opts.fontOverrides[fid] ?? null);
          } else {
            fontMap.set(fid, await loadOpentypeFont(fid));
          }
        }),
      ),
      opts.symbolFallbackOverrides !== undefined
        ? Promise.resolve(opts.symbolFallbackOverrides)
        : loadSymbolFallbackOpentypeFonts(),
    ]);
    symbolFallbacks = loadedFallbacks;
  }

  const pad = Math.max(0, opts.paddingMm);
  const vbX = boundsMm.minX - pad;
  const vbY = boundsMm.minY - pad;
  const widthMm = Math.max(1, boundsMm.maxX - boundsMm.minX + pad * 2);
  const heightMm = Math.max(1, boundsMm.maxY - boundsMm.minY + pad * 2);

  const allDefs: string[] = [];
  const allBodies: string[] = [];

  keys.forEach((k, idx) => {
    const built = buildKeySvgElements(k, idx, {
      wireframe: Boolean(opts.wireframe),
      showUnitBounds: Boolean(opts.showUnitBounds),
      showStemCrosshairs: Boolean(opts.showStemCrosshairs),
      includeLegends: opts.includeLegends ?? true,
      outlineLegends: opts.outlineLegends,
      fonts: fontMap,
      symbolFallbacks,
    });
    allDefs.push(...built.defs);
    allBodies.push(built.body);
  });

  const bgRect = opts.transparentBackground
    ? ""
    : `<rect x="${fmt(vbX)}" y="${fmt(vbY)}" width="${fmt(widthMm)}" height="${fmt(heightMm)}" fill="${escapeXml(opts.backgroundColor || "#ffffff")}" />`;

  const defsBlock = allDefs.length > 0 ? `<defs>${allDefs.join("")}</defs>` : "";

  const svg =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(widthMm)}mm" height="${fmt(heightMm)}mm" viewBox="${fmt(vbX)} ${fmt(vbY)} ${fmt(widthMm)} ${fmt(heightMm)}">` +
    defsBlock +
    bgRect +
    allBodies.join("") +
    `</svg>`;

  return { svg, widthMm, heightMm };
}
