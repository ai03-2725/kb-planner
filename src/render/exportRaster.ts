import type { ResolvedScene } from "../engine/geometry";
import { ensureLegendFontLoaded, ensureSymbolsFallbackLoaded } from "../fonts/registry";
import type { KeyboardDocument, LegendFontId, NodeId } from "../model/schema";
import { drawSingleKey } from "./canvas2d";
import { collectExportKeys } from "./exportCommon";

export type RasterFormat = "png" | "jpg" | "webp" | "avif";

export interface RasterExportOptions {
  targetGroupId: NodeId;
  format: RasterFormat;
  /** Scale multiplier (`1` = 4 px/mm ≈ 76px per 1U, `2` = 8 px/mm, `4` = 16 px/mm). */
  scale: number;
  /** Optional explicit pixel width; overrides `scale` when set > 0. */
  customWidthPx?: number;
  transparentBackground: boolean;
  backgroundColor: string;
  paddingMm: number;
  wireframe?: boolean;
  quality?: number; // 0..1 for jpg/webp/avif
  excludeIgnoredForManufacturing?: boolean;
}

const BASE_PX_PER_MM = 4;

export function computeRasterDimensions(
  doc: KeyboardDocument,
  scene: ResolvedScene,
  opts: Pick<
    RasterExportOptions,
    | "targetGroupId"
    | "scale"
    | "customWidthPx"
    | "paddingMm"
    | "wireframe"
    | "excludeIgnoredForManufacturing"
  >,
): { widthPx: number; heightPx: number; pxPerMm: number; widthMm: number; heightMm: number } {
  const { boundsMm } = collectExportKeys(
    doc,
    scene,
    opts.targetGroupId,
    Boolean(opts.wireframe),
    Boolean(opts.excludeIgnoredForManufacturing),
  );
  const pad = Math.max(0, opts.paddingMm);
  const widthMm = Math.max(1, boundsMm.maxX - boundsMm.minX + pad * 2);
  const heightMm = Math.max(1, boundsMm.maxY - boundsMm.minY + pad * 2);

  let pxPerMm = BASE_PX_PER_MM * Math.max(0.25, opts.scale);
  if (opts.customWidthPx && opts.customWidthPx > 0) {
    pxPerMm = opts.customWidthPx / widthMm;
  }

  return {
    widthPx: Math.max(1, Math.round(widthMm * pxPerMm)),
    heightPx: Math.max(1, Math.round(heightMm * pxPerMm)),
    pxPerMm,
    widthMm,
    heightMm,
  };
}

/**
 * Renders the target group onto a detached HTMLCanvasElement using the exact
 * shared Canvas 2D key renderer, then encodes to PNG, JPG, WebP, or lazy-loaded
 * WASM AVIF (`@jsquash/avif`).
 */
export async function exportRasterImage(
  doc: KeyboardDocument,
  scene: ResolvedScene,
  opts: RasterExportOptions,
): Promise<{ blob: Blob; widthPx: number; heightPx: number }> {
  const { keys, boundsMm } = collectExportKeys(
    doc,
    scene,
    opts.targetGroupId,
    Boolean(opts.wireframe),
    Boolean(opts.excludeIgnoredForManufacturing),
  );

  // Ensure all referenced curated fonts are loaded before rasterizing
  const fonts = new Set<LegendFontId>();
  for (const k of keys) fonts.add(k.attributes.legendFont.value);
  await Promise.all([
    ensureSymbolsFallbackLoaded(),
    ...Array.from(fonts).map((f) => ensureLegendFontLoaded(f)),
  ]);

  const dims = computeRasterDimensions(doc, scene, opts);
  const pad = Math.max(0, opts.paddingMm);

  const canvas = document.createElement("canvas");
  canvas.width = dims.widthPx;
  canvas.height = dims.heightPx;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Unable to acquire 2D canvas context for export");
  }

  // JPG never supports transparency
  const useTransparent = opts.transparentBackground && opts.format !== "jpg";
  if (!useTransparent) {
    ctx.fillStyle = opts.backgroundColor || "#ffffff";
    ctx.fillRect(0, 0, dims.widthPx, dims.heightPx);
  }

  ctx.save();
  ctx.scale(dims.pxPerMm, dims.pxPerMm);
  ctx.translate(-boundsMm.minX + pad, -boundsMm.minY + pad);

  for (const keyGeom of keys) {
    drawSingleKey(ctx, keyGeom, dims.pxPerMm, {
      showUnitBounds: false,
      isSelected: false,
      isHovered: false,
      dimmed: false,
      wireframe: opts.wireframe,
      showStemCrosshair: opts.wireframe,
    });
  }

  ctx.restore();

  const quality = opts.quality ?? 0.92;

  if (opts.format === "avif") {
    // Lazy-loaded WASM AVIF encoder for consistent cross-browser AVIF support
    const imageData = ctx.getImageData(0, 0, dims.widthPx, dims.heightPx);
    const { encode } = await import("@jsquash/avif");
    const avifBuffer = await encode(imageData, {
      quality: Math.round(quality * 100),
      speed: 6,
    });
    return {
      blob: new Blob([avifBuffer], { type: "image/avif" }),
      widthPx: dims.widthPx,
      heightPx: dims.heightPx,
    };
  }

  const mime =
    opts.format === "png"
      ? "image/png"
      : opts.format === "jpg"
        ? "image/jpeg"
        : "image/webp";

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error(`Browser failed to encode ${opts.format.toUpperCase()} image`));
      },
      mime,
      opts.format === "png" ? undefined : quality,
    );
  });

  return { blob, widthPx: dims.widthPx, heightPx: dims.heightPx };
}
