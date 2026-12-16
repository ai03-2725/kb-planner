import { D } from "./decimal";
import {
  getGroupToWorldTransform,
  getKeyToWorldTransform,
  type RigidTransform2D,
} from "./transforms";
import { resolveGridGeometry, resolveKeyAttributes } from "../model/resolve";
import type { GroupNode, KeyboardDocument, KeyNode, NodeId } from "../model/schema";
import type {
  ContourPath,
  ContourSegment,
  OBB2D,
  Point2D,
  Rect2D,
  ResolvedGroupBounds,
  ResolvedKeyGeometry,
} from "../render/types";

const GEOM_EPS = 1e-9;
const MIN_EDGE_MM = 0.05;

export interface OrthogonalPolygon {
  /** Vertices in clockwise Y-down order (interior is always to the RIGHT of every edge). */
  vertices: Point2D[];
}

interface DirEdge {
  from: Point2D;
  to: Point2D;
  dx: number;
  dy: number;
  used: boolean;
}

function dedupeSorted(values: number[]): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[] = [];
  for (const v of sorted) {
    const prev = out[out.length - 1];
    if (prev === undefined || Math.abs(v - prev) > GEOM_EPS) {
      out.push(v);
    }
  }
  return out;
}

function pointKey(x: number, y: number): string {
  // Snap to 9 decimal places to avoid float key mismatch on shared grid lines
  return `${Math.round(x * 1e7)}:${Math.round(y * 1e7)}`;
}

/**
 * Exact boolean union of 1 or more axis-aligned rectangles into simple closed
 * orthogonal polygons (clockwise in Y-down coordinates, interior on right of each edge).
 */
export function unionAxisAlignedRects(rects: readonly Rect2D[]): OrthogonalPolygon[] {
  const validRects = rects.filter(
    (r) => r.maxX - r.minX > GEOM_EPS && r.maxY - r.minY > GEOM_EPS,
  );
  if (validRects.length === 0) return [];

  if (validRects.length === 1) {
    const r = validRects[0]!;
    return [
      {
        vertices: [
          { x: r.minX, y: r.minY },
          { x: r.maxX, y: r.minY },
          { x: r.maxX, y: r.maxY },
          { x: r.minX, y: r.maxY },
        ],
      },
    ];
  }

  const xs = dedupeSorted(validRects.flatMap((r) => [r.minX, r.maxX]));
  const ys = dedupeSorted(validRects.flatMap((r) => [r.minY, r.maxY]));
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx <= 0 || ny <= 0) return [];

  const grid: boolean[][] = Array.from({ length: ny }, (_, iy) => {
    const cy = (ys[iy]! + ys[iy + 1]!) / 2;
    return Array.from({ length: nx }, (__, ix) => {
      const cx = (xs[ix]! + xs[ix + 1]!) / 2;
      return validRects.some(
        (r) => cx > r.minX && cx < r.maxX && cy > r.minY && cy < r.maxY,
      );
    });
  });

  const isOccupied = (ix: number, iy: number): boolean => {
    if (ix < 0 || ix >= nx || iy < 0 || iy >= ny) return false;
    return grid[iy]![ix] ?? false;
  };

  // Emit directed boundary segments with interior always on the RIGHT in Y-down coords
  const edges: DirEdge[] = [];
  for (let iy = 0; iy < ny; iy += 1) {
    for (let ix = 0; ix < nx; ix += 1) {
      if (!isOccupied(ix, iy)) continue;
      const x0 = xs[ix]!;
      const x1 = xs[ix + 1]!;
      const y0 = ys[iy]!;
      const y1 = ys[iy + 1]!;

      // Top edge -> RIGHT
      if (!isOccupied(ix, iy - 1)) {
        edges.push({ from: { x: x0, y: y0 }, to: { x: x1, y: y0 }, dx: 1, dy: 0, used: false });
      }
      // Right edge -> DOWN
      if (!isOccupied(ix + 1, iy)) {
        edges.push({ from: { x: x1, y: y0 }, to: { x: x1, y: y1 }, dx: 0, dy: 1, used: false });
      }
      // Bottom edge -> LEFT
      if (!isOccupied(ix, iy + 1)) {
        edges.push({ from: { x: x1, y: y1 }, to: { x: x0, y: y1 }, dx: -1, dy: 0, used: false });
      }
      // Left edge -> UP
      if (!isOccupied(ix - 1, iy)) {
        edges.push({ from: { x: x0, y: y1 }, to: { x: x0, y: y0 }, dx: 0, dy: -1, used: false });
      }
    }
  }

  // Index outgoing edges by start vertex
  const outgoing = new Map<string, DirEdge[]>();
  for (const e of edges) {
    const key = pointKey(e.from.x, e.from.y);
    const list = outgoing.get(key);
    if (list) list.push(e);
    else outgoing.set(key, [e]);
  }

  const polygons: OrthogonalPolygon[] = [];

  for (const startEdge of edges) {
    if (startEdge.used) continue;

    const rawVertices: Point2D[] = [];
    let curr: DirEdge = startEdge;
    const startKey = pointKey(startEdge.from.x, startEdge.from.y);

    while (!curr.used) {
      curr.used = true;
      rawVertices.push(curr.from);
      const nextKey = pointKey(curr.to.x, curr.to.y);
      if (nextKey === startKey) break;

      const candidates = (outgoing.get(nextKey) ?? []).filter((e) => !e.used);
      if (candidates.length === 0) break;

      if (candidates.length === 1) {
        curr = candidates[0]!;
      } else {
        // At a pinch vertex (two rects touching at a corner), prefer turning RIGHT (clockwise)
        // to keep polygons simple and non-crossing.
        // Right turn: cross(curr, next) > 0; straight: 0; left turn: < 0.
        candidates.sort((a, b) => {
          const crossA = curr.dx * a.dy - curr.dy * a.dx;
          const crossB = curr.dx * b.dy - curr.dy * b.dx;
          return crossB - crossA;
        });
        curr = candidates[0]!;
      }
    }

    const merged = mergeCollinearVertices(rawVertices);
    if (merged.length >= 4) {
      polygons.push({ vertices: merged });
    }
  }

  return polygons;
}

function mergeCollinearVertices(verts: readonly Point2D[]): Point2D[] {
  const n = verts.length;
  if (n < 3) return [...verts];
  const out: Point2D[] = [];
  for (let i = 0; i < n; i += 1) {
    const prev = verts[(i - 1 + n) % n]!;
    const curr = verts[i]!;
    const next = verts[(i + 1) % n]!;
    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const cross = dx1 * dy2 - dy1 * dx2;
    if (Math.abs(cross) > GEOM_EPS) {
      out.push(curr);
    }
  }
  return out;
}

/**
 * Offsets every edge of an orthogonal polygon inward with independent
 * left/right/top/bottom insets. Automatically clamps X and Y insets cleanly
 * so no edge collapses or inverts on narrow keys.
 */
export function insetOrthogonalPolygon(
  poly: OrthogonalPolygon,
  insets: { left: number; right: number; top: number; bottom: number },
): OrthogonalPolygon {
  const verts = poly.vertices;
  const n = verts.length;
  if (n < 4) return { vertices: [...verts] };

  const left = Math.max(0, insets.left);
  const right = Math.max(0, insets.right);
  const top = Math.max(0, insets.top);
  const bottom = Math.max(0, insets.bottom);

  if (left <= GEOM_EPS && right <= GEOM_EPS && top <= GEOM_EPS && bottom <= GEOM_EPS) {
    return { vertices: verts.map((v) => ({ ...v })) };
  }

  // Classify each edge i (verts[i] -> verts[i+1]) and its outward->inward coordinate delta
  interface EdgeInfo {
    isHorizontal: boolean;
    dir: number; // +1 or -1 along primary axis
    origLen: number;
    coordDelta: number; // shift of the edge's constant coordinate under full inset
  }

  const edgeInfos: EdgeInfo[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = verts[i]!;
    const b = verts[(i + 1) % n]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.abs(dx) >= Math.abs(dy)) {
      // Horizontal edge: dx > 0 => top edge (interior below => +top); dx < 0 => bottom edge (-bottom)
      const dir = dx >= 0 ? 1 : -1;
      edgeInfos.push({
        isHorizontal: true,
        dir,
        origLen: Math.abs(dx),
        coordDelta: dir > 0 ? top : -bottom,
      });
    } else {
      // Vertical edge: dy > 0 => right edge (interior left => -right); dy < 0 => left edge (+left)
      const dir = dy >= 0 ? 1 : -1;
      edgeInfos.push({
        isHorizontal: false,
        dir,
        origLen: Math.abs(dy),
        coordDelta: dir > 0 ? -right : left,
      });
    }
  }

  // Solve independent safe scale factors for X insets (horizontal edge shrinkage)
  // and Y insets (vertical edge shrinkage) so every edge stays >= MIN_EDGE_MM.
  let scaleX = 1;
  let scaleY = 1;

  for (let i = 0; i < n; i += 1) {
    const prev = edgeInfos[(i - 1 + n) % n]!;
    const curr = edgeInfos[i]!;
    const next = edgeInfos[(i + 1) % n]!;

    // Edge i spans from prev's shifted coordinate to next's shifted coordinate
    const deltaSignedLen = curr.dir * (next.coordDelta - prev.coordDelta);
    const minLen = Math.min(MIN_EDGE_MM, curr.origLen * 0.25);

    if (deltaSignedLen < -GEOM_EPS) {
      const maxAllowedShrink = Math.max(0, curr.origLen - minLen);
      const factor = maxAllowedShrink / -deltaSignedLen;
      if (curr.isHorizontal) {
        scaleX = Math.min(scaleX, factor);
      } else {
        scaleY = Math.min(scaleY, factor);
      }
    }
  }

  scaleX = Math.max(0, Math.min(1, scaleX));
  scaleY = Math.max(0, Math.min(1, scaleY));

  const effLeft = left * scaleX;
  const effRight = right * scaleX;
  const effTop = top * scaleY;
  const effBottom = bottom * scaleY;

  // Compute each edge's shifted line coordinate (y for horizontal, x for vertical)
  const shiftedCoord: number[] = edgeInfos.map((info, i) => {
    const a = verts[i]!;
    if (info.isHorizontal) {
      return a.y + (info.dir > 0 ? effTop : -effBottom);
    }
    return a.x + (info.dir > 0 ? -effRight : effLeft);
  });

  // Each shifted vertex i is the intersection of edge (i - 1) and edge i
  const newVerts: Point2D[] = [];
  for (let i = 0; i < n; i += 1) {
    const prevIdx = (i - 1 + n) % n;
    const prevInfo = edgeInfos[prevIdx]!;
    const currInfo = edgeInfos[i]!;
    if (prevInfo.isHorizontal && !currInfo.isHorizontal) {
      newVerts.push({ x: shiftedCoord[i]!, y: shiftedCoord[prevIdx]! });
    } else if (!prevInfo.isHorizontal && currInfo.isHorizontal) {
      newVerts.push({ x: shiftedCoord[prevIdx]!, y: shiftedCoord[i]! });
    } else {
      newVerts.push({ ...verts[i]! });
    }
  }

  return { vertices: newVerts };
}

/**
 * Converts an orthogonal polygon into a closed ContourPath with circular arc
 * fillets applied independently to outer (convex) and inner (concave) corners.
 */
export function filletOrthogonalPolygon(
  poly: OrthogonalPolygon,
  outerRadiusMm: number,
  innerRadiusMm: number,
): ContourPath {
  const verts = poly.vertices;
  const n = verts.length;
  if (n < 3) return { segments: [] };

  const outerR = Math.max(0, outerRadiusMm);
  const innerR = Math.max(0, innerRadiusMm);

  interface CornerFillet {
    entry: Point2D;
    exit: Point2D;
    radius: number;
    center?: Point2D;
    startAngle?: number;
    endAngle?: number;
    anticlockwise?: boolean;
  }

  const corners: CornerFillet[] = [];

  for (let i = 0; i < n; i += 1) {
    const prev = verts[(i - 1 + n) % n]!;
    const curr = verts[i]!;
    const next = verts[(i + 1) % n]!;

    const inDx = curr.x - prev.x;
    const inDy = curr.y - prev.y;
    const inLen = Math.hypot(inDx, inDy);

    const outDx = next.x - curr.x;
    const outDy = next.y - curr.y;
    const outLen = Math.hypot(outDx, outDy);

    if (inLen <= GEOM_EPS || outLen <= GEOM_EPS) {
      corners.push({ entry: curr, exit: curr, radius: 0 });
      continue;
    }

    const uInX = inDx / inLen;
    const uInY = inDy / inLen;
    const uOutX = outDx / outLen;
    const uOutY = outDy / outLen;

    // In Y-down clockwise winding: cross > 0 is outer/convex, cross < 0 is inner/concave
    const cross = uInX * uOutY - uInY * uOutX;
    const isConvex = cross > 0;
    const requestedR = isConvex ? outerR : innerR;
    const r = Math.min(requestedR, inLen * 0.5, outLen * 0.5);

    if (r <= GEOM_EPS) {
      corners.push({ entry: curr, exit: curr, radius: 0 });
      continue;
    }

    const entry: Point2D = { x: curr.x - uInX * r, y: curr.y - uInY * r };
    const exit: Point2D = { x: curr.x + uOutX * r, y: curr.y + uOutY * r };
    const center: Point2D = {
      x: curr.x - uInX * r + uOutX * r,
      y: curr.y - uInY * r + uOutY * r,
    };
    const startAngle = Math.atan2(entry.y - center.y, entry.x - center.x);
    const endAngle = Math.atan2(exit.y - center.y, exit.x - center.x);

    corners.push({
      entry,
      exit,
      radius: r,
      center,
      startAngle,
      endAngle,
      anticlockwise: !isConvex,
    });
  }

  const segments: ContourSegment[] = [];
  for (let i = 0; i < n; i += 1) {
    const c = corners[i]!;
    const nextC = corners[(i + 1) % n]!;

    if (
      c.radius > GEOM_EPS &&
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

    if (Math.hypot(nextC.entry.x - c.exit.x, nextC.entry.y - c.exit.y) > GEOM_EPS) {
      segments.push({
        type: "line",
        from: c.exit,
        to: nextC.entry,
      });
    }
  }

  return { segments };
}

/**
 * Decomposes an orthogonal polygon into exact non-overlapping axis-aligned rectangles
 * (1 rect for rectangles/stepped bases, 2 rects for L-shapes like ISO/Big-Ass Enter).
 */
export function decomposeOrthogonalPolygonToRects(poly: OrthogonalPolygon): Rect2D[] {
  const verts = poly.vertices;
  if (verts.length < 4) return [];

  const ys = dedupeSorted(verts.map((v) => v.y));
  const rects: Rect2D[] = [];

  for (let j = 0; j < ys.length - 1; j += 1) {
    const y0 = ys[j]!;
    const y1 = ys[j + 1]!;
    if (y1 - y0 <= GEOM_EPS) continue;
    const midY = (y0 + y1) / 2;

    // Find all vertical edges crossing midY
    const crossings: number[] = [];
    for (let i = 0; i < verts.length; i += 1) {
      const a = verts[i]!;
      const b = verts[(i + 1) % verts.length]!;
      if (Math.abs(a.x - b.x) <= GEOM_EPS) {
        const minY = Math.min(a.y, b.y);
        const maxY = Math.max(a.y, b.y);
        if (midY > minY && midY < maxY) {
          crossings.push(a.x);
        }
      }
    }

    crossings.sort((a, b) => a - b);
    for (let k = 0; k + 1 < crossings.length; k += 2) {
      const minX = crossings[k]!;
      const maxX = crossings[k + 1]!;
      if (maxX - minX > GEOM_EPS) {
        rects.push({ minX, minY: y0, maxX, maxY: y1 });
      }
    }
  }

  return rects;
}

function applyFloatMatrix(
  m: { cos: number; sin: number; tx: number; ty: number },
  p: Point2D,
): Point2D {
  return {
    x: m.cos * p.x - m.sin * p.y + m.tx,
    y: m.sin * p.x + m.cos * p.y + m.ty,
  };
}

export function transformContour(
  contour: ContourPath,
  m: { cos: number; sin: number; tx: number; ty: number },
  rotationRad: number,
): ContourPath {
  return {
    segments: contour.segments.map((seg): ContourSegment => {
      if (seg.type === "line") {
        return {
          type: "line",
          from: applyFloatMatrix(m, seg.from),
          to: applyFloatMatrix(m, seg.to),
        };
      }
      return {
        type: "arc",
        center: applyFloatMatrix(m, seg.center),
        radius: seg.radius,
        startAngle: seg.startAngle + rotationRad,
        endAngle: seg.endAngle + rotationRad,
        anticlockwise: seg.anticlockwise,
        from: applyFloatMatrix(m, seg.from),
        to: applyFloatMatrix(m, seg.to),
      };
    }),
  };
}

export function rectToObb(
  rect: Rect2D,
  m: { cos: number; sin: number; tx: number; ty: number },
): OBB2D {
  const c0 = applyFloatMatrix(m, { x: rect.minX, y: rect.minY });
  const c1 = applyFloatMatrix(m, { x: rect.maxX, y: rect.minY });
  const c2 = applyFloatMatrix(m, { x: rect.maxX, y: rect.maxY });
  const c3 = applyFloatMatrix(m, { x: rect.minX, y: rect.maxY });

  const corners: [Point2D, Point2D, Point2D, Point2D] = [c0, c1, c2, c3];
  const center = applyFloatMatrix(m, {
    x: (rect.minX + rect.maxX) / 2,
    y: (rect.minY + rect.maxY) / 2,
  });

  return {
    corners,
    center,
    axisX: { x: m.cos, y: m.sin },
    axisY: { x: -m.sin, y: m.cos },
    halfWidth: (rect.maxX - rect.minX) / 2,
    halfHeight: (rect.maxY - rect.minY) / 2,
    aabb: computePointsAabb(corners),
  };
}

export function computePointsAabb(points: readonly Point2D[]): Rect2D {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function mergeAabbs(aabbs: readonly Rect2D[]): Rect2D | null {
  if (aabbs.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of aabbs) {
    if (r.minX < minX) minX = r.minX;
    if (r.minY < minY) minY = r.minY;
    if (r.maxX > maxX) maxX = r.maxX;
    if (r.maxY > maxY) maxY = r.maxY;
  }
  return { minX, minY, maxX, maxY };
}

function polygonsAabb(polys: readonly OrthogonalPolygon[]): Rect2D {
  const pts = polys.flatMap((p) => p.vertices);
  return computePointsAabb(pts);
}

function toFloatMatrix(t: RigidTransform2D): {
  cos: number;
  sin: number;
  tx: number;
  ty: number;
} {
  return {
    cos: t.cos.toNumber(),
    sin: t.sin.toNumber(),
    tx: t.tx.toNumber(),
    ty: t.ty.toNumber(),
  };
}

/**
 * Builds the complete Float64 render & collision geometry for a single key
 * derived from the authoritative decimal.js document.
 */
export function buildResolvedKeyGeometry(
  doc: KeyboardDocument,
  keyId: NodeId,
): ResolvedKeyGeometry {
  const node = doc.nodes[keyId];
  if (!node || node.type !== "key") {
    throw new Error(`Expected key node for id ${keyId}`);
  }
  const key = node as KeyNode;
  const attributes = resolveKeyAttributes(doc, keyId);
  const geom = attributes.gridGeometry.effective;

  const pitchX = D(geom.pitchX);
  const pitchY = D(geom.pitchY);
  const insetX = D(geom.insetX).toNumber();
  const insetY = D(geom.insetY).toNumber();
  const outerR = D(geom.outerCornerRadius).toNumber();
  const innerR = D(geom.innerCornerRadius).toNumber();

  const ktSide = D(attributes.keytop.sideInset.value).toNumber();
  const ktTop = D(attributes.keytop.topInset.value).toNumber();
  const ktBottom = D(attributes.keytop.bottomInset.value).toNumber();

  // Key-local mm rectangles (base upper-left at (0, 0))
  const baseW = D(key.width).times(pitchX).toNumber();
  const baseH = D(key.height).times(pitchY).toNumber();
  const baseLocalMm: Rect2D = { minX: 0, minY: 0, maxX: baseW, maxY: baseH };

  const unitRectsLocal: Rect2D[] = [baseLocalMm];
  let secondaryRectLocal: Rect2D | null = null;
  if (key.secondary) {
    const sx0 = D(key.secondary.offsetX).times(pitchX).toNumber();
    const sy0 = D(key.secondary.offsetY).times(pitchY).toNumber();
    const sw = D(key.secondary.width).times(pitchX).toNumber();
    const sh = D(key.secondary.height).times(pitchY).toNumber();
    secondaryRectLocal = { minX: sx0, minY: sy0, maxX: sx0 + sw, maxY: sy0 + sh };
    unitRectsLocal.push(secondaryRectLocal);
  }

  // 1. Boolean union of unit bounds first
  const unitPolysLocal = unionAxisAlignedRects(unitRectsLocal);

  // 2. Inset unioned unit bounds for outer keycap skirt + apply outer/inner fillets
  const keycapPolysLocal = unitPolysLocal.map((poly) =>
    insetOrthogonalPolygon(poly, {
      left: insetX,
      right: insetX,
      top: insetY,
      bottom: insetY,
    }),
  );

  // 3. Keytop contours:
  //    - If secondary is "keytop": inset from the unioned keycap polygon
  //    - If secondary is "stepped" (or absent): raised keytop is restricted to the base element only
  const keytopSourcePolysLocal =
    key.secondary?.mode === "keytop"
      ? keycapPolysLocal
      : unionAxisAlignedRects([baseLocalMm]).map((poly) =>
          insetOrthogonalPolygon(poly, {
            left: insetX,
            right: insetX,
            top: insetY,
            bottom: insetY,
          }),
        );

  const keytopPolysLocal = keytopSourcePolysLocal.map((poly) =>
    insetOrthogonalPolygon(poly, {
      left: ktSide,
      right: ktSide,
      top: ktTop,
      bottom: ktBottom,
    }),
  );

  // Separate keytop corner radius (default 1.5mm) for convex corners; inner fillet for concave
  const keytopOuterR = D(attributes.keytop.cornerRadius.value).toNumber();
  const keytopInnerR = innerR;

  const worldTransform = getKeyToWorldTransform(doc, keyId);
  const worldMatrix = toFloatMatrix(worldTransform);
  const worldRotationDeg = worldTransform.angleDeg.toNumber();
  const worldRotationRad = (worldRotationDeg * Math.PI) / 180;

  const unitContours = unitPolysLocal.map((p) =>
    transformContour(filletOrthogonalPolygon(p, 0, 0), worldMatrix, worldRotationRad),
  );
  const keycapContours = keycapPolysLocal.map((p) =>
    transformContour(filletOrthogonalPolygon(p, outerR, innerR), worldMatrix, worldRotationRad),
  );
  const keytopContours = keytopPolysLocal.map((p) =>
    transformContour(
      filletOrthogonalPolygon(p, keytopOuterR, keytopInnerR),
      worldMatrix,
      worldRotationRad,
    ),
  );

  // Exact convex OBB decomposition for unit bounds and inset keycap bounds
  const unitObbs = unitPolysLocal
    .flatMap(decomposeOrthogonalPolygonToRects)
    .map((r) => rectToObb(r, worldMatrix));

  const keycapObbs = keycapPolysLocal
    .flatMap(decomposeOrthogonalPolygonToRects)
    .map((r) => rectToObb(r, worldMatrix));

  const unitAabb = mergeAabbs(unitObbs.map((o) => o.aabb)) ?? {
    minX: 0,
    minY: 0,
    maxX: 0,
    maxY: 0,
  };
  const keycapAabb = mergeAabbs(keycapObbs.map((o) => o.aabb)) ?? unitAabb;

  const stemCenterMm = applyFloatMatrix(worldMatrix, { x: baseW / 2, y: baseH / 2 });

  return {
    keyId,
    parentId: key.parentId,
    stemCenterMm,
    worldRotationDeg,
    baseLocalMm,
    unitContours,
    keycapContours,
    keytopContours,
    keytopLocalBoundsMm: polygonsAabb(keytopPolysLocal),
    keycapLocalBoundsMm: polygonsAabb(keycapPolysLocal),
    worldMatrix,
    unitObbs,
    keycapObbs,
    unitAabb,
    keycapAabb,
    homing: key.homing,
    attributes,
  };
}

export interface ResolvedScene {
  keys: Record<NodeId, ResolvedKeyGeometry>;
  keyList: ResolvedKeyGeometry[];
  groups: Record<NodeId, ResolvedGroupBounds>;
}

/**
 * Resolves the entire document into derived Float64 render & collision geometry.
 */
export function buildResolvedScene(doc: KeyboardDocument): ResolvedScene {
  const keys: Record<NodeId, ResolvedKeyGeometry> = {};
  const keyList: ResolvedKeyGeometry[] = [];

  for (const node of Object.values(doc.nodes)) {
    if (node.type === "key") {
      const resolved = buildResolvedKeyGeometry(doc, node.id);
      keys[node.id] = resolved;
      keyList.push(resolved);
    }
  }

  const groups: Record<NodeId, ResolvedGroupBounds> = {};
  const computeGroup = (groupId: NodeId): Rect2D | null => {
    const node = doc.nodes[groupId];
    if (!node || node.type !== "group") return null;
    const grp = node as GroupNode;
    const childAabbs: Rect2D[] = [];

    for (const childId of grp.childIds) {
      const child = doc.nodes[childId];
      if (!child) continue;
      if (child.type === "key") {
        const k = keys[childId];
        if (k) childAabbs.push(k.unitAabb);
      } else {
        const subAabb = computeGroup(childId);
        if (subAabb) childAabbs.push(subAabb);
      }
    }

    const worldAabb = mergeAabbs(childAabbs);
    const worldTransform = getGroupToWorldTransform(doc, groupId);
    const geom = resolveGridGeometry(doc, groupId).effective;

    groups[groupId] = {
      groupId,
      parentId: grp.parentId,
      worldAabb,
      worldMatrix: toFloatMatrix(worldTransform),
      worldRotationDeg: worldTransform.angleDeg.toNumber(),
      pitchXMm: D(geom.pitchX).toNumber(),
      pitchYMm: D(geom.pitchY).toNumber(),
    };

    return worldAabb;
  };

  computeGroup(doc.rootGroupId);

  return { keys, keyList, groups };
}
