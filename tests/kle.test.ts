import { describe, expect, it } from "vitest";
import { D } from "../src/engine/decimal";
import { getKeyStemWorldMm, getKeyToWorldTransform } from "../src/engine/transforms";
import { exportKle } from "../src/exporters/kle";
import { importKleJson, importKleRawData } from "../src/importers/kle";
import {
  createEmptyDocument,
  createGroupNode,
  createKeyNode,
  createSpecialKeyNode,
} from "../src/model/defaults";
import { collectDescendantKeyIds, resolveKeyAttributes } from "../src/model/resolve";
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

describe("KLE raw data tab importer", () => {
  it("imports single-row raw data without outer brackets (plain keys and prop-prefixed row)", () => {
    const plain = importKleRawData('["Esc","1","2"]');
    expect(plain.ok).toBe(true);
    if (!plain.ok) return;
    expect(plain.stats.keyCount).toBe(3);

    const withProps = importKleRawData('[{w:1.5},"Tab","Q","W"]');
    expect(withProps.ok).toBe(true);
    if (!withProps.ok) return;
    expect(withProps.stats.keyCount).toBe(3);
    const root = withProps.document.nodes[withProps.document.rootGroupId] as GroupNode;
    const keys = root.childIds.map((id) => withProps.document.nodes[id] as KeyNode);
    expect(keys[0]!.width).toBe("1.5");
    expect(keys[0]!.legends["top-left"]?.text).toBe("Tab");
    expect(keys[1]!.x).toBe("1.5");
  });

  it("imports multi-row KLE raw data with metadata, unquoted keys, trailing comma, fa zeroes, and rotated clusters", () => {
    const raw = `
      {name:"Raw Data Board",author:"ai03"},
      [{c:"#d84a4a",t:"#ffffff",f:4,fa:[0,6]},"!\\n1",{c:"#cccccc",t:"#000000",w:1.5},"Tab"],
      [{r:15,rx:2,ry:3},"T1","T2"],
    `;
    const res = importKleRawData(raw);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.document.name).toBe("Raw Data Board");
    expect(res.stats.keyCount).toBe(4);
    expect(res.stats.rotatedGroupCount).toBe(1);

    const root = res.document.nodes[res.document.rootGroupId] as GroupNode;
    const firstKey = res.document.nodes[root.childIds[0]!] as KeyNode;
    // fa:[0,6] means slot 0 inherits default f=4 (no override), slot 1 overrides to size 6 (4.75mm)
    expect(firstKey.legends["top-left"]?.text).toBe("!");
    expect(firstKey.legends["top-left"]?.fontSize).toBeUndefined();
    expect(firstKey.legends["bottom-left"]?.text).toBe("1");
    expect(firstKey.legends["bottom-left"]?.fontSize).toBe("4.75");
  });

  it("round-trips exportKle rawData output cleanly", () => {
    const doc = createEmptyDocument("Raw Round-Trip");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    const k1 = createKeyNode(root.id, { x: "0", y: "0", legends: { "top-left": { text: "A" } } });
    const k2 = createKeyNode(root.id, { x: "1", y: "0", width: "2", legends: { "top-left": { text: "Enter" } } });
    doc.nodes[k1.id] = k1;
    doc.nodes[k2.id] = k2;
    root.childIds.push(k1.id, k2.id);

    const exported = exportKle(doc);
    const imported = importKleRawData(exported.rawData);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;
    expect(imported.document.name).toBe("Raw Round-Trip");
    expect(imported.stats.keyCount).toBe(2);
  });

  it("rejects downloaded KLE JSON wrapped in outer brackets with a helpful error", () => {
    const downloadedWithMeta = JSON.stringify([{ name: "60%" }, ["Esc", "1"], ["Tab", "Q"]]);
    const res1 = importKleRawData(downloadedWithMeta);
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.error).toContain("Import KLE JSON");
    }

    const downloadedNoMeta = JSON.stringify([["Esc", "1"]]);
    const res2 = importKleRawData(downloadedNoMeta);
    expect(res2.ok).toBe(false);
    if (!res2.ok) {
      expect(res2.error).toContain("Import KLE JSON");
    }

    const downloadedEmptyMeta = JSON.stringify([{ name: "Empty" }]);
    const res3 = importKleRawData(downloadedEmptyMeta);
    expect(res3.ok).toBe(false);
    if (!res3.ok) {
      expect(res3.error).toContain("Import KLE JSON");
    }
  });

  it("rejects Keyboard Planner JSON, empty input, metadata-only input, and syntax errors", () => {
    const kbplan = serializeDocument(createEmptyDocument("Native"));
    const resNative = importKleRawData(kbplan);
    expect(resNative.ok).toBe(false);
    if (!resNative.ok) {
      expect(resNative.error).toContain("Keyboard Planner");
    }

    expect(importKleRawData("").ok).toBe(false);
    expect(importKleRawData("   \n\t  ").ok).toBe(false);
    expect(importKleRawData('{name:"Only Metadata"}').ok).toBe(false);
    expect(importKleRawData("[{w:1.5}, unclosed").ok).toBe(false);
  });
});

describe("KLE exporter", () => {
  it("exports standard layout with all 12 legend slots, multi-line/HTML legends, colors, sizes, special keys, homing, and ghost to valid KLE JSON and Raw Data", () => {
    const doc = createEmptyDocument("Export Round-Trip");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;

    const k1 = createKeyNode(root.id, {
      x: "0",
      y: "0",
      keycapColor: "#d84a4a",
      defaultLegendStyle: { color: "#ffffff", fontSize: "3.4" },
      legends: {
        "top-left": { text: "Caps\nLock", color: "#ffdd00", fontSize: "4.3" },
        "front-left": { text: "A & B", color: "#00ffaa" },
        "front-center": { text: "<tag>" },
        "front-right": { text: "FR", fontSize: "2.5" },
      },
    });
    const k2 = createSpecialKeyNode(root.id, "stepped-caps", "1", "0");
    // Next key right after 1.75U stepped caps lock (base width 1.25U, skirt 1.75U)
    const k3 = createKeyNode(root.id, {
      x: "2.75",
      y: "0",
      homing: "scoop",
      opacity: "0.4",
      legends: { "top-left": { text: "F" } },
    });
    const k4 = createKeyNode(root.id, {
      x: "3.75",
      y: "0",
      opacity: "1",
      legends: { "top-left": { text: "G" } },
    });
    const k5 = createSpecialKeyNode(root.id, "iso-enter", "5", "0");

    for (const k of [k1, k2, k3, k4, k5]) {
      doc.nodes[k.id] = k;
      root.childIds.push(k.id);
    }

    const exported = exportKle(doc);
    expect(exported.stats.keyCount).toBe(5);
    expect(exported.stats.rotatedClusterCount).toBe(0);

    // Strict JSON must parse cleanly
    const parsedJson = JSON.parse(exported.json) as unknown[];
    expect(Array.isArray(parsedJson)).toBe(true);
    expect(parsedJson[0]).toEqual({ name: "Export Round-Trip" });

    // Raw data must be bracketless and import identically
    expect(exported.rawData.startsWith("[")).toBe(false);
    const fromJson = importKleJson(exported.json);
    const fromRaw = importKleJson(exported.rawData);
    expect(fromJson.ok).toBe(true);
    expect(fromRaw.ok).toBe(true);
    if (!fromJson.ok || !fromRaw.ok) return;

    expect(fromJson.stats.keyCount).toBe(5);
    expect(fromRaw.stats.keyCount).toBe(5);

    const impIds = collectDescendantKeyIds(fromJson.document, fromJson.document.rootGroupId);
    const impKeys = impIds.map((id) => fromJson.document.nodes[id] as KeyNode);

    // Verify legends, newline -> <br> -> newline, HTML escaping, and front-left/right preservation
    const imp0Attrs = resolveKeyAttributes(fromJson.document, impKeys[0]!.id);
    expect(imp0Attrs.legends["top-left"].text).toBe("Caps\nLock");
    expect(imp0Attrs.legends["top-left"].color.value).toBe("#ffdd00");
    expect(imp0Attrs.legends["top-left"].fontSize.value).toBe("4.3");
    expect(imp0Attrs.legends["front-left"].text).toBe("A & B");
    expect(imp0Attrs.legends["front-left"].color.value).toBe("#00ffaa");
    expect(imp0Attrs.legends["front-center"].text).toBe("<tag>");
    expect(imp0Attrs.legends["front-center"].color.value).toBe("#ffffff");
    expect(imp0Attrs.legends["front-center"].fontSize.value).toBe("3.4");
    expect(imp0Attrs.legends["front-right"].text).toBe("FR");
    expect(imp0Attrs.legends["front-right"].fontSize.value).toBe("2.5");

    // Verify Stepped Caps Lock and the key immediately after it (cursor advanced by w=1.25, compensated x=+0.5)
    expect(impKeys[1]!.width).toBe("1.25");
    expect(impKeys[1]!.secondary?.mode).toBe("stepped");
    expect(impKeys[1]!.secondary?.width).toBe("1.75");
    expect(impKeys[2]!.x).toBe("2.75");
    expect(impKeys[2]!.homing).toBe("bar");
    expect(Number(impKeys[2]!.opacity)).toBeLessThan(1);

    // Ghost flag must reset back to false on k4
    expect(impKeys[3]!.x).toBe("3.75");
    expect(impKeys[3]!.opacity).toBe("1");

    // ISO Enter preserved at exact stem position
    const origIsoStem = getKeyStemWorldMm(doc, k5.id);
    const impIsoStem = getKeyStemWorldMm(fromJson.document, impKeys[4]!.id);
    expect(origIsoStem.x.minus(impIsoStem.x).abs().lt(D("1e-4"))).toBe(true);
    expect(origIsoStem.y.minus(impIsoStem.y).abs().lt(D("1e-4"))).toBe(true);
    expect(impKeys[4]!.secondary?.mode).toBe("keytop");
    expect(impKeys[4]!.secondary?.offsetX).toBe("-0.25");
  });

  it("supports Choice 1 (root pitch) vs Choice 2 (19.05mm) without cumulative cursor drift", () => {
    const doc = createEmptyDocument("19mm Board");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    root.geometry = { ...root.geometry, pitchX: "19", pitchY: "19" };

    const keys: KeyNode[] = [];
    for (let i = 0; i < 15; i += 1) {
      const k = createKeyNode(root.id, {
        x: String(i),
        y: "0",
        legends: { "top-left": { text: `K${i}` } },
      });
      doc.nodes[k.id] = k;
      root.childIds.push(k.id);
      keys.push(k);
    }

    // Choice 1: arbitrary units scaled to root pitch (19.00mm) -> clean 0, 1, 2, ..., 14
    const choice1 = exportKle(doc, { scaleMode: "root-pitch" });
    expect(choice1.stats.mmPerUnit).toBe("19");
    const imp1 = importKleJson(choice1.json);
    expect(imp1.ok).toBe(true);
    if (!imp1.ok) return;
    const imp1Keys = collectDescendantKeyIds(imp1.document, imp1.document.rootGroupId).map(
      (id) => imp1.document.nodes[id] as KeyNode,
    );
    expect(imp1Keys[0]!.x).toBe("0");
    expect(imp1Keys[1]!.x).toBe("1");
    expect(imp1Keys[14]!.x).toBe("14");
    expect(imp1Keys[14]!.width).toBe("1");

    // Choice 2: 1U = 19.05mm -> rescaled to 19/19.05 = 0.997375U with sub-micron cumulative accuracy
    const choice2 = exportKle(doc, { scaleMode: "standard-19.05" });
    expect(choice2.stats.mmPerUnit).toBe("19.05");
    const imp2 = importKleJson(choice2.json);
    expect(imp2.ok).toBe(true);
    if (!imp2.ok) return;
    const imp2Ids = collectDescendantKeyIds(imp2.document, imp2.document.rootGroupId);
    for (let i = 0; i < 15; i += 1) {
      const origStem = getKeyStemWorldMm(doc, keys[i]!.id);
      // Imported KLE defaults to 19.05mm pitch, so world mm should match original physical mm!
      const impStem = getKeyStemWorldMm(imp2.document, imp2Ids[i]!);
      expect(origStem.x.minus(impStem.x).abs().lt(D("1e-3"))).toBe(true);
      expect(origStem.y.minus(impStem.y).abs().lt(D("1e-3"))).toBe(true);
    }
  });

  it("handles non-square root pitch (18x17mm Choc) uniformly without rotation shear", () => {
    const doc = createEmptyDocument("Choc Board");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;
    root.geometry = { ...root.geometry, pitchX: "18", pitchY: "17" };

    const k1 = createKeyNode(root.id, { x: "0", y: "0", legends: { "top-left": { text: "A" } } });
    const k2 = createKeyNode(root.id, { x: "0", y: "1", legends: { "top-left": { text: "B" } } });
    const kRot = createKeyNode(root.id, {
      x: "2",
      y: "0.5",
      rotation: "30",
      legends: { "top-left": { text: "R" } },
    });
    for (const k of [k1, k2, kRot]) {
      doc.nodes[k.id] = k;
      root.childIds.push(k.id);
    }

    const res = exportKle(doc, { scaleMode: "root-pitch" });
    expect(res.stats.rootPitchNonSquare).toBe(true);
    expect(res.stats.mmPerUnit).toBe("18");

    const imp = importKleJson(res.json);
    expect(imp.ok).toBe(true);
    if (!imp.ok) return;

    // Set imported root pitch to isotropic 18x18mm to verify exact physical mm parity
    const impRoot = imp.document.nodes[imp.document.rootGroupId] as GroupNode;
    impRoot.geometry = { ...impRoot.geometry, pitchX: "18", pitchY: "18" };

    const impByLabel = new Map<string, string>();
    for (const id of collectDescendantKeyIds(imp.document, imp.document.rootGroupId)) {
      const k = imp.document.nodes[id] as KeyNode;
      impByLabel.set(k.legends["top-left"]?.text ?? "", id);
    }

    for (const orig of [k1, k2, kRot]) {
      const impId = impByLabel.get(orig.legends["top-left"]?.text ?? "")!;
      const origStem = getKeyStemWorldMm(doc, orig.id);
      const impStem = getKeyStemWorldMm(imp.document, impId);
      expect(origStem.x.minus(impStem.x).abs().lt(D("1e-3"))).toBe(true);
      expect(origStem.y.minus(impStem.y).abs().lt(D("1e-3"))).toBe(true);
    }
  });

  it("groups rotated subgroups cleanly, emits unrotated keys first, and preserves nested & per-key rotations", () => {
    const doc = createEmptyDocument("Ergo Split");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;

    // Unrotated key added AFTER rotated groups to verify unrotated-first ordering
    const leftGrp = createGroupNode(root.id, "Left Half", {
      parentOriginX: "2",
      parentOriginY: "3",
      rotationOriginX: "1",
      rotationOriginY: "0.5",
      rotationAngle: "15",
    });
    const nestedGrp = createGroupNode(leftGrp.id, "Left Thumb", {
      parentOriginX: "3",
      parentOriginY: "2",
      rotationOriginX: "0",
      rotationOriginY: "0",
      rotationAngle: "10", // total 25 deg
    });
    doc.nodes[leftGrp.id] = leftGrp;
    doc.nodes[nestedGrp.id] = nestedGrp;
    root.childIds.push(leftGrp.id);
    leftGrp.childIds.push(nestedGrp.id);

    const l1 = createKeyNode(leftGrp.id, { x: "0", y: "0", legends: { "top-left": { text: "L1" } } });
    const l2 = createKeyNode(leftGrp.id, { x: "1", y: "0", legends: { "top-left": { text: "L2" } } });
    const t1 = createKeyNode(nestedGrp.id, { x: "0", y: "0", legends: { "top-left": { text: "T1" } } });
    const perKeyRot = createKeyNode(root.id, {
      x: "8",
      y: "2",
      rotation: "-22.5",
      legends: { "top-left": { text: "PK" } },
    });
    const unrot = createKeyNode(root.id, {
      x: "0",
      y: "0",
      legends: { "top-left": { text: "U0" } },
    });

    for (const k of [l1, l2]) {
      doc.nodes[k.id] = k;
      leftGrp.childIds.push(k.id);
    }
    doc.nodes[t1.id] = t1;
    nestedGrp.childIds.push(t1.id);
    for (const k of [perKeyRot, unrot]) {
      doc.nodes[k.id] = k;
      root.childIds.push(k.id);
    }

    const res = exportKle(doc);
    expect(res.stats.keyCount).toBe(5);
    // 3 rotated clusters: Left Half (15° with L1+L2 grouped), Left Thumb (25°), Per-key (-22.5°)
    expect(res.stats.rotatedClusterCount).toBe(3);

    // First key row (index 1, after metadata object) must be the unrotated key with no `r`
    const firstRow = res.data[1] as unknown[];
    const firstProp = firstRow[0] as Record<string, unknown>;
    expect(firstProp.r).toBeUndefined();
    expect(firstRow).toContain("U0");

    // Every rotated cluster row must declare r, rx, and ry explicitly together
    for (let i = 2; i < res.data.length; i += 1) {
      const row = res.data[i] as unknown[];
      const prop = row[0] as Record<string, unknown>;
      expect(typeof prop.r).toBe("number");
      expect(typeof prop.rx).toBe("number");
      expect(typeof prop.ry).toBe("number");
    }

    // Round-trip through importKleJson and verify every key's world stem & rotation match
    const imp = importKleJson(res.json);
    expect(imp.ok).toBe(true);
    if (!imp.ok) return;

    const impByLabel = new Map<string, string>();
    for (const id of collectDescendantKeyIds(imp.document, imp.document.rootGroupId)) {
      const k = imp.document.nodes[id] as KeyNode;
      impByLabel.set(k.legends["top-left"]?.text ?? "", id);
    }

    for (const orig of [l1, l2, t1, perKeyRot, unrot]) {
      const label = orig.legends["top-left"]!.text;
      const impId = impByLabel.get(label)!;
      expect(impId).toBeDefined();

      const origStem = getKeyStemWorldMm(doc, orig.id);
      const impStem = getKeyStemWorldMm(imp.document, impId);
      expect(origStem.x.minus(impStem.x).abs().lt(D("1e-3"))).toBe(true);
      expect(origStem.y.minus(impStem.y).abs().lt(D("1e-3"))).toBe(true);

      const origAngle = getKeyToWorldTransform(doc, orig.id).angleDeg;
      const impAngle = getKeyToWorldTransform(imp.document, impId).angleDeg;
      expect(origAngle.minus(impAngle).abs().lt(D("1e-4"))).toBe(true);
    }
  });

  it("shifts negative coordinates to positive when enabled and preserves them when disabled", () => {
    const doc = createEmptyDocument("Negative Coords");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;

    const k1 = createKeyNode(root.id, { x: "-2", y: "-1.5", legends: { "top-left": { text: "A" } } });
    const k2 = createKeyNode(root.id, { x: "0", y: "-1.5", legends: { "top-left": { text: "B" } } });
    for (const k of [k1, k2]) {
      doc.nodes[k.id] = k;
      root.childIds.push(k.id);
    }

    const shifted = exportKle(doc, { shiftToPositive: true });
    expect(shifted.stats.shiftedByX).toBe("2");
    expect(shifted.stats.shiftedByY).toBe("1.5");
    const impShifted = importKleJson(shifted.json);
    expect(impShifted.ok).toBe(true);
    if (!impShifted.ok) return;
    const sKeys = collectDescendantKeyIds(impShifted.document, impShifted.document.rootGroupId).map(
      (id) => impShifted.document.nodes[id] as KeyNode,
    );
    expect(sKeys[0]!.x).toBe("0");
    expect(sKeys[0]!.y).toBe("0");
    expect(sKeys[1]!.x).toBe("2");
    expect(sKeys[1]!.y).toBe("0");

    const unshifted = exportKle(doc, { shiftToPositive: false });
    expect(unshifted.stats.shiftedByX).toBe("0");
    expect(unshifted.stats.shiftedByY).toBe("0");
    const impUnshifted = importKleJson(unshifted.json);
    expect(impUnshifted.ok).toBe(true);
    if (!impUnshifted.ok) return;
    const uKeys = collectDescendantKeyIds(
      impUnshifted.document,
      impUnshifted.document.rootGroupId,
    ).map((id) => impUnshifted.document.nodes[id] as KeyNode);
    expect(uKeys[0]!.x).toBe("-2");
    expect(uKeys[0]!.y).toBe("-1.5");
  });

  it("handles ignoreForManufacturing keys in both decal and exclude modes (including group inheritance)", () => {
    const doc = createEmptyDocument("Decals Test");
    const root = doc.nodes[doc.rootGroupId] as GroupNode;

    const ignoredGroup = createGroupNode(root.id, "Logo Group", {
      ignoreForManufacturing: true,
    });
    doc.nodes[ignoredGroup.id] = ignoredGroup;
    root.childIds.push(ignoredGroup.id);

    const kNormal = createKeyNode(root.id, { x: "0", y: "0", legends: { "top-left": { text: "A" } } });
    const kDirectIgnored = createKeyNode(root.id, {
      x: "1",
      y: "0",
      ignoreForManufacturing: true,
      legends: { "top-left": { text: "LED" } },
    });
    const kGroupIgnored = createKeyNode(ignoredGroup.id, {
      x: "2",
      y: "0",
      legends: { "top-left": { text: "Badge" } },
    });

    doc.nodes[kNormal.id] = kNormal;
    doc.nodes[kDirectIgnored.id] = kDirectIgnored;
    doc.nodes[kGroupIgnored.id] = kGroupIgnored;
    root.childIds.push(kNormal.id, kDirectIgnored.id);
    ignoredGroup.childIds.push(kGroupIgnored.id);

    const asDecals = exportKle(doc, { ignoredManufacturingMode: "decal" });
    expect(asDecals.stats.keyCount).toBe(3);
    expect(asDecals.stats.decalCount).toBe(2);
    expect(asDecals.stats.excludedKeyCount).toBe(0);
    const impDecals = importKleJson(asDecals.json);
    expect(impDecals.ok).toBe(true);
    if (!impDecals.ok) return;
    const impDecalIds = collectDescendantKeyIds(
      impDecals.document,
      impDecals.document.rootGroupId,
    );
    expect(resolveKeyAttributes(impDecals.document, impDecalIds[0]!).effectiveIgnoreForManufacturing).toBe(false);
    expect(resolveKeyAttributes(impDecals.document, impDecalIds[1]!).effectiveIgnoreForManufacturing).toBe(true);
    expect(resolveKeyAttributes(impDecals.document, impDecalIds[2]!).effectiveIgnoreForManufacturing).toBe(true);

    const excluded = exportKle(doc, { ignoredManufacturingMode: "exclude" });
    expect(excluded.stats.keyCount).toBe(1);
    expect(excluded.stats.decalCount).toBe(0);
    expect(excluded.stats.excludedKeyCount).toBe(2);
    const impExcluded = importKleJson(excluded.json);
    expect(impExcluded.ok).toBe(true);
    if (!impExcluded.ok) return;
    expect(impExcluded.stats.keyCount).toBe(1);
  });

  it("produces valid empty KLE output when no keys are exported", () => {
    const emptyDoc = createEmptyDocument("Empty Board");
    const res = exportKle(emptyDoc);
    expect(res.stats.keyCount).toBe(0);
    expect(JSON.parse(res.json)).toEqual([{ name: "Empty Board" }]);
    const imp = importKleJson(res.json);
    expect(imp.ok).toBe(true);
    if (!imp.ok) return;
    expect(imp.stats.keyCount).toBe(0);
  });
});
