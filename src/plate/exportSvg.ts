import { contourToSvgPathD } from "../render/svgPath";
import type { PlateBuildResult } from "./types";

function fmt(n: number): string {
  const cleaned = Math.abs(n) < 1e-9 ? 0 : n;
  return Number(cleaned.toFixed(6)).toString();
}

/**
 * Serializes a built plate into a true-scale 1:1 millimeter SVG in native Y-down
 * coordinates with semantic `<g>` layers (`#outline`, `#switches`, `#stabilizers` / `#cutouts`).
 */
export function exportPlateSvg(plate: PlateBuildResult): string {
  const b = plate.boundsMm ?? { minX: 0, minY: 0, maxX: 100, maxY: 100 };
  const width = Math.max(1, b.maxX - b.minX);
  const height = Math.max(1, b.maxY - b.minY);

  const lines: string[] = [];
  lines.push(`<?xml version="1.0" encoding="UTF-8"?>`);
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(width)}mm" height="${fmt(height)}mm" viewBox="${fmt(b.minX)} ${fmt(b.minY)} ${fmt(width)} ${fmt(height)}">`,
  );

  if (plate.outlines.length > 0) {
    lines.push(`  <g id="outline" fill="none" stroke="#000000" stroke-width="0.1">`);
    for (const outline of plate.outlines) {
      const d = contourToSvgPathD(outline);
      if (d) lines.push(`    <path d="${d}" />`);
    }
    lines.push(`  </g>`);
  }

  if (plate.combineCutouts) {
    lines.push(`  <g id="cutouts" fill="none" stroke="#d00000" stroke-width="0.1">`);
    for (const cutout of plate.cutouts) {
      const d = contourToSvgPathD(cutout.contour);
      if (d) lines.push(`    <path d="${d}" />`);
    }
    lines.push(`  </g>`);
  } else {
    const switches = plate.cutouts.filter((c) => c.category === "switch");
    const stabilizers = plate.cutouts.filter((c) => c.category === "stabilizer");

    if (switches.length > 0) {
      lines.push(`  <g id="switches" fill="none" stroke="#d00000" stroke-width="0.1">`);
      for (const cutout of switches) {
        const d = contourToSvgPathD(cutout.contour);
        if (d) lines.push(`    <path d="${d}" />`);
      }
      lines.push(`  </g>`);
    }

    if (stabilizers.length > 0) {
      lines.push(`  <g id="stabilizers" fill="none" stroke="#0055cc" stroke-width="0.1">`);
      for (const cutout of stabilizers) {
        const d = contourToSvgPathD(cutout.contour);
        if (d) lines.push(`    <path d="${d}" />`);
      }
      lines.push(`  </g>`);
    }
  }

  lines.push(`</svg>`);
  return `${lines.join("\n")}\n`;
}

/**
 * Formats a cross-platform filename-safe local timestamp `YYYYMMDD-HHMMSS`.
 */
export function formatPlateFilenameTimestamp(date = new Date()): string {
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
