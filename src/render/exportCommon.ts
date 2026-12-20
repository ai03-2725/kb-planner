import { mergeAabbs, type ResolvedScene } from "../engine/geometry";
import { collectDescendantKeyIds } from "../model/resolve";
import type { KeyboardDocument, LegendPosition, NodeId } from "../model/schema";
import type { Rect2D, ResolvedKeyGeometry } from "./types";

export interface ExportTargetData {
  keys: ResolvedKeyGeometry[];
  boundsMm: Rect2D;
}

/**
 * Collects all resolved keys belonging to `targetGroupId` (or the whole keyboard
 * when `targetGroupId === doc.rootGroupId`) along with their tight world mm bounds.
 * When `excludeIgnoredForManufacturing` is true, omits any key that is marked
 * `ignoreForManufacturing` directly or via any non-root ancestor group.
 */
export function collectExportKeys(
  doc: KeyboardDocument,
  scene: ResolvedScene,
  targetGroupId: NodeId,
  useUnitBounds = false,
  excludeIgnoredForManufacturing = false,
): ExportTargetData {
  const keyIds = collectDescendantKeyIds(doc, targetGroupId);
  const keys = keyIds
    .map((id) => scene.keys[id])
    .filter((k): k is ResolvedKeyGeometry => {
      if (k === undefined) return false;
      if (excludeIgnoredForManufacturing && k.attributes.effectiveIgnoreForManufacturing) {
        return false;
      }
      return true;
    });

  const aabbs = keys.map((k) => (useUnitBounds ? k.unitAabb : k.keycapAabb));
  const merged = mergeAabbs(aabbs) ?? { minX: 0, minY: 0, maxX: 19.05, maxY: 19.05 };

  return { keys, boundsMm: merged };
}

export function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [226, 230, 236];
}

export function adjustHexBrightnessHex(hex: string, factor: number): string {
  const [r, g, b] = parseHexRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clamp(v).toString(16).padStart(2, "0");
  return `#${toHex(r * factor)}${toHex(g * factor)}${toHex(b * factor)}`;
}

export function isLightHex(hex: string): boolean {
  const [r, g, b] = parseHexRgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b > 140;
}

export interface LegendPlacement {
  x: number;
  y: number;
  align: "left" | "center" | "right";
  baseline: "top" | "middle" | "bottom";
  fontSizeMm: number;
  maxWidthMm: number;
}

export function computeLegendPlacement(
  pos: LegendPosition,
  kt: Rect2D,
  kc: Rect2D,
  rawFontSizeMm: number,
): LegendPlacement {
  const padX = Math.min(0.95, (kt.maxX - kt.minX) * 0.1);
  const padY = Math.min(0.85, (kt.maxY - kt.minY) * 0.1);
  const frontBevelH = Math.max(0.6, kc.maxY - kt.maxY);
  const frontMidY = kt.maxY + frontBevelH * 0.52;

  let fontSizeMm = Math.max(1.0, rawFontSizeMm || 3.4);
  if (pos.startsWith("front-")) {
    fontSizeMm = Math.min(fontSizeMm * 0.72, frontBevelH * 0.72);
  }

  const left = kt.minX + padX;
  const centerX = (kt.minX + kt.maxX) / 2;
  const right = kt.maxX - padX;
  const top = kt.minY + padY;
  const centerY = (kt.minY + kt.maxY) / 2;
  const bottom = kt.maxY - padY;

  const align: "left" | "center" | "right" = pos.endsWith("-left")
    ? "left"
    : pos.endsWith("-right")
      ? "right"
      : "center";
  const x = pos.endsWith("-left") ? left : pos.endsWith("-right") ? right : centerX;

  let y = top;
  let baseline: "top" | "middle" | "bottom" = "top";
  if (pos.startsWith("center-")) {
    y = centerY;
    baseline = "middle";
  } else if (pos.startsWith("bottom-")) {
    y = bottom;
    baseline = "bottom";
  } else if (pos.startsWith("front-")) {
    y = frontMidY;
    baseline = "middle";
  }

  return {
    x,
    y,
    align,
    baseline,
    fontSizeMm,
    maxWidthMm: Math.max(2, kt.maxX - kt.minX - padX * 2),
  };
}

export function sanitizeFilename(name: string): string {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-+|-+$/g, "") || "keyboard"
  );
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
