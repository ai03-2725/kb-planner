import { D, ONE, clampDecimal, ZERO, type PrecDecimalValue } from "../engine/decimal";
import {
  DEFAULT_DIODE_DIRECTION,
  DEFAULT_GRID_GEOMETRY,
  DEFAULT_KEYCAP_COLOR,
  DEFAULT_KEYTOP_SETTINGS,
  DEFAULT_LEGEND_COLOR,
  DEFAULT_LEGEND_FONT,
  DEFAULT_LEGEND_FONT_SIZE,
  DEFAULT_PCB_SWITCH_FOOTPRINT,
  DEFAULT_STABILIZER_ROTATION,
  DEFAULT_STABILIZER_TYPE,
  DEFAULT_SWITCH_CUTOUT_STYLE,
  DEFAULT_SWITCH_ROTATION,
  DEFAULT_SWITCH_TYPE,
  isValidPcbSwitchFootprintForSwitch,
  isValidStabilizerTypeForSwitch,
  isValidSwitchCutoutStyleForSwitch,
} from "./defaults";
import {
  ALL_LEGEND_POSITIONS,
  type DecimalStr,
  type DiodeDirection,
  type GridGeometry,
  type GroupNode,
  type KeyboardDocument,
  type KeycapSizeSettings,
  type KeyNode,
  type KeytopSettings,
  type KeytopShading,
  type LegendFontId,
  type LegendPosition,
  type NodeId,
  type PcbSwitchFootprintId,
  type SceneNode,
  type StabilizerTypeId,
  type SwitchCutoutStyleId,
  type SwitchQuirkId,
  type SwitchType,
} from "./schema";

export interface InheritedValue<T> {
  value: T;
  /**
   * The ancestor group ID that supplied this value, or `null` if defined
   * directly on the inspected node (including the root group itself).
   */
  inheritedFrom: NodeId | null;
}

export interface ResolvedGridGeometry {
  pitchX: InheritedValue<DecimalStr>;
  pitchY: InheritedValue<DecimalStr>;
  insetX: InheritedValue<DecimalStr>;
  insetY: InheritedValue<DecimalStr>;
  insetYLinked: InheritedValue<boolean>;
  outerCornerRadius: InheritedValue<DecimalStr>;
  innerCornerRadius: InheritedValue<DecimalStr>;
  innerRadiusLinked: InheritedValue<boolean>;
  /** Effective values after applying linked-field rules. */
  effective: {
    pitchX: DecimalStr;
    pitchY: DecimalStr;
    insetX: DecimalStr;
    insetY: DecimalStr;
    outerCornerRadius: DecimalStr;
    innerCornerRadius: DecimalStr;
  };
}

export interface ResolvedKeytopSettings {
  sideInset: InheritedValue<DecimalStr>;
  topInset: InheritedValue<DecimalStr>;
  bottomInset: InheritedValue<DecimalStr>;
  cornerRadius: InheritedValue<DecimalStr>;
  shading: InheritedValue<KeytopShading>;
}

export interface ResolvedLegendSlot {
  position: LegendPosition;
  text: string;
  fontSize: InheritedValue<DecimalStr>;
  color: InheritedValue<string>;
}

export interface ResolvedManufacturingAttributes {
  switchType: InheritedValue<SwitchType>;
  switchCutoutStyle: InheritedValue<SwitchCutoutStyleId>;
  switchRotation: InheritedValue<DecimalStr>;
  pcbFootprintType: InheritedValue<PcbSwitchFootprintId>;
  stabilizerType: InheritedValue<StabilizerTypeId>;
  stabilizerRotation: InheritedValue<DecimalStr>;
  diodeDirection: InheritedValue<DiodeDirection>;
}

export interface ResolvedKeyAttributes {
  gridGeometry: ResolvedGridGeometry;
  keytop: ResolvedKeytopSettings;
  keycapColor: InheritedValue<string>;
  legendFont: InheritedValue<LegendFontId>;
  defaultLegendFontSize: InheritedValue<DecimalStr>;
  defaultLegendColor: InheritedValue<string>;
  legends: Record<LegendPosition, ResolvedLegendSlot>;
  effectiveOpacity: PrecDecimalValue;
  effectiveLocked: boolean;
  effectiveIgnoreCollisions: boolean;
  effectiveIgnoreForManufacturing: boolean;
  switchType: InheritedValue<SwitchType>;
  switchCutoutStyle: InheritedValue<SwitchCutoutStyleId>;
  switchRotation: InheritedValue<DecimalStr>;
  pcbFootprintType: InheritedValue<PcbSwitchFootprintId>;
  stabilizerType: InheritedValue<StabilizerTypeId>;
  stabilizerRotation: InheritedValue<DecimalStr>;
  diodeDirection: InheritedValue<DiodeDirection>;
  disableAutoOrient: boolean;
  switchQuirks: readonly SwitchQuirkId[];
}

/**
 * Returns the node chain from `nodeId` up to the root group (inclusive).
 */
export function getAncestorChain(doc: KeyboardDocument, nodeId: NodeId): SceneNode[] {
  const chain: SceneNode[] = [];
  const visited = new Set<NodeId>();
  let currentId: NodeId | null = nodeId;

  while (currentId !== null) {
    if (visited.has(currentId)) {
      throw new Error(`Cycle detected in document hierarchy at node ${currentId}`);
    }
    visited.add(currentId);
    const node: SceneNode | undefined = doc.nodes[currentId];
    if (!node) {
      throw new Error(`Missing node in document: ${currentId}`);
    }
    chain.push(node);
    currentId = node.parentId;
  }

  return chain;
}

/**
 * Returns ancestor groups from `groupId` (or `node.parentId` if key) up to root.
 */
export function getGroupChain(doc: KeyboardDocument, nodeId: NodeId): GroupNode[] {
  const chain = getAncestorChain(doc, nodeId);
  return chain.filter((n): n is GroupNode => n.type === "group");
}

function resolveFromChain<T>(
  nodes: readonly SceneNode[],
  selfId: NodeId,
  getter: (node: SceneNode) => T | undefined,
  fallback: T,
): InheritedValue<T> {
  for (const node of nodes) {
    const val = getter(node);
    if (val !== undefined) {
      return {
        value: val,
        inheritedFrom: node.id === selfId ? null : node.id,
      };
    }
  }
  return { value: fallback, inheritedFrom: null };
}

function resolveFromChainFiltered<T>(
  nodes: readonly SceneNode[],
  selfId: NodeId,
  getter: (node: SceneNode) => T | undefined,
  predicate: (val: T) => boolean,
  fallback: T,
): InheritedValue<T> {
  for (const node of nodes) {
    const val = getter(node);
    if (val !== undefined && predicate(val)) {
      return {
        value: val,
        inheritedFrom: node.id === selfId ? null : node.id,
      };
    }
  }
  return { value: fallback, inheritedFrom: null };
}

/**
 * Resolves inheritable manufacturing attributes for any node (key or group),
 * guarding `switchCutoutStyle` and `stabilizerType` against incompatible
 * ancestor values when `switchType` is overridden.
 */
export function resolveManufacturingAttributes(
  doc: KeyboardDocument,
  nodeId: NodeId,
): ResolvedManufacturingAttributes {
  const chain = getAncestorChain(doc, nodeId);
  const switchType = resolveFromChain(
    chain,
    nodeId,
    (n) => n.switchType,
    DEFAULT_SWITCH_TYPE,
  );
  const resolvedSwitch = switchType.value;

  const switchCutoutStyle = resolveFromChainFiltered(
    chain,
    nodeId,
    (n) => n.switchCutoutStyle,
    (val) => isValidSwitchCutoutStyleForSwitch(resolvedSwitch, val),
    DEFAULT_SWITCH_CUTOUT_STYLE[resolvedSwitch],
  );

  const switchRotation = resolveFromChain(
    chain,
    nodeId,
    (n) => n.switchRotation,
    DEFAULT_SWITCH_ROTATION,
  );

  const pcbFootprintType = resolveFromChainFiltered(
    chain,
    nodeId,
    (n) => n.pcbFootprintType,
    (val) => isValidPcbSwitchFootprintForSwitch(resolvedSwitch, val),
    DEFAULT_PCB_SWITCH_FOOTPRINT[resolvedSwitch],
  );

  const stabilizerType = resolveFromChainFiltered(
    chain,
    nodeId,
    (n) => n.stabilizerType,
    (val) => isValidStabilizerTypeForSwitch(resolvedSwitch, val),
    DEFAULT_STABILIZER_TYPE[resolvedSwitch],
  );

  const stabilizerRotation = resolveFromChain(
    chain,
    nodeId,
    (n) => n.stabilizerRotation,
    DEFAULT_STABILIZER_ROTATION,
  );

  const groups = getGroupChain(doc, nodeId);
  const diodeDirection = resolveFromChain(
    groups,
    nodeId,
    (n) => (n.type === "group" ? n.diodeDirection : undefined),
    DEFAULT_DIODE_DIRECTION,
  );

  return {
    switchType,
    switchCutoutStyle,
    switchRotation,
    pcbFootprintType,
    stabilizerType,
    stabilizerRotation,
    diodeDirection,
  };
}

export function resolveGridGeometry(
  doc: KeyboardDocument,
  nodeId: NodeId,
): ResolvedGridGeometry {
  const chain = getAncestorChain(doc, nodeId);
  const groups = getGroupChain(doc, nodeId);

  const pickPitch = <K extends "pitchX" | "pitchY">(key: K): InheritedValue<GridGeometry[K]> =>
    resolveFromChain<GridGeometry[K]>(
      groups,
      nodeId,
      (n) => (n.type === "group" ? n.geometry?.[key] : undefined),
      DEFAULT_GRID_GEOMETRY[key],
    );

  const pickKeycapSize = <K extends keyof KeycapSizeSettings>(
    key: K,
  ): InheritedValue<KeycapSizeSettings[K]> =>
    resolveFromChain<KeycapSizeSettings[K]>(
      chain,
      nodeId,
      (n) => (n.type === "key" ? n.keycapSize?.[key] : n.geometry?.[key]),
      DEFAULT_GRID_GEOMETRY[key],
    );

  const pitchX = pickPitch("pitchX");
  const pitchY = pickPitch("pitchY");
  const insetX = pickKeycapSize("insetX");
  const insetY = pickKeycapSize("insetY");
  const insetYLinked = pickKeycapSize("insetYLinked");
  const outerCornerRadius = pickKeycapSize("outerCornerRadius");
  const innerCornerRadius = pickKeycapSize("innerCornerRadius");
  const innerRadiusLinked = pickKeycapSize("innerRadiusLinked");

  return {
    pitchX,
    pitchY,
    insetX,
    insetY,
    insetYLinked,
    outerCornerRadius,
    innerCornerRadius,
    innerRadiusLinked,
    effective: {
      pitchX: pitchX.value,
      pitchY: pitchY.value,
      insetX: insetX.value,
      insetY: insetYLinked.value ? insetX.value : insetY.value,
      outerCornerRadius: outerCornerRadius.value,
      innerCornerRadius: innerRadiusLinked.value
        ? outerCornerRadius.value
        : innerCornerRadius.value,
    },
  };
}

export function resolveKeytopSettings(
  doc: KeyboardDocument,
  nodeId: NodeId,
): ResolvedKeytopSettings {
  const chain = getAncestorChain(doc, nodeId);
  const pick = <K extends keyof KeytopSettings>(key: K): InheritedValue<KeytopSettings[K]> =>
    resolveFromChain<KeytopSettings[K]>(
      chain,
      nodeId,
      (n) => n.keytop?.[key],
      DEFAULT_KEYTOP_SETTINGS[key],
    );

  return {
    sideInset: pick("sideInset"),
    topInset: pick("topInset"),
    bottomInset: pick("bottomInset"),
    cornerRadius: pick("cornerRadius"),
    shading: pick("shading"),
  };
}

export function resolveKeyAttributes(
  doc: KeyboardDocument,
  keyId: NodeId,
): ResolvedKeyAttributes {
  const node = doc.nodes[keyId];
  if (!node || node.type !== "key") {
    throw new Error(`Expected key node for id ${keyId}`);
  }
  const chain = getAncestorChain(doc, keyId);
  const gridGeometry = resolveGridGeometry(doc, keyId);
  const keytop = resolveKeytopSettings(doc, keyId);

  const keycapColor = resolveFromChain(
    chain,
    keyId,
    (n) => n.keycapColor,
    DEFAULT_KEYCAP_COLOR,
  );
  const legendFont = resolveFromChain(
    chain,
    keyId,
    (n) => n.legendFont,
    DEFAULT_LEGEND_FONT,
  );
  const defaultLegendFontSize = resolveFromChain(
    chain,
    keyId,
    (n) => n.defaultLegendStyle?.fontSize,
    DEFAULT_LEGEND_FONT_SIZE,
  );
  const defaultLegendColor = resolveFromChain(
    chain,
    keyId,
    (n) => n.defaultLegendStyle?.color,
    DEFAULT_LEGEND_COLOR,
  );
  const manufacturing = resolveManufacturingAttributes(doc, keyId);
  const switchType = manufacturing.switchType;

  // Multiplicative opacity from root down to key (clamped to [0, 1])
  let effectiveOpacity = ONE;
  for (const n of chain) {
    effectiveOpacity = effectiveOpacity.times(clampDecimal(D(n.opacity), ZERO, ONE));
  }

  let effectiveLocked = false;
  let effectiveIgnoreCollisions = false;
  let effectiveIgnoreForManufacturing = false;

  for (const n of chain) {
    if (n.locked) effectiveLocked = true;
    if (n.ignoreCollisions) effectiveIgnoreCollisions = true;
    // Root group does not apply ignoreForManufacturing
    if (n.type === "key" || n.parentId !== null) {
      if (n.ignoreForManufacturing) effectiveIgnoreForManufacturing = true;
    }
  }

  const legends = {} as Record<LegendPosition, ResolvedLegendSlot>;
  for (const pos of ALL_LEGEND_POSITIONS) {
    const slot = (node as KeyNode).legends[pos];

    // Resolution order for per-position fontSize & color:
    // 1. Key's per-position slot override
    // 2. Nearest ancestor group's per-position style override
    // 3. Key's own defaultLegendStyle -> ancestor defaultLegendStyle -> fallback
    const posFontSize = resolveLegendPositionField(
      chain,
      keyId,
      pos,
      "fontSize",
      defaultLegendFontSize,
    );
    const posColor = resolveLegendPositionField(
      chain,
      keyId,
      pos,
      "color",
      defaultLegendColor,
    );

    legends[pos] = {
      position: pos,
      text: slot?.text ?? "",
      fontSize: posFontSize,
      color: posColor,
    };
  }

  return {
    gridGeometry,
    keytop,
    keycapColor,
    legendFont,
    defaultLegendFontSize,
    defaultLegendColor,
    legends,
    effectiveOpacity,
    effectiveLocked,
    effectiveIgnoreCollisions,
    effectiveIgnoreForManufacturing,
    switchType,
    switchCutoutStyle: manufacturing.switchCutoutStyle,
    switchRotation: manufacturing.switchRotation,
    pcbFootprintType: manufacturing.pcbFootprintType,
    stabilizerType: manufacturing.stabilizerType,
    stabilizerRotation: manufacturing.stabilizerRotation,
    diodeDirection: manufacturing.diodeDirection,
    disableAutoOrient: Boolean(node.disableAutoOrient),
    switchQuirks: node.switchQuirks ? [...node.switchQuirks] : [],
  };
}

function resolveLegendPositionField<K extends "fontSize" | "color">(
  chain: readonly SceneNode[],
  keyId: NodeId,
  pos: LegendPosition,
  field: K,
  defaultResolved: InheritedValue<string>,
): InheritedValue<string> {
  // Check key's own slot first
  const keyNode = chain[0];
  if (keyNode && keyNode.type === "key") {
    const slotVal = keyNode.legends[pos]?.[field];
    if (slotVal !== undefined) {
      return { value: slotVal, inheritedFrom: null };
    }
    const keyDefault = keyNode.defaultLegendStyle?.[field];
    if (keyDefault !== undefined) {
      return { value: keyDefault, inheritedFrom: null };
    }
  }

  // Walk ancestor groups: prefer position-specific style before falling back to group default
  for (let i = 1; i < chain.length; i += 1) {
    const group = chain[i];
    if (!group || group.type !== "group") continue;
    const posVal = group.positionLegendStyles?.[pos]?.[field];
    if (posVal !== undefined) {
      return { value: posVal, inheritedFrom: group.id };
    }
  }

  return defaultResolved;
}

/**
 * Checks whether `ancestorId` is equal to or an ancestor of `nodeId`.
 */
export function isDescendantOrSelf(
  doc: KeyboardDocument,
  nodeId: NodeId,
  ancestorId: NodeId,
): boolean {
  const chain = getAncestorChain(doc, nodeId);
  return chain.some((n) => n.id === ancestorId);
}

/**
 * Collects all descendant key IDs under a group (depth-first).
 */
export function collectDescendantKeyIds(doc: KeyboardDocument, groupId: NodeId): NodeId[] {
  const result: NodeId[] = [];
  const visit = (id: NodeId) => {
    const node = doc.nodes[id];
    if (!node) return;
    if (node.type === "key") {
      result.push(node.id);
      return;
    }
    for (const childId of node.childIds) {
      visit(childId);
    }
  };
  visit(groupId);
  return result;
}
