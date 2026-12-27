export const TOOL_IDENTIFIER = "ai03-kb-planner" as const;
export const CURRENT_SCHEMA_VERSION = 1 as const;

export type DecimalStr = string;
export type NodeId = string;

export const ALL_KEYTOP_SHADINGS = ["flat", "spherical", "cylindrical"] as const;
export type KeytopShading = (typeof ALL_KEYTOP_SHADINGS)[number];

export const ALL_HOMING_TYPES = ["none", "bar", "dot", "scoop"] as const;
export type HomingType = (typeof ALL_HOMING_TYPES)[number];

export const ALL_SECONDARY_MODES = ["keytop", "stepped"] as const;
export type SecondaryMode = (typeof ALL_SECONDARY_MODES)[number];

export const ALL_LEGEND_FONTS = [
  "google-sans-flex",
  "inter",
  "outfit",
  "line-seed-jp",
  "noto-sans",
] as const;
export type LegendFontId = (typeof ALL_LEGEND_FONTS)[number];

export const ALL_SWITCH_TYPES = [
  "Cherry MX",
  "Kailh Choc V1 (CPG13500)",
  "Kailh Choc V2 (CPG135301)",
  "Gateron Low Profile 2.0",
  "Gateron Low Profile 3.0",
  "Alps SKCM/L",
] as const;
export type SwitchType = (typeof ALL_SWITCH_TYPES)[number];

export const ALL_SWITCH_CUTOUT_STYLES = [
  "mx-14",
  "choc-v1-13.8",
  "choc-v1-14",
  "choc-v2-14",
  "glp2-14",
  "glp3-14",
  "alps-skcm",
] as const;
export type SwitchCutoutStyleId = (typeof ALL_SWITCH_CUTOUT_STYLES)[number];

export const ALL_STABILIZER_TYPES = [
  "none",
  "mx-basic",
  "mx-small",
  "mx-spec",
  "alps-aek",
  "alps-at101",
] as const;
export type StabilizerTypeId = (typeof ALL_STABILIZER_TYPES)[number];

export const ALL_SWITCH_QUIRKS = ["mx-6u-offcenter"] as const;
export type SwitchQuirkId = (typeof ALL_SWITCH_QUIRKS)[number];

export const ALL_PLATE_OUTLINE_MODES = ["bounding-box", "tight", "none"] as const;
export type PlateOutlineMode = (typeof ALL_PLATE_OUTLINE_MODES)[number];

export interface PlateGenPreferences {
  outlineMode: PlateOutlineMode;
  outlinePaddingMm: DecimalStr;
  concaveFilletMm: DecimalStr;
  convexFilletMm: DecimalStr;
  kerfMm: DecimalStr;
  combineCutouts: boolean;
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

export interface SecondaryElement {
  mode: SecondaryMode;
  width: DecimalStr;
  height: DecimalStr;
  offsetX: DecimalStr;
  offsetY: DecimalStr;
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
