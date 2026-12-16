import DecimalBase from "decimal.js";
import type { DecimalStr } from "../model/schema";

/**
 * Isolated Decimal constructor configured with 30 significant digits and
 * round-half-even so chained rotations, inversions, and cross-pitch
 * conversions maintain authoritative precision without global side effects.
 */
export const PrecDecimal = DecimalBase.clone({
  precision: 30,
  rounding: DecimalBase.ROUND_HALF_EVEN,
  toExpNeg: -20,
  toExpPos: 25,
});

export type PrecDecimalValue = InstanceType<typeof PrecDecimal>;

export const ZERO = new PrecDecimal(0);
export const ONE = new PrecDecimal(1);
export const TWO = new PrecDecimal(2);
export const HALF = new PrecDecimal("0.5");
export const DEG_90 = new PrecDecimal(90);
export const DEG_180 = new PrecDecimal(180);
export const DEG_270 = new PrecDecimal(270);
export const DEG_360 = new PrecDecimal(360);

const PI = PrecDecimal.acos(-1);
const DEG_TO_RAD = PI.div(DEG_180);
const ZERO_SNAP_EPS = new PrecDecimal("1e-24");

export function D(value: DecimalStr | number | PrecDecimalValue): PrecDecimalValue {
  if (value instanceof PrecDecimal) return value;
  return new PrecDecimal(value);
}

/**
 * Converts a Decimal to a clean full-precision base-10 string, eliminating "-0"
 * and snapping sub-1e-24 floating/trig residue to exact "0".
 */
export function toDecimalStr(value: PrecDecimalValue): DecimalStr {
  const cleaned = value.abs().lte(ZERO_SNAP_EPS) ? ZERO : value;
  if (cleaned.isZero()) return "0";
  return cleaned.toString();
}

export function isValidDecimalStr(value: unknown): value is DecimalStr {
  if (typeof value !== "string" || value.trim() === "") return false;
  try {
    const parsed = new PrecDecimal(value);
    return parsed.isFinite();
  } catch {
    return false;
  }
}

export function clampDecimal(
  value: PrecDecimalValue,
  min: PrecDecimalValue,
  max: PrecDecimalValue,
): PrecDecimalValue {
  if (value.lt(min)) return min;
  if (value.gt(max)) return max;
  return value;
}

export function minDecimal(a: PrecDecimalValue, b: PrecDecimalValue): PrecDecimalValue {
  return a.lte(b) ? a : b;
}

export function maxDecimal(a: PrecDecimalValue, b: PrecDecimalValue): PrecDecimalValue {
  return a.gte(b) ? a : b;
}

/**
 * Normalizes an angle in degrees to (-180, 180].
 */
export function normalizeAngleDeg(deg: PrecDecimalValue): PrecDecimalValue {
  let mod = deg.mod(DEG_360);
  if (mod.lte(DEG_180.neg())) {
    mod = mod.plus(DEG_360);
  } else if (mod.gt(DEG_180)) {
    mod = mod.minus(DEG_360);
  }
  return mod.abs().lte(ZERO_SNAP_EPS) ? ZERO : mod;
}

/**
 * Exact sine/cosine in degrees with exact cardinal angles (0, ±90, ±180, ±270)
 * so 90-degree rotations never introduce 1e-30 trig dust.
 */
export function degSinCos(deg: PrecDecimalValue): {
  sin: PrecDecimalValue;
  cos: PrecDecimalValue;
} {
  let mod = deg.mod(DEG_360);
  if (mod.isNegative()) mod = mod.plus(DEG_360);
  if (mod.abs().lte(ZERO_SNAP_EPS) || mod.minus(DEG_360).abs().lte(ZERO_SNAP_EPS)) {
    return { sin: ZERO, cos: ONE };
  }
  if (mod.minus(DEG_90).abs().lte(ZERO_SNAP_EPS)) {
    return { sin: ONE, cos: ZERO };
  }
  if (mod.minus(DEG_180).abs().lte(ZERO_SNAP_EPS)) {
    return { sin: ZERO, cos: ONE.neg() };
  }
  if (mod.minus(DEG_270).abs().lte(ZERO_SNAP_EPS)) {
    return { sin: ONE.neg(), cos: ZERO };
  }
  const rad = mod.times(DEG_TO_RAD);
  return {
    sin: PrecDecimal.sin(rad),
    cos: PrecDecimal.cos(rad),
  };
}

/**
 * Formats a DecimalStr for compact UI display while preserving full precision
 * in the underlying model.
 */
export function formatDecimalForDisplay(value: DecimalStr, maxDecimals = 4): string {
  const d = D(value);
  if (d.isZero()) return "0";
  const rounded = d.toDecimalPlaces(maxDecimals);
  return rounded.toString();
}
