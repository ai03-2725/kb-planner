import { D } from "../engine/decimal";
import {
  buildPlacedFootprintSExpr,
  formatBoardEmbeddedFiles,
  type EmbeddedModelRecord,
} from "./footprintTransform";
import { fmtNum } from "./sexpr";
import type {
  LoadedPcbAssets,
  PcbMatrixPlan,
  TemplateSliceAsset,
} from "./types";

function normalizeDeg360(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  if (Math.abs(a - 360) < 1e-6 || Math.abs(a) < 1e-6) return 0;
  return a;
}

function rewriteTemplateFootprintSheetUuid(
  fpText: string,
  oldSheetUuid: string,
  newSheetUuid: string,
): string {
  return fpText.replaceAll(`(path "/${oldSheetUuid}/`, `(path "/${newSheetUuid}/`);
}

function formatLockedUnitPoly(
  pts: readonly { x: number; y: number }[],
  offsetX: number,
  offsetY: number,
  uuid: string,
): string {
  const xyStr = pts
    .map((p) => `(xy ${fmtNum(p.x + offsetX)} ${fmtNum(p.y + offsetY)})`)
    .join(" ");
  return `\t(gr_poly
\t\t(pts
\t\t\t${xyStr}
\t\t)
\t\t(stroke
\t\t\t(width 0.1)
\t\t\t(type solid)
\t\t)
\t\t(fill no)
\t\t(locked yes)
\t\t(layer "Dwgs.User")
\t\t(uuid "${uuid}")
\t)`;
}

function formatEdgeCutsRect(
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  uuid: string,
): string {
  return `\t(gr_rect
\t\t(start ${fmtNum(minX)} ${fmtNum(minY)})
\t\t(end ${fmtNum(maxX)} ${fmtNum(maxY)})
\t\t(stroke
\t\t\t(width 0.1)
\t\t\t(type solid)
\t\t)
\t\t(fill no)
\t\t(layer "Edge.Cuts")
\t\t(uuid "${uuid}")
\t)`;
}

export interface GeneratePcbBoardOptions {
  plan: PcbMatrixPlan;
  assets: LoadedPcbAssets;
  matrixSheetUuid: string;
  symbolUuids: ReadonlyMap<string, string>;
  mcuTemplate?: { asset: TemplateSliceAsset; sheetUuid: string };
  usbTemplate?: { asset: TemplateSliceAsset; sheetUuid: string };
  nextUuid: () => string;
}

/**
 * Generates the complete KiCad 10 `.kicad_pcb` board file combining:
 * - Pre-routed USB & MCU template slices (when selected)
 * - Placed, locked keyswitch footprints (`MX_V2i:*`) with exact `B.Cu` flip transform for hotswap sockets
 * - Placed, unlocked diode footprints (`Diode_SMD:*` / `Diode_THT:*`)
 * - Placed, locked stabilizer footprints (`MX_V2i:*`) linked to `Mechanical:MountingHole` symbols
 * - Locked `Dwgs.User` key unit-bounds polygons (`gr_poly`)
 * - Optional placeholder `Edge.Cuts` bounding rectangle around the key matrix
 * - Deduplicated board-level `(embedded_files ...)` for embedded 3D STEP models
 */
export function generateKicadPcb(opts: GeneratePcbBoardOptions): string {
  const { plan, assets, matrixSheetUuid, symbolUuids, mcuTemplate, usbTemplate, nextUuid } = opts;
  const { x: ox, y: oy } = plan.boardOffsetMm;
  const col2row = plan.diodeDirection === "col2row";
  const diodeValue = plan.settings.diodeFootprint === "do-35" ? "1N4148" : "1N4148W";

  const embeddedFiles = new Map<string, EmbeddedModelRecord>();
  const footprints: string[] = [];
  const routing: string[] = [];
  const graphics: string[] = [];

  // 1. USB template footprints (if selected)
  if (usbTemplate) {
    for (const rawFp of usbTemplate.asset.pcbFootprints) {
      footprints.push(
        rewriteTemplateFootprintSheetUuid(
          rawFp,
          usbTemplate.asset.sourceSheetUuid,
          usbTemplate.sheetUuid,
        ),
      );
    }
    for (const item of usbTemplate.asset.pcbRouting) {
      routing.push(item);
    }
  }

  // 2. MCU template footprints & pre-routed tracks/vias/zones (if selected)
  if (mcuTemplate) {
    for (const rawFp of mcuTemplate.asset.pcbFootprints) {
      footprints.push(
        rewriteTemplateFootprintSheetUuid(
          rawFp,
          mcuTemplate.asset.sourceSheetUuid,
          mcuTemplate.sheetUuid,
        ),
      );
    }
    for (const item of mcuTemplate.asset.pcbRouting) {
      routing.push(item);
    }
  }

  // 3. Matrix switch footprints (locked)
  for (const sw of plan.switches) {
    const modText = assets.mxV2i.footprints[sw.kicadFootprint];
    if (!modText) {
      throw new Error(`Missing MX_V2i footprint "${sw.kicadFootprint}" in asset bundle`);
    }
    const symUuid = symbolUuids.get(sw.ref) ?? nextUuid();
    const kicadRotDeg = sw.flipToBottom
      ? normalizeDeg360(180 - sw.rotationCwDeg)
      : normalizeDeg360(-sw.rotationCwDeg);

    let padNets: Record<string, { net?: string; pinfunction?: string; pintype?: string }> = {
      "1": { pinfunction: "1", pintype: "passive" },
      "2": { pinfunction: "2", pintype: "passive" },
    };

    if (!sw.isDummy && sw.diodeRef && sw.matrixRow !== undefined && sw.matrixCol !== undefined) {
      if (col2row) {
        padNets = {
          "1": { net: `COL${sw.matrixCol}`, pinfunction: "1", pintype: "passive" },
          "2": { net: `Net-(${sw.diodeRef}-A)`, pinfunction: "2", pintype: "passive" },
        };
      } else {
        padNets = {
          "1": { net: `Net-(${sw.diodeRef}-A)`, pinfunction: "1", pintype: "passive" },
          "2": { net: `ROW${sw.matrixRow}`, pinfunction: "2", pintype: "passive" },
        };
      }
    }

    footprints.push(
      `\t${buildPlacedFootprintSExpr({
        modText,
        fullFootprintId: `MX_V2i:${sw.kicadFootprint}`,
        reference: sw.ref,
        value: "Keyswitch",
        xMm: sw.xMm + ox,
        yMm: sw.yMm + oy,
        kicadRotDeg,
        side: sw.flipToBottom ? "B.Cu" : "F.Cu",
        locked: true,
        schematicPath: `/${matrixSheetUuid}/${symUuid}`,
        sheetName: "/Matrix/",
        sheetFile: "matrix.kicad_sch",
        padNets,
        nextUuid,
        embeddedFilesCollector: embeddedFiles,
      })}`,
    );
  }

  // 4. Matrix diode footprints (unlocked so user can nudge/route easily)
  for (const diode of plan.diodes) {
    const modText = assets.kicadStd.footprints[diode.kicadFullId];
    if (!modText) {
      throw new Error(`Missing KiCad standard diode footprint "${diode.kicadFullId}"`);
    }
    const symUuid = symbolUuids.get(diode.ref) ?? nextUuid();
    const cathodeNet = col2row ? `ROW${diode.matrixRow}` : `COL${diode.matrixCol}`;

    footprints.push(
      `\t${buildPlacedFootprintSExpr({
        modText,
        fullFootprintId: diode.kicadFullId,
        reference: diode.ref,
        value: diodeValue,
        xMm: diode.xMm + ox,
        yMm: diode.yMm + oy,
        kicadRotDeg: diode.kicadRotationDeg,
        side: diode.side,
        locked: false,
        schematicPath: `/${matrixSheetUuid}/${symUuid}`,
        sheetName: "/Matrix/",
        sheetFile: "matrix.kicad_sch",
        padNets: {
          "1": { net: cathodeNet, pinfunction: "K", pintype: "passive" },
          "2": { net: `Net-(${diode.ref}-A)`, pinfunction: "A", pintype: "passive" },
        },
        nextUuid,
        embeddedFilesCollector: embeddedFiles,
      })}`,
    );
  }

  // 5. Matrix stabilizer footprints (locked, linked to MountingHole symbols)
  for (const st of plan.stabilizers) {
    const modText = assets.mxV2i.footprints[st.kicadFootprint];
    if (!modText) {
      throw new Error(`Missing MX_V2i stabilizer footprint "${st.kicadFootprint}"`);
    }
    const symUuid = symbolUuids.get(st.ref) ?? nextUuid();
    footprints.push(
      `\t${buildPlacedFootprintSExpr({
        modText,
        fullFootprintId: `MX_V2i:${st.kicadFootprint}`,
        reference: st.ref,
        value: "Stabilizer",
        xMm: st.xMm + ox,
        yMm: st.yMm + oy,
        kicadRotDeg: normalizeDeg360(-st.rotationCwDeg),
        side: "F.Cu",
        locked: true,
        schematicPath: `/${matrixSheetUuid}/${symUuid}`,
        sheetName: "/Matrix/",
        sheetFile: "matrix.kicad_sch",
        nextUuid,
        embeddedFilesCollector: embeddedFiles,
      })}`,
    );
  }

  // 6. Locked Dwgs.User key unit bounds polygons
  for (const ov of plan.keyOverlays) {
    for (const poly of ov.unitPolygons) {
      graphics.push(formatLockedUnitPoly(poly, ox, oy, nextUuid()));
    }
  }

  // 7. Optional placeholder Edge.Cuts bounding rectangle wrapping matrix keys (+ padding)
  if (plan.settings.edgeCutsEnabled && plan.matrixBoundsMm) {
    const pad = Math.max(0, D(plan.settings.edgeCutsPaddingMm).toNumber());
    const b = plan.matrixBoundsMm;
    graphics.push(
      formatEdgeCutsRect(
        b.minX + ox - pad,
        b.minY + oy - pad,
        b.maxX + ox + pad,
        b.maxY + oy + pad,
        nextUuid(),
      ),
    );
  }

  const bodyParts = [...footprints, ...graphics, ...routing].filter(Boolean);
  const embeddedSection = formatBoardEmbeddedFiles(embeddedFiles);

  return `${assets.templates.pcbPreamble}${bodyParts.join("\n")}\n\t(embedded_fonts no)\n${embeddedSection})\n`;
}
