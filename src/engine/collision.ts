import type { CollisionMode, NodeId } from "../model/schema";
import type { OBB2D, Point2D, Rect2D, ResolvedKeyGeometry } from "../render/types";
import type { ResolvedScene } from "./geometry";

const TOUCH_EPS_MM = 1e-4;

export interface ObbPairMeasurement {
  /** Negative for overlap (penetration depth), 0 for flush touch, positive for separation in mm. */
  distanceMm: number;
  witnessA: Point2D;
  witnessB: Point2D;
  overlapPolygon?: Point2D[];
}

export interface CollisionIssue {
  keyA: NodeId;
  keyB: NodeId;
  kind: "overlap" | "clearance";
  /** Negative for overlap depth in mm, positive (< minClearanceMm) for clearance gap in mm. */
  distanceMm: number;
  witnessA: Point2D;
  witnessB: Point2D;
  overlapPolygons: Point2D[][];
}

export interface CollisionReport {
  mode: CollisionMode;
  minClearanceMm: number;
  issues: CollisionIssue[];
  flaggedKeyIds: Set<NodeId>;
}

function dot(a: Point2D, b: Point2D): number {
  return a.x * b.x + a.y * b.y;
}

function aabbsWithinDistance(a: Rect2D, b: Rect2D, margin: number): boolean {
  return (
    a.maxX + margin >= b.minX &&
    b.maxX + margin >= a.minX &&
    a.maxY + margin >= b.minY &&
    b.maxY + margin >= a.minY
  );
}

function closestPointOnSegment(p: Point2D, a: Point2D, b: Point2D): Point2D {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq <= 1e-18) return a;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq));
  return { x: a.x + abx * t, y: a.y + aby * t };
}

/**
 * Clips a convex polygon `subject` against convex polygon `clipper`
 * (both in clockwise Y-down winding order) via Sutherland-Hodgman.
 */
export function clipConvexPolygons(
  subject: readonly Point2D[],
  clipper: readonly Point2D[],
): Point2D[] {
  let output: Point2D[] = [...subject];
  const m = clipper.length;
  if (m < 3 || output.length < 3) return [];

  for (let i = 0; i < m; i += 1) {
    const edgeA = clipper[i]!;
    const edgeB = clipper[(i + 1) % m]!;
    const input = output;
    output = [];
    if (input.length === 0) break;

    const ex = edgeB.x - edgeA.x;
    const ey = edgeB.y - edgeA.y;

    // In clockwise Y-down order, interior is on the RIGHT side: cross(edge, p - edgeA) >= 0
    const isInside = (p: Point2D): boolean => ex * (p.y - edgeA.y) - ey * (p.x - edgeA.x) >= -1e-9;

    const intersect = (s: Point2D, e: Point2D): Point2D => {
      const dx = e.x - s.x;
      const dy = e.y - s.y;
      const denom = ex * dy - ey * dx;
      if (Math.abs(denom) <= 1e-15) return s;
      const t = (ex * (edgeA.y - s.y) - ey * (edgeA.x - s.x)) / denom;
      return { x: s.x + t * dx, y: s.y + t * dy };
    };

    let s = input[input.length - 1]!;
    for (const e of input) {
      const sIn = isInside(s);
      const eIn = isInside(e);
      if (eIn) {
        if (!sIn) output.push(intersect(s, e));
        output.push(e);
      } else if (sIn) {
        output.push(intersect(s, e));
      }
      s = e;
    }
  }

  return output;
}

function polygonCentroid(poly: readonly Point2D[]): Point2D {
  if (poly.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of poly) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / poly.length, y: sy / poly.length };
}

/**
 * Exact signed distance between two convex OBBs in mm:
 *  - Negative: overlapping penetration depth (SAT minimum translation distance)
 *  - Zero: touching along an edge or corner
 *  - Positive: exact minimum Euclidean clearance between the two boxes
 */
export function measureObbPair(a: OBB2D, b: OBB2D): ObbPairMeasurement {
  const axes: [Point2D, Point2D, Point2D, Point2D] = [a.axisX, a.axisY, b.axisX, b.axisY];
  const delta: Point2D = { x: b.center.x - a.center.x, y: b.center.y - a.center.y };

  let maxGap = -Infinity;
  let minOverlapAxis: Point2D = a.axisX;

  for (const axis of axes) {
    const projA =
      a.halfWidth * Math.abs(dot(a.axisX, axis)) +
      a.halfHeight * Math.abs(dot(a.axisY, axis));
    const projB =
      b.halfWidth * Math.abs(dot(b.axisX, axis)) +
      b.halfHeight * Math.abs(dot(b.axisY, axis));
    const centerDist = Math.abs(dot(delta, axis));
    const gap = centerDist - (projA + projB);
    if (gap > maxGap) {
      maxGap = gap;
      minOverlapAxis = axis;
    }
  }

  // Strict overlap (beyond floating/touch tolerance)
  if (maxGap < -TOUCH_EPS_MM) {
    const overlapPoly = clipConvexPolygons(a.corners, b.corners);
    const mid =
      overlapPoly.length >= 3
        ? polygonCentroid(overlapPoly)
        : { x: (a.center.x + b.center.x) / 2, y: (a.center.y + b.center.y) / 2 };
    const halfPen = -maxGap * 0.5;
    const sign = dot(delta, minOverlapAxis) >= 0 ? 1 : -1;
    return {
      distanceMm: maxGap,
      witnessA: {
        x: mid.x + sign * minOverlapAxis.x * halfPen,
        y: mid.y + sign * minOverlapAxis.y * halfPen,
      },
      witnessB: {
        x: mid.x - sign * minOverlapAxis.x * halfPen,
        y: mid.y - sign * minOverlapAxis.y * halfPen,
      },
      overlapPolygon: overlapPoly.length >= 3 ? overlapPoly : undefined,
    };
  }

  // Separated or touching flush: compute exact minimum distance & witness points
  let bestDistSq = Infinity;
  let bestA: Point2D = a.center;
  let bestB: Point2D = b.center;

  for (let i = 0; i < 4; i += 1) {
    const pA = a.corners[i]!;
    for (let j = 0; j < 4; j += 1) {
      const q = closestPointOnSegment(pA, b.corners[j]!, b.corners[(j + 1) % 4]!);
      const dx = pA.x - q.x;
      const dy = pA.y - q.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestA = pA;
        bestB = q;
      }
    }
  }

  for (let j = 0; j < 4; j += 1) {
    const pB = b.corners[j]!;
    for (let i = 0; i < 4; i += 1) {
      const q = closestPointOnSegment(pB, a.corners[i]!, a.corners[(i + 1) % 4]!);
      const dx = q.x - pB.x;
      const dy = q.y - pB.y;
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestA = q;
        bestB = pB;
      }
    }
  }

  const dist = Math.sqrt(bestDistSq);
  return {
    distanceMm: dist <= TOUCH_EPS_MM ? 0 : dist,
    witnessA: bestA,
    witnessB: bestB,
  };
}

/**
 * Computes exact clearance/overlap between two keys in mm (handling L-shaped keys
 * decomposed into convex OBBs). Useful both for collision detection and for
 * interactive 2-key clearance readout.
 */
export function measureKeyPairDistance(
  keyA: ResolvedKeyGeometry,
  keyB: ResolvedKeyGeometry,
  mode: "unit" | "keycap",
): {
  distanceMm: number;
  witnessA: Point2D;
  witnessB: Point2D;
  overlapPolygons: Point2D[][];
} {
  const obbsA = mode === "unit" ? keyA.unitObbs : keyA.keycapObbs;
  const obbsB = mode === "unit" ? keyB.unitObbs : keyB.keycapObbs;

  let worstDist = Infinity;
  let bestWitnessA: Point2D = keyA.stemCenterMm;
  let bestWitnessB: Point2D = keyB.stemCenterMm;
  const overlapPolygons: Point2D[][] = [];

  for (const oa of obbsA) {
    for (const ob of obbsB) {
      const m = measureObbPair(oa, ob);
      if (m.overlapPolygon && m.overlapPolygon.length >= 3) {
        overlapPolygons.push(m.overlapPolygon);
      }
      if (m.distanceMm < worstDist) {
        worstDist = m.distanceMm;
        bestWitnessA = m.witnessA;
        bestWitnessB = m.witnessB;
      }
    }
  }

  return {
    distanceMm: worstDist,
    witnessA: bestWitnessA,
    witnessB: bestWitnessB,
    overlapPolygons,
  };
}

/**
 * Runs broadphase + exact narrowphase collision & minimum-clearance checks
 * across all active (non-ignored) keys in the resolved scene.
 */
export function detectCollisions(
  scene: ResolvedScene,
  mode: CollisionMode,
  minClearanceMm: number,
): CollisionReport {
  const flaggedKeyIds = new Set<NodeId>();
  const issues: CollisionIssue[] = [];

  if (mode === "none") {
    return { mode, minClearanceMm, issues, flaggedKeyIds };
  }

  const threshold = mode === "keycap" ? Math.max(0, minClearanceMm) : 0;
  const activeKeys = scene.keyList.filter(
    (k) => !k.attributes.effectiveIgnoreCollisions,
  );
  const n = activeKeys.length;

  for (let i = 0; i < n; i += 1) {
    const ka = activeKeys[i]!;
    const aabbA = mode === "unit" ? ka.unitAabb : ka.keycapAabb;

    for (let j = i + 1; j < n; j += 1) {
      const kb = activeKeys[j]!;
      const aabbB = mode === "unit" ? kb.unitAabb : kb.keycapAabb;

      if (!aabbsWithinDistance(aabbA, aabbB, threshold + TOUCH_EPS_MM)) {
        continue;
      }

      const measured = measureKeyPairDistance(ka, kb, mode);

      if (measured.distanceMm < -TOUCH_EPS_MM) {
        issues.push({
          keyA: ka.keyId,
          keyB: kb.keyId,
          kind: "overlap",
          distanceMm: measured.distanceMm,
          witnessA: measured.witnessA,
          witnessB: measured.witnessB,
          overlapPolygons: measured.overlapPolygons,
        });
        flaggedKeyIds.add(ka.keyId);
        flaggedKeyIds.add(kb.keyId);
      } else if (
        mode === "keycap" &&
        threshold > TOUCH_EPS_MM &&
        measured.distanceMm < threshold - TOUCH_EPS_MM
      ) {
        issues.push({
          keyA: ka.keyId,
          keyB: kb.keyId,
          kind: "clearance",
          distanceMm: measured.distanceMm,
          witnessA: measured.witnessA,
          witnessB: measured.witnessB,
          overlapPolygons: measured.overlapPolygons,
        });
        flaggedKeyIds.add(ka.keyId);
        flaggedKeyIds.add(kb.keyId);
      }
    }
  }

  return { mode, minClearanceMm, issues, flaggedKeyIds };
}

export interface MoveClearanceInfo {
  mode: "unit" | "keycap";
  movingKeyId: NodeId;
  stationaryKeyId: NodeId;
  distanceMm: number;
  limitMm: number;
  alertThresholdMm: number;
  severity: "approaching" | "clearance" | "overlap";
  witnessA: Point2D;
  witnessB: Point2D;
  overlapPolygons: Point2D[][];
}

function translateObb(obb: OBB2D, dx: number, dy: number): OBB2D {
  return {
    corners: [
      { x: obb.corners[0].x + dx, y: obb.corners[0].y + dy },
      { x: obb.corners[1].x + dx, y: obb.corners[1].y + dy },
      { x: obb.corners[2].x + dx, y: obb.corners[2].y + dy },
      { x: obb.corners[3].x + dx, y: obb.corners[3].y + dy },
    ],
    center: { x: obb.center.x + dx, y: obb.center.y + dy },
    axisX: obb.axisX,
    axisY: obb.axisY,
    halfWidth: obb.halfWidth,
    halfHeight: obb.halfHeight,
    aabb: {
      minX: obb.aabb.minX + dx,
      minY: obb.aabb.minY + dy,
      maxX: obb.aabb.maxX + dx,
      maxY: obb.aabb.maxY + dy,
    },
  };
}

/**
 * Computes live Move Mode collision/clearance feedback depending on the active
 * collision check mode:
 * - `"none"`: returns `null` (no checks displayed).
 * - `"unit"`: checks unit bounds and returns an `"overlap"` warning only if unit bounds overlap.
 * - `"keycap"`: checks keycap bounds and reports approaching (`< 3x` clearance, blue),
 *   clearance violation (`< limit`, orange), or overlap (`< 0`, red).
 */
export function measureMovingKeysClearance(
  scene: ResolvedScene,
  movingKeyIds: ReadonlySet<NodeId>,
  deltaWorldMm: Point2D,
  mode: CollisionMode,
  minClearanceMm: number,
): MoveClearanceInfo | null {
  if (mode === "none" || movingKeyIds.size === 0) return null;

  const useUnit = mode === "unit";
  const limitMm = useUnit ? 0 : Math.max(0, minClearanceMm);
  // In unit mode, only alert on strict overlap; in keycap mode, show approaching within ~3x limit
  const alertThresholdMm = useUnit ? 0 : Math.max(1.0, limitMm * 3);

  const movingKeys: Array<{ keyId: NodeId; obbs: OBB2D[]; aabb: Rect2D }> = [];
  const stationaryKeys: Array<{ keyId: NodeId; obbs: OBB2D[]; aabb: Rect2D }> = [];

  for (const k of scene.keyList) {
    if (k.attributes.effectiveIgnoreCollisions) continue;
    const rawObbs = useUnit ? k.unitObbs : k.keycapObbs;
    const rawAabb = useUnit ? k.unitAabb : k.keycapAabb;

    if (movingKeyIds.has(k.keyId)) {
      movingKeys.push({
        keyId: k.keyId,
        obbs: rawObbs.map((o) => translateObb(o, deltaWorldMm.x, deltaWorldMm.y)),
        aabb: {
          minX: rawAabb.minX + deltaWorldMm.x,
          minY: rawAabb.minY + deltaWorldMm.y,
          maxX: rawAabb.maxX + deltaWorldMm.x,
          maxY: rawAabb.maxY + deltaWorldMm.y,
        },
      });
    } else {
      stationaryKeys.push({ keyId: k.keyId, obbs: rawObbs, aabb: rawAabb });
    }
  }

  if (movingKeys.length === 0 || stationaryKeys.length === 0) return null;

  let bestDist = Infinity;
  let bestMovingId: NodeId | null = null;
  let bestStationaryId: NodeId | null = null;
  let bestWitnessA: Point2D = { x: 0, y: 0 };
  let bestWitnessB: Point2D = { x: 0, y: 0 };
  let bestOverlapPolys: Point2D[][] = [];

  for (const mk of movingKeys) {
    for (const sk of stationaryKeys) {
      if (!aabbsWithinDistance(mk.aabb, sk.aabb, alertThresholdMm + TOUCH_EPS_MM)) {
        continue;
      }
      let pairWorstDist = Infinity;
      let pairWitnessA: Point2D = { x: 0, y: 0 };
      let pairWitnessB: Point2D = { x: 0, y: 0 };
      const pairOverlaps: Point2D[][] = [];

      for (const oa of mk.obbs) {
        for (const ob of sk.obbs) {
          const m = measureObbPair(oa, ob);
          if (m.overlapPolygon && m.overlapPolygon.length >= 3) {
            pairOverlaps.push(m.overlapPolygon);
          }
          if (m.distanceMm < pairWorstDist) {
            pairWorstDist = m.distanceMm;
            pairWitnessA = m.witnessA;
            pairWitnessB = m.witnessB;
          }
        }
      }

      if (pairWorstDist < bestDist) {
        bestDist = pairWorstDist;
        bestMovingId = mk.keyId;
        bestStationaryId = sk.keyId;
        bestWitnessA = pairWitnessA;
        bestWitnessB = pairWitnessB;
        bestOverlapPolys = pairOverlaps;
      }
    }
  }

  if (!bestMovingId || !bestStationaryId) return null;

  if (useUnit) {
    if (bestDist >= -TOUCH_EPS_MM) return null;
    return {
      mode: "unit",
      movingKeyId: bestMovingId,
      stationaryKeyId: bestStationaryId,
      distanceMm: bestDist,
      limitMm: 0,
      alertThresholdMm: 0,
      severity: "overlap",
      witnessA: bestWitnessA,
      witnessB: bestWitnessB,
      overlapPolygons: bestOverlapPolys,
    };
  }

  if (bestDist > alertThresholdMm + TOUCH_EPS_MM) {
    return null;
  }

  let severity: MoveClearanceInfo["severity"] = "approaching";
  if (bestDist < -TOUCH_EPS_MM) {
    severity = "overlap";
  } else if (limitMm > TOUCH_EPS_MM && bestDist < limitMm - TOUCH_EPS_MM) {
    severity = "clearance";
  }

  return {
    mode: "keycap",
    movingKeyId: bestMovingId,
    stationaryKeyId: bestStationaryId,
    distanceMm: bestDist,
    limitMm,
    alertThresholdMm,
    severity,
    witnessA: bestWitnessA,
    witnessB: bestWitnessB,
    overlapPolygons: bestOverlapPolys,
  };
}
