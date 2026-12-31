import type { DecimalStr, SwitchType } from "../model/switchTypes";
import type { StabilizerTypeId } from "../plate/catalog";

// ---------------------------------------------------------------------------
// Core PCB Enumerations
// ---------------------------------------------------------------------------

export const ALL_DIODE_DIRECTIONS = ["col2row", "row2col"] as const;
export type DiodeDirection = (typeof ALL_DIODE_DIRECTIONS)[number];

export const ALL_PCB_SIDES = ["F.Cu", "B.Cu"] as const;
export type PcbSide = (typeof ALL_PCB_SIDES)[number];

export const ALL_DIODE_FOOTPRINTS = ["sod-123", "sod-123w", "do-35"] as const;
export type DiodeFootprintId = (typeof ALL_DIODE_FOOTPRINTS)[number];

export const ALL_MCU_TEMPLATES = [
  "none",
  "ch32x035c8t6",
  "rp2040",
  "stm32f072cbt6",
] as const;
export type McuTemplateId = (typeof ALL_MCU_TEMPLATES)[number];

export const ALL_USB_TEMPLATES = [
  "none",
  "usb-type-c-31-m-12",
  "usb-udb",
] as const;
export type UsbTemplateId = (typeof ALL_USB_TEMPLATES)[number];

export interface DiodePlacementSpec {
  /** Offset from switch stem center in switch-local Y-down mm (before key/switch rotation). */
  offsetXMm: DecimalStr;
  offsetYMm: DecimalStr;
  /** KiCad board-space rotation in degrees CCW when key+switch rotation is 0°. */
  rotationDeg: DecimalStr;
  side: PcbSide;
}

// ---------------------------------------------------------------------------
// Switch Footprint Catalog (MX_V2i.pretty — single source of truth)
// ---------------------------------------------------------------------------

export interface PcbSwitchFootprintCatalogEntry {
  label: string;
  description: string;
  /** Exact footprint filename stem in `MX_V2i.pretty` (without `.kicad_mod`). */
  kicadFootprint: string;
  switchTypes: readonly SwitchType[];
  /**
   * True for SMD hotswap footprints authored socket-up on F.Cu so KiCad's PCB generator
   * flips them to B.Cu with a 180° horizontal flip (switch top-side, socket bottom-side).
   */
  flipToBottom: boolean;
}

export const PCB_SWITCH_FOOTPRINT_CATALOG = {
  mx: {
    label: "MX Soldered",
    description: "Standard through-hole Cherry MX / clone footprint (5-pin PCB mount).",
    kicadFootprint: "MX",
    switchTypes: ["Cherry MX"],
    flipToBottom: false,
  },
  "mx-hotswap": {
    label: "MX Hotswap",
    description: "Kailh MX hotswap socket (CPG151101S11), placed on bottom side.",
    kicadFootprint: "MX-Hotswap",
    switchTypes: ["Cherry MX"],
    flipToBottom: true,
  },
  "mx-skcm-hybrid": {
    label: "MX / Alps Hybrid",
    description: "Through-hole footprint supporting both Cherry MX and Alps SKCM/L switches.",
    kicadFootprint: "MX-SKCM-Hybrid",
    switchTypes: ["Cherry MX", "Alps SKCM/L"],
    flipToBottom: false,
  },
  "alps-skcm": {
    label: "Alps SKCM/L",
    description: "Standard through-hole Alps SKCM/L switch footprint.",
    kicadFootprint: "Alps-SKCM",
    switchTypes: ["Alps SKCM/L"],
    flipToBottom: false,
  },
  "choc-v1": {
    label: "Kailh Choc V1 Soldered",
    description: "Through-hole Kailh Choc V1 (CPG1350) footprint.",
    kicadFootprint: "Kailh-Choc-V1",
    switchTypes: ["Kailh Choc V1 (CPG13500)"],
    flipToBottom: false,
  },
  "choc-v1-hotswap": {
    label: "Kailh Choc V1 Hotswap",
    description: "Kailh Choc hotswap socket (CPG135001S30), placed on bottom side.",
    kicadFootprint: "Kailh-Choc-V1-Hotswap",
    switchTypes: ["Kailh Choc V1 (CPG13500)"],
    flipToBottom: true,
  },
  "choc-v2": {
    label: "Kailh Choc V2 Soldered",
    description: "Through-hole Kailh Choc V2 (CPG1353) footprint.",
    kicadFootprint: "Kailh-Choc-V2",
    switchTypes: ["Kailh Choc V2 (CPG135301)"],
    flipToBottom: false,
  },
  "choc-v2-hotswap": {
    label: "Kailh Choc V2 Hotswap",
    description: "Kailh Choc V2 hotswap socket (CPG135001S30), placed on bottom side.",
    kicadFootprint: "Kailh-Choc-V2-Hotswap",
    switchTypes: ["Kailh Choc V2 (CPG135301)"],
    flipToBottom: true,
  },
  "glp2-oval": {
    label: "Gateron LP 2.0 Soldered (Oval Pads)",
    description: "Datasheet-spec Gateron Low Profile 2.0 through-hole footprint with oval pads.",
    kicadFootprint: "Gateron-LP-2.0-OvalPads",
    switchTypes: ["Gateron Low Profile 2.0"],
    flipToBottom: false,
  },
  "glp2-round": {
    label: "Gateron LP 2.0 Soldered (Round Pads)",
    description: "Gateron Low Profile 2.0 through-hole footprint with round pads.",
    kicadFootprint: "Gateron-LP-2.0-RoundPads",
    switchTypes: ["Gateron Low Profile 2.0"],
    flipToBottom: false,
  },
  "glp2-hotswap": {
    label: "Gateron LP 2.0 Hotswap",
    description: "Gateron KS-33 hotswap socket, placed on bottom side.",
    kicadFootprint: "Gateron-LP-2.0-Hotswap",
    switchTypes: ["Gateron Low Profile 2.0"],
    flipToBottom: true,
  },
  glp3: {
    label: "Gateron LP 3.0 Soldered",
    description: "Through-hole Gateron Low Profile 3.0 footprint.",
    kicadFootprint: "Gateron-LP-3.0",
    switchTypes: ["Gateron Low Profile 3.0"],
    flipToBottom: false,
  },
  "glp3-hotswap": {
    label: "Gateron LP 3.0 Hotswap",
    description: "Gateron Low Profile 3.0 hotswap socket (MX-style), placed on bottom side.",
    kicadFootprint: "Gateron-LP-3.0-Hotswap",
    switchTypes: ["Gateron Low Profile 3.0"],
    flipToBottom: true,
  },
  "omron-b3g": {
    label: "Omron B3G/-S",
    description: "Through-hole Omron B3G/-S switch footprint.",
    kicadFootprint: "Omron-B3G",
    switchTypes: ["Omron B3G/-S"],
    flipToBottom: false,
  },
  "hitek-725": {
    label: "NMB Hi-Tek 725",
    description: "Through-hole NMB Hi-Tek 725 (Space Invaders) switch footprint.",
    kicadFootprint: "Hitek-725",
    switchTypes: ["NMB Hi-Tek 725"],
    flipToBottom: false,
  },
} as const satisfies Record<string, PcbSwitchFootprintCatalogEntry>;

export type PcbSwitchFootprintId = keyof typeof PCB_SWITCH_FOOTPRINT_CATALOG;
export const ALL_PCB_SWITCH_FOOTPRINTS = Object.keys(
  PCB_SWITCH_FOOTPRINT_CATALOG,
) as readonly PcbSwitchFootprintId[];

export interface PcbSwitchFootprintDef extends PcbSwitchFootprintCatalogEntry {
  id: PcbSwitchFootprintId;
}

export const DEFAULT_PCB_SWITCH_FOOTPRINT: Record<SwitchType, PcbSwitchFootprintId> = {
  "Cherry MX": "mx",
  "Kailh Choc V1 (CPG13500)": "choc-v1",
  "Kailh Choc V2 (CPG135301)": "choc-v2",
  "Gateron Low Profile 2.0": "glp2-oval",
  "Gateron Low Profile 3.0": "glp3",
  "Alps SKCM/L": "alps-skcm",
  "Omron B3G/-S": "omron-b3g",
  "NMB Hi-Tek 725": "hitek-725",
};

export const PCB_SWITCH_FOOTPRINTS_BY_SWITCH: Record<
  SwitchType,
  readonly PcbSwitchFootprintId[]
> = (() => {
  const out = {} as Record<SwitchType, readonly PcbSwitchFootprintId[]>;
  const switchTypes = Object.keys(DEFAULT_PCB_SWITCH_FOOTPRINT) as SwitchType[];
  for (const sw of switchTypes) {
    out[sw] = ALL_PCB_SWITCH_FOOTPRINTS.filter((id) =>
      (PCB_SWITCH_FOOTPRINT_CATALOG[id].switchTypes as readonly SwitchType[]).includes(sw),
    );
  }
  return out;
})();

export function isValidPcbSwitchFootprintForSwitch(
  switchType: SwitchType,
  footprint: PcbSwitchFootprintId,
): boolean {
  return PCB_SWITCH_FOOTPRINTS_BY_SWITCH[switchType].includes(footprint);
}

export function getPcbSwitchFootprintDef(id: PcbSwitchFootprintId): PcbSwitchFootprintDef {
  return { id, ...PCB_SWITCH_FOOTPRINT_CATALOG[id] };
}

export function getPcbSwitchFootprintsForSwitch(
  switchType: SwitchType,
): PcbSwitchFootprintDef[] {
  return PCB_SWITCH_FOOTPRINTS_BY_SWITCH[switchType].map(getPcbSwitchFootprintDef);
}

export function getDefaultPcbSwitchFootprint(switchType: SwitchType): PcbSwitchFootprintId {
  return DEFAULT_PCB_SWITCH_FOOTPRINT[switchType];
}

// ---------------------------------------------------------------------------
// Stabilizer PCB Footprint Mapping
// ---------------------------------------------------------------------------

export interface PcbStabilizerFootprintInfo {
  /** Exact footprint filename stem in `MX_V2i.pretty` (without `.kicad_mod`). */
  kicadFootprint: string;
  /** True when the footprint draws Edge.Cuts clearance slots inside the PCB. */
  hasEdgeCuts: boolean;
}

export const PCB_STABILIZER_FOOTPRINT_MAP: Record<
  StabilizerTypeId,
  PcbStabilizerFootprintInfo | null
> = {
  "mx-basic": { kicadFootprint: "MX-PCB-Stabilizer", hasEdgeCuts: false },
  "mx-small": { kicadFootprint: "MX-PCB-Stabilizer", hasEdgeCuts: false },
  "mx-spec": { kicadFootprint: "MX-PCB-Stabilizer", hasEdgeCuts: false },
  costar: null,
  "choc-v1": { kicadFootprint: "Choc-V1-Stabilizer-Clearance", hasEdgeCuts: true },
  "choc-v2-pcb": { kicadFootprint: "Choc-V2-Stabilizer-PCBMount", hasEdgeCuts: true },
  "choc-v2-plate-a": {
    kicadFootprint: "Choc-V2-Stabilizer-PlateMountA-Clearance",
    hasEdgeCuts: true,
  },
  "choc-v2-plate-b": {
    kicadFootprint: "Choc-V2-Stabilizer-PlateMountB-Clearance",
    hasEdgeCuts: true,
  },
  "gateron-lp": { kicadFootprint: "Gateron-LP-Stabilizer-Clearance", hasEdgeCuts: true },
  "alps-aek": null,
  "alps-at101": null,
  "hitek-725-4th": null,
  none: null,
};

// ---------------------------------------------------------------------------
// Diode Footprint Catalog & Extracted Per-Switch Defaults
// ---------------------------------------------------------------------------

export interface DiodeFootprintDef {
  id: DiodeFootprintId;
  label: string;
  description: string;
  kicadLib: string;
  kicadName: string;
  kicadFullId: string;
  /** Visual body center relative to footprint origin at 0° F.Cu (non-zero for pin-1-origin THT diodes). */
  bodyCenterOffsetMm: { x: number; y: number };
}

export const DIODE_FOOTPRINT_CATALOG: Record<DiodeFootprintId, DiodeFootprintDef> = {
  "sod-123": {
    id: "sod-123",
    label: "SOD-123 (SMD)",
    description: "Standard surface-mount SOD-123 diode (e.g. 1N4148W). KiCad built-in footprint.",
    kicadLib: "Diode_SMD",
    kicadName: "D_SOD-123",
    kicadFullId: "Diode_SMD:D_SOD-123",
    bodyCenterOffsetMm: { x: 0, y: 0 },
  },
  "sod-123w": {
    id: "sod-123w",
    label: "SOD-123W (SMD)",
    description: "Flat-lead SOD-123W / CFP3 diode (Nexperia_CFP3_SOD-123W). KiCad built-in footprint.",
    kicadLib: "Diode_SMD",
    kicadName: "Nexperia_CFP3_SOD-123W",
    kicadFullId: "Diode_SMD:Nexperia_CFP3_SOD-123W",
    bodyCenterOffsetMm: { x: 0, y: 0 },
  },
  "do-35": {
    id: "do-35",
    label: "DO-35 7.62 mm (Through-Hole)",
    description: "Axial through-hole 1N4148 diode at 7.62 mm horizontal pitch. KiCad built-in footprint.",
    kicadLib: "Diode_THT",
    kicadName: "D_DO-35_SOD27_P7.62mm_Horizontal",
    kicadFullId: "Diode_THT:D_DO-35_SOD27_P7.62mm_Horizontal",
    bodyCenterOffsetMm: { x: 3.81, y: 0 },
  },
};

function makeDiodeSpec(
  offsetXMm: DecimalStr,
  offsetYMm: DecimalStr,
  rotationDeg: DecimalStr = "90",
  side: PcbSide = "B.Cu",
): DiodePlacementSpec {
  return { offsetXMm, offsetYMm, rotationDeg, side };
}

/**
 * Default SMD (`SOD-123` / `SOD-123W`) diode offsets per switch footprint
 * (derived from KiCad 10 reference diode placements).
 */
export const DEFAULT_SMD_DIODE_PLACEMENTS: Record<PcbSwitchFootprintId, DiodePlacementSpec> = {
  "alps-skcm": makeDiodeSpec("7.14375", "-3.175"),
  "glp2-hotswap": makeDiodeSpec("8.73125", "5.55625"),
  "glp2-oval": makeDiodeSpec("7.9375", "5.55625"),
  "glp2-round": makeDiodeSpec("7.9375", "5.55625"),
  glp3: makeDiodeSpec("7.9375", "4.7625"),
  "glp3-hotswap": makeDiodeSpec("8.73125", "7.14375"),
  "hitek-725": makeDiodeSpec("8.73125", "5.55625"),
  "choc-v1": makeDiodeSpec("8.73125", "0"),
  "choc-v1-hotswap": makeDiodeSpec("8.73125", "1.5875"),
  "choc-v2": makeDiodeSpec("8.73125", "0"),
  "choc-v2-hotswap": makeDiodeSpec("8.73125", "1.5875"),
  mx: makeDiodeSpec("7.9375", "0"),
  "mx-hotswap": makeDiodeSpec("7.9375", "0"),
  "mx-skcm-hybrid": makeDiodeSpec("7.9375", "0"),
  "omron-b3g": makeDiodeSpec("9.525", "5.55625"),
};

/**
 * Default through-hole (`DO-35 7.62 mm`) diode offsets per switch footprint
 * (derived from KiCad 10 reference diode placements).
 */
export const DEFAULT_THT_DIODE_PLACEMENTS: Record<PcbSwitchFootprintId, DiodePlacementSpec> = {
  "alps-skcm": makeDiodeSpec("9.525", "3.81"),
  "glp2-hotswap": makeDiodeSpec("9.525", "2.2225"),
  "glp2-oval": makeDiodeSpec("9.525", "3.81"),
  "glp2-round": makeDiodeSpec("9.525", "3.81"),
  glp3: makeDiodeSpec("9.525", "3.81"),
  "glp3-hotswap": makeDiodeSpec("-9.525", "3.81"),
  "hitek-725": makeDiodeSpec("9.525", "6.19125"),
  "choc-v1": makeDiodeSpec("9.525", "3.81"),
  "choc-v1-hotswap": makeDiodeSpec("9.525", "6.985"),
  "choc-v2": makeDiodeSpec("9.525", "3.81"),
  "choc-v2-hotswap": makeDiodeSpec("9.525", "6.985"),
  mx: makeDiodeSpec("9.525", "3.81"),
  "mx-hotswap": makeDiodeSpec("8.73125", "6.19125"),
  "mx-skcm-hybrid": makeDiodeSpec("9.525", "3.81"),
  "omron-b3g": makeDiodeSpec("9.525", "3.81"),
};

export function getDefaultDiodePlacement(
  switchFootprint: PcbSwitchFootprintId,
  diodeFootprint: DiodeFootprintId,
): DiodePlacementSpec {
  const table =
    diodeFootprint === "do-35" ? DEFAULT_THT_DIODE_PLACEMENTS : DEFAULT_SMD_DIODE_PLACEMENTS;
  return { ...table[switchFootprint] };
}

// ---------------------------------------------------------------------------
// MCU & USB Template Metadata Catalog
// ---------------------------------------------------------------------------

export interface McuTemplateMeta {
  id: McuTemplateId;
  label: string;
  description: string;
  sheetName?: string;
  sheetFile?: string;
  usesLocalLib?: boolean;
}

export const MCU_TEMPLATE_CATALOG: Record<McuTemplateId, McuTemplateMeta> = {
  none: {
    id: "none",
    label: "None (Matrix Only)",
    description: "Do not add a microcontroller sheet or footprints.",
  },
  stm32f072cbt6: {
    id: "stm32f072cbt6",
    label: "STM32F072CBT6 (LQFP-48)",
    description: "Reasonably simple, well-balanced MCU which has been proven over years of keyboard use. Hand-solderable.",
    sheetName: "MCU-STM32F072CBT6",
    sheetFile: "mcu-stm32f072cbt6.kicad_sch",
  },
  rp2040: {
    id: "rp2040",
    label: "RP2040 (QFN-56)",
    description: "Very powerful and low-cost, but requires tons of external components. Fine-pitch QFP and piles of 0402 components makes this unsuitable for home assembly.",
    sheetName: "MCU-RP2040",
    sheetFile: "mcu-rp2040.kicad_sch",
  },
  ch32x035c8t6: {
    id: "ch32x035c8t6",
    label: "CH32X035C8T6 (LQFP-48, experimental)",
    description: "Extremely simple with very few parts, runs direct from 5V, tons of GPIO. WARNING: QMK support is currently in progress and not yet merged.",
    sheetName: "MCU-CH32X035C8T6",
    sheetFile: "mcu-ch32x035c8t6.kicad_sch",
    usesLocalLib: true,
  },
};

export interface UsbTemplateMeta {
  id: UsbTemplateId;
  label: string;
  description: string;
  sheetName?: string;
  sheetFile?: string;
}

export const USB_TEMPLATE_CATALOG: Record<UsbTemplateId, UsbTemplateMeta> = {
  none: {
    id: "none",
    label: "None",
    description: "Do not add a USB connector sheet or footprints.",
  },
  "usb-type-c-31-m-12": {
    id: "usb-type-c-31-m-12",
    label: "USB-C (HRO TYPE-C-31-M-12)",
    description: "16-pin USB-C receptacle with 5.1k CC resistors, polyfuse, and ESD protection (900-series refdes).",
    sheetName: "USB-TYPE-C-31-M-12",
    sheetFile: "usb-type-c-31-m-12.kicad_sch",
  },
  "usb-udb": {
    id: "usb-udb",
    label: "Unified Daughterboard (JST-SH 4-pin)",
    description: "JST SH 1.0mm 4-pin horizontal connector (J901) for Unified Daughterboard harnesses.",
    sheetName: "USB-UDB",
    sheetFile: "usb-udb.kicad_sch",
  },
};
