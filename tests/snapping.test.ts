import { describe, expect, it } from "vitest";
import { D } from "../src/engine/decimal";
import { addGroupToGroup, addKeyToGroup, nudgeNodes } from "../src/engine/operations";
import {
  computeSnappedMove,
  pickNearestSelectionAnchor,
} from "../src/engine/snapping";
import { getKeyStemWorldMm } from "../src/engine/transforms";
import { createEmptyDocument } from "../src/model/defaults";
import type { KeyNode, SnapSettings } from "../src/model/schema";

const ALL_SNAPS: SnapSettings = {
  gridMode: "group",
  keyCorners: true,
  keyEdges: true,
  keyCenters: true,
};

describe("Move mode auto-anchor & exact decimal snapping", () => {
  it("picks the nearest unit-bound corner or center to the cursor", () => {
    let doc = createEmptyDocument();
    const k1 = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = k1.doc;

    // Near top-left corner (0, 0)
    const nearCorner = pickNearestSelectionAnchor(doc, [k1.keyId], { x: 1.2, y: 1.5 });
    expect(nearCorner?.kind).toBe("corner");
    expect(nearCorner?.worldMm.x.toString()).toBe("0");
    expect(nearCorner?.worldMm.y.toString()).toBe("0");

    // Near center (9.525, 9.525)
    const nearCenter = pickNearestSelectionAnchor(doc, [k1.keyId], { x: 9.8, y: 9.2 });
    expect(nearCenter?.kind).toBe("center");
    expect(nearCenter?.worldMm.x.toString()).toBe("9.525");
    expect(nearCenter?.worldMm.y.toString()).toBe("9.525");
  });

  it("snaps cleanly to exact 0.25U group grid multiples even inside a 30° rotated subgroup", () => {
    let doc = createEmptyDocument();
    const grp = addGroupToGroup(doc, doc.rootGroupId, "Rotated", {
      parentOriginX: "2",
      parentOriginY: "1",
      rotationAngle: "30",
    });
    doc = grp.doc;
    const k = addKeyToGroup(doc, grp.groupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = k.doc;

    const anchor = pickNearestSelectionAnchor(doc, [k.keyId], {
      x: 2 * 19.05,
      y: 1 * 19.05,
    })!;
    expect(anchor.kind).toBe("corner");

    // Move roughly +1.25U along the rotated group's local +X axis (with slight cursor jitter)
    const rad = (30 * Math.PI) / 180;
    const approxDxWorld = Math.cos(rad) * (1.26 * 19.05);
    const approxDyWorld = Math.sin(rad) * (1.26 * 19.05);

    const res = computeSnappedMove({
      doc,
      activeGroupId: grp.groupId,
      selectedIds: [k.keyId],
      anchorStartMm: anchor.worldMm,
      cursorStartMm: { x: 0, y: 0 },
      cursorCurrentMm: { x: approxDxWorld, y: approxDyWorld },
      snapSettings: ALL_SNAPS,
      stepU: "0.25",
      snapRadiusMm: 3,
      disableSnapping: false,
    });

    expect(res.kind).toBe("group-grid");
    // Exact decimal snap with zero float dust!
    expect(res.deltaActiveU.dx).toBe("1.25");
    expect(res.deltaActiveU.dy).toBe("0");

    const movedDoc = nudgeNodes(doc, [k.keyId], res.deltaActiveU.dx, res.deltaActiveU.dy);
    expect((movedDoc.nodes[k.keyId] as KeyNode).x).toBe("1.25");
    expect((movedDoc.nodes[k.keyId] as KeyNode).y).toBe("0");
  });

  it("snaps to an unselected key's exact corner, center, or edge and respects Shift free-form override", () => {
    let doc = createEmptyDocument();
    const kMove = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = kMove.doc;
    // Target key at non-grid coordinate (2.37, 0.13)
    const kTarget = addKeyToGroup(doc, doc.rootGroupId, {
      x: "2.37",
      y: "0.13",
      width: "1",
      height: "1",
    });
    doc = kTarget.doc;

    // Anchor on top-left corner (0, 0) of kMove
    const anchor = pickNearestSelectionAnchor(doc, [kMove.keyId], { x: 0.5, y: 0.5 })!;

    // 1. Move near kTarget's top-left corner (2.37U, 0.13U) -> exact corner snap!
    const targetCornerX = 2.37 * 19.05;
    const targetCornerY = 0.13 * 19.05;
    const cornerSnap = computeSnappedMove({
      doc,
      activeGroupId: doc.rootGroupId,
      selectedIds: [kMove.keyId],
      anchorStartMm: anchor.worldMm,
      cursorStartMm: { x: 0, y: 0 },
      cursorCurrentMm: { x: targetCornerX + 0.8, y: targetCornerY - 0.6 },
      snapSettings: ALL_SNAPS,
      stepU: "0.25",
      snapRadiusMm: 3,
      disableSnapping: false,
    });
    expect(cornerSnap.kind).toBe("corner");
    expect(cornerSnap.deltaActiveU.dx).toBe("2.37");
    expect(cornerSnap.deltaActiveU.dy).toBe("0.13");

    // 2. Move near kTarget's center -> exact center snap!
    const targetStem = getKeyStemWorldMm(doc, kTarget.keyId);
    const centerSnap = computeSnappedMove({
      doc,
      activeGroupId: doc.rootGroupId,
      selectedIds: [kMove.keyId],
      anchorStartMm: anchor.worldMm,
      cursorStartMm: { x: 0, y: 0 },
      cursorCurrentMm: { x: targetStem.x.toNumber() + 0.5, y: targetStem.y.toNumber() - 0.4 },
      snapSettings: ALL_SNAPS,
      stepU: "0.25",
      snapRadiusMm: 3,
      disableSnapping: false,
    });
    expect(centerSnap.kind).toBe("center");
    expect(D(centerSnap.deltaActiveU.dx).equals(D("2.87"))).toBe(true);
    expect(D(centerSnap.deltaActiveU.dy).equals(D("0.63"))).toBe(true);

    // 3. Move near middle of kTarget's top edge -> exact edge snap!
    const edgeSnap = computeSnappedMove({
      doc,
      activeGroupId: doc.rootGroupId,
      selectedIds: [kMove.keyId],
      anchorStartMm: anchor.worldMm,
      cursorStartMm: { x: 0, y: 0 },
      cursorCurrentMm: { x: (2.37 + 0.5) * 19.05, y: targetCornerY - 0.8 },
      snapSettings: { gridMode: "group", keyCorners: true, keyEdges: true, keyCenters: false },
      stepU: "0.25",
      snapRadiusMm: 3,
      disableSnapping: false,
    });
    expect(edgeSnap.kind).toBe("edge");
    expect(edgeSnap.deltaActiveU.dy).toBe("0.13");

    // 4. Holding Shift disables all snapping (free-form)
    const freeSnap = computeSnappedMove({
      doc,
      activeGroupId: doc.rootGroupId,
      selectedIds: [kMove.keyId],
      anchorStartMm: anchor.worldMm,
      cursorStartMm: { x: 0, y: 0 },
      cursorCurrentMm: { x: targetCornerX + 0.8, y: targetCornerY - 0.6 },
      snapSettings: ALL_SNAPS,
      stepU: "0.25",
      snapRadiusMm: 3,
      disableSnapping: true,
    });
    expect(freeSnap.kind).toBe("none");
    expect(freeSnap.deltaWorldMm.x).toBeCloseTo(targetCornerX + 0.8, 5);
    expect(freeSnap.deltaWorldMm.y).toBeCloseTo(targetCornerY - 0.6, 5);
  });

  it("supports mutually exclusive Global Grid vs Group Grid snapping", () => {
    let doc = createEmptyDocument();
    // Subgroup offset by (0.1, 0.1)U from root
    const grp = addGroupToGroup(doc, doc.rootGroupId, "OffsetGroup", {
      parentOriginX: "0.1",
      parentOriginY: "0.1",
    });
    doc = grp.doc;
    const k = addKeyToGroup(doc, grp.groupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = k.doc;

    const anchor = pickNearestSelectionAnchor(doc, [k.keyId], { x: 0.1 * 19.05, y: 0.1 * 19.05 })!;

    // Global grid snap near (1.0U, 0.0U) global -> lands on exact global (1, 0), which is (0.9, -0.1) in grp!
    const globalRes = computeSnappedMove({
      doc,
      activeGroupId: grp.groupId,
      selectedIds: [k.keyId],
      anchorStartMm: anchor.worldMm,
      cursorStartMm: { x: 0, y: 0 },
      cursorCurrentMm: { x: 0.92 * 19.05, y: -0.08 * 19.05 },
      snapSettings: { gridMode: "global", keyCorners: false, keyEdges: false, keyCenters: false },
      stepU: "0.25",
      snapRadiusMm: 3,
      disableSnapping: false,
    });
    expect(globalRes.kind).toBe("global-grid");
    expect(globalRes.deltaActiveU.dx).toBe("0.9");
    expect(globalRes.deltaActiveU.dy).toBe("-0.1");
  });
});
