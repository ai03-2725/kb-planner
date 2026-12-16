import { collectDescendantKeyIds } from "../model/resolve";
import type { GroupNode, KeyboardDocument, NodeId } from "../model/schema";
import type { OBB2D, Point2D, Rect2D } from "../render/types";
import { measureObbPair } from "./collision";
import type { ResolvedScene } from "./geometry";
import { isNodeEffectivelyLocked } from "./operations";

export function pointInObb(point: Point2D, obb: OBB2D): boolean {
  const dx = point.x - obb.center.x;
  const dy = point.y - obb.center.y;
  const localX = dx * obb.axisX.x + dy * obb.axisX.y;
  const localY = dx * obb.axisY.x + dy * obb.axisY.y;
  return (
    Math.abs(localX) <= obb.halfWidth + 1e-6 &&
    Math.abs(localY) <= obb.halfHeight + 1e-6
  );
}

function pointInRect(p: Point2D, rect: Rect2D): boolean {
  return (
    p.x >= rect.minX - 1e-6 &&
    p.x <= rect.maxX + 1e-6 &&
    p.y >= rect.minY - 1e-6 &&
    p.y <= rect.maxY + 1e-6
  );
}

function rectToAxisAlignedObb(rect: Rect2D): OBB2D {
  const c0: Point2D = { x: rect.minX, y: rect.minY };
  const c1: Point2D = { x: rect.maxX, y: rect.minY };
  const c2: Point2D = { x: rect.maxX, y: rect.maxY };
  const c3: Point2D = { x: rect.minX, y: rect.maxY };
  return {
    corners: [c0, c1, c2, c3],
    center: { x: (rect.minX + rect.maxX) / 2, y: (rect.minY + rect.maxY) / 2 },
    axisX: { x: 1, y: 0 },
    axisY: { x: 0, y: 1 },
    halfWidth: (rect.maxX - rect.minX) / 2,
    halfHeight: (rect.maxY - rect.minY) / 2,
    aabb: rect,
  };
}

/**
 * Hit-tests a world mm point against direct selectable (non-locked) children of
 * `activeGroupId`. Clicking a key inside a child subgroup selects that subgroup.
 */
export function hitTestPoint(
  doc: KeyboardDocument,
  scene: ResolvedScene,
  activeGroupId: NodeId,
  worldPointMm: Point2D,
): NodeId | null {
  const activeGroup = doc.nodes[activeGroupId];
  if (!activeGroup || activeGroup.type !== "group") return null;

  // Iterate in reverse child order so top-most rendered item wins
  for (let i = activeGroup.childIds.length - 1; i >= 0; i -= 1) {
    const childId = activeGroup.childIds[i]!;
    if (isNodeEffectivelyLocked(doc, childId)) continue;

    const child = doc.nodes[childId];
    if (!child) continue;

    if (child.type === "key") {
      const kGeom = scene.keys[childId];
      if (!kGeom) continue;
      if (!pointInRect(worldPointMm, kGeom.unitAabb)) continue;
      if (kGeom.unitObbs.some((obb) => pointInObb(worldPointMm, obb))) {
        return childId;
      }
    } else {
      const gBounds = scene.groups[childId];
      if (!gBounds?.worldAabb || !pointInRect(worldPointMm, gBounds.worldAabb)) continue;
      const descKeyIds = collectDescendantKeyIds(doc, childId);
      for (let j = descKeyIds.length - 1; j >= 0; j -= 1) {
        const kGeom = scene.keys[descKeyIds[j]!];
        if (!kGeom) continue;
        if (kGeom.unitObbs.some((obb) => pointInObb(worldPointMm, obb))) {
          return childId;
        }
      }
    }
  }

  return null;
}

export type MarqueeMode = "enclosed" | "crossing";

/**
 * CAD-style marquee hit-testing within `activeGroupId`:
 * - Left-to-right drag (`endMm.x >= startMm.x`): "enclosed" — selects only items
 *   fully inside the box.
 * - Right-to-left drag (`endMm.x < startMm.x`): "crossing" — selects any item
 *   touched or intersected by the box.
 * Locked items are skipped on canvas.
 */
export function hitTestMarquee(
  doc: KeyboardDocument,
  scene: ResolvedScene,
  activeGroupId: NodeId,
  startMm: Point2D,
  endMm: Point2D,
): { mode: MarqueeMode; selectedIds: NodeId[] } {
  const mode: MarqueeMode = endMm.x >= startMm.x ? "enclosed" : "crossing";
  const box: Rect2D = {
    minX: Math.min(startMm.x, endMm.x),
    minY: Math.min(startMm.y, endMm.y),
    maxX: Math.max(startMm.x, endMm.x),
    maxY: Math.max(startMm.y, endMm.y),
  };
  const boxObb = rectToAxisAlignedObb(box);

  const activeGroup = doc.nodes[activeGroupId] as GroupNode | undefined;
  if (!activeGroup || activeGroup.type !== "group") {
    return { mode, selectedIds: [] };
  }

  const selectedIds: NodeId[] = [];

  for (const childId of activeGroup.childIds) {
    if (isNodeEffectivelyLocked(doc, childId)) continue;
    const child = doc.nodes[childId];
    if (!child) continue;

    const keyIds =
      child.type === "key" ? [childId] : collectDescendantKeyIds(doc, childId);
    if (keyIds.length === 0) continue;

    const obbs: OBB2D[] = [];
    for (const kid of keyIds) {
      const kGeom = scene.keys[kid];
      if (kGeom) obbs.push(...kGeom.unitObbs);
    }
    if (obbs.length === 0) continue;

    if (mode === "enclosed") {
      const allInside = obbs.every((obb) =>
        obb.corners.every((corner) => pointInRect(corner, box)),
      );
      if (allInside) selectedIds.push(childId);
    } else {
      const anyTouches = obbs.some((obb) => {
        if (
          obb.aabb.maxX < box.minX ||
          obb.aabb.minX > box.maxX ||
          obb.aabb.maxY < box.minY ||
          obb.aabb.minY > box.maxY
        ) {
          return false;
        }
        return measureObbPair(obb, boxObb).distanceMm <= 1e-4;
      });
      if (anyTouches) selectedIds.push(childId);
    }
  }

  return { mode, selectedIds };
}
