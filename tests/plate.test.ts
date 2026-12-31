import { describe, expect, it } from "vitest";
import { D } from "../src/engine/decimal";
import {
  addGroupToGroup,
  addKeyToGroup,
  duplicateNodes,
  mirrorNodes,
  ungroupGroup,
} from "../src/engine/operations";
import { importKleJson } from "../src/importers/kle";
import { createEmptyDocument } from "../src/model/defaults";
import { resolveKeyAttributes, resolveManufacturingAttributes } from "../src/model/resolve";
import type { GroupNode, KeyNode } from "../src/model/schema";
import { deserializeDocument, serializeDocument } from "../src/model/serialize";
import { unionCutoutPolygons } from "../src/plate/boolean";
import { buildPlateGeometry } from "../src/plate/builder";
import { getStabilizerDef, getSwitchCutoutStyleDef } from "../src/plate/catalog";
import { stabilizerChocV2PcbMountGenerator } from "../src/plate/cutouts/stabilizers";
import { exportPlateDxf } from "../src/plate/exportDxf";
import { exportPlateSvg } from "../src/plate/exportSvg";
import { computeContourAabb, filletCutoutPolygon } from "../src/plate/fillet";
import { rectCutout } from "../src/plate/primitives";

function polyBounds(poly: readonly { x: number; y: number }[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

describe("Plate manufacturing schema, inheritance & operations", () => {
  it("round-trips new manufacturing fields and stays backward compatible with v1 JSON", () => {
    let doc = createEmptyDocument("Plate Test");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    root.stabilizerType = "mx-spec";
    root.stabilizerRotation = "180";

    const added = addKeyToGroup(doc, doc.rootGroupId, {
      x: "0",
      y: "0",
      width: "6",
      height: "1",
      disableAutoOrient: true,
      switchQuirks: ["mx-6u-offcenter", "mx-6u-offcenter"],
    });
    doc = added.doc;

    const json = serializeDocument(doc);
    const parsed = deserializeDocument(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const k = parsed.document.nodes[added.keyId] as KeyNode;
    expect(k.disableAutoOrient).toBe(true);
    expect(k.switchQuirks).toEqual(["mx-6u-offcenter"]);

    const attrs = resolveKeyAttributes(parsed.document, added.keyId);
    expect(attrs.stabilizerType.value).toBe("mx-spec");
    expect(attrs.stabilizerType.inheritedFrom).toBe(doc.rootGroupId);
    expect(attrs.stabilizerRotation.value).toBe("180");

    // Backward-compatible minimal v1 document omitting new manufacturing fields
    const legacyRaw = JSON.parse(json) as Record<string, unknown>;
    const legacyNodes = legacyRaw.nodes as Record<string, Record<string, unknown>>;
    delete legacyNodes[doc.rootGroupId]!.switchCutoutStyle;
    delete legacyNodes[doc.rootGroupId]!.stabilizerType;
    delete legacyNodes[doc.rootGroupId]!.stabilizerRotation;
    delete legacyNodes[added.keyId]!.disableAutoOrient;
    delete legacyNodes[added.keyId]!.switchQuirks;

    const legacyParsed = deserializeDocument(JSON.stringify(legacyRaw));
    expect(legacyParsed.ok).toBe(true);
    if (!legacyParsed.ok) return;
    const legacyAttrs = resolveKeyAttributes(legacyParsed.document, added.keyId);
    expect(legacyAttrs.switchCutoutStyle.value).toBe("mx-14");
    expect(legacyAttrs.stabilizerType.value).toBe("mx-basic");
    expect(legacyAttrs.stabilizerRotation.value).toBe("0");
    expect(legacyAttrs.disableAutoOrient).toBe(false);
    expect(legacyAttrs.switchQuirks).toEqual([]);
  });

  it("guards switchCutoutStyle and stabilizerType compatibility when switchType is overridden", () => {
    let doc = createEmptyDocument("Mixed Switches");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    root.switchType = "Cherry MX";
    root.switchCutoutStyle = "mx-14";
    root.stabilizerType = "mx-spec";

    const grpAlps = addGroupToGroup(doc, doc.rootGroupId, "Alps Cluster", {
      switchType: "Alps SKCM/L",
    });
    doc = grpAlps.doc;
    const alpsKey = addKeyToGroup(doc, grpAlps.groupId, { width: "2", height: "1" });
    doc = alpsKey.doc;

    const grpChoc = addGroupToGroup(doc, doc.rootGroupId, "Choc Cluster", {
      switchType: "Kailh Choc V1 (CPG13500)",
    });
    doc = grpChoc.doc;
    const chocKey = addKeyToGroup(doc, grpChoc.groupId, { width: "1", height: "1" });
    doc = chocKey.doc;

    const alpsAttrs = resolveKeyAttributes(doc, alpsKey.keyId);
    expect(alpsAttrs.switchCutoutStyle.value).toBe("alps-skcm");
    expect(alpsAttrs.stabilizerType.value).toBe("alps-aek");

    // Choc V1 defaults to 13.8 mm tight cutout and Choc V1 stabilizer
    const chocAttrs = resolveKeyAttributes(doc, chocKey.keyId);
    expect(chocAttrs.switchCutoutStyle.value).toBe("choc-v1-13.8");
    expect(chocAttrs.stabilizerType.value).toBe("choc-v1");

    // Ungrouping preserves compatibility cleanly
    const ungrouped = ungroupGroup(doc, grpAlps.groupId).doc;
    const promotedAttrs = resolveManufacturingAttributes(ungrouped, alpsKey.keyId);
    expect(promotedAttrs.switchType.value).toBe("Alps SKCM/L");
    expect(promotedAttrs.stabilizerType.value).toBe("alps-aek");
  });

  it("reflects stabilizerRotation when mirroring horizontally or vertically", () => {
    let doc = createEmptyDocument("Mirror Test");
    const added = addKeyToGroup(doc, doc.rootGroupId, {
      x: "0",
      y: "0",
      width: "2",
      height: "1",
      stabilizerRotation: "90",
    });
    doc = added.doc;

    const hMirrored = mirrorNodes(doc, doc.rootGroupId, [added.keyId], "horizontal");
    expect((hMirrored.nodes[added.keyId] as KeyNode).stabilizerRotation).toBe("-90");

    // 0° mirrored vertically becomes 180°
    (doc.nodes[added.keyId] as KeyNode).stabilizerRotation = "0";
    const vMirrored = mirrorNodes(doc, doc.rootGroupId, [added.keyId], "vertical");
    expect((vMirrored.nodes[added.keyId] as KeyNode).stabilizerRotation).toBe("180");
  });

  it("imports legacy kbplate KLE flags (_rs, _so, _ss, _rc)", () => {
    const kle = JSON.stringify([
      [{ w: 6, _rs: 180, _ss: true, _so: true, _rc: 90 }, "Space"],
    ]);
    const res = importKleJson(kle);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.stats.ignoredSwitchRotationCount).toBe(0);
    const root = res.document.nodes[res.document.rootGroupId] as GroupNode;
    const key = res.document.nodes[root.childIds[0]!] as KeyNode;
    expect(key.switchRotation).toBe("90");
    expect(key.stabilizerRotation).toBe("180");
    expect(key.disableAutoOrient).toBe(true);
    expect(key.switchQuirks).toEqual(["mx-6u-offcenter"]);
  });

  it("round-trips PCB manufacturing fields, guards pcbFootprintType, rotates switch only, and clears matrix on duplicate", async () => {
    let doc = createEmptyDocument("PCB Schema Test");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    root.pcbFootprintType = "mx-hotswap";
    root.diodeDirection = "row2col";
    doc.pcbGen = {
      mcuTemplate: "rp2040",
      usbTemplate: "usb-udb",
      diodeFootprint: "do-35",
      edgeCutsEnabled: true,
      edgeCutsPaddingMm: "3",
      diodePlacements: {
        "mx-hotswap": {
          offsetXMm: "8.5",
          offsetYMm: "2",
          rotationDeg: "90",
          side: "B.Cu",
        },
      },
    };

    const alpsGrp = addGroupToGroup(doc, doc.rootGroupId, "Alps", {
      switchType: "Alps SKCM/L",
    });
    doc = alpsGrp.doc;
    const kRes = addKeyToGroup(doc, alpsGrp.groupId, {
      x: "0",
      y: "0",
      width: "2",
      height: "1",
      switchRotation: "90",
      matrixRow: 1,
      matrixCol: 3,
    });
    doc = kRes.doc;

    const round = deserializeDocument(serializeDocument(doc));
    expect(round.ok).toBe(true);
    if (!round.ok) return;

    expect(round.document.pcbGen?.mcuTemplate).toBe("rp2040");
    expect(round.document.pcbGen?.usbTemplate).toBe("usb-udb");
    expect(round.document.pcbGen?.diodePlacements?.["mx-hotswap"]?.offsetXMm).toBe("8.5");

    const attrs = resolveKeyAttributes(round.document, kRes.keyId);
    // Alps switch rejects inherited Cherry MX mx-hotswap footprint and falls back to alps-skcm
    expect(attrs.pcbFootprintType.value).toBe("alps-skcm");
    expect(attrs.diodeDirection.value).toBe("row2col");
    expect(attrs.switchRotation.value).toBe("90");

    // Plate generator rotates ONLY the Alps 15.5×12.8 switch cutout to 12.8×15.5 while keeping stabs horizontal
    const plate = await buildPlateGeometry(round.document, null, {
      targetGroupId: alpsGrp.groupId,
      outlineMode: "none",
      outlinePaddingMm: 0,
      concaveFilletMm: 0,
      convexFilletMm: 0,
      kerfMm: 0,
      combineCutouts: false,
      useLocalGroupOrientation: true,
    });
    const swCutout = plate.cutouts.find((c) => c.category === "switch")!;
    const stabCutouts = plate.cutouts.filter((c) => c.category === "stabilizer");
    expect(swCutout.aabb.maxX - swCutout.aabb.minX).toBeCloseTo(12.8, 3);
    expect(swCutout.aabb.maxY - swCutout.aabb.minY).toBeCloseTo(15.5, 3);
    expect(stabCutouts.length).toBe(2);
    // Stabilizers remain spaced along X (±14 mm for Alps AEK 2U)
    const stabSpanX =
      Math.max(...stabCutouts.map((c) => (c.aabb.minX + c.aabb.maxX) / 2)) -
      Math.min(...stabCutouts.map((c) => (c.aabb.minX + c.aabb.maxX) / 2));
    expect(stabSpanX).toBeCloseTo(28, 3);

    // Mirror reflects switchRotation, duplicate clears matrixRow/matrixCol
    const mirrored = mirrorNodes(round.document, alpsGrp.groupId, [kRes.keyId], "horizontal");
    expect((mirrored.nodes[kRes.keyId] as KeyNode).switchRotation).toBe("-90");

    const duped = duplicateNodes(round.document, [kRes.keyId], "1", "0");
    const dupKey = duped.doc.nodes[duped.duplicatedIds[0]!] as KeyNode;
    expect(dupKey.matrixRow).toBeUndefined();
    expect(dupKey.matrixCol).toBeUndefined();
    expect(dupKey.switchRotation).toBe("90");
  });
});

describe("Cutout generators, auto-orient & quirks", () => {
  it("generates accurate nominal switch cutout dimensions including Choc V1 13.8mm default", () => {
    const baseCtx = {
      widthU: D(1),
      heightU: D(1),
      effectiveWidthU: D(1),
      effectiveHeightU: D(1),
      autoOriented: false,
      pitchXMm: D("19.05"),
      pitchYMm: D("19.05"),
      quirks: new Set<"mx-6u-offcenter">(),
    };

    const mx = polyBounds(getSwitchCutoutStyleDef("mx-14").generator.generate(baseCtx)[0]!);
    expect(mx.width).toBeCloseTo(14, 5);
    expect(mx.height).toBeCloseTo(14, 5);

    const chocTight = polyBounds(
      getSwitchCutoutStyleDef("choc-v1-13.8").generator.generate(baseCtx)[0]!,
    );
    expect(chocTight.width).toBeCloseTo(13.8, 5);
    expect(chocTight.height).toBeCloseTo(13.8, 5);

    const alps = polyBounds(
      getSwitchCutoutStyleDef("alps-skcm").generator.generate(baseCtx)[0]!,
    );
    expect(alps.width).toBeCloseTo(15.5, 5);
    expect(alps.height).toBeCloseTo(12.8, 5);

    // Auto-oriented vertical Alps rotates 90° to 12.8 × 15.5
    const alpsVert = polyBounds(
      getSwitchCutoutStyleDef("alps-skcm").generator.generate({
        ...baseCtx,
        heightU: D(2),
        effectiveWidthU: D(2),
        effectiveHeightU: D(1),
        autoOriented: true,
      })[0]!,
    );
    expect(alpsVert.width).toBeCloseTo(12.8, 5);
    expect(alpsVert.height).toBeCloseTo(15.5, 5);

    // NMB Hi-Tek 725: 15.62 × 15.62 square + chamfered top notch (y ∈ [-8.31, +7.81])
    const hiTekPoly = getSwitchCutoutStyleDef("hitek-725").generator.generate(baseCtx)[0]!;
    expect(hiTekPoly).toHaveLength(8);
    const hiTek = polyBounds(hiTekPoly);
    expect(hiTek.minX).toBeCloseTo(-7.81, 5);
    expect(hiTek.maxX).toBeCloseTo(7.81, 5);
    expect(hiTek.minY).toBeCloseTo(-8.31, 5);
    expect(hiTek.maxY).toBeCloseTo(7.81, 5);
    expect(hiTek.width).toBeCloseTo(15.62, 5);
    expect(hiTek.height).toBeCloseTo(16.12, 5);
    // Chamfered notch top edge spans x ∈ [-2.5, +2.5] at y = -8.31
    const topNotchVerts = hiTekPoly.filter((p) => Math.abs(p.y - -8.31) < 1e-4);
    expect(topNotchVerts).toHaveLength(2);
    expect(Math.abs(topNotchVerts[0]!.x - topNotchVerts[1]!.x)).toBeCloseTo(5.0, 5);
  });

  it("generates Y-down MX Basic, MX Spec single closed polygon, and off-center 6U switch shift", () => {
    const ctx2u = {
      widthU: D(2),
      heightU: D(1),
      effectiveWidthU: D(2),
      effectiveHeightU: D(1),
      autoOriented: false,
      pitchXMm: D("19.05"),
      pitchYMm: D("19.05"),
      quirks: new Set<"mx-6u-offcenter">(),
    };

    const mxBasicPolys = getStabilizerDef("mx-basic").generator.generate(ctx2u);
    expect(mxBasicPolys).toHaveLength(2);
    const leftStab = polyBounds(mxBasicPolys[0]!);
    // Y-down: y ∈ [-6, +9] (wire toward south/+Y), centered at x = -11.938
    expect(leftStab.minY).toBeCloseTo(-6, 5);
    expect(leftStab.maxY).toBeCloseTo(9, 5);
    expect((leftStab.minX + leftStab.maxX) / 2).toBeCloseTo(-11.938, 4);

    // MX Spec is a single closed 28-vertex dumbbell polygon
    const mxSpecPolys = getStabilizerDef("mx-spec").generator.generate(ctx2u);
    expect(mxSpecPolys).toHaveLength(1);
    expect(mxSpecPolys[0]!.length).toBe(28);
    const specBounds = polyBounds(mxSpecPolys[0]!);
    expect(specBounds.minX).toBeCloseTo(-(11.938 + 4.191), 4);
    expect(specBounds.maxX).toBeCloseTo(11.938 + 4.191, 4);

    // Off-center 6U quirk shifts ONLY the switch cutout +9.525mm while stabs remain symmetric ±47.625mm
    const ctx6u = {
      ...ctx2u,
      widthU: D(6),
      effectiveWidthU: D(6),
      quirks: new Set<"mx-6u-offcenter">(["mx-6u-offcenter"]),
    };
    const sw6u = polyBounds(getSwitchCutoutStyleDef("mx-14").generator.generate(ctx6u)[0]!);
    expect((sw6u.minX + sw6u.maxX) / 2).toBeCloseTo(9.525, 4);

    const stab6u = getStabilizerDef("mx-basic").generator.generate(ctx6u);
    const sLeft = polyBounds(stab6u[0]!);
    const sRight = polyBounds(stab6u[1]!);
    expect((sLeft.minX + sLeft.maxX) / 2).toBeCloseTo(-47.625, 4);
    expect((sRight.minX + sRight.maxX) / 2).toBeCloseTo(47.625, 4);
  });

  it("clamps overly large fillets cleanly on short edges without NaN", () => {
    const tiny = rectCutout(1.0, 1.0);
    const res = filletCutoutPolygon(tiny, 1.2, 0.5);
    expect(res.clampedCornerCount).toBe(4);
    for (const seg of res.contour.segments) {
      expect(Number.isFinite(seg.from.x)).toBe(true);
      expect(Number.isFinite(seg.from.y)).toBe(true);
      if (seg.type === "arc") {
        expect(seg.radius).toBeGreaterThan(0);
        expect(seg.radius).toBeLessThanOrEqual(0.5001);
      }
    }
  });
});

describe("Plate builder pipeline, kerf, combine & DXF/SVG exporters", () => {
  it("applies half-kerf to cutouts ONLY while keeping reference bounding box sharp and un-kerfed", async () => {
    let doc = createEmptyDocument("Single Key Plate");
    doc = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "1", height: "1" }).doc;

    const plate = await buildPlateGeometry(doc, null, {
      targetGroupId: doc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0.4, // total kerf -> 0.2mm inset per edge -> 13.6 × 13.6 mm
      combineCutouts: false,
      useLocalGroupOrientation: true,
    });

    expect(plate.includedKeyCount).toBe(1);
    expect(plate.outlines).toHaveLength(1);
    // Sharp 4-line bounding box (no arcs, no kerf)
    expect(plate.outlines[0]!.segments.every((s) => s.type === "line")).toBe(true);
    const outlineAabb = computeContourAabb(plate.outlines[0]!);
    expect(outlineAabb.minX).toBeCloseTo(0, 5);
    expect(outlineAabb.minY).toBeCloseTo(0, 5);
    expect(outlineAabb.maxX).toBeCloseTo(19.05, 5);
    expect(outlineAabb.maxY).toBeCloseTo(19.05, 5);

    // Switch cutout shrunk by 0.2mm per edge (14 - 0.4 = 13.6 mm) and filleted with 0.5mm concave arcs
    expect(plate.cutouts).toHaveLength(1);
    const sw = plate.cutouts[0]!;
    expect(sw.aabb.maxX - sw.aabb.minX).toBeCloseTo(13.6, 4);
    expect(sw.aabb.maxY - sw.aabb.minY).toBeCloseTo(13.6, 4);
    const arcs = sw.contour.segments.filter((s) => s.type === "arc");
    expect(arcs).toHaveLength(4);
    for (const arc of arcs) {
      if (arc.type === "arc") {
        expect(arc.radius).toBeCloseTo(0.5, 4);
        expect(arc.anticlockwise).toBe(false);
      }
    }
  });

  it("merges overlapping switch + MX Spec stabilizer when combineCutouts is enabled", async () => {
    let doc = createEmptyDocument("2U Spec Key");
    (doc.nodes[doc.rootGroupId] as GroupNode).stabilizerType = "mx-spec";
    doc = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "2", height: "1" }).doc;

    const uncombined = await buildPlateGeometry(doc, null, {
      targetGroupId: doc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0,
      combineCutouts: false,
      useLocalGroupOrientation: true,
    });
    expect(uncombined.cutouts).toHaveLength(2);

    const combined = await buildPlateGeometry(doc, null, {
      targetGroupId: doc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0,
      combineCutouts: true,
      useLocalGroupOrientation: true,
    });
    expect(combined.cutouts).toHaveLength(1);
    expect(combined.cutouts[0]!.category).toBe("combined");
    // Combined cutout should contain both concave (anticlockwise=false, 0.5mm) and convex (anticlockwise=true, 0.25mm) arcs
    const arcs = combined.cutouts[0]!.contour.segments.filter((s) => s.type === "arc");
    expect(arcs.some((a) => a.type === "arc" && !a.anticlockwise)).toBe(true);
    expect(arcs.some((a) => a.type === "arc" && a.anticlockwise)).toBe(true);
  });

  it("flags overhanging cutouts without clipping them, supports rotated local orientation, and excludes ignored keys", async () => {
    let doc = createEmptyDocument("Edge Cases");
    const grp = addGroupToGroup(doc, doc.rootGroupId, "Angled Half", {
      parentOriginX: "5",
      parentOriginY: "2",
      rotationAngle: "15",
    });
    doc = grp.doc;
    // 2U key with stabilizer rotated 90° so it overhangs a 1U tall bounding box
    doc = addKeyToGroup(doc, grp.groupId, {
      x: "0",
      y: "0",
      width: "2",
      height: "1",
      stabilizerRotation: "90",
    }).doc;
    // Ignored decal key should be excluded
    doc = addKeyToGroup(doc, grp.groupId, {
      x: "3",
      y: "0",
      width: "1",
      height: "1",
      ignoreForManufacturing: true,
    }).doc;

    const localPlate = await buildPlateGeometry(doc, null, {
      targetGroupId: grp.groupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0,
      combineCutouts: false,
      useLocalGroupOrientation: true,
    });

    expect(localPlate.includedKeyCount).toBe(1);
    expect(localPlate.excludedKeyCount).toBe(1);
    expect(localPlate.targetGroupIsRotated).toBe(true);
    expect(localPlate.usedLocalOrientation).toBe(true);
    // Reference bounding box stays exact 2U × 1U in local frame
    expect(localPlate.referenceBoundsMm!.maxX - localPlate.referenceBoundsMm!.minX).toBeCloseTo(
      38.1,
      4,
    );
    expect(localPlate.referenceBoundsMm!.maxY - localPlate.referenceBoundsMm!.minY).toBeCloseTo(
      19.05,
      4,
    );
    // Stabilizer cutouts overhang and trigger warning while being preserved
    expect(localPlate.diagnostics.some((d) => d.code === "overhanging-cutouts")).toBe(true);
    expect(localPlate.cutouts.filter((c) => c.overhanging).length).toBe(2);
  });

  it("exports valid metric Y-up DXF and true-scale 1:1 mm SVG", async () => {
    let doc = createEmptyDocument("Export Check");
    doc = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "2", height: "1" }).doc;

    const plate = await buildPlateGeometry(doc, null, {
      targetGroupId: doc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0,
      combineCutouts: false,
      useLocalGroupOrientation: true,
    });

    // Default DXF export merges all outlines and cutouts into a single layer ("0")
    const dxfMerged = exportPlateDxf(plate);
    expect(dxfMerged).toContain("$INSUNITS\n70\n4");
    expect(dxfMerged).toContain("$MEASUREMENT\n70\n1");
    expect(dxfMerged).toContain("TABLE\n2\nLAYER\n70\n1\n0\nLAYER\n2\n0\n");
    expect(dxfMerged).not.toContain("\nOUTLINE\n");
    expect(dxfMerged).not.toContain("\nSWITCHES\n");
    expect(dxfMerged).not.toContain("\nSTABILIZERS\n");
    expect(dxfMerged).toContain("\nLINE\n8\n0\n");
    expect(dxfMerged).toContain("\nARC\n8\n0\n");
    // Bottom edge of 1U key (y = +19.05 in Y-down) maps to y = -19.05 in Y-up DXF
    expect(dxfMerged).toContain("-19.05");

    // Separated DXF export emits OUTLINE, SWITCHES, and STABILIZERS layers
    const dxfSeparated = exportPlateDxf(plate, { layerMode: "separated" });
    expect(dxfSeparated).toContain("OUTLINE");
    expect(dxfSeparated).toContain("SWITCHES");
    expect(dxfSeparated).toContain("STABILIZERS");
    expect(dxfSeparated).toContain("\nLINE\n");
    expect(dxfSeparated).toContain("\nARC\n");
    expect(dxfSeparated).toContain("-19.05");

    const svg = exportPlateSvg(plate);
    expect(svg).toContain('width="38.1mm"');
    expect(svg).toContain('height="19.05mm"');
    expect(svg).toContain('<g id="outline"');
    expect(svg).toContain('<g id="switches"');
    expect(svg).toContain('<g id="stabilizers"');
  });

  it("matches Cherry MX Big-Ass Enter cutouts identically to separate 1.5U top + 2.25U bottom keys (and scopes to Cherry MX only)", async () => {
    for (const stabType of ["mx-basic", "mx-small", "mx-spec"] as const) {
      let doc = createEmptyDocument(`BAE Equivalence (${stabType})`);
      const root = doc.nodes[doc.rootGroupId] as GroupNode;
      root.switchType = "Cherry MX";
      root.stabilizerType = stabType;

      // Single Big-Ass Enter key (matches user's reference JSON)
      const baeGroup = addGroupToGroup(doc, doc.rootGroupId, "BAE Single");
      doc = baeGroup.doc;
      doc = addKeyToGroup(doc, baeGroup.groupId, {
        x: "0.75",
        y: "0",
        width: "1.5",
        height: "2",
        secondary: {
          mode: "keytop",
          width: "2.25",
          height: "1",
          offsetX: "-0.75",
          offsetY: "1",
        },
      }).doc;

      // Equivalent separate 1.5U pipe + 2.25U enter keys at identical coordinates
      const equivGroup = addGroupToGroup(doc, doc.rootGroupId, "BAE Equivalent");
      doc = equivGroup.doc;
      doc = addKeyToGroup(doc, equivGroup.groupId, {
        x: "0.75",
        y: "0",
        width: "1.5",
        height: "1",
      }).doc;
      doc = addKeyToGroup(doc, equivGroup.groupId, {
        x: "0",
        y: "1",
        width: "2.25",
        height: "1",
      }).doc;

      const commonOpts = {
        outlineMode: "bounding-box" as const,
        outlinePaddingMm: 0,
        concaveFilletMm: 0.5,
        convexFilletMm: 0.25,
        kerfMm: 0,
        combineCutouts: false,
        useLocalGroupOrientation: true,
      };

      const baePlate = await buildPlateGeometry(doc, null, {
        ...commonOpts,
        targetGroupId: baeGroup.groupId,
      });
      const equivPlate = await buildPlateGeometry(doc, null, {
        ...commonOpts,
        targetGroupId: equivGroup.groupId,
      });

      expect(baePlate.cutouts.length).toBe(equivPlate.cutouts.length);

      const sortBoxes = (plate: typeof baePlate) =>
        plate.cutouts
          .map((c) => ({
            category: c.category,
            minX: Number(c.aabb.minX.toFixed(4)),
            minY: Number(c.aabb.minY.toFixed(4)),
            maxX: Number(c.aabb.maxX.toFixed(4)),
            maxY: Number(c.aabb.maxY.toFixed(4)),
          }))
          .sort((a, b) =>
            a.category.localeCompare(b.category) || a.minY - b.minY || a.minX - b.minX,
          );

      expect(sortBoxes(baePlate)).toEqual(sortBoxes(equivPlate));
      // Wire direction indicator centered on the bottom 2.25U segment (x = 1.125*19.05, y = 1.5*19.05)
      expect(baePlate.keyOverlays[0]!.stabilizerCenterMm?.x).toBeCloseTo(1.125 * 19.05, 4);
      expect(baePlate.keyOverlays[0]!.stabilizerCenterMm?.y).toBeCloseTo(1.5 * 19.05, 4);
      expect(baePlate.keyOverlays[0]!.stabilizerWireAngleDeg).toBe(0);
    }

    // Verify 180° stabilizerRotation flips the BAE stabilizer in-place around the 2.25U center
    let rotDoc = createEmptyDocument("BAE Rotated Stab");
    rotDoc = addKeyToGroup(rotDoc, rotDoc.rootGroupId, {
      x: "0.75",
      y: "0",
      width: "1.5",
      height: "2",
      stabilizerRotation: "180",
      secondary: {
        mode: "keytop",
        width: "2.25",
        height: "1",
        offsetX: "-0.75",
        offsetY: "1",
      },
    }).doc;
    const rotPlate = await buildPlateGeometry(rotDoc, null, {
      targetGroupId: rotDoc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0,
      combineCutouts: false,
      useLocalGroupOrientation: true,
    });
    const rotStabs = rotPlate.cutouts.filter((c) => c.category === "stabilizer");
    expect(rotStabs).toHaveLength(2);
    // Flipped 180° around y = 1.5*19.05 (28.575): y ∈ [28.575 - 9, 28.575 + 6] = [19.575, 34.575]
    for (const s of rotStabs) {
      expect(s.aabb.minY).toBeCloseTo(19.575, 3);
      expect(s.aabb.maxY).toBeCloseTo(34.575, 3);
    }

    // Verify non-MX switches (Alps SKCM/L) do NOT apply the Cherry MX BAE dual-switch quirk
    let alpsDoc = createEmptyDocument("Alps BAE");
    const alpsRoot = alpsDoc.nodes[alpsDoc.rootGroupId] as GroupNode;
    alpsRoot.switchType = "Alps SKCM/L";
    alpsDoc = addKeyToGroup(alpsDoc, alpsDoc.rootGroupId, {
      x: "0.75",
      y: "0",
      width: "1.5",
      height: "2",
      secondary: {
        mode: "keytop",
        width: "2.25",
        height: "1",
        offsetX: "-0.75",
        offsetY: "1",
      },
    }).doc;
    const alpsPlate = await buildPlateGeometry(alpsDoc, null, {
      targetGroupId: alpsDoc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0,
      combineCutouts: false,
      useLocalGroupOrientation: true,
    });
    expect(alpsPlate.cutouts.filter((c) => c.category === "switch")).toHaveLength(1);
  });

  it("generates NMB Hi-Tek 725 stabilizers at 2U and 2.75U+ spacings with right-side circular arcs reconstructed cleanly", async () => {
    const baseCtx = {
      widthU: D(2),
      heightU: D(1),
      effectiveWidthU: D(2),
      effectiveHeightU: D(1),
      autoOriented: false,
      pitchXMm: D("19.05"),
      pitchYMm: D("19.05"),
      quirks: new Set<"mx-6u-offcenter">(),
    };

    // 2U spacing (±13.6525 mm)
    const stabs2u = getStabilizerDef("hitek-725-4th").generator.generate(baseCtx);
    expect(stabs2u).toHaveLength(2);
    const left2u = polyBounds(stabs2u[0]!);
    const right2u = polyBounds(stabs2u[1]!);
    expect(left2u.minX).toBeCloseTo(-14.7701, 4);
    expect(left2u.maxX).toBeCloseTo(-14.7701 + 3.5814, 4);
    expect(left2u.minY).toBeCloseTo(-6.794, 4);
    expect(left2u.maxY).toBeCloseTo(2.477, 4);
    expect(right2u.minX).toBeCloseTo(12.5349, 4);
    expect(right2u.maxX).toBeCloseTo(12.5349 + 3.5814, 4);

    // 2.75U+ spacing (±20.661 mm)
    const stabs275 = getStabilizerDef("hitek-725-4th").generator.generate({
      ...baseCtx,
      widthU: D("2.75"),
      effectiveWidthU: D("2.75"),
    });
    expect(stabs275).toHaveLength(2);
    const left275 = polyBounds(stabs275[0]!);
    const right275 = polyBounds(stabs275[1]!);
    expect(left275.minX).toBeCloseTo(-21.7786, 4);
    expect(right275.minX).toBeCloseTo(19.5434, 4);
    expect(right275.maxX).toBeCloseTo(19.5434 + 3.5814, 4);

    // Filleted contour reconstructs the Ø3.5814 mm (R = 1.7907 mm) circular protrusion as a true ARC
    const filleted = filletCutoutPolygon(stabs2u[0]!, 0.5, 0.25);
    const protrusionArcs = filleted.contour.segments.filter(
      (s) => s.type === "arc" && Math.abs(s.radius - 1.7907) < 0.01,
    );
    expect(protrusionArcs).toHaveLength(1);
    expect(filleted.clampedCornerCount).toBe(0);

    // 7U spacebar: 2 outer dummy-switch cutouts at ±57.15 mm + 2 inner 12.7×6.35 mm rects at (±39.418125, -2.50875)
    const stabs7u = getStabilizerDef("hitek-725-4th").generator.generate({
      ...baseCtx,
      widthU: D(7),
      effectiveWidthU: D(7),
    });
    expect(stabs7u).toHaveLength(4);
    expect(stabs7u[0]).toHaveLength(8);
    expect(stabs7u[1]).toHaveLength(8);
    const outer7Left = polyBounds(stabs7u[0]!);
    const outer7Right = polyBounds(stabs7u[1]!);
    expect((outer7Left.minX + outer7Left.maxX) / 2).toBeCloseTo(-57.15, 4);
    expect((outer7Right.minX + outer7Right.maxX) / 2).toBeCloseTo(57.15, 4);
    expect(outer7Left.minY).toBeCloseTo(-8.31, 4);
    const inner7Left = polyBounds(stabs7u[2]!);
    const inner7Right = polyBounds(stabs7u[3]!);
    expect(inner7Left.width).toBeCloseTo(12.7, 4);
    expect(inner7Left.height).toBeCloseTo(6.35, 4);
    expect((inner7Left.minX + inner7Left.maxX) / 2).toBeCloseTo(-39.418125, 5);
    expect((inner7Right.minX + inner7Right.maxX) / 2).toBeCloseTo(39.418125, 5);
    expect((inner7Left.minY + inner7Left.maxY) / 2).toBeCloseTo(-2.50875, 5);

    // 8U spacebar: 2 outer dummy-switch cutouts at ±66.675 mm + 2 inner 12.7×6.35 mm rects at (±48.943125, -2.50875)
    const stabs8u = getStabilizerDef("hitek-725-4th").generator.generate({
      ...baseCtx,
      widthU: D(8),
      effectiveWidthU: D(8),
    });
    expect(stabs8u).toHaveLength(4);
    const outer8Left = polyBounds(stabs8u[0]!);
    const outer8Right = polyBounds(stabs8u[1]!);
    expect((outer8Left.minX + outer8Left.maxX) / 2).toBeCloseTo(-66.675, 4);
    expect((outer8Right.minX + outer8Right.maxX) / 2).toBeCloseTo(66.675, 4);
    const inner8Left = polyBounds(stabs8u[2]!);
    const inner8Right = polyBounds(stabs8u[3]!);
    expect((inner8Left.minX + inner8Left.maxX) / 2).toBeCloseTo(-48.943125, 5);
    expect((inner8Right.minX + inner8Right.maxX) / 2).toBeCloseTo(48.943125, 5);

    // Big-Ass Enter quirk for NMB Hi-Tek 725: switch rotated 90° CCW (notch facing left) at (-4.5125, -0.25)
    // and two side stabilizers at (-20.5653, +8.382) and (+6.7143, +8.382) relative to 1.5×2U column center
    const baeCtx = {
      ...baseCtx,
      widthU: D("1.5"),
      heightU: D(2),
      effectiveWidthU: D(2),
      effectiveHeightU: D("1.5"),
      autoOriented: true,
      secondary: {
        mode: "keytop" as const,
        width: "2.25",
        height: "1",
        offsetX: "-0.75",
        offsetY: "1",
      },
    };
    const baeSwitchPolys = getSwitchCutoutStyleDef("hitek-725").generator.generate(baeCtx);
    expect(baeSwitchPolys).toHaveLength(1);
    const baeSw = polyBounds(baeSwitchPolys[0]!);
    expect(baeSw.minX).toBeCloseTo(-12.8225, 4); // notch faces left (-4.5125 - 8.31)
    expect(baeSw.maxX).toBeCloseTo(3.2975, 4);   // right edge (-4.5125 + 7.81)
    expect(baeSw.minY).toBeCloseTo(-8.06, 4);    // top edge (-0.25 - 7.81)
    expect(baeSw.maxY).toBeCloseTo(7.56, 4);     // bottom edge (-0.25 + 7.81)

    const baeStabPolys = getStabilizerDef("hitek-725-4th").generator.generate(baeCtx);
    expect(baeStabPolys).toHaveLength(2);
    const baeLeftStab = polyBounds(baeStabPolys[0]!);
    const baeRightStab = polyBounds(baeStabPolys[1]!);
    expect(baeLeftStab.minX).toBeCloseTo(-21.6829, 4);
    expect(baeLeftStab.maxX).toBeCloseTo(-21.6829 + 3.5814, 4);
    expect(baeLeftStab.minY).toBeCloseTo(3.7465, 4);
    expect(baeLeftStab.maxY).toBeCloseTo(13.0175, 4);
    expect(baeRightStab.minX).toBeCloseTo(5.5967, 4);
    expect(baeRightStab.maxX).toBeCloseTo(5.5967 + 3.5814, 4);
    expect(baeRightStab.minY).toBeCloseTo(3.7465, 4);
    expect(baeRightStab.maxY).toBeCloseTo(13.0175, 4);
  });

  it("generates Kailh Choc V1 stepped side stabilizers for 2U (24 mm) and 6.25U (76 mm)", async () => {
    const baseCtx = {
      widthU: D(2),
      heightU: D(1),
      effectiveWidthU: D(2),
      effectiveHeightU: D(1),
      autoOriented: false,
      pitchXMm: D(18),
      pitchYMm: D(17),
      quirks: new Set<"mx-6u-offcenter">(),
    };

    const chocGen = getStabilizerDef("choc-v1").generator;

    // 1U produces no stabilizer cutouts
    expect(
      chocGen.generate({ ...baseCtx, widthU: D(1), effectiveWidthU: D(1) }),
    ).toHaveLength(0);

    // 2U: stepped cutouts at ±12.0 mm (24 mm center-to-center), neck pointing up (y = -8.45)
    const stabs2u = chocGen.generate(baseCtx);
    expect(stabs2u).toHaveLength(2);
    expect(stabs2u[0]).toHaveLength(8);
    expect(stabs2u[1]).toHaveLength(8);

    const left2u = polyBounds(stabs2u[0]!);
    const right2u = polyBounds(stabs2u[1]!);
    expect(left2u.minX).toBeCloseTo(-15.15, 5);
    expect(left2u.maxX).toBeCloseTo(-8.85, 5);
    expect((left2u.minX + left2u.maxX) / 2).toBeCloseTo(-12.0, 5);
    expect(left2u.minY).toBeCloseTo(-8.45, 5);
    expect(left2u.maxY).toBeCloseTo(3.05, 5);
    expect(right2u.minX).toBeCloseTo(8.85, 5);
    expect(right2u.maxX).toBeCloseTo(15.15, 5);
    expect((right2u.minX + right2u.maxX) / 2).toBeCloseTo(12.0, 5);
    expect(right2u.minY).toBeCloseTo(-8.45, 5);
    expect(right2u.maxY).toBeCloseTo(3.05, 5);

    // Narrow top neck spans 3.6 mm at y = -8.45
    const leftNeckVerts = stabs2u[0]!.filter((p) => Math.abs(p.y - -8.45) < 1e-4);
    expect(leftNeckVerts).toHaveLength(2);
    expect(Math.abs(leftNeckVerts[0]!.x - leftNeckVerts[1]!.x)).toBeCloseTo(3.6, 5);

    // 6.25U: same shape, 76 mm center-to-center (±38.0 mm)
    const stabs625 = chocGen.generate({
      ...baseCtx,
      widthU: D("6.25"),
      effectiveWidthU: D("6.25"),
    });
    expect(stabs625).toHaveLength(2);
    const left625 = polyBounds(stabs625[0]!);
    const right625 = polyBounds(stabs625[1]!);
    expect(left625.minX).toBeCloseTo(-41.15, 5);
    expect(left625.maxX).toBeCloseTo(-34.85, 5);
    expect((left625.minX + left625.maxX) / 2).toBeCloseTo(-38.0, 5);
    expect(right625.minX).toBeCloseTo(34.85, 5);
    expect(right625.maxX).toBeCloseTo(41.15, 5);
    expect((right625.minX + right625.maxX) / 2).toBeCloseTo(38.0, 5);
    expect(right625.minY).toBeCloseTo(-8.45, 5);
    expect(right625.maxY).toBeCloseTo(3.05, 5);

    // Full plate pipeline with default 0.5 / 0.25 mm fillets produces 0 clamped corners
    let doc = createEmptyDocument("Choc V1 2U");
    (doc.nodes[doc.rootGroupId] as GroupNode).switchType = "Kailh Choc V1 (CPG13500)";
    doc = addKeyToGroup(doc, doc.rootGroupId, { width: "2", height: "1" }).doc;
    const plate = await buildPlateGeometry(doc, null, {
      targetGroupId: doc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0,
      combineCutouts: true,
      useLocalGroupOrientation: true,
    });
    expect(plate.cutouts).toHaveLength(3); // 1 switch + 2 non-overlapping stepped stabs
    expect(plate.diagnostics.find((d) => d.code === "clamped-fillets")).toBeUndefined();
    // Choc V1 stabilizer wire sits on the north (-Y) side -> 180° at 0° rotation
    expect(plate.keyOverlays[0]!.stabilizerWireAngleDeg).toBe(180);

    // Hi-Tek 725 also defaults to north (-Y -> 180°), and 180° stabilizerRotation flips it south (0°)
    let hiTekDoc = createEmptyDocument("Hi-Tek Wire Side");
    (hiTekDoc.nodes[hiTekDoc.rootGroupId] as GroupNode).switchType = "NMB Hi-Tek 725";
    hiTekDoc = addKeyToGroup(hiTekDoc, hiTekDoc.rootGroupId, { width: "2", height: "1" }).doc;
    hiTekDoc = addKeyToGroup(hiTekDoc, hiTekDoc.rootGroupId, {
      x: "2",
      width: "2",
      height: "1",
      stabilizerRotation: "180",
    }).doc;
    const hiTekPlate = await buildPlateGeometry(hiTekDoc, null, {
      targetGroupId: hiTekDoc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0,
      combineCutouts: false,
      useLocalGroupOrientation: true,
    });
    expect(hiTekPlate.keyOverlays[0]!.stabilizerWireAngleDeg).toBe(180);
    expect(hiTekPlate.keyOverlays[1]!.stabilizerWireAngleDeg).toBe(0);
  });

  it("generates Kailh Choc V2 PCB-Mounted stabilizer (2U only) and merges cleanly with 14×14 switch cutout", async () => {
    const baseCtx = {
      widthU: D(2),
      heightU: D(1),
      effectiveWidthU: D(2),
      effectiveHeightU: D(1),
      autoOriented: false,
      pitchXMm: D("19.05"),
      pitchYMm: D("19.05"),
      quirks: new Set<"mx-6u-offcenter">(),
    };

    const chocV2PcbGen = stabilizerChocV2PcbMountGenerator;

    // Only 2U..2.75U (<3U) emit cutouts; 1U and 6.25U emit nothing
    expect(
      chocV2PcbGen.generate({ ...baseCtx, widthU: D(1), effectiveWidthU: D(1) }),
    ).toHaveLength(0);
    expect(
      chocV2PcbGen.generate({ ...baseCtx, widthU: D("6.25"), effectiveWidthU: D("6.25") }),
    ).toHaveLength(0);

    const polys2u = chocV2PcbGen.generate(baseCtx);
    expect(polys2u).toHaveLength(1);
    const b = polyBounds(polys2u[0]!);
    expect(b.minX).toBeCloseTo(-14.9356, 4);
    expect(b.maxX).toBeCloseTo(14.9356, 4);
    expect(b.minY).toBeCloseTo(-9.45, 4); // pill apex pointing up (-6.41875 - 3.03125)
    expect(b.maxY).toBeCloseTo(10.85, 4);
    // Center connecting bar bottom sits at y = 9.85 (1.0 mm step above 10.85 leg bottoms)
    const barBottomVerts = polys2u[0]!.filter((p) => Math.abs(p.y - 9.85) < 1e-4);
    expect(barBottomVerts).toHaveLength(2);
    expect(Math.abs(barBottomVerts[0]!.x - barBottomVerts[1]!.x)).toBeCloseTo(17.7462, 4);

    // Combined with 14×14 mm Choc V2 switch cutout: merges into 1 cutout with 2 reconstructed pill ARCs (R = 3.03125)
    const sw14 = getSwitchCutoutStyleDef("choc-v2-14").generator.generate(baseCtx);
    const mergedPolys = await unionCutoutPolygons([...sw14, ...polys2u]);
    expect(mergedPolys).toHaveLength(1);
    const filleted = filletCutoutPolygon(mergedPolys[0]!.poly, 0.5, 0.25);
    const mergedAabb = computeContourAabb(filleted.contour);
    expect(mergedAabb.maxX - mergedAabb.minX).toBeCloseTo(29.8712, 3);
    expect(mergedAabb.maxY - mergedAabb.minY).toBeCloseTo(20.3, 3); // -9.45 to +10.85
    const pillArcs = filleted.contour.segments.filter(
      (s) => s.type === "arc" && Math.abs(s.radius - 3.03125) < 0.01,
    );
    expect(pillArcs).toHaveLength(2);
    expect(filleted.clampedCornerCount).toBe(0);
  });

  it("generates Gateron Low Profile 2.0 / 3.0 stabilizers for 2U (24 mm) and 6.25U (100 mm)", async () => {
    const baseCtx = {
      widthU: D(2),
      heightU: D(1),
      effectiveWidthU: D(2),
      effectiveHeightU: D(1),
      autoOriented: false,
      pitchXMm: D("19.05"),
      pitchYMm: D("19.05"),
      quirks: new Set<"mx-6u-offcenter">(),
    };

    const glpGen = getStabilizerDef("gateron-lp").generator;

    // 1U produces no stabilizer cutout
    expect(
      glpGen.generate({ ...baseCtx, widthU: D(1), effectiveWidthU: D(1) }),
    ).toHaveLength(0);

    // 2U: 20-vertex closed dumbbell at ±12 mm (x ∈ [-15, +15], y ∈ [-5.65, +8.025])
    const stabs2u = glpGen.generate(baseCtx);
    expect(stabs2u).toHaveLength(1);
    expect(stabs2u[0]).toHaveLength(20);
    const b2 = polyBounds(stabs2u[0]!);
    expect(b2.minX).toBeCloseTo(-15, 5);
    expect(b2.maxX).toBeCloseTo(15, 5);
    expect(b2.minY).toBeCloseTo(-5.65, 5);
    expect(b2.maxY).toBeCloseTo(8.025, 5);

    // 6.25U: same shape at ±50 mm (100 mm center-to-center -> x ∈ [-53, +53])
    const stabs625 = glpGen.generate({
      ...baseCtx,
      widthU: D("6.25"),
      effectiveWidthU: D("6.25"),
    });
    expect(stabs625).toHaveLength(1);
    expect(stabs625[0]).toHaveLength(20);
    const b625 = polyBounds(stabs625[0]!);
    expect(b625.minX).toBeCloseTo(-53, 5);
    expect(b625.maxX).toBeCloseTo(53, 5);
    expect(b625.minY).toBeCloseTo(-5.65, 5);
    expect(b625.maxY).toBeCloseTo(8.025, 5);

    // Full plate build for both GLP 2.0 and GLP 3.0 defaults to gateron-lp and merges cleanly with 14×14 switch
    for (const sw of ["Gateron Low Profile 2.0", "Gateron Low Profile 3.0"] as const) {
      let doc = createEmptyDocument(sw);
      (doc.nodes[doc.rootGroupId] as GroupNode).switchType = sw;
      doc = addKeyToGroup(doc, doc.rootGroupId, { width: "2", height: "1" }).doc;
      const plate = await buildPlateGeometry(doc, null, {
        targetGroupId: doc.rootGroupId,
        outlineMode: "bounding-box",
        outlinePaddingMm: 0,
        concaveFilletMm: 0.5,
        convexFilletMm: 0.25,
        kerfMm: 0,
        combineCutouts: true,
        useLocalGroupOrientation: true,
      });
      expect(plate.cutouts).toHaveLength(1);
      const merged = plate.cutouts[0]!;
      expect(merged.aabb.maxX - merged.aabb.minX).toBeCloseTo(30, 4);
      expect(merged.aabb.maxY - merged.aabb.minY).toBeCloseTo(15.025, 4); // -7.0 to +8.025
      expect(plate.diagnostics.find((d) => d.code === "clamped-fillets")).toBeUndefined();
    }
  });

  it("generates Kailh Choc V2 Plate Mount - Variant A stabilizers for 2U and 6.25U", async () => {
    const baseCtx = {
      widthU: D(2),
      heightU: D(1),
      effectiveWidthU: D(2),
      effectiveHeightU: D(1),
      autoOriented: false,
      pitchXMm: D("19.05"),
      pitchYMm: D("19.05"),
      quirks: new Set<"mx-6u-offcenter">(),
    };

    const varAGen = getStabilizerDef("choc-v2-plate-a").generator;

    // 1U produces no stabilizer cutout
    expect(
      varAGen.generate({ ...baseCtx, widthU: D(1), effectiveWidthU: D(1) }),
    ).toHaveLength(0);

    // 2U: 16-vertex closed polygon at ±11.9025 mm (x ∈ [-14.93375, +14.93375], y ∈ [-4.15, +9.90])
    const stabs2u = varAGen.generate(baseCtx);
    expect(stabs2u).toHaveLength(1);
    expect(stabs2u[0]).toHaveLength(16);
    const b2 = polyBounds(stabs2u[0]!);
    expect(b2.minX).toBeCloseTo(-14.93375, 5);
    expect(b2.maxX).toBeCloseTo(14.93375, 5);
    expect(b2.minY).toBeCloseTo(-4.15, 5);
    expect(b2.maxY).toBeCloseTo(9.9, 5);

    // 6.25U: same profile at ±50.0 mm (100 mm center-to-center -> x ∈ [-53.03125, +53.03125])
    const stabs625 = varAGen.generate({
      ...baseCtx,
      widthU: D("6.25"),
      effectiveWidthU: D("6.25"),
    });
    expect(stabs625).toHaveLength(1);
    expect(stabs625[0]).toHaveLength(16);
    const b625 = polyBounds(stabs625[0]!);
    expect(b625.minX).toBeCloseTo(-53.03125, 5);
    expect(b625.maxX).toBeCloseTo(53.03125, 5);
    expect(b625.minY).toBeCloseTo(-4.15, 5);
    expect(b625.maxY).toBeCloseTo(9.9, 5);

    // Full plate build with choc-v2-plate-a merges cleanly with 14×14 mm switch cutout
    let doc = createEmptyDocument("Choc V2 Var A 2U");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    root.switchType = "Kailh Choc V2 (CPG135301)";
    root.stabilizerType = "choc-v2-plate-a";
    doc = addKeyToGroup(doc, doc.rootGroupId, { width: "2", height: "1" }).doc;
    const plate = await buildPlateGeometry(doc, null, {
      targetGroupId: doc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.5,
      convexFilletMm: 0.25,
      kerfMm: 0,
      combineCutouts: true,
      useLocalGroupOrientation: true,
    });
    expect(plate.cutouts).toHaveLength(1);
    const merged = plate.cutouts[0]!;
    expect(merged.aabb.maxX - merged.aabb.minX).toBeCloseTo(29.8675, 4);
    expect(merged.aabb.maxY - merged.aabb.minY).toBeCloseTo(16.9, 4); // -7.0 to +9.90
    expect(plate.diagnostics.find((d) => d.code === "clamped-fillets")).toBeUndefined();
  });

  it("generates Kailh Choc V2 Plate Mount - Variant B stabilizers for 2U and 6.25U", async () => {
    const baseCtx = {
      widthU: D(2),
      heightU: D(1),
      effectiveWidthU: D(2),
      effectiveHeightU: D(1),
      autoOriented: false,
      pitchXMm: D("19.05"),
      pitchYMm: D("19.05"),
      quirks: new Set<"mx-6u-offcenter">(),
    };

    const varBGen = getStabilizerDef("choc-v2-plate-b").generator;

    // 1U produces no stabilizer cutout
    expect(
      varBGen.generate({ ...baseCtx, widthU: D(1), effectiveWidthU: D(1) }),
    ).toHaveLength(0);

    // 2U: 20-vertex closed stepped polygon at ±12.0 mm (x ∈ [-14.975, +14.975], y ∈ [-3.6309, +9.8809])
    const stabs2u = varBGen.generate(baseCtx);
    expect(stabs2u).toHaveLength(1);
    expect(stabs2u[0]).toHaveLength(20);
    const b2 = polyBounds(stabs2u[0]!);
    expect(b2.minX).toBeCloseTo(-14.975, 5);
    expect(b2.maxX).toBeCloseTo(14.975, 5);
    expect(b2.minY).toBeCloseTo(-3.6309, 5);
    expect(b2.maxY).toBeCloseTo(9.8809, 5);

    // 6.25U: same profile at ±50.0 mm (100 mm center-to-center -> x ∈ [-52.975, +52.975])
    const stabs625 = varBGen.generate({
      ...baseCtx,
      widthU: D("6.25"),
      effectiveWidthU: D("6.25"),
    });
    expect(stabs625).toHaveLength(1);
    expect(stabs625[0]).toHaveLength(20);
    const b625 = polyBounds(stabs625[0]!);
    expect(b625.minX).toBeCloseTo(-52.975, 5);
    expect(b625.maxX).toBeCloseTo(52.975, 5);
    expect(b625.minY).toBeCloseTo(-3.6309, 5);
    expect(b625.maxY).toBeCloseTo(9.8809, 5);

    // Full plate build keeps switch & Variant B stabilizer as 2 separate non-overlapping cutouts
    let doc = createEmptyDocument("Choc V2 Var B 2U");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    root.switchType = "Kailh Choc V2 (CPG135301)";
    root.stabilizerType = "choc-v2-plate-b";
    doc = addKeyToGroup(doc, doc.rootGroupId, { width: "2", height: "1" }).doc;
    const plate = await buildPlateGeometry(doc, null, {
      targetGroupId: doc.rootGroupId,
      outlineMode: "bounding-box",
      outlinePaddingMm: 0,
      concaveFilletMm: 0.4,
      convexFilletMm: 0.2,
      kerfMm: 0,
      combineCutouts: true,
      useLocalGroupOrientation: true,
    });
    expect(plate.cutouts).toHaveLength(2); // 14×14 switch + non-overlapping Variant B stabilizer
    expect(plate.diagnostics.find((d) => d.code === "clamped-fillets")).toBeUndefined();
  });
});
