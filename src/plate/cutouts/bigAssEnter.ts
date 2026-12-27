import { D, type PrecDecimalValue } from "../../engine/decimal";
import type { SecondaryElement } from "../../model/schema";

export interface BigAssEnterLayoutU {
  /** Center of the 1.5×2U right vertical column relative to key base center, in U. */
  columnCenterOffsetU: { x: PrecDecimalValue; y: PrecDecimalValue };
  /** Top 1.5U pipe switch center offset from key base center, in U. */
  topSwitchOffsetU: { x: PrecDecimalValue; y: PrecDecimalValue };
  /** Bottom 2.25U enter switch & stabilizer center offset from key base center, in U. */
  bottomSwitchOffsetU: { x: PrecDecimalValue; y: PrecDecimalValue };
  /** Effective horizontal key width of the bottom segment for stabilizer sizing (2.25U). */
  bottomWidthU: PrecDecimalValue;
}

/**
 * Detects whether a key's base + secondary geometry matches a Big-Ass Enter shape
 * (equivalent to a 1.5U top-right pipe key stacked above a 2.25U bottom enter key).
 *
 * Supports both canonical representations:
 * 1. Preset / KLE standard: base 1.5×2U with keytop secondary 2.25×1U at (-0.75, +1).
 * 2. Bottom-base variant: base 2.25×1U with keytop secondary 1.5×1U (or 1.5×2U) at (+0.75, -1).
 */
export function detectBigAssEnterLayout(shape: {
  widthU: PrecDecimalValue;
  heightU: PrecDecimalValue;
  secondary?: SecondaryElement;
}): BigAssEnterLayoutU | null {
  const sec = shape.secondary;
  if (!sec || sec.mode !== "keytop") return null;

  const sw = D(sec.width);
  const sh = D(sec.height);
  const ox = D(sec.offsetX);
  const oy = D(sec.offsetY);

  // Form 1: base 1.5 × 2, secondary 2.25 × 1 at (-0.75, 1)
  if (
    shape.widthU.equals("1.5") &&
    shape.heightU.equals(2) &&
    sw.equals("2.25") &&
    sh.equals(1) &&
    ox.equals("-0.75") &&
    oy.equals(1)
  ) {
    return {
      columnCenterOffsetU: { x: D(0), y: D(0) },
      topSwitchOffsetU: { x: D(0), y: D("-0.5") },
      bottomSwitchOffsetU: { x: D("-0.375"), y: D("0.5") },
      bottomWidthU: D("2.25"),
    };
  }

  // Form 2: base 2.25 × 1, secondary 1.5 × 1 (or 1.5 × 2) at (+0.75, -1)
  if (
    shape.widthU.equals("2.25") &&
    shape.heightU.equals(1) &&
    sw.equals("1.5") &&
    (sh.equals(1) || sh.equals(2)) &&
    ox.equals("0.75") &&
    oy.equals("-1")
  ) {
    return {
      columnCenterOffsetU: { x: D("0.375"), y: D("-0.5") },
      topSwitchOffsetU: { x: D("0.375"), y: D(-1) },
      bottomSwitchOffsetU: { x: D(0), y: D(0) },
      bottomWidthU: D("2.25"),
    };
  }

  return null;
}
