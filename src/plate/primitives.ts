import { D, degSinCos, HALF, normalizeAngleDeg, type PrecDecimalValue } from "../engine/decimal";
import type { DecimalStr } from "../model/schema";
import type { CutoutGenerator, CutoutGeneratorContext, Poly2D } from "./types";

export type DecimalInput = DecimalStr | number | PrecDecimalValue;

function toDec(val: DecimalInput): PrecDecimalValue {
  return typeof val === "string" || typeof val === "number" ? D(val) : val;
}

/**
 * Signed area of a polygon in Y-down screen coordinates.
 * Positive => clockwise (outer boundary / cutout hole in Y-down).
 * Negative => counter-clockwise (nested island).
 */
export function polygonSignedAreaYDown(poly: readonly { x: number; y: number }[]): number {
  const n = poly.length;
  if (n < 3) return 0;
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum * 0.5;
}

/**
 * Ensures a polygon is wound clockwise in Y-down coordinates (signed area > 0).
 */
export function ensureClockwiseYDown(poly: Poly2D): Poly2D {
  return polygonSignedAreaYDown(poly) < 0 ? [...poly].reverse() : [...poly];
}

/**
 * Creates a closed rectangular cutout polygon in Y-down mm centered at `(offsetX, offsetY)`.
 * Clockwise winding: top-left -> top-right -> bottom-right -> bottom-left.
 */
export function rectCutout(
  widthMm: DecimalInput,
  heightMm: DecimalInput,
  offsetXMm: DecimalInput = 0,
  offsetYMm: DecimalInput = 0,
): Poly2D {
  const hw = toDec(widthMm).times(HALF);
  const hh = toDec(heightMm).times(HALF);
  const ox = toDec(offsetXMm);
  const oy = toDec(offsetYMm);

  const minX = ox.minus(hw).toNumber();
  const maxX = ox.plus(hw).toNumber();
  const minY = oy.minus(hh).toNumber();
  const maxY = oy.plus(hh).toNumber();

  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
}

/**
 * Creates a closed polygon cutout from human-readable `[x, y]` Y-down mm coordinates,
 * automatically normalizing winding to clockwise in Y-down.
 */
export function polygonCutout(
  points: readonly (readonly [DecimalInput, DecimalInput])[],
): Poly2D {
  const raw: Poly2D = points.map(([x, y]) => ({
    x: toDec(x).toNumber(),
    y: toDec(y).toNumber(),
  }));
  return ensureClockwiseYDown(raw);
}

/**
 * Samples a circular arc in Y-down mm into `segments + 1` points (inclusive of both endpoints).
 * Works cleanly with `polygonCutout`, Clipper2 boolean/kerf operations, and automatic
 * circular-arc reconstruction in `filletCutoutPolygon`.
 */
export function sampleArcPoints(
  centerXMm: number,
  centerYMm: number,
  radiusMm: number,
  startAngleRad: number,
  endAngleRad: number,
  anticlockwise = false,
  segments = 16,
): Array<[number, number]> {
  const tau = Math.PI * 2;
  let delta = endAngleRad - startAngleRad;
  if (anticlockwise) {
    while (delta >= 0) delta -= tau;
  } else {
    while (delta <= 0) delta += tau;
  }
  const count = Math.max(2, Math.round(segments));
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= count; i += 1) {
    const a = startAngleRad + (delta * i) / count;
    pts.push([centerXMm + Math.cos(a) * radiusMm, centerYMm + Math.sin(a) * radiusMm]);
  }
  return pts;
}

export function translatePoly(poly: Poly2D, dxMm: DecimalInput, dyMm: DecimalInput): Poly2D {
  const dx = toDec(dxMm).toNumber();
  const dy = toDec(dyMm).toNumber();
  return poly.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

export function translatePolys(polys: Poly2D[], dxMm: DecimalInput, dyMm: DecimalInput): Poly2D[] {
  return polys.map((p) => translatePoly(p, dxMm, dyMm));
}

/**
 * Rotates a polygon around `(0, 0)` by `angleDegCw` degrees clockwise in Y-down coordinates.
 */
export function rotatePoly(poly: Poly2D, angleDegCw: DecimalInput): Poly2D {
  const norm = normalizeAngleDeg(toDec(angleDegCw));
  if (norm.isZero()) return poly.map((p) => ({ ...p }));
  const { sin, cos } = degSinCos(norm);
  const c = cos.toNumber();
  const s = sin.toNumber();
  return poly.map((p) => ({
    x: c * p.x - s * p.y,
    y: s * p.x + c * p.y,
  }));
}

export function rotatePolys(polys: Poly2D[], angleDegCw: DecimalInput): Poly2D[] {
  return polys.map((p) => rotatePoly(p, angleDegCw));
}

/**
 * Mirrors a polygon horizontally across X = 0 while preserving clockwise Y-down winding.
 */
export function mirrorPolyX(poly: Poly2D): Poly2D {
  return ensureClockwiseYDown(poly.map((p) => ({ x: -p.x, y: p.y })));
}

export function mirrorPolysX(polys: Poly2D[]): Poly2D[] {
  return polys.map(mirrorPolyX);
}

/**
 * Mirrors a polygon vertically across Y = 0 while preserving clockwise Y-down winding.
 */
export function mirrorPolyY(poly: Poly2D): Poly2D {
  return ensureClockwiseYDown(poly.map((p) => ({ x: p.x, y: -p.y })));
}

export function mirrorPolysY(polys: Poly2D[]): Poly2D[] {
  return polys.map(mirrorPolyY);
}

export interface RectSwitchGeneratorConfig {
  widthMm: DecimalInput;
  heightMm: DecimalInput;
  offsetXMm?: DecimalInput;
  offsetYMm?: DecimalInput;
  /**
   * Optional quirk hook allowing per-key quirks to adjust dimensions or stem offset
   * before auto-orient rotation is applied.
   */
  applyQuirks?: (ctx: CutoutGeneratorContext) => {
    widthMm?: DecimalInput;
    heightMm?: DecimalInput;
    offsetXMm?: DecimalInput;
    offsetYMm?: DecimalInput;
  } | void;
}

/**
 * Reusable declarative factory for rectangular switch cutouts.
 * Automatically handles `ctx.autoOriented` (+90° CW rotation).
 */
export function createRectSwitchGenerator(config: RectSwitchGeneratorConfig): CutoutGenerator {
  return {
    generate(ctx: CutoutGeneratorContext): Poly2D[] {
      const quirkPatch = config.applyQuirks?.(ctx);
      const w = quirkPatch?.widthMm ?? config.widthMm;
      const h = quirkPatch?.heightMm ?? config.heightMm;
      const ox = quirkPatch?.offsetXMm ?? config.offsetXMm ?? 0;
      const oy = quirkPatch?.offsetYMm ?? config.offsetYMm ?? 0;

      const swRot = ctx.switchRotationDeg;
      let polys: Poly2D[] = [rectCutout(w, h, 0, 0)];
      if (swRot && !swRot.isZero()) {
        polys = rotatePolys(polys, swRot);
      }
      if (!toDec(ox).isZero() || !toDec(oy).isZero()) {
        polys = translatePolys(polys, ox, oy);
      }
      if (ctx.autoOriented) {
        polys = rotatePolys(polys, 90);
      }
      return polys;
    },
  };
}
