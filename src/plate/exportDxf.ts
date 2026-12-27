import type { DxfLayerMode } from "../model/schema";
import type { ContourPath } from "../render/types";
import type { PlateBuildResult } from "./types";

export interface ExportPlateDxfOptions {
  /**
   * Controls DXF layer organization:
   * - `"merged"` (default): emits all geometry onto a single `0` layer (cleanest for Fusion 360 and similar CAD importers).
   * - `"separated"`: emits semantic layers (`OUTLINE`, plus `CUTOUTS` when combined or `SWITCHES` / `STABILIZERS` when separate).
   */
  layerMode?: DxfLayerMode;
}

const RAD_TO_DEG = 180 / Math.PI;

function fmt(n: number): string {
  const cleaned = Math.abs(n) < 1e-9 ? 0 : n;
  return Number(cleaned.toFixed(6)).toString();
}

function normDeg360(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  if (Math.abs(a - 360) < 1e-9 || Math.abs(a) < 1e-9) return 0;
  return a;
}

function pushPair(lines: string[], code: number, value: string | number): void {
  lines.push(String(code), String(value));
}

function emitLayerDef(lines: string[], name: string, aciColor: number): void {
  pushPair(lines, 0, "LAYER");
  pushPair(lines, 2, name);
  pushPair(lines, 70, 0);
  pushPair(lines, 62, aciColor);
  pushPair(lines, 6, "CONTINUOUS");
}

/**
 * Emits a `ContourPath` (Y-down mm) into DXF `LINE` and `ARC` entities in Y-up mm
 * (`y_dxf = -y_kbplan`), preserving the exact `(0, 0)` layout origin.
 */
function emitContourEntities(lines: string[], contour: ContourPath, layer: string): void {
  for (const seg of contour.segments) {
    if (seg.type === "line") {
      pushPair(lines, 0, "LINE");
      pushPair(lines, 8, layer);
      pushPair(lines, 10, fmt(seg.from.x));
      pushPair(lines, 20, fmt(-seg.from.y));
      pushPair(lines, 30, "0");
      pushPair(lines, 11, fmt(seg.to.x));
      pushPair(lines, 21, fmt(-seg.to.y));
      pushPair(lines, 31, "0");
    } else {
      // DXF ARC always sweeps CCW in Y-up from startAngle (50) to endAngle (51).
      // Under y -> -y reflection:
      // - Y-down CW arc (anticlockwise === false) maps to Y-up CCW from (-endAngle) to (-startAngle).
      // - Y-down CCW arc (anticlockwise === true) maps to Y-up CCW from (-startAngle) to (-endAngle).
      const startDegYDown = seg.startAngle * RAD_TO_DEG;
      const endDegYDown = seg.endAngle * RAD_TO_DEG;
      const dxfStart = seg.anticlockwise
        ? normDeg360(-startDegYDown)
        : normDeg360(-endDegYDown);
      const dxfEnd = seg.anticlockwise
        ? normDeg360(-endDegYDown)
        : normDeg360(-startDegYDown);

      pushPair(lines, 0, "ARC");
      pushPair(lines, 8, layer);
      pushPair(lines, 10, fmt(seg.center.x));
      pushPair(lines, 20, fmt(-seg.center.y));
      pushPair(lines, 30, "0");
      pushPair(lines, 40, fmt(seg.radius));
      pushPair(lines, 50, fmt(dxfStart));
      pushPair(lines, 51, fmt(dxfEnd));
    }
  }
}

/**
 * Serializes a built plate into an AutoCAD R12-compatible metric ASCII DXF file
 * with `$INSUNITS = 4` (mm), `$MEASUREMENT = 1` (metric), configurable layer
 * organization (`"merged"` single layer by default, or `"separated"` semantic layers),
 * exact `LINE` + `ARC` entities, and synchronized `(0, 0)` origin (Y-flipped to Y-up).
 */
export function exportPlateDxf(
  plate: PlateBuildResult,
  options: ExportPlateDxfOptions = {},
): string {
  const layerMode: DxfLayerMode = options.layerMode ?? "merged";
  const lines: string[] = [];

  // HEADER
  pushPair(lines, 0, "SECTION");
  pushPair(lines, 2, "HEADER");
  pushPair(lines, 9, "$ACADVER");
  pushPair(lines, 1, "AC1009");
  pushPair(lines, 9, "$INSUNITS");
  pushPair(lines, 70, 4); // Millimeters
  pushPair(lines, 9, "$MEASUREMENT");
  pushPair(lines, 70, 1); // Metric

  if (plate.boundsMm) {
    pushPair(lines, 9, "$EXTMIN");
    pushPair(lines, 10, fmt(plate.boundsMm.minX));
    pushPair(lines, 20, fmt(-plate.boundsMm.maxY));
    pushPair(lines, 30, "0");
    pushPair(lines, 9, "$EXTMAX");
    pushPair(lines, 10, fmt(plate.boundsMm.maxX));
    pushPair(lines, 20, fmt(-plate.boundsMm.minY));
    pushPair(lines, 30, "0");
  }
  pushPair(lines, 0, "ENDSEC");

  // TABLES (LTYPE + LAYER)
  pushPair(lines, 0, "SECTION");
  pushPair(lines, 2, "TABLES");

  pushPair(lines, 0, "TABLE");
  pushPair(lines, 2, "LTYPE");
  pushPair(lines, 70, 1);
  pushPair(lines, 0, "LTYPE");
  pushPair(lines, 2, "CONTINUOUS");
  pushPair(lines, 70, 0);
  pushPair(lines, 3, "Solid line");
  pushPair(lines, 72, 65);
  pushPair(lines, 73, 0);
  pushPair(lines, 40, "0");
  pushPair(lines, 0, "ENDTAB");

  pushPair(lines, 0, "TABLE");
  pushPair(lines, 2, "LAYER");
  if (layerMode === "merged") {
    pushPair(lines, 70, 1);
    emitLayerDef(lines, "0", 7);
  } else {
    const layerCount = plate.combineCutouts ? 2 : 3;
    pushPair(lines, 70, layerCount);
    emitLayerDef(lines, "OUTLINE", 7);
    if (plate.combineCutouts) {
      emitLayerDef(lines, "CUTOUTS", 1);
    } else {
      emitLayerDef(lines, "SWITCHES", 1);
      emitLayerDef(lines, "STABILIZERS", 5);
    }
  }
  pushPair(lines, 0, "ENDTAB");
  pushPair(lines, 0, "ENDSEC");

  // ENTITIES
  pushPair(lines, 0, "SECTION");
  pushPair(lines, 2, "ENTITIES");

  for (const outline of plate.outlines) {
    emitContourEntities(lines, outline, layerMode === "merged" ? "0" : "OUTLINE");
  }

  for (const cutout of plate.cutouts) {
    const layer =
      layerMode === "merged"
        ? "0"
        : cutout.category === "combined"
          ? "CUTOUTS"
          : cutout.category === "stabilizer"
            ? "STABILIZERS"
            : "SWITCHES";
    emitContourEntities(lines, cutout.contour, layer);
  }

  pushPair(lines, 0, "ENDSEC");
  pushPair(lines, 0, "EOF");

  return `${lines.join("\n")}\n`;
}
