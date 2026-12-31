import { D, normalizeAngleDeg } from "../engine/decimal";
import {
  buildResolvedKeyGeometry,
  computePointsAabb,
  mergeAabbs,
  transformContour,
  type ResolvedScene,
} from "../engine/geometry";
import {
  applyTransform,
  composeTransforms,
  getGroupToWorldTransform,
  getKeyStemWorldMm,
  getKeyToWorldTransform,
  IDENTITY_TRANSFORM,
  invertTransform,
  type RigidTransform2D,
} from "../engine/transforms";
import { collectDescendantKeyIds, resolveKeyAttributes } from "../model/resolve";
import type { KeyboardDocument, KeyNode, NodeId } from "../model/schema";
import type { ContourPath, Point2D, Rect2D } from "../render/types";
import {
  applyKerfToCutouts,
  buildTightOutlinePolygons,
  isPointInsideAnyOutline,
  unionCutoutPolygons,
  type HierarchicalCutoutPoly,
} from "./boolean";
import { getStabilizerDef, getSwitchCutoutStyleDef } from "./catalog";
import { detectBigAssEnterLayout } from "./cutouts/bigAssEnter";
import { computeContourAabb, filletCutoutPolygon, polygonToSharpContour } from "./fillet";
import { rotatePoly, translatePoly } from "./primitives";
import type {
  CutoutGeneratorContext,
  PlateBuildOptions,
  PlateBuildResult,
  PlateCutoutContour,
  PlateDiagnostic,
  PlateKeyOverlayInfo,
  Poly2D,
  StabilizerWireSide,
} from "./types";

const WIRE_SIDE_ANGLE_DEG: Record<StabilizerWireSide, number> = {
  south: 0,
  west: 90,
  north: 180,
  east: 270,
};

function toFloatMatrix(t: RigidTransform2D): {
  cos: number;
  sin: number;
  tx: number;
  ty: number;
} {
  return {
    cos: t.cos.toNumber(),
    sin: t.sin.toNumber(),
    tx: t.tx.toNumber(),
    ty: t.ty.toNumber(),
  };
}

function getContourSamplePoints(contour: ContourPath): Point2D[] {
  const pts: Point2D[] = [];
  for (const seg of contour.segments) {
    pts.push(seg.from);
    if (seg.type === "arc") {
      const tau = Math.PI * 2;
      let delta = seg.endAngle - seg.startAngle;
      if (seg.anticlockwise) {
        if (delta >= 0) delta -= tau;
      } else {
        if (delta <= 0) delta += tau;
      }
      const mid = seg.startAngle + delta * 0.5;
      pts.push({
        x: seg.center.x + Math.cos(mid) * seg.radius,
        y: seg.center.y + Math.sin(mid) * seg.radius,
      });
    }
  }
  return pts;
}

/**
 * Generates complete 2D plate geometry (outlines, switch cutouts, stabilizer cutouts,
 * diagnostics, and key overlay metadata) for the selected target group.
 *
 * Pipeline:
 * 1. Generate nominal, unfilleted closed polygons per key (Y-down mm).
 * 2. Place/rotate into active plate coordinate frame.
 * 3. Combine overlapping switch & stabilizer cutouts (if enabled).
 * 4. Apply half-kerf offset to cutouts ONLY (never to the reference outer outline).
 * 5. Apply analytical concave/convex circular-arc fillets to cutouts ONLY.
 * 6. Generate sharp, deterministic, un-kerfed outer reference outline (uncombined).
 */
export async function buildPlateGeometry(
  doc: KeyboardDocument,
  scene: ResolvedScene | null,
  options: PlateBuildOptions,
): Promise<PlateBuildResult> {
  const targetGroupNode = doc.nodes[options.targetGroupId];
  const validTargetGroupId: NodeId =
    targetGroupNode && targetGroupNode.type === "group"
      ? options.targetGroupId
      : doc.rootGroupId;

  const allKeyIds = collectDescendantKeyIds(doc, validTargetGroupId);
  const targetGroupWorldTransform = getGroupToWorldTransform(doc, validTargetGroupId);
  const targetGroupIsRotated =
    validTargetGroupId !== doc.rootGroupId && !targetGroupWorldTransform.angleDeg.isZero();
  const usedLocalOrientation = targetGroupIsRotated && options.useLocalGroupOrientation;
  const worldToPlateFrame: RigidTransform2D = usedLocalOrientation
    ? invertTransform(targetGroupWorldTransform)
    : IDENTITY_TRANSFORM;

  const plateFrameFloat = toFloatMatrix(worldToPlateFrame);
  const plateFrameRotRad = (worldToPlateFrame.angleDeg.toNumber() * Math.PI) / 180;

  const includedKeys: KeyNode[] = [];
  let excludedKeyCount = 0;

  for (const keyId of allKeyIds) {
    const node = doc.nodes[keyId];
    if (!node || node.type !== "key") continue;
    const attrs = resolveKeyAttributes(doc, keyId);
    if (attrs.effectiveIgnoreForManufacturing) {
      excludedKeyCount += 1;
      continue;
    }
    includedKeys.push(node);
  }

  if (includedKeys.length === 0) {
    return {
      targetGroupId: validTargetGroupId,
      includedKeyCount: 0,
      excludedKeyCount,
      usedLocalOrientation,
      targetGroupIsRotated,
      combineCutouts: options.combineCutouts,
      outlineMode: options.outlineMode,
      outlines: [],
      cutouts: [],
      boundsMm: null,
      referenceBoundsMm: null,
      keyOverlays: [],
      diagnostics: [],
    };
  }

  interface RawCutoutEntry {
    poly: Poly2D;
    category: "switch" | "stabilizer";
    sourceKeyId: NodeId;
  }

  const rawCutouts: RawCutoutEntry[] = [];
  const unitBoundPolys: Poly2D[] = [];
  const unitCornerPoints: Point2D[] = [];
  const keyOverlays: PlateKeyOverlayInfo[] = [];

  for (const key of includedKeys) {
    const attrs = resolveKeyAttributes(doc, key.id);
    const geom = attrs.gridGeometry.effective;
    const pitchXMm = D(geom.pitchX);
    const pitchYMm = D(geom.pitchY);
    const widthU = D(key.width);
    const heightU = D(key.height);

    // Auto-orient is evaluated in unit space so non-square pitches (e.g. 18x17 Choc) don't falsely rotate 1U keys
    const autoOriented = !attrs.disableAutoOrient && heightU.gt(widthU);
    const effectiveWidthU = autoOriented ? heightU : widthU;
    const effectiveHeightU = autoOriented ? widthU : heightU;

    const switchRelRotDeg = D(attrs.switchRotation.value);
    const stabRelRotDeg = D(attrs.stabilizerRotation.value);
    const ctx: CutoutGeneratorContext = {
      widthU,
      heightU,
      effectiveWidthU,
      effectiveHeightU,
      autoOriented,
      switchRotationDeg: switchRelRotDeg,
      stabilizerRotationDeg: stabRelRotDeg,
      pitchXMm,
      pitchYMm,
      secondary: key.secondary,
      quirks: new Set(attrs.switchQuirks),
    };

    const keyWorldTransform = getKeyToWorldTransform(doc, key.id);
    const keyPlateTransform = composeTransforms(worldToPlateFrame, keyWorldTransform);
    const stemWorldMm = getKeyStemWorldMm(doc, key.id);
    const stemPlateMm = applyTransform(worldToPlateFrame, stemWorldMm);
    const keyPlateRotDeg = keyPlateTransform.angleDeg;

    // 1. Switch cutouts
    const switchStyleDef = getSwitchCutoutStyleDef(attrs.switchCutoutStyle.value);
    const localSwitchPolys = switchStyleDef.generator.generate(ctx);
    for (const poly of localSwitchPolys) {
      const placed = translatePoly(
        rotatePoly(poly, keyPlateRotDeg),
        stemPlateMm.x,
        stemPlateMm.y,
      );
      rawCutouts.push({ poly: placed, category: "switch", sourceKeyId: key.id });
    }

    // 2. Stabilizer cutouts (generators handle auto-orient & in-place stabilizerRotationDeg)
    const stabDef = getStabilizerDef(attrs.stabilizerType.value);
    const localStabPolys = stabDef.generator.generate(ctx);
    const stabTotalRotDeg = normalizeAngleDeg(keyPlateRotDeg.plus(stabRelRotDeg));
    for (const poly of localStabPolys) {
      const placed = translatePoly(
        rotatePoly(poly, keyPlateRotDeg),
        stemPlateMm.x,
        stemPlateMm.y,
      );
      rawCutouts.push({ poly: placed, category: "stabilizer", sourceKeyId: key.id });
    }

    // 3. Key overlay & unit bounds in plate frame
    const resolvedGeom = scene?.keys[key.id] ?? buildResolvedKeyGeometry(doc, key.id);
    const plateUnitContours = usedLocalOrientation
      ? resolvedGeom.unitContours.map((c) =>
          transformContour(c, plateFrameFloat, plateFrameRotRad),
        )
      : resolvedGeom.unitContours;
    const plateKeycapContours = usedLocalOrientation
      ? resolvedGeom.keycapContours.map((c) =>
          transformContour(c, plateFrameFloat, plateFrameRotRad),
        )
      : resolvedGeom.keycapContours;

    for (const uc of plateUnitContours) {
      const poly: Poly2D = uc.segments.map((s) => s.from);
      if (poly.length >= 3) {
        unitBoundPolys.push(poly);
        for (const pt of poly) {
          unitCornerPoints.push(pt);
        }
      }
    }

    // Effective stabilizer center & wire direction: 0° = south (+Y); autoOriented adds +90° CW
    const bae = detectBigAssEnterLayout(ctx);
    const isCustomBae =
      bae !== null &&
      (attrs.switchType.value === "Cherry MX" ||
        attrs.switchType.value === "NMB Hi-Tek 725");
    let stabilizerCenterMm: Point2D | undefined;
    if (isCustomBae && bae) {
      const localStabOffset =
        attrs.switchType.value === "NMB Hi-Tek 725"
          ? {
              x: bae.columnCenterOffsetU.x.times(pitchXMm).plus("-6.9255").toNumber(),
              y: bae.columnCenterOffsetU.y.times(pitchYMm).plus("8.382").toNumber(),
            }
          : {
              x: bae.bottomSwitchOffsetU.x.times(pitchXMm).toNumber(),
              y: bae.bottomSwitchOffsetU.y.times(pitchYMm).toNumber(),
            };
      const rotated = rotatePoly([localStabOffset], keyPlateRotDeg)[0]!;
      stabilizerCenterMm = {
        x: stemPlateMm.x.toNumber() + rotated.x,
        y: stemPlateMm.y.toNumber() + rotated.y,
      };
    }

    const wireSideOffsetDeg = WIRE_SIDE_ANGLE_DEG[stabDef.wireSide ?? "south"];
    const wireAngleDeg = normalizeAngleDeg(
      stabTotalRotDeg
        .plus(autoOriented && !isCustomBae ? D(90) : D(0))
        .plus(wireSideOffsetDeg),
    ).toNumber();

    keyOverlays.push({
      keyId: key.id,
      stemCenterMm: { x: stemPlateMm.x.toNumber(), y: stemPlateMm.y.toNumber() },
      rotationDeg: keyPlateRotDeg.toNumber(),
      hasStabilizer: localStabPolys.length > 0,
      stabilizerCenterMm,
      stabilizerWireAngleDeg: wireAngleDeg,
      keycapContours: plateKeycapContours,
      unitContours: plateUnitContours,
    });
  }

  // 4. Generate reference outer outline (sharp, un-kerfed, uncombined)
  const referenceAabb: Rect2D =
    unitCornerPoints.length > 0
      ? computePointsAabb(unitCornerPoints)
      : { minX: 0, minY: 0, maxX: 0, maxY: 0 };

  const padMm = Math.max(0, options.outlinePaddingMm || 0);
  let outlinePolys: Poly2D[] = [];
  if (options.outlineMode === "bounding-box") {
    outlinePolys = [
      [
        { x: referenceAabb.minX - padMm, y: referenceAabb.minY - padMm },
        { x: referenceAabb.maxX + padMm, y: referenceAabb.minY - padMm },
        { x: referenceAabb.maxX + padMm, y: referenceAabb.maxY + padMm },
        { x: referenceAabb.minX - padMm, y: referenceAabb.maxY + padMm },
      ],
    ];
  } else if (options.outlineMode === "tight") {
    outlinePolys = await buildTightOutlinePolygons(unitBoundPolys, padMm);
  }

  const outlines: ContourPath[] = outlinePolys.map(polygonToSharpContour);

  // 5. Boolean combine & half-kerf compensation on cutouts ONLY
  const halfKerfMm = Math.max(0, options.kerfMm || 0) * 0.5;
  const concaveFilletMm = Math.max(0, options.concaveFilletMm || 0);
  const convexFilletMm = Math.max(0, options.convexFilletMm || 0);

  let collapsedKerfCount = 0;
  let floatingIslandCount = 0;
  let clampedCornerCount = 0;
  const cutouts: PlateCutoutContour[] = [];

  if (options.combineCutouts) {
    const merged: HierarchicalCutoutPoly[] = await unionCutoutPolygons(
      rawCutouts.map((c) => c.poly),
    );
    const kerfed = await applyKerfToCutouts(merged, halfKerfMm, true);
    collapsedKerfCount = kerfed.collapsedCount;

    let idx = 0;
    for (const item of kerfed.items) {
      if (item.role === "island") floatingIslandCount += 1;
      const filleted = filletCutoutPolygon(item.poly, concaveFilletMm, convexFilletMm);
      clampedCornerCount += filleted.clampedCornerCount;
      if (filleted.contour.segments.length === 0) continue;

      const aabb = computeContourAabb(filleted.contour);
      cutouts.push({
        id: `combined_${idx}`,
        category: "combined",
        role: item.role,
        contour: filleted.contour,
        aabb,
        overhanging: false,
      });
      idx += 1;
    }
  } else {
    let idx = 0;
    for (const entry of rawCutouts) {
      const kerfed = await applyKerfToCutouts(
        [{ poly: entry.poly, role: "hole" }],
        halfKerfMm,
        false,
      );
      collapsedKerfCount += kerfed.collapsedCount;

      for (const item of kerfed.items) {
        const filleted = filletCutoutPolygon(item.poly, concaveFilletMm, convexFilletMm);
        clampedCornerCount += filleted.clampedCornerCount;
        if (filleted.contour.segments.length === 0) continue;

        const aabb = computeContourAabb(filleted.contour);
        cutouts.push({
          id: `${entry.category}_${idx}`,
          category: entry.category,
          role: item.role,
          contour: filleted.contour,
          aabb,
          sourceKeyId: entry.sourceKeyId,
          overhanging: false,
        });
        idx += 1;
      }
    }
  }

  // 6. Check for cutouts extending beyond the reference outline (non-blocking warning)
  let overhangingCount = 0;
  if (outlinePolys.length > 0) {
    const outlineAabb = mergeAabbs(outlines.map(computeContourAabb));
    for (const cutout of cutouts) {
      let outside = false;
      if (
        options.outlineMode === "bounding-box" &&
        outlineAabb
      ) {
        const eps = 1e-4;
        outside =
          cutout.aabb.minX < outlineAabb.minX - eps ||
          cutout.aabb.maxX > outlineAabb.maxX + eps ||
          cutout.aabb.minY < outlineAabb.minY - eps ||
          cutout.aabb.maxY > outlineAabb.maxY + eps;
      } else {
        const samplePts = getContourSamplePoints(cutout.contour);
        for (const pt of samplePts) {
          if (!(await isPointInsideAnyOutline(pt, outlinePolys))) {
            outside = true;
            break;
          }
        }
      }
      if (outside) {
        cutout.overhanging = true;
        overhangingCount += 1;
      }
    }
  }

  // 7. Assemble diagnostics & overall bounds
  const diagnostics: PlateDiagnostic[] = [];
  if (overhangingCount > 0) {
    diagnostics.push({
      code: "overhanging-cutouts",
      severity: "warning",
      count: overhangingCount,
      message: `${overhangingCount} cutout${overhangingCount === 1 ? "" : "s"} extend beyond the reference plate outline (preserved intact; increase padding or adjust in CAD).`,
    });
  }
  if (clampedCornerCount > 0) {
    diagnostics.push({
      code: "clamped-fillets",
      severity: "info",
      count: clampedCornerCount,
      message: `Fillet radius was automatically clamped on ${clampedCornerCount} corner${clampedCornerCount === 1 ? "" : "s"} to fit short cutout edges.`,
    });
  }
  if (collapsedKerfCount > 0) {
    diagnostics.push({
      code: "collapsed-kerf",
      severity: "warning",
      count: collapsedKerfCount,
      message: `Kerf offset collapsed ${collapsedKerfCount} cutout${collapsedKerfCount === 1 ? "" : "s"}. Reduce kerf value.`,
    });
  }
  if (floatingIslandCount > 0) {
    diagnostics.push({
      code: "floating-islands",
      severity: "warning",
      count: floatingIslandCount,
      message: `Combined cutouts enclose ${floatingIslandCount} disconnected floating island${floatingIslandCount === 1 ? "" : "s"} of plate material.`,
    });
  }

  const allBounds: Rect2D[] = [
    ...outlines.map(computeContourAabb),
    ...cutouts.map((c) => c.aabb),
  ];
  const boundsMm = mergeAabbs(allBounds);

  const paddedReferenceBounds: Rect2D = {
    minX: referenceAabb.minX - padMm,
    minY: referenceAabb.minY - padMm,
    maxX: referenceAabb.maxX + padMm,
    maxY: referenceAabb.maxY + padMm,
  };

  return {
    targetGroupId: validTargetGroupId,
    includedKeyCount: includedKeys.length,
    excludedKeyCount,
    usedLocalOrientation,
    targetGroupIsRotated,
    combineCutouts: options.combineCutouts,
    outlineMode: options.outlineMode,
    outlines,
    cutouts,
    boundsMm,
    referenceBoundsMm: paddedReferenceBounds,
    keyOverlays,
    diagnostics,
  };
}
