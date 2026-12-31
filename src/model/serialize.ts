import { D, isValidDecimalStr, ONE, ZERO } from "../engine/decimal";
import { normalizeSwitchQuirks } from "./defaults";
import {
  ALL_DIODE_DIRECTIONS,
  ALL_DIODE_FOOTPRINTS,
  ALL_HOMING_TYPES,
  ALL_KEYTOP_SHADINGS,
  ALL_LEGEND_FONTS,
  ALL_LEGEND_POSITIONS,
  ALL_MCU_TEMPLATES,
  ALL_PCB_SIDES,
  ALL_PCB_SWITCH_FOOTPRINTS,
  ALL_SECONDARY_MODES,
  ALL_STABILIZER_TYPES,
  ALL_SWITCH_CUTOUT_STYLES,
  ALL_SWITCH_QUIRKS,
  ALL_SWITCH_TYPES,
  ALL_USB_TEMPLATES,
  CURRENT_SCHEMA_VERSION,
  TOOL_IDENTIFIER,
  type GridGeometry,
  type GroupNode,
  type KeyboardDocument,
  type KeycapSizeSettings,
  type KeyNode,
  type KeytopSettings,
  type LegendPosition,
  type LegendSlot,
  type LegendStyle,
  type NodeId,
  type PcbGenSettings,
  type SceneNode,
  type SecondaryElement,
  type SwitchQuirkId,
} from "./schema";

export type DeserializeResult =
  | { ok: true; document: KeyboardDocument }
  | { ok: false; error: string; looksLikeKle?: boolean };

export function serializeDocument(doc: KeyboardDocument): string {
  return JSON.stringify(doc, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isOneOf<T extends string>(value: unknown, allowed: readonly T[]): value is T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value);
}

function validatePositiveDecimal(value: unknown, field: string): string | null {
  if (!isValidDecimalStr(value)) return `${field} must be a valid decimal string`;
  if (D(value).lte(ZERO)) return `${field} must be greater than 0`;
  return null;
}

function validateNonNegativeDecimal(value: unknown, field: string): string | null {
  if (!isValidDecimalStr(value)) return `${field} must be a valid decimal string`;
  if (D(value).lt(ZERO)) return `${field} must be >= 0`;
  return null;
}

function validateNonNegativeInt(value: unknown, field: string): string | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    return `${field} must be a non-negative integer`;
  }
  return null;
}

function validatePcbGenSettings(raw: unknown): string | null {
  if (!isRecord(raw)) return "pcbGen must be an object";
  if (raw.mcuTemplate !== undefined && !isOneOf(raw.mcuTemplate, ALL_MCU_TEMPLATES)) {
    return "pcbGen.mcuTemplate is invalid";
  }
  if (raw.usbTemplate !== undefined && !isOneOf(raw.usbTemplate, ALL_USB_TEMPLATES)) {
    return "pcbGen.usbTemplate is invalid";
  }
  if (raw.diodeFootprint !== undefined && !isOneOf(raw.diodeFootprint, ALL_DIODE_FOOTPRINTS)) {
    return "pcbGen.diodeFootprint is invalid";
  }
  for (const k of [
    "edgeCutsEnabled",
    "useLocalGroupOrientation",
    "deduplicateSwitches",
    "deduplicateStabilizers",
  ] as const) {
    if (raw[k] !== undefined && typeof raw[k] !== "boolean") {
      return `pcbGen.${k} must be a boolean`;
    }
  }
  if (raw.edgeCutsPaddingMm !== undefined) {
    const err = validateNonNegativeDecimal(raw.edgeCutsPaddingMm, "pcbGen.edgeCutsPaddingMm");
    if (err) return err;
  }
  if (raw.diodePlacements !== undefined) {
    if (!isRecord(raw.diodePlacements)) return "pcbGen.diodePlacements must be an object";
    for (const [fpId, spec] of Object.entries(raw.diodePlacements)) {
      if (!isOneOf(fpId, ALL_PCB_SWITCH_FOOTPRINTS)) {
        return `pcbGen.diodePlacements has unknown switch footprint "${fpId}"`;
      }
      if (spec === undefined) continue;
      if (!isRecord(spec)) return `pcbGen.diodePlacements.${fpId} must be an object`;
      for (const dk of ["offsetXMm", "offsetYMm", "rotationDeg"] as const) {
        if (!isValidDecimalStr(spec[dk])) {
          return `pcbGen.diodePlacements.${fpId}.${dk} must be a valid decimal string`;
        }
      }
      if (!isOneOf(spec.side, ALL_PCB_SIDES)) {
        return `pcbGen.diodePlacements.${fpId}.side is invalid`;
      }
    }
  }
  return null;
}

function validateOpacity(value: unknown, field: string): string | null {
  if (!isValidDecimalStr(value)) return `${field} must be a valid decimal string`;
  const d = D(value);
  if (d.lt(ZERO) || d.gt(ONE)) return `${field} must be between 0 and 1`;
  return null;
}

function validateLegendStyle(raw: unknown, prefix: string): string | null {
  if (!isRecord(raw)) return `${prefix} must be an object`;
  if (raw.fontSize !== undefined) {
    const err = validatePositiveDecimal(raw.fontSize, `${prefix}.fontSize`);
    if (err) return err;
  }
  if (raw.color !== undefined && typeof raw.color !== "string") {
    return `${prefix}.color must be a string`;
  }
  return null;
}

function validateKeytopSettings(raw: unknown, prefix: string): string | null {
  if (!isRecord(raw)) return `${prefix} must be an object`;
  for (const k of ["sideInset", "topInset", "bottomInset", "cornerRadius"] as const) {
    if (raw[k] !== undefined) {
      const err = validateNonNegativeDecimal(raw[k], `${prefix}.${k}`);
      if (err) return err;
    }
  }
  if (raw.shading !== undefined && !isOneOf(raw.shading, ALL_KEYTOP_SHADINGS)) {
    return `${prefix}.shading is invalid`;
  }
  return null;
}

function validateKeycapSizeSettings(
  raw: unknown,
  prefix: string,
  requireAll: boolean,
): string | null {
  if (!isRecord(raw)) return `${prefix} must be an object`;
  for (const k of ["insetX", "insetY", "outerCornerRadius", "innerCornerRadius"] as const) {
    if (raw[k] !== undefined || requireAll) {
      const err = validateNonNegativeDecimal(raw[k], `${prefix}.${k}`);
      if (err) return err;
    }
  }
  for (const k of ["insetYLinked", "innerRadiusLinked"] as const) {
    if (raw[k] !== undefined || requireAll) {
      if (typeof raw[k] !== "boolean") return `${prefix}.${k} must be a boolean`;
    }
  }
  return null;
}

function validateGridGeometry(raw: unknown, prefix: string, requireAll: boolean): string | null {
  if (!isRecord(raw)) return `${prefix} must be an object`;
  for (const k of ["pitchX", "pitchY"] as const) {
    if (raw[k] !== undefined || requireAll) {
      const err = validatePositiveDecimal(raw[k], `${prefix}.${k}`);
      if (err) return err;
    }
  }
  return validateKeycapSizeSettings(raw, prefix, requireAll);
}

function validateSecondary(raw: unknown, prefix: string): string | null {
  if (!isRecord(raw)) return `${prefix} must be an object`;
  if (!isOneOf(raw.mode, ALL_SECONDARY_MODES)) return `${prefix}.mode is invalid`;
  for (const k of ["width", "height"] as const) {
    const err = validatePositiveDecimal(raw[k], `${prefix}.${k}`);
    if (err) return err;
  }
  for (const k of ["offsetX", "offsetY"] as const) {
    if (!isValidDecimalStr(raw[k])) return `${prefix}.${k} must be a valid decimal string`;
  }
  return null;
}

function validateGroupNode(raw: Record<string, unknown>, id: NodeId, isRoot: boolean): string | null {
  if (raw.id !== id) return `Group ${id} has mismatched id field`;
  if (isRoot && raw.parentId !== null) return `Root group ${id} must have parentId: null`;
  if (!isRoot && (typeof raw.parentId !== "string" || raw.parentId === "")) {
    return `Group ${id} must have a valid parentId`;
  }
  if (typeof raw.name !== "string") return `Group ${id} must have a string name`;
  if (typeof raw.locked !== "boolean") return `Group ${id}.locked must be a boolean`;
  if (!Array.isArray(raw.childIds) || !raw.childIds.every((c) => typeof c === "string")) {
    return `Group ${id}.childIds must be an array of node IDs`;
  }
  for (const k of [
    "parentOriginX",
    "parentOriginY",
    "rotationOriginX",
    "rotationOriginY",
    "rotationAngle",
  ] as const) {
    if (!isValidDecimalStr(raw[k])) return `Group ${id}.${k} must be a valid decimal string`;
  }
  if (typeof raw.ignoreCollisions !== "boolean") {
    return `Group ${id}.ignoreCollisions must be a boolean`;
  }
  if (typeof raw.ignoreForManufacturing !== "boolean") {
    return `Group ${id}.ignoreForManufacturing must be a boolean`;
  }
  const opErr = validateOpacity(raw.opacity, `Group ${id}.opacity`);
  if (opErr) return opErr;

  if (raw.geometry !== undefined || isRoot) {
    const geomErr = validateGridGeometry(raw.geometry, `Group ${id}.geometry`, isRoot);
    if (geomErr) return geomErr;
  }
  if (raw.keycapColor !== undefined && typeof raw.keycapColor !== "string") {
    return `Group ${id}.keycapColor must be a string`;
  }
  if (raw.legendFont !== undefined && !isOneOf(raw.legendFont, ALL_LEGEND_FONTS)) {
    return `Group ${id}.legendFont is invalid`;
  }
  if (raw.defaultLegendStyle !== undefined) {
    const err = validateLegendStyle(raw.defaultLegendStyle, `Group ${id}.defaultLegendStyle`);
    if (err) return err;
  }
  if (raw.positionLegendStyles !== undefined) {
    if (!isRecord(raw.positionLegendStyles)) {
      return `Group ${id}.positionLegendStyles must be an object`;
    }
    for (const [pos, style] of Object.entries(raw.positionLegendStyles)) {
      if (!isOneOf(pos, ALL_LEGEND_POSITIONS)) {
        return `Group ${id}.positionLegendStyles has unknown position "${pos}"`;
      }
      if (style !== undefined) {
        const err = validateLegendStyle(style, `Group ${id}.positionLegendStyles.${pos}`);
        if (err) return err;
      }
    }
  }
  if (raw.keytop !== undefined) {
    const err = validateKeytopSettings(raw.keytop, `Group ${id}.keytop`);
    if (err) return err;
  }
  if (raw.switchType !== undefined && !isOneOf(raw.switchType, ALL_SWITCH_TYPES)) {
    return `Group ${id}.switchType is invalid`;
  }
  if (
    raw.switchCutoutStyle !== undefined &&
    !isOneOf(raw.switchCutoutStyle, ALL_SWITCH_CUTOUT_STYLES)
  ) {
    return `Group ${id}.switchCutoutStyle is invalid`;
  }
  if (raw.switchRotation !== undefined && !isValidDecimalStr(raw.switchRotation)) {
    return `Group ${id}.switchRotation must be a valid decimal string`;
  }
  if (
    raw.pcbFootprintType !== undefined &&
    !isOneOf(raw.pcbFootprintType, ALL_PCB_SWITCH_FOOTPRINTS)
  ) {
    return `Group ${id}.pcbFootprintType is invalid`;
  }
  if (raw.stabilizerType !== undefined && !isOneOf(raw.stabilizerType, ALL_STABILIZER_TYPES)) {
    return `Group ${id}.stabilizerType is invalid`;
  }
  if (raw.stabilizerRotation !== undefined && !isValidDecimalStr(raw.stabilizerRotation)) {
    return `Group ${id}.stabilizerRotation must be a valid decimal string`;
  }
  if (raw.diodeDirection !== undefined && !isOneOf(raw.diodeDirection, ALL_DIODE_DIRECTIONS)) {
    return `Group ${id}.diodeDirection is invalid`;
  }
  return null;
}

function validateKeyNode(raw: Record<string, unknown>, id: NodeId): string | null {
  if (raw.id !== id) return `Key ${id} has mismatched id field`;
  if (typeof raw.parentId !== "string" || raw.parentId === "") {
    return `Key ${id} must have a valid parentId`;
  }
  if (typeof raw.locked !== "boolean") return `Key ${id}.locked must be a boolean`;
  for (const k of ["x", "y", "rotation"] as const) {
    if (!isValidDecimalStr(raw[k])) return `Key ${id}.${k} must be a valid decimal string`;
  }
  for (const k of ["width", "height"] as const) {
    const err = validatePositiveDecimal(raw[k], `Key ${id}.${k}`);
    if (err) return err;
  }
  if (raw.secondary !== undefined) {
    const err = validateSecondary(raw.secondary, `Key ${id}.secondary`);
    if (err) return err;
  }
  if (raw.keycapSize !== undefined) {
    const err = validateKeycapSizeSettings(raw.keycapSize, `Key ${id}.keycapSize`, false);
    if (err) return err;
  }
  if (typeof raw.ignoreCollisions !== "boolean") {
    return `Key ${id}.ignoreCollisions must be a boolean`;
  }
  if (typeof raw.ignoreForManufacturing !== "boolean") {
    return `Key ${id}.ignoreForManufacturing must be a boolean`;
  }
  const opErr = validateOpacity(raw.opacity, `Key ${id}.opacity`);
  if (opErr) return opErr;
  if (raw.keycapColor !== undefined && typeof raw.keycapColor !== "string") {
    return `Key ${id}.keycapColor must be a string`;
  }
  if (raw.legendFont !== undefined && !isOneOf(raw.legendFont, ALL_LEGEND_FONTS)) {
    return `Key ${id}.legendFont is invalid`;
  }
  if (raw.defaultLegendStyle !== undefined) {
    const err = validateLegendStyle(raw.defaultLegendStyle, `Key ${id}.defaultLegendStyle`);
    if (err) return err;
  }
  if (!isRecord(raw.legends)) return `Key ${id}.legends must be an object`;
  for (const [pos, slot] of Object.entries(raw.legends)) {
    if (!isOneOf(pos, ALL_LEGEND_POSITIONS)) {
      return `Key ${id}.legends has unknown position "${pos}"`;
    }
    if (slot === undefined) continue;
    if (!isRecord(slot) || typeof slot.text !== "string") {
      return `Key ${id}.legends.${pos} must be an object with string text`;
    }
    if (slot.fontSize !== undefined) {
      const err = validatePositiveDecimal(slot.fontSize, `Key ${id}.legends.${pos}.fontSize`);
      if (err) return err;
    }
    if (slot.color !== undefined && typeof slot.color !== "string") {
      return `Key ${id}.legends.${pos}.color must be a string`;
    }
  }
  if (raw.keytop !== undefined) {
    const err = validateKeytopSettings(raw.keytop, `Key ${id}.keytop`);
    if (err) return err;
  }
  if (!isOneOf(raw.homing, ALL_HOMING_TYPES)) {
    return `Key ${id}.homing is invalid`;
  }
  if (raw.switchType !== undefined && !isOneOf(raw.switchType, ALL_SWITCH_TYPES)) {
    return `Key ${id}.switchType is invalid`;
  }
  if (
    raw.switchCutoutStyle !== undefined &&
    !isOneOf(raw.switchCutoutStyle, ALL_SWITCH_CUTOUT_STYLES)
  ) {
    return `Key ${id}.switchCutoutStyle is invalid`;
  }
  if (raw.switchRotation !== undefined && !isValidDecimalStr(raw.switchRotation)) {
    return `Key ${id}.switchRotation must be a valid decimal string`;
  }
  if (
    raw.pcbFootprintType !== undefined &&
    !isOneOf(raw.pcbFootprintType, ALL_PCB_SWITCH_FOOTPRINTS)
  ) {
    return `Key ${id}.pcbFootprintType is invalid`;
  }
  if (raw.stabilizerType !== undefined && !isOneOf(raw.stabilizerType, ALL_STABILIZER_TYPES)) {
    return `Key ${id}.stabilizerType is invalid`;
  }
  if (raw.stabilizerRotation !== undefined && !isValidDecimalStr(raw.stabilizerRotation)) {
    return `Key ${id}.stabilizerRotation must be a valid decimal string`;
  }
  if (raw.disableAutoOrient !== undefined && typeof raw.disableAutoOrient !== "boolean") {
    return `Key ${id}.disableAutoOrient must be a boolean`;
  }
  if (raw.switchQuirks !== undefined) {
    if (
      !Array.isArray(raw.switchQuirks) ||
      !raw.switchQuirks.every((q) => isOneOf(q, ALL_SWITCH_QUIRKS))
    ) {
      return `Key ${id}.switchQuirks must be an array of valid switch quirk IDs`;
    }
  }
  if (raw.matrixRow !== undefined) {
    const err = validateNonNegativeInt(raw.matrixRow, `Key ${id}.matrixRow`);
    if (err) return err;
  }
  if (raw.matrixCol !== undefined) {
    const err = validateNonNegativeInt(raw.matrixCol, `Key ${id}.matrixCol`);
    if (err) return err;
  }
  return null;
}

export function deserializeDocument(rawText: string): DeserializeResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  // KLE JSON files are arrays of rows (with optional leading metadata object)
  if (Array.isArray(parsed)) {
    return {
      ok: false,
      error:
        'This file is not a Keyboard Planner JSON (it looks like a KLE layout array). Use "Import KLE JSON" from the Import dropdown instead.',
      looksLikeKle: true,
    };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: "Invalid document: expected a JSON object." };
  }

  if (parsed.tool !== TOOL_IDENTIFIER) {
    return {
      ok: false,
      error: `Unsupported JSON file: expected "tool": "${TOOL_IDENTIFIER}".`,
    };
  }

  if (parsed.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported schemaVersion: ${String(parsed.schemaVersion)} (expected ${CURRENT_SCHEMA_VERSION}).`,
    };
  }

  if (typeof parsed.name !== "string") {
    return { ok: false, error: "Invalid document: missing string name." };
  }

  if (parsed.canvasColor !== undefined && typeof parsed.canvasColor !== "string") {
    return { ok: false, error: "Invalid document: canvasColor must be a string." };
  }

  if (parsed.pcbGen !== undefined) {
    const pcbErr = validatePcbGenSettings(parsed.pcbGen);
    if (pcbErr) return { ok: false, error: `Invalid document: ${pcbErr}.` };
  }

  if (typeof parsed.rootGroupId !== "string" || parsed.rootGroupId === "") {
    return { ok: false, error: "Invalid document: missing rootGroupId." };
  }

  if (!isRecord(parsed.nodes)) {
    return { ok: false, error: "Invalid document: nodes must be an object map." };
  }

  const rootRaw = parsed.nodes[parsed.rootGroupId];
  if (!isRecord(rootRaw) || rootRaw.type !== "group") {
    return { ok: false, error: "Invalid document: rootGroupId must point to a group node." };
  }

  // Validate individual nodes
  for (const [id, nodeRaw] of Object.entries(parsed.nodes)) {
    if (!isRecord(nodeRaw)) {
      return { ok: false, error: `Node ${id} must be an object.` };
    }
    if (nodeRaw.type === "group") {
      const err = validateGroupNode(nodeRaw, id, id === parsed.rootGroupId);
      if (err) return { ok: false, error: err };
    } else if (nodeRaw.type === "key") {
      const err = validateKeyNode(nodeRaw, id);
      if (err) return { ok: false, error: err };
    } else {
      return { ok: false, error: `Node ${id} has invalid type "${String(nodeRaw.type)}".` };
    }
  }

  // Validate tree integrity (parent <-> child bidirectional consistency, no cycles, no orphans)
  const nodes = parsed.nodes as Record<NodeId, SceneNode>;
  const visited = new Set<NodeId>();

  const walk = (id: NodeId, expectedParent: NodeId | null): string | null => {
    if (visited.has(id)) {
      return `Cycle or duplicate child reference detected at node ${id}.`;
    }
    const node = nodes[id];
    if (!node) return `Missing referenced child node ${id}.`;
    if (node.parentId !== expectedParent) {
      return `Node ${id} has parentId "${String(node.parentId)}" but is referenced under "${String(expectedParent)}".`;
    }
    visited.add(id);
    if (node.type === "group") {
      for (const childId of node.childIds) {
        const err = walk(childId, id);
        if (err) return err;
      }
    }
    return null;
  };

  const treeErr = walk(parsed.rootGroupId, null);
  if (treeErr) return { ok: false, error: treeErr };

  if (visited.size !== Object.keys(nodes).length) {
    return {
      ok: false,
      error: "Document contains orphan nodes unreachable from the root group.",
    };
  }

  // Return a clean defensive copy of the validated document
  const cleanNodes: Record<NodeId, SceneNode> = {};
  for (const [id, node] of Object.entries(nodes)) {
    if (node.type === "group") {
      cleanNodes[id] = {
        ...node,
        childIds: [...node.childIds],
        geometry: node.geometry ? ({ ...node.geometry } as Partial<GridGeometry>) : undefined,
        defaultLegendStyle: node.defaultLegendStyle
          ? ({ ...node.defaultLegendStyle } as LegendStyle)
          : undefined,
        positionLegendStyles: node.positionLegendStyles
          ? (structuredClone(node.positionLegendStyles) as Partial<
              Record<LegendPosition, LegendStyle>
            >)
          : undefined,
        keytop: node.keytop ? ({ ...node.keytop } as Partial<KeytopSettings>) : undefined,
      } satisfies GroupNode;
    } else {
      const normalizedQuirks = normalizeSwitchQuirks(
        node.switchQuirks as readonly SwitchQuirkId[] | undefined,
      );
      cleanNodes[id] = {
        ...node,
        secondary: node.secondary ? ({ ...node.secondary } as SecondaryElement) : undefined,
        keycapSize: node.keycapSize
          ? ({ ...node.keycapSize } as Partial<KeycapSizeSettings>)
          : undefined,
        defaultLegendStyle: node.defaultLegendStyle
          ? ({ ...node.defaultLegendStyle } as LegendStyle)
          : undefined,
        legends: structuredClone(node.legends) as Partial<Record<LegendPosition, LegendSlot>>,
        keytop: node.keytop ? ({ ...node.keytop } as Partial<KeytopSettings>) : undefined,
        ...(node.disableAutoOrient !== undefined
          ? { disableAutoOrient: node.disableAutoOrient }
          : {}),
        ...(normalizedQuirks ? { switchQuirks: normalizedQuirks } : { switchQuirks: undefined }),
      } satisfies KeyNode;
      if (!normalizedQuirks) {
        delete (cleanNodes[id] as KeyNode).switchQuirks;
      }
    }
  }

  return {
    ok: true,
    document: {
      tool: TOOL_IDENTIFIER,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      name: parsed.name,
      ...(parsed.canvasColor !== undefined ? { canvasColor: parsed.canvasColor } : {}),
      ...(parsed.pcbGen !== undefined
        ? { pcbGen: structuredClone(parsed.pcbGen) as Partial<PcbGenSettings> }
        : {}),
      rootGroupId: parsed.rootGroupId,
      nodes: cleanNodes,
    },
  };
}
