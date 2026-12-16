import { describe, expect, it } from "vitest";
import { D } from "../src/engine/decimal";
import {
  addGroupToGroup,
  addKeyToGroup,
  checkPitchMismatch,
  deleteNodes,
  duplicateNodes,
  groupNodes,
  mirrorNodes,
  nudgeNodes,
  reparentGroupToGroup,
  rotateNodes,
  ungroupGroup,
} from "../src/engine/operations";
import { getKeyStemWorldMm, getKeyToWorldTransform } from "../src/engine/transforms";
import { createEmptyDocument, createSpecialKeyNode } from "../src/model/defaults";
import type { GroupNode, KeyNode } from "../src/model/schema";

describe("document operations", () => {
  it("groups items with top-left parentOrigin & (0,0) rotationOrigin and preserves world coords on rotated ungroup", () => {
    let doc = createEmptyDocument();
    const k1Res = addKeyToGroup(doc, doc.rootGroupId, { x: "2", y: "1", width: "1", height: "1" });
    doc = k1Res.doc;
    const k2Res = addKeyToGroup(doc, doc.rootGroupId, { x: "3", y: "1.5", width: "1.25", height: "1", rotation: "15" });
    doc = k2Res.doc;

    const k1Before = getKeyStemWorldMm(doc, k1Res.keyId);
    const k2Before = getKeyStemWorldMm(doc, k2Res.keyId);

    // Group them
    const grouped = groupNodes(doc, doc.rootGroupId, [k1Res.keyId, k2Res.keyId], "Cluster");
    doc = grouped.doc;
    const grp = doc.nodes[grouped.groupId] as GroupNode;

    expect(grp.parentOriginX).toBe("2");
    expect(grp.rotationOriginX).toBe("0");
    expect(grp.rotationOriginY).toBe("0");

    // World coordinates unchanged after grouping
    expect(getKeyStemWorldMm(doc, k1Res.keyId).x.minus(k1Before.x).abs().lt(D("1e-24"))).toBe(true);
    expect(getKeyStemWorldMm(doc, k2Res.keyId).y.minus(k2Before.y).abs().lt(D("1e-24"))).toBe(true);

    // Rotate the group by 30 degrees (irrational trig) then ungroup
    grp.rotationAngle = "30";
    const k1Rotated = getKeyStemWorldMm(doc, k1Res.keyId);
    const k2Rotated = getKeyStemWorldMm(doc, k2Res.keyId);
    const k2RotAngleBefore = getKeyToWorldTransform(doc, k2Res.keyId).angleDeg;

    const ungrouped = ungroupGroup(doc, grouped.groupId);
    doc = ungrouped.doc;

    expect(doc.nodes[grouped.groupId]).toBeUndefined();
    expect(getKeyStemWorldMm(doc, k1Res.keyId).x.minus(k1Rotated.x).abs().lt(D("1e-24"))).toBe(true);
    expect(getKeyStemWorldMm(doc, k1Res.keyId).y.minus(k1Rotated.y).abs().lt(D("1e-24"))).toBe(true);
    expect(getKeyStemWorldMm(doc, k2Res.keyId).x.minus(k2Rotated.x).abs().lt(D("1e-24"))).toBe(true);
    expect(getKeyStemWorldMm(doc, k2Res.keyId).y.minus(k2Rotated.y).abs().lt(D("1e-24"))).toBe(true);
    expect(
      getKeyToWorldTransform(doc, k2Res.keyId).angleDeg.minus(k2RotAngleBefore).abs().lt(D("1e-24")),
    ).toBe(true);
  });

  it("detects pitch mismatch and preserves exact physical mm sizes & positions when ungrouping Choc into MX", () => {
    let doc = createEmptyDocument();
    const subRes = addGroupToGroup(doc, doc.rootGroupId, "Choc Cluster", {
      parentOriginX: "4",
      parentOriginY: "2",
      rotationAngle: "20",
      geometry: { pitchX: "18", pitchY: "17" },
    });
    doc = subRes.doc;

    const kRes = addKeyToGroup(doc, subRes.groupId, {
      x: "1",
      y: "0.5",
      width: "2",
      height: "1",
      rotation: "10",
    });
    doc = kRes.doc;

    const mismatch = checkPitchMismatch(doc, subRes.groupId, doc.rootGroupId);
    expect(mismatch.mismatch).toBe(true);

    const stemBefore = getKeyStemWorldMm(doc, kRes.keyId);
    const ungrouped = ungroupGroup(doc, subRes.groupId);
    doc = ungrouped.doc;

    const keyAfter = doc.nodes[kRes.keyId] as KeyNode;
    const stemAfter = getKeyStemWorldMm(doc, kRes.keyId);

    // Stem stays at exact same physical world mm coordinate
    expect(stemAfter.x.minus(stemBefore.x).abs().lt(D("1e-24"))).toBe(true);
    expect(stemAfter.y.minus(stemBefore.y).abs().lt(D("1e-24"))).toBe(true);

    // Physical width = 2 * 18mm = 36mm -> converted to 36 / 19.05 U at full Decimal precision
    expect(D(keyAfter.width).times(D("19.05")).minus(D("36")).abs().lt(D("1e-24"))).toBe(true);
    expect(D(keyAfter.height).times(D("19.05")).minus(D("17")).abs().lt(D("1e-24"))).toBe(true);
    expect(keyAfter.rotation).toBe("30");
  });

  it("preserves world positions when drag-reparenting a rotated subgroup into another rotated group", () => {
    let doc = createEmptyDocument();
    const gA = addGroupToGroup(doc, doc.rootGroupId, "A", {
      parentOriginX: "2",
      parentOriginY: "1",
      rotationAngle: "15",
    });
    doc = gA.doc;
    const gB = addGroupToGroup(doc, doc.rootGroupId, "B", {
      parentOriginX: "6",
      parentOriginY: "3",
      rotationAngle: "-25",
    });
    doc = gB.doc;
    const gChild = addGroupToGroup(doc, gA.groupId, "Child", {
      parentOriginX: "1",
      parentOriginY: "0.5",
      rotationOriginX: "0.5",
      rotationOriginY: "0.5",
      rotationAngle: "10",
    });
    doc = gChild.doc;
    const keyRes = addKeyToGroup(doc, gChild.groupId, { x: "0", y: "0", width: "1.5", height: "1" });
    doc = keyRes.doc;

    const stemBefore = getKeyStemWorldMm(doc, keyRes.keyId);
    const angleBefore = getKeyToWorldTransform(doc, keyRes.keyId).angleDeg;

    doc = reparentGroupToGroup(doc, gChild.groupId, gB.groupId);

    const stemAfter = getKeyStemWorldMm(doc, keyRes.keyId);
    const angleAfter = getKeyToWorldTransform(doc, keyRes.keyId).angleDeg;

    expect(stemAfter.x.minus(stemBefore.x).abs().lt(D("1e-24"))).toBe(true);
    expect(stemAfter.y.minus(stemBefore.y).abs().lt(D("1e-24"))).toBe(true);
    expect(angleAfter.minus(angleBefore).abs().lt(D("1e-24"))).toBe(true);
  });

  it("mirrors ISO Enter and nested rotated subgroups accurately", () => {
    let doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    const iso = createSpecialKeyNode(root.id, "iso-enter", "0", "0");
    root.childIds.push(iso.id);
    doc.nodes[iso.id] = iso;

    const mirroredIsoDoc = mirrorNodes(doc, root.id, [iso.id], "horizontal");
    const mirroredIso = mirroredIsoDoc.nodes[iso.id] as KeyNode;
    // ISO Enter base 1.25x2 + secondary 1.5x1 at offsetX=-0.25 mirrors to offsetX=0
    expect(mirroredIso.secondary?.offsetX).toBe("0");

    // Nested rotated subgroup mirror check
    let doc2 = createEmptyDocument();
    const gRes = addGroupToGroup(doc2, doc2.rootGroupId, "LeftHalf", {
      parentOriginX: "1",
      parentOriginY: "1",
      rotationOriginX: "0.5",
      rotationOriginY: "0.5",
      rotationAngle: "15",
    });
    doc2 = gRes.doc;
    const k1 = addKeyToGroup(doc2, gRes.groupId, { x: "0", y: "0", width: "1", height: "1", rotation: "5" });
    doc2 = k1.doc;
    const k2 = addKeyToGroup(doc2, gRes.groupId, { x: "1", y: "0.25", width: "1", height: "1" });
    doc2 = k2.doc;

    const s1Before = getKeyStemWorldMm(doc2, k1.keyId);
    const s2Before = getKeyStemWorldMm(doc2, k2.keyId);

    const mirroredDoc2 = mirrorNodes(doc2, doc2.rootGroupId, [gRes.groupId], "horizontal");
    const s1After = getKeyStemWorldMm(mirroredDoc2, k1.keyId);
    const s2After = getKeyStemWorldMm(mirroredDoc2, k2.keyId);

    // Distance between the two keys must stay identical and Y coordinates stay identical
    const distBefore = s1Before.x.minus(s2Before.x).pow(2).plus(s1Before.y.minus(s2Before.y).pow(2));
    const distAfter = s1After.x.minus(s2After.x).pow(2).plus(s1After.y.minus(s2After.y).pow(2));
    expect(distBefore.minus(distAfter).abs().lt(D("1e-22"))).toBe(true);
    expect(s1Before.y.minus(s1After.y).abs().lt(D("1e-24"))).toBe(true);
    expect(s2Before.y.minus(s2After.y).abs().lt(D("1e-24"))).toBe(true);
    expect((mirroredDoc2.nodes[gRes.groupId] as GroupNode).rotationAngle).toBe("-15");
    expect((mirroredDoc2.nodes[k1.keyId] as KeyNode).rotation).toBe("-5");
  });

  it("respects locked nodes on nudge and reports emptied non-root groups on delete", () => {
    let doc = createEmptyDocument();
    const g = addGroupToGroup(doc, doc.rootGroupId, "Sub");
    doc = g.doc;
    const k = addKeyToGroup(doc, g.groupId, { x: "0", y: "0", locked: true });
    doc = k.doc;

    const nudged = nudgeNodes(doc, [k.keyId], "0.25", "0");
    expect((nudged.nodes[k.keyId] as KeyNode).x).toBe("0"); // locked!

    const dup = duplicateNodes(doc, [k.keyId], "1", "0");
    expect(dup.duplicatedIds).toHaveLength(1);
    expect((dup.doc.nodes[dup.duplicatedIds[0]!] as KeyNode).x).toBe("1");

    const del = deleteNodes(doc, [k.keyId]);
    expect(del.emptiedGroupIds).toEqual([g.groupId]);
  });

  it("rotates unlocked selected keys and subgroups clockwise and counter-clockwise while skipping locked nodes and root", () => {
    let doc = createEmptyDocument();
    const k1 = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", rotation: "170" });
    doc = k1.doc;
    const kLocked = addKeyToGroup(doc, doc.rootGroupId, { x: "1", y: "0", rotation: "10", locked: true });
    doc = kLocked.doc;
    const grp = addGroupToGroup(doc, doc.rootGroupId, "Sub", { rotationAngle: "5" });
    doc = grp.doc;
    const grpLocked = addGroupToGroup(doc, doc.rootGroupId, "LockedSub", {
      rotationAngle: "20",
      locked: true,
    });
    doc = grpLocked.doc;

    // Clockwise +15 deg wraps key 170 -> -175 and rotates subgroup 5 -> 20; locked items & root stay untouched
    const cw = rotateNodes(
      doc,
      [k1.keyId, kLocked.keyId, grp.groupId, grpLocked.groupId, doc.rootGroupId],
      "15",
    );
    expect((cw.nodes[k1.keyId] as KeyNode).rotation).toBe("-175");
    expect((cw.nodes[kLocked.keyId] as KeyNode).rotation).toBe("10");
    expect((cw.nodes[grp.groupId] as GroupNode).rotationAngle).toBe("20");
    expect((cw.nodes[grpLocked.groupId] as GroupNode).rotationAngle).toBe("20");
    expect((cw.nodes[doc.rootGroupId] as GroupNode).rotationAngle).toBe("0");

    // Counter-clockwise -15 deg returns key -175 -> 170 and subgroup 20 -> 5
    const ccw = rotateNodes(cw, [k1.keyId, grp.groupId], "-15");
    expect((ccw.nodes[k1.keyId] as KeyNode).rotation).toBe("170");
    expect((ccw.nodes[grp.groupId] as GroupNode).rotationAngle).toBe("5");

    // No-op when only locked nodes / root group are selected returns original doc reference
    expect(rotateNodes(doc, [kLocked.keyId, grpLocked.groupId, doc.rootGroupId], "15")).toBe(doc);
  });
});
