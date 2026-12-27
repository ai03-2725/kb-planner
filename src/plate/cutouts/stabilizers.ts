import { D, ZERO, type PrecDecimalValue } from "../../engine/decimal";
import { polygonCutout, rectCutout, rotatePolys, translatePolys } from "../primitives";
import type { CutoutGenerator, CutoutGeneratorContext, Poly2D } from "../types";
import { detectBigAssEnterLayout } from "./bigAssEnter";

/**
 * Standard Cherry MX stabilizer center-to-stem half-spacing in mm (symmetric).
 * Returns null for keys narrower than 2U.
 */
export function getMxStabilizerHalfSpacingMm(keySizeU: PrecDecimalValue): PrecDecimalValue | null {
  if (keySizeU.gte(8)) return D("66.675");
  if (keySizeU.gte(7)) return D("57.15");
  if (keySizeU.gte("6.25")) return D("50");
  if (keySizeU.gte(6)) return D("47.625");
  if (keySizeU.gte("4.5")) return D("35");
  if (keySizeU.gte("4.25")) return D("30");
  if (keySizeU.gte(3)) return D("19.05");
  if (keySizeU.gte(2)) return D("11.938");
  return null;
}

function getAlpsAekHalfSpacingMm(keySizeU: PrecDecimalValue): PrecDecimalValue | null {
  if (keySizeU.gte("6.5")) return D("45.3");
  if (keySizeU.gte("4.75")) return D("30"); // Placeholder
  if (keySizeU.gte(2)) return D("14");
  if (keySizeU.gte("1.75")) return D("12");
  return null;
}

function getAlpsAt101HalfSpacingMm(keySizeU: PrecDecimalValue): PrecDecimalValue | null {
  if (keySizeU.gte("6.5")) return D("45.3");
  if (keySizeU.gte("6.25")) return D("41.86");
  if (keySizeU.gte("2.75")) return D("20.5");
  if (keySizeU.gte(2)) return D("14");
  if (keySizeU.gte("1.75")) return D("12");
  return null;
}

/**
 * Helper for symmetric two-rectangle stabilizers (MX Basic, MX Tight Fit, Alps AEK/AT101).
 * Coordinates are Y-down mm: topMm < bottomMm, with south-facing wire toward +Y.
 */
function createSymmetricRectStabilizerGenerator(config: {
  widthMm: string;
  topMm: string;
  bottomMm: string;
  getHalfSpacingMm: (keySizeU: PrecDecimalValue) => PrecDecimalValue | null;
  supportMxBigAssEnter?: boolean;
}): CutoutGenerator {
  const heightMm = D(config.bottomMm).minus(D(config.topMm));
  const centerYMm = D(config.topMm).plus(D(config.bottomMm)).div(2);

  return {
    generate(ctx: CutoutGeneratorContext): Poly2D[] {
      const stabRelRot = ctx.stabilizerRotationDeg ?? ZERO;
      const bae = config.supportMxBigAssEnter ? detectBigAssEnterLayout(ctx) : null;

      if (bae) {
        const halfSpacing = config.getHalfSpacingMm(bae.bottomWidthU);
        if (!halfSpacing) return [];
        let polys: Poly2D[] = [
          rectCutout(config.widthMm, heightMm, halfSpacing.neg(), centerYMm),
          rectCutout(config.widthMm, heightMm, halfSpacing, centerYMm),
        ];
        if (!stabRelRot.isZero()) {
          polys = rotatePolys(polys, stabRelRot);
        }
        return translatePolys(
          polys,
          bae.bottomSwitchOffsetU.x.times(ctx.pitchXMm),
          bae.bottomSwitchOffsetU.y.times(ctx.pitchYMm),
        );
      }

      const halfSpacing = config.getHalfSpacingMm(ctx.effectiveWidthU);
      if (!halfSpacing) return [];

      let polys: Poly2D[] = [
        rectCutout(config.widthMm, heightMm, halfSpacing.neg(), centerYMm),
        rectCutout(config.widthMm, heightMm, halfSpacing, centerYMm),
      ];
      if (ctx.autoOriented) {
        polys = rotatePolys(polys, 90);
      }
      if (!stabRelRot.isZero()) {
        polys = rotatePolys(polys, stabRelRot);
      }
      return polys;
    },
  };
}

/** Null stabilizer generator ("none"). */
export const stabilizerNoneGenerator: CutoutGenerator = {
  generate(): Poly2D[] {
    return [];
  },
};

/**
 * Cherry MX Basic stabilizer cutouts (7.0 × 15.0 mm rects, y ∈ [-6.0, +9.0] in Y-down).
 * Ported from ai03 Plate Generator (`StabilizerMXBasic.js`).
 */
export const stabilizerMxBasicGenerator: CutoutGenerator =
  createSymmetricRectStabilizerGenerator({
    widthMm: "7",
    topMm: "-6",
    bottomMm: "9",
    getHalfSpacingMm: getMxStabilizerHalfSpacingMm,
    supportMxBigAssEnter: true,
  });

/**
 * Cherry MX Tight Fit stabilizer cutouts (6.75 × 14.0 mm rects, y ∈ [-6.0, +8.0] in Y-down).
 * Ported from ai03 Plate Generator (`StabilizerMXSmall.js`).
 */
export const stabilizerMxSmallGenerator: CutoutGenerator =
  createSymmetricRectStabilizerGenerator({
    widthMm: "6.75",
    topMm: "-6",
    bottomMm: "8",
    getHalfSpacingMm: getMxStabilizerHalfSpacingMm,
    supportMxBigAssEnter: true,
  });

/**
 * Cherry MX Spec stabilizer cutout assembled as a single closed dumbbell polygon
 * joining the left housing, horizontal wire channel, and right housing.
 * All coordinates converted from Y-up (`StabilizerMXSpec.js`) to Y-down (`y_down = -y_up`).
 */
export const stabilizerMxSpecGenerator: CutoutGenerator = {
  generate(ctx: CutoutGeneratorContext): Poly2D[] {
    const stabRelRot = ctx.stabilizerRotationDeg ?? ZERO;
    const bae = detectBigAssEnterLayout(ctx);
    const spanU = bae ? bae.bottomWidthU : ctx.effectiveWidthU;
    const s = getMxStabilizerHalfSpacingMm(spanU);
    if (!s) return [];

    // Horizontal wire bar Y bounds in Y-down mm
    const isLongBar = spanU.gte(3);
    const barTop = isLongBar ? D("-2.3") : D("-4.8768");
    const barBottom = isLongBar ? D("2.3") : D("5.8166");

    const negS = s.neg();
    const xOuter = D("3.3274");
    const xTab = D("4.191");
    const xNotch = D("1.524");

    const yTop = D("-5.6896");
    const ySideTop = D("-2.286");
    const ySideBot = D("0.508");
    const yBot = D("6.604");
    const yNotchBot = D("7.7724");

    // Trace clockwise around the full closed dumbbell in Y-down coordinates:
    // Left top -> wire channel top -> right housing clockwise -> wire channel bottom -> left housing clockwise
    const poly = polygonCutout([
      // Left housing top edge
      [negS.minus(xOuter), yTop],
      [negS.plus(xOuter), yTop],
      [negS.plus(xOuter), barTop],
      // Across wire channel top to right housing
      [s.minus(xOuter), barTop],
      [s.minus(xOuter), yTop],
      // Right housing clockwise
      [s.plus(xOuter), yTop],
      [s.plus(xOuter), ySideTop],
      [s.plus(xTab), ySideTop],
      [s.plus(xTab), ySideBot],
      [s.plus(xOuter), ySideBot],
      [s.plus(xOuter), yBot],
      [s.plus(xNotch), yBot],
      [s.plus(xNotch), yNotchBot],
      [s.minus(xNotch), yNotchBot],
      [s.minus(xNotch), yBot],
      [s.minus(xOuter), yBot],
      [s.minus(xOuter), barBottom],
      // Across wire channel bottom to left housing
      [negS.plus(xOuter), barBottom],
      [negS.plus(xOuter), yBot],
      // Left housing bottom & outer side clockwise back to start
      [negS.plus(xNotch), yBot],
      [negS.plus(xNotch), yNotchBot],
      [negS.minus(xNotch), yNotchBot],
      [negS.minus(xNotch), yBot],
      [negS.minus(xOuter), yBot],
      [negS.minus(xOuter), ySideBot],
      [negS.minus(xTab), ySideBot],
      [negS.minus(xTab), ySideTop],
      [negS.minus(xOuter), ySideTop],
    ]);

    let polys: Poly2D[] = [poly];
    if (bae) {
      if (!stabRelRot.isZero()) {
        polys = rotatePolys(polys, stabRelRot);
      }
      return translatePolys(
        polys,
        bae.bottomSwitchOffsetU.x.times(ctx.pitchXMm),
        bae.bottomSwitchOffsetU.y.times(ctx.pitchYMm),
      );
    }
    if (ctx.autoOriented) {
      polys = rotatePolys(polys, 90);
    }
    if (!stabRelRot.isZero()) {
      polys = rotatePolys(polys, stabRelRot);
    }
    return polys;
  },
};

/**
 * Costar stabilizer cutouts (width 3.3, y ∈ [-6.45, +7.75] in Y-down).
 */
export const costarGenerator: CutoutGenerator =
  createSymmetricRectStabilizerGenerator({
    widthMm: "3.30",
    topMm: "-6.45",
    bottomMm: "7.75",
    getHalfSpacingMm: getMxStabilizerHalfSpacingMm,
    supportMxBigAssEnter: true,
  });

/**
 * Alps AEK stabilizer cutouts (2.67 × 5.21 mm rects, y ∈ [+3.875, +9.085] in Y-down).
 * Ported from ai03 Plate Generator (`StabilizerAlpsAEK.js`).
 */
export const stabilizerAlpsAekGenerator: CutoutGenerator =
  createSymmetricRectStabilizerGenerator({
    widthMm: "2.67",
    topMm: "3.875",
    bottomMm: "9.085",
    getHalfSpacingMm: getAlpsAekHalfSpacingMm,
  });

/**
 * Alps AT101 stabilizer cutouts (2.67 × 5.21 mm rects, y ∈ [+3.875, +9.085] in Y-down).
 * Ported from ai03 Plate Generator (`StabilizerAlpsAT101.js`).
 */
export const stabilizerAlpsAt101Generator: CutoutGenerator =
  createSymmetricRectStabilizerGenerator({
    widthMm: "2.67",
    topMm: "3.875",
    bottomMm: "9.085",
    getHalfSpacingMm: getAlpsAt101HalfSpacingMm,
  });
