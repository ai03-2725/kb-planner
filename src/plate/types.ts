import type { PrecDecimalValue } from "../engine/decimal";
import type { NodeId, PlateOutlineMode } from "../model/schema";
import type { SecondaryElement, SwitchType } from "../model/switchTypes";
import type { ContourPath, Point2D, Rect2D } from "../render/types";
import type {
  StabilizerTypeId,
  SwitchCutoutStyleId,
  SwitchQuirkId,
} from "./catalog";

/**
 * A closed 2D polygon in Y-down physical millimeters.
 * Convention:
 * - Cutout hole polygons are wound clockwise (signed area > 0 in Y-down).
 * - Nested floating island polygons (solid material inside a hole) are wound
 *   counter-clockwise (signed area < 0 in Y-down).
 */
export type Poly2D = Point2D[];

export interface CutoutGeneratorContext {
  widthU: PrecDecimalValue;
  heightU: PrecDecimalValue;
  /** Effective horizontal key span in U after auto-orient (`heightU` when autoOriented, else `widthU`). */
  effectiveWidthU: PrecDecimalValue;
  /** Effective vertical key span in U after auto-orient (`widthU` when autoOriented, else `heightU`). */
  effectiveHeightU: PrecDecimalValue;
  /** True when `!disableAutoOrient && heightU > widthU` (compared in unit space). */
  autoOriented: boolean;
  /** Per-key/inherited switch rotation relative to the key (applied after auto-orient), in degrees CW. */
  switchRotationDeg?: PrecDecimalValue;
  /** Per-key/inherited stabilizer rotation relative to the key, in degrees CW. */
  stabilizerRotationDeg?: PrecDecimalValue;
  pitchXMm: PrecDecimalValue;
  pitchYMm: PrecDecimalValue;
  secondary?: SecondaryElement;
  quirks: ReadonlySet<SwitchQuirkId>;
}

export interface CutoutGenerator {
  /**
   * Generates zero or more nominal, unfilleted closed Y-down mm polygons
   * centered on the key's base element center `(0, 0)`.
   */
  generate(ctx: CutoutGeneratorContext): Poly2D[];
}

export interface SwitchCutoutStyleCatalogEntry {
  label: string;
  description: string;
  switchTypes: readonly SwitchType[];
  generator: CutoutGenerator;
}

export interface SwitchCutoutStyleDef extends SwitchCutoutStyleCatalogEntry {
  id: SwitchCutoutStyleId;
}

export type StabilizerWireSide = "south" | "north" | "east" | "west";

export interface StabilizerCatalogEntry {
  label: string;
  description: string;
  switchTypes: readonly SwitchType[];
  /** Side of the switch where the stabilizer wire sits at 0° rotation (defaults to `"south"` / +Y). */
  wireSide?: StabilizerWireSide;
  generator: CutoutGenerator;
}

export interface StabilizerDef extends StabilizerCatalogEntry {
  id: StabilizerTypeId;
}

export interface SwitchQuirkCatalogEntry {
  id: string;
  title: string;
  description: string;
  applicableSwitchTypes: readonly SwitchType[];
  isApplicable: (ctx: {
    switchType: SwitchType;
    widthU: PrecDecimalValue;
    heightU: PrecDecimalValue;
    autoOriented: boolean;
    secondary?: SecondaryElement;
  }) => boolean;
  conflictsWith?: readonly string[];
}

export interface SwitchQuirkDef extends SwitchQuirkCatalogEntry {
  id: SwitchQuirkId;
  conflictsWith?: readonly SwitchQuirkId[];
}

export interface PlateBuildOptions {
  targetGroupId: NodeId;
  outlineMode: PlateOutlineMode;
  outlinePaddingMm: number;
  concaveFilletMm: number;
  convexFilletMm: number;
  kerfMm: number;
  combineCutouts: boolean;
  useLocalGroupOrientation: boolean;
}

export type PlateCutoutCategory = "switch" | "stabilizer" | "combined";

export interface PlateCutoutContour {
  id: string;
  category: PlateCutoutCategory;
  /** Hole contour in plate material vs. nested floating island contour inside a hole. */
  role: "hole" | "island";
  contour: ContourPath;
  aabb: Rect2D;
  sourceKeyId?: NodeId;
  overhanging: boolean;
}

export interface PlateKeyOverlayInfo {
  keyId: NodeId;
  stemCenterMm: Point2D;
  /** Effective world/plate rotation of the key in degrees CW. */
  rotationDeg: number;
  /** True when this key produced at least one stabilizer cutout. */
  hasStabilizer: boolean;
  /** Center point of the stabilizer assembly in plate mm (defaults to stemCenterMm). */
  stabilizerCenterMm?: Point2D;
  /** Effective stabilizer wire direction angle in degrees CW (0° = south/+Y). */
  stabilizerWireAngleDeg: number;
  /** Keycap skirt contours in the active plate coordinate frame. */
  keycapContours: ContourPath[];
  /** Unit bounds contours in the active plate coordinate frame. */
  unitContours: ContourPath[];
}

export type PlateDiagnosticSeverity = "warning" | "info";

export interface PlateDiagnostic {
  code:
    | "overhanging-cutouts"
    | "clamped-fillets"
    | "collapsed-kerf"
    | "floating-islands";
  severity: PlateDiagnosticSeverity;
  message: string;
  count: number;
}

export interface PlateBuildResult {
  targetGroupId: NodeId;
  includedKeyCount: number;
  excludedKeyCount: number;
  /** Whether the target group had non-zero cumulative rotation and was unrotated into local frame. */
  usedLocalOrientation: boolean;
  /** True when the target non-root group has a non-zero cumulative rotation. */
  targetGroupIsRotated: boolean;
  combineCutouts: boolean;
  outlineMode: PlateOutlineMode;
  /** Sharp, un-kerfed reference outer plate contours (empty when outlineMode === "none"). */
  outlines: ContourPath[];
  /** Filleted, kerf-compensated switch / stabilizer / combined cutout contours. */
  cutouts: PlateCutoutContour[];
  /** Bounding box of all outlines (or cutouts if outlineMode === "none") in plate mm. */
  boundsMm: Rect2D | null;
  /** Bounding box of unit bounds (reference plate dimensions) in plate mm. */
  referenceBoundsMm: Rect2D | null;
  /** Per-key overlay info in the active plate frame for interactive preview. */
  keyOverlays: PlateKeyOverlayInfo[];
  diagnostics: PlateDiagnostic[];
}
