import type { ContourPath, ContourSegment, Point2D, Rect2D } from "../render/types";
import type { Poly2D } from "./types";

const GEOM_EPS = 1e-7;
const COLLINEAR_EPS = 1e-6;

/**
 * Removes near-duplicate consecutive vertices and collinear mid-edge vertices
 * from a closed 2D polygon.
 */
export function cleanPolygonVertices(poly: readonly Point2D[]): Point2D[] {
  // 1. Remove consecutive duplicate points
  const deduped: Point2D[] = [];
  for (const p of poly) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > GEOM_EPS) {
      deduped.push(p);
    }
  }
  while (
    deduped.length > 1 &&
    Math.hypot(
      deduped[0]!.x - deduped[deduped.length - 1]!.x,
      deduped[0]!.y - deduped[deduped.length - 1]!.y,
    ) <= GEOM_EPS
  ) {
    deduped.pop();
  }
  if (deduped.length < 3) return deduped;

  // 2. Remove collinear vertices along straight edges
  const out: Point2D[] = [];
  const n = deduped.length;
  for (let i = 0; i < n; i += 1) {
    const prev = deduped[(i - 1 + n) % n]!;
    const curr = deduped[i]!;
    const next = deduped[(i + 1) % n]!;
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);
    if (len1 <= GEOM_EPS || len2 <= GEOM_EPS) continue;
    const cross = (dx1 * dy2 - dy1 * dx2) / (len1 * len2);
    const dot = (dx1 * dx2 + dy1 * dy2) / (len1 * len2);
    if (Math.abs(cross) <= COLLINEAR_EPS && dot > 0) {
      continue;
    }
    out.push(curr);
  }
  return out;
}

/**
 * Converts a closed polygon into a sharp (0 mm fillet) `ContourPath` of line segments.
 */
export function polygonToSharpContour(poly: readonly Point2D[]): ContourPath {
  const verts = cleanPolygonVertices(poly);
  const n = verts.length;
  if (n < 3) return { segments: [] };

  const segments: ContourSegment[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = verts[i]!;
    const b = verts[(i + 1) % n]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) > GEOM_EPS) {
      segments.push({ type: "line", from: a, to: b });
    }
  }
  return { segments };
}

export interface FilletPolygonResult {
  contour: ContourPath;
  clampedCornerCount: number;
}

/**
 * Analytically fillets every corner of an arbitrary closed 2D cutout polygon
 * (any corner angles, orthogonal or rotated) into exact `LINE` + `ARC` segments.
 *
 * Winding convention (Y-down coordinates):
 * - Solid plate material is ALWAYS to the LEFT of every directed edge
 *   (cutout holes are wound CW; nested floating islands are wound CCW).
 * - Therefore:
 *   - `cross(uIn, uOut) > 0` (CW turn) => inside / **concave** corner of plate material (`concaveRadiusMm`).
 *   - `cross(uIn, uOut) < 0` (CCW turn) => protruding / **convex** corner of plate material (`convexRadiusMm`).
 *
 * Automatically clamps adjacent corner tangent distances against each edge's length
 * so arcs never overlap or self-intersect.
 */
export function filletCutoutPolygon(
  poly: Poly2D,
  concaveRadiusMm: number,
  convexRadiusMm: number,
): FilletPolygonResult {
  const verts = cleanPolygonVertices(poly);
  const n = verts.length;
  if (n < 3) return { contour: { segments: [] }, clampedCornerCount: 0 };

  const concaveR = Math.max(0, concaveRadiusMm);
  const convexR = Math.max(0, convexRadiusMm);

  if (concaveR <= GEOM_EPS && convexR <= GEOM_EPS) {
    return { contour: polygonToSharpContour(verts), clampedCornerCount: 0 };
  }

  interface CornerGeom {
    vertex: Point2D;
    uInX: number;
    uInY: number;
    uOutX: number;
    uOutY: number;
    cross: number;
    tanHalfTheta: number;
    requestedR: number;
    dist: number; // tangent pullback along each adjacent edge
    clamped: boolean;
  }

  const edgeLens: number[] = new Array(n);
  for (let i = 0; i < n; i += 1) {
    const a = verts[i]!;
    const b = verts[(i + 1) % n]!;
    edgeLens[i] = Math.hypot(b.x - a.x, b.y - a.y);
  }

  const corners: CornerGeom[] = [];
  for (let i = 0; i < n; i += 1) {
    const prev = verts[(i - 1 + n) % n]!;
    const curr = verts[i]!;
    const next = verts[(i + 1) % n]!;

    const inLen = edgeLens[(i - 1 + n) % n]!;
    const outLen = edgeLens[i]!;

    const uInX = (curr.x - prev.x) / inLen;
    const uInY = (curr.y - prev.y) / inLen;
    const uOutX = (next.x - curr.x) / outLen;
    const uOutY = (next.y - curr.y) / outLen;

    const cross = uInX * uOutY - uInY * uOutX;
    // Interior angle θ between (-uIn) and uOut
    const cosTheta = Math.max(-1, Math.min(1, -uInX * uOutX - uInY * uOutY));
    const theta = Math.acos(cosTheta);
    const tanHalfTheta = Math.tan(theta / 2);

    const isPlateConcave = cross > 0;
    const requestedR = isPlateConcave ? concaveR : convexR;

    let dist = 0;
    if (
      requestedR > GEOM_EPS &&
      Math.abs(cross) > COLLINEAR_EPS &&
      tanHalfTheta > GEOM_EPS &&
      Number.isFinite(tanHalfTheta)
    ) {
      dist = requestedR / tanHalfTheta;
    }

    corners.push({
      vertex: curr,
      uInX,
      uInY,
      uOutX,
      uOutY,
      cross,
      tanHalfTheta,
      requestedR,
      dist,
      clamped: false,
    });
  }

  // Simultaneous pairwise edge-budget clamping:
  // For every edge i between corner i and corner (i+1), compute edgeScale[i] so d_i + d_{i+1} <= edgeLen[i].
  // Applying min(edgeScale[prevEdge], edgeScale[nextEdge]) to every corner preserves symmetry across
  // equal edges and strictly guarantees d_i + d_{i+1} <= edgeLen[i] for all edges in one pass.
  const edgeScales: number[] = new Array(n).fill(1);
  for (let i = 0; i < n; i += 1) {
    const c0 = corners[i]!;
    const c1 = corners[(i + 1) % n]!;
    const sum = c0.dist + c1.dist;
    const maxBudget = Math.max(0, edgeLens[i]! - 1e-5);
    if (sum > maxBudget && sum > GEOM_EPS) {
      edgeScales[i] = maxBudget / sum;
    }
  }
  for (let i = 0; i < n; i += 1) {
    const c = corners[i]!;
    const scale = Math.min(edgeScales[(i - 1 + n) % n]!, edgeScales[i]!);
    if (scale < 1 - GEOM_EPS && c.dist > GEOM_EPS) {
      c.dist *= scale;
      c.clamped = true;
    }
  }

  let clampedCornerCount = 0;
  interface ResolvedCorner {
    entry: Point2D;
    exit: Point2D;
    radius: number;
    center?: Point2D;
    startAngle?: number;
    endAngle?: number;
    anticlockwise?: boolean;
  }

  const resolved: ResolvedCorner[] = corners.map((c) => {
    if (c.clamped) clampedCornerCount += 1;
    const radius = c.dist * c.tanHalfTheta;
    if (radius <= 1e-5 || c.dist <= 1e-5) {
      return { entry: c.vertex, exit: c.vertex, radius: 0 };
    }

    const entry: Point2D = {
      x: c.vertex.x - c.uInX * c.dist,
      y: c.vertex.y - c.uInY * c.dist,
    };
    const exit: Point2D = {
      x: c.vertex.x + c.uOutX * c.dist,
      y: c.vertex.y + c.uOutY * c.dist,
    };

    // Normal from entry toward arc center (right normal for CW turn, left normal for CCW turn)
    const isCwTurn = c.cross > 0;
    const nx = isCwTurn ? -c.uInY : c.uInY;
    const ny = isCwTurn ? c.uInX : -c.uInX;
    const center: Point2D = {
      x: entry.x + nx * radius,
      y: entry.y + ny * radius,
    };
    const startAngle = Math.atan2(entry.y - center.y, entry.x - center.x);
    const endAngle = Math.atan2(exit.y - center.y, exit.x - center.x);

    return {
      entry,
      exit,
      radius,
      center,
      startAngle,
      endAngle,
      anticlockwise: !isCwTurn,
    };
  });

  const segments: ContourSegment[] = [];
  for (let i = 0; i < n; i += 1) {
    const c = resolved[i]!;
    const nextC = resolved[(i + 1) % n]!;

    if (
      c.radius > 1e-5 &&
      c.center &&
      c.startAngle !== undefined &&
      c.endAngle !== undefined &&
      c.anticlockwise !== undefined
    ) {
      segments.push({
        type: "arc",
        center: c.center,
        radius: c.radius,
        startAngle: c.startAngle,
        endAngle: c.endAngle,
        anticlockwise: c.anticlockwise,
        from: c.entry,
        to: c.exit,
      });
    }

    if (Math.hypot(nextC.entry.x - c.exit.x, nextC.entry.y - c.exit.y) > 1e-5) {
      segments.push({
        type: "line",
        from: c.exit,
        to: nextC.entry,
      });
    }
  }

  return {
    contour: { segments },
    clampedCornerCount,
  };
}

/**
 * Computes the axis-aligned bounding box of a `ContourPath` (including arc extrema).
 */
export function computeContourAabb(contour: ContourPath): Rect2D {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  const include = (x: number, y: number) => {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };

  for (const seg of contour.segments) {
    include(seg.from.x, seg.from.y);
    include(seg.to.x, seg.to.y);
    if (seg.type === "arc") {
      // Sample mid-point of arc to keep tight bounds for non-cardinal arcs too
      const tau = Math.PI * 2;
      let delta = seg.endAngle - seg.startAngle;
      if (seg.anticlockwise) {
        if (delta >= 0) delta -= tau;
      } else {
        if (delta <= 0) delta += tau;
      }
      for (const frac of [0.25, 0.5, 0.75]) {
        const a = seg.startAngle + delta * frac;
        include(seg.center.x + Math.cos(a) * seg.radius, seg.center.y + Math.sin(a) * seg.radius);
      }
    }
  }

  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return { minX, minY, maxX, maxY };
}
