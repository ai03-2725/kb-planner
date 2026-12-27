import type { ContourPath, ContourSegment, Point2D, Rect2D } from "../render/types";
import type { Poly2D } from "./types";

const GEOM_EPS = 1e-7;
const COLLINEAR_EPS = 1e-6;
/** Interior bends gentler than 15° are treated as smooth sampled curves (not sharp corners to fillet). */
const SMOOTH_CURVE_DOT_THRESHOLD = Math.cos((15 * Math.PI) / 180);

function fitCircleThrough3Points(
  a: Point2D,
  b: Point2D,
  c: Point2D,
): { center: Point2D; radius: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-8) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  const radius = Math.hypot(a.x - cx, a.y - cy);
  if (!Number.isFinite(radius) || radius < 0.05 || radius > 5000) return null;
  return { center: { x: cx, y: cy }, radius };
}

function isSmoothArcStep(curr: ContourSegment, next: ContourSegment): number {
  if (curr.type !== "line" || next.type !== "line") return 0;
  if (Math.hypot(curr.to.x - next.from.x, curr.to.y - next.from.y) > 1e-4) return 0;

  const dx1 = curr.to.x - curr.from.x;
  const dy1 = curr.to.y - curr.from.y;
  const len1 = Math.hypot(dx1, dy1);
  const dx2 = next.to.x - next.from.x;
  const dy2 = next.to.y - next.from.y;
  const len2 = Math.hypot(dx2, dy2);
  if (len1 <= 1e-5 || len2 <= 1e-5) return 0;

  const dot = (dx1 * dx2 + dy1 * dy2) / (len1 * len2);
  const cross = (dx1 * dy2 - dy1 * dx2) / (len1 * len2);
  // Must be a genuine small curve step (between ~0.5° and 20°)
  if (dot < Math.cos((20 * Math.PI) / 180) || Math.abs(cross) < 0.008) return 0;
  return cross > 0 ? 1 : -1;
}

/**
 * Collapses runs of >= 4 consecutive short, constant-curvature line segments
 * (from sampled circular arcs after boolean/kerf operations) back into exact
 * single `ARC` segments so DXF/SVG exports emit clean CAD arcs.
 */
function reconstructCircularArcs(inputSegments: ContourSegment[]): ContourSegment[] {
  const n = inputSegments.length;
  if (n < 4) return inputSegments;

  // Rotate segment order so index 0 does not sit inside the middle of a smooth arc run
  // (Clipper2 often starts polygons at an extreme vertex such as the apex of a semicircle).
  let startOffset = 0;
  for (let k = 0; k < n; k += 1) {
    const prev = inputSegments[(k - 1 + n) % n]!;
    const curr = inputSegments[k]!;
    if (isSmoothArcStep(prev, curr) === 0) {
      startOffset = k;
      break;
    }
  }
  const segments =
    startOffset === 0
      ? inputSegments
      : [...inputSegments.slice(startOffset), ...inputSegments.slice(0, startOffset)];

  const out: ContourSegment[] = [];
  let i = 0;

  while (i < n) {
    const seg = segments[i]!;
    if (seg.type !== "line") {
      out.push(seg);
      i += 1;
      continue;
    }

    // Try to grow a smooth, constant-curvature run of consecutive line segments
    let runEnd = i;
    let turnSign = 0;

    while (runEnd + 1 < n) {
      const sign = isSmoothArcStep(segments[runEnd]!, segments[runEnd + 1]!);
      if (sign === 0) break;
      if (turnSign === 0) turnSign = sign;
      else if (sign !== turnSign) break;
      runEnd += 1;
    }

    const runLen = runEnd - i + 1;
    if (runLen >= 4) {
      const tryFitRun = (startIdx: number, endIdx: number): ContourSegment | null => {
        if (endIdx - startIdx + 1 < 4) return null;
        const pts: Point2D[] = [segments[startIdx]!.from];
        for (let k = startIdx; k <= endIdx; k += 1) {
          pts.push(segments[k]!.to);
        }

        const midIdx = Math.floor(pts.length / 2);
        const fit = fitCircleThrough3Points(pts[0]!, pts[midIdx]!, pts[pts.length - 1]!);
        if (!fit) return null;

        const tol = Math.max(0.002, fit.radius * 0.002);
        for (const p of pts) {
          if (Math.abs(Math.hypot(p.x - fit.center.x, p.y - fit.center.y) - fit.radius) > tol) {
            return null;
          }
        }

        const from = pts[0]!;
        const to = pts[pts.length - 1]!;
        const startAngle = Math.atan2(from.y - fit.center.y, from.x - fit.center.x);
        const endAngle = Math.atan2(to.y - fit.center.y, to.x - fit.center.x);
        const anticlockwise = turnSign < 0;

        const tau = Math.PI * 2;
        let sweep = endAngle - startAngle;
        if (anticlockwise) {
          while (sweep >= 0) sweep -= tau;
        } else {
          while (sweep <= 0) sweep += tau;
        }
        if (Math.abs(sweep) >= (350 * Math.PI) / 180) return null;

        return {
          type: "arc",
          center: fit.center,
          radius: fit.radius,
          startAngle,
          endAngle,
          anticlockwise,
          from,
          to,
        };
      };

      // Try full run first; if adjacent tangent lines or filleted connector chords
      // were pulled into the run at either/both ends, trim them while preserving them intact.
      const fullArc = tryFitRun(i, runEnd);
      if (fullArc) {
        out.push(fullArc);
        i = runEnd + 1;
        continue;
      }

      if (runLen >= 5) {
        const trimStartArc = tryFitRun(i + 1, runEnd);
        if (trimStartArc) {
          out.push(segments[i]!, trimStartArc);
          i = runEnd + 1;
          continue;
        }
        const trimEndArc = tryFitRun(i, runEnd - 1);
        if (trimEndArc) {
          out.push(trimEndArc);
          i = runEnd;
          continue;
        }
      }

      if (runLen >= 6) {
        const innerArc = tryFitRun(i + 1, runEnd - 1);
        if (innerArc) {
          out.push(segments[i]!, innerArc);
          i = runEnd;
          continue;
        }
      }
    }

    out.push(seg);
    i += 1;
  }

  return out;
}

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
    const sharp = polygonToSharpContour(verts);
    return {
      contour: { segments: reconstructCircularArcs(sharp.segments) },
      clampedCornerCount: 0,
    };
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
    const forwardDot = uInX * uOutX + uInY * uOutY;
    // Interior angle θ between (-uIn) and uOut
    const cosTheta = Math.max(-1, Math.min(1, -forwardDot));
    const theta = Math.acos(cosTheta);
    const tanHalfTheta = Math.tan(theta / 2);

    const isPlateConcave = cross > 0;
    const requestedR = isPlateConcave ? concaveR : convexR;

    // Skip smooth discretized curve vertices (< 15° bend) so sampled arcs aren't re-filleted
    let dist = 0;
    if (
      requestedR > GEOM_EPS &&
      forwardDot <= SMOOTH_CURVE_DOT_THRESHOLD &&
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
    contour: { segments: reconstructCircularArcs(segments) },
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
