import { describe, expect, it } from "vitest";
import {
  buildResolvedKeyGeometry,
  filletOrthogonalPolygon,
  insetOrthogonalPolygon,
  unionAxisAlignedRects,
} from "../src/engine/geometry";
import {
  createEmptyDocument,
  createKeyNode,
  createSpecialKeyNode,
} from "../src/model/defaults";

describe("contour geometry builder", () => {
  it("computes standard 1U keycap dimensions (18.10 x 18.10mm) and 4 outer fillet arcs", () => {
    const doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId]!;
    if (root.type !== "group") throw new Error("Expected root");

    const key = createKeyNode(root.id, { x: "0", y: "0", width: "1", height: "1" });
    root.childIds.push(key.id);
    doc.nodes[key.id] = key;

    const geom = buildResolvedKeyGeometry(doc, key.id);
    expect(geom.keycapLocalBoundsMm.minX).toBeCloseTo(0.475, 6);
    expect(geom.keycapLocalBoundsMm.maxX).toBeCloseTo(18.575, 6);
    expect(geom.keycapLocalBoundsMm.maxX - geom.keycapLocalBoundsMm.minX).toBeCloseTo(18.1, 6);
    expect(geom.keycapLocalBoundsMm.maxY - geom.keycapLocalBoundsMm.minY).toBeCloseTo(18.1, 6);

    const arcs = geom.keycapContours[0]!.segments.filter((s) => s.type === "arc");
    expect(arcs).toHaveLength(4);
    expect(arcs.every((a) => !a.anticlockwise && Math.abs(a.radius - 0.5) < 1e-6)).toBe(true);

    // Keytop defaults: sideInset=2.6mm, topInset=0.5mm, bottomInset=3.5136mm, cornerRadius=1.325mm
    expect(geom.keytopLocalBoundsMm.maxX - geom.keytopLocalBoundsMm.minX).toBeCloseTo(
      18.1 - 5.2,
      6,
    );
    expect(geom.keytopLocalBoundsMm.maxY - geom.keytopLocalBoundsMm.minY).toBeCloseTo(
      18.1 - 0.5 - 3.5136,
      6,
    );
    const keytopArcs = geom.keytopContours[0]!.segments.filter((s) => s.type === "arc");
    expect(keytopArcs).toHaveLength(4);
    expect(keytopArcs.every((a) => !a.anticlockwise && Math.abs(a.radius - 1.325) < 1e-6)).toBe(
      true,
    );
  });

  it("unions ISO Enter before insetting and applies separate outer and inner fillet radii", () => {
    const doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId]!;
    if (root.type !== "group") throw new Error("Expected root");
    root.geometry = {
      ...root.geometry!,
      outerCornerRadius: "0.8",
      innerCornerRadius: "0.25",
      innerRadiusLinked: false,
    };

    const iso = createSpecialKeyNode(root.id, "iso-enter", "1", "0");
    root.childIds.push(iso.id);
    doc.nodes[iso.id] = iso;

    const geom = buildResolvedKeyGeometry(doc, iso.id);
    // Single unified L-shape contour (no seam artifact)
    expect(geom.keycapContours).toHaveLength(1);
    expect(geom.keytopContours).toHaveLength(1);

    const arcs = geom.keycapContours[0]!.segments.filter((s) => s.type === "arc");
    const outerArcs = arcs.filter((a) => !a.anticlockwise);
    const innerArcs = arcs.filter((a) => a.anticlockwise);

    expect(outerArcs).toHaveLength(5);
    expect(innerArcs).toHaveLength(1);
    expect(outerArcs.every((a) => Math.abs(a.radius - 0.8) < 1e-6)).toBe(true);
    expect(innerArcs[0]!.radius).toBeCloseTo(0.25, 6);

    // Stem center is centered on base (1.25x2 at x=1, y=0) -> (1.625U, 1.0U)
    expect(geom.stemCenterMm.x).toBeCloseTo(1.625 * 19.05, 6);
    expect(geom.stemCenterMm.y).toBeCloseTo(1.0 * 19.05, 6);

    // Exact convex decomposition into 2 OBBs
    expect(geom.unitObbs).toHaveLength(2);
    expect(geom.keycapObbs).toHaveLength(2);
  });

  it("restricts raised keytop to the base element on Stepped Caps Lock and centers stem on base", () => {
    const doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId]!;
    if (root.type !== "group") throw new Error("Expected root");

    const caps = createSpecialKeyNode(root.id, "stepped-caps", "0", "0");
    root.childIds.push(caps.id);
    doc.nodes[caps.id] = caps;

    const geom = buildResolvedKeyGeometry(doc, caps.id);
    // Outer keycap skirt covers full 1.75U width
    expect(geom.keycapLocalBoundsMm.maxX - geom.keycapLocalBoundsMm.minX).toBeCloseTo(
      1.75 * 19.05 - 0.95,
      6,
    );
    // Raised keytop covers only the 1.25U base (minus keycap inset & 2 * 2.6mm keytop sideInset)
    expect(geom.keytopLocalBoundsMm.maxX - geom.keytopLocalBoundsMm.minX).toBeCloseTo(
      1.25 * 19.05 - 0.95 - 5.2,
      6,
    );
    // Stem is centered under the 1.25U raised section (0.625U), NOT 0.875U
    expect(geom.stemCenterMm.x).toBeCloseTo(0.625 * 19.05, 6);
  });

  it("gracefully clamps extreme insets without inverting edges", () => {
    const polys = unionAxisAlignedRects([{ minX: 0, minY: 0, maxX: 5, maxY: 5 }]);
    const inset = insetOrthogonalPolygon(polys[0]!, {
      left: 10,
      right: 10,
      top: 10,
      bottom: 10,
    });
    const xs = inset.vertices.map((v) => v.x);
    const ys = inset.vertices.map((v) => v.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(0);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(0);

    const filleted = filletOrthogonalPolygon(inset, 5, 5);
    expect(filleted.segments.length).toBeGreaterThan(0);
  });

  it("supports per-group and per-key keycapSize overrides for mixed MX + Choc layouts", () => {
    const doc = createEmptyDocument();
    const root = doc.nodes[doc.rootGroupId]!;
    if (root.type !== "group") throw new Error("Expected root");

    // Standard Cherry MX key (inherits 19.05mm pitch, 0.475mm inset -> 18.10mm keycap)
    const mxKey = createKeyNode(root.id, { x: "0", y: "0", width: "1", height: "1" });
    // Individual key override with narrow 0.25mm inset and 1.0mm outer corner fillet
    const customKey = createKeyNode(root.id, {
      x: "1",
      y: "0",
      width: "1",
      height: "1",
      keycapSize: {
        insetX: "0.25",
        insetY: "0.4",
        insetYLinked: false,
        outerCornerRadius: "1",
      },
    });
    root.childIds.push(mxKey.id, customKey.id);
    doc.nodes[mxKey.id] = mxKey;
    doc.nodes[customKey.id] = customKey;

    const mxGeom = buildResolvedKeyGeometry(doc, mxKey.id);
    const customGeom = buildResolvedKeyGeometry(doc, customKey.id);

    expect(mxGeom.keycapLocalBoundsMm.maxX - mxGeom.keycapLocalBoundsMm.minX).toBeCloseTo(18.1, 6);
    expect(
      customGeom.keycapLocalBoundsMm.maxX - customGeom.keycapLocalBoundsMm.minX,
    ).toBeCloseTo(19.05 - 0.5, 6);
    expect(
      customGeom.keycapLocalBoundsMm.maxY - customGeom.keycapLocalBoundsMm.minY,
    ).toBeCloseTo(19.05 - 0.8, 6);
    expect(customGeom.attributes.gridGeometry.insetX.inheritedFrom).toBeNull();
    expect(customGeom.attributes.gridGeometry.pitchX.inheritedFrom).toBe(root.id);
    const customArcs = customGeom.keycapContours[0]!.segments.filter((s) => s.type === "arc");
    expect(customArcs.every((a) => Math.abs(a.radius - 1) < 1e-6)).toBe(true);
  });
});
