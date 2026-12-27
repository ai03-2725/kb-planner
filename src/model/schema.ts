import {
  ALL_SECONDARY_MODES,
  ALL_SWITCH_TYPES,
  type DecimalStr,
  type SecondaryElement,
  type SecondaryMode,
  type SwitchType,
} from "./switchTypes";
import {
  ALL_STABILIZER_TYPES,
  ALL_SWITCH_CUTOUT_STYLES,
  ALL_SWITCH_QUIRKS,
  type StabilizerTypeId,
  type SwitchCutoutStyleId,
  type SwitchQuirkId,
} from "../plate/catalog";

export {
  ALL_SECONDARY_MODES,
  ALL_STABILIZER_TYPES,
  ALL_SWITCH_CUTOUT_STYLES,
  ALL_SWITCH_QUIRKS,
  ALL_SWITCH_TYPES,
  type DecimalStr,
  type SecondaryElement,
  type SecondaryMode,
  type StabilizerTypeId,
  type SwitchCutoutStyleId,
  type SwitchQuirkId,
  type SwitchType,
};

export const TOOL_IDENTIFIER = "ai03-kb-planner" as const;
export const CURRENT_SCHEMA_VERSION = 1 as const;

export type NodeId = string;

export const ALL_KEYTOP_SHADINGS = ["flat", "spherical", "cylindrical"] as const;
export type KeytopShading = (typeof ALL_KEYTOP_SHADINGS)[number];

export const ALL_HOMING_TYPES = ["none", "bar", "dot", "scoop"] as const;
export type HomingType = (typeof ALL_HOMING_TYPES)[number];

export const ALL_LEGEND_FONTS = [
  "google-sans-flex",
  "inter",
  "outfit",
  "line-seed-jp",
  "noto-sans",
] as const;
export type LegendFontId = (typeof ALL_LEGEND_FONTS)[number];

export const ALL_PLATE_OUTLINE_MODES = ["bounding-box", "tight", "none"] as const;
export type PlateOutlineMode = (typeof ALL_PLATE_OUTLINE_MODES)[number];

export const ALL_DXF_LAYER_MODES = ["merged", "separated"] as const;
export type DxfLayerMode = (typeof ALL_DXF_LAYER_MODES)[number];

export interface PlateGenPreferences {
  outlineMode: PlateOutlineMode;
  outlinePaddingMm: DecimalStr;
  concaveFilletMm: DecimalStr;
  convexFilletMm: DecimalStr;
  kerfMm: DecimalStr;
  combineCutouts: boolean;
  dxfLayerMode: DxfLayerMode;
  useLocalGroupOrientation: boolean;
  showKeyOverlay: boolean;
  showStabDirection: boolean;
}

export const ALL_LEGEND_POSITIONS = [
  "top-left",
  "top-center",
  "top-right",
  "center-left",
  "center-center",
  "center-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
  "front-left",
  "front-center",
  "front-right",
] as const;
export type LegendPosition = (typeof ALL_LEGEND_POSITIONS)[number];

export type CollisionMode = "unit" | "keycap" | "none";
export type EmptyGroupBehavior = "ask" | "keep" | "delete";
export type DetailsTab = "physical" | "cosmetic" | "manufacturing";
export type SnapGridMode = "group" | "global" | "none";
export type UiTheme = "light" | "dark";

export interface SnapSettings {
  gridMode: SnapGridMode;
  keyCorners: boolean;
  keyEdges: boolean;
  keyCenters: boolean;
}

export interface KeycapSizeSettings {
  insetX: DecimalStr;
  insetY: DecimalStr;
  insetYLinked: boolean;
  outerCornerRadius: DecimalStr;
  innerCornerRadius: DecimalStr;
  innerRadiusLinked: boolean;
}

export interface GridGeometry extends KeycapSizeSettings {
  pitchX: DecimalStr;
  pitchY: DecimalStr;
}

export interface KeytopSettings {
  sideInset: DecimalStr;
  topInset: DecimalStr;
  bottomInset: DecimalStr;
  cornerRadius: DecimalStr;
  shading: KeytopShading;
}

export interface LegendStyle {
  fontSize?: DecimalStr;
  color?: string;
}

export interface LegendSlot {
  text: string;
  fontSize?: DecimalStr;
  color?: string;
}

export interface GroupNode {
  type: "group";
  id: NodeId;
  parentId: NodeId | null;
  name: string;
  locked: boolean;
  childIds: NodeId[];

  // Physical (zeroed/unused on root group)
  parentOriginX: DecimalStr;
  parentOriginY: DecimalStr;
  rotationOriginX: DecimalStr;
  rotationOriginY: DecimalStr;
  rotationAngle: DecimalStr;
  ignoreCollisions: boolean;

  // Inheritable Grid & Keycap Geometry (complete on root, optional overrides on subgroups)
  geometry?: Partial<GridGeometry>;

  // Cosmetic
  opacity: DecimalStr;
  keycapColor?: string;
  legendFont?: LegendFontId;
  defaultLegendStyle?: LegendStyle;
  positionLegendStyles?: Partial<Record<LegendPosition, LegendStyle>>;
  keytop?: Partial<KeytopSettings>;

  // Manufacturing
  ignoreForManufacturing: boolean;
  switchType?: SwitchType;
  switchCutoutStyle?: SwitchCutoutStyleId;
  stabilizerType?: StabilizerTypeId;
  stabilizerRotation?: DecimalStr;
}

export interface KeyNode {
  type: "key";
  id: NodeId;
  parentId: NodeId;
  locked: boolean;

  // Physical
  x: DecimalStr;
  y: DecimalStr;
  width: DecimalStr;
  height: DecimalStr;
  rotation: DecimalStr;
  secondary?: SecondaryElement;
  keycapSize?: Partial<KeycapSizeSettings>;
  ignoreCollisions: boolean;

  // Cosmetic
  keycapColor?: string;
  opacity: DecimalStr;
  legendFont?: LegendFontId;
  defaultLegendStyle?: LegendStyle;
  legends: Partial<Record<LegendPosition, LegendSlot>>;
  keytop?: Partial<KeytopSettings>;
  homing: HomingType;

  // Manufacturing
  ignoreForManufacturing: boolean;
  switchType?: SwitchType;
  switchCutoutStyle?: SwitchCutoutStyleId;
  stabilizerType?: StabilizerTypeId;
  stabilizerRotation?: DecimalStr;
  disableAutoOrient?: boolean;
  switchQuirks?: SwitchQuirkId[];
}

export type SceneNode = GroupNode | KeyNode;

export interface KeyboardDocument {
  tool: typeof TOOL_IDENTIFIER;
  schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  name: string;
  canvasColor?: string;
  rootGroupId: NodeId;
  nodes: Record<NodeId, SceneNode>;
}

export interface EditorPreferences {
  nudgeStepU: DecimalStr;
  fineNudgeStepU: DecimalStr;
  angleStepDeg: DecimalStr;
  collisionMode: CollisionMode;
  keycapMinClearanceMm: DecimalStr;
  confirmDeleteGroup: boolean;
  acceptKleExportRisksByDefault: boolean;
  emptyGroupBehavior: EmptyGroupBehavior;
  activeDetailsTab: DetailsTab;
  uiTheme: UiTheme;
  layersSidebarOpen: boolean;
  zoomSensitivity: number;
  snap: SnapSettings;
  plateGen: PlateGenPreferences;
}
