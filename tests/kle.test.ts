import { describe, expect, it } from "vitest";
import { D } from "../src/engine/decimal";
import { getKeyStemWorldMm } from "../src/engine/transforms";
import { importKleJson } from "../src/importers/kle";
import { deserializeDocument, serializeDocument } from "../src/model/serialize";
import type { GroupNode, KeyNode } from "../src/model/schema";

describe("KLE JSON importer", () => {
  it("imports standard KLE JSON with metadata, legends, ISO Enter, Stepped Caps, homing, and decals", () => {
    const kle = JSON.stringify([
      { name: "ISO Test Board" },
      [
        { c: "#d84a4a", t: "#ffffff" },
        "Esc",
        { c: "#cccccc", t: "#000000" },
        "!\n1\n\n\nF1",
        { x: 0.25, w: 1.25, h: 2, w2: 1.5, h2: 1, x2: -0.25 },
        "Enter",
      ],
      [
        { w: 1.25, w2: 1.75, l: true },
        "Caps Lock",
        { n: true },
        "F",
        { d: true },
        "Logo",
      ],
    ]);

    const res = importKleJson(kle);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.document.name).toBe("ISO Test Board");
    expect(res.stats.keyCount).toBe(6);
    expect(res.stats.rotatedGroupCount).toBe(0);

    // Must pass strict native schema validation round-trip
    const roundTrip = deserializeDocument(serializeDocument(res.document));
    expect(roundTrip.ok).toBe(true);

    const root = res.document.nodes[res.document.rootGroupId] as GroupNode;
    const keys = root.childIds.map((id) => res.document.nodes[id] as KeyNode);

    // Esc key color & legend
    expect(keys[0]!.keycapColor).toBe("#d84a4a");
    expect(keys[0]!.legends["top-left"]?.text).toBe("Esc");

    // "!\n1\n\n\nF1" -> top-left "!", bottom-left "1", front-center "F1" (KLE default align=4)
    expect(keys[1]!.legends["top-left"]?.text).toBe("!");
    expect(keys[1]!.legends["bottom-left"]?.text).toBe("1");
    expect(keys[1]!.legends["front-center"]?.text).toBe("F1");

    // ISO Enter
    expect(keys[2]!.width).toBe("1.25");
    expect(keys[2]!.height).toBe("2");
    expect(keys[2]!.secondary).toEqual({
      mode: "keytop",
      width: "1.5",
      height: "1",
      offsetX: "-0.25",
      offsetY: "0",
    });

    // Stepped Caps Lock
    expect(keys[3]!.width).toBe("1.25");
    expect(keys[3]!.secondary).toEqual({
      mode: "stepped",
      width: "1.75",
      height: "1",
      offsetX: "0",
      offsetY: "0",
    });

    // Homing F
    expect(keys[4]!.homing).toBe("bar");

    // Decal Logo -> ignored for collisions & manufacturing
    expect(keys[5]!.ignoreCollisions).toBe(true);
    expect(keys[5]!.ignoreForManufacturing).toBe(true);
  });

  it("groups keys sharing KLE (rx, ry, r) into subgroups with exact world-coordinate parity", () => {
    const kle = JSON.stringify([
      ["A", "B"],
      [{ r: 15, rx: 3, ry: 4, x: 0, y: 0 }, "T1", "T2"],
      [{ r: -15, rx: 8, ry: 4, x: 0, y: 0 }, "R1"],
    ]);

    const res = importKleJson(kle);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.stats.keyCount).toBe(5);
    expect(res.stats.rotatedGroupCount).toBe(2);

    const root = res.document.nodes[res.document.rootGroupId] as GroupNode;
    const subgroups = root.childIds
      .map((id) => res.document.nodes[id]!)
      .filter((n): n is GroupNode => n.type === "group");
    expect(subgroups).toHaveLength(2);

    const leftCluster = subgroups.find((g) => g.rotationAngle === "15")!;
    expect(leftCluster.parentOriginX).toBe("3");
    expect(leftCluster.parentOriginY).toBe("4");
    expect(leftCluster.rotationOriginX).toBe("0");
    expect(leftCluster.rotationOriginY).toBe("0");
    expect(leftCluster.childIds).toHaveLength(2);

    // Verify exact KLE rotated world stem center for T2 (local x=1, y=0, 1x1 -> local center (1.5U, 0.5U)):
    // world = R(15°) * (1.5 * 19.05, 0.5 * 19.05) + (3 * 19.05, 4 * 19.05)
    const t2Id = leftCluster.childIds[1]!;
    const stem = getKeyStemWorldMm(res.document, t2Id);
    const rad = (15 * Math.PI) / 180;
    const lx = 1.5 * 19.05;
    const ly = 0.5 * 19.05;
    const expectedX = Math.cos(rad) * lx - Math.sin(rad) * ly + 3 * 19.05;
    const expectedY = Math.sin(rad) * lx + Math.cos(rad) * ly + 4 * 19.05;

    expect(stem.x.minus(D(expectedX)).abs().lt(D("1e-9"))).toBe(true);
    expect(stem.y.minus(D(expectedY)).abs().lt(D("1e-9"))).toBe(true);
  });

  it("accepts KLE raw-data JSON5 without outer brackets", () => {
    const rawKle = '[{w:1.5},"Tab","Q","W"],\n["Caps","A","S"]';
    const res = importKleJson(rawKle);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.stats.keyCount).toBe(6);
  });

  it("cleanly rejects invalid or empty KLE input", () => {
    expect(importKleJson("").ok).toBe(false);
    expect(importKleJson("{not valid kle").ok).toBe(false);
  });
});
