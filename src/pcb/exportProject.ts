import type { ResolvedScene } from "../engine/geometry";
import type { KeyboardDocument, NodeId, PcbGenSettings } from "../model/schema";
import { sanitizeFilename } from "../render/exportCommon";
import { loadPcbAssets } from "./assets";
import { buildKiCadGitProjectZip } from "./gitZip";
import { buildPcbMatrixPlan } from "./matrix";
import { generateKicadPcb } from "./pcbGen";
import {
  createDeterministicUuidFactory,
  generateMatrixSchematic,
  generateRootSchematic,
  rewriteTemplateSubsheet,
  type GeneratedSheetInstanceMeta,
} from "./schematicGen";
import type { PcbProjectExportResult, TemplateSliceAsset } from "./types";

export interface ExportPcbProjectOptions {
  targetGroupId: NodeId;
  projectName?: string;
  settingsOverride?: Partial<PcbGenSettings>;
}

/**
 * Generates and packages a complete KiCad 10 PCB starter project (`.zip`)
 * containing hierarchical schematics, pre-placed PCB board, library tables,
 * `.kicad_pro`, `.gitignore`, Git repository with initial commit, and
 * pre-populated `MX_V2i.pretty` submodule.
 */
export async function exportKiCadPcbProject(
  doc: KeyboardDocument,
  scene: ResolvedScene | null,
  options: ExportPcbProjectOptions,
): Promise<PcbProjectExportResult> {
  const plan = buildPcbMatrixPlan(
    doc,
    scene,
    options.targetGroupId,
    options.settingsOverride,
  );

  if (plan.includedKeyCount === 0) {
    throw new Error("Target group contains no manufacturing keys to export.");
  }
  if (plan.hasBlockingErrors) {
    const firstErr = plan.diagnostics.find((d) => d.severity === "error");
    throw new Error(
      firstErr?.message ?? "Resolve blocking matrix wiring errors before exporting PCB.",
    );
  }

  const assets = await loadPcbAssets();
  const projectSlug = sanitizeFilename(options.projectName || doc.name || "keyboard");
  const kicadStem = projectSlug;
  const nextUuid = createDeterministicUuidFactory(`${projectSlug}:${plan.switches.length}`);
  const rootSchUuid = nextUuid();

  const projectFiles: Record<string, string | Uint8Array> = {};
  const sheetsMeta: GeneratedSheetInstanceMeta[] = [];
  const proSheets: [string, string][] = [[rootSchUuid, kicadStem]];

  let pageNumber = 2;

  // Optional USB template subsheet
  let usbBinding: { asset: TemplateSliceAsset; sheetUuid: string } | undefined;
  if (plan.settings.usbTemplate !== "none") {
    const usbAsset = assets.templates.usb[plan.settings.usbTemplate];
    const sheetUuid = nextUuid();
    usbBinding = { asset: usbAsset, sheetUuid };
    projectFiles[usbAsset.sheetFile] = rewriteTemplateSubsheet(
      usbAsset,
      kicadStem,
      rootSchUuid,
      sheetUuid,
    );
    sheetsMeta.push({
      sheetName: usbAsset.sheetName,
      sheetFile: usbAsset.sheetFile,
      sheetUuid,
      pageNumber: pageNumber++,
    });
    proSheets.push([sheetUuid, usbAsset.sheetName]);
  }

  // Optional MCU template subsheet
  let mcuBinding: { asset: TemplateSliceAsset; sheetUuid: string } | undefined;
  if (plan.settings.mcuTemplate !== "none") {
    const mcuAsset = assets.templates.mcu[plan.settings.mcuTemplate];
    const sheetUuid = nextUuid();
    mcuBinding = { asset: mcuAsset, sheetUuid };
    projectFiles[mcuAsset.sheetFile] = rewriteTemplateSubsheet(
      mcuAsset,
      kicadStem,
      rootSchUuid,
      sheetUuid,
    );
    sheetsMeta.push({
      sheetName: mcuAsset.sheetName,
      sheetFile: mcuAsset.sheetFile,
      sheetUuid,
      pageNumber: pageNumber++,
    });
    proSheets.push([sheetUuid, mcuAsset.sheetName]);
  }

  // Matrix subsheet
  const matrixSheetUuid = nextUuid();
  const matrixResult = generateMatrixSchematic({
    plan,
    stdAssets: assets.kicadStd,
    projectName: kicadStem,
    rootSchUuid,
    matrixSheetUuid,
    nextUuid,
  });
  projectFiles["matrix.kicad_sch"] = matrixResult.matrixSch;
  sheetsMeta.push({
    sheetName: "Matrix",
    sheetFile: "matrix.kicad_sch",
    sheetUuid: matrixSheetUuid,
    pageNumber: pageNumber++,
  });
  proSheets.push([matrixSheetUuid, "Matrix"]);

  // Root schematic
  projectFiles[`${kicadStem}.kicad_sch`] = generateRootSchematic({
    projectName: kicadStem,
    title: doc.name || "Keyboard PCB Template",
    rootSchUuid,
    sheets: sheetsMeta,
  });

  // PCB board file
  projectFiles[`${kicadStem}.kicad_pcb`] = generateKicadPcb({
    plan,
    assets,
    matrixSheetUuid,
    symbolUuids: matrixResult.symbolUuids,
    mcuTemplate: mcuBinding,
    usbTemplate: usbBinding,
    nextUuid,
  });

  // `.kicad_pro` project settings
  const proObj = structuredClone(assets.templates.baseProjectJson) as Record<string, unknown>;
  proObj.meta = { filename: `${kicadStem}.kicad_pro`, version: 3 };
  proObj.sheets = proSheets;
  projectFiles[`${kicadStem}.kicad_pro`] = `${JSON.stringify(proObj, null, 2)}\n`;

  // Library tables, local lib (for CH32X035C8T6 / custom starter parts), and `.gitignore`
  projectFiles["fp-lib-table"] = `(fp_lib_table
\t(version 7)
\t(lib (name "MX_V2i") (type "KiCad") (uri "\${KIPRJMOD}/MX_V2i.pretty") (options "") (descr ""))
\t(lib (name "kbplan-locallib") (type "KiCad") (uri "\${KIPRJMOD}/kbplan-locallib.pretty") (options "") (descr ""))
)
`;
  projectFiles["sym-lib-table"] = `(sym_lib_table
\t(version 7)
\t(lib (name "kbplan-locallib") (type "KiCad") (uri "\${KIPRJMOD}/kbplan-locallib.pretty/kbplan-locallib.kicad_sym") (options "") (descr ""))
)
`;
  projectFiles["kbplan-locallib.pretty/kbplan-locallib.kicad_sym"] = assets.templates.localLibSym;
  projectFiles[".gitignore"] = assets.templates.gitignore;

  // Package into Git repo + initialized MX_V2i.pretty submodule ZIP
  const zipBytes = await buildKiCadGitProjectZip({
    projectSlug,
    projectFiles,
    mxV2i: assets.mxV2i,
  });

  return {
    zipBytes,
    zipFilename: `${projectSlug}-kicad.zip`,
    projectSlug,
    switchCount: plan.switches.length,
    diodeCount: plan.diodes.length,
    stabilizerCount: plan.stabilizers.length,
    rowCount: plan.rows.length,
    colCount: plan.cols.length,
    plan,
  };
}
