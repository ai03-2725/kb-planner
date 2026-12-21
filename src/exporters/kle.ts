import {
  D,
  degSinCos,
  normalizeAngleDeg,
  ONE,
  toDecimalStr,
  ZERO,
  type PrecDecimalValue,
} from "../engine/decimal";
import { applyTransform, getGroupToWorldTransform, getKeyToWorldTransform } from "../engine/transforms";
import {
  collectDescendantKeyIds,
  getGroupChain,
  resolveGridGeometry,
  resolveKeyAttributes,
  type ResolvedKeyAttributes,
} from "../model/resolve";
import {
  ALL_LEGEND_POSITIONS,
  type GroupNode,
  type KeyboardDocument,
  type KeyNode,
  type NodeId,
} from "../model/schema";

export type KleScaleMode = "root-pitch" | "standard-19.05";
export type KleIgnoredManufacturingMode = "decal" | "exclude";

export interface KleExportOptions {
  /**
   * "root-pitch": scale physical mm by the root group's pitchX (arbitrary KLE unit).
   * "standard-19.05": scale physical mm by 19.05 mm per KLE unit.
   */
  scaleMode: KleScaleMode;
  /**
   * When true, translates the entire exported layout if any key unit bounds
   * extend into negative X or Y coordinates so all geometry sits in >= 0.
   */
  shiftToPositive: boolean;
  /**
   * How to export keys marked `ignoreForManufacturing` (directly or via an ancestor group):
   * - "decal": emit as KLE decal keys (`d: true`)
   * - "exclude": omit from the exported KLE layout
   */
  ignoredManufacturingMode: KleIgnoredManufacturingMode;
}

export interface KleExportStats {
  keyCount: number;
  excludedKeyCount: number;
  decalCount: number;
  rotatedClusterCount: number;
  mmPerUnit: string;
  rootPitchX: string;
  rootPitchY: string;
  rootPitchNonSquare: boolean;
  shiftedByX: string;
  shiftedByY: string;
}

export interface KleExportResult {
  /** KLE serialized top-level array ([meta?, row1, row2, ...]). */
  data: unknown[];
  /** Strict RFC 8259 JSON string suitable for downloading as `.kle.json`. */
  json: string;
  /** Bracketless row lines suitable for KLE's "Raw data" tab and plate generators. */
  rawData: string;
  stats: KleExportStats;
}

export const DEFAULT_KLE_EXPORT_OPTIONS: KleExportOptions = {
  scaleMode: "root-pitch",
  shiftToPositive: true,
  ignoredManufacturingMode: "decal",
};

const STANDARD_KLE_MM_PER_UNIT = D("19.05");
const KLE_DECIMALS = 6;
const ZERO_SNAP_EPS = D("1e-9");
const ROW_Y_EPS = D("1e-6");

/**
 * KLE label-index reordering table for `a = 0` (the only alignment mode where
 * all 12 legend slots are bijectively addressable).
 * Maps serialized index 0..11 -> canonical `ALL_LEGEND_POSITIONS` index 0..11.
 */
const KLE_LABEL_MAP_A0: readonly number[] = [0, 6, 2, 8, 9, 11, 3, 5, 1, 4, 7, 10];

interface KlePropObject {
  r?: number;
  rx?: number;
  ry?: number;
  a?: number;
  f?: number;
  fa?: (number | null)[];
  c?: string;
  t?: string;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  x2?: number;
  y2?: number;
  w2?: number;
  h2?: number;
  n?: boolean;
  l?: boolean;
  d?: boolean;
  g?: boolean;
}

interface PreparedKey {
  key: KeyNode;
  attrs: ResolvedKeyAttributes;
  isDecal: boolean;
  isGhost: boolean;
  isHoming: boolean;
  worldAngleDeg: PrecDecimalValue;
  worldAngleNum: number;
  topLeftWorldU: { x: PrecDecimalValue; y: PrecDecimalValue };
  wU: PrecDecimalValue;
  hU: PrecDecimalValue;
  secondary?: {
    stepped: boolean;
    w2U: PrecDecimalValue;
    h2U: PrecDecimalValue;
    x2U: PrecDecimalValue;
    y2U: PrecDecimalValue;
  };
  /**
   * If this key has zero local rotation inside a rotated ancestor group, records
   * that group's ID and exact world rotation origin (in unshifted KLE U) so keys
   * from the same rotated group stay together in a single clean KLE cluster.
   */
  sourceRotatedGroupId: NodeId | null;
  sourceGroupPivotWorldU: { x: PrecDecimalValue; y: PrecDecimalValue } | null;
}

interface ClusterItem {
  prepared: PreparedKey;
  relX: PrecDecimalValue;
  relY: PrecDecimalValue;
}

interface KleCluster {
  isRotated: boolean;
  rNum: number;
  rxNum: number;
  ryNum: number;
  items: ClusterItem[];
}

function toKleNumber(val: PrecDecimalValue): number {
  const rounded = val.toDecimalPlaces(KLE_DECIMALS);
  if (rounded.isZero()) return 0;
  const num = Number(rounded.toString());
  return Object.is(num, -0) ? 0 : num;
}

function normalizeHexColor(hex: string): string {
  return hex.trim().toLowerCase();
}

function encodeKleLegendText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r?\n/g, "<br>");
}

/**
 * Inverse of `kleSizeToMm` (`2.05 + kleSize * 0.45`), clamped to KLE's 1..9 integer scale.
 */
function mmToKleFontSize(mmStr: string): number {
  const mm = Number(mmStr);
  if (!Number.isFinite(mm)) return 3;
  const raw = Math.round((mm - 2.05) / 0.45);
  return Math.max(1, Math.min(9, raw));
}

function findSourceRotatedGroupPivot(
  doc: KeyboardDocument,
  key: KeyNode,
  mmPerUnit: PrecDecimalValue,
): { groupId: NodeId; pivotWorldU: { x: PrecDecimalValue; y: PrecDecimalValue } } | null {
  // Only associate with a group's pivot when the key itself has no local rotation
  // (so its world orientation matches its parent group's world orientation).
  if (!normalizeAngleDeg(D(key.rotation)).isZero()) {
    return null;
  }

  const parentToWorld = getGroupToWorldTransform(doc, key.parentId);
  if (normalizeAngleDeg(parentToWorld.angleDeg).isZero()) {
    return null;
  }

  // Find the nearest ancestor group that contributes a non-zero rotationAngle.
  const chain: GroupNode[] = getGroupChain(doc, key.parentId);
  const rotatedGroup = chain.find(
    (g) => g.parentId !== null && !normalizeAngleDeg(D(g.rotationAngle)).isZero(),
  );
  if (!rotatedGroup) return null;

  const grpGeom = resolveGridGeometry(doc, rotatedGroup.id).effective;
  const grpToWorld = getGroupToWorldTransform(doc, rotatedGroup.id);
  const rotOriginLocalMm = {
    x: D(rotatedGroup.rotationOriginX).times(D(grpGeom.pitchX)),
    y: D(rotatedGroup.rotationOriginY).times(D(grpGeom.pitchY)),
  };
  const pivotWorldMm = applyTransform(grpToWorld, rotOriginLocalMm);
  return {
    groupId: rotatedGroup.id,
    pivotWorldU: {
      x: pivotWorldMm.x.div(mmPerUnit),
      y: pivotWorldMm.y.div(mmPerUnit),
    },
  };
}

function buildLegendPayload(attrs: ResolvedKeyAttributes): {
  labelString: string;
  desiredT: string;
  baseFontSize: number;
  uniformFontSize: number | null;
  faArray: (number | null)[] | null;
} {
  // Build serialized legend text array in `a = 0` order
  const serializedLabels: string[] = new Array(12).fill("");
  const activeCanonicalIndices: number[] = [];

  for (let sIdx = 0; sIdx < 12; sIdx += 1) {
    const cIdx = KLE_LABEL_MAP_A0[sIdx]!;
    const pos = ALL_LEGEND_POSITIONS[cIdx]!;
    const rawText = attrs.legends[pos].text;
    if (rawText) {
      serializedLabels[sIdx] = encodeKleLegendText(rawText);
      activeCanonicalIndices.push(cIdx);
    }
  }

  // Trim trailing empty slots
  let lastLabelIdx = serializedLabels.length - 1;
  while (lastLabelIdx >= 0 && serializedLabels[lastLabelIdx] === "") {
    lastLabelIdx -= 1;
  }
  const labelString =
    lastLabelIdx >= 0 ? serializedLabels.slice(0, lastLabelIdx + 1).join("\n") : "";

  const baseColor = normalizeHexColor(attrs.defaultLegendColor.value);
  const baseFontSize = mmToKleFontSize(attrs.defaultLegendFontSize.value);

  // Legend colors (`t`)
  const activeColors = new Set<string>();
  for (const cIdx of activeCanonicalIndices) {
    const pos = ALL_LEGEND_POSITIONS[cIdx]!;
    activeColors.add(normalizeHexColor(attrs.legends[pos].color.value));
  }

  let desiredT: string;
  if (activeColors.size === 0) {
    desiredT = baseColor;
  } else if (activeColors.size === 1) {
    desiredT = [...activeColors][0]!;
  } else {
    // Multi-color key: emit every active slot's color explicitly in `a = 0` order,
    // ensuring slot 0 is populated so KLE's default text color is well-defined.
    const serializedColors: string[] = new Array(12).fill("");
    for (let sIdx = 0; sIdx < 12; sIdx += 1) {
      const cIdx = KLE_LABEL_MAP_A0[sIdx]!;
      const pos = ALL_LEGEND_POSITIONS[cIdx]!;
      if (attrs.legends[pos].text) {
        serializedColors[sIdx] = normalizeHexColor(attrs.legends[pos].color.value);
      }
    }
    if (!serializedColors[0]) {
      serializedColors[0] = baseColor;
    }
    let lastColorIdx = serializedColors.length - 1;
    while (lastColorIdx >= 0 && serializedColors[lastColorIdx] === "") {
      lastColorIdx -= 1;
    }
    desiredT = serializedColors.slice(0, lastColorIdx + 1).join("\n");
  }

  // Legend font sizes (`f` / `fa`)
  const activeSizes = new Set<number>();
  for (const cIdx of activeCanonicalIndices) {
    const pos = ALL_LEGEND_POSITIONS[cIdx]!;
    activeSizes.add(mmToKleFontSize(attrs.legends[pos].fontSize.value));
  }

  let uniformFontSize: number | null = null;
  let faArray: (number | null)[] | null = null;

  if (activeSizes.size === 0) {
    uniformFontSize = baseFontSize;
  } else if (activeSizes.size === 1) {
    uniformFontSize = [...activeSizes][0]!;
  } else {
    const rawFa: (number | null)[] = new Array(12).fill(null);
    for (let sIdx = 0; sIdx < 12; sIdx += 1) {
      const cIdx = KLE_LABEL_MAP_A0[sIdx]!;
      const pos = ALL_LEGEND_POSITIONS[cIdx]!;
      if (attrs.legends[pos].text) {
        const size = mmToKleFontSize(attrs.legends[pos].fontSize.value);
        if (size !== baseFontSize) {
          rawFa[sIdx] = size;
        }
      }
    }
    let lastFaIdx = rawFa.length - 1;
    while (lastFaIdx >= 0 && rawFa[lastFaIdx] === null) {
      lastFaIdx -= 1;
    }
    if (lastFaIdx >= 0) {
      faArray = rawFa.slice(0, lastFaIdx + 1);
    } else {
      uniformFontSize = baseFontSize;
    }
  }

  return { labelString, desiredT, baseFontSize, uniformFontSize, faArray };
}

/**
 * Exports a Keyboard Planner document into Keyboard Layout Editor (KLE) format,
 * returning both strict JSON (for `.kle.json` download) and bracketless raw data
 * (for pasting directly into KLE's "Raw data" tab or compatible plate generators).
 */
export function exportKle(
  doc: KeyboardDocument,
  options: Partial<KleExportOptions> = {},
): KleExportResult {
  const opts: KleExportOptions = {
    ...DEFAULT_KLE_EXPORT_OPTIONS,
    ...options,
  };

  const rootGeom = resolveGridGeometry(doc, doc.rootGroupId).effective;
  const rootPitchX = D(rootGeom.pitchX);
  const rootPitchY = D(rootGeom.pitchY);
  const rootPitchNonSquare = !rootPitchX.equals(rootPitchY);

  const mmPerUnit =
    opts.scaleMode === "standard-19.05" ? STANDARD_KLE_MM_PER_UNIT : rootPitchX;

  const keyIds = collectDescendantKeyIds(doc, doc.rootGroupId);
  const preparedKeys: PreparedKey[] = [];
  let excludedKeyCount = 0;
  let decalCount = 0;

  const worldBounds: { minX: PrecDecimalValue | null; minY: PrecDecimalValue | null } = {
    minX: null,
    minY: null,
  };

  const trackBound = (xU: PrecDecimalValue, yU: PrecDecimalValue) => {
    if (worldBounds.minX === null || xU.lt(worldBounds.minX)) worldBounds.minX = xU;
    if (worldBounds.minY === null || yU.lt(worldBounds.minY)) worldBounds.minY = yU;
  };

  for (const keyId of keyIds) {
    const node = doc.nodes[keyId];
    if (!node || node.type !== "key") continue;

    const attrs = resolveKeyAttributes(doc, keyId);
    if (attrs.effectiveIgnoreForManufacturing && opts.ignoredManufacturingMode === "exclude") {
      excludedKeyCount += 1;
      continue;
    }

    const isDecal = attrs.effectiveIgnoreForManufacturing;
    if (isDecal) decalCount += 1;

    const kpx = D(attrs.gridGeometry.effective.pitchX);
    const kpy = D(attrs.gridGeometry.effective.pitchY);
    const wMm = D(node.width).times(kpx);
    const hMm = D(node.height).times(kpy);
    const wU = wMm.div(mmPerUnit);
    const hU = hMm.div(mmPerUnit);

    const keyToWorld = getKeyToWorldTransform(doc, keyId);
    const worldAngleDeg = normalizeAngleDeg(keyToWorld.angleDeg);
    const worldAngleNum = toKleNumber(worldAngleDeg);

    // Track exact world unit bounds across base & optional secondary rects
    const cornersMm = [
      { x: ZERO, y: ZERO },
      { x: wMm, y: ZERO },
      { x: wMm, y: hMm },
      { x: ZERO, y: hMm },
    ];

    let secondary: PreparedKey["secondary"];
    if (node.secondary) {
      const sx0Mm = D(node.secondary.offsetX).times(kpx);
      const sy0Mm = D(node.secondary.offsetY).times(kpy);
      const swMm = D(node.secondary.width).times(kpx);
      const shMm = D(node.secondary.height).times(kpy);
      cornersMm.push(
        { x: sx0Mm, y: sy0Mm },
        { x: sx0Mm.plus(swMm), y: sy0Mm },
        { x: sx0Mm.plus(swMm), y: sy0Mm.plus(shMm) },
        { x: sx0Mm, y: sy0Mm.plus(shMm) },
      );

      const w2U = swMm.div(mmPerUnit);
      const h2U = shMm.div(mmPerUnit);
      const x2U = sx0Mm.div(mmPerUnit);
      const y2U = sy0Mm.div(mmPerUnit);
      const stepped = node.secondary.mode === "stepped";

      const differsFromBase =
        stepped ||
        toKleNumber(w2U) !== toKleNumber(wU) ||
        toKleNumber(h2U) !== toKleNumber(hU) ||
        toKleNumber(x2U) !== 0 ||
        toKleNumber(y2U) !== 0;

      if (differsFromBase) {
        secondary = { stepped, w2U, h2U, x2U, y2U };
      }
    }

    for (const c of cornersMm) {
      const pMm = applyTransform(keyToWorld, c);
      trackBound(pMm.x.div(mmPerUnit), pMm.y.div(mmPerUnit));
    }

    const groupPivot = findSourceRotatedGroupPivot(doc, node, mmPerUnit);

    preparedKeys.push({
      key: node,
      attrs,
      isDecal,
      isGhost: attrs.effectiveOpacity.lt(ONE),
      isHoming: node.homing !== "none",
      worldAngleDeg,
      worldAngleNum,
      topLeftWorldU: {
        x: keyToWorld.tx.div(mmPerUnit),
        y: keyToWorld.ty.div(mmPerUnit),
      },
      wU,
      hU,
      secondary,
      sourceRotatedGroupId: groupPivot?.groupId ?? null,
      sourceGroupPivotWorldU: groupPivot?.pivotWorldU ?? null,
    });
  }

  // Compute optional positive-coordinate shift
  let shiftX = ZERO;
  let shiftY = ZERO;
  if (opts.shiftToPositive && worldBounds.minX !== null && worldBounds.minY !== null) {
    if (worldBounds.minX.lt(ZERO_SNAP_EPS.neg())) {
      shiftX = worldBounds.minX.neg();
    }
    if (worldBounds.minY.lt(ZERO_SNAP_EPS.neg())) {
      shiftY = worldBounds.minY.neg();
    }
  }

  // Partition into unrotated keys (emitted first) and rotated clusters grouped by
  // (worldAngle, sourceRotatedGroupId).
  const unrotated: PreparedKey[] = [];
  const rotatedBuckets = new Map<string, PreparedKey[]>();

  for (const pk of preparedKeys) {
    if (pk.worldAngleNum === 0) {
      unrotated.push(pk);
    } else {
      const bucketKey = `${pk.worldAngleNum}|${pk.sourceRotatedGroupId ?? "__free__"}`;
      const existing = rotatedBuckets.get(bucketKey);
      if (existing) {
        existing.push(pk);
      } else {
        rotatedBuckets.set(bucketKey, [pk]);
      }
    }
  }

  const clusters: KleCluster[] = [];

  if (unrotated.length > 0) {
    const items: ClusterItem[] = unrotated.map((pk) => ({
      prepared: pk,
      relX: pk.topLeftWorldU.x.plus(shiftX),
      relY: pk.topLeftWorldU.y.plus(shiftY),
    }));
    clusters.push({
      isRotated: false,
      rNum: 0,
      rxNum: 0,
      ryNum: 0,
      items,
    });
  }

  for (const bucket of rotatedBuckets.values()) {
    const first = bucket[0]!;
    const rNum = first.worldAngleNum;

    let pivotExactX: PrecDecimalValue;
    let pivotExactY: PrecDecimalValue;

    if (first.sourceGroupPivotWorldU) {
      pivotExactX = first.sourceGroupPivotWorldU.x.plus(shiftX);
      pivotExactY = first.sourceGroupPivotWorldU.y.plus(shiftY);
    } else {
      // Deterministic anchor: top-most, left-most key in this free-rotated angle bucket
      const sortedAnchor = [...bucket].sort((a, b) => {
        const dy = a.topLeftWorldU.y.minus(b.topLeftWorldU.y);
        if (dy.abs().gt(ROW_Y_EPS)) return dy.isNegative() ? -1 : 1;
        const dx = a.topLeftWorldU.x.minus(b.topLeftWorldU.x);
        if (dx.abs().gt(ROW_Y_EPS)) return dx.isNegative() ? -1 : 1;
        return 0;
      })[0]!;
      pivotExactX = sortedAnchor.topLeftWorldU.x.plus(shiftX);
      pivotExactY = sortedAnchor.topLeftWorldU.y.plus(shiftY);
    }

    // Round (rx, ry) first and invert against the *emitted* rounded (r, rx, ry)
    // so KLE's forward transform reconstructs exact world coordinates.
    const rxNum = toKleNumber(pivotExactX);
    const ryNum = toKleNumber(pivotExactY);
    const rxDec = D(rxNum);
    const ryDec = D(ryNum);
    const { sin: negSin, cos: negCos } = degSinCos(D(-rNum));

    const items: ClusterItem[] = bucket.map((pk) => {
      const dx = pk.topLeftWorldU.x.plus(shiftX).minus(rxDec);
      const dy = pk.topLeftWorldU.y.plus(shiftY).minus(ryDec);
      const relX = negCos.times(dx).minus(negSin.times(dy));
      const relY = negSin.times(dx).plus(negCos.times(dy));
      return { prepared: pk, relX, relY };
    });

    clusters.push({
      isRotated: true,
      rNum,
      rxNum,
      ryNum,
      items,
    });
  }

  // Sort rotated clusters deterministically by (ry, rx, r) while keeping unrotated first
  const unrotatedClusters = clusters.filter((c) => !c.isRotated);
  const rotatedClusters = clusters
    .filter((c) => c.isRotated)
    .sort((a, b) => {
      if (a.ryNum !== b.ryNum) return a.ryNum - b.ryNum;
      if (a.rxNum !== b.rxNum) return a.rxNum - b.rxNum;
      return a.rNum - b.rNum;
    });
  const orderedClusters = [...unrotatedClusters, ...rotatedClusters];

  // Build KLE top-level array
  const output: unknown[] = [];
  const trimmedName = doc.name.trim();
  if (trimmedName) {
    output.push({ name: trimmedName });
  }

  // KLE parser sticky state (matching KLE defaults)
  let curAlign = 4;
  let curColor = "#cccccc";
  let curTextColorKey = "#000000";
  let curFontSize = 3;
  let curFaKey = "";
  let curGhost = false;

  // Simulated KLE cursor in exact Decimals (using emitted rounded numbers)
  let clusterX = ZERO;
  let simX = ZERO;
  let simY = ZERO;

  for (const cluster of orderedClusters) {
    // Sort cluster items top-to-bottom, left-to-right in cluster-local frame
    cluster.items.sort((a, b) => {
      const dy = a.relY.minus(b.relY);
      if (dy.abs().gt(ROW_Y_EPS)) return dy.isNegative() ? -1 : 1;
      const dx = a.relX.minus(b.relX);
      if (dx.abs().gt(ROW_Y_EPS)) return dx.isNegative() ? -1 : 1;
      return 0;
    });

    // Split into visual rows sharing the same relY (within ROW_Y_EPS)
    const rows: ClusterItem[][] = [];
    for (const item of cluster.items) {
      const currentRow = rows[rows.length - 1];
      if (!currentRow) {
        rows.push([item]);
      } else {
        const rowY = currentRow[0]!.relY;
        if (item.relY.minus(rowY).abs().lte(ROW_Y_EPS)) {
          currentRow.push(item);
        } else {
          rows.push([item]);
        }
      }
    }

    for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
      const rowItems = rows[rowIdx]!;
      const kleRow: unknown[] = [];

      for (let itemIdx = 0; itemIdx < rowItems.length; itemIdx += 1) {
        const item = rowItems[itemIdx]!;
        const pk = item.prepared;
        const prop: KlePropObject = {};

        // Rotation header must appear on the first item of the cluster's first row.
        // Always emit r, rx, and ry together so downstream parsers reliably reset cursor.
        if (cluster.isRotated && rowIdx === 0 && itemIdx === 0) {
          prop.r = cluster.rNum;
          prop.rx = cluster.rxNum;
          prop.ry = cluster.ryNum;
          clusterX = D(cluster.rxNum);
          simX = D(cluster.rxNum);
          simY = D(cluster.ryNum);
        }

        // Set a = 0 once on the very first key so all 12 legend slots map bijectively.
        if (curAlign !== 0) {
          prop.a = 0;
          curAlign = 0;
        }

        // Cursor-compensated relative X/Y offsets
        const targetCurX = clusterX.plus(item.relX);
        const targetCurY = D(cluster.ryNum).plus(item.relY);

        const deltaYNum = toKleNumber(targetCurY.minus(simY));
        if (deltaYNum !== 0) {
          prop.y = deltaYNum;
          simY = simY.plus(D(deltaYNum));
        }

        const deltaXNum = toKleNumber(targetCurX.minus(simX));
        if (deltaXNum !== 0) {
          prop.x = deltaXNum;
          simX = simX.plus(D(deltaXNum));
        }

        // Sticky cosmetic properties
        const keycapColor = normalizeHexColor(pk.attrs.keycapColor.value);
        if (keycapColor !== curColor) {
          prop.c = keycapColor;
          curColor = keycapColor;
        }

        const legendPayload = buildLegendPayload(pk.attrs);
        if (legendPayload.desiredT !== curTextColorKey) {
          prop.t = legendPayload.desiredT;
          curTextColorKey = legendPayload.desiredT;
        }

        if (legendPayload.faArray !== null) {
          if (legendPayload.baseFontSize !== curFontSize) {
            prop.f = legendPayload.baseFontSize;
            curFontSize = legendPayload.baseFontSize;
            curFaKey = "";
          }
          const nextFaKey = JSON.stringify(legendPayload.faArray);
          if (nextFaKey !== curFaKey) {
            prop.fa = legendPayload.faArray;
            curFaKey = nextFaKey;
          }
        } else {
          const targetFontSize = legendPayload.uniformFontSize ?? legendPayload.baseFontSize;
          if (curFaKey !== "" || targetFontSize !== curFontSize) {
            prop.f = targetFontSize;
            curFontSize = targetFontSize;
            curFaKey = "";
          }
        }

        if (pk.isGhost !== curGhost) {
          prop.g = pk.isGhost;
          curGhost = pk.isGhost;
        }

        // Transient per-key geometry & flags
        const wNum = toKleNumber(pk.wU);
        const hNum = toKleNumber(pk.hU);
        if (wNum !== 1) prop.w = wNum;
        if (hNum !== 1) prop.h = hNum;

        if (pk.secondary) {
          const w2Num = toKleNumber(pk.secondary.w2U);
          const h2Num = toKleNumber(pk.secondary.h2U);
          const x2Num = toKleNumber(pk.secondary.x2U);
          const y2Num = toKleNumber(pk.secondary.y2U);
          if (x2Num !== 0) prop.x2 = x2Num;
          if (y2Num !== 0) prop.y2 = y2Num;
          if (w2Num !== wNum) prop.w2 = w2Num;
          if (h2Num !== hNum) prop.h2 = h2Num;
          if (pk.secondary.stepped) prop.l = true;
        }

        if (pk.isHoming) prop.n = true;
        if (pk.isDecal) prop.d = true;

        if (Object.keys(prop).length > 0) {
          kleRow.push(prop);
        }
        kleRow.push(legendPayload.labelString);

        // KLE advances cursor X by primary key width `w` (not secondary `w2`)
        simX = simX.plus(D(wNum));
      }

      output.push(kleRow);

      // KLE end-of-row: advance Y by 1 and reset X to clusterX
      simY = simY.plus(ONE);
      simX = clusterX;
    }
  }

  const lines = output.map((entry) => JSON.stringify(entry));
  const rawData = lines.join(",\n");
  const json = lines.length > 0 ? `[\n${lines.map((l) => `  ${l}`).join(",\n")}\n]\n` : "[]\n";

  return {
    data: output,
    json,
    rawData,
    stats: {
      keyCount: preparedKeys.length,
      excludedKeyCount,
      decalCount,
      rotatedClusterCount: rotatedClusters.length,
      mmPerUnit: toDecimalStr(mmPerUnit),
      rootPitchX: toDecimalStr(rootPitchX),
      rootPitchY: toDecimalStr(rootPitchY),
      rootPitchNonSquare,
      shiftedByX: toDecimalStr(shiftX.toDecimalPlaces(KLE_DECIMALS)),
      shiftedByY: toDecimalStr(shiftY.toDecimalPlaces(KLE_DECIMALS)),
    },
  };
}
