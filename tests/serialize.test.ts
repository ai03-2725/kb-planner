import { describe, expect, it } from "vitest";
import {
  createEmptyDocument,
  createGroupNode,
  createKeyNode,
  createSpecialKeyNode,
} from "../src/model/defaults";
import { resolveGridGeometry, resolveKeyAttributes } from "../src/model/resolve";
import { CURRENT_SCHEMA_VERSION, TOOL_IDENTIFIER } from "../src/model/schema";
import { deserializeDocument, serializeDocument } from "../src/model/serialize";

describe("serialization and validation", () => {
  it("round-trips a full document with high-precision decimals and special keys", () => {
    const doc = createEmptyDocument("Ergonomic Split");
    const root = doc.nodes[doc.rootGroupId]!;
    if (root.type !== "group") throw new Error("Expected root group");

    const grp = createGroupNode(root.id, "Choc Thumb", {
      parentOriginX: "3.5",
      parentOriginY: "4.1234567890123456789012345",
      rotationAngle: "15",
      geometry: {
        pitchX: "18",
        pitchY: "17",
        insetX: "0.25",
        insetY: "0.35",
        insetYLinked: false,
        outerCornerRadius: "0.6",
        innerCornerRadius: "0.2",
        innerRadiusLinked: false,
      },
      opacity: "0.8",
      ignoreForManufacturing: true,
    });
    const iso = createSpecialKeyNode(grp.id, "iso-enter", "0", "0");
    iso.homing = "bar";
    iso.keycapSize = {
      insetX: "0.2",
      insetY: "0.3",
      insetYLinked: false,
      outerCornerRadius: "0.75",
    };
    iso.legends["front-center"] = { text: "⌘", color: "#ff00aa", fontSize: "2.8" };

    grp.childIds.push(iso.id);
    root.childIds.push(grp.id);
    doc.nodes[grp.id] = grp;
    doc.nodes[iso.id] = iso;

    const json = serializeDocument(doc);
    const parsed = deserializeDocument(json);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.document.tool).toBe(TOOL_IDENTIFIER);
    expect(parsed.document.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(parsed.document).toEqual(doc);
  });

  it("rejects KLE array JSON with looksLikeKle hint", () => {
    const res = deserializeDocument('[["Esc", "1", "2"]]');
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.looksLikeKle).toBe(true);
    }
  });

  it("rejects JSON missing the tool identifier or having unsupported schemaVersion", () => {
    const wrongTool = deserializeDocument(JSON.stringify({ tool: "other-tool", schemaVersion: 1 }));
    expect(wrongTool.ok).toBe(false);

    const wrongVersion = deserializeDocument(
      JSON.stringify({ tool: TOOL_IDENTIFIER, schemaVersion: 99 }),
    );
    expect(wrongVersion.ok).toBe(false);
  });

  it("preserves optional canvasColor while remaining compatible with documents omitting it", () => {
    const doc = createEmptyDocument("Custom Canvas");
    doc.canvasColor = "#2c3038";
    const parsed = deserializeDocument(serializeDocument(doc));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.document.canvasColor).toBe("#2c3038");

    const plainDoc = createEmptyDocument("Default Canvas");
    const parsedPlain = deserializeDocument(serializeDocument(plainDoc));
    expect(parsedPlain.ok).toBe(true);
    if (!parsedPlain.ok) return;
    expect(parsedPlain.document.canvasColor).toBeUndefined();
  });

  it("rejects orphan nodes and broken parent references", () => {
    const doc = createEmptyDocument();
    const orphan = createKeyNode(doc.rootGroupId, { id: "orphan-key" });
    doc.nodes[orphan.id] = orphan; // intentionally not in root.childIds
    const res = deserializeDocument(serializeDocument(doc));
    expect(res.ok).toBe(false);
  });
});

describe("property inheritance resolution", () => {
  it("resolves linked geometry fields, multiplicative opacity, and non-overridable group mfg ignore", () => {
    const doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId]!;
    if (root.type !== "group") throw new Error("Expected root");
    root.opacity = "0.5";
    root.positionLegendStyles = {
      "top-left": { color: "#112233", fontSize: "4.0" },
    };

    const sub = createGroupNode(root.id, "Left", {
      opacity: "0.5",
      ignoreForManufacturing: true,
      geometry: {
        insetX: "0.3",
        insetY: "0.9", // ignored while insetYLinked is inherited as true
      },
      keycapColor: "#222222",
    });
    const key = createKeyNode(sub.id, {
      opacity: "0.5",
      ignoreForManufacturing: false, // cannot override parent group's true
      legends: {
        "top-left": { text: "A" },
        "bottom-right": { text: "Fn", color: "#ff5500" },
      },
    });

    sub.childIds.push(key.id);
    root.childIds.push(sub.id);
    doc.nodes[sub.id] = sub;
    doc.nodes[key.id] = key;

    const geom = resolveGridGeometry(doc, key.id);
    expect(geom.insetX.value).toBe("0.3");
    expect(geom.insetX.inheritedFrom).toBe(sub.id);
    expect(geom.effective.insetY).toBe("0.3"); // linked to insetX!
    expect(geom.pitchX.value).toBe("19.05");
    expect(geom.pitchX.inheritedFrom).toBe(root.id);

    const attrs = resolveKeyAttributes(doc, key.id);
    expect(attrs.effectiveOpacity.toString()).toBe("0.125"); // 0.5 * 0.5 * 0.5
    expect(attrs.effectiveIgnoreForManufacturing).toBe(true);
    expect(attrs.keycapColor.value).toBe("#222222");
    expect(attrs.keycapColor.inheritedFrom).toBe(sub.id);
    expect(attrs.legends["top-left"].color.value).toBe("#112233");
    expect(attrs.legends["top-left"].color.inheritedFrom).toBe(root.id);
    expect(attrs.legends["bottom-right"].color.value).toBe("#ff5500");
    expect(attrs.legends["bottom-right"].color.inheritedFrom).toBeNull();
  });
});
