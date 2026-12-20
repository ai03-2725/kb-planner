import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  KEYBOARD_PRESETS,
  loadPresetDocument,
  matchesPresetQuery,
} from "../src/data/presets";
import { buildResolvedScene } from "../src/engine/geometry";
import { flattenDocument } from "../src/engine/operations";
import { collectDescendantKeyIds, resolveKeyAttributes } from "../src/model/resolve";
import { deserializeDocument, serializeDocument } from "../src/model/serialize";
import { hashDocument } from "../src/commands/persistence";
import { createEmptyDocument } from "../src/model/defaults";
import { addKeyToGroup, nudgeNodes } from "../src/engine/operations";
import { createHistoryState, pushHistory, undoHistory } from "../src/commands/history";
import type { GroupNode } from "../src/model/schema";

const PRESET_FILES_DIR = path.resolve(__dirname, "../src/data/presets/files");

describe("keyboard presets catalog", () => {
  it("registers every .kbplan.json file in src/data/presets/files with unique ids and valid manifests", () => {
    const diskFiles = fs
      .readdirSync(PRESET_FILES_DIR)
      .filter((f) => f.endsWith(".kbplan.json"))
      .sort();
    const manifestFiles = KEYBOARD_PRESETS.map((p) => p.file).sort();
    expect(manifestFiles).toEqual(diskFiles);

    const ids = new Set(KEYBOARD_PRESETS.map((p) => p.id));
    expect(ids.size).toBe(KEYBOARD_PRESETS.length);
  });

  it("loads every preset cleanly, matches manifest names, and flattens losslessly", async () => {
    for (const preset of KEYBOARD_PRESETS) {
      const loaded = await loadPresetDocument(preset.id);
      expect(loaded.ok, `Preset ${preset.id} failed to load`).toBe(true);
      if (!loaded.ok) continue;

      const doc = loaded.document;
      expect(doc.name).toBe(preset.name);

      // Hash round-trip stability across serialize -> deserialize (simulating autosave reload)
      const reparsed = deserializeDocument(serializeDocument(doc));
      expect(reparsed.ok).toBe(true);
      if (reparsed.ok) {
        expect(hashDocument(reparsed.document)).toBe(hashDocument(doc));
      }

      const keyIdsBefore = collectDescendantKeyIds(doc, doc.rootGroupId);
      expect(keyIdsBefore.length).toBeGreaterThan(0);

      const sceneBefore = buildResolvedScene(doc);
      const attrsBefore = new Map(
        keyIdsBefore.map((kid) => [kid, resolveKeyAttributes(doc, kid)]),
      );

      const flat = flattenDocument(doc);
      expect(deserializeDocument(serializeDocument(flat)).ok).toBe(true);

      const nonRootGroups = Object.values(flat.nodes).filter(
        (n) => n.type === "group" && n.parentId !== null,
      );
      expect(nonRootGroups).toHaveLength(0);

      const root = flat.nodes[flat.rootGroupId] as GroupNode;
      expect(root.childIds).toHaveLength(keyIdsBefore.length);

      const sceneAfter = buildResolvedScene(flat);
      for (const kid of keyIdsBefore) {
        const gBefore = sceneBefore.keys[kid]!;
        const gAfter = sceneAfter.keys[kid]!;
        expect(Math.abs(gAfter.stemCenterMm.x - gBefore.stemCenterMm.x)).toBeLessThan(1e-9);
        expect(Math.abs(gAfter.stemCenterMm.y - gBefore.stemCenterMm.y)).toBeLessThan(1e-9);
        expect(Math.abs(gAfter.worldRotationDeg - gBefore.worldRotationDeg)).toBeLessThan(1e-9);

        const aBefore = attrsBefore.get(kid)!;
        const aAfter = resolveKeyAttributes(flat, kid);
        expect(aAfter.keycapColor.value).toBe(aBefore.keycapColor.value);
        expect(aAfter.legendFont.value).toBe(aBefore.legendFont.value);
        expect(aAfter.defaultLegendFontSize.value).toBe(aBefore.defaultLegendFontSize.value);
        expect(aAfter.defaultLegendColor.value).toBe(aBefore.defaultLegendColor.value);
        expect(aAfter.effectiveIgnoreForManufacturing).toBe(
          aBefore.effectiveIgnoreForManufacturing,
        );
        expect(aAfter.effectiveLocked).toBe(aBefore.effectiveLocked);
        expect(aAfter.effectiveIgnoreCollisions).toBe(aBefore.effectiveIgnoreCollisions);
        expect(aAfter.gridGeometry.effective).toEqual(aBefore.gridGeometry.effective);
      }
    }
  });

  it("filters presets by multi-token name and searchTerms aliases", () => {
    const matchTkl7u = KEYBOARD_PRESETS.filter((p) => matchesPresetQuery(p, "tkl 7u"));
    expect(matchTkl7u.map((p) => p.id)).toEqual(["tkl-ansi-7u"]);

    const matchOrtho = KEYBOARD_PRESETS.filter((p) => matchesPresetQuery(p, "ortho"));
    expect(matchOrtho.map((p) => p.id)).toEqual(["planck-original-19-00mm-keypitch"]);

    const matchNone = KEYBOARD_PRESETS.filter((p) => matchesPresetQuery(p, "nonexistent-layout"));
    expect(matchNone).toHaveLength(0);
  });
});

describe("document dirty-state hashing", () => {
  it("detects edits and returns to clean state when undoing back to saved snapshot", () => {
    const base = createEmptyDocument("Test Board");
    const added = addKeyToGroup(base, base.rootGroupId, { x: "0", y: "0" });
    const cleanHash = hashDocument(added.doc);

    let hist = createHistoryState(added.doc);
    const nudged = nudgeNodes(hist.present, [added.keyId], "0.25", "0");
    hist = pushHistory(hist, nudged, "Nudge");
    expect(hashDocument(hist.present)).not.toBe(cleanHash);

    hist = undoHistory(hist);
    expect(hashDocument(hist.present)).toBe(cleanHash);

    // Survives serialize/deserialize round-trip (autosave reload)
    const reloaded = deserializeDocument(serializeDocument(hist.present));
    expect(reloaded.ok).toBe(true);
    if (reloaded.ok) {
      expect(hashDocument(reloaded.document)).toBe(cleanHash);
    }
  });
});
