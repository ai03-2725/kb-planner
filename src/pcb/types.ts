import type {
  DiodeDirection,
  DiodeFootprintId,
  DiodePlacementSpec,
  McuTemplateId,
  NodeId,
  PcbGenSettings,
  PcbSide,
  PcbSwitchFootprintId,
  UsbTemplateId,
} from "../model/schema";
import type { ContourPath, Point2D, Rect2D } from "../render/types";

// ---------------------------------------------------------------------------
// 2D Footprint Preview Geometry (for Board Preview & Diode Placement Editor)
// ---------------------------------------------------------------------------

export interface FootprintPreviewPad {
  number: string;
  type: "smd" | "thru_hole" | "np_thru_hole" | string;
  shape: "circle" | "rect" | "roundrect" | "oval" | string;
  x: number;
  y: number;
  rot: number;
  w: number;
  h: number;
  drillW: number;
  drillH: number;
  layers: string[];
}

export type FootprintPreviewShape =
  | { kind: "rect"; layer: string; x1: number; y1: number; x2: number; y2: number }
  | { kind: "line"; layer: string; x1: number; y1: number; x2: number; y2: number }
  | { kind: "circle"; layer: string; cx: number; cy: number; r: number }
  | { kind: "poly"; layer: string; pts: [number, number][] };

export interface FootprintPreviewGeometry {
  pads: FootprintPreviewPad[];
  shapes: FootprintPreviewShape[];
}

export interface TemplatePreviewFootprint {
  ref: string;
  lib: string;
  layer: string;
  x: number;
  y: number;
  rot: number;
  w: number;
  h: number;
}

// ---------------------------------------------------------------------------
// Bundled Lazy-Loaded Asset Payloads (`public/pcb-assets/*.json`)
// ---------------------------------------------------------------------------

export interface MxV2iSnapshotAsset {
  schemaVersion: number;
  remoteUrl: string;
  commitSha: string;
  footprints: Record<string, string>;
  previews: Record<string, FootprintPreviewGeometry>;
  workingTreeFiles: Record<string, string>;
  submoduleGitFiles: Record<string, string>;
}

export interface KicadStdAssets {
  schemaVersion: number;
  symbols: Record<string, string>;
  footprints: Record<string, string>;
  previews: Record<string, FootprintPreviewGeometry>;
}

export interface TemplateSliceAsset {
  id: string;
  sheetName: string;
  sheetFile: string;
  sourceRootUuid: string;
  sourceSheetUuid: string;
  schematic: string;
  pcbFootprints: string[];
  pcbRouting: string[];
  previewFootprints: TemplatePreviewFootprint[];
}

export interface PcbTemplatesAsset {
  schemaVersion: number;
  baseProjectJson: Record<string, unknown>;
  gitignore: string;
  localLibSym: string;
  pcbPreamble: string;
  mcu: Record<Exclude<McuTemplateId, "none">, TemplateSliceAsset>;
  usb: Record<Exclude<UsbTemplateId, "none">, TemplateSliceAsset>;
}

export interface PcbPreviewBundle {
  schemaVersion: number;
  mxV2i: Record<string, FootprintPreviewGeometry>;
  diodes: Record<string, FootprintPreviewGeometry>;
  mcu: Record<Exclude<McuTemplateId, "none">, TemplatePreviewFootprint[]>;
  usb: Record<Exclude<UsbTemplateId, "none">, TemplatePreviewFootprint[]>;
}

export interface LoadedPcbAssets {
  mxV2i: MxV2iSnapshotAsset;
  kicadStd: KicadStdAssets;
  templates: PcbTemplatesAsset;
}

// ---------------------------------------------------------------------------
// Matrix & PCB Placement Plan
// ---------------------------------------------------------------------------

export interface PlacedSwitch {
  ref: string;
  sourceKeyIds: NodeId[];
  /** Physical position in board-relative mm (pre-board-offset; Y-down). */
  xMm: number;
  yMm: number;
  /** Effective clockwise rotation in Y-down kb-planner convention. */
  rotationCwDeg: number;
  footprintId: PcbSwitchFootprintId;
  kicadFootprint: string;
  flipToBottom: boolean;
  /** True for dummy mechanical-only switches (e.g. MX Big-Ass Enter upper 1.5U switch). */
  isDummy: boolean;
  matrixRow?: number;
  matrixCol?: number;
  /** Reference of the diode (`D1`, etc.) this switch connects to, or null if dummy. */
  diodeRef: string | null;
}

export interface PlacedDiode {
  ref: string;
  matrixRow: number;
  matrixCol: number;
  /** Reference of the canonical owning switch (`SW1`, etc.). */
  ownerSwitchRef: string;
  ownerKeyId: NodeId;
  footprintId: DiodeFootprintId;
  kicadFullId: string;
  /** Physical position in board-relative mm (pre-board-offset; Y-down). */
  xMm: number;
  yMm: number;
  /** KiCad board-space rotation in degrees CCW. */
  kicadRotationDeg: number;
  side: PcbSide;
  /** Switch-local spec used to derive this placement. */
  spec: DiodePlacementSpec;
}

export interface PlacedStabilizer {
  ref: string;
  sourceKeyIds: NodeId[];
  kicadFootprint: string;
  hasEdgeCuts: boolean;
  /** Physical position in board-relative mm (pre-board-offset; Y-down). */
  xMm: number;
  yMm: number;
  /** Effective clockwise rotation in Y-down kb-planner convention. */
  rotationCwDeg: number;
}

export interface PcbKeyBoundOverlay {
  keyId: NodeId;
  stemCenterMm: Point2D;
  rotationCwDeg: number;
  unitPolygons: Point2D[][];
  unitContours: ContourPath[];
  keycapContours: ContourPath[];
  matrixRow?: number;
  matrixCol?: number;
  footprintId: PcbSwitchFootprintId;
  diodeDirection: DiodeDirection;
}

export type PcbDiagnosticSeverity = "error" | "warning";

export type PcbDiagnosticCode =
  | "unassigned-matrix"
  | "mixed-diode-direction"
  | "coincident-different-matrix"
  | "coincident-incompatible-footprint"
  | "shared-matrix-coord"
  | "overlapping-edge-cuts-stabs";

export interface PcbDiagnostic {
  code: PcbDiagnosticCode;
  severity: PcbDiagnosticSeverity;
  message: string;
  keyIds: NodeId[];
  matrixCoord?: { row: number; col: number };
}

export interface PcbMatrixPlan {
  targetGroupId: NodeId;
  includedKeyCount: number;
  excludedKeyCount: number;
  usedLocalOrientation: boolean;
  targetGroupIsRotated: boolean;
  /** Effective diode direction when uniform across all included keys (defaults to "col2row"). */
  diodeDirection: DiodeDirection;
  /** Board offset added to normalized coordinates so top-left unit bound sits at `(22.225, 22.225)` mm. */
  boardOffsetMm: Point2D;
  /** Matrix unit-bounds AABB in board-relative mm (pre-board-offset). */
  matrixBoundsMm: Rect2D | null;
  /** Distinct switch footprints actually used by keys in this target group. */
  usedSwitchFootprints: PcbSwitchFootprintId[];
  switches: PlacedSwitch[];
  diodes: PlacedDiode[];
  stabilizers: PlacedStabilizer[];
  keyOverlays: PcbKeyBoundOverlay[];
  /** Sorted unique row indices present in wired switches. */
  rows: number[];
  /** Sorted unique column indices present in wired switches. */
  cols: number[];
  /** Groups of keys sharing the exact same `(matrixRow, matrixCol)` at distinct positions. */
  sharedCoordGroups: Array<{
    row: number;
    col: number;
    keyIds: NodeId[];
  }>;
  diagnostics: PcbDiagnostic[];
  hasBlockingErrors: boolean;
  settings: PcbGenSettings;
}

export interface PcbProjectExportResult {
  zipBytes: Uint8Array;
  zipFilename: string;
  projectSlug: string;
  switchCount: number;
  diodeCount: number;
  stabilizerCount: number;
  rowCount: number;
  colCount: number;
  plan: PcbMatrixPlan;
}
