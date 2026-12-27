import type { Path64, Paths64, PolyPath64 } from "clipper2-ts";
import { ensureClockwiseYDown, polygonSignedAreaYDown } from "./primitives";
import type { Poly2D } from "./types";

const CLIPPER_SCALE = 1e5; // 0.00001 mm resolution

type ClipperModule = typeof import("clipper2-ts");

let clipperPromise: Promise<ClipperModule> | null = null;

/**
 * Lazily loads `clipper2-ts` on demand so it stays out of the main layout editor bundle.
 */
export function loadClipper(): Promise<ClipperModule> {
  if (!clipperPromise) {
    clipperPromise = import("clipper2-ts");
  }
  return clipperPromise;
}

function toPath64(poly: Poly2D): Path64 {
  return poly.map((p) => ({
    x: Math.round(p.x * CLIPPER_SCALE),
    y: Math.round(p.y * CLIPPER_SCALE),
  }));
}

function fromPath64(path: Path64): Poly2D {
  return path.map((p) => ({
    x: p.x / CLIPPER_SCALE,
    y: p.y / CLIPPER_SCALE,
  }));
}

function ensureRoleWindingYDown(poly: Poly2D, role: "hole" | "island"): Poly2D {
  const area = polygonSignedAreaYDown(poly);
  if (role === "hole") {
    // Clockwise in Y-down => area > 0
    return area < 0 ? [...poly].reverse() : [...poly];
  }
  // Counter-clockwise in Y-down => area < 0
  return area > 0 ? [...poly].reverse() : [...poly];
}

export interface HierarchicalCutoutPoly {
  poly: Poly2D;
  role: "hole" | "island";
}

function extractPolyTreeNodes(
  clipper: ClipperModule,
  root: PolyPath64,
  out: HierarchicalCutoutPoly[],
): void {
  const visit = (node: PolyPath64) => {
    const count = node.count;
    for (let i = 0; i < count; i += 1) {
      const child = node.child(i);
      const raw = child.poly;
      if (raw && raw.length >= 3) {
        const cleaned = clipper.trimCollinear(raw, false);
        if (cleaned.length >= 3) {
          // In Clipper2 PolyTree: depth 1 (isHole === false) is a cutout hole in the plate;
          // depth 2 (isHole === true) is a floating solid island inside a cutout hole.
          const role: "hole" | "island" = child.isHole ? "island" : "hole";
          out.push({
            poly: ensureRoleWindingYDown(fromPath64(cleaned), role),
            role,
          });
        }
      }
      visit(child);
    }
  };
  visit(root);
}

/**
 * Computes the exact boolean union of arbitrary closed cutout polygons,
 * preserving top-level cutout holes and any nested floating solid islands.
 */
export async function unionCutoutPolygons(
  polys: readonly Poly2D[],
): Promise<HierarchicalCutoutPoly[]> {
  if (polys.length === 0) return [];
  const clipper = await loadClipper();

  const subjects: Paths64 = polys
    .filter((p) => p.length >= 3)
    .map((p) => {
      const path = toPath64(ensureClockwiseYDown(p));
      // Ensure Clipper sees positive-area subject polygons
      return clipper.isPositive(path) ? path : clipper.reversePath(path);
    });

  if (subjects.length === 0) return [];

  const tree = new clipper.PolyTree64();
  clipper.booleanOpWithPolyTree(
    clipper.ClipType.Union,
    subjects,
    null,
    tree,
    clipper.FillRule.NonZero,
  );

  const result: HierarchicalCutoutPoly[] = [];
  extractPolyTreeNodes(clipper, tree, result);
  return result;
}

/**
 * Applies kerf compensation (half of total kerf width) to a set of cutout polygons
 * (holes shrink inward by `halfKerfMm`; islands grow outward by `halfKerfMm`).
 *
 * When `combineGroup` is true, offsets the entire hierarchy together as a single
 * boolean-consistent set (so kerfed holes & islands resolve cleanly if they meet).
 * When `combineGroup` is false, offsets each polygon independently and reports
 * how many collapsed completely.
 */
export async function applyKerfToCutouts(
  items: readonly HierarchicalCutoutPoly[],
  halfKerfMm: number,
  combineGroup: boolean,
): Promise<{
  items: HierarchicalCutoutPoly[];
  collapsedCount: number;
}> {
  if (items.length === 0 || halfKerfMm <= 1e-9) {
    return { items: [...items], collapsedCount: 0 };
  }

  const clipper = await loadClipper();
  const deltaScaled = halfKerfMm * CLIPPER_SCALE;

  if (combineGroup) {
    // Orient holes positive and islands negative for Clipper2's ClipperOffset
    const offsetter = new clipper.ClipperOffset(4, 0, false, false);
    for (const item of items) {
      let path = toPath64(item.poly);
      const isPos = clipper.isPositive(path);
      if (item.role === "hole" && !isPos) {
        path = clipper.reversePath(path);
      } else if (item.role === "island" && isPos) {
        path = clipper.reversePath(path);
      }
      offsetter.addPath(path, clipper.JoinType.Miter, clipper.EndType.Polygon);
    }

    const tree = new clipper.PolyTree64();
    // Negative delta shrinks positive (hole) paths inward and grows negative (island) paths outward
    offsetter.execute(-deltaScaled, tree);

    const out: HierarchicalCutoutPoly[] = [];
    extractPolyTreeNodes(clipper, tree, out);

    const origHoles = items.filter((i) => i.role === "hole").length;
    const outHoles = out.filter((i) => i.role === "hole").length;
    return {
      items: out,
      collapsedCount: Math.max(0, origHoles - outHoles),
    };
  }

  // Uncombined mode: offset each cutout polygon independently
  const out: HierarchicalCutoutPoly[] = [];
  let collapsedCount = 0;

  for (const item of items) {
    let path = toPath64(item.poly);
    const isPos = clipper.isPositive(path);
    if (!isPos) {
      path = clipper.reversePath(path);
    }
    const delta = item.role === "hole" ? -deltaScaled : deltaScaled;
    const offsetPaths = clipper.inflatePaths(
      [path],
      delta,
      clipper.JoinType.Miter,
      clipper.EndType.Polygon,
      4,
    );
    const valid = offsetPaths
      .map((p) => clipper.trimCollinear(p, false))
      .filter((p) => p.length >= 3);

    if (valid.length === 0) {
      collapsedCount += 1;
      continue;
    }

    for (const p of valid) {
      out.push({
        poly: ensureRoleWindingYDown(fromPath64(p), item.role),
        role: item.role,
      });
    }
  }

  return { items: out, collapsedCount };
}

/**
 * Computes a sharp, deterministic union of key unit-bound polygons (with optional outward padding)
 * for the "Tight Outline" plate outline mode.
 */
export async function buildTightOutlinePolygons(
  unitPolys: readonly Poly2D[],
  paddingMm: number,
): Promise<Poly2D[]> {
  if (unitPolys.length === 0) return [];
  const clipper = await loadClipper();

  const subjects: Paths64 = unitPolys
    .filter((p) => p.length >= 3)
    .map((p) => {
      const path = toPath64(ensureClockwiseYDown(p));
      return clipper.isPositive(path) ? path : clipper.reversePath(path);
    });

  if (subjects.length === 0) return [];

  let merged = clipper.union(subjects, clipper.FillRule.NonZero);
  if (paddingMm > 1e-9 && merged.length > 0) {
    merged = clipper.inflatePaths(
      merged,
      paddingMm * CLIPPER_SCALE,
      clipper.JoinType.Miter,
      clipper.EndType.Polygon,
      4,
    );
  }

  // Extract outer contours only (positive area in Clipper)
  const out: Poly2D[] = [];
  for (const p of merged) {
    if (!clipper.isPositive(p)) continue;
    const cleaned = clipper.trimCollinear(p, false);
    if (cleaned.length >= 3) {
      out.push(ensureClockwiseYDown(fromPath64(cleaned)));
    }
  }
  return out;
}

/**
 * Tests whether a point lies strictly outside a set of closed CW Y-down outline polygons
 * (using Clipper2 exact point-in-polygon).
 */
export async function isPointInsideAnyOutline(
  point: { x: number; y: number },
  outlines: readonly Poly2D[],
): Promise<boolean> {
  if (outlines.length === 0) return true;
  const clipper = await loadClipper();
  const pt64 = {
    x: Math.round(point.x * CLIPPER_SCALE),
    y: Math.round(point.y * CLIPPER_SCALE),
  };
  for (const outline of outlines) {
    const res = clipper.pointInPolygon(pt64, toPath64(outline));
    if (res !== clipper.PointInPolygonResult.IsOutside) {
      return true;
    }
  }
  return false;
}
