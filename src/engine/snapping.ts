import {
  D,
  HALF,
  ONE,
  toDecimalStr,
  ZERO,
  type PrecDecimalValue,
} from "./decimal";
import {
  applyTransform,
  getGroupToWorldTransform,
  getKeyToWorldTransform,
  invertTransform,
  type DecimalPoint,
} from "./transforms";
import { collectDescendantKeyIds, resolveGridGeometry } from "../model/resolve";
import type {
  DecimalStr,
  KeyboardDocument,
  KeyNode,
  NodeId,
  SnapSettings,
} from "../model/schema";
import type { Point2D } from "../render/types";

export type AnchorKind = "corner" | "center";
export type SnapHitKind = "none" | "corner" | "center" | "edge" | "group-grid" | "global-grid";

export interface SelectionAnchor {
  keyId: NodeId;
  kind: AnchorKind;
  worldMm: DecimalPoint;
}

export interface SnapResult {
  snappedWorldMm: DecimalPoint;
  kind: SnapHitKind;
  /** Exact delta in activeGroupId local U coordinates ready for committing to the document. */
  deltaActiveU: { dx: DecimalStr; dy: DecimalStr };
  /** Float64 world translation in mm for live canvas ghost rendering. */
  deltaWorldMm: Point2D;
}

interface KeyExactUnitFeatures {
  keyId: NodeId;
  corners: DecimalPoint[];
  edges: [DecimalPoint, DecimalPoint][];
  center: DecimalPoint;
}

/**
 * Extracts exact Decimal world-mm corners, unit-bound edges, and stem center
 * for a key (including its optional secondary element bounds).
 */
function getKeyExactUnitFeatures(doc: KeyboardDocument, keyId: NodeId): KeyExactUnitFeatures {
  const node = doc.nodes[keyId];
  if (!node || node.type !== "key") {
    throw new Error(`Expected key node for id ${keyId}`);
  }
  const key = node as KeyNode;
  const geom = resolveGridGeometry(doc, keyId).effective;
  const px = D(geom.pitchX);
  const py = D(geom.pitchY);
  const keyToWorld = getKeyToWorldTransform(doc, keyId);

  const wMm = D(key.width).times(px);
  const hMm = D(key.height).times(py);

  const baseCornersLocal: [DecimalPoint, DecimalPoint, DecimalPoint, DecimalPoint] = [
    { x: ZERO, y: ZERO },
    { x: wMm, y: ZERO },
    { x: wMm, y: hMm },
    { x: ZERO, y: hMm },
  ];
  const baseCorners = baseCornersLocal.map((p) => applyTransform(keyToWorld, p));
  const corners: DecimalPoint[] = [...baseCorners];
  const edges: [DecimalPoint, DecimalPoint][] = [
    [baseCorners[0]!, baseCorners[1]!],
    [baseCorners[1]!, baseCorners[2]!],
    [baseCorners[2]!, baseCorners[3]!],
    [baseCorners[3]!, baseCorners[0]!],
  ];

  if (key.secondary) {
    const sx0 = D(key.secondary.offsetX).times(px);
    const sy0 = D(key.secondary.offsetY).times(py);
    const sx1 = sx0.plus(D(key.secondary.width).times(px));
    const sy1 = sy0.plus(D(key.secondary.height).times(py));
    const secCorners = [
      { x: sx0, y: sy0 },
      { x: sx1, y: sy0 },
      { x: sx1, y: sy1 },
      { x: sx0, y: sy1 },
    ].map((p) => applyTransform(keyToWorld, p));
    corners.push(...secCorners);
    edges.push(
      [secCorners[0]!, secCorners[1]!],
      [secCorners[1]!, secCorners[2]!],
      [secCorners[2]!, secCorners[3]!],
      [secCorners[3]!, secCorners[0]!],
    );
  }

  const center = applyTransform(keyToWorld, {
    x: wMm.times(HALF),
    y: hMm.times(HALF),
  });

  return { keyId, corners, edges, center };
}

function expandSelectionToKeyIds(doc: KeyboardDocument, selectedIds: readonly NodeId[]): Set<NodeId> {
  const out = new Set<NodeId>();
  for (const id of selectedIds) {
    const n = doc.nodes[id];
    if (!n) continue;
    if (n.type === "key") out.add(id);
    else for (const kid of collectDescendantKeyIds(doc, id)) out.add(kid);
  }
  return out;
}

/**
 * Auto-selects the nearest unit-bound corner or center among all selected keys
 * to `cursorWorldMm` (Option B auto-anchor move mode).
 */
export function pickNearestSelectionAnchor(
  doc: KeyboardDocument,
  selectedIds: readonly NodeId[],
  cursorWorldMm: Point2D,
): SelectionAnchor | null {
  const keyIds = expandSelectionToKeyIds(doc, selectedIds);
  if (keyIds.size === 0) return null;

  let best: SelectionAnchor | null = null;
  let bestDistSq = Infinity;

  const consider = (keyId: NodeId, kind: AnchorKind, pt: DecimalPoint) => {
    const dx = pt.x.toNumber() - cursorWorldMm.x;
    const dy = pt.y.toNumber() - cursorWorldMm.y;
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = { keyId, kind, worldMm: pt };
    }
  };

  for (const kid of keyIds) {
    const feat = getKeyExactUnitFeatures(doc, kid);
    consider(kid, "center", feat.center);
    for (const c of feat.corners) {
      consider(kid, "corner", c);
    }
  }

  return best;
}

function projectPointOntoSegmentDecimal(
  p: DecimalPoint,
  a: DecimalPoint,
  b: DecimalPoint,
): { point: DecimalPoint; distSq: number } {
  const abx = b.x.minus(a.x);
  const aby = b.y.minus(a.y);
  const lenSq = abx.times(abx).plus(aby.times(aby));
  if (lenSq.lte(D("1e-18"))) {
    const dx = p.x.toNumber() - a.x.toNumber();
    const dy = p.y.toNumber() - a.y.toNumber();
    return { point: a, distSq: dx * dx + dy * dy };
  }
  let t = p.x.minus(a.x).times(abx).plus(p.y.minus(a.y).times(aby)).div(lenSq);
  if (t.lt(ZERO)) t = ZERO;
  else if (t.gt(ONE)) t = ONE;

  const proj: DecimalPoint = {
    x: a.x.plus(abx.times(t)),
    y: a.y.plus(aby.times(t)),
  };
  const dx = p.x.toNumber() - proj.x.toNumber();
  const dy = p.y.toNumber() - proj.y.toNumber();
  return { point: proj, distSq: dx * dx + dy * dy };
}

function snapToGridDecimal(
  doc: KeyboardDocument,
  gridGroupId: NodeId,
  rawWorldMm: DecimalPoint,
  stepU: PrecDecimalValue,
): DecimalPoint {
  const gridToWorld = getGroupToWorldTransform(doc, gridGroupId);
  const worldToGrid = invertTransform(gridToWorld);
  const localMm = applyTransform(worldToGrid, rawWorldMm);
  const geom = resolveGridGeometry(doc, gridGroupId).effective;
  const px = D(geom.pitchX);
  const py = D(geom.pitchY);

  const safeStep = stepU.gt(ZERO) ? stepU : D("0.25");
  const uX = localMm.x.div(px);
  const uY = localMm.y.div(py);

  // Exact integer multiple of stepU -> zero floating-point drift!
  const snappedUX = uX.div(safeStep).toDecimalPlaces(0).times(safeStep);
  const snappedUY = uY.div(safeStep).toDecimalPlaces(0).times(safeStep);

  return applyTransform(gridToWorld, {
    x: snappedUX.times(px),
    y: snappedUY.times(py),
  });
}

/**
 * Computes the exact snapped destination of `anchorStartMm` given cursor motion
 * `(cursorCurrentMm - cursorStartMm)` and active snap filters.
 *
 * All committed deltas are computed in `decimal.js` so grid/corner/center snaps
 * never introduce float rounding drift.
 */
export function computeSnappedMove(params: {
  doc: KeyboardDocument;
  activeGroupId: NodeId;
  selectedIds: readonly NodeId[];
  anchorStartMm: DecimalPoint;
  cursorStartMm: Point2D;
  cursorCurrentMm: Point2D;
  snapSettings: SnapSettings;
  stepU: DecimalStr;
  snapRadiusMm: number;
  disableSnapping: boolean;
}): SnapResult {
  const {
    doc,
    activeGroupId,
    selectedIds,
    anchorStartMm,
    cursorStartMm,
    cursorCurrentMm,
    snapSettings,
    stepU,
    snapRadiusMm,
    disableSnapping,
  } = params;

  const rawWorldMm: DecimalPoint = {
    x: anchorStartMm.x.plus(D(cursorCurrentMm.x - cursorStartMm.x)),
    y: anchorStartMm.y.plus(D(cursorCurrentMm.y - cursorStartMm.y)),
  };

  let snappedWorldMm: DecimalPoint = rawWorldMm;
  let hitKind: SnapHitKind = "none";

  if (!disableSnapping) {
    const radiusSq = snapRadiusMm * snapRadiusMm;
    const selectedKeys = expandSelectionToKeyIds(doc, selectedIds);

    // 1. Check point snaps (unselected key corners & centers) first
    let bestPointDistSq = radiusSq;
    let bestPoint: DecimalPoint | null = null;
    let bestPointKind: "corner" | "center" = "corner";

    // 2. Check edge snaps (unselected key unit edges)
    let bestEdgeDistSq = radiusSq;
    let bestEdgePoint: DecimalPoint | null = null;

    if (snapSettings.keyCorners || snapSettings.keyCenters || snapSettings.keyEdges) {
      const rawX = rawWorldMm.x.toNumber();
      const rawY = rawWorldMm.y.toNumber();

      for (const node of Object.values(doc.nodes)) {
        if (node.type !== "key" || selectedKeys.has(node.id)) continue;
        const feat = getKeyExactUnitFeatures(doc, node.id);

        if (snapSettings.keyCorners) {
          for (const c of feat.corners) {
            const dx = c.x.toNumber() - rawX;
            const dy = c.y.toNumber() - rawY;
            const dSq = dx * dx + dy * dy;
            if (dSq <= bestPointDistSq) {
              bestPointDistSq = dSq;
              bestPoint = c;
              bestPointKind = "corner";
            }
          }
        }

        if (snapSettings.keyCenters) {
          const dx = feat.center.x.toNumber() - rawX;
          const dy = feat.center.y.toNumber() - rawY;
          const dSq = dx * dx + dy * dy;
          if (dSq <= bestPointDistSq) {
            bestPointDistSq = dSq;
            bestPoint = feat.center;
            bestPointKind = "center";
          }
        }

        if (snapSettings.keyEdges) {
          for (const [a, b] of feat.edges) {
            const proj = projectPointOntoSegmentDecimal(rawWorldMm, a, b);
            if (proj.distSq <= bestEdgeDistSq) {
              bestEdgeDistSq = proj.distSq;
              bestEdgePoint = proj.point;
            }
          }
        }
      }
    }

    if (bestPoint) {
      snappedWorldMm = bestPoint;
      hitKind = bestPointKind;
    } else if (bestEdgePoint) {
      snappedWorldMm = bestEdgePoint;
      hitKind = "edge";
    } else if (snapSettings.gridMode !== "none") {
      const gridGroupId =
        snapSettings.gridMode === "group" ? activeGroupId : doc.rootGroupId;
      snappedWorldMm = snapToGridDecimal(doc, gridGroupId, rawWorldMm, D(stepU));
      hitKind = snapSettings.gridMode === "group" ? "group-grid" : "global-grid";
    }
  }

  // Convert exact world delta into activeGroupId local U coordinates
  const worldToActive = invertTransform(getGroupToWorldTransform(doc, activeGroupId));
  const startInActive = applyTransform(worldToActive, anchorStartMm);
  const endInActive = applyTransform(worldToActive, snappedWorldMm);
  const activeGeom = resolveGridGeometry(doc, activeGroupId).effective;

  const dxU = endInActive.x.minus(startInActive.x).div(D(activeGeom.pitchX));
  const dyU = endInActive.y.minus(startInActive.y).div(D(activeGeom.pitchY));

  return {
    snappedWorldMm,
    kind: hitKind,
    deltaActiveU: {
      dx: toDecimalStr(dxU),
      dy: toDecimalStr(dyU),
    },
    deltaWorldMm: {
      x: snappedWorldMm.x.minus(anchorStartMm.x).toNumber(),
      y: snappedWorldMm.y.minus(anchorStartMm.y).toNumber(),
    },
  };
}
