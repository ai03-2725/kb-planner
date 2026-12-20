import type opentype from "opentype.js";
import type { PDFDocument, PDFPage } from "pdf-lib";
import type { ResolvedScene } from "../engine/geometry";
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
  parseHexRgb,
} from "./exportCommon";
import { buildKeySvgElements } from "./exportSvg";
import type { ContourPath, Rect2D, ResolvedKeyGeometry } from "./types";

export const MM_TO_PT = 72 / 25.4;

export type PageSizeId = "a4" | "letter" | "a3";
export type PageOrientation = "auto" | "portrait" | "landscape";

export interface PageSizeSpec {
  id: PageSizeId;
  label: string;
  widthMm: number;
  heightMm: number;
}

export const PAGE_SIZES: Record<PageSizeId, PageSizeSpec> = {
  a4: { id: "a4", label: "A4 (210 × 297 mm)", widthMm: 210, heightMm: 297 },
  letter: { id: "letter", label: "US Letter (215.9 × 279.4 mm)", widthMm: 215.9, heightMm: 279.4 },
  a3: { id: "a3", label: "A3 (297 × 420 mm)", widthMm: 297, heightMm: 420 },
};

export interface PrintTile {
  row: number;
  col: number;
  worldMinXMm: number;
  worldMinYMm: number;
  worldMaxXMm: number;
  worldMaxYMm: number;
}

export interface PrintTilingPlan {
  pageSize: PageSizeId;
  resolvedOrientation: "portrait" | "landscape";
  pageWidthMm: number;
  pageHeightMm: number;
  marginMm: number;
  headerMm: number;
  footerMm: number;
  tileWidthMm: number;
  tileHeightMm: number;
  overlapMm: number;
  cols: number;
  rows: number;
  contentBoundsMm: Rect2D;
  tiles: PrintTile[];
}

export interface PdfPrintOptions {
  targetGroupId: NodeId;
  pageSize: PageSizeId;
  orientation: PageOrientation;
  /** True = ink-saving wireframe outlines + switch/stem centers; False = full cosmetic colors. */
  wireframe: boolean;
  includeLegends: boolean;
  showUnitBounds: boolean;
  excludeIgnoredForManufacturing?: boolean;
  fontOverrides?: Partial<Record<LegendFontId, opentype.Font | null>>;
  symbolFallbackOverrides?: opentype.Font[];
}

function fmt(n: number): string {
  const s = n.toFixed(4);
  if (s === "-0.0000") return "0";
  return s.replace(/\.?0+$/, "");
}

type PdfLibModule = typeof import("pdf-lib");

function hexToPdfRgb(pdfLib: PdfLibModule, hex: string) {
  const [r, g, b] = parseHexRgb(hex);
  return pdfLib.rgb(r / 255, g / 255, b / 255);
}

/**
 * Computes exact multi-page 1:1 tiling geometry for a given world bounding box
 * and paper size, auto-selecting portrait vs. landscape when `orientation === "auto"`.
 */
export function computePrintTiling(
  boundsMm: Rect2D,
  pageSize: PageSizeId,
  orientation: PageOrientation,
): PrintTilingPlan {
  const spec = PAGE_SIZES[pageSize];
  const marginMm = 12;
  const headerMm = 8;
  const footerMm = 15; // Reserves space for the 100mm calibration scale bar
  const overlapMm = 10;
  const contentPadMm = 4;

  const padded: Rect2D = {
    minX: boundsMm.minX - contentPadMm,
    minY: boundsMm.minY - contentPadMm,
    maxX: boundsMm.maxX + contentPadMm,
    maxY: boundsMm.maxY + contentPadMm,
  };
  const contentW = Math.max(1, padded.maxX - padded.minX);
  const contentH = Math.max(1, padded.maxY - padded.minY);

  const buildForOrientation = (orient: "portrait" | "landscape"): PrintTilingPlan => {
    const pageWidthMm = orient === "portrait" ? spec.widthMm : spec.heightMm;
    const pageHeightMm = orient === "portrait" ? spec.heightMm : spec.widthMm;
    const tileWidthMm = pageWidthMm - marginMm * 2;
    const tileHeightMm = pageHeightMm - marginMm * 2 - headerMm - footerMm;

    const stepX = Math.max(10, tileWidthMm - overlapMm);
    const stepY = Math.max(10, tileHeightMm - overlapMm);

    const cols = contentW <= tileWidthMm ? 1 : Math.ceil((contentW - overlapMm) / stepX);
    const rows = contentH <= tileHeightMm ? 1 : Math.ceil((contentH - overlapMm) / stepY);

    // Center the content cleanly across the total tiled span
    const totalSpanW = cols === 1 ? tileWidthMm : tileWidthMm + (cols - 1) * stepX;
    const totalSpanH = rows === 1 ? tileHeightMm : tileHeightMm + (rows - 1) * stepY;
    const startX = padded.minX - (totalSpanW - contentW) / 2;
    const startY = padded.minY - (totalSpanH - contentH) / 2;

    const tiles: PrintTile[] = [];
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const minX = startX + c * stepX;
        const minY = startY + r * stepY;
        tiles.push({
          row: r,
          col: c,
          worldMinXMm: minX,
          worldMinYMm: minY,
          worldMaxXMm: minX + tileWidthMm,
          worldMaxYMm: minY + tileHeightMm,
        });
      }
    }

    return {
      pageSize,
      resolvedOrientation: orient,
      pageWidthMm,
      pageHeightMm,
      marginMm,
      headerMm,
      footerMm,
      tileWidthMm,
      tileHeightMm,
      overlapMm,
      cols,
      rows,
      contentBoundsMm: padded,
      tiles,
    };
  };

  if (orientation !== "auto") {
    return buildForOrientation(orientation);
  }

  const portrait = buildForOrientation("portrait");
  const landscape = buildForOrientation("landscape");
  return landscape.tiles.length <= portrait.tiles.length ? landscape : portrait;
}

/**
 * Converts a ContourPath into a cubic-Bezier-only SVG path string (`M`, `L`, `C`, `Z`)
 * translated into tile-local mm coordinates (`p - (originX, originY)`) so `pdf-lib`
 * renders circular outer/inner corner fillets with sub-micron precision.
 */
export function contourToCubicSvgPathD(
  contour: ContourPath,
  originXMm: number,
  originYMm: number,
): string {
  const segs = contour.segments;
  if (segs.length === 0) return "";
  const parts: string[] = [
    `M ${fmt(segs[0]!.from.x - originXMm)} ${fmt(segs[0]!.from.y - originYMm)}`,
  ];

  for (const seg of segs) {
    if (seg.type === "line") {
      parts.push(`L ${fmt(seg.to.x - originXMm)} ${fmt(seg.to.y - originYMm)}`);
    } else {
      // Normalize angular sweep Δ in (-π, π] according to anticlockwise flag
      let delta = seg.endAngle - seg.startAngle;
      if (seg.anticlockwise) {
        while (delta > 0) delta -= Math.PI * 2;
        while (delta <= -Math.PI * 2) delta += Math.PI * 2;
      } else {
        while (delta < 0) delta += Math.PI * 2;
        while (delta >= Math.PI * 2) delta -= Math.PI * 2;
      }

      const r = seg.radius;
      const k = (4 / 3) * Math.tan(delta / 4);
      const cos1 = Math.cos(seg.startAngle);
      const sin1 = Math.sin(seg.startAngle);
      const cos2 = Math.cos(seg.endAngle);
      const sin2 = Math.sin(seg.endAngle);

      const x1 = seg.from.x - originXMm;
      const y1 = seg.from.y - originYMm;
      const x2 = seg.to.x - originXMm;
      const y2 = seg.to.y - originYMm;

      const c1x = x1 - k * r * sin1;
      const c1y = y1 + k * r * cos1;
      const c2x = x2 + k * r * sin2;
      const c2y = y2 - k * r * cos2;

      parts.push(
        `C ${fmt(c1x)} ${fmt(c1y)} ${fmt(c2x)} ${fmt(c2y)} ${fmt(x2)} ${fmt(y2)}`,
      );
    }
  }

  parts.push("Z");
  return parts.join(" ");
}

function contoursToCubicSvgPathD(
  contours: readonly ContourPath[],
  originXMm: number,
  originYMm: number,
): string {
  return contours
    .map((c) => contourToCubicSvgPathD(c, originXMm, originYMm))
    .filter(Boolean)
    .join(" ");
}

function drawRegistrationMark(
  pdfLib: PdfLibModule,
  page: PDFPage,
  xPt: number,
  yPt: number,
): void {
  const r = 2.2 * MM_TO_PT;
  const arm = 3.5 * MM_TO_PT;
  const c = pdfLib.rgb(0.35, 0.35, 0.35);
  page.drawCircle({ x: xPt, y: yPt, size: r, borderColor: c, borderWidth: 0.5 });
  page.drawLine({ start: { x: xPt - arm, y: yPt }, end: { x: xPt + arm, y: yPt }, color: c, thickness: 0.5 });
  page.drawLine({ start: { x: xPt, y: yPt - arm }, end: { x: xPt, y: yPt + arm }, color: c, thickness: 0.5 });
}

function drawCalibrationBar(
  pdfLib: PdfLibModule,
  page: PDFPage,
  xPt: number,
  yPt: number,
  font: Awaited<ReturnType<PDFDocument["embedFont"]>>,
): void {
  const barLenMm = 100;
  const barLenPt = barLenMm * MM_TO_PT;
  const barH = 3.2 * MM_TO_PT;
  const dark = pdfLib.rgb(0.1, 0.1, 0.1);
  const muted = pdfLib.rgb(0.35, 0.35, 0.35);

  // Outer 100mm calibration box + alternating 10mm ruler ticks
  page.drawRectangle({
    x: xPt,
    y: yPt,
    width: barLenPt,
    height: barH,
    borderColor: dark,
    borderWidth: 0.6,
  });

  for (let mm = 0; mm < barLenMm; mm += 10) {
    if ((mm / 10) % 2 === 0) {
      page.drawRectangle({
        x: xPt + mm * MM_TO_PT,
        y: yPt,
        width: 10 * MM_TO_PT,
        height: barH * 0.45,
        color: dark,
      });
    }
    const tickH = mm % 50 === 0 ? barH + 2.5 : barH + 1.2;
    page.drawLine({
      start: { x: xPt + mm * MM_TO_PT, y: yPt },
      end: { x: xPt + mm * MM_TO_PT, y: yPt + tickH },
      color: dark,
      thickness: 0.5,
    });
  }
  // End 100mm tick
  page.drawLine({
    start: { x: xPt + barLenPt, y: yPt },
    end: { x: xPt + barLenPt, y: yPt + barH + 2.5 },
    color: dark,
    thickness: 0.5,
  });

  page.drawText("0", { x: xPt - 1.5, y: yPt + barH + 4, size: 6.5, font, color: dark });
  page.drawText("50 mm", {
    x: xPt + 50 * MM_TO_PT - 9,
    y: yPt + barH + 4,
    size: 6.5,
    font,
    color: dark,
  });
  page.drawText("100.0 mm", {
    x: xPt + barLenPt - 14,
    y: yPt + barH + 4,
    size: 6.5,
    font,
    color: dark,
  });
  page.drawText("Calibration scale (1:1) — print at 100% / Actual Size and verify with ruler", {
    x: xPt + barLenPt + 10,
    y: yPt + 2,
    size: 7,
    font,
    color: muted,
  });
}

function keyIntersectsTile(key: ResolvedKeyGeometry, tile: PrintTile): boolean {
  return (
    key.unitAabb.maxX >= tile.worldMinXMm - 1 &&
    key.unitAabb.minX <= tile.worldMaxXMm + 1 &&
    key.unitAabb.maxY >= tile.worldMinYMm - 1 &&
    key.unitAabb.minY <= tile.worldMaxYMm + 1
  );
}

/**
 * Generates a true-scale 1:1 multi-page tiled vector PDF (`Uint8Array`)
 * with alignment registration marks and a 100 mm calibration scale bar.
 */
export async function exportTrueScalePdf(
  doc: KeyboardDocument,
  scene: ResolvedScene,
  opts: PdfPrintOptions,
): Promise<{ pdfBytes: Uint8Array; plan: PrintTilingPlan }> {
  const { keys, boundsMm } = collectExportKeys(
    doc,
    scene,
    opts.targetGroupId,
    true,
    Boolean(opts.excludeIgnoredForManufacturing),
  );
  const plan = computePrintTiling(boundsMm, opts.pageSize, opts.orientation);

  const fontMap = new Map<LegendFontId, opentype.Font | null>();
  let symbolFallbacks: opentype.Font[] = [];
  if (opts.includeLegends) {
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

  const pdfLib = await import("pdf-lib");
  const {
    PDFDocument: PdfDocCtor,
    StandardFonts,
    rgb,
    pushGraphicsState,
    popGraphicsState,
    rectangle,
    clip,
    endPath,
  } = pdfLib;

  const pdfDoc = await PdfDocCtor.create();
  pdfDoc.setTitle(`${doc.name} (1:1 Scale)`);
  pdfDoc.setCreator("Keyboard Planner (ai03-kb-planner)");
  const labelFont = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const labelFontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWPt = plan.pageWidthMm * MM_TO_PT;
  const pageHPt = plan.pageHeightMm * MM_TO_PT;
  const tileLeftPt = plan.marginMm * MM_TO_PT;
  const tileBottomPt = (plan.marginMm + plan.footerMm) * MM_TO_PT;
  const tileWPt = plan.tileWidthMm * MM_TO_PT;
  const tileHPt = plan.tileHeightMm * MM_TO_PT;
  const tileTopPt = tileBottomPt + tileHPt;

  const isMultiTile = plan.tiles.length > 1;

  for (const tile of plan.tiles) {
    const page = pdfDoc.addPage([pageWPt, pageHPt]);

    // Header
    const tileLabel = `Tile Row ${tile.row + 1}/${plan.rows}, Col ${tile.col + 1}/${plan.cols}`;
    page.drawText(
      `${doc.name || "Keyboard Layout"}  •  1:1 Scale (${opts.wireframe ? "Wireframe" : "Color"})  •  ${tileLabel}`,
      {
        x: tileLeftPt,
        y: tileTopPt + 3 * MM_TO_PT,
        size: 8.5,
        font: labelFontBold,
        color: rgb(0.15, 0.15, 0.15),
      },
    );

    // Subtle tile frame border (cut/align guide)
    page.drawRectangle({
      x: tileLeftPt,
      y: tileBottomPt,
      width: tileWPt,
      height: tileHPt,
      borderColor: rgb(0.72, 0.72, 0.72),
      borderWidth: 0.5,
      borderDashArray: [3, 3],
    });

    // Multi-page overlap guides & registration crosshairs
    if (isMultiTile) {
      const ovPt = plan.overlapMm * MM_TO_PT;
      const guideColor = rgb(0.55, 0.65, 0.78);
      if (tile.col > 0) {
        page.drawLine({
          start: { x: tileLeftPt + ovPt, y: tileBottomPt },
          end: { x: tileLeftPt + ovPt, y: tileTopPt },
          color: guideColor,
          thickness: 0.4,
          dashArray: [2, 2],
        });
      }
      if (tile.col < plan.cols - 1) {
        page.drawLine({
          start: { x: tileLeftPt + tileWPt - ovPt, y: tileBottomPt },
          end: { x: tileLeftPt + tileWPt - ovPt, y: tileTopPt },
          color: guideColor,
          thickness: 0.4,
          dashArray: [2, 2],
        });
      }
      if (tile.row > 0) {
        page.drawLine({
          start: { x: tileLeftPt, y: tileTopPt - ovPt },
          end: { x: tileLeftPt + tileWPt, y: tileTopPt - ovPt },
          color: guideColor,
          thickness: 0.4,
          dashArray: [2, 2],
        });
      }
      if (tile.row < plan.rows - 1) {
        page.drawLine({
          start: { x: tileLeftPt, y: tileBottomPt + ovPt },
          end: { x: tileLeftPt + tileWPt, y: tileBottomPt + ovPt },
          color: guideColor,
          thickness: 0.4,
          dashArray: [2, 2],
        });
      }

      // Corner alignment registration crosshairs at the inner overlap corners
      const markInset = ovPt * 0.5;
      drawRegistrationMark(pdfLib, page, tileLeftPt + markInset, tileTopPt - markInset);
      drawRegistrationMark(pdfLib, page, tileLeftPt + tileWPt - markInset, tileTopPt - markInset);
      drawRegistrationMark(pdfLib, page, tileLeftPt + markInset, tileBottomPt + markInset);
      drawRegistrationMark(pdfLib, page, tileLeftPt + tileWPt - markInset, tileBottomPt + markInset);
    }

    // Clip keys strictly to the printable tile window
    page.pushOperators(
      pushGraphicsState(),
      rectangle(tileLeftPt, tileBottomPt, tileWPt, tileHPt),
      clip(),
      endPath(),
    );

    const tileKeys = keys.filter((k) => keyIntersectsTile(k, tile));

    for (const k of tileKeys) {
      const attrs = k.attributes;
      const opacity = attrs.effectiveOpacity.toNumber();
      const unitD = contoursToCubicSvgPathD(k.unitContours, tile.worldMinXMm, tile.worldMinYMm);
      const keycapD = contoursToCubicSvgPathD(k.keycapContours, tile.worldMinXMm, tile.worldMinYMm);
      const keytopD = contoursToCubicSvgPathD(k.keytopContours, tile.worldMinXMm, tile.worldMinYMm);

      if (opts.wireframe) {
        if (opts.showUnitBounds && unitD) {
          page.drawSvgPath(unitD, {
            x: tileLeftPt,
            y: tileTopPt,
            scale: MM_TO_PT,
            borderColor: rgb(0.62, 0.65, 0.7),
            borderWidth: 0.35,
            borderDashArray: [2, 2],
            borderOpacity: opacity,
          });
        }
        if (keycapD) {
          page.drawSvgPath(keycapD, {
            x: tileLeftPt,
            y: tileTopPt,
            scale: MM_TO_PT,
            borderColor: rgb(0.08, 0.08, 0.08),
            borderWidth: 0.75,
            borderOpacity: opacity,
          });
        }
        if (keytopD) {
          page.drawSvgPath(keytopD, {
            x: tileLeftPt,
            y: tileTopPt,
            scale: MM_TO_PT,
            borderColor: rgb(0.42, 0.45, 0.5),
            borderWidth: 0.4,
            borderOpacity: opacity,
          });
        }

        // Switch / stem center crosshair (+)
        const sxPt = tileLeftPt + (k.stemCenterMm.x - tile.worldMinXMm) * MM_TO_PT;
        const syPt = tileTopPt - (k.stemCenterMm.y - tile.worldMinYMm) * MM_TO_PT;
        const armPt = 1.6 * MM_TO_PT;
        page.drawLine({
          start: { x: sxPt - armPt, y: syPt },
          end: { x: sxPt + armPt, y: syPt },
          color: rgb(0.08, 0.08, 0.08),
          thickness: 0.55,
          opacity,
        });
        page.drawLine({
          start: { x: sxPt, y: syPt - armPt },
          end: { x: sxPt, y: syPt + armPt },
          color: rgb(0.08, 0.08, 0.08),
          thickness: 0.55,
          opacity,
        });
      } else {
        const capHex = attrs.keycapColor.value;
        const skirtHex = adjustHexBrightnessHex(capHex, 0.82);
        const skirtStrokeHex = adjustHexBrightnessHex(capHex, 0.52);
        const keytopStrokeHex = adjustHexBrightnessHex(capHex, 0.72);

        if (opts.showUnitBounds && unitD) {
          page.drawSvgPath(unitD, {
            x: tileLeftPt,
            y: tileTopPt,
            scale: MM_TO_PT,
            borderColor: rgb(0.62, 0.65, 0.7),
            borderWidth: 0.35,
            borderDashArray: [2, 2],
            borderOpacity: opacity,
          });
        }
        if (keycapD) {
          page.drawSvgPath(keycapD, {
            x: tileLeftPt,
            y: tileTopPt,
            scale: MM_TO_PT,
            color: hexToPdfRgb(pdfLib, skirtHex),
            borderColor: hexToPdfRgb(pdfLib, skirtStrokeHex),
            borderWidth: 0.55,
            opacity,
            borderOpacity: opacity,
          });
        }
        if (keytopD) {
          page.drawSvgPath(keytopD, {
            x: tileLeftPt,
            y: tileTopPt,
            scale: MM_TO_PT,
            color: hexToPdfRgb(pdfLib, capHex),
            borderColor: hexToPdfRgb(pdfLib, keytopStrokeHex),
            borderWidth: 0.4,
            opacity,
            borderOpacity: opacity,
          });
        }
      }

      // Legends via opentype vector outlines with per-character symbol font fallback
      // (renders rotated legends, Google Sans Flex ROND=100, and Unicode symbols like ⏏, ⌘, ⌥!)
      if (opts.includeLegends) {
        const fontId = attrs.legendFont.value;
        const otFont = fontMap.get(fontId) ?? null;

        if (otFont || symbolFallbacks.length > 0) {
          const m = k.worldMatrix;
          for (const pos of ALL_LEGEND_POSITIONS) {
            const slot = attrs.legends[pos];
            if (!slot || !slot.text) continue;
            const placement = computeLegendPlacement(
              pos,
              k.keytopLocalBoundsMm,
              k.keycapLocalBoundsMm,
              Number(slot.fontSize.value) || 3.4,
            );
            const outlined = outlineTextWithFallback({
              text: slot.text,
              primaryFont: otFont,
              fallbackFonts: symbolFallbacks,
              placement,
              transformPt: (x, y) => [
                m.cos * x - m.sin * y + m.tx - tile.worldMinXMm,
                m.sin * x + m.cos * y + m.ty - tile.worldMinYMm,
              ],
            });

            if (outlined.pathD) {
              page.drawSvgPath(outlined.pathD, {
                x: tileLeftPt,
                y: tileTopPt,
                scale: MM_TO_PT,
                color: opts.wireframe ? rgb(0.12, 0.12, 0.12) : hexToPdfRgb(pdfLib, slot.color.value),
                opacity,
              });
            }
          }
        }
      }
    }

    page.pushOperators(popGraphicsState());

    // 100mm calibration scale bar on Tile (0,0) (and footer info on all tiles)
    const calY = plan.marginMm * MM_TO_PT + 1.5 * MM_TO_PT;
    if (tile.row === 0 && tile.col === 0) {
      drawCalibrationBar(pdfLib, page, tileLeftPt, calY, labelFont);
    } else {
      page.drawText(
        "Print at 100% / Actual Size. Align corner crosshairs with adjacent tiles.",
        {
          x: tileLeftPt,
          y: calY + 2,
          size: 7.5,
          font: labelFont,
          color: rgb(0.4, 0.4, 0.4),
        },
      );
    }
  }

  const pdfBytes = await pdfDoc.save();
  return { pdfBytes, plan };
}

/**
 * Secondary (Not Recommended) Direct Browser Print:
 * Opens a clean print window containing mm-sized tiled SVG pages with a 100mm
 * calibration bar and triggers `window.print()`.
 */
export async function openDirectBrowserPrint(
  doc: KeyboardDocument,
  scene: ResolvedScene,
  opts: PdfPrintOptions,
): Promise<boolean> {
  const { keys, boundsMm } = collectExportKeys(
    doc,
    scene,
    opts.targetGroupId,
    true,
    Boolean(opts.excludeIgnoredForManufacturing),
  );
  const plan = computePrintTiling(boundsMm, opts.pageSize, opts.orientation);

  const fontMap = new Map<LegendFontId, opentype.Font | null>();
  let symbolFallbacks: opentype.Font[] = [];
  if (opts.includeLegends) {
    const needed = new Set<LegendFontId>();
    for (const k of keys) needed.add(k.attributes.legendFont.value);
    const [, loadedFallbacks] = await Promise.all([
      Promise.all(
        Array.from(needed).map(async (fid) => {
          fontMap.set(fid, await loadOpentypeFont(fid));
        }),
      ),
      loadSymbolFallbackOpentypeFonts(),
    ]);
    symbolFallbacks = loadedFallbacks;
  }

  const pageSheets = plan.tiles.map((tile, pageIdx) => {
    const tileKeys = keys.filter((k) => keyIntersectsTile(k, tile));
    const defs: string[] = [];
    const bodies: string[] = [];

    tileKeys.forEach((k, idx) => {
      const built = buildKeySvgElements(k, pageIdx * 1000 + idx, {
        wireframe: opts.wireframe,
        showUnitBounds: opts.showUnitBounds,
        showStemCrosshairs: opts.wireframe,
        includeLegends: opts.includeLegends,
        outlineLegends: true,
        fonts: fontMap,
        symbolFallbacks,
      });
      defs.push(...built.defs);
      bodies.push(built.body);
    });

    const calBar =
      tile.row === 0 && tile.col === 0
        ? `<div class="cal"><div class="cal-bar"></div><span>100.0 mm calibration scale — verify with ruler</span></div>`
        : `<div class="cal"><span>Align corner guides with adjacent tiles</span></div>`;

    return `
      <section class="sheet">
        <div class="header">${doc.name || "Keyboard"} • 1:1 Direct Print • Tile R${tile.row + 1}/C${tile.col + 1}</div>
        <svg xmlns="http://www.w3.org/2000/svg"
             width="${fmt(plan.tileWidthMm)}mm"
             height="${fmt(plan.tileHeightMm)}mm"
             viewBox="${fmt(tile.worldMinXMm)} ${fmt(tile.worldMinYMm)} ${fmt(plan.tileWidthMm)} ${fmt(plan.tileHeightMm)}"
             class="tile-svg">
          ${defs.length > 0 ? `<defs>${defs.join("")}</defs>` : ""}
          ${bodies.join("")}
        </svg>
        ${calBar}
      </section>
    `;
  });

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${doc.name || "Keyboard"} — 1:1 Direct Print</title>
  <style>
    @page { size: ${plan.pageWidthMm}mm ${plan.pageHeightMm}mm; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; font-family: system-ui, sans-serif; color: #111; background: #fff; }
    .sheet {
      width: ${plan.pageWidthMm}mm;
      height: ${plan.pageHeightMm}mm;
      padding: ${plan.marginMm}mm;
      page-break-after: always;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .sheet:last-child { page-break-after: auto; }
    .header { font-size: 9pt; font-weight: 600; height: ${plan.headerMm}mm; }
    .tile-svg { display: block; border: 0.3mm dashed #aaa; }
    .cal { height: ${plan.footerMm}mm; display: flex; align-items: center; gap: 4mm; font-size: 7.5pt; color: #444; }
    .cal-bar { width: 100mm; height: 3mm; border: 0.4mm solid #111; background: repeating-linear-gradient(90deg, #111 0 10mm, #fff 10mm 20mm); }
  </style>
</head>
<body>
  ${pageSheets.join("\n")}
  <script>window.onload = () => { window.print(); };</script>
</body>
</html>`;

  const win = window.open("", "_blank");
  if (!win) return false;
  win.document.open();
  win.document.write(html);
  win.document.close();
  return true;
}
