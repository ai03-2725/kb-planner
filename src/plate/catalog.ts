import type {
  StabilizerTypeId,
  SwitchCutoutStyleId,
  SwitchQuirkId,
  SwitchType,
} from "../model/schema";
import {
  DEFAULT_STABILIZER_TYPE,
  DEFAULT_SWITCH_CUTOUT_STYLE,
  STABILIZER_TYPES_BY_SWITCH,
  SWITCH_CUTOUT_STYLES_BY_SWITCH,
} from "../model/defaults";
import { createRectSwitchGenerator, rectCutout, rotatePolys } from "./primitives";
import { detectBigAssEnterLayout } from "./cutouts/bigAssEnter";
import {
  stabilizerAlpsAekGenerator,
  stabilizerAlpsAt101Generator,
  stabilizerMxBasicGenerator,
  stabilizerMxSmallGenerator,
  stabilizerMxSpecGenerator,
  stabilizerNoneGenerator,
} from "./cutouts/stabilizers";
import type { CutoutGenerator, StabilizerDef, SwitchCutoutStyleDef, SwitchQuirkDef } from "./types";

const mxStandardSwitchGenerator: CutoutGenerator = {
  generate(ctx) {
    // Cherry MX Big-Ass Enter quirk: dual upright 14×14mm switches at the 1.5U pipe and 2.25U enter centers
    const bae = detectBigAssEnterLayout(ctx);
    if (bae) {
      return [
        rectCutout(
          "14",
          "14",
          bae.topSwitchOffsetU.x.times(ctx.pitchXMm),
          bae.topSwitchOffsetU.y.times(ctx.pitchYMm),
        ),
        rectCutout(
          "14",
          "14",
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

    const polys = [rectCutout("14", "14", offsetXMm, 0)];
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

export const SWITCH_CUTOUT_STYLE_CATALOG: Record<SwitchCutoutStyleId, SwitchCutoutStyleDef> = {
  "mx-14": {
    id: "mx-14",
    label: "Standard (14.0 × 14.0 mm)",
    description: "Standard Cherry MX square plate cutout.",
    switchTypes: ["Cherry MX"],
    generator: mxStandardSwitchGenerator,
  },
  "choc-v1-13.8": {
    id: "choc-v1-13.8",
    label: "Tight (13.8 × 13.8 mm)",
    description: "Tighter Kailh Choc V1 plate cutout for snug snap-in fit (recommended).",
    switchTypes: ["Kailh Choc V1 (CPG13500)"],
    generator: rect138SwitchGenerator,
  },
  "choc-v1-14": {
    id: "choc-v1-14",
    label: "Spec (14.0 × 14.0 mm)",
    description: "Datasheet upper-bound Kailh Choc V1 cutout.",
    switchTypes: ["Kailh Choc V1 (CPG13500)"],
    generator: rect14SwitchGenerator,
  },
  "choc-v2-14": {
    id: "choc-v2-14",
    label: "Standard (14.0 × 14.0 mm)",
    description: "Standard Kailh Choc V2 plate cutout.",
    switchTypes: ["Kailh Choc V2 (CPG135301)"],
    generator: rect14SwitchGenerator,
  },
  "glp2-14": {
    id: "glp2-14",
    label: "Standard (14.0 × 14.0 mm)",
    description: "Standard Gateron Low Profile 2.0 plate cutout.",
    switchTypes: ["Gateron Low Profile 2.0"],
    generator: rect14SwitchGenerator,
  },
  "glp3-14": {
    id: "glp3-14",
    label: "Standard (14.0 × 14.0 mm)",
    description: "Standard Gateron Low Profile 3.0 plate cutout.",
    switchTypes: ["Gateron Low Profile 3.0"],
    generator: rect14SwitchGenerator,
  },
  "alps-skcm": {
    id: "alps-skcm",
    label: "Standard (15.5 × 12.8 mm)",
    description: "Standard Alps SKCM/L rectangular plate cutout.",
    switchTypes: ["Alps SKCM/L"],
    generator: alpsSkcmSwitchGenerator,
  },
};

export const STABILIZER_CATALOG: Record<StabilizerTypeId, StabilizerDef> = {
  none: {
    id: "none",
    label: "None",
    description: "Do not generate stabilizer cutouts.",
    switchTypes: [
      "Cherry MX",
      "Kailh Choc V1 (CPG13500)",
      "Kailh Choc V2 (CPG135301)",
      "Gateron Low Profile 2.0",
      "Gateron Low Profile 3.0",
      "Alps SKCM/L",
    ],
    generator: stabilizerNoneGenerator,
  },
  "mx-basic": {
    id: "mx-basic",
    label: "Cherry MX Basic",
    description: "Generous 7.0 × 15.0 mm rectangular PCB-mount stabilizer cutouts.",
    switchTypes: ["Cherry MX"],
    generator: stabilizerMxBasicGenerator,
  },
  "mx-small": {
    id: "mx-small",
    label: "Cherry MX Tight Fit",
    description: "Compact 6.75 × 14.0 mm PCB-mount stabilizer cutouts.",
    switchTypes: ["Cherry MX"],
    generator: stabilizerMxSmallGenerator,
  },
  "mx-spec": {
    id: "mx-spec",
    label: "Cherry MX Spec (Plate-Mount)",
    description: "Cherry datasheet plate-mount stabilizer cutout with wire bar slot.",
    switchTypes: ["Cherry MX"],
    generator: stabilizerMxSpecGenerator,
  },
  "alps-aek": {
    id: "alps-aek",
    label: "Alps AEK",
    description: "Alps stabilizer cutouts with Apple Extended Keyboard spacing.",
    switchTypes: ["Alps SKCM/L"],
    generator: stabilizerAlpsAekGenerator,
  },
  "alps-at101": {
    id: "alps-at101",
    label: "Alps AT101",
    description: "Alps stabilizer cutouts with Dell AT101 spacing (adds 2.75U tier).",
    switchTypes: ["Alps SKCM/L"],
    generator: stabilizerAlpsAt101Generator,
  },
};

export const SWITCH_QUIRK_CATALOG: readonly SwitchQuirkDef[] = [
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
];

export function getSwitchCutoutStyleDef(id: SwitchCutoutStyleId): SwitchCutoutStyleDef {
  return SWITCH_CUTOUT_STYLE_CATALOG[id];
}

export function getStabilizerDef(id: StabilizerTypeId): StabilizerDef {
  return STABILIZER_CATALOG[id];
}

export function getSwitchQuirkDef(id: SwitchQuirkId): SwitchQuirkDef | undefined {
  return SWITCH_QUIRK_CATALOG.find((q) => q.id === id);
}

export function getSwitchCutoutStylesForSwitch(
  switchType: SwitchType,
): SwitchCutoutStyleDef[] {
  return SWITCH_CUTOUT_STYLES_BY_SWITCH[switchType].map(
    (id) => SWITCH_CUTOUT_STYLE_CATALOG[id],
  );
}

export function getStabilizersForSwitch(switchType: SwitchType): StabilizerDef[] {
  return STABILIZER_TYPES_BY_SWITCH[switchType].map((id) => STABILIZER_CATALOG[id]);
}

export function getDefaultSwitchCutoutStyle(switchType: SwitchType): SwitchCutoutStyleId {
  return DEFAULT_SWITCH_CUTOUT_STYLE[switchType];
}

export function getDefaultStabilizerType(switchType: SwitchType): StabilizerTypeId {
  return DEFAULT_STABILIZER_TYPE[switchType];
}
