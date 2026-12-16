import { describe, expect, it } from "vitest";
import { D, degSinCos, toDecimalStr } from "../src/engine/decimal";
import {
  applyTransform,
  composeTransforms,
  createRigidTransform,
  getKeyStemWorldMm,
  getKeyToWorldTransform,
  invertTransform,
} from "../src/engine/transforms";
import { createEmptyDocument, createGroupNode, createKeyNode } from "../src/model/defaults";

describe("decimal precision and rigid transforms", () => {
  it("avoids floating point drift and gives exact cardinal trig values", () => {
    expect(toDecimalStr(D("0.1").plus(D("0.2")))).toBe("0.3");
    expect(toDecimalStr(D("19.05").times(D("0.25")))).toBe("4.7625");

    const r90 = degSinCos(D(90));
    expect(toDecimalStr(r90.sin)).toBe("1");
    expect(toDecimalStr(r90.cos)).toBe("0");

    const r270 = degSinCos(D(270));
    expect(toDecimalStr(r270.sin)).toBe("-1");
    expect(toDecimalStr(r270.cos)).toBe("0");

    // 30-degree cosine retains full 30-digit precision
    const r30 = degSinCos(D(30));
    expect(r30.cos.toString().length).toBeGreaterThanOrEqual(25);
  });

  it("preserves exact inverse round-trips for composed rigid transforms", () => {
    const a = createRigidTransform(D("27.5"), D("14.25"), D("-8.75"));
    const b = createRigidTransform(D("-13.25"), D("5.5"), D("19.05"));
    const c = composeTransforms(a, b);
    const inv = invertTransform(c);

    const pt = { x: D("42.125"), y: D("-17.875") };
    const mapped = applyTransform(inv, applyTransform(c, pt));
    expect(mapped.x.minus(pt.x).abs().lt(D("1e-25"))).toBe(true);
    expect(mapped.y.minus(pt.y).abs().lt(D("1e-25"))).toBe(true);
  });

  it("keeps key dimensions rigid (no shear) when rotating on a non-square Choc 18x17mm pitch", () => {
    const doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId]!;
    if (root.type !== "group") throw new Error("Expected root");
    root.geometry = { ...root.geometry!, pitchX: "18", pitchY: "17" };

    // 2x1U key -> 36mm wide x 17mm tall, rotated 90 degrees CW around its center (18, 8.5)
    const key = createKeyNode(root.id, {
      x: "0",
      y: "0",
      width: "2",
      height: "1",
      rotation: "90",
    });
    root.childIds.push(key.id);
    doc.nodes[key.id] = key;

    const t = getKeyToWorldTransform(doc, key.id);
    const topLeft = applyTransform(t, { x: D(0), y: D(0) });
    const topRight = applyTransform(t, { x: D(36), y: D(0) });
    const bottomRight = applyTransform(t, { x: D(36), y: D(17) });

    // After 90° CW rotation: width vector (36, 0) points down (0, +36); height vector (0, 17) points left (-17, 0)
    const widthAfterRot = topRight.y.minus(topLeft.y);
    const heightAfterRot = topRight.x.minus(bottomRight.x);

    expect(toDecimalStr(widthAfterRot)).toBe("36");
    expect(toDecimalStr(heightAfterRot)).toBe("17");

    // Stem center stays pinned at (18, 8.5)
    const stem = getKeyStemWorldMm(doc, key.id);
    expect(toDecimalStr(stem.x)).toBe("18");
    expect(toDecimalStr(stem.y)).toBe("8.5");
  });

  it("carries local rotationOrigin along when group parentOrigin moves", () => {
    const doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId]!;
    if (root.type !== "group") throw new Error("Expected root");

    const grp = createGroupNode(root.id, "Thumb", {
      parentOriginX: "2",
      parentOriginY: "3",
      rotationOriginX: "1",
      rotationOriginY: "1",
      rotationAngle: "90",
    });
    // Key centered at (1, 1) local -> sits directly on the group's rotationOrigin!
    const key = createKeyNode(grp.id, {
      x: "0.5",
      y: "0.5",
      width: "1",
      height: "1",
    });
    grp.childIds.push(key.id);
    root.childIds.push(grp.id);
    doc.nodes[grp.id] = grp;
    doc.nodes[key.id] = key;

    const stem1 = getKeyStemWorldMm(doc, key.id);
    // At rotationOrigin (1,1) + parentOrigin (2,3) = (3U, 4U) -> (57.15, 76.2)
    expect(toDecimalStr(stem1.x)).toBe("57.15");
    expect(toDecimalStr(stem1.y)).toBe("76.2");

    // Move parentOrigin by +1U in X; stem must shift by +19.05mm even though group is rotated 90°
    grp.parentOriginX = "3";
    const stem2 = getKeyStemWorldMm(doc, key.id);
    expect(toDecimalStr(stem2.x)).toBe("76.2");
    expect(toDecimalStr(stem2.y)).toBe("76.2");
  });
});
