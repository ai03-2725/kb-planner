import { describe, expect, it } from "vitest";
import { D } from "../src/engine/decimal";
import {
  addGroupToGroup,
  addKeyToGroup,
  canReparentNodesToGroup,
  checkPitchMismatch,
  deleteNodes,
  duplicateNodes,
  flattenDocument,
  groupNodes,
  mirrorNodes,
  normalizeReparentNodeIds,
  nudgeNodes,
  reparentGroupToGroup,
  reparentNodesToGroup,
  resizeKeys,
  rotateNodes,
  ungroupGroup,
  willNodesReparentChangePitch,
} from "../src/engine/operations";
import { buildResolvedScene } from "../src/engine/geometry";
import { getKeyStemWorldMm, getKeyToWorldTransform } from "../src/engine/transforms";
import { createEmptyDocument, createSpecialKeyNode } from "../src/model/defaults";
import { resolveKeyAttributes } from "../src/model/resolve";
import { deserializeDocument, serializeDocument } from "../src/model/serialize";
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

  it("resizes unlocked selected keys and recurses into non-root subgroups while skipping root, locked items, secondary elements, and non-positive sizes", () => {
    let doc = createEmptyDocument();
    const kNormal = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = kNormal.doc;
    const kExactStep = addKeyToGroup(doc, doc.rootGroupId, { x: "1", y: "0", width: "0.25", height: "0.25" });
    doc = kExactStep.doc;
    const kSmallerThanStep = addKeyToGroup(doc, doc.rootGroupId, { x: "2", y: "0", width: "0.2", height: "0.1" });
    doc = kSmallerThanStep.doc;
    const kLocked = addKeyToGroup(doc, doc.rootGroupId, { x: "3", y: "0", width: "2", height: "2", locked: true });
    doc = kLocked.doc;

    const grp = addGroupToGroup(doc, doc.rootGroupId, "Sub");
    doc = grp.doc;
    const kInSub = addKeyToGroup(doc, grp.groupId, { x: "0.5", y: "1", width: "1.5", height: "1" });
    doc = kInSub.doc;
    const kLockedInSub = addKeyToGroup(doc, grp.groupId, {
      x: "2",
      y: "1",
      width: "1",
      height: "1",
      locked: true,
    });
    doc = kLockedInSub.doc;

    const nestedGrp = addGroupToGroup(doc, grp.groupId, "NestedSub");
    doc = nestedGrp.doc;
    const kInNestedSub = addKeyToGroup(doc, nestedGrp.groupId, { x: "0", y: "0", width: "1", height: "2" });
    doc = kInNestedSub.doc;

    const lockedNestedGrp = addGroupToGroup(doc, grp.groupId, "LockedNestedSub", { locked: true });
    doc = lockedNestedGrp.doc;
    const kInLockedNested = addKeyToGroup(doc, lockedNestedGrp.groupId, {
      x: "0",
      y: "0",
      width: "1.25",
      height: "1",
    });
    doc = kInLockedNested.doc;

    const lockedGrp = addGroupToGroup(doc, doc.rootGroupId, "LockedSub", { locked: true });
    doc = lockedGrp.doc;
    const kInLockedSub = addKeyToGroup(doc, lockedGrp.groupId, { x: "0", y: "0", width: "1.5", height: "1" });
    doc = kInLockedSub.doc;

    const emptyGrp = addGroupToGroup(doc, doc.rootGroupId, "EmptySub");
    doc = emptyGrp.doc;

    // Special key with secondary element
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    const iso = createSpecialKeyNode(root.id, "iso-enter", "4", "0");
    root.childIds.push(iso.id);
    doc.nodes[iso.id] = iso;
    const origSecondary = structuredClone(iso.secondary);

    // Increment width by 0.25U across keys, subgroups, nested subgroups, overlapping selections, locked items, and root
    const widened = resizeKeys(
      doc,
      [
        kNormal.keyId,
        kLocked.keyId,
        grp.groupId,
        nestedGrp.groupId, // overlaps with grp -> must not double-resize kInNestedSub
        kInSub.keyId, // overlaps with grp -> must not double-resize kInSub
        lockedGrp.groupId,
        doc.rootGroupId,
        iso.id,
      ],
      "0.25",
      "0",
    );
    expect((widened.nodes[kNormal.keyId] as KeyNode).width).toBe("1.25");
    expect((widened.nodes[kNormal.keyId] as KeyNode).height).toBe("1");
    expect((widened.nodes[kNormal.keyId] as KeyNode).x).toBe("0");
    expect((widened.nodes[kNormal.keyId] as KeyNode).y).toBe("0");
    expect((widened.nodes[kLocked.keyId] as KeyNode).width).toBe("2");
    // Descendants of unlocked subgroup resized once, X/Y untouched
    expect((widened.nodes[kInSub.keyId] as KeyNode).width).toBe("1.75");
    expect((widened.nodes[kInSub.keyId] as KeyNode).x).toBe("0.5");
    expect((widened.nodes[kInSub.keyId] as KeyNode).y).toBe("1");
    expect((widened.nodes[kInNestedSub.keyId] as KeyNode).width).toBe("1.25");
    // Locked key inside unlocked subgroup and keys in locked subgroups stay untouched
    expect((widened.nodes[kLockedInSub.keyId] as KeyNode).width).toBe("1");
    expect((widened.nodes[kInLockedNested.keyId] as KeyNode).width).toBe("1.25");
    expect((widened.nodes[kInLockedSub.keyId] as KeyNode).width).toBe("1.5");
    // Unselected root child (kExactStep) was NOT resized even though rootGroupId was passed
    expect((widened.nodes[kExactStep.keyId] as KeyNode).width).toBe("0.25");
    // ISO Enter base width changed, secondary left untouched
    expect((widened.nodes[iso.id] as KeyNode).width).toBe("1.5");
    expect((widened.nodes[iso.id] as KeyNode).secondary).toEqual(origSecondary);

    // Increment height by 0.25U on subgroup
    const taller = resizeKeys(doc, [grp.groupId], "0", "0.25");
    expect((taller.nodes[kInSub.keyId] as KeyNode).height).toBe("1.25");
    expect((taller.nodes[kInNestedSub.keyId] as KeyNode).height).toBe("2.25");
    expect((taller.nodes[kLockedInSub.keyId] as KeyNode).height).toBe("1");
    expect((taller.nodes[kInLockedNested.keyId] as KeyNode).height).toBe("1");

    // Decrement width by 0.25U: kNormal shrinks, kExactStep (=== step) & kSmallerThanStep (< step) are skipped
    const narrowed = resizeKeys(
      doc,
      [kNormal.keyId, kExactStep.keyId, kSmallerThanStep.keyId],
      "-0.25",
      "0",
    );
    expect((narrowed.nodes[kNormal.keyId] as KeyNode).width).toBe("0.75");
    expect((narrowed.nodes[kExactStep.keyId] as KeyNode).width).toBe("0.25");
    expect((narrowed.nodes[kSmallerThanStep.keyId] as KeyNode).width).toBe("0.2");

    // Decrement height by 0.25U: kNormal shrinks, kExactStep & kSmallerThanStep skipped
    const shorter = resizeKeys(
      doc,
      [kNormal.keyId, kExactStep.keyId, kSmallerThanStep.keyId],
      "0",
      "-0.25",
    );
    expect((shorter.nodes[kNormal.keyId] as KeyNode).height).toBe("0.75");
    expect((shorter.nodes[kExactStep.keyId] as KeyNode).height).toBe("0.25");
    expect((shorter.nodes[kSmallerThanStep.keyId] as KeyNode).height).toBe("0.1");

    // No-op returns exact original doc reference (no undo entry should be pushed)
    expect(resizeKeys(doc, [doc.rootGroupId], "0.25", "0")).toBe(doc);
    expect(resizeKeys(doc, [emptyGrp.groupId], "0.25", "0")).toBe(doc);
    expect(resizeKeys(doc, [lockedGrp.groupId, kLocked.keyId, kInLockedSub.keyId], "0.25", "0")).toBe(doc);
    expect(resizeKeys(doc, [kExactStep.keyId, kSmallerThanStep.keyId], "-0.25", "0")).toBe(doc);
    expect(resizeKeys(doc, [kExactStep.keyId, kSmallerThanStep.keyId], "0", "-0.25")).toBe(doc);
  });

  it("persists group cosmetic and manufacturing overrides onto ungrouped keys and subgroups without overwriting child overrides", () => {
    let doc = createEmptyDocument();

    // Parent group has red keycaps and distinct cosmetic & manufacturing defaults
    const parentRes = addGroupToGroup(doc, doc.rootGroupId, "Parent", {
      keycapColor: "#ff0000",
      legendFont: "inter",
      defaultLegendStyle: { fontSize: "3.0", color: "#111111" },
      keytop: {
        sideInset: "2.0",
        topInset: "0.4",
        bottomInset: "3.0",
        cornerRadius: "1.0",
        shading: "flat",
      },
      opacity: "0.8",
      switchType: "Cherry MX",
      ignoreForManufacturing: false,
    });
    doc = parentRes.doc;

    // Child group overrides all cosmetic & manufacturing settings (blue keycaps, Choc V1, ignored for mfg, etc.)
    const childRes = addGroupToGroup(doc, parentRes.groupId, "Child", {
      keycapColor: "#0000ff",
      legendFont: "outfit",
      defaultLegendStyle: { fontSize: "4.2", color: "#ffffff" },
      positionLegendStyles: {
        "top-left": { fontSize: "5.0", color: "#ffaa00" },
        "bottom-right": { color: "#00ffff" },
      },
      keytop: {
        sideInset: "3.0",
        bottomInset: "3.6",
        shading: "spherical",
      },
      opacity: "0.5",
      switchType: "Kailh Choc V1 (CPG13500)",
      ignoreForManufacturing: true,
    });
    doc = childRes.doc;

    // Key 1: no cosmetic or manufacturing overrides of its own (inherits everything from Child)
    const kPlainRes = addKeyToGroup(doc, childRes.groupId, {
      x: "0",
      y: "0",
      legends: { "top-left": { text: "A" }, "center-center": { text: "B" } },
    });
    doc = kPlainRes.doc;

    // Key 2: defines partial cosmetic & manufacturing overrides of its own
    const kOverrideRes = addKeyToGroup(doc, childRes.groupId, {
      x: "1",
      y: "0",
      keycapColor: "#00ff00",
      legendFont: "noto-sans",
      defaultLegendStyle: { fontSize: "2.5" }, // overrides fontSize only; color inherits from Child
      legends: {
        "top-left": { text: "C", color: "#123456" }, // overrides slot color only
      },
      keytop: { shading: "cylindrical" }, // overrides shading only
      opacity: "0.5",
      switchType: "Alps SKCM/L",
    });
    doc = kOverrideRes.doc;

    // Sub-group 1: no overrides of its own (contains a plain grandchild key)
    const subPlainRes = addGroupToGroup(doc, childRes.groupId, "SubPlain");
    doc = subPlainRes.doc;
    const kGrandPlainRes = addKeyToGroup(doc, subPlainRes.groupId, {
      x: "2",
      y: "0",
      legends: { "top-left": { text: "D" } },
    });
    doc = kGrandPlainRes.doc;

    // Sub-group 2: overrides keycapColor, top-left position style, and switchType (contains a plain grandchild key)
    const subOverrideRes = addGroupToGroup(doc, childRes.groupId, "SubOverride", {
      keycapColor: "#ffff00",
      positionLegendStyles: { "top-left": { color: "#abcdef" } },
      opacity: "0.6",
      switchType: "Gateron Low Profile 2.0",
    });
    doc = subOverrideRes.doc;
    const kGrandOverrideRes = addKeyToGroup(doc, subOverrideRes.groupId, {
      x: "3",
      y: "0",
      legends: { "top-left": { text: "E" } },
    });
    doc = kGrandOverrideRes.doc;

    // Snapshot resolved attributes for all 4 keys BEFORE ungrouping
    const beforePlain = resolveKeyAttributes(doc, kPlainRes.keyId);
    const beforeOverride = resolveKeyAttributes(doc, kOverrideRes.keyId);
    const beforeGrandPlain = resolveKeyAttributes(doc, kGrandPlainRes.keyId);
    const beforeGrandOverride = resolveKeyAttributes(doc, kGrandOverrideRes.keyId);

    // Ungroup Child into Parent
    const ungrouped = ungroupGroup(doc, childRes.groupId);
    const nextDoc = ungrouped.doc;

    // Verify serialized document remains strictly valid
    expect(deserializeDocument(serializeDocument(nextDoc)).ok).toBe(true);

    const kPlain = nextDoc.nodes[kPlainRes.keyId] as KeyNode;
    const kOverride = nextDoc.nodes[kOverrideRes.keyId] as KeyNode;
    const subPlain = nextDoc.nodes[subPlainRes.groupId] as GroupNode;
    const subOverride = nextDoc.nodes[subOverrideRes.groupId] as GroupNode;
    const kGrandPlain = nextDoc.nodes[kGrandPlainRes.keyId] as KeyNode;

    // Direct key without overrides receives Child's cosmetic & manufacturing modifiers
    expect(kPlain.keycapColor).toBe("#0000ff");
    expect(kPlain.legendFont).toBe("outfit");
    expect(kPlain.defaultLegendStyle).toEqual({ fontSize: "4.2", color: "#ffffff" });
    expect(kPlain.legends["top-left"]).toEqual({ text: "A", fontSize: "5.0", color: "#ffaa00" });
    expect(kPlain.legends["bottom-right"]).toEqual({ text: "", color: "#00ffff" });
    expect(kPlain.keytop).toEqual({ sideInset: "3.0", bottomInset: "3.6", shading: "spherical" });
    expect(kPlain.opacity).toBe("0.5");
    expect(kPlain.switchType).toBe("Kailh Choc V1 (CPG13500)");
    expect(kPlain.ignoreForManufacturing).toBe(true);

    // Direct key with overrides keeps its own overrides and inherits only missing fields
    expect(kOverride.keycapColor).toBe("#00ff00");
    expect(kOverride.legendFont).toBe("noto-sans");
    expect(kOverride.defaultLegendStyle).toEqual({ fontSize: "2.5", color: "#ffffff" });
    // Because kOverride had defaultLegendStyle.fontSize = "2.5" before ungroup, top-left fontSize stayed 2.5
    expect(kOverride.legends["top-left"]).toEqual({ text: "C", color: "#123456" });
    expect(kOverride.legends["bottom-right"]).toEqual({ text: "", color: "#00ffff" });
    expect(kOverride.keytop).toEqual({
      sideInset: "3.0",
      bottomInset: "3.6",
      shading: "cylindrical",
    });
    expect(kOverride.opacity).toBe("0.25");
    expect(kOverride.switchType).toBe("Alps SKCM/L");
    expect(kOverride.ignoreForManufacturing).toBe(true);

    // Sub-group without overrides receives Child's cosmetic & manufacturing modifiers; its own child key stays clean (inheriting from subPlain)
    expect(subPlain.keycapColor).toBe("#0000ff");
    expect(subPlain.legendFont).toBe("outfit");
    expect(subPlain.defaultLegendStyle).toEqual({ fontSize: "4.2", color: "#ffffff" });
    expect(subPlain.positionLegendStyles).toEqual({
      "top-left": { fontSize: "5.0", color: "#ffaa00" },
      "bottom-right": { color: "#00ffff" },
    });
    expect(subPlain.keytop).toEqual({ sideInset: "3.0", bottomInset: "3.6", shading: "spherical" });
    expect(subPlain.opacity).toBe("0.5");
    expect(subPlain.switchType).toBe("Kailh Choc V1 (CPG13500)");
    expect(subPlain.ignoreForManufacturing).toBe(true);
    expect(kGrandPlain.keycapColor).toBeUndefined();
    expect(kGrandPlain.switchType).toBeUndefined();
    expect(kGrandPlain.ignoreForManufacturing).toBe(false);

    // Sub-group with overrides preserves its own overrides while inheriting missing ones
    expect(subOverride.keycapColor).toBe("#ffff00");
    expect(subOverride.positionLegendStyles).toEqual({
      "top-left": { fontSize: "5.0", color: "#abcdef" },
      "bottom-right": { color: "#00ffff" },
    });
    expect(subOverride.opacity).toBe("0.3");
    expect(subOverride.switchType).toBe("Gateron Low Profile 2.0");
    expect(subOverride.ignoreForManufacturing).toBe(true);

    // Every single key resolves to the exact same cosmetic & manufacturing attributes before and after ungrouping
    for (const [id, before] of [
      [kPlainRes.keyId, beforePlain],
      [kOverrideRes.keyId, beforeOverride],
      [kGrandPlainRes.keyId, beforeGrandPlain],
      [kGrandOverrideRes.keyId, beforeGrandOverride],
    ] as const) {
      const after = resolveKeyAttributes(nextDoc, id);
      expect(after.keycapColor.value).toBe(before.keycapColor.value);
      expect(after.legendFont.value).toBe(before.legendFont.value);
      expect(after.defaultLegendFontSize.value).toBe(before.defaultLegendFontSize.value);
      expect(after.defaultLegendColor.value).toBe(before.defaultLegendColor.value);
      expect(after.keytop.sideInset.value).toBe(before.keytop.sideInset.value);
      expect(after.keytop.topInset.value).toBe(before.keytop.topInset.value);
      expect(after.keytop.bottomInset.value).toBe(before.keytop.bottomInset.value);
      expect(after.keytop.cornerRadius.value).toBe(before.keytop.cornerRadius.value);
      expect(after.keytop.shading.value).toBe(before.keytop.shading.value);
      expect(after.effectiveOpacity.equals(before.effectiveOpacity)).toBe(true);
      expect(after.switchType.value).toBe(before.switchType.value);
      expect(after.effectiveIgnoreForManufacturing).toBe(before.effectiveIgnoreForManufacturing);
      expect(after.legends["top-left"].fontSize.value).toBe(before.legends["top-left"].fontSize.value);
      expect(after.legends["top-left"].color.value).toBe(before.legends["top-left"].color.value);
      expect(after.legends["bottom-right"].color.value).toBe(
        before.legends["bottom-right"].color.value,
      );
      expect(after.legends["center-center"].color.value).toBe(
        before.legends["center-center"].color.value,
      );
    }
  });

  it("keeps children inheriting from parent when ungrouping a group with no cosmetic or manufacturing overrides", () => {
    let doc = createEmptyDocument();
    const parentRes = addGroupToGroup(doc, doc.rootGroupId, "Parent", {
      keycapColor: "#ff0000",
      switchType: "Kailh Choc V2 (CPG135301)",
      ignoreForManufacturing: true,
    });
    doc = parentRes.doc;

    // Subgroup has no overrides (empty objects from previously reset fields, opacity 1, ignoreForManufacturing false)
    const childRes = addGroupToGroup(doc, parentRes.groupId, "Child", {
      defaultLegendStyle: {},
      positionLegendStyles: {},
      keytop: {},
      opacity: "1",
      ignoreForManufacturing: false,
    });
    doc = childRes.doc;

    const kRes = addKeyToGroup(doc, childRes.groupId, { x: "0", y: "0" });
    doc = kRes.doc;

    const ungrouped = ungroupGroup(doc, childRes.groupId);
    const keyAfter = ungrouped.doc.nodes[kRes.keyId] as KeyNode;

    expect(keyAfter.keycapColor).toBeUndefined();
    expect(keyAfter.legendFont).toBeUndefined();
    expect(keyAfter.defaultLegendStyle).toBeUndefined();
    expect(keyAfter.keytop).toBeUndefined();
    expect(keyAfter.legends).toEqual({});
    expect(keyAfter.opacity).toBe("1");
    expect(keyAfter.switchType).toBeUndefined();
    expect(keyAfter.ignoreForManufacturing).toBe(false);

    const resolved = resolveKeyAttributes(ungrouped.doc, kRes.keyId);
    expect(resolved.keycapColor.value).toBe("#ff0000");
    expect(resolved.keycapColor.inheritedFrom).toBe(parentRes.groupId);
    expect(resolved.switchType.value).toBe("Kailh Choc V2 (CPG135301)");
    expect(resolved.switchType.inheritedFrom).toBe(parentRes.groupId);
    expect(resolved.effectiveIgnoreForManufacturing).toBe(true);
  });

  it("propagates keycap-size geometry, locked, ignoreCollisions, and nested ancestor positionLegendStyles losslessly on ungroup", () => {
    let doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    root.positionLegendStyles = {
      "top-left": { color: "#ff0000", fontSize: "5.2" },
    };

    const outerRes = addGroupToGroup(doc, doc.rootGroupId, "Outer", {
      locked: true,
      ignoreCollisions: true,
      geometry: {
        insetX: "0.75",
        insetY: "0.95",
        insetYLinked: false,
        outerCornerRadius: "1.1",
        innerCornerRadius: "0.25",
        innerRadiusLinked: false,
      },
      defaultLegendStyle: { color: "#00aa00", fontSize: "3.8" },
    });
    doc = outerRes.doc;

    const kPlainRes = addKeyToGroup(doc, outerRes.groupId, {
      x: "0",
      y: "0",
      legends: {
        "top-left": { text: "A" },
        "bottom-right": { text: "B" },
      },
    });
    doc = kPlainRes.doc;

    const kOverrideRes = addKeyToGroup(doc, outerRes.groupId, {
      x: "1",
      y: "0",
      keycapSize: { insetX: "0.3", innerRadiusLinked: true },
      legends: { "top-left": { text: "C" } },
    });
    doc = kOverrideRes.doc;

    const beforePlain = resolveKeyAttributes(doc, kPlainRes.keyId);
    const beforeOverride = resolveKeyAttributes(doc, kOverrideRes.keyId);

    const nextDoc = ungroupGroup(doc, outerRes.groupId).doc;
    expect(deserializeDocument(serializeDocument(nextDoc)).ok).toBe(true);

    const afterPlain = resolveKeyAttributes(nextDoc, kPlainRes.keyId);
    const afterOverride = resolveKeyAttributes(nextDoc, kOverrideRes.keyId);

    for (const [before, after] of [
      [beforePlain, afterPlain],
      [beforeOverride, afterOverride],
    ] as const) {
      expect(after.effectiveLocked).toBe(before.effectiveLocked);
      expect(after.effectiveIgnoreCollisions).toBe(before.effectiveIgnoreCollisions);
      expect(after.gridGeometry.effective).toEqual(before.gridGeometry.effective);
      expect(after.legends["top-left"].color.value).toBe(before.legends["top-left"].color.value);
      expect(after.legends["top-left"].fontSize.value).toBe(
        before.legends["top-left"].fontSize.value,
      );
      expect(after.legends["bottom-right"].color.value).toBe(
        before.legends["bottom-right"].color.value,
      );
      expect(after.legends["bottom-right"].fontSize.value).toBe(
        before.legends["bottom-right"].fontSize.value,
      );
    }

    // Verify top-left retained Root's red/5.2 override while bottom-right got Outer's green/3.8
    expect(afterPlain.legends["top-left"].color.value).toBe("#ff0000");
    expect(afterPlain.legends["top-left"].fontSize.value).toBe("5.2");
    expect(afterPlain.legends["bottom-right"].color.value).toBe("#00aa00");
    expect(afterPlain.legends["bottom-right"].fontSize.value).toBe("3.8");
  });

  it("flattenDocument dissolves deeply nested mixed-pitch rotated groups losslessly from bottom up", () => {
    let doc = createEmptyDocument("Nested Split");

    const leftRes = addGroupToGroup(doc, doc.rootGroupId, "Left Half", {
      parentOriginX: "1",
      parentOriginY: "0.5",
      rotationAngle: "12",
      keycapColor: "#c8d0dc",
      opacity: "0.9",
      ignoreCollisions: true,
    });
    doc = leftRes.doc;

    const thumbRes = addGroupToGroup(doc, leftRes.groupId, "Choc Thumb", {
      parentOriginX: "3",
      parentOriginY: "3",
      rotationOriginX: "0.5",
      rotationOriginY: "0.5",
      rotationAngle: "25",
      geometry: {
        pitchX: "18",
        pitchY: "17",
        insetX: "0.6",
        outerCornerRadius: "0.9",
      },
      switchType: "Kailh Choc V1 (CPG13500)",
      defaultLegendStyle: { fontSize: "4.1", color: "#222222" },
      locked: true,
    });
    doc = thumbRes.doc;

    const k1 = addKeyToGroup(doc, leftRes.groupId, {
      x: "0",
      y: "0",
      legends: { "top-left": { text: "Q" } },
    });
    doc = k1.doc;

    const k2 = addKeyToGroup(doc, thumbRes.groupId, {
      x: "0",
      y: "0",
      width: "1.5",
      height: "1",
      rotation: "5",
      legends: { "center-center": { text: "Spc" } },
    });
    doc = k2.doc;

    const sceneBefore = buildResolvedScene(doc);
    const attrBefore1 = resolveKeyAttributes(doc, k1.keyId);
    const attrBefore2 = resolveKeyAttributes(doc, k2.keyId);

    const flat = flattenDocument(doc);
    expect(deserializeDocument(serializeDocument(flat)).ok).toBe(true);

    // No non-root groups remain; all keys are direct children of root
    const nonRootGroups = Object.values(flat.nodes).filter(
      (n) => n.type === "group" && n.parentId !== null,
    );
    expect(nonRootGroups).toHaveLength(0);
    const root = flat.nodes[flat.rootGroupId] as GroupNode;
    // thumbRes appeared before k1 inside leftRes, so in-place bottom-up ungrouping preserves [k2, k1]
    expect(root.childIds).toEqual([k2.keyId, k1.keyId]);

    // Idempotent on already-flat documents
    expect(flattenDocument(flat)).toBe(flat);

    // World geometry & resolved attributes match before vs. after flattening
    const sceneAfter = buildResolvedScene(flat);
    for (const kid of [k1.keyId, k2.keyId]) {
      const gBefore = sceneBefore.keys[kid]!;
      const gAfter = sceneAfter.keys[kid]!;
      expect(Math.abs(gAfter.stemCenterMm.x - gBefore.stemCenterMm.x)).toBeLessThan(1e-9);
      expect(Math.abs(gAfter.stemCenterMm.y - gBefore.stemCenterMm.y)).toBeLessThan(1e-9);
      expect(Math.abs(gAfter.worldRotationDeg - gBefore.worldRotationDeg)).toBeLessThan(1e-9);
      expect(Math.abs(gAfter.unitAabb.minX - gBefore.unitAabb.minX)).toBeLessThan(1e-6);
      expect(Math.abs(gAfter.unitAabb.maxX - gBefore.unitAabb.maxX)).toBeLessThan(1e-6);
      expect(Math.abs(gAfter.unitAabb.minY - gBefore.unitAabb.minY)).toBeLessThan(1e-6);
      expect(Math.abs(gAfter.unitAabb.maxY - gBefore.unitAabb.maxY)).toBeLessThan(1e-6);
    }

    for (const [before, after] of [
      [attrBefore1, resolveKeyAttributes(flat, k1.keyId)],
      [attrBefore2, resolveKeyAttributes(flat, k2.keyId)],
    ] as const) {
      expect(after.keycapColor.value).toBe(before.keycapColor.value);
      expect(after.legendFont.value).toBe(before.legendFont.value);
      expect(after.defaultLegendFontSize.value).toBe(before.defaultLegendFontSize.value);
      expect(after.defaultLegendColor.value).toBe(before.defaultLegendColor.value);
      expect(after.switchType.value).toBe(before.switchType.value);
      expect(after.effectiveOpacity.equals(before.effectiveOpacity)).toBe(true);
      expect(after.effectiveLocked).toBe(before.effectiveLocked);
      expect(after.effectiveIgnoreCollisions).toBe(before.effectiveIgnoreCollisions);
      expect(after.effectiveIgnoreForManufacturing).toBe(before.effectiveIgnoreForManufacturing);
      expect(after.gridGeometry.effective.insetX).toBe(before.gridGeometry.effective.insetX);
      expect(after.gridGeometry.effective.insetY).toBe(before.gridGeometry.effective.insetY);
      expect(after.gridGeometry.effective.outerCornerRadius).toBe(
        before.gridGeometry.effective.outerCornerRadius,
      );
      expect(after.gridGeometry.effective.innerCornerRadius).toBe(
        before.gridGeometry.effective.innerCornerRadius,
      );
    }
  });

  it("batch-reparents multiple keys and subgroups in tree order while preserving world positions and skipping items already in target", () => {
    let doc = createEmptyDocument();
    const gSource = addGroupToGroup(doc, doc.rootGroupId, "Source", {
      parentOriginX: "1",
      parentOriginY: "0.5",
      rotationAngle: "15",
    });
    doc = gSource.doc;

    const gNested = addGroupToGroup(doc, gSource.groupId, "Nested", {
      parentOriginX: "0.5",
      parentOriginY: "0.25",
      rotationAngle: "-10",
    });
    doc = gNested.doc;

    const kNested = addKeyToGroup(doc, gNested.groupId, { x: "0", y: "0", width: "1.25", height: "1" });
    doc = kNested.doc;
    const kSrc1 = addKeyToGroup(doc, gSource.groupId, { x: "2", y: "0", width: "1", height: "1", rotation: "5" });
    doc = kSrc1.doc;
    const kSrc2 = addKeyToGroup(doc, gSource.groupId, { x: "3", y: "0", width: "1", height: "1" });
    doc = kSrc2.doc;

    const gTarget = addGroupToGroup(doc, doc.rootGroupId, "Target", {
      parentOriginX: "5",
      parentOriginY: "2",
      rotationAngle: "-20",
    });
    doc = gTarget.doc;
    const kAlreadyInTarget = addKeyToGroup(doc, gTarget.groupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = kAlreadyInTarget.doc;

    const stemsBefore = new Map(
      [kNested.keyId, kSrc1.keyId, kSrc2.keyId, kAlreadyInTarget.keyId].map((id) => [
        id,
        getKeyStemWorldMm(doc, id),
      ]),
    );
    const anglesBefore = new Map(
      [kNested.keyId, kSrc1.keyId, kSrc2.keyId, kAlreadyInTarget.keyId].map((id) => [
        id,
        getKeyToWorldTransform(doc, id).angleDeg,
      ]),
    );

    // Click order intentionally scrambled + includes root, duplicates, nested child kNested, and kAlreadyInTarget
    const selection = [
      doc.rootGroupId,
      kSrc2.keyId,
      kNested.keyId,
      kAlreadyInTarget.keyId,
      gNested.groupId,
      kSrc1.keyId,
      kSrc2.keyId,
    ];

    expect(normalizeReparentNodeIds(doc, selection)).toEqual([
      gNested.groupId,
      kSrc1.keyId,
      kSrc2.keyId,
      kAlreadyInTarget.keyId,
    ]);
    expect(canReparentNodesToGroup(doc, selection, gTarget.groupId)).toBe(true);

    const res = reparentNodesToGroup(doc, selection, gTarget.groupId);
    expect(res.movedIds).toEqual([gNested.groupId, kSrc1.keyId, kSrc2.keyId]);
    expect(res.normalizedIds).toEqual([
      gNested.groupId,
      kSrc1.keyId,
      kSrc2.keyId,
      kAlreadyInTarget.keyId,
    ]);

    // kNested remained inside gNested (not flattened into gTarget)
    expect(res.doc.nodes[kNested.keyId]?.parentId).toBe(gNested.groupId);
    // gNested, kSrc1, kSrc2 appended in deterministic tree order after kAlreadyInTarget
    const targetAfter = res.doc.nodes[gTarget.groupId] as GroupNode;
    expect(targetAfter.childIds).toEqual([
      kAlreadyInTarget.keyId,
      gNested.groupId,
      kSrc1.keyId,
      kSrc2.keyId,
    ]);
    // Source group is now empty (left intact, not auto-deleted)
    expect((res.doc.nodes[gSource.groupId] as GroupNode).childIds).toEqual([]);
    expect(deserializeDocument(serializeDocument(res.doc)).ok).toBe(true);

    // Exact world coordinates and rotations preserved for every key
    for (const kid of [kNested.keyId, kSrc1.keyId, kSrc2.keyId, kAlreadyInTarget.keyId]) {
      const stemAfter = getKeyStemWorldMm(res.doc, kid);
      const stemBefore = stemsBefore.get(kid)!;
      expect(stemAfter.x.minus(stemBefore.x).abs().lt(D("1e-24"))).toBe(true);
      expect(stemAfter.y.minus(stemBefore.y).abs().lt(D("1e-24"))).toBe(true);
      expect(
        getKeyToWorldTransform(res.doc, kid).angleDeg.minus(anglesBefore.get(kid)!).abs().lt(D("1e-24")),
      ).toBe(true);
    }
  });

  it("rejects the entire batch drop target when any selected group is the target or an ancestor of the target", () => {
    let doc = createEmptyDocument();
    const gOuter = addGroupToGroup(doc, doc.rootGroupId, "Outer");
    doc = gOuter.doc;
    const gInner = addGroupToGroup(doc, gOuter.groupId, "Inner");
    doc = gInner.doc;
    const kLoose = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0" });
    doc = kLoose.doc;

    // Mixed selection: kLoose would be valid on its own, but gOuter cannot move into gOuter or gInner
    expect(canReparentNodesToGroup(doc, [kLoose.keyId, gOuter.groupId], gOuter.groupId)).toBe(false);
    expect(canReparentNodesToGroup(doc, [kLoose.keyId, gOuter.groupId], gInner.groupId)).toBe(false);
    expect(() => reparentNodesToGroup(doc, [kLoose.keyId, gOuter.groupId], gInner.groupId)).toThrow();

    // All items already in target -> cannot reparent (no-op)
    expect(canReparentNodesToGroup(doc, [kLoose.keyId, gOuter.groupId], doc.rootGroupId)).toBe(false);
    // Dropping on a non-group (key) -> invalid
    expect(canReparentNodesToGroup(doc, [gOuter.groupId], kLoose.keyId)).toBe(false);
  });

  it("detects multi-source pitch mismatches and converts all affected keys accurately in one batch reparent", () => {
    let doc = createEmptyDocument();
    const gChoc = addGroupToGroup(doc, doc.rootGroupId, "Choc", {
      geometry: { pitchX: "18", pitchY: "17" },
    });
    doc = gChoc.doc;
    const kChoc = addKeyToGroup(doc, gChoc.groupId, { x: "1", y: "0", width: "2", height: "1" });
    doc = kChoc.doc;

    const gMetric = addGroupToGroup(doc, doc.rootGroupId, "Metric19", {
      geometry: { pitchX: "19", pitchY: "19" },
    });
    doc = gMetric.doc;
    const kMetric = addKeyToGroup(doc, gMetric.groupId, { x: "0", y: "2", width: "1.5", height: "1" });
    doc = kMetric.doc;

    const kRoot = addKeyToGroup(doc, doc.rootGroupId, { x: "0", y: "0", width: "1", height: "1" });
    doc = kRoot.doc;

    // Moving Choc key + Metric19 key + already-in-root key into root (19.05 x 19.05)
    const ids = [kChoc.keyId, kMetric.keyId, kRoot.keyId];
    const pitchInfo = willNodesReparentChangePitch(doc, ids, doc.rootGroupId);
    expect(pitchInfo.mismatch).toBe(true);
    expect(pitchInfo.affectedCount).toBe(2);
    expect(pitchInfo.sourcePitches).toEqual([
      { pitchX: "18", pitchY: "17" },
      { pitchX: "19", pitchY: "19" },
    ]);
    expect(pitchInfo.targetPitchX).toBe("19.05");
    expect(pitchInfo.targetPitchY).toBe("19.05");

    const chocStemBefore = getKeyStemWorldMm(doc, kChoc.keyId);
    const metricStemBefore = getKeyStemWorldMm(doc, kMetric.keyId);

    const res = reparentNodesToGroup(doc, ids, doc.rootGroupId);
    expect(res.movedIds).toEqual([kChoc.keyId, kMetric.keyId]);

    const chocAfter = res.doc.nodes[kChoc.keyId] as KeyNode;
    const metricAfter = res.doc.nodes[kMetric.keyId] as KeyNode;

    // Physical sizes preserved: 2*18=36mm, 1*17=17mm, 1.5*19=28.5mm, 1*19=19mm
    expect(D(chocAfter.width).times(D("19.05")).minus(D("36")).abs().lt(D("1e-24"))).toBe(true);
    expect(D(chocAfter.height).times(D("19.05")).minus(D("17")).abs().lt(D("1e-24"))).toBe(true);
    expect(D(metricAfter.width).times(D("19.05")).minus(D("28.5")).abs().lt(D("1e-24"))).toBe(true);
    expect(D(metricAfter.height).times(D("19.05")).minus(D("19")).abs().lt(D("1e-24"))).toBe(true);

    // Exact world stem centers preserved
    const chocStemAfter = getKeyStemWorldMm(res.doc, kChoc.keyId);
    const metricStemAfter = getKeyStemWorldMm(res.doc, kMetric.keyId);
    expect(chocStemAfter.x.minus(chocStemBefore.x).abs().lt(D("1e-24"))).toBe(true);
    expect(chocStemAfter.y.minus(chocStemBefore.y).abs().lt(D("1e-24"))).toBe(true);
    expect(metricStemAfter.x.minus(metricStemBefore.x).abs().lt(D("1e-24"))).toBe(true);
    expect(metricStemAfter.y.minus(metricStemBefore.y).abs().lt(D("1e-24"))).toBe(true);
  });
});
