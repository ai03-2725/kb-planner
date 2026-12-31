import { ALL_SWITCH_TYPES, type SwitchType } from "../model/switchTypes";
import {
  createRectSwitchGenerator,
  rectCutout,
  rotatePolys,
  translatePolys,
} from "./primitives";
import { detectBigAssEnterLayout } from "./cutouts/bigAssEnter";
import {
  costarGenerator,
  createHiTek725SwitchPolygon,
  stabilizerAlpsAekGenerator,
  stabilizerAlpsAt101Generator,
  stabilizerChocV1Generator,
  stabilizerChocV2PcbMountGenerator,
  stabilizerChocV2PlateVariantAGenerator,
  stabilizerChocV2PlateVariantBGenerator,
  stabilizerGateronLpGenerator,
  stabilizerHiTek725Generator,
  stabilizerMxBasicGenerator,
  stabilizerMxSmallGenerator,
  stabilizerMxSpecGenerator,
  stabilizerNoneGenerator,
} from "./cutouts/stabilizers";
import type {
  CutoutGenerator,
  StabilizerCatalogEntry,
  StabilizerDef,
  SwitchCutoutStyleCatalogEntry,
  SwitchCutoutStyleDef,
  SwitchQuirkCatalogEntry,
  SwitchQuirkDef,
} from "./types";

// ---------------------------------------------------------------------------
// Switch Quirks (single source of truth -> derives SwitchQuirkId & ALL_SWITCH_QUIRKS)
// ---------------------------------------------------------------------------

export const SWITCH_QUIRK_CATALOG = [
  {
    id: "mx-6u-offcenter",
    title: "Off-center 6U spacebar stem",
    description:
      "Shifts the Cherry MX switch cutout +0.5U (+9.525 mm) right while keeping 6U stabilizers centered to the keycap.",
    applicableSwitchTypes: ["Cherry MX"],
    isApplicable({ switchType, widthU, heightU, autoOriented }) {
      if (switchType !== "Cherry MX") return false;
      const spanU = autoOriented ? heightU : widthU;
      return spanU.gte(6) && spanU.lt("6.25");
    },
  },
] as const satisfies readonly SwitchQuirkCatalogEntry[];

export type SwitchQuirkId = (typeof SWITCH_QUIRK_CATALOG)[number]["id"];
export const ALL_SWITCH_QUIRKS = SWITCH_QUIRK_CATALOG.map((q) => q.id) as readonly SwitchQuirkId[];

// ---------------------------------------------------------------------------
// Switch Cutout Generators & Catalog (single source of truth -> derives SwitchCutoutStyleId)
// ---------------------------------------------------------------------------

const mxStandardSwitchGenerator: CutoutGenerator = {
  generate(ctx) {
    const swRot = ctx.switchRotationDeg;
    const baseSquare = () => {
      const sq = [rectCutout("14", "14", 0, 0)];
      return swRot && !swRot.isZero() ? rotatePolys(sq, swRot) : sq;
    };

    // Cherry MX Big-Ass Enter quirk: dual upright 14×14mm switches at the 1.5U pipe and 2.25U enter centers
    const bae = detectBigAssEnterLayout(ctx);
    if (bae) {
      return [
        ...translatePolys(
          baseSquare(),
          bae.topSwitchOffsetU.x.times(ctx.pitchXMm),
          bae.topSwitchOffsetU.y.times(ctx.pitchYMm),
        ),
        ...translatePolys(
          baseSquare(),
          bae.bottomSwitchOffsetU.x.times(ctx.pitchXMm),
          bae.bottomSwitchOffsetU.y.times(ctx.pitchYMm),
        ),
      ];
    }

    // Off-center 6U spacebar: shift switch stem +0.5U (+9.525 mm) while keeping keycap & stabs centered
    const offsetXMm =
      ctx.quirks.has("mx-6u-offcenter") &&
      ctx.effectiveWidthU.gte(6) &&
      ctx.effectiveWidthU.lt("6.25")
        ? "9.525"
        : 0;

    let polys = baseSquare();
    if (offsetXMm !== 0) {
      polys = translatePolys(polys, offsetXMm, 0);
    }
    return ctx.autoOriented ? rotatePolys(polys, 90) : polys;
  },
};

const rect14SwitchGenerator = createRectSwitchGenerator({
  widthMm: "14",
  heightMm: "14",
});

const rect138SwitchGenerator = createRectSwitchGenerator({
  widthMm: "13.8",
  heightMm: "13.8",
});

const alpsSkcmSwitchGenerator = createRectSwitchGenerator({
  widthMm: "15.5",
  heightMm: "12.8",
});

const omronB3GsSwitchGenerator = createRectSwitchGenerator({
  widthMm: "13.5",
  heightMm: "13.5",
});

/**
 * NMB Hi-Tek 725 ("Space Invaders") switch cutout:
 * - Standard keys: 15.62 × 15.62 mm centered square with chamfered top alignment notch.
 * - Big-Ass Enter: rotated 90° CCW (-90° CW, notch facing left) and offset (-4.5125, -0.25) mm
 *   from the 1.5×2U column center.
 */
const hiTek725SwitchGenerator: CutoutGenerator = {
  generate(ctx) {
    const swRot = ctx.switchRotationDeg;
    const bae = detectBigAssEnterLayout(ctx);
    if (bae) {
      const totalRot = swRot && !swRot.isZero() ? swRot.minus(90) : -90;
      const rotated = rotatePolys([createHiTek725SwitchPolygon()], totalRot);
      return translatePolys(
        rotated,
        bae.columnCenterOffsetU.x.times(ctx.pitchXMm).plus("-4.5125"),
        bae.columnCenterOffsetU.y.times(ctx.pitchYMm).plus("-0.25"),
      );
    }
    let polys = [createHiTek725SwitchPolygon()];
    if (swRot && !swRot.isZero()) {
      polys = rotatePolys(polys, swRot);
    }
    return ctx.autoOriented ? rotatePolys(polys, 90) : polys;
  },
};

export const SWITCH_CUTOUT_STYLE_CATALOG = {
  "mx-14": {
    label: "Standard (14.0 × 14.0 mm)",
    description: "Standard Cherry MX square plate cutout.",
    switchTypes: ["Cherry MX"],
    generator: mxStandardSwitchGenerator,
  },
  "choc-v1-13.8": {
    label: "Tight (13.8 × 13.8 mm)",
    description: "Fits Kailh Choc V1 switches tightly for stability and reliability.",
    switchTypes: ["Kailh Choc V1 (CPG13500)"],
    generator: rect138SwitchGenerator,
  },
  "choc-v1-14": {
    label: "Loose (14.00 × 14.00 mm)",
    description:
      "Typical 14mm cutouts that can be used for hybrid MX/Choc plates. Can be loose on Choc V1 switches.",
    switchTypes: ["Kailh Choc V1 (CPG13500)"],
    generator: rect14SwitchGenerator,
  },
  "choc-v2-14": {
    label: "Standard (14.0 × 14.0 mm)",
    description: "Standard Kailh Choc V2 square plate cutout.",
    switchTypes: ["Kailh Choc V2 (CPG135301)"],
    generator: rect14SwitchGenerator,
  },
  "glp2-14": {
    label: "Standard (14.0 × 14.0 mm)",
    description: "Standard Gateron Low Profile 2.0 square plate cutout.",
    switchTypes: ["Gateron Low Profile 2.0"],
    generator: rect14SwitchGenerator,
  },
  "glp3-14": {
    label: "Standard (14.0 × 14.0 mm)",
    description: "Standard Gateron Low Profile 3.0 square plate cutout.",
    switchTypes: ["Gateron Low Profile 3.0"],
    generator: rect14SwitchGenerator,
  },
  "alps-skcm": {
    label: "Standard (15.5 × 12.8 mm)",
    description: "Standard Alps SKCM/L rectangular plate cutout.",
    switchTypes: ["Alps SKCM/L"],
    generator: alpsSkcmSwitchGenerator,
  },
  "omron-b3gs": {
    label: "Standard (13.5 × 13.5 mm)",
    description: "Standard Omron B3G/-S square plate cutout.",
    switchTypes: ["Omron B3G/-S"],
    generator: omronB3GsSwitchGenerator,
  },
  "hitek-725": {
    label: "Hi-Tek 725",
    description:
      "Standard Hi-Tek 725 cutout (15.62 × 15.62 mm notched).",
    switchTypes: ["NMB Hi-Tek 725"],
    generator: hiTek725SwitchGenerator,
  },
} as const satisfies Record<string, SwitchCutoutStyleCatalogEntry>;

export type SwitchCutoutStyleId = keyof typeof SWITCH_CUTOUT_STYLE_CATALOG;
export const ALL_SWITCH_CUTOUT_STYLES = Object.keys(
  SWITCH_CUTOUT_STYLE_CATALOG,
) as readonly SwitchCutoutStyleId[];

export const DEFAULT_SWITCH_CUTOUT_STYLE: Record<SwitchType, SwitchCutoutStyleId> = {
  "Cherry MX": "mx-14",
  "Kailh Choc V1 (CPG13500)": "choc-v1-13.8",
  "Kailh Choc V2 (CPG135301)": "choc-v2-14",
  "Gateron Low Profile 2.0": "glp2-14",
  "Gateron Low Profile 3.0": "glp3-14",
  "Alps SKCM/L": "alps-skcm",
  "Omron B3G/-S": "omron-b3gs",
  "NMB Hi-Tek 725": "hitek-725",
};

// ---------------------------------------------------------------------------
// Stabilizer Catalog (single source of truth -> derives StabilizerTypeId)
// ---------------------------------------------------------------------------

export const STABILIZER_CATALOG = {
  "mx-basic": {
    label: "Cherry MX Basic",
    description:
      "Common 7.0 × 15.0 mm rectangular cutouts for PCB-mount stabilizers with reasonable clearance",
    switchTypes: ["Cherry MX"],
    generator: stabilizerMxBasicGenerator,
  },
  "mx-small": {
    label: "Cherry MX Tight Fit",
    description:
      "Narrower 6.75 × 14.0 mm rectangular cutouts that hold the stabilizer housing tightly from the sides like MX spec cutouts while having a bit more wire clearance",
    switchTypes: ["Cherry MX"],
    generator: stabilizerMxSmallGenerator,
  },
  "mx-spec": {
    label: "Cherry MX Spec",
    description:
      "Cutouts as per the datasheet with housing notches and horizontal wire channel; supports both plate-mount and PCB-mount stabilizers",
    switchTypes: ["Cherry MX"],
    generator: stabilizerMxSpecGenerator,
  },
  costar: {
    label: "Costar",
    description: "Costar (and clone) plate-mounted stabilizers",
    switchTypes: ["Cherry MX"],
    generator: costarGenerator,
  },
  "choc-v1": {
    label: "Kailh Choc V1",
    description:
      "Stepped side cutouts for Kailh Choc V1 stabilizers (24 mm center-to-center for 2U+, 76 mm for 6.25U+)",
    switchTypes: ["Kailh Choc V1 (CPG13500)"],
    wireSide: "north",
    generator: stabilizerChocV1Generator,
  },
  "choc-v2-pcb": { 
    label: "Choc V2 PCB Screw-in",
    description:
      "Kailh OEM Choc V2 PCB-mounted screw-in type stabilizer cutout (2U only)",
    switchTypes: ["Kailh Choc V2 (CPG135301)"],
    generator: stabilizerChocV2PcbMountGenerator,
  },
  "choc-v2-plate-a": {
    label: "Choc V2 Plate Mount - Variant A",
    description:
      "Kailh OEM plate-mount stabilizer Variant A - the type sold by Keeb-On/Moimate.",
    switchTypes: ["Kailh Choc V2 (CPG135301)"],
    generator: stabilizerChocV2PlateVariantAGenerator,
  },
  "choc-v2-plate-b": {
    label: "Choc V2 Plate Mount - Variant B",
    description:
      "Kailh OEM plate-mount stabilizer Variant B - the type sold by Keebio; the type used in the UHK80 and Lofree Flow series.",
    switchTypes: ["Kailh Choc V2 (CPG135301)"],
    generator: stabilizerChocV2PlateVariantBGenerator,
  },
  "gateron-lp": {
    label: "Gateron Low Profile",
    description:
      "Gateron Low Profile plate-mount stabilizer cutout.",
    switchTypes: ["Gateron Low Profile 2.0", "Gateron Low Profile 3.0"],
    generator: stabilizerGateronLpGenerator,
  },
  "alps-aek": {
    label: "Alps AEK",
    description:
      "2.67 × 5.21 mm cutouts; for Apple Extended Keyboard/M0118/etc. wire lengths (1.75U, 2U/2.25U/2.75U common, 4.75U, 6.5U)",
    switchTypes: ["Alps SKCM/L", "Omron B3G/-S"],
    generator: stabilizerAlpsAekGenerator,
  },
  "alps-at101": {
    label: "Alps AT101 / Universal",
    description:
      "2.67 × 5.21 mm cutouts; for Dell AT101 and most non-Apple wire lengths (1.75U, 2U/2.25U common, 2.75U, 6.25U, 6.5U+)",
    switchTypes: ["Alps SKCM/L", "Omron B3G/-S"],
    generator: stabilizerAlpsAt101Generator,
  },
  "hitek-725-4th": {
    label: "4th/5th Generation",
    description:
      "4th/5th gen BAE/ISO (switch vertically centered within its 2U height with notch rotated to the left)",
    switchTypes: ["NMB Hi-Tek 725"],
    wireSide: "north",
    generator: stabilizerHiTek725Generator,
  },
  none: {
    label: "None",
    description:
      "Omit stabilizer cutouts for this key or group (e.g. unstabilized 2U keys or switches without stabilizer specs)",
    switchTypes: ALL_SWITCH_TYPES,
    generator: stabilizerNoneGenerator,
  },
} as const satisfies Record<string, StabilizerCatalogEntry>;

export type StabilizerTypeId = keyof typeof STABILIZER_CATALOG;
export const ALL_STABILIZER_TYPES = Object.keys(
  STABILIZER_CATALOG,
) as readonly StabilizerTypeId[];

export const DEFAULT_STABILIZER_TYPE: Record<SwitchType, StabilizerTypeId> = {
  "Cherry MX": "mx-basic",
  "Kailh Choc V1 (CPG13500)": "choc-v1",
  "Kailh Choc V2 (CPG135301)": "choc-v2-plate-b",
  "Gateron Low Profile 2.0": "gateron-lp",
  "Gateron Low Profile 3.0": "gateron-lp",
  "Alps SKCM/L": "alps-aek",
  "Omron B3G/-S": "alps-at101",
  "NMB Hi-Tek 725": "hitek-725-4th",
};

// ---------------------------------------------------------------------------
// Derived per-switch compatibility tables & lookup helpers
// ---------------------------------------------------------------------------

function buildBySwitchMap<T>(
  builder: (sw: SwitchType) => readonly T[],
): Record<SwitchType, readonly T[]> {
  const out = {} as Record<SwitchType, readonly T[]>;
  for (const sw of ALL_SWITCH_TYPES) {
    out[sw] = builder(sw);
  }
  return out;
}

export const SWITCH_CUTOUT_STYLES_BY_SWITCH: Record<
  SwitchType,
  readonly SwitchCutoutStyleId[]
> = buildBySwitchMap((sw) =>
  ALL_SWITCH_CUTOUT_STYLES.filter((id) =>
    (SWITCH_CUTOUT_STYLE_CATALOG[id].switchTypes as readonly SwitchType[]).includes(sw),
  ),
);

export const STABILIZER_TYPES_BY_SWITCH: Record<
  SwitchType,
  readonly StabilizerTypeId[]
> = buildBySwitchMap((sw) => {
  const matching = ALL_STABILIZER_TYPES.filter(
    (id) =>
      id !== "none" &&
      (STABILIZER_CATALOG[id].switchTypes as readonly SwitchType[]).includes(sw),
  );
  // Keep "none" always selectable and positioned last
  return [...matching, "none"];
});

export function isValidSwitchCutoutStyleForSwitch(
  switchType: SwitchType,
  style: SwitchCutoutStyleId,
): boolean {
  return SWITCH_CUTOUT_STYLES_BY_SWITCH[switchType].includes(style);
}

export function isValidStabilizerTypeForSwitch(
  switchType: SwitchType,
  stabType: StabilizerTypeId,
): boolean {
  return STABILIZER_TYPES_BY_SWITCH[switchType].includes(stabType);
}

export function getSwitchCutoutStyleDef(id: SwitchCutoutStyleId): SwitchCutoutStyleDef {
  return { id, ...SWITCH_CUTOUT_STYLE_CATALOG[id] };
}

export function getStabilizerDef(id: StabilizerTypeId): StabilizerDef {
  return { id, ...STABILIZER_CATALOG[id] };
}

export function getSwitchQuirkDef(id: SwitchQuirkId): SwitchQuirkDef | undefined {
  return SWITCH_QUIRK_CATALOG.find((q) => q.id === id);
}

export function getSwitchCutoutStylesForSwitch(
  switchType: SwitchType,
): SwitchCutoutStyleDef[] {
  return SWITCH_CUTOUT_STYLES_BY_SWITCH[switchType].map(getSwitchCutoutStyleDef);
}

export function getStabilizersForSwitch(switchType: SwitchType): StabilizerDef[] {
  return STABILIZER_TYPES_BY_SWITCH[switchType].map(getStabilizerDef);
}

export function getDefaultSwitchCutoutStyle(switchType: SwitchType): SwitchCutoutStyleId {
  return DEFAULT_SWITCH_CUTOUT_STYLE[switchType];
}

export function getDefaultStabilizerType(switchType: SwitchType): StabilizerTypeId {
  return DEFAULT_STABILIZER_TYPE[switchType];
}
