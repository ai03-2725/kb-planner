import {
  DEFAULT_STABILIZER_TYPE,
  DEFAULT_SWITCH_CUTOUT_STYLE,
  isValidStabilizerTypeForSwitch,
  isValidSwitchCutoutStyleForSwitch,
  STABILIZER_TYPES_BY_SWITCH,
  SWITCH_CUTOUT_STYLES_BY_SWITCH,
} from "../plate/catalog";
import {
  DEFAULT_PCB_SWITCH_FOOTPRINT,
  isValidPcbSwitchFootprintForSwitch,
  PCB_SWITCH_FOOTPRINTS_BY_SWITCH,
} from "../pcb/catalog";
import {
  CURRENT_SCHEMA_VERSION,
  TOOL_IDENTIFIER,
  type DecimalStr,
  type DiodeDirection,
  type EditorPreferences,
  type GridGeometry,
  type GroupNode,
  type KeyboardDocument,
  type KeyNode,
  type KeytopSettings,
  type LegendFontId,
  type NodeId,
  type PcbGenSettings,
  type PlateGenPreferences,
  type SecondaryElement,
  type SwitchQuirkId,
  type SwitchType,
} from "./schema";

export {
  DEFAULT_PCB_SWITCH_FOOTPRINT,
  DEFAULT_STABILIZER_TYPE,
  DEFAULT_SWITCH_CUTOUT_STYLE,
  isValidPcbSwitchFootprintForSwitch,
  isValidStabilizerTypeForSwitch,
  isValidSwitchCutoutStyleForSwitch,
  PCB_SWITCH_FOOTPRINTS_BY_SWITCH,
  STABILIZER_TYPES_BY_SWITCH,
  SWITCH_CUTOUT_STYLES_BY_SWITCH,
};

export const DEFAULT_GRID_GEOMETRY: GridGeometry = {
  pitchX: "19.05",
  pitchY: "19.05",
  insetX: "0.475",
  insetY: "0.475",
  insetYLinked: true,
  outerCornerRadius: "0.5",
  innerCornerRadius: "0.5",
  innerRadiusLinked: true,
};

export const DEFAULT_KEYTOP_SETTINGS: KeytopSettings = {
  sideInset: "2.6",
  topInset: "0.5",
  bottomInset: "3.5136",
  cornerRadius: "1.325",
  shading: "flat",
};

export interface KeytopPreset {
  id: string;
  label: string;
  sideInset: DecimalStr;
  topInset: DecimalStr;
  bottomInset: DecimalStr;
  cornerRadius: DecimalStr;
}

export const KEYTOP_PRESETS: readonly KeytopPreset[] = [
  {
    id: "default",
    label: "Default (for 19.05mm unit size, 0.475mm keycap inset)",
    sideInset: "2.6",
    topInset: "0.5",
    bottomInset: "3.5136",
    cornerRadius: "1.325",
  },
  {
    id: "cherry",
    label: "Cherry (for 19.05mm unit size, 0.475mm keycap inset)",
    sideInset: "3",
    topInset: "0.5",
    bottomInset: "3.6",
    cornerRadius: "1.375",
  },
];

export const DEFAULT_CANVAS_COLOR = "#1e1e1e";
export const DEFAULT_KEYCAP_COLOR = "#e2e6ec";
export const DEFAULT_LEGEND_COLOR = "#1e2430";
export const DEFAULT_LEGEND_FONT_SIZE: DecimalStr = "3.4";
export const DEFAULT_LEGEND_FONT: LegendFontId = "google-sans-flex";
export const DEFAULT_SWITCH_TYPE: SwitchType = "Cherry MX";
export const DEFAULT_SWITCH_ROTATION: DecimalStr = "0";
export const DEFAULT_STABILIZER_ROTATION: DecimalStr = "0";
export const DEFAULT_DIODE_DIRECTION: DiodeDirection = "col2row";

export const DEFAULT_PCB_GEN_SETTINGS: PcbGenSettings = {
  mcuTemplate: "stm32f072cbt6",
  usbTemplate: "usb-type-c-31-m-12",
  diodeFootprint: "sod-123",
  edgeCutsEnabled: true,
  edgeCutsPaddingMm: "2",
  useLocalGroupOrientation: true,
  deduplicateSwitches: true,
  deduplicateStabilizers: true,
};

export function resolvePcbGenSettings(
  partial?: Partial<PcbGenSettings>,
): PcbGenSettings {
  return {
    mcuTemplate: partial?.mcuTemplate ?? DEFAULT_PCB_GEN_SETTINGS.mcuTemplate,
    usbTemplate: partial?.usbTemplate ?? DEFAULT_PCB_GEN_SETTINGS.usbTemplate,
    diodeFootprint: partial?.diodeFootprint ?? DEFAULT_PCB_GEN_SETTINGS.diodeFootprint,
    edgeCutsEnabled: partial?.edgeCutsEnabled ?? DEFAULT_PCB_GEN_SETTINGS.edgeCutsEnabled,
    edgeCutsPaddingMm: partial?.edgeCutsPaddingMm ?? DEFAULT_PCB_GEN_SETTINGS.edgeCutsPaddingMm,
    useLocalGroupOrientation:
      partial?.useLocalGroupOrientation ?? DEFAULT_PCB_GEN_SETTINGS.useLocalGroupOrientation,
    deduplicateSwitches:
      partial?.deduplicateSwitches ?? DEFAULT_PCB_GEN_SETTINGS.deduplicateSwitches,
    deduplicateStabilizers:
      partial?.deduplicateStabilizers ?? DEFAULT_PCB_GEN_SETTINGS.deduplicateStabilizers,
    ...(partial?.diodePlacements
      ? { diodePlacements: structuredClone(partial.diodePlacements) }
      : {}),
  };
}

export function normalizeSwitchQuirks(
  quirks?: readonly SwitchQuirkId[],
): SwitchQuirkId[] | undefined {
  if (!quirks || quirks.length === 0) return undefined;
  return Array.from(new Set(quirks)).sort();
}

export const DEFAULT_PLATE_GEN_PREFERENCES: PlateGenPreferences = {
  outlineMode: "bounding-box",
  outlinePaddingMm: "0",
  concaveFilletMm: "0.5",
  convexFilletMm: "0.25",
  kerfMm: "0",
  combineCutouts: false,
  dxfLayerMode: "merged",
  useLocalGroupOrientation: true,
  showKeyOverlay: true,
  showStabDirection: true,
};
export const MIN_ZOOM_SENSITIVITY = 0.1;
export const MAX_ZOOM_SENSITIVITY = 2.0;
export const ZOOM_SENSITIVITY_STEP = 0.1;
export const DEFAULT_ZOOM_SENSITIVITY = 1.0;

export const DEFAULT_EDITOR_PREFERENCES: EditorPreferences = {
  nudgeStepU: "0.25",
  fineNudgeStepU: "0.05",
  angleStepDeg: "15",
  collisionMode: "unit",
  keycapMinClearanceMm: "0.35",
  confirmDeleteGroup: true,
  acceptKleExportRisksByDefault: false,
  emptyGroupBehavior: "ask",
  activeDetailsTab: "physical",
  uiTheme: "light",
  layersSidebarOpen: true,
  zoomSensitivity: DEFAULT_ZOOM_SENSITIVITY,
  snap: {
    gridMode: "group",
    keyCorners: true,
    keyEdges: true,
    keyCenters: true,
  },
  plateGen: { ...DEFAULT_PLATE_GEN_PREFERENCES },
};

export interface PitchPreset {
  id: string;
  label: string;
  pitchX: DecimalStr;
  pitchY: DecimalStr;
}

export const PITCH_PRESETS: readonly PitchPreset[] = [
  { id: "standard", label: "19.05 mm (Standard)", pitchX: "19.05", pitchY: "19.05" },
  { id: "choc-v1-wide", label: "18.00 x 17.00 mm (Choc V1 Wide)", pitchX: "18", pitchY: "17" },
  { id: "metric", label: "19.00 mm (Metric Alternative)", pitchX: "19", pitchY: "19" },
  { id: "356-mini", label: "18.90 mm (356 Mini)", pitchX: "18.9", pitchY: "18.9" },
];

export interface KeycapInsetPreset {
  id: string;
  label: string;
  insetX: DecimalStr;
  insetY: DecimalStr;
}

export const KEYCAP_INSET_PRESETS: readonly KeycapInsetPreset[] = [
  { id: "standard", label: "0.475 mm (Standard)", insetX: "0.475", insetY: "0.475" },
  { id: "choc-narrow", label: "0.25 mm (Choc Narrow Keypitch)", insetX: "0.25", insetY: "0.25" },
];

export type SpecialKeyPresetId =
  | "iso-enter"
  | "big-ass-enter"
  | "stepped-caps"
  | "center-stepped-1.5u";

export interface SpecialKeyPreset {
  id: SpecialKeyPresetId;
  label: string;
  description: string;
  width: DecimalStr;
  height: DecimalStr;
  secondary: SecondaryElement;
  defaultLegend?: string;
}

export const SPECIAL_KEY_PRESETS: readonly SpecialKeyPreset[] = [
  {
    id: "iso-enter",
    label: "ISO Enter",
    description: "1.25×2U base with 1.5×1U top keytop extension",
    width: "1.25",
    height: "2",
    secondary: {
      mode: "keytop",
      width: "1.5",
      height: "1",
      offsetX: "-0.25",
      offsetY: "0",
    },
    defaultLegend: "Enter",
  },
  {
    id: "big-ass-enter",
    label: "Big-Ass Enter",
    description: "1.5×2U base with 2.25×1U bottom keytop extension",
    width: "1.5",
    height: "2",
    secondary: {
      mode: "keytop",
      width: "2.25",
      height: "1",
      offsetX: "-0.75",
      offsetY: "1",
    },
    defaultLegend: "Enter",
  },
  {
    id: "stepped-caps",
    label: "Stepped Caps Lock",
    description: "1.25×1U raised base with 1.75×1U stepped-down skirt",
    width: "1.25",
    height: "1",
    secondary: {
      mode: "stepped",
      width: "1.75",
      height: "1",
      offsetX: "0",
      offsetY: "0",
    },
    defaultLegend: "Caps Lock",
  },
  {
    id: "center-stepped-1.5u",
    label: "Center-Stepped 1.5U",
    description: "1×1U centered raised base with 1.5×1U stepped-down skirt",
    width: "1",
    height: "1",
    secondary: {
      mode: "stepped",
      width: "1.5",
      height: "1",
      offsetX: "-0.25",
      offsetY: "0",
    },
  },
];

let fallbackCounter = 0;

export function createNodeId(prefix = "node"): NodeId {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  fallbackCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${fallbackCounter.toString(36)}`;
}

export function createRootGroup(id: NodeId = "root"): GroupNode {
  return {
    type: "group",
    id,
    parentId: null,
    name: "Keyboard",
    locked: false,
    childIds: [],
    parentOriginX: "0",
    parentOriginY: "0",
    rotationOriginX: "0",
    rotationOriginY: "0",
    rotationAngle: "0",
    ignoreCollisions: false,
    geometry: { ...DEFAULT_GRID_GEOMETRY },
    opacity: "1",
    keycapColor: DEFAULT_KEYCAP_COLOR,
    legendFont: DEFAULT_LEGEND_FONT,
    defaultLegendStyle: {
      fontSize: DEFAULT_LEGEND_FONT_SIZE,
      color: DEFAULT_LEGEND_COLOR,
    },
    positionLegendStyles: {},
    keytop: { ...DEFAULT_KEYTOP_SETTINGS },
    ignoreForManufacturing: false,
    switchType: DEFAULT_SWITCH_TYPE,
    switchCutoutStyle: DEFAULT_SWITCH_CUTOUT_STYLE[DEFAULT_SWITCH_TYPE],
    switchRotation: DEFAULT_SWITCH_ROTATION,
    pcbFootprintType: DEFAULT_PCB_SWITCH_FOOTPRINT[DEFAULT_SWITCH_TYPE],
    stabilizerType: DEFAULT_STABILIZER_TYPE[DEFAULT_SWITCH_TYPE],
    stabilizerRotation: DEFAULT_STABILIZER_ROTATION,
    diodeDirection: DEFAULT_DIODE_DIRECTION,
  };
}

export function createEmptyDocument(name = "Untitled Keyboard"): KeyboardDocument {
  const root = createRootGroup("root");
  return {
    tool: TOOL_IDENTIFIER,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    name,
    rootGroupId: root.id,
    nodes: {
      [root.id]: root,
    },
  };
}

export function createGroupNode(
  parentId: NodeId,
  name: string,
  overrides: Partial<Omit<GroupNode, "type" | "parentId" | "name">> = {},
): GroupNode {
  return {
    type: "group",
    id: overrides.id ?? createNodeId("grp"),
    parentId,
    name,
    locked: overrides.locked ?? false,
    childIds: overrides.childIds ? [...overrides.childIds] : [],
    parentOriginX: overrides.parentOriginX ?? "0",
    parentOriginY: overrides.parentOriginY ?? "0",
    rotationOriginX: overrides.rotationOriginX ?? "0",
    rotationOriginY: overrides.rotationOriginY ?? "0",
    rotationAngle: overrides.rotationAngle ?? "0",
    ignoreCollisions: overrides.ignoreCollisions ?? false,
    geometry: overrides.geometry ? { ...overrides.geometry } : undefined,
    opacity: overrides.opacity ?? "1",
    keycapColor: overrides.keycapColor,
    legendFont: overrides.legendFont,
    defaultLegendStyle: overrides.defaultLegendStyle
      ? { ...overrides.defaultLegendStyle }
      : undefined,
    positionLegendStyles: overrides.positionLegendStyles
      ? { ...overrides.positionLegendStyles }
      : undefined,
    keytop: overrides.keytop ? { ...overrides.keytop } : undefined,
    ignoreForManufacturing: overrides.ignoreForManufacturing ?? false,
    switchType: overrides.switchType,
    switchCutoutStyle: overrides.switchCutoutStyle,
    switchRotation: overrides.switchRotation,
    pcbFootprintType: overrides.pcbFootprintType,
    stabilizerType: overrides.stabilizerType,
    stabilizerRotation: overrides.stabilizerRotation,
    diodeDirection: overrides.diodeDirection,
  };
}

export function createKeyNode(
  parentId: NodeId,
  overrides: Partial<Omit<KeyNode, "type" | "parentId">> = {},
): KeyNode {
  return {
    type: "key",
    id: overrides.id ?? createNodeId("key"),
    parentId,
    locked: overrides.locked ?? false,
    x: overrides.x ?? "0",
    y: overrides.y ?? "0",
    width: overrides.width ?? "1",
    height: overrides.height ?? "1",
    rotation: overrides.rotation ?? "0",
    secondary: overrides.secondary ? { ...overrides.secondary } : undefined,
    keycapSize: overrides.keycapSize ? { ...overrides.keycapSize } : undefined,
    ignoreCollisions: overrides.ignoreCollisions ?? false,
    keycapColor: overrides.keycapColor,
    opacity: overrides.opacity ?? "1",
    legendFont: overrides.legendFont,
    defaultLegendStyle: overrides.defaultLegendStyle
      ? { ...overrides.defaultLegendStyle }
      : undefined,
    legends: overrides.legends ? structuredClone(overrides.legends) : {},
    keytop: overrides.keytop ? { ...overrides.keytop } : undefined,
    homing: overrides.homing ?? "none",
    ignoreForManufacturing: overrides.ignoreForManufacturing ?? false,
    switchType: overrides.switchType,
    switchCutoutStyle: overrides.switchCutoutStyle,
    switchRotation: overrides.switchRotation,
    pcbFootprintType: overrides.pcbFootprintType,
    stabilizerType: overrides.stabilizerType,
    stabilizerRotation: overrides.stabilizerRotation,
    ...(overrides.disableAutoOrient ? { disableAutoOrient: true } : {}),
    ...(normalizeSwitchQuirks(overrides.switchQuirks)
      ? { switchQuirks: normalizeSwitchQuirks(overrides.switchQuirks) }
      : {}),
    ...(overrides.matrixRow !== undefined ? { matrixRow: overrides.matrixRow } : {}),
    ...(overrides.matrixCol !== undefined ? { matrixCol: overrides.matrixCol } : {}),
  };
}

export function createSpecialKeyNode(
  parentId: NodeId,
  presetId: SpecialKeyPresetId,
  x: DecimalStr = "0",
  y: DecimalStr = "0",
): KeyNode {
  const preset = SPECIAL_KEY_PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    throw new Error(`Unknown special key preset: ${presetId}`);
  }
  return createKeyNode(parentId, {
    x,
    y,
    width: preset.width,
    height: preset.height,
    secondary: { ...preset.secondary },
    legends: preset.defaultLegend
      ? { "top-left": { text: preset.defaultLegend } }
      : {},
  });
}
