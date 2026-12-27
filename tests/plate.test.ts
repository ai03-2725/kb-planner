import { describe, expect, it } from "vitest";
import { D } from "../src/engine/decimal";
import {
  addGroupToGroup,
  addKeyToGroup,
  mirrorNodes,
  ungroupGroup,
} from "../src/engine/operations";
import { importKleJson } from "../src/importers/kle";
import { createEmptyDocument } from "../src/model/defaults";
import { resolveKeyAttributes, resolveManufacturingAttributes } from "../src/model/resolve";
import type { GroupNode, KeyNode } from "../src/model/schema";
import { deserializeDocument, serializeDocument } from "../src/model/serialize";
import { buildPlateGeometry } from "../src/plate/builder";
import { getStabilizerDef, getSwitchCutoutStyleDef } from "../src/plate/catalog";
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

    // Choc V1 defaults to 13.8 mm tight cutout and none stabilizer
    const chocAttrs = resolveKeyAttributes(doc, chocKey.keyId);
    expect(chocAttrs.switchCutoutStyle.value).toBe("choc-v1-13.8");
    expect(chocAttrs.stabilizerType.value).toBe("none");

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

    expect(res.stats.ignoredSwitchRotationCount).toBe(1);
    const root = res.document.nodes[res.document.rootGroupId] as GroupNode;
    const key = res.document.nodes[root.childIds[0]!] as KeyNode;
    expect(key.stabilizerRotation).toBe("180");
    expect(key.disableAutoOrient).toBe(true);
    expect(key.switchQuirks).toEqual(["mx-6u-offcenter"]);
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

    const dxf = exportPlateDxf(plate);
    expect(dxf).toContain("$INSUNITS\n70\n4");
    expect(dxf).toContain("$MEASUREMENT\n70\n1");
    expect(dxf).toContain("OUTLINE");
    expect(dxf).toContain("SWITCHES");
    expect(dxf).toContain("STABILIZERS");
    expect(dxf).toContain("\nLINE\n");
    expect(dxf).toContain("\nARC\n");
    // Bottom edge of 1U key (y = +19.05 in Y-down) maps to y = -19.05 in Y-up DXF
    expect(dxf).toContain("-19.05");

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
});
