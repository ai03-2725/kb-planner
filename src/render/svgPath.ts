import type { ContourPath } from "./types";

function fmt(n: number): string {
  // Trim trailing zeros cleanly up to 4 decimal places (0.0001mm resolution)
  const s = n.toFixed(4);
  if (s === "-0.0000") return "0";
  return s.replace(/\.?0+$/, "");
}

/**
 * Serializes a single closed ContourPath into an SVG path `d` attribute string
 * using exact `M`, `L`, `A`, and `Z` commands.
 */
export function contourToSvgPathD(contour: ContourPath): string {
  const segs = contour.segments;
  if (segs.length === 0) return "";
  const parts: string[] = [`M ${fmt(segs[0]!.from.x)} ${fmt(segs[0]!.from.y)}`];

  for (const seg of segs) {
    if (seg.type === "line") {
      parts.push(`L ${fmt(seg.to.x)} ${fmt(seg.to.y)}`);
    } else {
      // Every corner fillet arc is <= 90 degrees -> large-arc-flag is always 0.
      // In Y-down SVG coordinates: sweep=1 is clockwise (outer convex), sweep=0 is CCW (inner concave).
      const sweep = seg.anticlockwise ? 0 : 1;
      const r = fmt(seg.radius);
      parts.push(`A ${r} ${r} 0 0 ${sweep} ${fmt(seg.to.x)} ${fmt(seg.to.y)}`);
    }
  }

  parts.push("Z");
  return parts.join(" ");
}

export function contoursToSvgPathD(contours: readonly ContourPath[]): string {
  return contours.map(contourToSvgPathD).filter(Boolean).join(" ");
}
