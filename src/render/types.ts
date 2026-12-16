import type { HomingType, NodeId } from "../model/schema";
import type { ResolvedKeyAttributes } from "../model/resolve";

export interface Point2D {
  x: number;
  y: number;
}

export interface Rect2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface LineSegment {
  type: "line";
  from: Point2D;
  to: Point2D;
}

export interface ArcSegment {
  type: "arc";
  center: Point2D;
  radius: number;
  /** Angles in radians (Y-down screen coordinates, clockwise positive). */
  startAngle: number;
  endAngle: number;
  /** True for concave/inner corner arcs, false for convex/outer corner arcs. */
  anticlockwise: boolean;
  from: Point2D;
  to: Point2D;
}

export type ContourSegment = LineSegment | ArcSegment;

/** Closed contour made of connected lines and circular arcs. */
export interface ContourPath {
  segments: ContourSegment[];
}

/** Oriented bounding box represented by its 4 world-space vertices in clockwise (Y-down) order. */
export interface OBB2D {
  corners: [Point2D, Point2D, Point2D, Point2D];
  center: Point2D;
  /** Unit axes along width (axisX) and height (axisY) */
  axisX: Point2D;
  axisY: Point2D;
  halfWidth: number;
  halfHeight: number;
  aabb: Rect2D;
}

export interface ResolvedKeyGeometry {
  keyId: NodeId;
  parentId: NodeId;
  /** Exact world-space switch/stem center in mm (also key rotation pivot). */
  stemCenterMm: Point2D;
  /** Cumulative world rotation in degrees clockwise. */
  worldRotationDeg: number;
  /** Base element rectangle in local mm before world transform (useful for legend layout). */
  baseLocalMm: Rect2D;
  /** Unioned unit bounds contours in world mm (sharp corners). */
  unitContours: ContourPath[];
  /** Inset + outer/inner filleted keycap outer skirt contours in world mm. */
  keycapContours: ContourPath[];
  /** Raised keytop surface contours in world mm (base-only for stepped keys). */
  keytopContours: ContourPath[];
  /** Keytop local bounding box in key-local mm (for legend/homing layout). */
  keytopLocalBoundsMm: Rect2D;
  /** Keycap local bounding box in key-local mm (for front legend placement). */
  keycapLocalBoundsMm: Rect2D;
  /** World-space transform matrix components (float64) from key-local mm to world mm. */
  worldMatrix: {
    cos: number;
    sin: number;
    tx: number;
    ty: number;
  };
  /** Convex OBBs for unit-bounds collision & hit testing. */
  unitObbs: OBB2D[];
  /** Convex OBBs for keycap clearance & collision checks. */
  keycapObbs: OBB2D[];
  /** World-space AABB enclosing all unit bounds. */
  unitAabb: Rect2D;
  /** World-space AABB enclosing all keycap bounds. */
  keycapAabb: Rect2D;
  /** Per-key homing indicator type. */
  homing: HomingType;
  /** Resolved inheritable attributes (colors, legends, shading, homing, opacity, flags). */
  attributes: ResolvedKeyAttributes;
}

export interface ResolvedGroupBounds {
  groupId: NodeId;
  parentId: NodeId | null;
  /** World-space AABB of all descendant keys (null if group has no keys). */
  worldAabb: Rect2D | null;
  /** Group's local-to-world transform (float64) for grid rendering & isolation frame. */
  worldMatrix: {
    cos: number;
    sin: number;
    tx: number;
    ty: number;
  };
  worldRotationDeg: number;
  pitchXMm: number;
  pitchYMm: number;
}
