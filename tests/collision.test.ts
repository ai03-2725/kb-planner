import { describe, expect, it } from "vitest";
import {
  detectCollisions,
  measureKeyPairDistance,
  measureMovingKeysClearance,
} from "../src/engine/collision";
import { buildResolvedScene } from "../src/engine/geometry";
import { hitTestMarquee, hitTestPoint } from "../src/engine/hitTest";
import { addGroupToGroup, addKeyToGroup } from "../src/engine/operations";
import { createEmptyDocument, createSpecialKeyNode } from "../src/model/defaults";
import type { GroupNode } from "../src/model/schema";

describe("collision and clearance checking", () => {
  it("does not flag flush adjacent keys in unit mode and measures exact 0.95mm keycap gap", () => {
    let doc = createEmptyDocument();
    const k1 = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = k1.doc;
    const k2 = addKeyToGroup(doc, doc.rootGroupId, { x: "1", y: "0", width: "1", height: "1" });
    doc = k2.doc;

    const scene = buildResolvedScene(doc);
    const unitReport = detectCollisions(scene, "unit", 0.35);
    expect(unitReport.issues).toHaveLength(0);

    const unitDist = measureKeyPairDistance(scene.keys[k1.keyId]!, scene.keys[k2.keyId]!, "unit");
    expect(unitDist.distanceMm).toBe(0);

    const keycapDist = measureKeyPairDistance(
      scene.keys[k1.keyId]!,
      scene.keys[k2.keyId]!,
      "keycap",
    );
    expect(keycapDist.distanceMm).toBeCloseTo(0.95, 5); // 2 * 0.475mm
  });

  it("flags keycap minimum clearance violations and unit overlaps accurately", () => {
    let doc = createEmptyDocument();
    // Place second key at x = 0.96U -> unit overlap = 0.04 * 19.05 = 0.762mm,
    // keycap clearance = 0.95 - 0.762 = 0.188mm (< 0.35mm threshold!)
    const k1 = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = k1.doc;
    const k2 = addKeyToGroup(doc, doc.rootGroupId, { x: "0.96", y: "0", width: "1", height: "1" });
    doc = k2.doc;

    const scene = buildResolvedScene(doc);
    const unitReport = detectCollisions(scene, "unit", 0.35);
    expect(unitReport.issues).toHaveLength(1);
    expect(unitReport.issues[0]!.kind).toBe("overlap");
    expect(unitReport.issues[0]!.distanceMm).toBeCloseTo(-0.762, 3);
    expect(unitReport.issues[0]!.overlapPolygons.length).toBeGreaterThan(0);

    const clearanceReport = detectCollisions(scene, "keycap", 0.35);
    expect(clearanceReport.issues).toHaveLength(1);
    expect(clearanceReport.issues[0]!.kind).toBe("clearance");
    expect(clearanceReport.issues[0]!.distanceMm).toBeCloseTo(0.188, 3);

    // Lowering clearance threshold to 0.15mm clears the warning
    const relaxedReport = detectCollisions(scene, "keycap", 0.15);
    expect(relaxedReport.issues).toHaveLength(0);
  });

  it("does not falsely collide a 1U key nestled in an ISO Enter cutout", () => {
    let doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    // ISO Enter at x=1.25, y=0 -> top spans [1.0, 2.5] x [0, 1], bottom spans [1.25, 2.5] x [1, 2]
    const iso = createSpecialKeyNode(root.id, "iso-enter", "1.25", "0");
    root.childIds.push(iso.id);
    doc.nodes[iso.id] = iso;

    // 1U key at [0.25, 1.25] x [1, 2] sits flush inside the ISO Enter's lower-left notch!
    const notchKey = addKeyToGroup(doc, root.id, { x: "0.25", y: "1", width: "1", height: "1" });
    doc = notchKey.doc;

    const scene = buildResolvedScene(doc);
    const report = detectCollisions(scene, "unit", 0.35);
    expect(report.issues).toHaveLength(0);
  });

  it("skips keys in groups with ignoreCollisions enabled", () => {
    let doc = createEmptyDocument();
    const refGroup = addGroupToGroup(doc, doc.rootGroupId, "Reference", {
      ignoreCollisions: true,
    });
    doc = refGroup.doc;
    doc = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0" }).doc;
    doc = addKeyToGroup(doc, refGroup.groupId, { x: "0", y: "0" }).doc; // completely overlapping

    const scene = buildResolvedScene(doc);
    expect(detectCollisions(scene, "unit", 0.35).issues).toHaveLength(0);
  });

  it("tracks live Move Mode clearance depending on collision check mode (none, unit, keycap)", () => {
    let doc = createEmptyDocument();
    // Two 1U keys at x=0 and x=1 -> flush unit bounds (0mm gap), 0.95mm keycap gap
    const k1 = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = k1.doc;
    const k2 = addKeyToGroup(doc, doc.rootGroupId, { x: "1", y: "0", width: "1", height: "1" });
    doc = k2.doc;
    const scene = buildResolvedScene(doc);
    const moving = new Set([k1.keyId]);

    // Mode "none": never returns clearance/overlap warnings even when overlapping
    expect(measureMovingKeysClearance(scene, moving, { x: 2, y: 0 }, "none", 0.35)).toBeNull();

    // Mode "unit": flush touch (0mm) or separated returns null; only strict unit overlap warns
    expect(measureMovingKeysClearance(scene, moving, { x: -1, y: 0 }, "unit", 0.35)).toBeNull();
    expect(measureMovingKeysClearance(scene, moving, { x: 0, y: 0 }, "unit", 0.35)).toBeNull();
    const unitOverlap = measureMovingKeysClearance(scene, moving, { x: 0.5, y: 0 }, "unit", 0.35);
    expect(unitOverlap?.mode).toBe("unit");
    expect(unitOverlap?.severity).toBe("overlap");
    expect(unitOverlap?.distanceMm).toBeCloseTo(-0.5, 3);
    expect(unitOverlap?.overlapPolygons.length).toBeGreaterThan(0);

    // Mode "keycap": far -> null, approaching -> blue, < limit -> orange, < 0 -> red
    expect(measureMovingKeysClearance(scene, moving, { x: -5, y: 0 }, "keycap", 0.35)).toBeNull();

    const approaching = measureMovingKeysClearance(scene, moving, { x: 0, y: 0 }, "keycap", 0.35);
    expect(approaching?.mode).toBe("keycap");
    expect(approaching?.severity).toBe("approaching");
    expect(approaching?.distanceMm).toBeCloseTo(0.95, 3);

    const clearance = measureMovingKeysClearance(scene, moving, { x: 0.75, y: 0 }, "keycap", 0.35);
    expect(clearance?.severity).toBe("clearance");
    expect(clearance?.distanceMm).toBeCloseTo(0.2, 3);

    const overlap = measureMovingKeysClearance(scene, moving, { x: 1.25, y: 0 }, "keycap", 0.35);
    expect(overlap?.severity).toBe("overlap");
    expect(overlap?.distanceMm).toBeCloseTo(-0.3, 3);
  });
});

describe("canvas point and CAD marquee hit-testing", () => {
  it("selects parent subgroup on click, skips locked keys, and honors L->R enclosed vs R->L crossing marquee", () => {
    let doc = createEmptyDocument();
    const kLoose = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0" });
    doc = kLoose.doc;
    const kLocked = addKeyToGroup(doc, doc.rootGroupId, { x: "1", y: "0", locked: true });
    doc = kLocked.doc;
    const sub = addGroupToGroup(doc, doc.rootGroupId, "Sub", { parentOriginX: "2", parentOriginY: "0" });
    doc = sub.doc;
    doc = addKeyToGroup(doc, sub.groupId, { x: "0", y: "0" }).doc;

    const scene = buildResolvedScene(doc);

    // Click loose key
    expect(hitTestPoint(doc, scene, doc.rootGroupId, { x: 9.5, y: 9.5 })).toBe(kLoose.keyId);
    // Click locked key -> ignored on canvas
    expect(hitTestPoint(doc, scene, doc.rootGroupId, { x: 19.05 + 9.5, y: 9.5 })).toBeNull();
    // Click key inside subgroup -> selects the subgroup
    expect(hitTestPoint(doc, scene, doc.rootGroupId, { x: 38.1 + 9.5, y: 9.5 })).toBe(sub.groupId);

    // L -> R marquee partially covering kLoose (not enclosed) selects nothing
    const lrPartial = hitTestMarquee(
      doc,
      scene,
      doc.rootGroupId,
      { x: 5, y: 5 },
      { x: 15, y: 15 },
    );
    expect(lrPartial.mode).toBe("enclosed");
    expect(lrPartial.selectedIds).toEqual([]);

    // R -> L marquee over same region (crossing) selects kLoose
    const rlPartial = hitTestMarquee(
      doc,
      scene,
      doc.rootGroupId,
      { x: 15, y: 5 },
      { x: 5, y: 15 },
    );
    expect(rlPartial.mode).toBe("crossing");
    expect(rlPartial.selectedIds).toEqual([kLoose.keyId]);

    // L -> R marquee enclosing everything skips locked key and selects kLoose + sub
    const lrAll = hitTestMarquee(
      doc,
      scene,
      doc.rootGroupId,
      { x: -1, y: -1 },
      { x: 100, y: 30 },
    );
    expect(lrAll.selectedIds).toEqual([kLoose.keyId, sub.groupId]);
  });
});
