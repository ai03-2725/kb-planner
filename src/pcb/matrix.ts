import { D, degSinCos, normalizeAngleDeg, type PrecDecimalValue } from "../engine/decimal";
import {
  buildResolvedKeyGeometry,
  computePointsAabb,
  transformContour,
  type ResolvedScene,
} from "../engine/geometry";
import { cloneDocument } from "../engine/operations";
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
import { resolvePcbGenSettings } from "../model/defaults";
import { collectDescendantKeyIds, resolveKeyAttributes } from "../model/resolve";
import type {
  DiodeDirection,
  KeyboardDocument,
  KeyNode,
  NodeId,
  PcbGenSettings,
  PcbSwitchFootprintId,
} from "../model/schema";
import { detectBigAssEnterLayout } from "../plate/cutouts/bigAssEnter";
import {
  getChocV1HalfSpacingMm,
  getChocV2PcbHalfSpacingMm,
  getChocV2PlateVariantAHalfSpacingMm,
  getChocV2PlateVariantBHalfSpacingMm,
  getGateronLpHalfSpacingMm,
  getMxStabilizerHalfSpacingMm,
} from "../plate/cutouts/stabilizers";
import { rotatePoly } from "../plate/primitives";
import type { Point2D, Rect2D } from "../render/types";
import {
  DIODE_FOOTPRINT_CATALOG,
  getDefaultDiodePlacement,
  getPcbSwitchFootprintDef,
  PCB_STABILIZER_FOOTPRINT_MAP,
} from "./catalog";
import type {
  PcbDiagnostic,
  PcbKeyBoundOverlay,
  PcbMatrixPlan,
  PlacedDiode,
  PlacedStabilizer,
  PlacedSwitch,
} from "./types";

const POS_EPS_MM = 0.01;
const ANG_EPS_DEG = 0.01;
const MATRIX_TARGET_ORIGIN_MM = 22.225;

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

function normalizeDeg360(deg: number): number {
  let a = deg % 360;
  if (a < 0) a += 360;
  if (Math.abs(a - 360) < 1e-9 || Math.abs(a) < 1e-9) return 0;
  return a;
}

function anglesClose(aDeg: number, bDeg: number): boolean {
  const diff = Math.abs(normalizeDeg360(aDeg) - normalizeDeg360(bDeg));
  return Math.min(diff, 360 - diff) <= ANG_EPS_DEG;
}

function pointsClose(ax: number, ay: number, bx: number, by: number): boolean {
  return Math.hypot(ax - bx, ay - by) <= POS_EPS_MM;
}

function rotatePointCw(x: number, y: number, degCw: number): Point2D {
  const norm = normalizeAngleDeg(D(degCw));
  if (norm.isZero()) return { x, y };
  const { sin, cos } = degSinCos(norm);
  const c = cos.toNumber();
  const s = sin.toNumber();
  return {
    x: c * x - s * y,
    y: s * x + c * y,
  };
}

function getStabilizerHalfSpacingMm(
  stabType: keyof typeof PCB_STABILIZER_FOOTPRINT_MAP,
  spanU: PrecDecimalValue,
): PrecDecimalValue | null {
  switch (stabType) {
    case "mx-basic":
    case "mx-small":
    case "mx-spec":
      return getMxStabilizerHalfSpacingMm(spanU);
    case "choc-v1":
      return getChocV1HalfSpacingMm(spanU);
    case "choc-v2-pcb":
      return getChocV2PcbHalfSpacingMm(spanU);
    case "choc-v2-plate-a":
      return getChocV2PlateVariantAHalfSpacingMm(spanU);
    case "choc-v2-plate-b":
      return getChocV2PlateVariantBHalfSpacingMm(spanU);
    case "gateron-lp":
      return getGateronLpHalfSpacingMm(spanU);
    default:
      return null;
  }
}

interface RawSwitchPlacement {
  keyId: NodeId;
  xMm: number;
  yMm: number;
  rotationCwDeg: number;
  footprintId: PcbSwitchFootprintId;
  kicadFootprint: string;
  flipToBottom: boolean;
  isDummy: boolean;
  matrixRow?: number;
  matrixCol?: number;
}

interface RawStabPlacement {
  keyId: NodeId;
  xMm: number;
  yMm: number;
  rotationCwDeg: number;
  kicadFootprint: string;
  hasEdgeCuts: boolean;
}

/**
 * Builds the complete PCB placement, matrix connectivity, deduplication, and
 * diagnostics plan for a target group. Shares exact geometry/quirk/orientation
 * math with `src/plate/builder.ts`.
 */
export function buildPcbMatrixPlan(
  doc: KeyboardDocument,
  scene: ResolvedScene | null,
  targetGroupId: NodeId,
  settingsOverride?: Partial<PcbGenSettings>,
): PcbMatrixPlan {
  const settings = resolvePcbGenSettings(settingsOverride ?? doc.pcbGen);
  const targetNode = doc.nodes[targetGroupId];
  const validTargetGroupId: NodeId =
    targetNode && targetNode.type === "group" ? targetGroupId : doc.rootGroupId;

  const allKeyIds = collectDescendantKeyIds(doc, validTargetGroupId);
  const targetGroupWorld = getGroupToWorldTransform(doc, validTargetGroupId);
  const targetGroupIsRotated =
    validTargetGroupId !== doc.rootGroupId && !targetGroupWorld.angleDeg.isZero();
  const usedLocalOrientation = targetGroupIsRotated && settings.useLocalGroupOrientation;
  const worldToFrame: RigidTransform2D = usedLocalOrientation
    ? invertTransform(targetGroupWorld)
    : IDENTITY_TRANSFORM;

  const frameFloat = toFloatMatrix(worldToFrame);
  const frameRotRad = (worldToFrame.angleDeg.toNumber() * Math.PI) / 180;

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

  const rawSwitches: RawSwitchPlacement[] = [];
  const rawStabs: RawStabPlacement[] = [];
  const keyOverlays: PcbKeyBoundOverlay[] = [];
  const unitCornerPoints: Point2D[] = [];
  const usedFootprintSet = new Set<PcbSwitchFootprintId>();
  const diodeDirectionsSeen = new Set<DiodeDirection>();
  const unassignedKeyIds: NodeId[] = [];

  for (const key of includedKeys) {
    const attrs = resolveKeyAttributes(doc, key.id);
    const geom = attrs.gridGeometry.effective;
    const pitchXMm = D(geom.pitchX);
    const pitchYMm = D(geom.pitchY);
    const widthU = D(key.width);
    const heightU = D(key.height);
    const autoOriented = !attrs.disableAutoOrient && heightU.gt(widthU);
    const effectiveWidthU = autoOriented ? heightU : widthU;
    const switchRelRotDeg = D(attrs.switchRotation.value);
    const stabRelRotDeg = D(attrs.stabilizerRotation.value);
    const quirks = new Set(attrs.switchQuirks);

    diodeDirectionsSeen.add(attrs.diodeDirection.value);
    const fpId = attrs.pcbFootprintType.value;
    const fpDef = getPcbSwitchFootprintDef(fpId);
    usedFootprintSet.add(fpId);

    const hasValidMatrix =
      key.matrixRow !== undefined &&
      key.matrixCol !== undefined &&
      Number.isInteger(key.matrixRow) &&
      Number.isInteger(key.matrixCol);
    if (!hasValidMatrix) {
      unassignedKeyIds.push(key.id);
    }

    const keyWorldTransform = getKeyToWorldTransform(doc, key.id);
    const keyFrameTransform = composeTransforms(worldToFrame, keyWorldTransform);
    const stemWorldMm = getKeyStemWorldMm(doc, key.id);
    const stemFrameMm = applyTransform(worldToFrame, stemWorldMm);
    const keyFrameRotDeg = keyFrameTransform.angleDeg;

    const placeLocalPoint = (lx: number, ly: number): Point2D => {
      const r = rotatePoly([{ x: lx, y: ly }], keyFrameRotDeg)[0]!;
      return {
        x: stemFrameMm.x.toNumber() + r.x,
        y: stemFrameMm.y.toNumber() + r.y,
      };
    };

    const bae = detectBigAssEnterLayout({
      widthU,
      heightU,
      secondary: key.secondary,
    });

    // 1. Switch placement(s) — exact plate parity
    if (bae && attrs.switchType.value === "Cherry MX") {
      // Bottom 2.25U switch is the electrically wired switch; top 1.5U pipe switch is mechanical dummy
      const swRotCw = normalizeAngleDeg(keyFrameRotDeg.plus(switchRelRotDeg)).toNumber();
      const botPos = placeLocalPoint(
        bae.bottomSwitchOffsetU.x.times(pitchXMm).toNumber(),
        bae.bottomSwitchOffsetU.y.times(pitchYMm).toNumber(),
      );
      rawSwitches.push({
        keyId: key.id,
        xMm: botPos.x,
        yMm: botPos.y,
        rotationCwDeg: swRotCw,
        footprintId: fpId,
        kicadFootprint: fpDef.kicadFootprint,
        flipToBottom: fpDef.flipToBottom,
        isDummy: false,
        matrixRow: key.matrixRow,
        matrixCol: key.matrixCol,
      });

      const topPos = placeLocalPoint(
        bae.topSwitchOffsetU.x.times(pitchXMm).toNumber(),
        bae.topSwitchOffsetU.y.times(pitchYMm).toNumber(),
      );
      rawSwitches.push({
        keyId: key.id,
        xMm: topPos.x,
        yMm: topPos.y,
        rotationCwDeg: swRotCw,
        footprintId: fpId,
        kicadFootprint: fpDef.kicadFootprint,
        flipToBottom: fpDef.flipToBottom,
        isDummy: true,
      });
    } else if (bae && attrs.switchType.value === "NMB Hi-Tek 725") {
      const swRotCw = normalizeAngleDeg(
        keyFrameRotDeg.minus(90).plus(switchRelRotDeg),
      ).toNumber();
      const pos = placeLocalPoint(
        bae.columnCenterOffsetU.x.times(pitchXMm).plus("-4.5125").toNumber(),
        bae.columnCenterOffsetU.y.times(pitchYMm).plus("-0.25").toNumber(),
      );
      rawSwitches.push({
        keyId: key.id,
        xMm: pos.x,
        yMm: pos.y,
        rotationCwDeg: swRotCw,
        footprintId: fpId,
        kicadFootprint: fpDef.kicadFootprint,
        flipToBottom: fpDef.flipToBottom,
        isDummy: false,
        matrixRow: key.matrixRow,
        matrixCol: key.matrixCol,
      });
    } else {
      const baseAutoRot = autoOriented ? D(90) : D(0);
      const swRotCw = normalizeAngleDeg(
        keyFrameRotDeg.plus(baseAutoRot).plus(switchRelRotDeg),
      ).toNumber();

      // Off-center 6U spacebar: shift switch stem +9.525 mm along local +X (before auto-orient)
      let localX = 0;
      let localY = 0;
      if (
        attrs.switchType.value === "Cherry MX" &&
        quirks.has("mx-6u-offcenter") &&
        effectiveWidthU.gte(6) &&
        effectiveWidthU.lt("6.25")
      ) {
        const shifted = autoOriented ? { x: 0, y: 9.525 } : { x: 9.525, y: 0 };
        localX = shifted.x;
        localY = shifted.y;
      }

      const pos = placeLocalPoint(localX, localY);
      rawSwitches.push({
        keyId: key.id,
        xMm: pos.x,
        yMm: pos.y,
        rotationCwDeg: swRotCw,
        footprintId: fpId,
        kicadFootprint: fpDef.kicadFootprint,
        flipToBottom: fpDef.flipToBottom,
        isDummy: false,
        matrixRow: key.matrixRow,
        matrixCol: key.matrixCol,
      });
    }

    // 2. Stabilizer halves placement — exact plate parity (Y = 0 relative to stem)
    const stabType = attrs.stabilizerType.value;
    const stabFpInfo = PCB_STABILIZER_FOOTPRINT_MAP[stabType];
    if (stabFpInfo) {
      const isMxBae = bae !== null && attrs.switchType.value === "Cherry MX";
      const spanU = isMxBae ? bae.bottomWidthU : effectiveWidthU;
      const halfSpacing = getStabilizerHalfSpacingMm(stabType, spanU);
      if (halfSpacing) {
        const s = halfSpacing.toNumber();
        const stabLocalRotDeg = normalizeAngleDeg(
          (autoOriented && !isMxBae ? D(90) : D(0)).plus(stabRelRotDeg),
        );
        const stabTotalRotCw = normalizeAngleDeg(keyFrameRotDeg.plus(stabLocalRotDeg)).toNumber();

        const centerOffsetX = isMxBae
          ? bae.bottomSwitchOffsetU.x.times(pitchXMm).toNumber()
          : 0;
        const centerOffsetY = isMxBae
          ? bae.bottomSwitchOffsetU.y.times(pitchYMm).toNumber()
          : 0;

        for (const sign of [-1, 1] as const) {
          const localHalf = rotatePointCw(sign * s, 0, stabLocalRotDeg.toNumber());
          const pos = placeLocalPoint(centerOffsetX + localHalf.x, centerOffsetY + localHalf.y);
          rawStabs.push({
            keyId: key.id,
            xMm: pos.x,
            yMm: pos.y,
            rotationCwDeg: stabTotalRotCw,
            kicadFootprint: stabFpInfo.kicadFootprint,
            hasEdgeCuts: stabFpInfo.hasEdgeCuts,
          });
        }
      }
    }

    // 3. Key unit & keycap bounds overlays
    const resolvedGeom = scene?.keys[key.id] ?? buildResolvedKeyGeometry(doc, key.id);
    const frameUnitContours = usedLocalOrientation
      ? resolvedGeom.unitContours.map((c) => transformContour(c, frameFloat, frameRotRad))
      : resolvedGeom.unitContours;
    const frameKeycapContours = usedLocalOrientation
      ? resolvedGeom.keycapContours.map((c) => transformContour(c, frameFloat, frameRotRad))
      : resolvedGeom.keycapContours;

    const unitPolygons: Point2D[][] = [];
    for (const uc of frameUnitContours) {
      const poly = uc.segments.map((seg) => ({ x: seg.from.x, y: seg.from.y }));
      if (poly.length >= 3) {
        unitPolygons.push(poly);
        for (const pt of poly) unitCornerPoints.push(pt);
      }
    }

    keyOverlays.push({
      keyId: key.id,
      stemCenterMm: { x: stemFrameMm.x.toNumber(), y: stemFrameMm.y.toNumber() },
      rotationCwDeg: keyFrameRotDeg.toNumber(),
      unitPolygons,
      unitContours: frameUnitContours,
      keycapContours: frameKeycapContours,
      matrixRow: key.matrixRow,
      matrixCol: key.matrixCol,
      footprintId: fpId,
      diodeDirection: attrs.diodeDirection.value,
    });
  }

  // 4. Diagnostics & Deduplication
  const diagnostics: PcbDiagnostic[] = [];

  if (unassignedKeyIds.length > 0) {
    diagnostics.push({
      code: "unassigned-matrix",
      severity: "error",
      message: `${unassignedKeyIds.length} key${unassignedKeyIds.length === 1 ? "" : "s"} missing a matrix row or column assignment.`,
      keyIds: unassignedKeyIds,
    });
  }

  const effectiveDiodeDirection: DiodeDirection =
    diodeDirectionsSeen.size === 1 ? [...diodeDirectionsSeen][0]! : "col2row";
  if (diodeDirectionsSeen.size > 1) {
    diagnostics.push({
      code: "mixed-diode-direction",
      severity: "error",
      message:
        "Target group contains keys with conflicting diode directions (both COL2ROW and ROW2COL). Set a single diode direction for the target group before exporting.",
      keyIds: includedKeys.map((k) => k.id),
    });
  }

  // Detect coincident switch conflicts & optionally deduplicate
  const switches: PlacedSwitch[] = [];
  const coincidentMatrixConflicts = new Set<string>();
  const coincidentFootprintConflicts = new Set<string>();

  for (const raw of rawSwitches) {
    const existing = switches.find(
      (sw) =>
        pointsClose(sw.xMm, sw.yMm, raw.xMm, raw.yMm) &&
        anglesClose(sw.rotationCwDeg, raw.rotationCwDeg),
    );

    if (existing && !raw.isDummy && !existing.isDummy) {
      const sameMatrix =
        existing.matrixRow !== undefined &&
        existing.matrixCol !== undefined &&
        raw.matrixRow === existing.matrixRow &&
        raw.matrixCol === existing.matrixCol;
      const bothAssigned =
        existing.matrixRow !== undefined &&
        existing.matrixCol !== undefined &&
        raw.matrixRow !== undefined &&
        raw.matrixCol !== undefined;

      if (bothAssigned && !sameMatrix) {
        const pairKey = [existing.sourceKeyIds[0]!, raw.keyId].sort().join("|");
        if (!coincidentMatrixConflicts.has(pairKey)) {
          coincidentMatrixConflicts.add(pairKey);
          diagnostics.push({
            code: "coincident-different-matrix",
            severity: "error",
            message: `Keys at identical position (${raw.xMm.toFixed(2)}, ${raw.yMm.toFixed(2)} mm) have conflicting matrix coordinates (R${existing.matrixRow}C${existing.matrixCol} vs R${raw.matrixRow}C${raw.matrixCol}).`,
            keyIds: [existing.sourceKeyIds[0]!, raw.keyId],
          });
        }
      } else if (settings.deduplicateSwitches) {
        if (existing.footprintId !== raw.footprintId) {
          const pairKey = [existing.sourceKeyIds[0]!, raw.keyId].sort().join("|");
          if (!coincidentFootprintConflicts.has(pairKey)) {
            coincidentFootprintConflicts.add(pairKey);
            diagnostics.push({
              code: "coincident-incompatible-footprint",
              severity: "error",
              message: `Coincident keys at (${raw.xMm.toFixed(2)}, ${raw.yMm.toFixed(2)} mm) use incompatible PCB footprints (${existing.kicadFootprint} vs ${raw.kicadFootprint}).`,
              keyIds: [existing.sourceKeyIds[0]!, raw.keyId],
            });
          }
        } else {
          // Safe deduplication
          existing.sourceKeyIds.push(raw.keyId);
          continue;
        }
      }
    } else if (existing && raw.isDummy && existing.isDummy && settings.deduplicateSwitches) {
      existing.sourceKeyIds.push(raw.keyId);
      continue;
    }

    switches.push({
      ref: "",
      sourceKeyIds: [raw.keyId],
      xMm: raw.xMm,
      yMm: raw.yMm,
      rotationCwDeg: raw.rotationCwDeg,
      footprintId: raw.footprintId,
      kicadFootprint: raw.kicadFootprint,
      flipToBottom: raw.flipToBottom,
      isDummy: raw.isDummy,
      matrixRow: raw.matrixRow,
      matrixCol: raw.matrixCol,
      diodeRef: null,
    });
  }

  // Deterministic sort & sequential switch numbering (SW1, SW2, ...)
  switches.sort((a, b) => {
    if (a.isDummy !== b.isDummy) return a.isDummy ? 1 : -1;
    const ra = a.matrixRow ?? Number.MAX_SAFE_INTEGER;
    const rb = b.matrixRow ?? Number.MAX_SAFE_INTEGER;
    if (ra !== rb) return ra - rb;
    const ca = a.matrixCol ?? Number.MAX_SAFE_INTEGER;
    const cb = b.matrixCol ?? Number.MAX_SAFE_INTEGER;
    if (ca !== cb) return ca - cb;
    if (Math.abs(a.yMm - b.yMm) > 0.01) return a.yMm - b.yMm;
    return a.xMm - b.xMm;
  });
  switches.forEach((sw, idx) => {
    sw.ref = `SW${idx + 1}`;
  });

  // Group wired switches by (row, col) -> one shared diode per unique coordinate
  const coordMap = new Map<string, PlacedSwitch[]>();
  const rowSet = new Set<number>();
  const colSet = new Set<number>();

  for (const sw of switches) {
    if (sw.isDummy || sw.matrixRow === undefined || sw.matrixCol === undefined) continue;
    rowSet.add(sw.matrixRow);
    colSet.add(sw.matrixCol);
    const k = `${sw.matrixRow}:${sw.matrixCol}`;
    const list = coordMap.get(k);
    if (list) list.push(sw);
    else coordMap.set(k, [sw]);
  }

  const rows = [...rowSet].sort((a, b) => a - b);
  const cols = [...colSet].sort((a, b) => a - b);

  const diodeFpDef = DIODE_FOOTPRINT_CATALOG[settings.diodeFootprint];
  const diodes: PlacedDiode[] = [];
  const sharedCoordGroups: Array<{ row: number; col: number; keyIds: NodeId[] }> = [];

  const sortedCoordEntries = [...coordMap.values()].sort((a, b) => {
    const sa = a[0]!;
    const sb = b[0]!;
    if (sa.matrixRow! !== sb.matrixRow!) return sa.matrixRow! - sb.matrixRow!;
    return sa.matrixCol! - sb.matrixCol!;
  });

  sortedCoordEntries.forEach((swGroup, idx) => {
    const owner = swGroup[0]!;
    const diodeRef = `D${idx + 1}`;
    for (const sw of swGroup) {
      sw.diodeRef = diodeRef;
    }

    const overrideSpec = settings.diodePlacements?.[owner.footprintId];
    const spec =
      overrideSpec ?? getDefaultDiodePlacement(owner.footprintId, settings.diodeFootprint);

    const relOffset = rotatePointCw(
      D(spec.offsetXMm).toNumber(),
      D(spec.offsetYMm).toNumber(),
      owner.rotationCwDeg,
    );
    const kicadRotDeg = normalizeAngleDeg(
      D(spec.rotationDeg).minus(D(owner.rotationCwDeg)),
    ).toNumber();

    diodes.push({
      ref: diodeRef,
      matrixRow: owner.matrixRow!,
      matrixCol: owner.matrixCol!,
      ownerSwitchRef: owner.ref,
      ownerKeyId: owner.sourceKeyIds[0]!,
      footprintId: settings.diodeFootprint,
      kicadFullId: diodeFpDef.kicadFullId,
      xMm: owner.xMm + relOffset.x,
      yMm: owner.yMm + relOffset.y,
      kicadRotationDeg: kicadRotDeg,
      side: spec.side,
      spec,
    });

    // Multi-layout shared matrix coordinate (multiple distinct physical switch positions)
    if (swGroup.length > 1) {
      const keyIds = swGroup.flatMap((s) => s.sourceKeyIds);
      sharedCoordGroups.push({
        row: owner.matrixRow!,
        col: owner.matrixCol!,
        keyIds,
      });
      diagnostics.push({
        code: "shared-matrix-coord",
        severity: "warning",
        message: `${swGroup.length} switches share matrix coordinate R${owner.matrixRow}C${owner.matrixCol} (wired in parallel to ${diodeRef}).`,
        keyIds,
        matrixCoord: { row: owner.matrixRow!, col: owner.matrixCol! },
      });
    }
  });

  // Deduplicate stabilizer halves
  const stabilizers: PlacedStabilizer[] = [];
  for (const raw of rawStabs) {
    if (settings.deduplicateStabilizers) {
      const existing = stabilizers.find(
        (st) =>
          st.kicadFootprint === raw.kicadFootprint &&
          pointsClose(st.xMm, st.yMm, raw.xMm, raw.yMm) &&
          anglesClose(st.rotationCwDeg, raw.rotationCwDeg),
      );
      if (existing) {
        existing.sourceKeyIds.push(raw.keyId);
        continue;
      }
    }
    stabilizers.push({
      ref: "",
      sourceKeyIds: [raw.keyId],
      kicadFootprint: raw.kicadFootprint,
      hasEdgeCuts: raw.hasEdgeCuts,
      xMm: raw.xMm,
      yMm: raw.yMm,
      rotationCwDeg: raw.rotationCwDeg,
    });
  }

  stabilizers.sort((a, b) => {
    if (Math.abs(a.yMm - b.yMm) > 0.01) return a.yMm - b.yMm;
    return a.xMm - b.xMm;
  });
  stabilizers.forEach((st, idx) => {
    st.ref = `H${idx + 1}`;
  });

  // Warn if two distinct Edge.Cuts clearance stabilizer halves overlap (< 6 mm center-to-center)
  const edgeCutsStabs = stabilizers.filter((s) => s.hasEdgeCuts);
  const overlappingEdgeCutKeyIds = new Set<NodeId>();
  for (let i = 0; i < edgeCutsStabs.length; i += 1) {
    for (let j = i + 1; j < edgeCutsStabs.length; j += 1) {
      const a = edgeCutsStabs[i]!;
      const b = edgeCutsStabs[j]!;
      if (Math.hypot(a.xMm - b.xMm, a.yMm - b.yMm) < 6.0) {
        for (const kid of [...a.sourceKeyIds, ...b.sourceKeyIds]) {
          overlappingEdgeCutKeyIds.add(kid);
        }
      }
    }
  }
  if (overlappingEdgeCutKeyIds.size > 0) {
    diagnostics.push({
      code: "overlapping-edge-cuts-stabs",
      severity: "warning",
      message:
        "Low-profile stabilizer footprints with Edge.Cuts slots overlap; inspect milled cutouts in KiCad before fabrication.",
      keyIds: [...overlappingEdgeCutKeyIds],
    });
  }

  const matrixBoundsMm: Rect2D | null =
    unitCornerPoints.length > 0 ? computePointsAabb(unitCornerPoints) : null;

  const boardOffsetMm: Point2D = matrixBoundsMm
    ? {
        x: MATRIX_TARGET_ORIGIN_MM - matrixBoundsMm.minX,
        y: MATRIX_TARGET_ORIGIN_MM - matrixBoundsMm.minY,
      }
    : { x: MATRIX_TARGET_ORIGIN_MM, y: MATRIX_TARGET_ORIGIN_MM };

  const hasBlockingErrors = diagnostics.some((d) => d.severity === "error");

  return {
    targetGroupId: validTargetGroupId,
    includedKeyCount: includedKeys.length,
    excludedKeyCount,
    usedLocalOrientation,
    targetGroupIsRotated,
    diodeDirection: effectiveDiodeDirection,
    boardOffsetMm,
    matrixBoundsMm,
    usedSwitchFootprints: [...usedFootprintSet],
    switches,
    diodes,
    stabilizers,
    keyOverlays,
    rows,
    cols,
    sharedCoordGroups,
    diagnostics,
    hasBlockingErrors,
    settings,
  };
}

export interface AutoAssignOptions {
  /** Maximum vertical distance (mm) from a row's running mean Y to join that row. Default: `0.45 * medianPitchY` (~8.57 mm). */
  rowToleranceMm?: number;
  /** Whether to unrotate rotated target subgroups before clustering rows/cols. Default: `true`. */
  useLocalGroupOrientation?: boolean;
}

/**
 * Automatically assigns `matrixRow` and `matrixCol` to all non-ignored keys
 * under `targetGroupId` by clustering stem Y into rows and sorting left-to-right.
 */
export function autoAssignMatrix(
  doc: KeyboardDocument,
  targetGroupId: NodeId,
  options: AutoAssignOptions = {},
): { doc: KeyboardDocument; assignedCount: number; rowCount: number; colCount: number } {
  const targetNode = doc.nodes[targetGroupId];
  const validTargetId: NodeId =
    targetNode && targetNode.type === "group" ? targetGroupId : doc.rootGroupId;

  const useLocal = options.useLocalGroupOrientation ?? true;
  const groupWorld = getGroupToWorldTransform(doc, validTargetId);
  const worldToFrame: RigidTransform2D =
    useLocal && validTargetId !== doc.rootGroupId && !groupWorld.angleDeg.isZero()
      ? invertTransform(groupWorld)
      : IDENTITY_TRANSFORM;

  const items: Array<{ keyId: NodeId; x: number; y: number; pitchY: number }> = [];
  for (const keyId of collectDescendantKeyIds(doc, validTargetId)) {
    const node = doc.nodes[keyId];
    if (!node || node.type !== "key") continue;
    const attrs = resolveKeyAttributes(doc, keyId);
    if (attrs.effectiveIgnoreForManufacturing) continue;
    const stem = applyTransform(worldToFrame, getKeyStemWorldMm(doc, keyId));
    items.push({
      keyId,
      x: stem.x.toNumber(),
      y: stem.y.toNumber(),
      pitchY: D(attrs.gridGeometry.effective.pitchY).toNumber(),
    });
  }

  if (items.length === 0) {
    return { doc, assignedCount: 0, rowCount: 0, colCount: 0 };
  }

  // Compute default row clustering tolerance from median pitchY
  const pitches = items.map((i) => i.pitchY).sort((a, b) => a - b);
  const medianPitchY = pitches[Math.floor(pitches.length / 2)] ?? 19.05;
  const rowTol = options.rowToleranceMm ?? medianPitchY * 0.45;

  items.sort((a, b) => a.y - b.y || a.x - b.x);

  const rowClusters: Array<{ meanY: number; members: typeof items }> = [];
  for (const item of items) {
    const last = rowClusters[rowClusters.length - 1];
    if (last && Math.abs(item.y - last.meanY) <= rowTol) {
      last.members.push(item);
      last.meanY =
        last.members.reduce((sum, m) => sum + m.y, 0) / last.members.length;
    } else {
      rowClusters.push({ meanY: item.y, members: [item] });
    }
  }

  const next = cloneDocument(doc);
  let maxCols = 0;

  rowClusters.forEach((cluster, rowIdx) => {
    cluster.members.sort((a, b) => a.x - b.x || a.y - b.y);
    if (cluster.members.length > maxCols) maxCols = cluster.members.length;
    cluster.members.forEach((member, colIdx) => {
      const k = next.nodes[member.keyId];
      if (k && k.type === "key") {
        k.matrixRow = rowIdx;
        k.matrixCol = colIdx;
      }
    });
  });

  return {
    doc: next,
    assignedCount: items.length,
    rowCount: rowClusters.length,
    colCount: maxCols,
  };
}

/**
 * Clears `matrixRow` and `matrixCol` on all keys inside `targetGroupId`.
 */
export function clearGroupMatrix(
  doc: KeyboardDocument,
  targetGroupId: NodeId,
): KeyboardDocument {
  const next = cloneDocument(doc);
  for (const keyId of collectDescendantKeyIds(next, targetGroupId)) {
    const node = next.nodes[keyId];
    if (node && node.type === "key") {
      delete node.matrixRow;
      delete node.matrixCol;
    }
  }
  return next;
}
