import {
  clampDecimal,
  D,
  HALF,
  maxDecimal,
  minDecimal,
  normalizeAngleDeg,
  ONE,
  toDecimalStr,
  TWO,
  ZERO,
  type PrecDecimalValue,
} from "./decimal";
import {
  applyTransform,
  composeTransforms,
  getGroupToWorldTransform,
  getKeyToParentGroupTransform,
  getKeyToWorldTransform,
  invertTransform,
  type DecimalPoint,
} from "./transforms";
import {
  createGroupNode,
  createKeyNode,
  createNodeId,
  DEFAULT_SWITCH_TYPE,
  isValidPcbSwitchFootprintForSwitch,
  isValidStabilizerTypeForSwitch,
  isValidSwitchCutoutStyleForSwitch,
} from "../model/defaults";
import {
  collectDescendantKeyIds,
  getGroupChain,
  isDescendantOrSelf,
  resolveGridGeometry,
  resolveKeyAttributes,
} from "../model/resolve";
import {
  ALL_LEGEND_POSITIONS,
  type DecimalStr,
  type GroupNode,
  type KeyboardDocument,
  type KeycapSizeSettings,
  type KeyNode,
  type KeytopSettings,
  type NodeId,
  type SceneNode,
} from "../model/schema";

export function cloneDocument(doc: KeyboardDocument): KeyboardDocument {
  return structuredClone(doc);
}

export interface PitchMismatchInfo {
  mismatch: boolean;
  sourcePitchX: DecimalStr;
  sourcePitchY: DecimalStr;
  targetPitchX: DecimalStr;
  targetPitchY: DecimalStr;
}

export interface MultiPitchMismatchInfo {
  mismatch: boolean;
  affectedCount: number;
  sourcePitches: Array<{ pitchX: DecimalStr; pitchY: DecimalStr }>;
  targetPitchX: DecimalStr;
  targetPitchY: DecimalStr;
}

/**
 * Checks whether moving items from `sourceGroupId` to `targetGroupId`
 * crosses a keypitch boundary that requires unit conversion.
 */
export function checkPitchMismatch(
  doc: KeyboardDocument,
  sourceGroupId: NodeId,
  targetGroupId: NodeId,
): PitchMismatchInfo {
  const src = resolveGridGeometry(doc, sourceGroupId).effective;
  const tgt = resolveGridGeometry(doc, targetGroupId).effective;
  const mismatch =
    !D(src.pitchX).equals(D(tgt.pitchX)) || !D(src.pitchY).equals(D(tgt.pitchY));
  return {
    mismatch,
    sourcePitchX: src.pitchX,
    sourcePitchY: src.pitchY,
    targetPitchX: tgt.pitchX,
    targetPitchY: tgt.pitchY,
  };
}

/**
 * Checks whether moving a node (key or subgroup) into `targetGroupId` will
 * trigger a pitch conversion on any affected keys.
 */
export function willNodeReparentChangePitch(
  doc: KeyboardDocument,
  nodeId: NodeId,
  targetGroupId: NodeId,
): PitchMismatchInfo {
  const node = doc.nodes[nodeId];
  if (!node || node.parentId === null) {
    const tgt = resolveGridGeometry(doc, targetGroupId).effective;
    return {
      mismatch: false,
      sourcePitchX: tgt.pitchX,
      sourcePitchY: tgt.pitchY,
      targetPitchX: tgt.pitchX,
      targetPitchY: tgt.pitchY,
    };
  }
  if (node.type === "key") {
    return checkPitchMismatch(doc, node.parentId, targetGroupId);
  }
  // If a subgroup explicitly overrides both pitchX and pitchY, its children keep their pitch.
  // Otherwise, check if effective pitch changes when moved under targetGroupId.
  const srcGeom = resolveGridGeometry(doc, node.id).effective;
  const tgtGeom = resolveGridGeometry(doc, targetGroupId).effective;
  const newPitchX = node.geometry?.pitchX ?? tgtGeom.pitchX;
  const newPitchY = node.geometry?.pitchY ?? tgtGeom.pitchY;
  const mismatch =
    !D(srcGeom.pitchX).equals(D(newPitchX)) || !D(srcGeom.pitchY).equals(D(newPitchY));
  return {
    mismatch,
    sourcePitchX: srcGeom.pitchX,
    sourcePitchY: srcGeom.pitchY,
    targetPitchX: newPitchX,
    targetPitchY: newPitchY,
  };
}

/**
 * Normalizes a list of node IDs for batch reparenting:
 * 1. Filters out missing nodes and the root group (`parentId === null`) first.
 * 2. Prunes any node whose ancestor is also in the filtered set so nested groups move intact.
 * 3. Orders the remaining top-level IDs in deterministic document tree order (DFS `childIds`).
 */
export function normalizeReparentNodeIds(
  doc: KeyboardDocument,
  nodeIds: readonly NodeId[],
): NodeId[] {
  const validSet = new Set<NodeId>();
  for (const id of nodeIds) {
    const node = doc.nodes[id];
    if (node && node.parentId !== null) {
      validSet.add(id);
    }
  }
  if (validSet.size === 0) return [];

  const topLevelSet = new Set<NodeId>();
  for (const id of validSet) {
    let p = doc.nodes[id]!.parentId;
    let hasSelectedAncestor = false;
    while (p !== null) {
      if (validSet.has(p)) {
        hasSelectedAncestor = true;
        break;
      }
      p = doc.nodes[p]?.parentId ?? null;
    }
    if (!hasSelectedAncestor) {
      topLevelSet.add(id);
    }
  }

  const ordered: NodeId[] = [];
  const visit = (groupId: NodeId) => {
    const grp = doc.nodes[groupId];
    if (!grp || grp.type !== "group") return;
    for (const cid of grp.childIds) {
      if (topLevelSet.has(cid)) {
        ordered.push(cid);
        // Descendants of a selected group were pruned, so do not recurse into it
        continue;
      }
      const child = doc.nodes[cid];
      if (child && child.type === "group") {
        visit(cid);
      }
    }
  };
  visit(doc.rootGroupId);
  return ordered;
}

/**
 * Validates whether the given set of nodes can be reparented into `targetGroupId`.
 * Rejects the entire drop target (all-or-nothing) if any normalized node is `targetGroupId`
 * or an ancestor of `targetGroupId`, or if no node would actually change parent.
 */
export function canReparentNodesToGroup(
  doc: KeyboardDocument,
  nodeIds: readonly NodeId[],
  targetGroupId: NodeId,
): boolean {
  const target = doc.nodes[targetGroupId];
  if (!target || target.type !== "group") return false;

  const normalized = normalizeReparentNodeIds(doc, nodeIds);
  if (normalized.length === 0) return false;

  for (const id of normalized) {
    if (isDescendantOrSelf(doc, targetGroupId, id)) {
      return false;
    }
  }

  return normalized.some((id) => doc.nodes[id]!.parentId !== targetGroupId);
}

/**
 * Checks whether batch-reparenting `nodeIds` into `targetGroupId` will trigger
 * pitch conversion on any movable node, collecting all unique differing source pitches.
 */
export function willNodesReparentChangePitch(
  doc: KeyboardDocument,
  nodeIds: readonly NodeId[],
  targetGroupId: NodeId,
): MultiPitchMismatchInfo {
  const target = doc.nodes[targetGroupId];
  if (!target || target.type !== "group") {
    return {
      mismatch: false,
      affectedCount: 0,
      sourcePitches: [],
      targetPitchX: "19.05",
      targetPitchY: "19.05",
    };
  }
  const tgtGeom = resolveGridGeometry(doc, targetGroupId).effective;
  if (!canReparentNodesToGroup(doc, nodeIds, targetGroupId)) {
    return {
      mismatch: false,
      affectedCount: 0,
      sourcePitches: [],
      targetPitchX: tgtGeom.pitchX,
      targetPitchY: tgtGeom.pitchY,
    };
  }

  const normalized = normalizeReparentNodeIds(doc, nodeIds);
  const seenSourceKeys = new Set<string>();
  const sourcePitches: Array<{ pitchX: DecimalStr; pitchY: DecimalStr }> = [];
  let affectedCount = 0;
  let lastTargetPitchX = tgtGeom.pitchX;
  let lastTargetPitchY = tgtGeom.pitchY;

  for (const id of normalized) {
    const node = doc.nodes[id];
    if (!node || node.parentId === targetGroupId) continue;
    const info = willNodeReparentChangePitch(doc, id, targetGroupId);
    if (info.mismatch) {
      affectedCount += 1;
      lastTargetPitchX = info.targetPitchX;
      lastTargetPitchY = info.targetPitchY;
      const key = `${D(info.sourcePitchX).toString()}×${D(info.sourcePitchY).toString()}`;
      if (!seenSourceKeys.has(key)) {
        seenSourceKeys.add(key);
        sourcePitches.push({
          pitchX: info.sourcePitchX,
          pitchY: info.sourcePitchY,
        });
      }
    }
  }

  return {
    mismatch: affectedCount > 0,
    affectedCount,
    sourcePitches,
    targetPitchX: affectedCount === 1 ? lastTargetPitchX : tgtGeom.pitchX,
    targetPitchY: affectedCount === 1 ? lastTargetPitchY : tgtGeom.pitchY,
  };
}

export function addKeyToGroup(
  doc: KeyboardDocument,
  groupId: NodeId,
  overrides: Partial<Omit<KeyNode, "type" | "parentId">> = {},
): { doc: KeyboardDocument; keyId: NodeId } {
  const next = cloneDocument(doc);
  const group = next.nodes[groupId];
  if (!group || group.type !== "group") {
    throw new Error(`Target group ${groupId} not found`);
  }
  const key = createKeyNode(groupId, overrides);
  next.nodes[key.id] = key;
  group.childIds.push(key.id);
  return { doc: next, keyId: key.id };
}

export function addGroupToGroup(
  doc: KeyboardDocument,
  parentGroupId: NodeId,
  name = "New Group",
  overrides: Partial<Omit<GroupNode, "type" | "parentId" | "name">> = {},
): { doc: KeyboardDocument; groupId: NodeId } {
  const next = cloneDocument(doc);
  const parent = next.nodes[parentGroupId];
  if (!parent || parent.type !== "group") {
    throw new Error(`Target parent group ${parentGroupId} not found`);
  }
  const grp = createGroupNode(parentGroupId, name, overrides);
  next.nodes[grp.id] = grp;
  parent.childIds.push(grp.id);
  return { doc: next, groupId: grp.id };
}

/**
 * Nudges selected keys/groups in their respective parent group's local U coordinates.
 * Effectively locked nodes are skipped unless `ignoreLocks` is true.
 */
export function nudgeNodes(
  doc: KeyboardDocument,
  nodeIds: readonly NodeId[],
  deltaXU: DecimalStr,
  deltaYU: DecimalStr,
  options: { ignoreLocks?: boolean } = {},
): KeyboardDocument {
  const dx = D(deltaXU);
  const dy = D(deltaYU);
  if (dx.isZero() && dy.isZero()) return doc;

  let changed = false;
  const next = cloneDocument(doc);
  for (const id of nodeIds) {
    const node = next.nodes[id];
    if (!node) continue;
    if (!options.ignoreLocks && isNodeEffectivelyLocked(next, id)) continue;

    if (node.type === "key") {
      node.x = toDecimalStr(D(node.x).plus(dx));
      node.y = toDecimalStr(D(node.y).plus(dy));
      changed = true;
    } else if (node.parentId !== null) {
      node.parentOriginX = toDecimalStr(D(node.parentOriginX).plus(dx));
      node.parentOriginY = toDecimalStr(D(node.parentOriginY).plus(dy));
      changed = true;
    }
  }
  return changed ? next : doc;
}

/**
 * Resizes the base element of selected keys (and all descendant keys of selected
 * non-root subgroups) by `(deltaWidthU, deltaHeightU)`.
 * The root group and effectively locked keys/groups are skipped (unless `ignoreLocks` is true).
 * Secondary elements and key X/Y coordinates are left untouched. Any dimension change
 * that would produce a zero or negative width/height is skipped for that key.
 * Returns the original `doc` reference if no key was modified.
 */
export function resizeKeys(
  doc: KeyboardDocument,
  nodeIds: readonly NodeId[],
  deltaWidthU: DecimalStr,
  deltaHeightU: DecimalStr,
  options: { ignoreLocks?: boolean } = {},
): KeyboardDocument {
  const dw = D(deltaWidthU);
  const dh = D(deltaHeightU);
  if (dw.isZero() && dh.isZero()) return doc;

  const targetKeyIds = new Set<NodeId>();
  for (const id of nodeIds) {
    const node = doc.nodes[id];
    if (!node) continue;
    if (node.type === "key") {
      targetKeyIds.add(id);
    } else if (node.parentId !== null) {
      for (const keyId of collectDescendantKeyIds(doc, id)) {
        targetKeyIds.add(keyId);
      }
    }
  }
  if (targetKeyIds.size === 0) return doc;

  let changed = false;
  const next = cloneDocument(doc);
  for (const id of targetKeyIds) {
    const node = next.nodes[id];
    if (!node || node.type !== "key") continue;
    if (!options.ignoreLocks && isNodeEffectivelyLocked(next, id)) continue;

    if (!dw.isZero()) {
      const nextWidth = D(node.width).plus(dw);
      if (nextWidth.gt(ZERO)) {
        node.width = toDecimalStr(nextWidth);
        changed = true;
      }
    }
    if (!dh.isZero()) {
      const nextHeight = D(node.height).plus(dh);
      if (nextHeight.gt(ZERO)) {
        node.height = toDecimalStr(nextHeight);
        changed = true;
      }
    }
  }
  return changed ? next : doc;
}

/**
 * Rotates selected keys (around their base centers) and non-root subgroups
 * (around their rotationOrigin) by `deltaDeg` (positive = clockwise, negative = counter-clockwise).
 * Effectively locked nodes and the root group are skipped unless `ignoreLocks` is true.
 */
export function rotateNodes(
  doc: KeyboardDocument,
  nodeIds: readonly NodeId[],
  deltaDeg: DecimalStr,
  options: { ignoreLocks?: boolean } = {},
): KeyboardDocument {
  const delta = D(deltaDeg);
  if (delta.isZero()) return doc;

  let changed = false;
  const next = cloneDocument(doc);
  for (const id of nodeIds) {
    const node = next.nodes[id];
    if (!node) continue;
    if (!options.ignoreLocks && isNodeEffectivelyLocked(next, id)) continue;

    if (node.type === "key") {
      node.rotation = toDecimalStr(normalizeAngleDeg(D(node.rotation).plus(delta)));
      changed = true;
    } else if (node.parentId !== null) {
      node.rotationAngle = toDecimalStr(normalizeAngleDeg(D(node.rotationAngle).plus(delta)));
      changed = true;
    }
  }
  return changed ? next : doc;
}

export function isNodeEffectivelyLocked(doc: KeyboardDocument, nodeId: NodeId): boolean {
  let currId: NodeId | null = nodeId;
  while (currId !== null) {
    const node: GroupNode | KeyNode | undefined = doc.nodes[currId];
    if (!node) break;
    if (node.locked) return true;
    currId = node.parentId;
  }
  return false;
}

/**
 * Computes exact bounding box of a key's unit bounds in its parent group's local U.
 */
function getKeyUnitBoundsInParentU(
  doc: KeyboardDocument,
  key: KeyNode,
): { minX: PrecDecimalValue; minY: PrecDecimalValue; maxX: PrecDecimalValue; maxY: PrecDecimalValue } {
  const geom = resolveGridGeometry(doc, key.id).effective;
  const px = D(geom.pitchX);
  const py = D(geom.pitchY);

  const rot = normalizeAngleDeg(D(key.rotation));
  if (rot.isZero()) {
    let minX = D(key.x);
    let minY = D(key.y);
    let maxX = minX.plus(D(key.width));
    let maxY = minY.plus(D(key.height));
    if (key.secondary) {
      const sx0 = D(key.x).plus(D(key.secondary.offsetX));
      const sy0 = D(key.y).plus(D(key.secondary.offsetY));
      minX = minDecimal(minX, sx0);
      minY = minDecimal(minY, sy0);
      maxX = maxDecimal(maxX, sx0.plus(D(key.secondary.width)));
      maxY = maxDecimal(maxY, sy0.plus(D(key.secondary.height)));
    }
    return { minX, minY, maxX, maxY };
  }

  const keyToParent = getKeyToParentGroupTransform(doc, key.id);
  const wMm = D(key.width).times(px);
  const hMm = D(key.height).times(py);
  const localCorners: DecimalPoint[] = [
    { x: ZERO, y: ZERO },
    { x: wMm, y: ZERO },
    { x: wMm, y: hMm },
    { x: ZERO, y: hMm },
  ];
  if (key.secondary) {
    const sx0 = D(key.secondary.offsetX).times(px);
    const sy0 = D(key.secondary.offsetY).times(py);
    const sx1 = sx0.plus(D(key.secondary.width).times(px));
    const sy1 = sy0.plus(D(key.secondary.height).times(py));
    localCorners.push(
      { x: sx0, y: sy0 },
      { x: sx1, y: sy0 },
      { x: sx1, y: sy1 },
      { x: sx0, y: sy1 },
    );
  }

  let minX: PrecDecimalValue | null = null;
  let minY: PrecDecimalValue | null = null;
  let maxX: PrecDecimalValue | null = null;
  let maxY: PrecDecimalValue | null = null;

  for (const pt of localCorners) {
    const pParent = applyTransform(keyToParent, pt);
    const ux = pParent.x.div(px);
    const uy = pParent.y.div(py);
    minX = minX === null ? ux : minDecimal(minX, ux);
    minY = minY === null ? uy : minDecimal(minY, uy);
    maxX = maxX === null ? ux : maxDecimal(maxX, ux);
    maxY = maxY === null ? uy : maxDecimal(maxY, uy);
  }

  return { minX: minX!, minY: minY!, maxX: maxX!, maxY: maxY! };
}

/**
 * Computes exact bounding box of a set of sibling nodes (keys or subgroups) in `parentGroupId`'s local U.
 */
function getSelectionBoundsInGroupU(
  doc: KeyboardDocument,
  parentGroupId: NodeId,
  nodeIds: readonly NodeId[],
): { minX: PrecDecimalValue; minY: PrecDecimalValue; maxX: PrecDecimalValue; maxY: PrecDecimalValue } | null {
  const parentGeom = resolveGridGeometry(doc, parentGroupId).effective;
  const ppx = D(parentGeom.pitchX);
  const ppy = D(parentGeom.pitchY);
  const worldToParent = invertTransform(getGroupToWorldTransform(doc, parentGroupId));

  let minX: PrecDecimalValue | null = null;
  let minY: PrecDecimalValue | null = null;
  let maxX: PrecDecimalValue | null = null;
  let maxY: PrecDecimalValue | null = null;

  const include = (x: PrecDecimalValue, y: PrecDecimalValue) => {
    minX = minX === null ? x : minDecimal(minX, x);
    minY = minY === null ? y : minDecimal(minY, y);
    maxX = maxX === null ? x : maxDecimal(maxX, x);
    maxY = maxY === null ? y : maxDecimal(maxY, y);
  };

  for (const id of nodeIds) {
    const node = doc.nodes[id];
    if (!node) continue;
    if (node.type === "key" && node.parentId === parentGroupId) {
      const b = getKeyUnitBoundsInParentU(doc, node);
      include(b.minX, b.minY);
      include(b.maxX, b.maxY);
    } else if (node.type === "group") {
      const descKeys = collectDescendantKeyIds(doc, node.id);
      if (descKeys.length === 0) {
        include(D(node.parentOriginX), D(node.parentOriginY));
      } else {
        for (const kid of descKeys) {
          const k = doc.nodes[kid] as KeyNode;
          const kGeom = resolveGridGeometry(doc, kid).effective;
          const kpx = D(kGeom.pitchX);
          const kpy = D(kGeom.pitchY);
          const kToWorld = getKeyToWorldTransform(doc, kid);
          const kToParent = composeTransforms(worldToParent, kToWorld);

          const wMm = D(k.width).times(kpx);
          const hMm = D(k.height).times(kpy);
          const corners: DecimalPoint[] = [
            { x: ZERO, y: ZERO },
            { x: wMm, y: ZERO },
            { x: wMm, y: hMm },
            { x: ZERO, y: hMm },
          ];
          if (k.secondary) {
            const sx0 = D(k.secondary.offsetX).times(kpx);
            const sy0 = D(k.secondary.offsetY).times(kpy);
            const sx1 = sx0.plus(D(k.secondary.width).times(kpx));
            const sy1 = sy0.plus(D(k.secondary.height).times(kpy));
            corners.push(
              { x: sx0, y: sy0 },
              { x: sx1, y: sy0 },
              { x: sx1, y: sy1 },
              { x: sx0, y: sy1 },
            );
          }
          for (const c of corners) {
            const p = applyTransform(kToParent, c);
            include(p.x.div(ppx), p.y.div(ppy));
          }
        }
      }
    }
  }

  if (minX === null || minY === null || maxX === null || maxY === null) return null;
  return { minX, minY, maxX, maxY };
}

/**
 * Groups selected direct children of `parentGroupId` into a new subgroup.
 * Sets both `parentOrigin` and `rotationOrigin` to the top-left of the selection
 * (`rotationOrigin = (0, 0)` local) and translates children so nothing moves visually.
 */
export function groupNodes(
  doc: KeyboardDocument,
  parentGroupId: NodeId,
  childIds: readonly NodeId[],
  groupName = "Group",
): { doc: KeyboardDocument; groupId: NodeId } {
  const parent = doc.nodes[parentGroupId];
  if (!parent || parent.type !== "group") {
    throw new Error(`Parent group ${parentGroupId} not found`);
  }

  const validIds = childIds.filter((id) => {
    const n = doc.nodes[id];
    return n !== undefined && n.parentId === parentGroupId;
  });
  if (validIds.length === 0) {
    throw new Error("No valid child nodes to group");
  }

  const bounds = getSelectionBoundsInGroupU(doc, parentGroupId, validIds);
  const originX = bounds ? bounds.minX : ZERO;
  const originY = bounds ? bounds.minY : ZERO;

  const next = cloneDocument(doc);
  const nextParent = next.nodes[parentGroupId] as GroupNode;

  const idSet = new Set(validIds);
  const orderedIds = nextParent.childIds.filter((id) => idSet.has(id));
  const insertIndex = nextParent.childIds.findIndex((id) => idSet.has(id));

  const newGroup = createGroupNode(parentGroupId, groupName, {
    parentOriginX: toDecimalStr(originX),
    parentOriginY: toDecimalStr(originY),
    rotationOriginX: "0",
    rotationOriginY: "0",
    rotationAngle: "0",
    childIds: [...orderedIds],
  });

  next.nodes[newGroup.id] = newGroup;

  for (const cid of orderedIds) {
    const child = next.nodes[cid];
    if (!child) continue;
    child.parentId = newGroup.id;
    if (child.type === "key") {
      child.x = toDecimalStr(D(child.x).minus(originX));
      child.y = toDecimalStr(D(child.y).minus(originY));
    } else {
      child.parentOriginX = toDecimalStr(D(child.parentOriginX).minus(originX));
      child.parentOriginY = toDecimalStr(D(child.parentOriginY).minus(originY));
    }
  }

  const remaining = nextParent.childIds.filter((id) => !idSet.has(id));
  remaining.splice(Math.max(0, insertIndex), 0, newGroup.id);
  nextParent.childIds = remaining;

  return { doc: next, groupId: newGroup.id };
}

function reparentKeyInPlace(
  doc: KeyboardDocument,
  keyId: NodeId,
  targetGroupId: NodeId,
  insertIndex?: number,
): void {
  const key = doc.nodes[keyId] as KeyNode;
  if (key.parentId === targetGroupId) return;

  const srcGeom = resolveGridGeometry(doc, key.parentId).effective;
  const tgtGeom = resolveGridGeometry(doc, targetGroupId).effective;
  const spx = D(srcGeom.pitchX);
  const spy = D(srcGeom.pitchY);
  const tpx = D(tgtGeom.pitchX);
  const tpy = D(tgtGeom.pitchY);
  const samePitch = spx.equals(tpx) && spy.equals(tpy);

  const keyToWorld = getKeyToWorldTransform(doc, keyId);
  const targetToWorld = getGroupToWorldTransform(doc, targetGroupId);
  const worldToTarget = invertTransform(targetToWorld);

  // Transform base center (switch/stem center) into target group's local mm
  const localCenterMm: DecimalPoint = {
    x: D(key.width).times(spx).times(HALF),
    y: D(key.height).times(spy).times(HALF),
  };
  const worldCenterMm = applyTransform(keyToWorld, localCenterMm);
  const targetCenterMm = applyTransform(worldToTarget, worldCenterMm);

  const newWidth = samePitch ? D(key.width) : D(key.width).times(spx).div(tpx);
  const newHeight = samePitch ? D(key.height) : D(key.height).times(spy).div(tpy);
  const newCenterXU = targetCenterMm.x.div(tpx);
  const newCenterYU = targetCenterMm.y.div(tpy);
  const newX = newCenterXU.minus(newWidth.times(HALF));
  const newY = newCenterYU.minus(newHeight.times(HALF));
  const newRotation = normalizeAngleDeg(keyToWorld.angleDeg.minus(targetToWorld.angleDeg));

  const oldParent = doc.nodes[key.parentId] as GroupNode;
  oldParent.childIds = oldParent.childIds.filter((id) => id !== keyId);

  const nextTarget = doc.nodes[targetGroupId] as GroupNode;
  if (insertIndex !== undefined && insertIndex >= 0 && insertIndex <= nextTarget.childIds.length) {
    nextTarget.childIds.splice(insertIndex, 0, keyId);
  } else {
    nextTarget.childIds.push(keyId);
  }

  key.parentId = targetGroupId;
  key.x = toDecimalStr(newX);
  key.y = toDecimalStr(newY);
  key.width = toDecimalStr(newWidth);
  key.height = toDecimalStr(newHeight);
  key.rotation = toDecimalStr(newRotation);

  if (key.secondary && !samePitch) {
    key.secondary = {
      ...key.secondary,
      width: toDecimalStr(D(key.secondary.width).times(spx).div(tpx)),
      height: toDecimalStr(D(key.secondary.height).times(spy).div(tpy)),
      offsetX: toDecimalStr(D(key.secondary.offsetX).times(spx).div(tpx)),
      offsetY: toDecimalStr(D(key.secondary.offsetY).times(spy).div(tpy)),
    };
  }
}

/**
 * Reparents a single key into `targetGroupId`, preserving its exact world stem center,
 * world rotation, and physical mm dimensions (converting U values at full Decimal precision
 * when crossing groups with differing keypitches).
 */
export function reparentKeyToGroup(
  doc: KeyboardDocument,
  keyId: NodeId,
  targetGroupId: NodeId,
  insertIndex?: number,
): KeyboardDocument {
  const key = doc.nodes[keyId];
  const target = doc.nodes[targetGroupId];
  if (!key || key.type !== "key") throw new Error(`Key ${keyId} not found`);
  if (!target || target.type !== "group") throw new Error(`Target group ${targetGroupId} not found`);
  if (key.parentId === targetGroupId) return doc;

  const next = cloneDocument(doc);
  reparentKeyInPlace(next, keyId, targetGroupId, insertIndex);
  return next;
}

/**
 * Scales all direct keys (and non-pitch-overriding subgroups) inside `groupId`
 * when `groupId`'s inherited pitch changes from `(oldPx, oldPy)` to `(newPx, newPy)`.
 */
function scaleSubtreeForInheritedPitchChange(
  doc: KeyboardDocument,
  groupId: NodeId,
  oldPx: PrecDecimalValue,
  oldPy: PrecDecimalValue,
  newPx: PrecDecimalValue,
  newPy: PrecDecimalValue,
): void {
  const grp = doc.nodes[groupId] as GroupNode;
  const rx = oldPx.div(newPx);
  const ry = oldPy.div(newPy);

  grp.rotationOriginX = toDecimalStr(D(grp.rotationOriginX).times(rx));
  grp.rotationOriginY = toDecimalStr(D(grp.rotationOriginY).times(ry));

  for (const cid of grp.childIds) {
    const child = doc.nodes[cid];
    if (!child) continue;
    if (child.type === "key") {
      child.x = toDecimalStr(D(child.x).times(rx));
      child.y = toDecimalStr(D(child.y).times(ry));
      child.width = toDecimalStr(D(child.width).times(rx));
      child.height = toDecimalStr(D(child.height).times(ry));
      if (child.secondary) {
        child.secondary = {
          ...child.secondary,
          width: toDecimalStr(D(child.secondary.width).times(rx)),
          height: toDecimalStr(D(child.secondary.height).times(ry)),
          offsetX: toDecimalStr(D(child.secondary.offsetX).times(rx)),
          offsetY: toDecimalStr(D(child.secondary.offsetY).times(ry)),
        };
      }
    } else {
      // Child subgroup's parentOrigin lives in grp's U, so scale parentOrigin
      child.parentOriginX = toDecimalStr(D(child.parentOriginX).times(rx));
      child.parentOriginY = toDecimalStr(D(child.parentOriginY).times(ry));
      // Only recurse into child subgroup if it inherits pitchX or pitchY
      const childNewPx = child.geometry?.pitchX ? D(child.geometry.pitchX) : newPx;
      const childNewPy = child.geometry?.pitchY ? D(child.geometry.pitchY) : newPy;
      const childOldPx = child.geometry?.pitchX ? D(child.geometry.pitchX) : oldPx;
      const childOldPy = child.geometry?.pitchY ? D(child.geometry.pitchY) : oldPy;
      if (!childOldPx.equals(childNewPx) || !childOldPy.equals(childNewPy)) {
        scaleSubtreeForInheritedPitchChange(
          doc,
          child.id,
          childOldPx,
          childOldPy,
          childNewPx,
          childNewPy,
        );
      }
    }
  }
}

function reparentGroupInPlace(
  doc: KeyboardDocument,
  groupId: NodeId,
  targetGroupId: NodeId,
  insertIndex?: number,
): void {
  const grp = doc.nodes[groupId] as GroupNode;
  if (grp.parentId === null || grp.parentId === targetGroupId) return;

  const groupToWorld = getGroupToWorldTransform(doc, groupId);
  const targetToWorld = getGroupToWorldTransform(doc, targetGroupId);
  const newLocalToParent = composeTransforms(invertTransform(targetToWorld), groupToWorld);

  const oldGroupGeom = resolveGridGeometry(doc, groupId).effective;
  const oldGpx = D(oldGroupGeom.pitchX);
  const oldGpy = D(oldGroupGeom.pitchY);

  const targetGeom = resolveGridGeometry(doc, targetGroupId).effective;
  const tpx = D(targetGeom.pitchX);
  const tpy = D(targetGeom.pitchY);

  const newGpx = grp.geometry?.pitchX ? D(grp.geometry.pitchX) : tpx;
  const newGpy = grp.geometry?.pitchY ? D(grp.geometry.pitchY) : tpy;

  // Rotation origin in physical mm stays at the exact same physical location
  const rotOriginMm: DecimalPoint = {
    x: D(grp.rotationOriginX).times(oldGpx),
    y: D(grp.rotationOriginY).times(oldGpy),
  };
  const transformedRotOrigin = applyTransform(newLocalToParent, rotOriginMm);
  const parentOriginMm: DecimalPoint = {
    x: transformedRotOrigin.x.minus(rotOriginMm.x),
    y: transformedRotOrigin.y.minus(rotOriginMm.y),
  };

  const oldParent = doc.nodes[grp.parentId] as GroupNode;
  oldParent.childIds = oldParent.childIds.filter((id) => id !== groupId);

  const nextTarget = doc.nodes[targetGroupId] as GroupNode;
  if (insertIndex !== undefined && insertIndex >= 0 && insertIndex <= nextTarget.childIds.length) {
    nextTarget.childIds.splice(insertIndex, 0, groupId);
  } else {
    nextTarget.childIds.push(groupId);
  }

  grp.parentId = targetGroupId;
  grp.parentOriginX = toDecimalStr(parentOriginMm.x.div(tpx));
  grp.parentOriginY = toDecimalStr(parentOriginMm.y.div(tpy));
  grp.rotationAngle = toDecimalStr(newLocalToParent.angleDeg);

  // If the subgroup inherited pitch from its old parent and target has a different pitch,
  // convert descendant U coordinates so physical mm positions & sizes stay invariant.
  if (!oldGpx.equals(newGpx) || !oldGpy.equals(newGpy)) {
    scaleSubtreeForInheritedPitchChange(doc, groupId, oldGpx, oldGpy, newGpx, newGpy);
  }
}

/**
 * Reparents a non-root subgroup into `targetGroupId`, preserving the exact world
 * position and rotation of the subgroup and all of its descendants.
 */
export function reparentGroupToGroup(
  doc: KeyboardDocument,
  groupId: NodeId,
  targetGroupId: NodeId,
  insertIndex?: number,
): KeyboardDocument {
  const grp = doc.nodes[groupId];
  const target = doc.nodes[targetGroupId];
  if (!grp || grp.type !== "group") throw new Error(`Group ${groupId} not found`);
  if (!target || target.type !== "group") throw new Error(`Target group ${targetGroupId} not found`);
  if (grp.parentId === null) throw new Error("Cannot reparent root group");
  if (grp.parentId === targetGroupId) return doc;
  if (isDescendantOrSelf(doc, targetGroupId, groupId)) {
    throw new Error("Cannot reparent a group into itself or one of its descendants");
  }

  const next = cloneDocument(doc);
  reparentGroupInPlace(next, groupId, targetGroupId, insertIndex);
  return next;
}

/**
 * Reparents any node (key or group) into `targetGroupId`.
 */
export function reparentNodeToGroup(
  doc: KeyboardDocument,
  nodeId: NodeId,
  targetGroupId: NodeId,
  insertIndex?: number,
): KeyboardDocument {
  const node = doc.nodes[nodeId];
  if (!node) throw new Error(`Node ${nodeId} not found`);
  if (node.type === "key") {
    return reparentKeyToGroup(doc, nodeId, targetGroupId, insertIndex);
  }
  return reparentGroupToGroup(doc, nodeId, targetGroupId, insertIndex);
}

/**
 * Atomically reparents one or more nodes (keys and/or subgroups) into `targetGroupId`.
 * - Filters out root/missing nodes and prunes descendants whose ancestor is also selected.
 * - Rejects the entire operation if any normalized node is `targetGroupId` or an ancestor of it.
 * - Skips nodes that are already direct children of `targetGroupId` while moving the rest.
 * - Preserves deterministic document tree order and performs a single document clone.
 */
export function reparentNodesToGroup(
  doc: KeyboardDocument,
  nodeIds: readonly NodeId[],
  targetGroupId: NodeId,
  insertIndex?: number,
): { doc: KeyboardDocument; movedIds: NodeId[]; normalizedIds: NodeId[] } {
  const target = doc.nodes[targetGroupId];
  if (!target || target.type !== "group") {
    throw new Error(`Target group ${targetGroupId} not found`);
  }

  const normalizedIds = normalizeReparentNodeIds(doc, nodeIds);
  if (normalizedIds.length === 0) {
    return { doc, movedIds: [], normalizedIds: [] };
  }

  for (const id of normalizedIds) {
    if (isDescendantOrSelf(doc, targetGroupId, id)) {
      throw new Error("Cannot reparent a group into itself or one of its descendants");
    }
  }

  const movableIds = normalizedIds.filter((id) => doc.nodes[id]!.parentId !== targetGroupId);
  if (movableIds.length === 0) {
    return { doc, movedIds: [], normalizedIds };
  }

  const next = cloneDocument(doc);
  let offset = 0;
  for (const id of movableIds) {
    const node = next.nodes[id];
    if (!node) continue;
    const idx = insertIndex !== undefined ? insertIndex + offset : undefined;
    if (node.type === "key") {
      reparentKeyInPlace(next, id, targetGroupId, idx);
    } else {
      reparentGroupInPlace(next, id, targetGroupId, idx);
    }
    offset += 1;
  }

  return { doc: next, movedIds: movableIds, normalizedIds };
}

/**
 * Propagates physical, cosmetic, editing, and manufacturing modifiers explicitly
 * defined on `group` onto a direct `child` (key or subgroup) before `group` is
 * dissolved during ungrouping, without overwriting any overrides already defined
 * on `child`.
 *
 * `ancestorGroupsAbove` lists ancestor groups above `group` (nearest parent first,
 * up to root) so ancestor `positionLegendStyles` overrides are preserved if
 * `group.defaultLegendStyle` is promoted onto a key.
 */
function propagateGroupModifiersToChild(
  group: GroupNode,
  child: SceneNode,
  ancestorGroupsAbove: readonly GroupNode[],
): void {
  // --- Physical / Editing ---

  // 1. Keycap size overrides from group.geometry (pitch is handled by reparenting)
  if (group.geometry) {
    const geom = group.geometry;
    const target = child.type === "key" ? child.keycapSize : child.geometry;
    const patch: Partial<KeycapSizeSettings> = {};
    let hasSizePatch = false;
    if (geom.insetX !== undefined && target?.insetX === undefined) {
      patch.insetX = geom.insetX;
      hasSizePatch = true;
    }
    if (geom.insetY !== undefined && target?.insetY === undefined) {
      patch.insetY = geom.insetY;
      hasSizePatch = true;
    }
    if (geom.insetYLinked !== undefined && target?.insetYLinked === undefined) {
      patch.insetYLinked = geom.insetYLinked;
      hasSizePatch = true;
    }
    if (geom.outerCornerRadius !== undefined && target?.outerCornerRadius === undefined) {
      patch.outerCornerRadius = geom.outerCornerRadius;
      hasSizePatch = true;
    }
    if (geom.innerCornerRadius !== undefined && target?.innerCornerRadius === undefined) {
      patch.innerCornerRadius = geom.innerCornerRadius;
      hasSizePatch = true;
    }
    if (geom.innerRadiusLinked !== undefined && target?.innerRadiusLinked === undefined) {
      patch.innerRadiusLinked = geom.innerRadiusLinked;
      hasSizePatch = true;
    }
    if (hasSizePatch) {
      if (child.type === "key") {
        child.keycapSize = { ...(child.keycapSize ?? {}), ...patch };
      } else {
        child.geometry = { ...(child.geometry ?? {}), ...patch };
      }
    }
  }

  // 2. OR-inherited lock & collision flags
  if (group.locked) {
    child.locked = true;
  }
  if (group.ignoreCollisions) {
    child.ignoreCollisions = true;
  }

  // --- Cosmetic ---

  // 3. Multiplicative opacity
  const groupOpacity = clampDecimal(D(group.opacity), ZERO, ONE);
  if (!groupOpacity.equals(ONE)) {
    const childOpacity = clampDecimal(D(child.opacity), ZERO, ONE);
    child.opacity = toDecimalStr(clampDecimal(childOpacity.times(groupOpacity), ZERO, ONE));
  }

  // 4. Keycap color
  if (group.keycapColor !== undefined && child.keycapColor === undefined) {
    child.keycapColor = group.keycapColor;
  }

  // 5. Legend font
  if (group.legendFont !== undefined && child.legendFont === undefined) {
    child.legendFont = group.legendFont;
  }

  // 6. Per-position legend styles (checked against child's pre-existing defaultLegendStyle
  //    before propagating group.defaultLegendStyle so key-level defaultLegendStyle precedence
  //    in resolveLegendPositionField is preserved accurately)
  if (group.positionLegendStyles) {
    for (const pos of ALL_LEGEND_POSITIONS) {
      const grpPosStyle = group.positionLegendStyles[pos];
      if (!grpPosStyle) continue;

      if (child.type === "group") {
        const existing = child.positionLegendStyles?.[pos];
        const nextFontSize =
          existing?.fontSize === undefined && grpPosStyle.fontSize !== undefined
            ? grpPosStyle.fontSize
            : undefined;
        const nextColor =
          existing?.color === undefined && grpPosStyle.color !== undefined
            ? grpPosStyle.color
            : undefined;
        if (nextFontSize !== undefined || nextColor !== undefined) {
          child.positionLegendStyles = {
            ...(child.positionLegendStyles ?? {}),
            [pos]: {
              ...(existing ?? {}),
              ...(nextFontSize !== undefined ? { fontSize: nextFontSize } : {}),
              ...(nextColor !== undefined ? { color: nextColor } : {}),
            },
          };
        }
      } else {
        const existingSlot = child.legends[pos];
        const nextFontSize =
          existingSlot?.fontSize === undefined &&
          child.defaultLegendStyle?.fontSize === undefined &&
          grpPosStyle.fontSize !== undefined
            ? grpPosStyle.fontSize
            : undefined;
        const nextColor =
          existingSlot?.color === undefined &&
          child.defaultLegendStyle?.color === undefined &&
          grpPosStyle.color !== undefined
            ? grpPosStyle.color
            : undefined;
        if (nextFontSize !== undefined || nextColor !== undefined) {
          child.legends[pos] = {
            ...(existingSlot ?? { text: "" }),
            ...(nextFontSize !== undefined ? { fontSize: nextFontSize } : {}),
            ...(nextColor !== undefined ? { color: nextColor } : {}),
          };
        }
      }
    }
  }

  // 7. Default legend style (fontSize and color independently)
  if (group.defaultLegendStyle) {
    const nextFontSize =
      child.defaultLegendStyle?.fontSize === undefined &&
      group.defaultLegendStyle.fontSize !== undefined
        ? group.defaultLegendStyle.fontSize
        : undefined;
    const nextColor =
      child.defaultLegendStyle?.color === undefined &&
      group.defaultLegendStyle.color !== undefined
        ? group.defaultLegendStyle.color
        : undefined;

    // Before promoting group.defaultLegendStyle onto a key, preserve any ancestor
    // positionLegendStyles overrides that would otherwise be shadowed by key.defaultLegendStyle.
    if (child.type === "key" && (nextFontSize !== undefined || nextColor !== undefined)) {
      for (const pos of ALL_LEGEND_POSITIONS) {
        const existingSlot = child.legends[pos];
        let ancFontSize: DecimalStr | undefined;
        let ancColor: string | undefined;

        if (nextFontSize !== undefined && existingSlot?.fontSize === undefined) {
          for (const anc of ancestorGroupsAbove) {
            const val = anc.positionLegendStyles?.[pos]?.fontSize;
            if (val !== undefined) {
              ancFontSize = val;
              break;
            }
          }
        }
        if (nextColor !== undefined && existingSlot?.color === undefined) {
          for (const anc of ancestorGroupsAbove) {
            const val = anc.positionLegendStyles?.[pos]?.color;
            if (val !== undefined) {
              ancColor = val;
              break;
            }
          }
        }
        if (ancFontSize !== undefined || ancColor !== undefined) {
          child.legends[pos] = {
            ...(existingSlot ?? { text: "" }),
            ...(ancFontSize !== undefined ? { fontSize: ancFontSize } : {}),
            ...(ancColor !== undefined ? { color: ancColor } : {}),
          };
        }
      }
    }

    if (nextFontSize !== undefined || nextColor !== undefined) {
      child.defaultLegendStyle = {
        ...(child.defaultLegendStyle ?? {}),
        ...(nextFontSize !== undefined ? { fontSize: nextFontSize } : {}),
        ...(nextColor !== undefined ? { color: nextColor } : {}),
      };
    }
  }

  // 8. Keytop settings (each field independently)
  if (group.keytop) {
    const kt = group.keytop;
    const childKt = child.keytop;
    const patch: Partial<KeytopSettings> = {};
    let hasKeytopPatch = false;
    if (kt.sideInset !== undefined && childKt?.sideInset === undefined) {
      patch.sideInset = kt.sideInset;
      hasKeytopPatch = true;
    }
    if (kt.topInset !== undefined && childKt?.topInset === undefined) {
      patch.topInset = kt.topInset;
      hasKeytopPatch = true;
    }
    if (kt.bottomInset !== undefined && childKt?.bottomInset === undefined) {
      patch.bottomInset = kt.bottomInset;
      hasKeytopPatch = true;
    }
    if (kt.cornerRadius !== undefined && childKt?.cornerRadius === undefined) {
      patch.cornerRadius = kt.cornerRadius;
      hasKeytopPatch = true;
    }
    if (kt.shading !== undefined && childKt?.shading === undefined) {
      patch.shading = kt.shading;
      hasKeytopPatch = true;
    }
    if (hasKeytopPatch) {
      child.keytop = { ...(childKt ?? {}), ...patch };
    }
  }

  // --- Manufacturing ---

  // 9. Switch type
  if (group.switchType !== undefined && child.switchType === undefined) {
    child.switchType = group.switchType;
  }

  // Determine effective switchType on child to avoid propagating incompatible cutout/stab styles
  let effectiveChildSwitch = child.switchType ?? group.switchType;
  if (effectiveChildSwitch === undefined) {
    for (const anc of ancestorGroupsAbove) {
      if (anc.switchType !== undefined) {
        effectiveChildSwitch = anc.switchType;
        break;
      }
    }
  }
  const resolvedSwitch = effectiveChildSwitch ?? DEFAULT_SWITCH_TYPE;

  // 10. Switch cutout style (only if compatible with child's resolved switch type)
  if (
    group.switchCutoutStyle !== undefined &&
    child.switchCutoutStyle === undefined &&
    isValidSwitchCutoutStyleForSwitch(resolvedSwitch, group.switchCutoutStyle)
  ) {
    child.switchCutoutStyle = group.switchCutoutStyle;
  }

  // 10b. Switch rotation
  if (group.switchRotation !== undefined && child.switchRotation === undefined) {
    child.switchRotation = group.switchRotation;
  }

  // 10c. PCB switch footprint (only if compatible with child's resolved switch type)
  if (
    group.pcbFootprintType !== undefined &&
    child.pcbFootprintType === undefined &&
    isValidPcbSwitchFootprintForSwitch(resolvedSwitch, group.pcbFootprintType)
  ) {
    child.pcbFootprintType = group.pcbFootprintType;
  }

  // 11. Stabilizer type (only if compatible with child's resolved switch type)
  if (
    group.stabilizerType !== undefined &&
    child.stabilizerType === undefined &&
    isValidStabilizerTypeForSwitch(resolvedSwitch, group.stabilizerType)
  ) {
    child.stabilizerType = group.stabilizerType;
  }

  // 12. Stabilizer rotation
  if (group.stabilizerRotation !== undefined && child.stabilizerRotation === undefined) {
    child.stabilizerRotation = group.stabilizerRotation;
  }

  // 12b. Diode direction (group-level setting propagated onto child subgroups)
  if (
    child.type === "group" &&
    group.diodeDirection !== undefined &&
    child.diodeDirection === undefined
  ) {
    child.diodeDirection = group.diodeDirection;
  }

  // 13. Ignore for manufacturing (OR-inherited boolean from non-root groups)
  if (group.ignoreForManufacturing) {
    child.ignoreForManufacturing = true;
  }
}

/**
 * Ungroups `groupId` into its parent group, translating all children seamlessly
 * into the parent coordinate frame (converting U dimensions if pitches differ)
 * and persisting any group-level physical, cosmetic, editing, and manufacturing
 * modifiers onto promoted children that do not already define their own overrides.
 */
export function ungroupGroup(
  doc: KeyboardDocument,
  groupId: NodeId,
): { doc: KeyboardDocument; promotedChildIds: NodeId[] } {
  const grp = doc.nodes[groupId];
  if (!grp || grp.type !== "group") throw new Error(`Group ${groupId} not found`);
  if (grp.parentId === null) throw new Error("Cannot ungroup root group");

  const parentId = grp.parentId;
  const parent = doc.nodes[parentId] as GroupNode;
  const ancestorGroupsAbove = getGroupChain(doc, parentId);
  const insertBase = parent.childIds.indexOf(groupId);
  const children = [...grp.childIds];

  let curr = doc;
  let offset = 0;
  for (const cid of children) {
    curr = reparentNodeToGroup(curr, cid, parentId, insertBase + offset);
    offset += 1;
  }

  const finalDoc = cloneDocument(curr);
  for (const cid of children) {
    const promotedChild = finalDoc.nodes[cid];
    if (promotedChild) {
      propagateGroupModifiersToChild(grp, promotedChild, ancestorGroupsAbove);
    }
  }

  const finalParent = finalDoc.nodes[parentId] as GroupNode;
  finalParent.childIds = finalParent.childIds.filter((id) => id !== groupId);
  delete finalDoc.nodes[groupId];

  return { doc: finalDoc, promotedChildIds: children };
}

/**
 * Flattens a keyboard document by iteratively ungrouping all non-root subgroups
 * from the bottom up (deepest nested groups first) until every key is a direct
 * child of the root group.
 *
 * Preserves exact world positions, rotations, physical key dimensions (converting
 * U values across differing pitches), and all inherited cosmetic, physical,
 * editing, and manufacturing attributes.
 */
export function flattenDocument(doc: KeyboardDocument): KeyboardDocument {
  const nonRootGroupIdsBottomUp: NodeId[] = [];
  const collectPostOrder = (groupId: NodeId) => {
    const node = doc.nodes[groupId];
    if (!node || node.type !== "group") return;
    for (const cid of node.childIds) {
      const child = doc.nodes[cid];
      if (child && child.type === "group") {
        collectPostOrder(cid);
      }
    }
    if (node.parentId !== null) {
      nonRootGroupIdsBottomUp.push(groupId);
    }
  };
  collectPostOrder(doc.rootGroupId);

  if (nonRootGroupIdsBottomUp.length === 0) {
    return doc;
  }

  let curr = doc;
  for (const gid of nonRootGroupIdsBottomUp) {
    if (curr.nodes[gid]) {
      curr = ungroupGroup(curr, gid).doc;
    }
  }
  return curr;
}

/**
 * Deletes the given nodes (and any descendant subtrees of deleted groups).
 * Never deletes the root group. Returns any non-root parent groups that became empty.
 */
export function deleteNodes(
  doc: KeyboardDocument,
  nodeIds: readonly NodeId[],
): { doc: KeyboardDocument; emptiedGroupIds: NodeId[] } {
  const next = cloneDocument(doc);
  const toDelete = new Set<NodeId>();

  const markSubtree = (id: NodeId) => {
    if (id === next.rootGroupId || toDelete.has(id)) return;
    const n = next.nodes[id];
    if (!n) return;
    toDelete.add(id);
    if (n.type === "group") {
      for (const cid of n.childIds) {
        markSubtree(cid);
      }
    }
  };

  for (const id of nodeIds) {
    markSubtree(id);
  }

  const affectedParents = new Set<NodeId>();
  for (const id of toDelete) {
    const n = next.nodes[id];
    if (n && n.parentId !== null && !toDelete.has(n.parentId)) {
      affectedParents.add(n.parentId);
    }
  }

  for (const pid of affectedParents) {
    const parent = next.nodes[pid];
    if (parent && parent.type === "group") {
      parent.childIds = parent.childIds.filter((cid) => !toDelete.has(cid));
    }
  }

  for (const id of toDelete) {
    delete next.nodes[id];
  }

  const emptiedGroupIds: NodeId[] = [];
  for (const pid of affectedParents) {
    const parent = next.nodes[pid];
    if (
      parent &&
      parent.type === "group" &&
      parent.parentId !== null &&
      collectDescendantKeyIds(next, pid).length === 0
    ) {
      emptiedGroupIds.push(pid);
    }
  }

  return { doc: next, emptiedGroupIds };
}

/**
 * Deep-duplicates selected nodes (including nested subgroup subtrees) in place
 * or shifted by `(offsetXU, offsetYU)`.
 */
export function duplicateNodes(
  doc: KeyboardDocument,
  nodeIds: readonly NodeId[],
  offsetXU: DecimalStr = "0",
  offsetYU: DecimalStr = "0",
): { doc: KeyboardDocument; duplicatedIds: NodeId[] } {
  const next = cloneDocument(doc);
  const dx = D(offsetXU);
  const dy = D(offsetYU);
  const duplicatedIds: NodeId[] = [];

  // Filter out nodes whose ancestor is also in nodeIds to avoid double-cloning
  const idSet = new Set(nodeIds);
  const topLevelIds = nodeIds.filter((id) => {
    const n = doc.nodes[id];
    if (!n || n.parentId === null) return false;
    let p: NodeId | null = n.parentId;
    while (p !== null) {
      if (idSet.has(p)) return false;
      p = doc.nodes[p]?.parentId ?? null;
    }
    return true;
  });

  const cloneSubtree = (
    origId: NodeId,
    newParentId: NodeId,
    applyOffset: boolean,
  ): NodeId => {
    const orig = doc.nodes[origId]!;
    if (orig.type === "key") {
      const copy = structuredClone(orig);
      copy.id = createNodeId("key");
      copy.parentId = newParentId;
      delete copy.matrixRow;
      delete copy.matrixCol;
      if (applyOffset) {
        copy.x = toDecimalStr(D(copy.x).plus(dx));
        copy.y = toDecimalStr(D(copy.y).plus(dy));
      }
      next.nodes[copy.id] = copy;
      return copy.id;
    }
    const copy = structuredClone(orig);
    copy.id = createNodeId("grp");
    copy.parentId = newParentId;
    if (applyOffset) {
      copy.name = `${copy.name} Copy`;
      copy.parentOriginX = toDecimalStr(D(copy.parentOriginX).plus(dx));
      copy.parentOriginY = toDecimalStr(D(copy.parentOriginY).plus(dy));
    }
    copy.childIds = [];
    next.nodes[copy.id] = copy;
    for (const cid of orig.childIds) {
      const clonedChildId = cloneSubtree(cid, copy.id, false);
      copy.childIds.push(clonedChildId);
    }
    return copy.id;
  };

  for (const id of topLevelIds) {
    const orig = doc.nodes[id];
    if (!orig || orig.parentId === null) continue;
    const newId = cloneSubtree(id, orig.parentId, true);
    const parent = next.nodes[orig.parentId] as GroupNode;
    parent.childIds.push(newId);
    duplicatedIds.push(newId);
  }

  return { doc: next, duplicatedIds };
}

/**
 * Mirrors selected sibling keys and/or subgroups horizontally or vertically
 * across the center of their combined bounding box in `activeGroupId`.
 */
export function mirrorNodes(
  doc: KeyboardDocument,
  activeGroupId: NodeId,
  nodeIds: readonly NodeId[],
  axis: "horizontal" | "vertical",
): KeyboardDocument {
  const validIds = nodeIds.filter((id) => {
    const n = doc.nodes[id];
    return n !== undefined && n.parentId === activeGroupId && !isNodeEffectivelyLocked(doc, id);
  });
  if (validIds.length === 0) return doc;

  const bounds = getSelectionBoundsInGroupU(doc, activeGroupId, validIds);
  if (!bounds) return doc;

  const activeGeom = resolveGridGeometry(doc, activeGroupId).effective;
  const apx = D(activeGeom.pitchX);
  const apy = D(activeGeom.pitchY);
  const mirrorXMm = bounds.minX.plus(bounds.maxX).times(HALF).times(apx);
  const mirrorYMm = bounds.minY.plus(bounds.maxY).times(HALF).times(apy);

  const next = cloneDocument(doc);

  const reflectStabilizerAngle = (angleStr: DecimalStr): DecimalStr => {
    const a = D(angleStr);
    if (axis === "horizontal") {
      return toDecimalStr(normalizeAngleDeg(a.neg()));
    }
    return toDecimalStr(normalizeAngleDeg(D(180).minus(a)));
  };

  const mirrorKeyInGroup = (
    key: KeyNode,
    groupPx: PrecDecimalValue,
    groupPy: PrecDecimalValue,
    lineMm: PrecDecimalValue,
  ) => {
    key.rotation = toDecimalStr(normalizeAngleDeg(D(key.rotation).neg()));
    if (key.switchRotation !== undefined) {
      key.switchRotation = reflectStabilizerAngle(key.switchRotation);
    }
    if (key.stabilizerRotation !== undefined) {
      key.stabilizerRotation = reflectStabilizerAngle(key.stabilizerRotation);
    }
    if (axis === "horizontal") {
      const cxMm = D(key.x).plus(D(key.width).times(HALF)).times(groupPx);
      const newCxMm = TWO.times(lineMm).minus(cxMm);
      key.x = toDecimalStr(newCxMm.div(groupPx).minus(D(key.width).times(HALF)));
      if (key.secondary) {
        key.secondary = {
          ...key.secondary,
          offsetX: toDecimalStr(
            D(key.width).minus(D(key.secondary.width)).minus(D(key.secondary.offsetX)),
          ),
        };
      }
    } else {
      const cyMm = D(key.y).plus(D(key.height).times(HALF)).times(groupPy);
      const newCyMm = TWO.times(lineMm).minus(cyMm);
      key.y = toDecimalStr(newCyMm.div(groupPy).minus(D(key.height).times(HALF)));
      if (key.secondary) {
        key.secondary = {
          ...key.secondary,
          offsetY: toDecimalStr(
            D(key.height).minus(D(key.secondary.height)).minus(D(key.secondary.offsetY)),
          ),
        };
      }
    }
  };

  const mirrorGroupInParent = (
    grp: GroupNode,
    parentPx: PrecDecimalValue,
    parentPy: PrecDecimalValue,
    lineMm: PrecDecimalValue,
  ) => {
    const grpGeom = resolveGridGeometry(next, grp.id).effective;
    const gpx = D(grpGeom.pitchX);
    const gpy = D(grpGeom.pitchY);

    grp.rotationAngle = toDecimalStr(normalizeAngleDeg(D(grp.rotationAngle).neg()));
    if (grp.switchRotation !== undefined) {
      grp.switchRotation = reflectStabilizerAngle(grp.switchRotation);
    }
    if (grp.stabilizerRotation !== undefined) {
      grp.stabilizerRotation = reflectStabilizerAngle(grp.stabilizerRotation);
    }

    if (axis === "horizontal") {
      const rxMm = D(grp.rotationOriginX).times(gpx);
      const oxMm = D(grp.parentOriginX).times(parentPx);
      // Mirror pivot world X: new_rx + new_ox = 2*lineMm - (rx + ox) with new_rx = rx
      const newOxMm = TWO.times(lineMm).minus(TWO.times(rxMm)).minus(oxMm);
      grp.parentOriginX = toDecimalStr(newOxMm.div(parentPx));
      // Mirror every direct child inside grp around grp's local x = rxMm
      for (const cid of grp.childIds) {
        const child = next.nodes[cid];
        if (!child) continue;
        if (child.type === "key") {
          mirrorKeyInGroup(child, gpx, gpy, rxMm);
        } else {
          mirrorGroupInParent(child, gpx, gpy, rxMm);
        }
      }
    } else {
      const ryMm = D(grp.rotationOriginY).times(gpy);
      const oyMm = D(grp.parentOriginY).times(parentPy);
      const newOyMm = TWO.times(lineMm).minus(TWO.times(ryMm)).minus(oyMm);
      grp.parentOriginY = toDecimalStr(newOyMm.div(parentPy));
      for (const cid of grp.childIds) {
        const child = next.nodes[cid];
        if (!child) continue;
        if (child.type === "key") {
          mirrorKeyInGroup(child, gpx, gpy, ryMm);
        } else {
          mirrorGroupInParent(child, gpx, gpy, ryMm);
        }
      }
    }
  };

  for (const id of validIds) {
    const node = next.nodes[id];
    if (!node) continue;
    const lineMm = axis === "horizontal" ? mirrorXMm : mirrorYMm;
    if (node.type === "key") {
      mirrorKeyInGroup(node, apx, apy, lineMm);
    } else {
      mirrorGroupInParent(node, apx, apy, lineMm);
    }
  }

  return next;
}

/**
 * Helper used by callers to check whether a key is ignored for manufacturing
 * (including via any ancestor group).
 */
export function isKeyIgnoredForManufacturing(doc: KeyboardDocument, keyId: NodeId): boolean {
  return resolveKeyAttributes(doc, keyId).effectiveIgnoreForManufacturing;
}
