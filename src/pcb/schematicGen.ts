import { fmtNum } from "./sexpr";
import type {
  KicadStdAssets,
  PcbMatrixPlan,
  PlacedDiode,
  PlacedStabilizer,
  PlacedSwitch,
  TemplateSliceAsset,
} from "./types";

export interface GeneratedSheetInstanceMeta {
  sheetName: string;
  sheetFile: string;
  sheetUuid: string;
  pageNumber: number;
}

export interface GeneratedMatrixSchematicResult {
  matrixSch: string;
  matrixSheetUuid: string;
  /** Map from component ref (`SW1`, `D1`, `H1`) -> schematic symbol UUID. */
  symbolUuids: Map<string, string>;
}

/**
 * Deterministic RFC-4122 v4-formatted UUID generator seeded from a project prefix
 * so generated KiCad projects and tests are 100% reproducible.
 */
export function createDeterministicUuidFactory(seed: string): () => string {
  let state = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    state = Math.imul(state ^ seed.charCodeAt(i), 0x01000193) >>> 0;
  }
  let counter = 1;
  const nextWord = (): number => {
    state = (state + 0x9e3779b9 + counter++) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 16), 0x85ebca6b) >>> 0;
    z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35) >>> 0;
    return (z ^ (z >>> 16)) >>> 0;
  };
  return () => {
    const a = nextWord().toString(16).padStart(8, "0");
    const b = (nextWord() & 0xffff).toString(16).padStart(4, "0");
    const c = ((nextWord() & 0x0fff) | 0x4000).toString(16).padStart(4, "0");
    const d = ((nextWord() & 0x3fff) | 0x8000).toString(16).padStart(4, "0");
    const e1 = (nextWord() & 0xffff).toString(16).padStart(4, "0");
    const e2 = nextWord().toString(16).padStart(8, "0");
    return `${a}-${b}-${c}-${d}-${e1}${e2}`;
  };
}

function escapeStr(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function wire(x1: number, y1: number, x2: number, y2: number, uuid: string): string {
  return `\t(wire
\t\t(pts
\t\t\t(xy ${fmtNum(x1)} ${fmtNum(y1)}) (xy ${fmtNum(x2)} ${fmtNum(y2)})
\t\t)
\t\t(stroke
\t\t\t(width 0)
\t\t\t(type default)
\t\t)
\t\t(uuid "${uuid}")
\t)`;
}

function junction(x: number, y: number, uuid: string): string {
  return `\t(junction
\t\t(at ${fmtNum(x)} ${fmtNum(y)})
\t\t(diameter 0)
\t\t(color 0 0 0 0)
\t\t(uuid "${uuid}")
\t)`;
}

function noConnect(x: number, y: number, uuid: string): string {
  return `\t(no_connect
\t\t(at ${fmtNum(x)} ${fmtNum(y)})
\t\t(uuid "${uuid}")
\t)`;
}

function globalLabel(
  name: string,
  x: number,
  y: number,
  rotDeg: number,
  justify: "left" | "right",
  uuid: string,
): string {
  const interX = justify === "left" ? x + 7.62 : x - 7.62;
  return `\t(global_label "${escapeStr(name)}"
\t\t(shape bidirectional)
\t\t(at ${fmtNum(x)} ${fmtNum(y)} ${fmtNum(rotDeg)})
\t\t(fields_autoplaced yes)
\t\t(effects
\t\t\t(font
\t\t\t\t(size 1.27 1.27)
\t\t\t)
\t\t\t(justify ${justify})
\t\t)
\t\t(uuid "${uuid}")
\t\t(property "Intersheetrefs" "\${INTERSHEET_REFS}"
\t\t\t(at ${fmtNum(interX)} ${fmtNum(y)} 0)
\t\t\t(hide yes)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t\t(justify ${justify})
\t\t\t)
\t\t)
\t)`;
}

function switchSymbolInstance(opts: {
  ref: string;
  footprint: string;
  x: number;
  y: number;
  projectName: string;
  instancePath: string;
  symUuid: string;
  pin1Uuid: string;
  pin2Uuid: string;
}): string {
  return `\t(symbol
\t\t(lib_id "Switch:SW_Push")
\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t(unit 1)
\t\t(exclude_from_sim no)
\t\t(in_bom yes)
\t\t(on_board yes)
\t\t(in_pos_files yes)
\t\t(dnp no)
\t\t(fields_autoplaced yes)
\t\t(uuid "${opts.symUuid}")
\t\t(property "Reference" "${escapeStr(opts.ref)}"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y - 3.81)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Value" "Keyswitch"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y + 2.54)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Footprint" "${escapeStr(opts.footprint)}"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Datasheet" ""
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Description" "Push button switch, generic, two pins"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(pin "1"
\t\t\t(uuid "${opts.pin1Uuid}")
\t\t)
\t\t(pin "2"
\t\t\t(uuid "${opts.pin2Uuid}")
\t\t)
\t\t(instances
\t\t\t(project "${escapeStr(opts.projectName)}"
\t\t\t\t(path "${opts.instancePath}"
\t\t\t\t\t(reference "${escapeStr(opts.ref)}")
\t\t\t\t\t(unit 1)
\t\t\t\t)
\t\t\t)
\t\t)
\t)`;
}

function diodeSymbolInstance(opts: {
  ref: string;
  value: string;
  footprint: string;
  x: number;
  y: number;
  rotDeg: number;
  projectName: string;
  instancePath: string;
  symUuid: string;
  pin1Uuid: string;
  pin2Uuid: string;
}): string {
  return `\t(symbol
\t\t(lib_id "Device:D")
\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} ${fmtNum(opts.rotDeg)})
\t\t(unit 1)
\t\t(exclude_from_sim no)
\t\t(in_bom yes)
\t\t(on_board yes)
\t\t(in_pos_files yes)
\t\t(dnp no)
\t\t(fields_autoplaced yes)
\t\t(uuid "${opts.symUuid}")
\t\t(property "Reference" "${escapeStr(opts.ref)}"
\t\t\t(at ${fmtNum(opts.x + 2.54)} ${fmtNum(opts.y - 1.27)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t\t(justify left)
\t\t\t)
\t\t)
\t\t(property "Value" "${escapeStr(opts.value)}"
\t\t\t(at ${fmtNum(opts.x + 2.54)} ${fmtNum(opts.y + 1.27)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t\t(justify left)
\t\t\t)
\t\t)
\t\t(property "Footprint" "${escapeStr(opts.footprint)}"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Datasheet" ""
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Description" "Diode"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Sim.Device" "D"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Sim.Pins" "1=K 2=A"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(pin "1"
\t\t\t(uuid "${opts.pin1Uuid}")
\t\t)
\t\t(pin "2"
\t\t\t(uuid "${opts.pin2Uuid}")
\t\t)
\t\t(instances
\t\t\t(project "${escapeStr(opts.projectName)}"
\t\t\t\t(path "${opts.instancePath}"
\t\t\t\t\t(reference "${escapeStr(opts.ref)}")
\t\t\t\t\t(unit 1)
\t\t\t\t)
\t\t\t)
\t\t)
\t)`;
}

function mountingHoleSymbolInstance(opts: {
  ref: string;
  footprint: string;
  x: number;
  y: number;
  projectName: string;
  instancePath: string;
  symUuid: string;
}): string {
  return `\t(symbol
\t\t(lib_id "Mechanical:MountingHole")
\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t(unit 1)
\t\t(exclude_from_sim no)
\t\t(in_bom no)
\t\t(on_board yes)
\t\t(in_pos_files no)
\t\t(dnp no)
\t\t(fields_autoplaced yes)
\t\t(uuid "${opts.symUuid}")
\t\t(property "Reference" "${escapeStr(opts.ref)}"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y - 3.81)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Value" "Stabilizer"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y + 3.81)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Footprint" "${escapeStr(opts.footprint)}"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Datasheet" ""
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(property "Description" "Mounting Hole without connection"
\t\t\t(at ${fmtNum(opts.x)} ${fmtNum(opts.y)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(hide yes)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t)
\t\t)
\t\t(instances
\t\t\t(project "${escapeStr(opts.projectName)}"
\t\t\t\t(path "${opts.instancePath}"
\t\t\t\t\t(reference "${escapeStr(opts.ref)}")
\t\t\t\t\t(unit 1)
\t\t\t\t)
\t\t\t)
\t\t)
\t)`;
}

function choosePaperSize(maxX: number, maxY: number): string {
  // KiCad landscape paper sizes (mm): A4=297x210, A3=420x297, A2=594x420, A1=841x594, A0=1189x841
  if (maxX <= 540 && maxY <= 380) return "A2";
  if (maxX <= 790 && maxY <= 550) return "A1";
  return "A0";
}

/**
 * Generates `matrix.kicad_sch` for all switches, diodes (shared per `(row, col)`),
 * dummy switches (MX BAE), and `Mechanical:MountingHole` stabilizer symbols.
 *
 * Electrical convention:
 * - `col2row`: COL -> SW(1..2) -> D(2:A .. 1:K) -> ROW
 *   - `Device:D` placed at `rot = 90°` (CCW): pin 2 (A) at `(dx, dy - 3.81)`, pin 1 (K) at `(dx, dy + 3.81)`.
 * - `row2col`: ROW -> SW(1..2) -> D(2:A .. 1:K) -> COL
 *   - `Device:D` placed at `rot = 90°` (CCW): SW pin 1 connects to ROW bus, SW pin 2 connects to D pin 2 (A), D pin 1 (K) connects to COL bus!
 *   - Wait: keeping the exact same clean vertical cell geometry and swapping which bus is ROW vs COL (or flipping diode `rot = 270°` with COL on top and ROW on bottom):
 *     Let's keep COL buses vertical along top and ROW buses horizontal along left in BOTH modes:
 *     - In `col2row`: COL bus -> SW pin 1 (`x - 5.08`), SW pin 2 (`x + 5.08`) -> D pin 2 (A, top at `dy - 3.81`, `rot = 90°`), D pin 1 (K, bottom at `dy + 3.81`) -> ROW bus!
 *     - In `row2col`: COL bus -> D pin 1 (K, top at `dy - 3.81`, `rot = 270°`), D pin 2 (A, bottom at `dy + 3.81`) -> SW pin 2 (`x + 5.08`), SW pin 1 (`x - 5.08`) -> ROW bus!
 *     CHECK THAT:
 *     In `Device:D` symbol (Y-up internally):
 *       pin 1 (K) is at `(-3.81, 0)`, pin 2 (A) is at `(+3.81, 0)`.
 *     In KiCad schematic (Y-down sheet, CCW rotation):
 *       - `rot = 90°`: `(-3.81, 0)` rotates CCW to `(0, +3.81)` (BOTTOM) = K (pin 1); `(+3.81, 0)` rotates CCW to `(0, -3.81)` (TOP) = A (pin 2)!
 *       - `rot = 270°`: `(-3.81, 0)` rotates CCW to `(0, -3.81)` (TOP) = K (pin 1); `(+3.81, 0)` rotates CCW to `(0, +3.81)` (BOTTOM) = A (pin 2)!
 *     Both modes produce IDENTICAL net names:
 *       - `col2row`: `COL<c>` on SW pin 1, `Net-(D<n>-A)` between SW pin 2 and D pin 2 (A), `ROW<r>` on D pin 1 (K).
 *       - `row2col`: `ROW<r>` on SW pin 1, `Net-(D<n>-A)` between SW pin 2 and D pin 2 (A), `COL<c>` on D pin 1 (K).
 */
export function generateMatrixSchematic(opts: {
  plan: PcbMatrixPlan;
  stdAssets: KicadStdAssets;
  projectName: string;
  rootSchUuid: string;
  matrixSheetUuid: string;
  nextUuid: () => string;
}): GeneratedMatrixSchematicResult {
  const { plan, stdAssets, projectName, rootSchUuid, matrixSheetUuid, nextUuid } = opts;
  const sheetFileUuid = nextUuid();
  const instancePath = `/${rootSchUuid}/${matrixSheetUuid}`;
  const symbolUuids = new Map<string, string>();

  const colSpacing = 31.75; // 1250 mil (matches mcu-switch-placement-test!)
  const startColX = 57.15;
  const topLabelY = 25.4;
  const leftLabelX = 50.8;
  const col2row = plan.diodeDirection === "col2row";

  // Group wired switches by (row, col)
  const cellSwitches = new Map<string, PlacedSwitch[]>();
  const diodeByCoord = new Map<string, PlacedDiode>();
  for (const d of plan.diodes) {
    diodeByCoord.set(`${d.matrixRow}:${d.matrixCol}`, d);
  }
  for (const sw of plan.switches) {
    if (sw.isDummy || sw.matrixRow === undefined || sw.matrixCol === undefined) continue;
    const key = `${sw.matrixRow}:${sw.matrixCol}`;
    const arr = cellSwitches.get(key);
    if (arr) arr.push(sw);
    else cellSwitches.set(key, [sw]);
  }

  // Compute per-row heights (accommodating parallel multi-layout switches stacked cleanly inside a row)
  const rowHeights: number[] = plan.rows.map((r) => {
    let maxStack = 1;
    for (const c of plan.cols) {
      const cnt = cellSwitches.get(`${r}:${c}`)?.length ?? 0;
      if (cnt > maxStack) maxStack = cnt;
    }
    return 25.4 + (maxStack - 1) * 7.62;
  });

  const rowTopY: number[] = [];
  let cursorY = 38.1;
  for (let i = 0; i < plan.rows.length; i += 1) {
    rowTopY.push(cursorY);
    cursorY += rowHeights[i]!;
  }

  const wires: string[] = [];
  const junctions: string[] = [];
  const noConnects: string[] = [];
  const labels: string[] = [];
  const symbols: string[] = [];

  const colX = (colIdx: number) => startColX + colIdx * colSpacing;
  const diodeValue = plan.settings.diodeFootprint === "do-35" ? "1N4148" : "1N4148W";

  // Track min/max extents of each column bus & row bus so wires never dangle
  const colMaxY = new Map<number, number>();
  const rowMaxX = new Map<number, number>();

  const getRowBusY = (rIdx: number): number =>
    col2row
      ? rowTopY[rIdx]! + (rowHeights[rIdx]! - 17.78)
      : rowTopY[rIdx]! + (rowHeights[rIdx]! - 12.7);

  for (let rIdx = 0; rIdx < plan.rows.length; rIdx += 1) {
    const r = plan.rows[rIdx]!;
    const baseY = rowTopY[rIdx]!;
    const rowBusY = getRowBusY(rIdx);

    for (let cIdx = 0; cIdx < plan.cols.length; cIdx += 1) {
      const c = plan.cols[cIdx]!;
      const cellKey = `${r}:${c}`;
      const swList = cellSwitches.get(cellKey);
      const diode = diodeByCoord.get(cellKey);
      if (!swList || swList.length === 0 || !diode) continue;

      const cx = colX(cIdx);
      const swCenterX = cx + 5.08; // pin 1 at cx, pin 2 at cx + 10.16
      const diodeX = cx + 10.16;

      if (col2row) {
        // COL bus (x = cx) -> SW pin 1 (cx, swY); SW pin 2 (cx + 10.16, swY) -> D pin 2 (A, top); D pin 1 (K, bottom) -> ROW bus (y = rowBusY)
        const bottomSwY = rowBusY - 7.62;
        const diodeCenterY = rowBusY - 3.81; // pin 2 (A) at bottomSwY, pin 1 (K) at rowBusY

        swList.forEach((sw, sIdx) => {
          const swY = bottomSwY - sIdx * 7.62;
          const symUuid = nextUuid();
          symbolUuids.set(sw.ref, symUuid);
          symbols.push(
            switchSymbolInstance({
              ref: sw.ref,
              footprint: `MX_V2i:${sw.kicadFootprint}`,
              x: swCenterX,
              y: swY,
              projectName,
              instancePath,
              symUuid,
              pin1Uuid: nextUuid(),
              pin2Uuid: nextUuid(),
            }),
          );
          colMaxY.set(cIdx, Math.max(colMaxY.get(cIdx) ?? topLabelY, swY));
          if (sIdx > 0) {
            // Connect parallel switch pin 2 vertically down to bottomSwY
            wires.push(wire(diodeX, swY, diodeX, bottomSwY, nextUuid()));
            junctions.push(junction(cx, swY, nextUuid()));
          }
        });
        if (swList.length > 1) {
          junctions.push(junction(diodeX, bottomSwY, nextUuid()));
        }

        const dUuid = nextUuid();
        symbolUuids.set(diode.ref, dUuid);
        symbols.push(
          diodeSymbolInstance({
            ref: diode.ref,
            value: diodeValue,
            footprint: diode.kicadFullId,
            x: diodeX,
            y: diodeCenterY,
            rotDeg: 90,
            projectName,
            instancePath,
            symUuid: dUuid,
            pin1Uuid: nextUuid(),
            pin2Uuid: nextUuid(),
          }),
        );

        rowMaxX.set(rIdx, Math.max(rowMaxX.get(rIdx) ?? leftLabelX, diodeX));
      } else {
        // ROW2COL: COL bus (x = cx) -> D pin 1 (K, top) -> D pin 2 (A, bottom) -> SW pin 1; SW pin 2 -> ROW bus (y = rowBusY)
        const topBusTapY = baseY;
        const diodeCenterY = topBusTapY + 3.81; // pin 1 (K) at topBusTapY, pin 2 (A) at topBusTapY + 7.62
        const topSwY = topBusTapY + 7.62;
        const dX = cx + 5.08;
        const sCenterX = cx + 10.16;
        const sRightX = cx + 15.24;

        wires.push(wire(cx, topBusTapY, dX, topBusTapY, nextUuid()));
        colMaxY.set(cIdx, Math.max(colMaxY.get(cIdx) ?? topLabelY, topBusTapY));

        const dUuid = nextUuid();
        symbolUuids.set(diode.ref, dUuid);
        symbols.push(
          diodeSymbolInstance({
            ref: diode.ref,
            value: diodeValue,
            footprint: diode.kicadFullId,
            x: dX,
            y: diodeCenterY,
            rotDeg: 270,
            projectName,
            instancePath,
            symUuid: dUuid,
            pin1Uuid: nextUuid(),
            pin2Uuid: nextUuid(),
          }),
        );

        swList.forEach((sw, sIdx) => {
          const swY = topSwY + sIdx * 7.62;
          const symUuid = nextUuid();
          symbolUuids.set(sw.ref, symUuid);
          symbols.push(
            switchSymbolInstance({
              ref: sw.ref,
              footprint: `MX_V2i:${sw.kicadFootprint}`,
              x: sCenterX,
              y: swY,
              projectName,
              instancePath,
              symUuid,
              pin1Uuid: nextUuid(),
              pin2Uuid: nextUuid(),
            }),
          );
          if (sIdx > 0) {
            wires.push(wire(dX, topSwY, dX, swY, nextUuid()));
          }
          wires.push(wire(sRightX, swY, sRightX, rowBusY, nextUuid()));
        });
        if (swList.length > 1) {
          junctions.push(junction(dX, topSwY, nextUuid()));
          junctions.push(junction(sRightX, topSwY, nextUuid()));
        }
        rowMaxX.set(rIdx, Math.max(rowMaxX.get(rIdx) ?? leftLabelX, sRightX));
      }
    }
  }

  // Emit vertical column bus wires, junctions, and top global labels (`COL0`, `COL1`, ...)
  for (let cIdx = 0; cIdx < plan.cols.length; cIdx += 1) {
    const c = plan.cols[cIdx]!;
    const cx = colX(cIdx);
    const maxY = colMaxY.get(cIdx);
    if (maxY === undefined) continue;

    labels.push(globalLabel(`COL${c}`, cx, topLabelY, 0, "left", nextUuid()));
    wires.push(wire(cx, topLabelY, cx, maxY, nextUuid()));

    // Place junctions at intermediate taps along this column bus
    for (let rIdx = 0; rIdx < plan.rows.length; rIdx += 1) {
      const r = plan.rows[rIdx]!;
      const swList = cellSwitches.get(`${r}:${c}`);
      if (!swList || swList.length === 0) continue;
      const baseY = rowTopY[rIdx]!;
      const rowBusY = getRowBusY(rIdx);
      const tapY = col2row ? rowBusY - 7.62 : baseY;
      if (tapY < maxY - 0.01) {
        junctions.push(junction(cx, tapY, nextUuid()));
      }
    }
  }

  // Emit horizontal row bus wires, junctions, and left global labels (`ROW0`, `ROW1`, ...)
  for (let rIdx = 0; rIdx < plan.rows.length; rIdx += 1) {
    const r = plan.rows[rIdx]!;
    const rowBusY = getRowBusY(rIdx);
    const maxX = rowMaxX.get(rIdx);
    if (maxX === undefined) continue;

    labels.push(globalLabel(`ROW${r}`, leftLabelX, rowBusY, 180, "right", nextUuid()));
    wires.push(wire(leftLabelX, rowBusY, maxX, rowBusY, nextUuid()));

    // Place junctions at intermediate column drops along this row bus
    for (let cIdx = 0; cIdx < plan.cols.length; cIdx += 1) {
      const c = plan.cols[cIdx]!;
      if (!cellSwitches.has(`${r}:${c}`)) continue;
      const dropX = col2row ? colX(cIdx) + 10.16 : colX(cIdx) + 15.24;
      if (dropX < maxX - 0.01) {
        junctions.push(junction(dropX, rowBusY, nextUuid()));
      }
    }
  }

  // Place dummy mechanical switches (e.g. MX Big-Ass Enter top 1.5U) with no_connect flags
  let auxY = cursorY + 15.24;
  const dummySwitches = plan.switches.filter((s) => s.isDummy);
  if (dummySwitches.length > 0) {
    dummySwitches.forEach((sw, idx) => {
      const sx = startColX + idx * 20.32;
      const symUuid = nextUuid();
      symbolUuids.set(sw.ref, symUuid);
      symbols.push(
        switchSymbolInstance({
          ref: sw.ref,
          footprint: `MX_V2i:${sw.kicadFootprint}`,
          x: sx,
          y: auxY,
          projectName,
          instancePath,
          symUuid,
          pin1Uuid: nextUuid(),
          pin2Uuid: nextUuid(),
        }),
      );
      noConnects.push(noConnect(sx - 5.08, auxY, nextUuid()));
      noConnects.push(noConnect(sx + 5.08, auxY, nextUuid()));
    });
    auxY += 15.24;
  }

  // Place stabilizer MountingHole symbols neatly in rows below the matrix
  const stabsPerRow = 16;
  plan.stabilizers.forEach((st: PlacedStabilizer, idx) => {
    const col = idx % stabsPerRow;
    const row = Math.floor(idx / stabsPerRow);
    const hx = startColX + col * 12.7;
    const hy = auxY + row * 12.7;
    const symUuid = nextUuid();
    symbolUuids.set(st.ref, symUuid);
    symbols.push(
      mountingHoleSymbolInstance({
        ref: st.ref,
        footprint: `MX_V2i:${st.kicadFootprint}`,
        x: hx,
        y: hy,
        projectName,
        instancePath,
        symUuid,
      }),
    );
  });

  const maxX = Math.max(
    startColX + Math.max(1, plan.cols.length) * colSpacing + 25.4,
    startColX + Math.min(plan.stabilizers.length, stabsPerRow) * 12.7 + 25.4,
  );
  const maxY =
    auxY + Math.ceil(plan.stabilizers.length / stabsPerRow) * 12.7 + 25.4;
  const paper = choosePaperSize(maxX, maxY);

  // Include only used symbols in (lib_symbols ...)
  const libSyms: string[] = [];
  if (plan.diodes.length > 0 && stdAssets.symbols["Device:D"]) {
    libSyms.push(indentBlock(stdAssets.symbols["Device:D"], 1));
  }
  if (plan.stabilizers.length > 0 && stdAssets.symbols["Mechanical:MountingHole"]) {
    libSyms.push(indentBlock(stdAssets.symbols["Mechanical:MountingHole"], 1));
  }
  if (plan.switches.length > 0 && stdAssets.symbols["Switch:SW_Push"]) {
    libSyms.push(indentBlock(stdAssets.symbols["Switch:SW_Push"], 1));
  }

  const matrixSch = `(kicad_sch
\t(version 20260306)
\t(generator "eeschema")
\t(generator_version "10.0")
\t(uuid "${sheetFileUuid}")
\t(paper "${paper}")
\t(lib_symbols
${libSyms.join("\n")}
\t)
${[...junctions, ...noConnects, ...wires, ...labels, ...symbols].join("\n")}
\t(sheet_instances
\t\t(path "/"
\t\t\t(page "1")
\t\t)
\t)
\t(embedded_fonts no)
)
`;

  return { matrixSch, matrixSheetUuid, symbolUuids };
}

function indentBlock(raw: string, extraTabs: number): string {
  const prefix = "\t".repeat(extraTabs);
  return raw
    .split("\n")
    .map((line) => `${prefix}${line}`)
    .join("\n");
}

/**
 * Generates the root `<project>.kicad_sch` referencing all active hierarchical subsheets
 * (USB, MCU, Matrix).
 */
export function generateRootSchematic(opts: {
  projectName: string;
  title: string;
  rootSchUuid: string;
  sheets: readonly GeneratedSheetInstanceMeta[];
}): string {
  const today = new Date().toISOString().slice(0, 10);
  const sheetBlocks = opts.sheets.map((s, idx) => {
    const x = 25.4;
    const y = 25.4 + idx * 31.75;
    return `\t(sheet
\t\t(at ${fmtNum(x)} ${fmtNum(y)})
\t\t(size 25.4 19.05)
\t\t(exclude_from_sim no)
\t\t(in_bom yes)
\t\t(on_board yes)
\t\t(dnp no)
\t\t(fields_autoplaced yes)
\t\t(stroke
\t\t\t(width 0.1524)
\t\t\t(type solid)
\t\t)
\t\t(fill
\t\t\t(color 0 0 0 0)
\t\t)
\t\t(uuid "${s.sheetUuid}")
\t\t(property "Sheetname" "${escapeStr(s.sheetName)}"
\t\t\t(at ${fmtNum(x)} ${fmtNum(y - 0.7116)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t\t(justify left bottom)
\t\t\t)
\t\t)
\t\t(property "Sheetfile" "${escapeStr(s.sheetFile)}"
\t\t\t(at ${fmtNum(x)} ${fmtNum(y + 19.6846)} 0)
\t\t\t(show_name no)
\t\t\t(do_not_autoplace no)
\t\t\t(effects
\t\t\t\t(font
\t\t\t\t\t(size 1.27 1.27)
\t\t\t\t)
\t\t\t\t(justify left top)
\t\t\t)
\t\t)
\t\t(instances
\t\t\t(project "${escapeStr(opts.projectName)}"
\t\t\t\t(path "/${opts.rootSchUuid}"
\t\t\t\t\t(page "${s.pageNumber}")
\t\t\t\t)
\t\t\t)
\t\t)
\t)`;
  });

  return `(kicad_sch
\t(version 20260306)
\t(generator "eeschema")
\t(generator_version "10.0")
\t(uuid "${opts.rootSchUuid}")
\t(paper "A4")
\t(title_block
\t\t(title "${escapeStr(opts.title)}")
\t\t(date "${today}")
\t\t(rev "1.0")
\t\t(company "Keyboard Planner (kbplan.ai03.com)")
\t)
\t(lib_symbols)
${sheetBlocks.join("\n")}
\t(sheet_instances
\t\t(path "/"
\t\t\t(page "1")
\t\t)
\t)
\t(embedded_fonts no)
)
`;
}

/**
 * Rewrites a template subsheet's `(instances (project "..." (path "/<oldRoot>/<oldSheet>" ...)))`
 * so reference annotations bind cleanly to the generated project's name and root/sheet UUIDs.
 */
export function rewriteTemplateSubsheet(
  template: TemplateSliceAsset,
  projectName: string,
  newRootSchUuid: string,
  newSheetUuid: string,
): string {
  const oldPath = `/${template.sourceRootUuid}/${template.sourceSheetUuid}`;
  const newPath = `/${newRootSchUuid}/${newSheetUuid}`;
  return template.schematic
    .replaceAll(`(project "keyboard"`, `(project "${escapeStr(projectName)}"`)
    .replaceAll(`(path "${oldPath}"`, `(path "${newPath}"`);
}
