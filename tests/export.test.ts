import fs from "node:fs";
import path from "node:path";
import opentype from "opentype.js";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { buildResolvedScene } from "../src/engine/geometry";
import { addGroupToGroup, addKeyToGroup } from "../src/engine/operations";
import { createEmptyDocument, createSpecialKeyNode } from "../src/model/defaults";
import type { GroupNode } from "../src/model/schema";
import { collectExportKeys } from "../src/render/exportCommon";
import {
  computePrintTiling,
  exportTrueScalePdf,
  MM_TO_PT,
  PAGE_SIZES,
} from "../src/render/exportPdf";
import { computeRasterDimensions } from "../src/render/exportRaster";
import { exportSvgString } from "../src/render/exportSvg";
import { computeWrappedLineYs, wrapLegendText } from "../src/render/legendWrap";

function loadStaticFont(filename: string): opentype.Font {
  const ttfPath = path.resolve(process.cwd(), "public/fonts", filename);
  const buf = fs.readFileSync(ttfPath);
  const arrayBuffer = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return opentype.parse(arrayBuffer);
}

function loadStaticGoogleSansFlex(): opentype.Font {
  return loadStaticFont("GoogleSansFlex-Rounded.ttf");
}

function loadSymbolFallbackFonts(): opentype.Font[] {
  return [
    loadStaticFont("NotoSansSymbols2-Keyboard.ttf"),
    loadStaticFont("NotoSansSymbols-Keyboard.ttf"),
    loadStaticFont("NotoSansMath-Keyboard.ttf"),
  ];
}

describe("SVG export (vector paths vs <text>)", () => {
  it("outlines legends into <path> elements by default and keeps <text> when toggled", async () => {
    let doc = createEmptyDocument("SVG Test");
    const k1 = addKeyToGroup(doc, doc.rootGroupId, {
      x: "0",
      y: "0",
      legends: { "top-left": { text: "Esc" } },
      homing: "bar",
      keytop: { shading: "cylindrical" },
    });
    doc = k1.doc;
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    const iso = createSpecialKeyNode(root.id, "iso-enter", "1.25", "0");
    root.childIds.push(iso.id);
    doc.nodes[iso.id] = iso;

    const scene = buildResolvedScene(doc);
    const font = loadStaticGoogleSansFlex();

    // Default: vector paths (no <text> tags for Latin legends!)
    const outlined = await exportSvgString(doc, scene, {
      targetGroupId: doc.rootGroupId,
      outlineLegends: true,
      transparentBackground: true,
      backgroundColor: "#ffffff",
      paddingMm: 4,
      fontOverrides: { "google-sans-flex": font },
    });

    expect(outlined.svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(outlined.svg).toContain("<linearGradient");
    expect(outlined.svg).not.toContain("<text ");
    // ISO Enter inner concave arc (sweep flag 0) and outer arcs (sweep flag 1) present
    expect(outlined.svg).toContain("A 0.5 0.5 0 0 0");
    expect(outlined.svg).toContain("A 0.5 0.5 0 0 1");

    // Toggle: keep <text> elements
    const editable = await exportSvgString(doc, scene, {
      targetGroupId: doc.rootGroupId,
      outlineLegends: false,
      transparentBackground: false,
      backgroundColor: "#f8fafc",
      paddingMm: 4,
    });

    expect(editable.svg).toContain("<text ");
    expect(editable.svg).toContain(">Esc</text>");
    expect(editable.svg).toContain('fill="#f8fafc"');
  });

  it("outlines Unicode keyboard symbols (⏏, ⌘, ←, ↵) in both SVG and 1:1 PDF via symbol fallbacks", async () => {
    let doc = createEmptyDocument("Symbol Test");
    doc = addKeyToGroup(doc, doc.rootGroupId, {
      x: "0",
      y: "0",
      legends: {
        "top-left": { text: "⏏" },
        "bottom-left": { text: "⌘ C" },
        "top-right": { text: "←" },
        "bottom-right": { text: "↵" },
      },
    }).doc;

    const scene = buildResolvedScene(doc);
    const primary = loadStaticGoogleSansFlex();
    const fallbacks = loadSymbolFallbackFonts();

    const svgRes = await exportSvgString(doc, scene, {
      targetGroupId: doc.rootGroupId,
      outlineLegends: true,
      transparentBackground: true,
      backgroundColor: "#ffffff",
      paddingMm: 4,
      fontOverrides: { "google-sans-flex": primary },
      symbolFallbackOverrides: fallbacks,
    });
    // All 4 Unicode symbols outlined as vector <path>s without falling back to <text>
    expect(svgRes.svg).not.toContain("<text ");

    const pdfRes = await exportTrueScalePdf(doc, scene, {
      targetGroupId: doc.rootGroupId,
      pageSize: "a4",
      orientation: "auto",
      wireframe: true,
      includeLegends: true,
      showUnitBounds: true,
      fontOverrides: { "google-sans-flex": primary },
      symbolFallbackOverrides: fallbacks,
    });
    const loaded = await PDFDocument.load(pdfRes.pdfBytes);
    expect(loaded.getPageCount()).toBe(1);
    // Outlined symbol vectors meaningfully increase PDF stream size compared to no-legends PDF
    const pdfNoLegends = await exportTrueScalePdf(doc, scene, {
      targetGroupId: doc.rootGroupId,
      pageSize: "a4",
      orientation: "auto",
      wireframe: true,
      includeLegends: false,
      showUnitBounds: true,
    });
    expect(pdfRes.pdfBytes.byteLength).toBeGreaterThan(pdfNoLegends.pdfBytes.byteLength);
  });
});

describe("1:1 True-Scale Tiled PDF export", () => {
  it("tiles a full-size wide layout across multiple A4 pages at exact 1:1 PDF points", async () => {
    // 20U wide (~381mm) exceeds A4 landscape printable width (273mm) -> must tile into 2 columns!
    let doc = createEmptyDocument("Fullsize Board");
    for (let i = 0; i < 20; i += 1) {
      doc = addKeyToGroup(doc, doc.rootGroupId, {
        x: String(i),
        y: "0",
        legends: { "top-left": { text: String(i) } },
      }).doc;
    }

    const scene = buildResolvedScene(doc);
    const font = loadStaticGoogleSansFlex();

    const { pdfBytes, plan } = await exportTrueScalePdf(doc, scene, {
      targetGroupId: doc.rootGroupId,
      pageSize: "a4",
      orientation: "auto",
      wireframe: true,
      includeLegends: true,
      showUnitBounds: true,
      fontOverrides: { "google-sans-flex": font },
    });

    expect(plan.resolvedOrientation).toBe("landscape");
    expect(plan.cols).toBe(2);
    expect(plan.rows).toBe(1);
    expect(plan.tiles).toHaveLength(2);

    // Reload generated PDF via pdf-lib and verify exact physical page dimensions in pt
    const loaded = await PDFDocument.load(pdfBytes);
    expect(loaded.getPageCount()).toBe(2);
    const page0 = loaded.getPage(0);
    expect(page0.getWidth()).toBeCloseTo(PAGE_SIZES.a4.heightMm * MM_TO_PT, 2);
    expect(page0.getHeight()).toBeCloseTo(PAGE_SIZES.a4.widthMm * MM_TO_PT, 2);
  });

  it("fits a compact 60% layout onto a single A4 landscape page or A3 page cleanly", () => {
    // 14U x 5U (~266.7 x 95.25mm)
    const planA3 = computePrintTiling(
      { minX: 0, minY: 0, maxX: 266.7, maxY: 95.25 },
      "a3",
      "auto",
    );
    expect(planA3.cols).toBe(1);
    expect(planA3.rows).toBe(1);
    expect(planA3.tiles).toHaveLength(1);
  });
});

describe("raster dimension scaling", () => {
  it("scales proportionally by multiplier or explicit custom pixel width", () => {
    let doc = createEmptyDocument();
    doc = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "2", height: "1" }).doc;
    const scene = buildResolvedScene(doc);

    const d1 = computeRasterDimensions(doc, scene, {
      targetGroupId: doc.rootGroupId,
      scale: 1,
      paddingMm: 5,
    });
    const d2 = computeRasterDimensions(doc, scene, {
      targetGroupId: doc.rootGroupId,
      scale: 2,
      paddingMm: 5,
    });
    expect(d2.widthPx).toBeCloseTo(d1.widthPx * 2, -1);

    const dCustom = computeRasterDimensions(doc, scene, {
      targetGroupId: doc.rootGroupId,
      scale: 1,
      customWidthPx: 2000,
      paddingMm: 5,
    });
    expect(dCustom.widthPx).toBe(2000);
  });
});

describe("legend word wrapping (break-word + \\n)", () => {
  const monoWidth = (s: string) => Array.from(s).length; // 1 unit per char

  it("wraps on word boundaries, breaks oversized words like CSS break-word, and honors \\n", () => {
    // Word wrap at boundary
    expect(wrapLegendText("Caps Lock", 6, monoWidth)).toEqual(["Caps", "Lock"]);

    // Oversized single word breaks across chars (CSS break-word)
    expect(wrapLegendText("Backspace", 4, monoWidth)).toEqual(["Back", "spac", "e"]);

    // Explicit real newline and literal escaped \n both force line breaks
    expect(wrapLegendText("Print\nScreen", 20, monoWidth)).toEqual(["Print", "Screen"]);
    expect(wrapLegendText("Page\\nDown", 20, monoWidth)).toEqual(["Page", "Down"]);
  });

  it("positions wrapped lines vertically according to top, middle, and bottom anchors", () => {
    const topYs = computeWrappedLineYs({ y: 2, baseline: "top", fontSizeMm: 3 }, 2);
    expect(topYs[0]).toBe(2);
    expect(topYs[1]!).toBeGreaterThan(topYs[0]!);

    const midYs = computeWrappedLineYs({ y: 10, baseline: "middle", fontSizeMm: 3 }, 2);
    expect((midYs[0]! + midYs[1]!) / 2).toBeCloseTo(10, 6);

    const botYs = computeWrappedLineYs({ y: 14, baseline: "bottom", fontSizeMm: 3 }, 2);
    expect(botYs[1]).toBe(14);
    expect(botYs[0]!).toBeLessThan(botYs[1]!);
  });
});

describe("excluding keys/groups marked Ignore for manufacturing outputs", () => {
  function buildDocWithIgnoredItems() {
    let doc = createEmptyDocument("Mfg Filter Test");
    const keepKey = addKeyToGroup(doc, doc.rootGroupId, {
      x: "0",
      y: "0",
      legends: { "top-left": { text: "Keep" } },
    });
    doc = keepKey.doc;

    const ignoredKey = addKeyToGroup(doc, doc.rootGroupId, {
      x: "18",
      y: "0",
      ignoreForManufacturing: true,
      legends: { "top-left": { text: "Dcl" } },
    });
    doc = ignoredKey.doc;

    const ignoredGrp = addGroupToGroup(doc, doc.rootGroupId, "Ignored Group", {
      ignoreForManufacturing: true,
    });
    doc = ignoredGrp.doc;

    const childInIgnoredGrp = addKeyToGroup(doc, ignoredGrp.groupId, {
      x: "1",
      y: "0",
      ignoreForManufacturing: false,
      legends: { "top-left": { text: "Grp" } },
    });
    doc = childInIgnoredGrp.doc;

    const nestedGrp = addGroupToGroup(doc, ignoredGrp.groupId, "Nested Under Ignored");
    doc = nestedGrp.doc;
    const nestedKey = addKeyToGroup(doc, nestedGrp.groupId, {
      x: "2",
      y: "0",
      legends: { "top-left": { text: "Nst" } },
    });
    doc = nestedKey.doc;

    return {
      doc,
      keepKeyId: keepKey.keyId,
      ignoredGroupId: ignoredGrp.groupId,
    };
  }

  it("filters direct and group-inherited ignored keys in collectExportKeys and tightens bounds", () => {
    const { doc, keepKeyId, ignoredGroupId } = buildDocWithIgnoredItems();
    const scene = buildResolvedScene(doc);

    const all = collectExportKeys(doc, scene, doc.rootGroupId, true, false);
    expect(all.keys).toHaveLength(4);
    expect(all.boundsMm.maxX - all.boundsMm.minX).toBeGreaterThan(300);

    const filtered = collectExportKeys(doc, scene, doc.rootGroupId, true, true);
    expect(filtered.keys.map((k) => k.keyId)).toEqual([keepKeyId]);
    expect(filtered.boundsMm.maxX - filtered.boundsMm.minX).toBeCloseTo(19.05, 4);

    // Targeting an ignored subgroup directly yields 0 keys when excluding ignored items
    const ignoredSubgroupFiltered = collectExportKeys(doc, scene, ignoredGroupId, true, true);
    expect(ignoredSubgroupFiltered.keys).toHaveLength(0);
  });

  it("applies exclusion to SVG export, raster dimensions, and 1:1 PDF tiling", async () => {
    const { doc } = buildDocWithIgnoredItems();
    const scene = buildResolvedScene(doc);

    const svgAll = await exportSvgString(doc, scene, {
      targetGroupId: doc.rootGroupId,
      outlineLegends: false,
      transparentBackground: true,
      backgroundColor: "#ffffff",
      paddingMm: 2,
      excludeIgnoredForManufacturing: false,
    });
    expect(svgAll.svg).toContain(">Keep</text>");
    expect(svgAll.svg).toContain(">Dcl</text>");
    expect(svgAll.svg).toContain(">Grp</text>");
    expect(svgAll.svg).toContain(">Nst</text>");

    const svgFiltered = await exportSvgString(doc, scene, {
      targetGroupId: doc.rootGroupId,
      outlineLegends: false,
      transparentBackground: true,
      backgroundColor: "#ffffff",
      paddingMm: 2,
      excludeIgnoredForManufacturing: true,
    });
    expect(svgFiltered.svg).toContain(">Keep</text>");
    expect(svgFiltered.svg).not.toContain(">Dcl</text>");
    expect(svgFiltered.svg).not.toContain(">Grp</text>");
    expect(svgFiltered.svg).not.toContain(">Nst</text>");
    expect(svgFiltered.widthMm).toBeLessThan(svgAll.widthMm);

    const rasterAll = computeRasterDimensions(doc, scene, {
      targetGroupId: doc.rootGroupId,
      scale: 2,
      paddingMm: 2,
      excludeIgnoredForManufacturing: false,
    });
    const rasterFiltered = computeRasterDimensions(doc, scene, {
      targetGroupId: doc.rootGroupId,
      scale: 2,
      paddingMm: 2,
      excludeIgnoredForManufacturing: true,
    });
    expect(rasterFiltered.widthPx).toBeLessThan(rasterAll.widthPx);

    // The ignored key at x=18U forces 2 A4 landscape pages when included,
    // and collapses to 1 page when excluded.
    const pdfAll = await exportTrueScalePdf(doc, scene, {
      targetGroupId: doc.rootGroupId,
      pageSize: "a4",
      orientation: "auto",
      wireframe: true,
      includeLegends: false,
      showUnitBounds: true,
      excludeIgnoredForManufacturing: false,
    });
    expect(pdfAll.plan.tiles.length).toBeGreaterThan(1);

    const pdfFiltered = await exportTrueScalePdf(doc, scene, {
      targetGroupId: doc.rootGroupId,
      pageSize: "a4",
      orientation: "auto",
      wireframe: true,
      includeLegends: false,
      showUnitBounds: true,
      excludeIgnoredForManufacturing: true,
    });
    expect(pdfFiltered.plan.tiles).toHaveLength(1);
    const loadedPdf = await PDFDocument.load(pdfFiltered.pdfBytes);
    expect(loadedPdf.getPageCount()).toBe(1);
  });
});
