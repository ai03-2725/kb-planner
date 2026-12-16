import {
  D,
  degSinCos,
  HALF,
  normalizeAngleDeg,
  ONE,
  ZERO,
  type PrecDecimalValue,
} from "./decimal";
import { getGroupChain, resolveGridGeometry } from "../model/resolve";
import type { GroupNode, KeyboardDocument, KeyNode, NodeId } from "../model/schema";

export interface DecimalPoint {
  x: PrecDecimalValue;
  y: PrecDecimalValue;
}

/**
 * Exact 2D rigid Euclidean transform (rotation + translation) in physical mm.
 * Uses Y-down screen coordinates with clockwise positive rotation:
 *   x' = cos * x - sin * y + tx
 *   y' = sin * x + cos * y + ty
 */
export interface RigidTransform2D {
  angleDeg: PrecDecimalValue;
  cos: PrecDecimalValue;
  sin: PrecDecimalValue;
  tx: PrecDecimalValue;
  ty: PrecDecimalValue;
}

export const IDENTITY_TRANSFORM: RigidTransform2D = {
  angleDeg: ZERO,
  cos: ONE,
  sin: ZERO,
  tx: ZERO,
  ty: ZERO,
};

export function createRigidTransform(
  angleDeg: PrecDecimalValue,
  tx: PrecDecimalValue,
  ty: PrecDecimalValue,
): RigidTransform2D {
  const norm = normalizeAngleDeg(angleDeg);
  const { sin, cos } = degSinCos(norm);
  return { angleDeg: norm, cos, sin, tx, ty };
}

export function applyTransform(t: RigidTransform2D, p: DecimalPoint): DecimalPoint {
  return {
    x: t.cos.times(p.x).minus(t.sin.times(p.y)).plus(t.tx),
    y: t.sin.times(p.x).plus(t.cos.times(p.y)).plus(t.ty),
  };
}

/**
 * Composes two transforms: result(p) = outer(inner(p)).
 */
export function composeTransforms(
  outer: RigidTransform2D,
  inner: RigidTransform2D,
): RigidTransform2D {
  const angleDeg = normalizeAngleDeg(outer.angleDeg.plus(inner.angleDeg));
  const { sin, cos } = degSinCos(angleDeg);
  const tx = outer.cos.times(inner.tx).minus(outer.sin.times(inner.ty)).plus(outer.tx);
  const ty = outer.sin.times(inner.tx).plus(outer.cos.times(inner.ty)).plus(outer.ty);
  return { angleDeg, cos, sin, tx, ty };
}

/**
 * Computes exact inverse of a rigid 2D transform: invert(T)(T(p)) = p.
 */
export function invertTransform(t: RigidTransform2D): RigidTransform2D {
  const angleDeg = normalizeAngleDeg(t.angleDeg.neg());
  const cos = t.cos;
  const sin = t.sin.neg();
  const tx = cos.times(t.tx).minus(sin.times(t.ty)).neg();
  const ty = sin.times(t.tx).plus(cos.times(t.ty)).neg();
  return { angleDeg, cos, sin, tx, ty };
}

/**
 * Rigid transform mapping a group's local mm coordinates into its parent group's local mm.
 * Because conversion from U to mm occurs before rotation, non-square pitches never shear.
 */
export function getGroupLocalToParentTransform(
  doc: KeyboardDocument,
  groupId: NodeId,
): RigidTransform2D {
  const node = doc.nodes[groupId];
  if (!node || node.type !== "group") {
    throw new Error(`Expected group node for id ${groupId}`);
  }
  if (node.parentId === null) {
    return IDENTITY_TRANSFORM;
  }

  const groupGeom = resolveGridGeometry(doc, groupId).effective;
  const parentGeom = resolveGridGeometry(doc, node.parentId).effective;

  const gpx = D(groupGeom.pitchX);
  const gpy = D(groupGeom.pitchY);
  const ppx = D(parentGeom.pitchX);
  const ppy = D(parentGeom.pitchY);

  // rotationOrigin lives in the group's own local coordinates (moves with parentOrigin)
  const rxMm = D(node.rotationOriginX).times(gpx);
  const ryMm = D(node.rotationOriginY).times(gpy);
  // parentOrigin lives in the parent group's coordinates
  const pxMm = D(node.parentOriginX).times(ppx);
  const pyMm = D(node.parentOriginY).times(ppy);

  const angle = normalizeAngleDeg(D(node.rotationAngle));
  const { sin, cos } = degSinCos(angle);

  // p_parent = R(angle) * (p_local - rotOrigin) + rotOrigin + parentOrigin
  const rotRx = cos.times(rxMm).minus(sin.times(ryMm));
  const rotRy = sin.times(rxMm).plus(cos.times(ryMm));

  return {
    angleDeg: angle,
    cos,
    sin,
    tx: rxMm.plus(pxMm).minus(rotRx),
    ty: ryMm.plus(pyMm).minus(rotRy),
  };
}

/**
 * Rigid transform mapping a group's local mm coordinates into world mm (root frame).
 */
export function getGroupToWorldTransform(
  doc: KeyboardDocument,
  groupId: NodeId,
): RigidTransform2D {
  const chain: GroupNode[] = getGroupChain(doc, groupId);
  // chain[0] is groupId, chain[last] is root
  let result = IDENTITY_TRANSFORM;
  for (const grp of chain) {
    if (grp.parentId === null) break;
    const localToParent = getGroupLocalToParentTransform(doc, grp.id);
    result = composeTransforms(localToParent, result);
  }
  return result;
}

/**
 * Returns the key's base element center (switch/stem center) in key-local mm
 * (where key-local (0,0) is the base element's upper-left corner).
 */
export function getKeyBaseCenterLocalMm(
  key: KeyNode,
  pitchX: PrecDecimalValue,
  pitchY: PrecDecimalValue,
): DecimalPoint {
  return {
    x: D(key.width).times(pitchX).times(HALF),
    y: D(key.height).times(pitchY).times(HALF),
  };
}

/**
 * Returns the key's base element center (switch/stem center) in its parent group's local mm.
 */
export function getKeyBaseCenterInParentMm(
  doc: KeyboardDocument,
  keyId: NodeId,
): DecimalPoint {
  const node = doc.nodes[keyId];
  if (!node || node.type !== "key") {
    throw new Error(`Expected key node for id ${keyId}`);
  }
  const geom = resolveGridGeometry(doc, keyId).effective;
  const px = D(geom.pitchX);
  const py = D(geom.pitchY);
  return {
    x: D(node.x).plus(D(node.width).times(HALF)).times(px),
    y: D(node.y).plus(D(node.height).times(HALF)).times(py),
  };
}

/**
 * Rigid transform mapping key-local mm (base upper-left at (0,0)) into its parent group's local mm.
 * Rotation always pivots around the base element center (switch/stem center).
 */
export function getKeyToParentGroupTransform(
  doc: KeyboardDocument,
  keyId: NodeId,
): RigidTransform2D {
  const node = doc.nodes[keyId];
  if (!node || node.type !== "key") {
    throw new Error(`Expected key node for id ${keyId}`);
  }
  const geom = resolveGridGeometry(doc, keyId).effective;
  const px = D(geom.pitchX);
  const py = D(geom.pitchY);

  const localCenter = getKeyBaseCenterLocalMm(node, px, py);
  const parentCenter = {
    x: D(node.x).times(px).plus(localCenter.x),
    y: D(node.y).times(py).plus(localCenter.y),
  };

  const angle = normalizeAngleDeg(D(node.rotation));
  const { sin, cos } = degSinCos(angle);

  // p_parent = R(angle) * (p_local - localCenter) + parentCenter
  const rotCx = cos.times(localCenter.x).minus(sin.times(localCenter.y));
  const rotCy = sin.times(localCenter.x).plus(cos.times(localCenter.y));

  return {
    angleDeg: angle,
    cos,
    sin,
    tx: parentCenter.x.minus(rotCx),
    ty: parentCenter.y.minus(rotCy),
  };
}

/**
 * Rigid transform mapping key-local mm (base upper-left at (0,0)) into world mm.
 */
export function getKeyToWorldTransform(
  doc: KeyboardDocument,
  keyId: NodeId,
): RigidTransform2D {
  const node = doc.nodes[keyId];
  if (!node || node.type !== "key") {
    throw new Error(`Expected key node for id ${keyId}`);
  }
  const keyToParent = getKeyToParentGroupTransform(doc, keyId);
  const parentToWorld = getGroupToWorldTransform(doc, node.parentId);
  return composeTransforms(parentToWorld, keyToParent);
}

/**
 * Computes exact world-space stem/switch center of a key in mm.
 */
export function getKeyStemWorldMm(doc: KeyboardDocument, keyId: NodeId): DecimalPoint {
  const node = doc.nodes[keyId];
  if (!node || node.type !== "key") {
    throw new Error(`Expected key node for id ${keyId}`);
  }
  const parentCenter = getKeyBaseCenterInParentMm(doc, keyId);
  const parentToWorld = getGroupToWorldTransform(doc, node.parentId);
  return applyTransform(parentToWorld, parentCenter);
}
