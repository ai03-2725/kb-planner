import { describe, expect, it } from "vitest";
import { addGroupToGroup, addKeyToGroup } from "../src/engine/operations";
import { createEmptyDocument, createSpecialKeyNode } from "../src/model/defaults";
import type { GroupNode, KeyNode } from "../src/model/schema";
import { ALL_PCB_SWITCH_FOOTPRINTS, getDefaultDiodePlacement } from "../src/pcb/catalog";
import { autoAssignMatrix, buildPcbMatrixPlan } from "../src/pcb/matrix";

describe("PCB matrix planning, validation, deduplication & auto-assign", () => {
  it("has default SMD and THT diode placements for all 15 MX_V2i switch footprints", () => {
    expect(ALL_PCB_SWITCH_FOOTPRINTS.length).toBe(15);
    for (const fp of ALL_PCB_SWITCH_FOOTPRINTS) {
      const smd = getDefaultDiodePlacement(fp, "sod-123");
      const smdW = getDefaultDiodePlacement(fp, "sod-123w");
      const tht = getDefaultDiodePlacement(fp, "do-35");
      expect(smdW).toEqual(smd);
      expect(smd.side).toBe("B.Cu");
      expect(tht.side).toBe("B.Cu");
    }
    // Gateron LP 3.0 Hotswap + DO-35 exception on left side
    expect(getDefaultDiodePlacement("glp3-hotswap", "do-35").offsetXMm).toBe("-9.525");
    expect(getDefaultDiodePlacement("glp3", "do-35").offsetXMm).toBe("9.525");
  });

  it("places switches, rotated diodes, stabilizers, shared-coord multi-layout, and dedup accurately", () => {
    let doc = createEmptyDocument("Switch Placement Test");
    // Row 0: SW1 (MX), SW2 (MX-Hotswap), SW3 (MX)
    const k1 = addKeyToGroup(doc, doc.rootGroupId, {
      x: "0",
      y: "0",
      matrixRow: 0,
      matrixCol: 0,
    });
    doc = k1.doc;
    const k2 = addKeyToGroup(doc, doc.rootGroupId, {
      x: "1",
      y: "0",
      pcbFootprintType: "mx-hotswap",
      matrixRow: 0,
      matrixCol: 1,
    });
    doc = k2.doc;
    // Row 1: 2U SW4 + overlaid 1U SW5 sharing R1C0 (shared diode), + rotated 15° CW SW7 (MX) & SW8 (MX-Hotswap)
    const k4 = addKeyToGroup(doc, doc.rootGroupId, {
      x: "0",
      y: "1",
      width: "2",
      matrixRow: 1,
      matrixCol: 0,
    });
    doc = k4.doc;
    const k5 = addKeyToGroup(doc, doc.rootGroupId, {
      x: "0",
      y: "1",
      width: "1",
      matrixRow: 1,
      matrixCol: 0,
    });
    doc = k5.doc;
    const k7 = addKeyToGroup(doc, doc.rootGroupId, {
      x: "2.5",
      y: "1.5",
      rotation: "15",
      matrixRow: 1,
      matrixCol: 2,
    });
    doc = k7.doc;
    const k8 = addKeyToGroup(doc, doc.rootGroupId, {
      x: "4",
      y: "1.5",
      rotation: "15",
      pcbFootprintType: "mx-hotswap",
      matrixRow: 1,
      matrixCol: 3,
    });
    doc = k8.doc;

    const plan = buildPcbMatrixPlan(doc, null, doc.rootGroupId);
    expect(plan.hasBlockingErrors).toBe(false);
    expect(plan.switches.length).toBe(6);
    // 5 unique (row, col) coords -> 5 diodes (k4 & k5 share one diode!)
    expect(plan.diodes.length).toBe(5);
    expect(plan.sharedCoordGroups.length).toBe(1);
    expect(plan.sharedCoordGroups[0]!.row).toBe(1);
    expect(plan.sharedCoordGroups[0]!.col).toBe(0);

    // 2U key k4 emits 2 MX-PCB-Stabilizer halves spaced ±11.938 mm at same Y
    expect(plan.stabilizers.length).toBe(2);
    const sw4 = plan.switches.find((s) => s.sourceKeyIds.includes(k4.keyId))!;
    const stabsX = plan.stabilizers.map((s) => s.xMm).sort((a, b) => a - b);
    expect(stabsX[0]!).toBeCloseTo(sw4.xMm - 11.938, 4);
    expect(stabsX[1]!).toBeCloseTo(sw4.xMm + 11.938, 4);
    expect(plan.stabilizers[0]!.yMm).toBeCloseTo(sw4.yMm, 4);

    // Check rotated 15° CW diode math (matches mcu-switch-placement-test exact coordinates!)
    const sw8 = plan.switches.find((s) => s.sourceKeyIds.includes(k8.keyId))!;
    const d8 = plan.diodes.find((d) => d.ownerSwitchRef === sw8.ref)!;
    const expectedBoardX = sw8.xMm + plan.boardOffsetMm.x;
    const expectedBoardY = sw8.yMm + plan.boardOffsetMm.y;
    expect(expectedBoardX).toBeCloseTo(107.95, 4);
    expect(expectedBoardY).toBeCloseTo(60.325, 4);
    expect(d8.xMm + plan.boardOffsetMm.x).toBeCloseTo(115.617037, 4);
    expect(d8.yMm + plan.boardOffsetMm.y).toBeCloseTo(62.379377, 4);
    expect(d8.kicadRotationDeg).toBeCloseTo(75, 4);
  });

  it("blocks export on unassigned keys, mixed diodeDirection, and coincident conflicting matrix coords", () => {
    let doc = createEmptyDocument("Error Test");
    const k1 = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", matrixRow: 0, matrixCol: 0 });
    doc = k1.doc;
    // Coincident same position, DIFFERENT matrix coord -> blocking error!
    const k2 = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", matrixRow: 0, matrixCol: 1 });
    doc = k2.doc;
    // Unassigned key -> blocking error!
    const k3 = addKeyToGroup(doc, doc.rootGroupId, { x: "1", y: "0" });
    doc = k3.doc;
    // Subgroup with conflicting diode direction -> blocking error!
    const g = addGroupToGroup(doc, doc.rootGroupId, "Alt", { diodeDirection: "row2col" });
    doc = g.doc;
    const k4 = addKeyToGroup(doc, g.groupId, { x: "2", y: "0", matrixRow: 0, matrixCol: 2 });
    doc = k4.doc;

    const plan = buildPcbMatrixPlan(doc, null, doc.rootGroupId);
    expect(plan.hasBlockingErrors).toBe(true);
    const codes = new Set(plan.diagnostics.filter((d) => d.severity === "error").map((d) => d.code));
    expect(codes.has("unassigned-matrix")).toBe(true);
    expect(codes.has("mixed-diode-direction")).toBe(true);
    expect(codes.has("coincident-different-matrix")).toBe(true);
  });

  it("deduplicates identical overlapping switches and handles Cherry MX Big-Ass Enter dummy switch", () => {
    let doc = createEmptyDocument("Dedup & BAE");
    // Two identical overlapping keys at same pos/rot/matrix -> deduplicated to 1 switch
    const a = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", matrixRow: 0, matrixCol: 0 });
    doc = a.doc;
    const b = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", matrixRow: 0, matrixCol: 0 });
    doc = b.doc;

    // Add Cherry MX Big-Ass Enter
    const baeKey = createSpecialKeyNode(doc.rootGroupId, "big-ass-enter", "3", "0");
    baeKey.matrixRow = 1;
    baeKey.matrixCol = 2;
    doc.nodes[baeKey.id] = baeKey;
    (doc.nodes[doc.rootGroupId] as GroupNode).childIds.push(baeKey.id);

    const plan = buildPcbMatrixPlan(doc, null, doc.rootGroupId);
    expect(plan.hasBlockingErrors).toBe(false);
    // 1 deduplicated switch + 1 wired BAE switch + 1 dummy BAE switch = 3 switches
    expect(plan.switches.length).toBe(3);
    expect(plan.switches.filter((s) => s.isDummy).length).toBe(1);
    expect(plan.switches.filter((s) => !s.isDummy).length).toBe(2);
    expect(plan.diodes.length).toBe(2);
    // BAE emits 2 stabilizer halves for its 2.25U bottom row
    expect(plan.stabilizers.length).toBe(2);
  });

  it("autoAssignMatrix clusters rows and sorts columns within a rotated subgroup", () => {
    let doc = createEmptyDocument("Auto Assign");
    const grp = addGroupToGroup(doc, doc.rootGroupId, "Right Half", {
      parentOriginX: "5",
      parentOriginY: "2",
      rotationAngle: "20",
    });
    doc = grp.doc;
    const ids: string[] = [];
    for (const [x, y] of [
      ["1", "0"],
      ["0", "0"],
      ["0", "1"],
      ["1", "1"],
    ] as const) {
      const r = addKeyToGroup(doc, grp.groupId, { x, y });
      doc = r.doc;
      ids.push(r.keyId);
    }

    const res = autoAssignMatrix(doc, grp.groupId);
    expect(res.assignedCount).toBe(4);
    expect(res.rowCount).toBe(2);
    expect(res.colCount).toBe(2);
    // Key at (0,0) -> R0C0, (1,0) -> R0C1, (0,1) -> R1C0, (1,1) -> R1C1
    expect((res.doc.nodes[ids[1]!] as KeyNode).matrixRow).toBe(0);
    expect((res.doc.nodes[ids[1]!] as KeyNode).matrixCol).toBe(0);
    expect((res.doc.nodes[ids[0]!] as KeyNode).matrixRow).toBe(0);
    expect((res.doc.nodes[ids[0]!] as KeyNode).matrixCol).toBe(1);
    expect((res.doc.nodes[ids[2]!] as KeyNode).matrixRow).toBe(1);
    expect((res.doc.nodes[ids[2]!] as KeyNode).matrixCol).toBe(0);
    expect((res.doc.nodes[ids[3]!] as KeyNode).matrixRow).toBe(1);
    expect((res.doc.nodes[ids[3]!] as KeyNode).matrixCol).toBe(1);
  });
});
