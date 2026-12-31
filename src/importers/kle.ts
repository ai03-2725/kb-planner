import JSON5 from "json5";
import {
  D,
  normalizeAngleDeg,
  ONE,
  toDecimalStr,
  ZERO,
  type PrecDecimalValue,
} from "../engine/decimal";
import {
  createEmptyDocument,
  createGroupNode,
  createKeyNode,
  DEFAULT_KEYCAP_COLOR,
  DEFAULT_LEGEND_COLOR,
} from "../model/defaults";
import {
  ALL_LEGEND_POSITIONS,
  type GroupNode,
  type KeyboardDocument,
  type LegendPosition,
  type LegendSlot,
  type SecondaryElement,
} from "../model/schema";

export type KleImportResult =
  | {
      ok: true;
      document: KeyboardDocument;
      stats: {
        keyCount: number;
        rotatedGroupCount: number;
        ignoredSwitchRotationCount: number;
      };
    }
  | { ok: false; error: string };

/**
 * KLE label-index reordering table by alignment flag (`a` = 0..7).
 * Maps serialized newline-split index -> canonical row-major index 0..11
 * matching `ALL_LEGEND_POSITIONS`.
 */
const KLE_LABEL_MAP: readonly (readonly number[])[] = [
  [0, 6, 2, 8, 9, 11, 3, 5, 1, 4, 7, 10], // a = 0
  [1, 7, -1, -1, 9, 11, 4, -1, -1, -1, -1, 10], // a = 1
  [3, -1, 5, -1, 9, 11, -1, -1, 4, -1, -1, 10], // a = 2
  [4, -1, -1, -1, 9, 11, -1, -1, -1, -1, -1, 10], // a = 3
  [0, 6, 2, 8, 10, -1, 3, 5, 1, 4, 7, -1], // a = 4 (KLE default)
  [1, 7, -1, -1, 10, -1, 4, -1, -1, -1, -1, -1], // a = 5
  [3, -1, 5, -1, 10, -1, -1, -1, 4, -1, -1, -1], // a = 6
  [4, -1, -1, -1, 10, -1, -1, -1, -1, -1, -1, -1], // a = 7
];

function reorderKleArray<T>(
  arr: readonly (T | undefined)[],
  align: number,
): (T | undefined)[] {
  const map = KLE_LABEL_MAP[align] ?? KLE_LABEL_MAP[4]!;
  const out: (T | undefined)[] = new Array(12).fill(undefined);
  for (let i = 0; i < arr.length && i < map.length; i += 1) {
    const target = map[i]!;
    if (target >= 0 && arr[i] !== undefined) {
      out[target] = arr[i];
    }
  }
  return out;
}

function normalizeHex(color: unknown): string | undefined {
  if (typeof color !== "string") return undefined;
  const trimmed = color.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  return undefined;
}

function cleanKleLegendText(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .trim();
}

/**
 * Maps KLE's 1..9 relative text size scale (default 3) to physical mm legend size.
 */
function kleSizeToMm(kleSize: number): string {
  const clamped = Math.max(1, Math.min(9, kleSize));
  const mm = 2.05 + clamped * 0.45;
  return toDecimalStr(D(mm.toFixed(2)));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stripBom(rawText: string): string {
  return rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
}

function parseKleArray(rawText: string): unknown[] | null {
  const trimmed = stripBom(rawText).trim();
  if (!trimmed) return null;

  try {
    const parsed = JSON5.parse(trimmed);
    if (Array.isArray(parsed)) return parsed;
  } catch {
    // Fall through to bracket-wrapped KLE raw-data retry
  }

  try {
    const wrapped = JSON5.parse(`[${trimmed}]`);
    if (Array.isArray(wrapped)) return wrapped;
  } catch {
    return null;
  }
  return null;
}

interface KleRowProp {
  r?: number;
  rx?: number;
  ry?: number;
  a?: number;
  f?: number;
  f2?: number;
  fa?: (number | null | undefined)[];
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
  /** Legacy ai03 plate-generator custom flags */
  _rs?: number;
  _rc?: number;
  _ss?: boolean;
  _so?: boolean;
}

function parseKleRows(rows: unknown[]): KleImportResult {

  let layoutName = "Imported KLE Layout";
  let align = 4;

  // Sticky cursor & cluster state (in exact Decimals)
  let clusterX: PrecDecimalValue = ZERO;
  let clusterY: PrecDecimalValue = ZERO;
  let curX: PrecDecimalValue = ZERO;
  let curY: PrecDecimalValue = ZERO;
  let rotAngle: PrecDecimalValue = ZERO;
  let rotX: PrecDecimalValue = ZERO;
  let rotY: PrecDecimalValue = ZERO;

  // Sticky cosmetic state
  let curColor = "#cccccc";
  let defaultTextColor = "#000000";
  let curTextColors: (string | undefined)[] = new Array(12).fill(undefined);
  let defaultTextSize = 3;
  let curTextSizes: (number | undefined)[] = new Array(12).fill(undefined);
  let curGhost = false;

  // Per-key transient properties (reset after each key)
  let w: PrecDecimalValue = ONE;
  let h: PrecDecimalValue = ONE;
  let w2: PrecDecimalValue | null = null;
  let h2: PrecDecimalValue | null = null;
  let x2: PrecDecimalValue = ZERO;
  let y2: PrecDecimalValue = ZERO;
  let nub = false;
  let stepped = false;
  let decal = false;
  let stabAngle: PrecDecimalValue | null = null;
  let indepSwitchAngle: PrecDecimalValue | null = null;
  let shift6U = false;
  let skipOrientationFix = false;

  const doc = createEmptyDocument(layoutName);
  const root = doc.nodes[doc.rootGroupId] as GroupNode;
  const clusterGroups = new Map<string, GroupNode>();
  let clusterCount = 0;
  let keyCount = 0;
  let ignoredSwitchRotationCount = 0;

  for (let rowIdx = 0; rowIdx < rows.length; rowIdx += 1) {
    const row = rows[rowIdx];

    if (row && typeof row === "object" && !Array.isArray(row)) {
      if (rowIdx !== 0) {
        return {
          ok: false,
          error: "Invalid KLE format: keyboard metadata object may only appear as the first element.",
        };
      }
      const meta = row as { name?: unknown };
      if (typeof meta.name === "string" && meta.name.trim()) {
        layoutName = meta.name.trim();
        doc.name = layoutName;
      }
      continue;
    }

    if (!Array.isArray(row)) {
      return {
        ok: false,
        error: `Invalid KLE format: row ${rowIdx} must be an array.`,
      };
    }

    for (let itemIdx = 0; itemIdx < row.length; itemIdx += 1) {
      const item = row[itemIdx];

      if (typeof item === "string") {
        const effW2 = w2 ?? w;
        const effH2 = h2 ?? h;
        const hasSecondary =
          stepped ||
          !effW2.equals(w) ||
          !effH2.equals(h) ||
          !x2.isZero() ||
          !y2.isZero();

        const secondary: SecondaryElement | undefined = hasSecondary
          ? {
              mode: stepped ? "stepped" : "keytop",
              width: toDecimalStr(effW2),
              height: toDecimalStr(effH2),
              offsetX: toDecimalStr(x2),
              offsetY: toDecimalStr(y2),
            }
          : undefined;

        let targetGroup: GroupNode = root;
        let keyX = curX;
        let keyY = curY;

        if (!rotAngle.isZero()) {
          const rxStr = toDecimalStr(rotX);
          const ryStr = toDecimalStr(rotY);
          const rStr = toDecimalStr(rotAngle);
          const clusterKey = `${rxStr}|${ryStr}|${rStr}`;

          let cluster = clusterGroups.get(clusterKey);
          if (!cluster) {
            clusterCount += 1;
            cluster = createGroupNode(root.id, `Cluster ${clusterCount} (${rStr}°)`, {
              parentOriginX: rxStr,
              parentOriginY: ryStr,
              rotationOriginX: "0",
              rotationOriginY: "0",
              rotationAngle: rStr,
            });
            doc.nodes[cluster.id] = cluster;
            root.childIds.push(cluster.id);
            clusterGroups.set(clusterKey, cluster);
          }

          targetGroup = cluster;
          keyX = curX.minus(rotX);
          keyY = curY.minus(rotY);
        }

        // Reorder labels & textSizes using current align flag
        const orderedLabels = reorderKleArray(item.split("\n"), align);
        const orderedSizes = reorderKleArray(curTextSizes, align);
        const legends: Partial<Record<LegendPosition, LegendSlot>> = {};

        for (let i = 0; i < ALL_LEGEND_POSITIONS.length; i += 1) {
          const rawLabel = orderedLabels[i];
          if (!rawLabel) continue;
          const text = cleanKleLegendText(rawLabel);
          if (!text) continue;

          const pos = ALL_LEGEND_POSITIONS[i]!;
          const slot: LegendSlot = { text };

          const slotColor = normalizeHex(curTextColors[i]);
          if (slotColor && slotColor !== normalizeHex(defaultTextColor)) {
            slot.color = slotColor;
          }

          const slotSize = orderedSizes[i];
          if (typeof slotSize === "number" && slotSize > 0 && slotSize !== defaultTextSize) {
            slot.fontSize = kleSizeToMm(slotSize);
          }

          legends[pos] = slot;
        }

        const keycapColor = normalizeHex(curColor);
        const normDefaultText = normalizeHex(defaultTextColor);

        const keyNode = createKeyNode(targetGroup.id, {
          x: toDecimalStr(keyX),
          y: toDecimalStr(keyY),
          width: toDecimalStr(w),
          height: toDecimalStr(h),
          rotation: "0",
          secondary,
          keycapColor:
            keycapColor && keycapColor !== DEFAULT_KEYCAP_COLOR.toLowerCase()
              ? keycapColor
              : undefined,
          opacity: curGhost ? "0.35" : "1",
          defaultLegendStyle:
            (normDefaultText && normDefaultText !== DEFAULT_LEGEND_COLOR.toLowerCase()) ||
            defaultTextSize !== 3
              ? {
                  color:
                    normDefaultText && normDefaultText !== DEFAULT_LEGEND_COLOR.toLowerCase()
                      ? normDefaultText
                      : undefined,
                  fontSize: defaultTextSize !== 3 ? kleSizeToMm(defaultTextSize) : undefined,
                }
              : undefined,
          legends,
          homing: nub ? "bar" : "none",
          ignoreCollisions: decal,
          ignoreForManufacturing: decal,
          ...(indepSwitchAngle !== null && !indepSwitchAngle.isZero()
            ? { switchRotation: toDecimalStr(normalizeAngleDeg(indepSwitchAngle)) }
            : {}),
          ...(stabAngle !== null && !stabAngle.isZero()
            ? { stabilizerRotation: toDecimalStr(normalizeAngleDeg(stabAngle)) }
            : {}),
          ...(skipOrientationFix ? { disableAutoOrient: true } : {}),
          ...(shift6U ? { switchQuirks: ["mx-6u-offcenter"] } : {}),
        });

        doc.nodes[keyNode.id] = keyNode;
        targetGroup.childIds.push(keyNode.id);
        keyCount += 1;

        // Advance cursor & reset per-key transient properties
        curX = curX.plus(w);
        w = ONE;
        h = ONE;
        w2 = null;
        h2 = null;
        x2 = ZERO;
        y2 = ZERO;
        nub = false;
        stepped = false;
        decal = false;
        stabAngle = null;
        indepSwitchAngle = null;
        shift6U = false;
        skipOrientationFix = false;
      } else if (item && typeof item === "object" && !Array.isArray(item)) {
        const p = item as KleRowProp;

        if (itemIdx !== 0 && (p.r !== undefined || p.rx !== undefined || p.ry !== undefined)) {
          return {
            ok: false,
            error: "Invalid KLE format: rotation properties (r, rx, ry) may only appear on the first key in a row.",
          };
        }

        if (typeof p.r === "number") rotAngle = D(p.r);
        if (typeof p.rx === "number") {
          rotX = D(p.rx);
          clusterX = rotX;
          curX = clusterX;
          curY = clusterY;
        }
        if (typeof p.ry === "number") {
          rotY = D(p.ry);
          clusterY = rotY;
          curX = clusterX;
          curY = clusterY;
        }
        if (typeof p.a === "number" && p.a >= 0 && p.a <= 7) {
          align = Math.trunc(p.a);
        }
        if (typeof p.f === "number") {
          defaultTextSize = p.f;
          curTextSizes = new Array(12).fill(undefined);
        }
        if (typeof p.f2 === "number") {
          for (let i = 1; i < 12; i += 1) curTextSizes[i] = p.f2;
        }
        if (Array.isArray(p.fa)) {
          curTextSizes = p.fa
            .slice(0, 12)
            .map((s) => (typeof s === "number" && s > 0 ? s : undefined));
        }
        if (typeof p.c === "string") curColor = p.c;
        if (typeof p.t === "string") {
          const split = p.t.split("\n");
          if (split[0]) defaultTextColor = split[0];
          curTextColors = reorderKleArray(split, align);
        }
        if (typeof p.x === "number") curX = curX.plus(D(p.x));
        if (typeof p.y === "number") curY = curY.plus(D(p.y));
        if (typeof p.w === "number" && p.w > 0) {
          w = D(p.w);
          w2 = null;
        }
        if (typeof p.h === "number" && p.h > 0) {
          h = D(p.h);
          h2 = null;
        }
        if (typeof p.x2 === "number") x2 = D(p.x2);
        if (typeof p.y2 === "number") y2 = D(p.y2);
        if (typeof p.w2 === "number" && p.w2 > 0) w2 = D(p.w2);
        if (typeof p.h2 === "number" && p.h2 > 0) h2 = D(p.h2);
        if (typeof p.n === "boolean") nub = p.n;
        if (typeof p.l === "boolean") stepped = p.l;
        if (typeof p.d === "boolean") decal = p.d;
        if (typeof p.g === "boolean") curGhost = p.g;
        if (typeof p._rs === "number" && Number.isFinite(p._rs)) stabAngle = D(p._rs);
        if (typeof p._rc === "number" && Number.isFinite(p._rc)) indepSwitchAngle = D(p._rc);
        if (typeof p._ss === "boolean") shift6U = p._ss;
        if (typeof p._so === "boolean") skipOrientationFix = p._so;
      } else if (Array.isArray(item)) {
        return {
          ok: false,
          error: `Invalid KLE format: unexpected nested array in row ${rowIdx}.`,
        };
      } else {
        return {
          ok: false,
          error: `Invalid KLE format: row ${rowIdx} contains an invalid entry (expected a key label string or property object).`,
        };
      }
    }

    // End of row: advance Y by 1U and reset X to current cluster's rotation_x
    curY = curY.plus(ONE);
    curX = clusterX;
  }

  return {
    ok: true,
    document: doc,
    stats: {
      keyCount,
      rotatedGroupCount: clusterGroups.size,
      ignoredSwitchRotationCount,
    },
  };
}

/**
 * Imports a Keyboard Layout Editor (KLE) JSON or JSON5 raw-data string into a
 * Keyboard Planner document using exact `decimal.js` arithmetic.
 *
 * Properly implements KLE's `rx`/`ry` cluster cursor reset semantics and
 * automatically groups keys sharing a non-zero `(rx, ry, r)` rotation origin
 * into dedicated subgroups.
 */
export function importKleJson(rawText: string): KleImportResult {
  const rows = parseKleArray(rawText);
  if (!rows) {
    return {
      ok: false,
      error: "Failed to parse KLE JSON. Expected a KLE layout array or raw data rows.",
    };
  }
  return parseKleRows(rows);
}

const DOWNLOADED_KLE_JSON_ERROR =
  'This looks like a downloaded KLE JSON file (wrapped in outer brackets [...]). Use "Import KLE JSON..." for downloaded JSON files, or paste the contents of KLE\'s "Raw data" tab without outer brackets.';

/**
 * Imports text copied directly from Keyboard Layout Editor's "Raw data" tab.
 *
 * Unlike downloaded KLE JSON files, KLE raw data omits the outer `[...]` array
 * wrapper and uses JSON5/RJSON syntax (unquoted keys, optional trailing commas),
 * including single-row layouts like `["Esc","1","2"]` or `[{w:1.5},"Tab","Q"]`.
 */
export function importKleRawData(rawText: string): KleImportResult {
  const trimmed = stripBom(rawText).trim();
  if (!trimmed) {
    return {
      ok: false,
      error: "Please paste KLE raw data before importing.",
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON5.parse(`[${trimmed}]`);
  } catch (err) {
    const detail = err instanceof Error ? err.message : "Invalid syntax.";
    return {
      ok: false,
      error: `Failed to parse KLE raw data: ${detail}`,
    };
  }

  if (!Array.isArray(parsed)) {
    return {
      ok: false,
      error: "Failed to parse KLE raw data. Expected comma-separated KLE rows.",
    };
  }

  if (
    parsed.length === 1 &&
    isPlainObject(parsed[0]) &&
    parsed[0].tool === "ai03-kb-planner"
  ) {
    return {
      ok: false,
      error:
        'This looks like a Keyboard Planner (.kbplan.json) file. Use the main "Import" button to open Keyboard Planner JSON files.',
    };
  }

  if (parsed.length === 1 && Array.isArray(parsed[0])) {
    const onlyRow = parsed[0];
    if (onlyRow.some((entry) => Array.isArray(entry))) {
      return { ok: false, error: DOWNLOADED_KLE_JSON_ERROR };
    }
    if (
      onlyRow.length === 1 &&
      isPlainObject(onlyRow[0]) &&
      ("name" in onlyRow[0] || "author" in onlyRow[0] || "backcolor" in onlyRow[0])
    ) {
      return { ok: false, error: DOWNLOADED_KLE_JSON_ERROR };
    }
  }

  const res = parseKleRows(parsed);
  if (!res.ok) return res;

  if (res.stats.keyCount === 0) {
    return {
      ok: false,
      error: "No keys were found in the pasted KLE raw data.",
    };
  }

  return res;
}
