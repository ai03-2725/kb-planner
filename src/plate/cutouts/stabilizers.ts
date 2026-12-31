import { D, ZERO, type PrecDecimalValue } from "../../engine/decimal";
import {
  polygonCutout,
  rectCutout,
  rotatePolys,
  sampleArcPoints,
  translatePolys,
} from "../primitives";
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

export function getChocV1HalfSpacingMm(keySizeU: PrecDecimalValue): PrecDecimalValue | null {
  if (keySizeU.gte("6.25")) return D("38");
  if (keySizeU.gte(2)) return D("12");
  return null;
}

/**
 * Builds one Kailh Choc V1 (CPG13500) side stabilizer cutout centered horizontally at
 * `centerX` in Y-down mm:
 * - Narrow top neck: 3.6 × 4.65 mm (`y ∈ [-8.45, -3.8]`)
 * - Wider lower body: 6.3 × 6.85 mm (`y ∈ [-3.8, +3.05]`)
 */
function buildChocV1SideCutout(centerX: PrecDecimalValue): Poly2D {
  const neckLeft = centerX.minus("1.8");
  const neckRight = centerX.plus("1.8");
  const bodyLeft = centerX.minus("3.15");
  const bodyRight = centerX.plus("3.15");
  return polygonCutout([
    [neckLeft, "-8.45"],
    [neckRight, "-8.45"],
    [neckRight, "-3.8"],
    [bodyRight, "-3.8"],
    [bodyRight, "3.05"],
    [bodyLeft, "3.05"],
    [bodyLeft, "-3.8"],
    [neckLeft, "-3.8"],
  ]);
}

/**
 * Kailh Choc V1 (CPG13500) stabilizer cutouts:
 * - 2U..<6.25U: 24 mm center-to-center (`±12 mm`)
 * - >=6.25U: 76 mm center-to-center (`±38 mm`)
 *
 * Cutout dimensions derived from `keebio/Keebio-Parts.pretty`
 * (https://github.com/keebio/Keebio-Parts.pretty) — Copyright (c) 2018 Keebio, MIT License.
 */
export const stabilizerChocV1Generator: CutoutGenerator = {
  generate(ctx: CutoutGeneratorContext): Poly2D[] {
    const halfSpacing = getChocV1HalfSpacingMm(ctx.effectiveWidthU);
    if (!halfSpacing) return [];

    let polys: Poly2D[] = [
      buildChocV1SideCutout(halfSpacing.neg()),
      buildChocV1SideCutout(halfSpacing),
    ];
    if (ctx.autoOriented) {
      polys = rotatePolys(polys, 90);
    }
    const stabRelRot = ctx.stabilizerRotationDeg ?? ZERO;
    if (!stabRelRot.isZero()) {
      polys = rotatePolys(polys, stabRelRot);
    }
    return polys;
  },
};

export const CHOC_V2_PCB_STAB_HALF_SPACING_MM = "11.90435" as const;

export function getChocV2PcbHalfSpacingMm(keySizeU: PrecDecimalValue): PrecDecimalValue | null {
  if (keySizeU.lt(2) || keySizeU.gte(3)) return null;
  return D(CHOC_V2_PCB_STAB_HALF_SPACING_MM);
}

/**
 * Kailh Choc V2 (CPG135301) PCB-Mounted stabilizer cutout (2U spec only: `2U <= size < 3U`).
 * Single closed U-shaped cutout with semicircular pill ends facing upward (-Y in Y-down):
 * - Left & right pill arcs: centers `(±11.90435, -6.41875)`, radius `3.03125 mm` (apex `y = -9.45 mm`)
 * - Outer legs: `x ∈ [±8.8731, ±14.9356]`, bottom at `y = +10.85 mm`
 * - Center connecting bar: `x ∈ [-8.8731, +8.8731]`, `y ∈ [+4.74375, +9.85]`
 *
 * Cutout dimensions derived from `Salicylic-acid3/KiCAD_FootPrint`
 * (https://github.com/Salicylic-acid3/KiCAD_FootPrint) — Copyright 2020 Salicylic_acid3, MIT License.
 */
export const stabilizerChocV2PcbMountGenerator: CutoutGenerator = {
  generate(ctx: CutoutGeneratorContext): Poly2D[] {
    if (ctx.effectiveWidthU.lt(2) || ctx.effectiveWidthU.gte(3)) {
      return [];
    }

    const halfSpacing = 11.90435;
    const pillRadius = 3.03125;
    const arcCenterY = -6.41875;
    const innerX = 8.8731; // 11.90435 - 3.03125
    const outerX = 14.9356; // 11.90435 + 3.03125

    const leftPillArc = sampleArcPoints(
      -halfSpacing,
      arcCenterY,
      pillRadius,
      Math.PI,
      Math.PI * 2,
      false,
      24,
    );
    const rightPillArc = sampleArcPoints(
      halfSpacing,
      arcCenterY,
      pillRadius,
      Math.PI,
      Math.PI * 2,
      false,
      24,
    );

    const poly = polygonCutout([
      ...leftPillArc,
      [-innerX, 4.74375],
      [innerX, 4.74375],
      ...rightPillArc,
      [outerX, 10.85],
      [innerX, 10.85],
      [innerX, 9.85],
      [-innerX, 9.85],
      [-innerX, 10.85],
      [-outerX, 10.85],
    ]);

    let polys: Poly2D[] = [poly];
    if (ctx.autoOriented) {
      polys = rotatePolys(polys, 90);
    }
    const stabRelRot = ctx.stabilizerRotationDeg ?? ZERO;
    if (!stabRelRot.isZero()) {
      polys = rotatePolys(polys, stabRelRot);
    }
    return polys;
  },
};

export function getChocV2PlateVariantAHalfSpacingMm(
  keySizeU: PrecDecimalValue,
): PrecDecimalValue | null {
  if (keySizeU.gte("6.25")) return D("50");
  if (keySizeU.gte(2)) return D("11.9025");
  return null;
}

/**
 * Kailh Choc V2 (CPG135301) Plate Mount stabilizer — Variant A.
 * Single closed 16-vertex polygon (Y-down mm, wire channel along south/+Y edge):
 * - 2U..<6.25U: 23.805 mm center-to-center (`±11.9025 mm`, outer `x ∈ [-14.93375, +14.93375]`)
 * - >=6.25U: 100 mm center-to-center (`±50.0 mm`, outer `x ∈ [-53.03125, +53.03125]`)
 * - Outer housings: `width = 6.0625 mm` (`s ± 3.03125`), `y ∈ [-4.15, +9.90]`
 * - Horizontal wire channel: `y ∈ [+7.14375, +8.90]`
 * - Center bridge (`x ∈ [-7.0, +7.0]`, `y ∈ [0, +7.14375]`) merges cleanly into the 14×14 switch cutout.
 */
export const stabilizerChocV2PlateVariantAGenerator: CutoutGenerator = {
  generate(ctx: CutoutGeneratorContext): Poly2D[] {
    const s = getChocV2PlateVariantAHalfSpacingMm(ctx.effectiveWidthU);
    if (!s) return [];

    const negS = s.neg();
    const xHalf = D("3.03125");
    const xBridge = D("7");

    const yTop = D("-4.15");
    const yBridgeTop = ZERO;
    const barTop = D("7.14375");
    const barBottom = D("8.9");
    const yBot = D("9.9");

    const poly = polygonCutout([
      // Center bridge top -> right wire bar -> right housing
      [xBridge.neg(), yBridgeTop],
      [xBridge, yBridgeTop],
      [xBridge, barTop],
      [s.minus(xHalf), barTop],
      [s.minus(xHalf), yTop],
      [s.plus(xHalf), yTop],
      [s.plus(xHalf), yBot],
      [s.minus(xHalf), yBot],
      [s.minus(xHalf), barBottom],
      // Bottom wire bar -> left housing -> left wire bar back to bridge
      [negS.plus(xHalf), barBottom],
      [negS.plus(xHalf), yBot],
      [negS.minus(xHalf), yBot],
      [negS.minus(xHalf), yTop],
      [negS.plus(xHalf), yTop],
      [negS.plus(xHalf), barTop],
      [xBridge.neg(), barTop],
    ]);

    let polys: Poly2D[] = [poly];
    if (ctx.autoOriented) {
      polys = rotatePolys(polys, 90);
    }
    const stabRelRot = ctx.stabilizerRotationDeg ?? ZERO;
    if (!stabRelRot.isZero()) {
      polys = rotatePolys(polys, stabRelRot);
    }
    return polys;
  },
};

export function getChocV2PlateVariantBHalfSpacingMm(
  keySizeU: PrecDecimalValue,
): PrecDecimalValue | null {
  if (keySizeU.gte("6.25")) return D("50");
  if (keySizeU.gte(2)) return D("12");
  return null;
}

/**
 * Kailh Choc V2 (CPG135301) Plate Mount stabilizer — Variant B.
 * Single closed 20-vertex stepped U-shaped polygon (Y-down mm, wire channel along south/+Y):
 * - 2U..<6.25U: 24 mm center-to-center (`±12.0 mm`, outer `x ∈ [-14.975, +14.975]`)
 * - >=6.25U: 100 mm center-to-center (`±50.0 mm`, outer `x ∈ [-52.975, +52.975]`)
 * - Upper housings: `width = 5.95 mm` (`s ± 2.975`), `y ∈ [-3.6309, +4.3191]`
 * - Lower housings: `width = 4.55 mm` (`s ± 2.275`), `y ∈ [+4.3191, +9.8809]`
 * - Horizontal wire channel: `y ∈ [+7.5809, +8.9809]` (sits cleanly below the 14×14 switch cutout)
 */
export const stabilizerChocV2PlateVariantBGenerator: CutoutGenerator = {
  generate(ctx: CutoutGeneratorContext): Poly2D[] {
    const s = getChocV2PlateVariantBHalfSpacingMm(ctx.effectiveWidthU);
    if (!s) return [];

    const negS = s.neg();
    const xUpperHalf = D("2.975");
    const xLowerHalf = D("2.275");

    const yTop = D("-3.6309");
    const yStep = D("4.3191");
    const barTop = D("7.5809");
    const barBottom = D("8.9809");
    const yBot = D("9.8809");

    const poly = polygonCutout([
      // Wire channel top -> right housing clockwise
      [negS.plus(xLowerHalf), barTop],
      [s.minus(xLowerHalf), barTop],
      [s.minus(xLowerHalf), yStep],
      [s.minus(xUpperHalf), yStep],
      [s.minus(xUpperHalf), yTop],
      [s.plus(xUpperHalf), yTop],
      [s.plus(xUpperHalf), yStep],
      [s.plus(xLowerHalf), yStep],
      [s.plus(xLowerHalf), yBot],
      [s.minus(xLowerHalf), yBot],
      [s.minus(xLowerHalf), barBottom],
      // Wire channel bottom -> left housing clockwise back to start
      [negS.plus(xLowerHalf), barBottom],
      [negS.plus(xLowerHalf), yBot],
      [negS.minus(xLowerHalf), yBot],
      [negS.minus(xLowerHalf), yStep],
      [negS.minus(xUpperHalf), yStep],
      [negS.minus(xUpperHalf), yTop],
      [negS.plus(xUpperHalf), yTop],
      [negS.plus(xUpperHalf), yStep],
      [negS.plus(xLowerHalf), yStep],
    ]);

    let polys: Poly2D[] = [poly];
    if (ctx.autoOriented) {
      polys = rotatePolys(polys, 90);
    }
    const stabRelRot = ctx.stabilizerRotationDeg ?? ZERO;
    if (!stabRelRot.isZero()) {
      polys = rotatePolys(polys, stabRelRot);
    }
    return polys;
  },
};

export function getGateronLpHalfSpacingMm(keySizeU: PrecDecimalValue): PrecDecimalValue | null {
  if (keySizeU.gte("6.25")) return D("50");
  if (keySizeU.gte(2)) return D("12");
  return null;
}

/**
 * Gateron Low Profile 2.0 / 3.0 stabilizer cutout per official datasheet.
 * Single closed 20-vertex dumbbell polygon (Y-down mm, clip notches pointing downward toward +Y):
 * - 2U..<6.25U: 24 mm center-to-center (`±12 mm`)
 * - >=6.25U: 100 mm center-to-center (`±50 mm`)
 * - Outer housings: `width = 6.0 mm` (`s ± 3.0`), `y ∈ [-5.65, +6.85]`
 * - Bottom clip notches: `width = 1.70 mm` (`s ± 0.85`), `y ∈ [+6.85, +8.025]`
 * - Center wire channel bar: `y ∈ [+0.15, +2.65]`
 */
export const stabilizerGateronLpGenerator: CutoutGenerator = {
  generate(ctx: CutoutGeneratorContext): Poly2D[] {
    const s = getGateronLpHalfSpacingMm(ctx.effectiveWidthU);
    if (!s) return [];

    const negS = s.neg();
    const xOuter = D("3");
    const xNotch = D("0.85");

    const yTop = D("-5.65");
    const barTop = D("0.15");
    const barBottom = D("2.65");
    const yBot = D("6.85");
    const yNotchBot = D("8.025");

    const poly = polygonCutout([
      // Left housing top edge
      [negS.minus(xOuter), yTop],
      [negS.plus(xOuter), yTop],
      [negS.plus(xOuter), barTop],
      // Wire channel top to right housing
      [s.minus(xOuter), barTop],
      [s.minus(xOuter), yTop],
      // Right housing clockwise
      [s.plus(xOuter), yTop],
      [s.plus(xOuter), yBot],
      [s.plus(xNotch), yBot],
      [s.plus(xNotch), yNotchBot],
      [s.minus(xNotch), yNotchBot],
      [s.minus(xNotch), yBot],
      [s.minus(xOuter), yBot],
      [s.minus(xOuter), barBottom],
      // Wire channel bottom back to left housing
      [negS.plus(xOuter), barBottom],
      [negS.plus(xOuter), yBot],
      // Left housing bottom & notch clockwise back to start
      [negS.plus(xNotch), yBot],
      [negS.plus(xNotch), yNotchBot],
      [negS.minus(xNotch), yNotchBot],
      [negS.minus(xNotch), yBot],
      [negS.minus(xOuter), yBot],
    ]);

    let polys: Poly2D[] = [poly];
    if (ctx.autoOriented) {
      polys = rotatePolys(polys, 90);
    }
    const stabRelRot = ctx.stabilizerRotationDeg ?? ZERO;
    if (!stabRelRot.isZero()) {
      polys = rotatePolys(polys, stabRelRot);
    }
    return polys;
  },
};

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

/**
 * Shared NMB Hi-Tek 725 ("Space Invaders") switch cutout polygon centered at (0, 0) in Y-down mm:
 * 15.62 × 15.62 mm square with chamfered top alignment notch (y ∈ [-8.31, +7.81]).
 * Reused by both the switch cutout generator and the outer 7U/8U spacebar dummy-switch cutouts.
 */
export function createHiTek725SwitchPolygon(): Poly2D {
  return polygonCutout([
    ["-7.81", "-7.81"],
    ["-3.0", "-7.81"],
    ["-2.5", "-8.31"],
    ["2.5", "-8.31"],
    ["3.0", "-7.81"],
    ["7.81", "-7.81"],
    ["7.81", "7.81"],
    ["-7.81", "7.81"],
  ]);
}

/**
 * Builds one NMB Hi-Tek 725 side stabilizer cutout (2.2352 × 9.271 mm rect with
 * a right-side Ø3.5814 mm circular protrusion tangent to the left edge), centered
 * at `(centerX, midY)` in Y-down mm.
 */
function buildHiTek725SideCutout(centerX: number, midY: number): Poly2D {
  const halfW = 1.1176; // 2.2352 / 2
  const halfH = 4.6355; // 9.271 / 2
  const leftX = centerX - halfW;
  const rightX = centerX + halfW;
  const topY = midY - halfH;
  const botY = midY + halfH;

  const arcRadius = 1.7907; // Ø3.5814 / 2
  const arcCenterOffsetX = -halfW + arcRadius; // +0.6731 (tangent to left edge)
  const dxToRightEdge = halfW - arcCenterOffsetX; // +0.4445
  const halfArcAngle = Math.acos(dxToRightEdge / arcRadius); // ~75.63°

  const rightArc = sampleArcPoints(
    centerX + arcCenterOffsetX,
    midY,
    arcRadius,
    -halfArcAngle,
    halfArcAngle,
    false,
    16,
  );

  return polygonCutout([
    [leftX, topY],
    [rightX, topY],
    ...rightArc,
    [rightX, botY],
    [leftX, botY],
  ]);
}

/**
 * NMB Hi-Tek 725 ("Space Invaders") stabilizer cutouts:
 * - Big-Ass Enter: two side cutouts centered at (-20.5653, +8.382) and (+6.7143, +8.382) mm
 *   relative to the 1.5×2U column center (with in-place stabilizerRotation around their midpoint).
 * - 2U..2.5U: two side cutouts at (±13.6525, -2.1585) mm.
 * - 2.75U..<7U: two side cutouts at (±20.661, -2.1585) mm.
 * - 7U..<8U: outer Hi-Tek 725 dummy-switch cutouts at ±57.15 mm + inner 12.70 × 6.35 mm rects at (±39.418125, -2.50875) mm.
 * - >=8U: outer Hi-Tek 725 dummy-switch cutouts at ±66.675 mm + inner 12.70 × 6.35 mm rects at (±48.943125, -2.50875) mm.
 */
export const stabilizerHiTek725Generator: CutoutGenerator = {
  generate(ctx: CutoutGeneratorContext): Poly2D[] {
    const stabRelRot = ctx.stabilizerRotationDeg ?? ZERO;

    // Hi-Tek 725 Big-Ass Enter quirk: horizontal pair of side cutouts on the lower 2.25U row
    const bae = detectBigAssEnterLayout(ctx);
    if (bae) {
      const midX = -6.9255; // (-20.5653 + 6.7143) / 2
      const midY = 8.382;
      const halfSpan = 13.6398; // (6.7143 - (-20.5653)) / 2

      let polys: Poly2D[] = [
        buildHiTek725SideCutout(-halfSpan, 0),
        buildHiTek725SideCutout(halfSpan, 0),
      ];
      if (!stabRelRot.isZero()) {
        polys = rotatePolys(polys, stabRelRot);
      }
      return translatePolys(
        polys,
        bae.columnCenterOffsetU.x.times(ctx.pitchXMm).plus(midX),
        bae.columnCenterOffsetU.y.times(ctx.pitchYMm).plus(midY),
      );
    }

    let polys: Poly2D[] = [];

    if (ctx.effectiveWidthU.gte(7)) {
      const is8U = ctx.effectiveWidthU.gte(8);
      const outerHalfSpacing = is8U ? "66.675" : "57.15";
      const innerRectHalfSpacing = is8U ? "48.943125" : "39.418125";
      const baseSwitchPoly = createHiTek725SwitchPolygon();

      polys = [
        ...translatePolys([baseSwitchPoly], `-${outerHalfSpacing}`, 0),
        ...translatePolys([baseSwitchPoly], outerHalfSpacing, 0),
        rectCutout("12.7", "6.35", `-${innerRectHalfSpacing}`, "-2.50875"),
        rectCutout("12.7", "6.35", innerRectHalfSpacing, "-2.50875"),
      ];
    } else if (ctx.effectiveWidthU.gte(2)) {
      const halfSpacingMm = ctx.effectiveWidthU.gte("2.75") ? 20.661 : 13.6525;
      const midY = -2.1585; // (-6.794 + 2.477) / 2
      polys = [
        buildHiTek725SideCutout(-halfSpacingMm, midY),
        buildHiTek725SideCutout(halfSpacingMm, midY),
      ];
    } else {
      return [];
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
