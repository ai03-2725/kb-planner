import { createMemo, createSignal, For, Show } from "solid-js";
import { clampDecimal, D, normalizeAngleDeg, ONE, toDecimalStr, ZERO } from "../../engine/decimal";
import { LEGEND_FONT_CATALOG } from "../../fonts/fontStacks";
import {
  isValidPcbSwitchFootprintForSwitch,
  isValidStabilizerTypeForSwitch,
  isValidSwitchCutoutStyleForSwitch,
  KEYCAP_INSET_PRESETS,
  KEYTOP_PRESETS,
  normalizeSwitchQuirks,
} from "../../model/defaults";
import {
  resolveGridGeometry,
  resolveKeyAttributes,
  resolveKeytopSettings,
  resolveManufacturingAttributes,
} from "../../model/resolve";
import {
  ALL_DIODE_DIRECTIONS,
  ALL_HOMING_TYPES,
  ALL_KEYTOP_SHADINGS,
  ALL_LEGEND_POSITIONS,
  ALL_SECONDARY_MODES,
  ALL_SWITCH_TYPES,
  type DecimalStr,
  type DetailsTab,
  type DiodeDirection,
  type GroupNode,
  type HomingType,
  type KeycapSizeSettings,
  type KeyNode,
  type KeytopShading,
  type LegendFontId,
  type LegendPosition,
  type PcbSwitchFootprintId,
  type SceneNode,
  type SecondaryMode,
  type StabilizerTypeId,
  type SwitchCutoutStyleId,
  type SwitchQuirkId,
  type SwitchType,
} from "../../model/schema";
import {
  getDefaultPcbSwitchFootprint,
  getPcbSwitchFootprintsForSwitch,
} from "../../pcb/catalog";
import {
  getDefaultStabilizerType,
  getDefaultSwitchCutoutStyle,
  getStabilizersForSwitch,
  getSwitchCutoutStylesForSwitch,
  SWITCH_QUIRK_CATALOG,
} from "../../plate/catalog";
import { editorStore } from "../../state/editorStore";
import { Checkbox } from "../primitives/Checkbox";
import { ColorInput } from "../primitives/ColorInput";
import { DecimalInput } from "../primitives/DecimalInput";
import { FieldWrapper } from "../primitives/FieldWrapper";
import { QuirksMultiSelect } from "../primitives/QuirksMultiSelect";
import { RichSelect } from "../primitives/RichSelect";
import { Select } from "../primitives/Select";
import { UnicodeGlyphPicker } from "../primitives/UnicodeGlyphPicker";

const MIXED_SELECTION_TOOLTIP =
  "This setting cannot be applied to keys and groups simultaneously";

interface AggregatedField<T> {
  mixed: boolean;
  value: T | undefined;
  inherited: boolean;
  canRevert: boolean;
}

function aggregatePlain<T>(
  nodes: readonly SceneNode[],
  getter: (n: SceneNode) => T,
): { mixed: boolean; value: T | undefined } {
  if (nodes.length === 0) return { mixed: false, value: undefined };
  const first = getter(nodes[0]!);
  for (let i = 1; i < nodes.length; i += 1) {
    if (getter(nodes[i]!) !== first) {
      return { mixed: true, value: undefined };
    }
  }
  return { mixed: false, value: first };
}

function aggregateInherited<T>(
  nodes: readonly SceneNode[],
  getter: (n: SceneNode) => { value: T; inheritedFrom: string | null },
  canNodeRevert: (n: SceneNode) => boolean,
): AggregatedField<T> {
  if (nodes.length === 0) {
    return { mixed: false, value: undefined, inherited: false, canRevert: false };
  }
  const resolved = nodes.map((n) => ({
    res: getter(n),
    revertable: canNodeRevert(n),
  }));
  const firstVal = resolved[0]!.res.value;
  const mixed = resolved.some((r) => r.res.value !== firstVal);
  const allInherited = resolved.every((r) => r.res.inheritedFrom !== null);
  const anyOverridden = resolved.some(
    (r) => r.res.inheritedFrom === null && r.revertable,
  );
  return {
    mixed,
    value: mixed ? undefined : firstVal,
    inherited: allInherited,
    canRevert: anyOverridden,
  };
}

const LEGEND_LABELS: Record<LegendPosition, string> = {
  "top-left": "TL",
  "top-center": "TC",
  "top-right": "TR",
  "center-left": "CL",
  "center-center": "CC",
  "center-right": "CR",
  "bottom-left": "BL",
  "bottom-center": "BC",
  "bottom-right": "BR",
  "front-left": "FL",
  "front-center": "FC",
  "front-right": "FR",
};

export function DetailsPane() {
  const [activeLegendSlot, setActiveLegendSlot] = createSignal<LegendPosition>("top-left");

  const isFallbackToActiveGroup = () => editorStore.selectedIds().length === 0;

  const inspectedIds = createMemo(() => {
    const sel = editorStore.selectedIds();
    return sel.length > 0 ? sel : [editorStore.activeGroupId()];
  });

  const selectedNodes = createMemo(() => {
    const d = editorStore.doc();
    return inspectedIds()
      .map((id) => d.nodes[id])
      .filter((n): n is SceneNode => n !== undefined);
  });

  const selectedKeys = createMemo(() =>
    selectedNodes().filter((n): n is KeyNode => n.type === "key"),
  );
  const selectedGroups = createMemo(() =>
    selectedNodes().filter((n): n is GroupNode => n.type === "group"),
  );

  const hasKeys = () => selectedKeys().length > 0;
  const hasGroups = () => selectedGroups().length > 0;
  const isMixedType = () => hasKeys() && hasGroups();
  const keysOnly = () => hasKeys() && !hasGroups();
  const groupsOnly = () => hasGroups() && !hasKeys();
  const includesRoot = () => selectedGroups().some((g) => g.parentId === null);

  const activeTab = () => editorStore.preferences().activeDetailsTab;
  const setTab = (tab: DetailsTab) => editorStore.updatePreferences({ activeDetailsTab: tab });

  const moveStep = () => editorStore.preferences().nudgeStepU;
  const angleStep = () => editorStore.preferences().angleStepDeg;

  const stepPositive = (current: DecimalStr, delta: DecimalStr): DecimalStr => {
    const next = D(current).plus(D(delta));
    return next.gt(ZERO) ? toDecimalStr(next) : current;
  };

  const stepPlain = (current: DecimalStr, delta: DecimalStr): DecimalStr =>
    toDecimalStr(D(current).plus(D(delta)));

  const stepAngle = (current: DecimalStr, delta: DecimalStr): DecimalStr =>
    toDecimalStr(normalizeAngleDeg(D(current).plus(D(delta))));

  const stepOpacity = (current: DecimalStr, delta: DecimalStr): DecimalStr =>
    toDecimalStr(clampDecimal(D(current).plus(D(delta)), ZERO, ONE));

  const mutateSelected = (
    fn: (node: SceneNode) => void,
    label: string,
    coalesceKey?: string,
  ) => {
    const ids = inspectedIds();
    if (ids.length === 0) return;
    editorStore.mutateDocument(
      (draft) => {
        for (const id of ids) {
          const n = draft.nodes[id];
          if (n) fn(n);
        }
      },
      label,
      coalesceKey,
    );
  };

  const lockAgg = createMemo(() =>
    aggregatePlain(
      selectedNodes().filter((n) => n.parentId !== null),
      (n) => n.locked,
    ),
  );

  const ignoreCollisionsAgg = createMemo(() =>
    aggregatePlain(selectedNodes(), (n) => n.ignoreCollisions),
  );

  const opacityAgg = createMemo(() =>
    aggregatePlain(selectedNodes(), (n) => n.opacity),
  );

  const keycapColorAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<string>(
      selectedNodes(),
      (n) => {
        if (n.type === "key") return resolveKeyAttributes(d, n.id).keycapColor;
        // Walk up group chain for group color
        let curr: SceneNode | undefined = n;
        while (curr) {
          if (curr.keycapColor !== undefined) {
            return {
              value: curr.keycapColor,
              inheritedFrom: curr.id === n.id ? null : curr.id,
            };
          }
          curr = curr.parentId ? d.nodes[curr.parentId] : undefined;
        }
        return { value: "#e2e6ec", inheritedFrom: null };
      },
      (n) => n.parentId !== null,
    );
  });

  const legendFontAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<LegendFontId>(
      selectedNodes(),
      (n) => {
        if (n.type === "key") return resolveKeyAttributes(d, n.id).legendFont;
        let curr: SceneNode | undefined = n;
        while (curr) {
          if (curr.legendFont !== undefined) {
            return {
              value: curr.legendFont,
              inheritedFrom: curr.id === n.id ? null : curr.id,
            };
          }
          curr = curr.parentId ? d.nodes[curr.parentId] : undefined;
        }
        return { value: "google-sans-flex", inheritedFrom: null };
      },
      (n) => n.parentId !== null,
    );
  });

  const defaultLegendSizeAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<DecimalStr>(
      selectedNodes(),
      (n) => {
        if (n.type === "key") return resolveKeyAttributes(d, n.id).defaultLegendFontSize;
        let curr: SceneNode | undefined = n;
        while (curr) {
          if (curr.defaultLegendStyle?.fontSize !== undefined) {
            return {
              value: curr.defaultLegendStyle.fontSize,
              inheritedFrom: curr.id === n.id ? null : curr.id,
            };
          }
          curr = curr.parentId ? d.nodes[curr.parentId] : undefined;
        }
        return { value: "3.4", inheritedFrom: null };
      },
      (n) => n.parentId !== null,
    );
  });

  const defaultLegendColorAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<string>(
      selectedNodes(),
      (n) => {
        if (n.type === "key") return resolveKeyAttributes(d, n.id).defaultLegendColor;
        let curr: SceneNode | undefined = n;
        while (curr) {
          if (curr.defaultLegendStyle?.color !== undefined) {
            return {
              value: curr.defaultLegendStyle.color,
              inheritedFrom: curr.id === n.id ? null : curr.id,
            };
          }
          curr = curr.parentId ? d.nodes[curr.parentId] : undefined;
        }
        return { value: "#1e2430", inheritedFrom: null };
      },
      (n) => n.parentId !== null,
    );
  });

  const keytopAgg = createMemo(() => {
    const d = editorStore.doc();
    const nodes = selectedNodes();
    const canRev = (n: SceneNode) => n.parentId !== null;
    return {
      sideInset: aggregateInherited(nodes, (n) => resolveKeytopSettings(d, n.id).sideInset, canRev),
      topInset: aggregateInherited(nodes, (n) => resolveKeytopSettings(d, n.id).topInset, canRev),
      bottomInset: aggregateInherited(nodes, (n) => resolveKeytopSettings(d, n.id).bottomInset, canRev),
      cornerRadius: aggregateInherited(
        nodes,
        (n) => resolveKeytopSettings(d, n.id).cornerRadius,
        canRev,
      ),
      shading: aggregateInherited(nodes, (n) => resolveKeytopSettings(d, n.id).shading, canRev),
    };
  });

  const switchTypeAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<SwitchType>(
      selectedNodes(),
      (n) => resolveManufacturingAttributes(d, n.id).switchType,
      (n) => n.parentId !== null,
    );
  });

  const switchCutoutStyleAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<SwitchCutoutStyleId>(
      selectedNodes(),
      (n) => resolveManufacturingAttributes(d, n.id).switchCutoutStyle,
      (n) => n.parentId !== null && n.switchCutoutStyle !== undefined,
    );
  });

  const switchRotationAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<DecimalStr>(
      selectedNodes(),
      (n) => resolveManufacturingAttributes(d, n.id).switchRotation,
      (n) => n.parentId !== null && n.switchRotation !== undefined,
    );
  });

  const pcbFootprintAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<PcbSwitchFootprintId>(
      selectedNodes(),
      (n) => resolveManufacturingAttributes(d, n.id).pcbFootprintType,
      (n) => n.parentId !== null && n.pcbFootprintType !== undefined,
    );
  });

  const diodeDirectionAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<DiodeDirection>(
      selectedGroups(),
      (n) => resolveManufacturingAttributes(d, n.id).diodeDirection,
      (n) => n.parentId !== null && n.type === "group" && n.diodeDirection !== undefined,
    );
  });

  const matrixRowAgg = createMemo(() =>
    aggregatePlain(selectedKeys(), (n) => (n as KeyNode).matrixRow),
  );
  const matrixColAgg = createMemo(() =>
    aggregatePlain(selectedKeys(), (n) => (n as KeyNode).matrixCol),
  );

  const stabilizerTypeAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<StabilizerTypeId>(
      selectedNodes(),
      (n) => resolveManufacturingAttributes(d, n.id).stabilizerType,
      (n) => n.parentId !== null && n.stabilizerType !== undefined,
    );
  });

  const stabilizerRotationAgg = createMemo(() => {
    const d = editorStore.doc();
    return aggregateInherited<DecimalStr>(
      selectedNodes(),
      (n) => resolveManufacturingAttributes(d, n.id).stabilizerRotation,
      (n) => n.parentId !== null && n.stabilizerRotation !== undefined,
    );
  });

  const disableAutoOrientAgg = createMemo(() =>
    aggregatePlain(selectedKeys(), (n) => Boolean((n as KeyNode).disableAutoOrient)),
  );

  const switchQuirksState = createMemo(() => {
    const keys = selectedKeys();
    const d = editorStore.doc();
    const applicableIds = new Set<SwitchQuirkId>();
    const counts = new Map<SwitchQuirkId, number>();

    for (const key of keys) {
      const attrs = resolveKeyAttributes(d, key.id);
      const widthU = D(key.width);
      const heightU = D(key.height);
      const autoOriented = !attrs.disableAutoOrient && heightU.gt(widthU);

      for (const def of SWITCH_QUIRK_CATALOG) {
        if (
          def.isApplicable({
            switchType: attrs.switchType.value,
            widthU,
            heightU,
            autoOriented,
            secondary: key.secondary,
          })
        ) {
          applicableIds.add(def.id);
        }
      }

      for (const q of attrs.switchQuirks) {
        counts.set(q, (counts.get(q) ?? 0) + 1);
      }
    }

    const selectedIds: SwitchQuirkId[] = [];
    const indeterminateIds = new Set<SwitchQuirkId>();
    for (const [q, count] of counts.entries()) {
      if (count === keys.length) {
        selectedIds.push(q);
      } else {
        indeterminateIds.add(q);
      }
    }
    selectedIds.sort();

    return {
      selectedIds,
      indeterminateIds,
      mixed: indeterminateIds.size > 0,
      applicableIds,
    };
  });

  const availableSwitchCutoutStyles = createMemo(() => {
    const st = switchTypeAgg();
    if (st.mixed || !st.value) return [];
    return getSwitchCutoutStylesForSwitch(st.value);
  });

  const availablePcbFootprints = createMemo(() => {
    const st = switchTypeAgg();
    if (st.mixed || !st.value) return [];
    return getPcbSwitchFootprintsForSwitch(st.value);
  });

  const availableStabilizers = createMemo(() => {
    const st = switchTypeAgg();
    if (st.mixed || !st.value) return [];
    return getStabilizersForSwitch(st.value);
  });

  const ignoreMfgAgg = createMemo(() =>
    aggregatePlain(
      selectedNodes().filter((n) => n.parentId !== null),
      (n) => n.ignoreForManufacturing,
    ),
  );

  // Key-specific aggregations
  const keyX = createMemo(() => aggregatePlain(selectedKeys(), (n) => (n as KeyNode).x));
  const keyY = createMemo(() => aggregatePlain(selectedKeys(), (n) => (n as KeyNode).y));
  const keyW = createMemo(() => aggregatePlain(selectedKeys(), (n) => (n as KeyNode).width));
  const keyH = createMemo(() => aggregatePlain(selectedKeys(), (n) => (n as KeyNode).height));
  const keyRot = createMemo(() => aggregatePlain(selectedKeys(), (n) => (n as KeyNode).rotation));
  const keyHoming = createMemo(() => aggregatePlain(selectedKeys(), (n) => (n as KeyNode).homing));
  const keyHasSecondary = createMemo(() =>
    aggregatePlain(selectedKeys(), (n) => (n as KeyNode).secondary !== undefined),
  );
  const keySecMode = createMemo(() =>
    aggregatePlain(selectedKeys(), (n) => (n as KeyNode).secondary?.mode ?? "keytop"),
  );
  const keySecW = createMemo(() =>
    aggregatePlain(selectedKeys(), (n) => (n as KeyNode).secondary?.width ?? "1"),
  );
  const keySecH = createMemo(() =>
    aggregatePlain(selectedKeys(), (n) => (n as KeyNode).secondary?.height ?? "1"),
  );
  const keySecOX = createMemo(() =>
    aggregatePlain(selectedKeys(), (n) => (n as KeyNode).secondary?.offsetX ?? "0"),
  );
  const keySecOY = createMemo(() =>
    aggregatePlain(selectedKeys(), (n) => (n as KeyNode).secondary?.offsetY ?? "0"),
  );

  // Group-specific aggregations
  const grpName = createMemo(() => aggregatePlain(selectedGroups(), (n) => (n as GroupNode).name));
  const grpOriginX = createMemo(() =>
    aggregatePlain(selectedGroups(), (n) => (n as GroupNode).parentOriginX),
  );
  const grpOriginY = createMemo(() =>
    aggregatePlain(selectedGroups(), (n) => (n as GroupNode).parentOriginY),
  );
  const grpRotOriginX = createMemo(() =>
    aggregatePlain(selectedGroups(), (n) => (n as GroupNode).rotationOriginX),
  );
  const grpRotOriginY = createMemo(() =>
    aggregatePlain(selectedGroups(), (n) => (n as GroupNode).rotationOriginY),
  );
  const grpRotAngle = createMemo(() =>
    aggregatePlain(selectedGroups(), (n) => (n as GroupNode).rotationAngle),
  );
  const grpGeomAgg = createMemo(() => {
    const d = editorStore.doc();
    const grps = selectedGroups();
    const canRev = (n: SceneNode) => n.parentId !== null;
    return {
      pitchX: aggregateInherited(grps, (n) => resolveGridGeometry(d, n.id).pitchX, canRev),
      pitchY: aggregateInherited(grps, (n) => resolveGridGeometry(d, n.id).pitchY, canRev),
    };
  });

  // Shared per-group / per-key Keycap Size & Fillet settings
  const keycapSizeAgg = createMemo(() => {
    const d = editorStore.doc();
    const nodes = selectedNodes();
    const canRev = (n: SceneNode) => n.parentId !== null;
    return {
      insetX: aggregateInherited(nodes, (n) => resolveGridGeometry(d, n.id).insetX, canRev),
      insetY: aggregateInherited(
        nodes,
        (n) => {
          const g = resolveGridGeometry(d, n.id);
          return { value: g.effective.insetY, inheritedFrom: g.insetY.inheritedFrom };
        },
        canRev,
      ),
      insetYLinked: aggregateInherited(
        nodes,
        (n) => resolveGridGeometry(d, n.id).insetYLinked,
        canRev,
      ),
      outerCornerRadius: aggregateInherited(
        nodes,
        (n) => resolveGridGeometry(d, n.id).outerCornerRadius,
        canRev,
      ),
      innerCornerRadius: aggregateInherited(
        nodes,
        (n) => {
          const g = resolveGridGeometry(d, n.id);
          return {
            value: g.effective.innerCornerRadius,
            inheritedFrom: g.innerCornerRadius.inheritedFrom,
          };
        },
        canRev,
      ),
      innerRadiusLinked: aggregateInherited(
        nodes,
        (n) => resolveGridGeometry(d, n.id).innerRadiusLinked,
        canRev,
      ),
    };
  });

  const patchSelectedKeycapSize = (
    patch: Partial<KeycapSizeSettings>,
    label: string,
  ) => {
    mutateSelected((n) => {
      if (n.type === "key") {
        n.keycapSize = { ...(n.keycapSize ?? {}), ...patch };
      } else {
        n.geometry = { ...(n.geometry ?? {}), ...patch };
      }
    }, label);
  };

  const resetSelectedKeycapSizeFields = (
    fields: (keyof KeycapSizeSettings)[],
    label: string,
  ) => {
    mutateSelected((n) => {
      if (n.parentId === null) return;
      if (n.type === "key" && n.keycapSize) {
        for (const f of fields) delete n.keycapSize[f];
        if (Object.keys(n.keycapSize).length === 0) delete n.keycapSize;
      } else if (n.type === "group" && n.geometry) {
        for (const f of fields) delete n.geometry[f];
      }
    }, label);
  };

  const selectionSummary = () => {
    if (isFallbackToActiveGroup()) {
      const grp = selectedGroups()[0];
      if (!grp) return "No selection";
      const scope = grp.parentId === null ? "Root" : "Active Group";
      return `No selection — editing ${grp.name} (${scope})`;
    }
    const kCount = selectedKeys().length;
    const gCount = selectedGroups().length;
    if (kCount === 0 && gCount === 0) return "No selection";
    if (kCount > 0 && gCount > 0) return `${kCount} key(s) + ${gCount} group(s) (Mixed)`;
    if (kCount === 1) return "1 Key selected";
    if (kCount > 1) return `${kCount} Keys selected`;
    if (gCount === 1) return `Group: ${selectedGroups()[0]!.name}`;
    return `${gCount} Groups selected`;
  };

  const renderLegendEditor = () => {
    const slot = () => activeLegendSlot();
    const keys = () => selectedKeys();
    const textAgg = createMemo(() =>
      aggregatePlain(keys(), (n) => (n as KeyNode).legends[slot()]?.text ?? ""),
    );
    const slotColorAgg = createMemo(() => {
      const d = editorStore.doc();
      const s = slot();
      return aggregateInherited(
        keys(),
        (n) => resolveKeyAttributes(d, n.id).legends[s].color,
        (n) => (n as KeyNode).legends[s]?.color !== undefined,
      );
    });
    const slotSizeAgg = createMemo(() => {
      const d = editorStore.doc();
      const s = slot();
      return aggregateInherited(
        keys(),
        (n) => resolveKeyAttributes(d, n.id).legends[s].fontSize,
        (n) => (n as KeyNode).legends[s]?.fontSize !== undefined,
      );
    });

    return (
      <div
        class={`flex flex-col gap-2 border-l border-border pl-4 ${isMixedType() ? "opacity-55" : ""}`}
        title={isMixedType() ? MIXED_SELECTION_TOOLTIP : undefined}
      >
        <div class="flex items-center justify-between">
          <span class="text-[11px] font-semibold text-text">Legends (12 Positions)</span>
          <span class="text-[10px] text-text-muted">Slot: {slot()}</span>
        </div>
        <div class="flex gap-3">
          {/* 4x3 compact slot matrix (top, center, bottom, front) */}
          <div class="grid grid-cols-3 gap-1">
            <For each={ALL_LEGEND_POSITIONS}>
              {(pos) => {
                const hasText = () =>
                  keys().some((k) => Boolean(k.legends[pos]?.text));
                return (
                  <button
                    type="button"
                    disabled={isMixedType()}
                    onClick={() => setActiveLegendSlot(pos)}
                    class={`h-6 w-9 rounded-[4px] border text-[10px] font-medium transition-colors disabled:cursor-not-allowed ${
                      slot() === pos
                        ? "border-control-active bg-control-active text-control-active-fg"
                        : hasText()
                          ? "border-border-strong bg-input text-text"
                          : "border-border bg-control text-text-muted hover:bg-control-hover hover:text-text"
                    }`}
                  >
                    {LEGEND_LABELS[pos]}
                  </button>
                );
              }}
            </For>
          </div>

          <div class="flex w-56 flex-col gap-2">
            <FieldWrapper label={`Text (${slot()})`} disabled={isMixedType()} disabledReason={MIXED_SELECTION_TOOLTIP}>
              <div class="flex items-start gap-1">
                <textarea
                  rows={2}
                  disabled={isMixedType()}
                  value={textAgg().mixed ? "" : (textAgg().value ?? "")}
                  placeholder={textAgg().mixed ? "Mixed" : "Legend (Enter or \\n for newline)"}
                  onInput={(e) => {
                    const val = e.currentTarget.value;
                    const s = slot();
                    mutateSelected(
                      (n) => {
                        if (n.type !== "key") return;
                        const prev = n.legends[s];
                        n.legends[s] = { ...(prev ?? { text: "" }), text: val };
                      },
                      "Edit legend text",
                      `legend-text-${s}`,
                    );
                  }}
                  class="w-full resize-none rounded-[4px] border border-border bg-input px-2 py-1 text-xs leading-tight text-text focus:border-selection focus:outline-none disabled:cursor-not-allowed disabled:border-transparent disabled:bg-control-disabled disabled:text-text-disabled"
                />
                <UnicodeGlyphPicker
                  disabled={isMixedType()}
                  onSelect={(glyph) => {
                    const s = slot();
                    mutateSelected((n) => {
                      if (n.type !== "key") return;
                      const prev = n.legends[s];
                      n.legends[s] = {
                        ...(prev ?? { text: "" }),
                        text: (prev?.text ?? "") + glyph,
                      };
                    }, "Insert Unicode glyph");
                  }}
                />
              </div>
            </FieldWrapper>
            <div class="grid grid-cols-2 gap-2">
              <FieldWrapper
                label="Slot Size"
                inherited={slotSizeAgg().inherited}
                canRevert={slotSizeAgg().canRevert}
                disabled={isMixedType()}
                disabledReason={MIXED_SELECTION_TOOLTIP}
                onRevert={() => {
                  const s = slot();
                  mutateSelected((n) => {
                    if (n.type === "key" && n.legends[s]) delete n.legends[s]!.fontSize;
                  }, "Reset slot font size");
                }}
              >
                <DecimalInput
                  value={slotSizeAgg().value}
                  mixed={slotSizeAgg().mixed}
                  inherited={slotSizeAgg().inherited}
                  disabled={isMixedType()}
                  positiveOnly
                  step="0.1"
                  onStep={(delta) => {
                    const s = slot();
                    const d = editorStore.doc();
                    mutateSelected(
                      (n) => {
                        if (n.type !== "key") return;
                        const curr = resolveKeyAttributes(d, n.id).legends[s].fontSize.value;
                        const next = stepPositive(curr, delta);
                        n.legends[s] = { ...(n.legends[s] ?? { text: "" }), fontSize: next };
                      },
                      "Step slot font size",
                      `slot-size-step-${s}`,
                    );
                  }}
                  onCommit={(val) => {
                    const s = slot();
                    mutateSelected((n) => {
                      if (n.type !== "key") return;
                      n.legends[s] = { ...(n.legends[s] ?? { text: "" }), fontSize: val };
                    }, "Set slot font size");
                  }}
                />
              </FieldWrapper>
              <FieldWrapper
                label="Slot Color"
                inherited={slotColorAgg().inherited}
                canRevert={slotColorAgg().canRevert}
                disabled={isMixedType()}
                disabledReason={MIXED_SELECTION_TOOLTIP}
                onRevert={() => {
                  const s = slot();
                  mutateSelected((n) => {
                    if (n.type === "key" && n.legends[s]) delete n.legends[s]!.color;
                  }, "Reset slot color");
                }}
              >
                <ColorInput
                  value={slotColorAgg().value}
                  mixed={slotColorAgg().mixed}
                  inherited={slotColorAgg().inherited}
                  disabled={isMixedType()}
                  onChange={(hex) => {
                    const s = slot();
                    mutateSelected(
                      (n) => {
                        if (n.type !== "key") return;
                        n.legends[s] = { ...(n.legends[s] ?? { text: "" }), color: hex };
                      },
                      "Set slot color",
                      `legend-color-${s}`,
                    );
                  }}
                />
              </FieldWrapper>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <section class="flex h-60 shrink-0 flex-col border-t border-border bg-toolbar">
      {/* Details Header: Persistent 3 Tabs + Selection Info + Duplicated Lock Control */}
      <div class="flex h-9 shrink-0 items-center justify-between border-b border-border bg-toolbar px-3">
        <div class="flex h-full items-center gap-1">
          {(
            [
              ["physical", "Physical"],
              ["cosmetic", "Cosmetic"],
              ["manufacturing", "Manufacturing Options"],
            ] as const
          ).map(([id, label]) => (
            <button
              type="button"
              onClick={() => setTab(id)}
              class={`flex h-full items-center border-b-2 px-3 text-xs font-medium transition-colors ${
                activeTab() === id
                  ? "border-text text-text"
                  : "border-transparent text-text-muted hover:text-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div class="flex items-center gap-4">
          <Show when={selectedNodes().length > 0 && !includesRoot()}>
            <Checkbox
              label="Locked"
              checked={Boolean(lockAgg().value)}
              indeterminate={lockAgg().mixed}
              onChange={(checked) =>
                mutateSelected((n) => {
                  if (n.parentId !== null) n.locked = checked;
                }, checked ? "Lock items" : "Unlock items")
              }
            />
          </Show>
          <span class="text-xs font-medium text-text-muted">{selectionSummary()}</span>
        </div>
      </div>

      {/* Details Body */}
      <div class="flex-1 overflow-auto bg-toolbar px-4 py-3">
        <Show
          when={selectedNodes().length > 0}
          fallback={
            <div class="flex h-full items-center justify-center text-xs text-text-muted">
              <span>Select a key or group to inspect and edit its properties.</span>
            </div>
          }
        >
          {/* PHYSICAL TAB */}
          <Show when={activeTab() === "physical"}>
            <div class="flex flex-wrap items-start gap-6">
              {/* Key Physical Properties */}
              <Show when={keysOnly() || isMixedType()}>
                <div class="flex flex-col gap-2">
                  <span class="text-[11px] font-semibold text-text">Key Geometry</span>
                  <div class="grid grid-cols-5 gap-2">
                    <FieldWrapper label="X" disabled={isMixedType()} disabledReason={MIXED_SELECTION_TOOLTIP}>
                      <DecimalInput
                        class="w-32"
                        value={keyX().value}
                        mixed={keyX().mixed}
                        disabled={isMixedType()}
                        suffix="U"
                        step={moveStep()}
                        onStep={(delta) =>
                          mutateSelected(
                            (n) => {
                              if (n.type === "key") n.x = stepPlain(n.x, delta);
                            },
                            "Step key X",
                            "step-key-x",
                          )
                        }
                        onCommit={(val) =>
                          mutateSelected((n) => {
                            if (n.type === "key") n.x = val;
                          }, "Set key X")
                        }
                      />
                    </FieldWrapper>
                    <FieldWrapper label="Y" disabled={isMixedType()} disabledReason={MIXED_SELECTION_TOOLTIP}>
                      <DecimalInput
                        class="w-32"
                        value={keyY().value}
                        mixed={keyY().mixed}
                        disabled={isMixedType()}
                        suffix="U"
                        step={moveStep()}
                        onStep={(delta) =>
                          mutateSelected(
                            (n) => {
                              if (n.type === "key") n.y = stepPlain(n.y, delta);
                            },
                            "Step key Y",
                            "step-key-y",
                          )
                        }
                        onCommit={(val) =>
                          mutateSelected((n) => {
                            if (n.type === "key") n.y = val;
                          }, "Set key Y")
                        }
                      />
                    </FieldWrapper>
                    <FieldWrapper label="Width" disabled={isMixedType()} disabledReason={MIXED_SELECTION_TOOLTIP}>
                      <DecimalInput
                        class="w-32"
                        value={keyW().value}
                        mixed={keyW().mixed}
                        disabled={isMixedType()}
                        positiveOnly
                        suffix="U"
                        step={moveStep()}
                        onStep={(delta) =>
                          mutateSelected(
                            (n) => {
                              if (n.type === "key") n.width = stepPositive(n.width, delta);
                            },
                            "Step key width",
                            "step-key-w",
                          )
                        }
                        onCommit={(val) =>
                          mutateSelected((n) => {
                            if (n.type === "key") n.width = val;
                          }, "Set key width")
                        }
                      />
                    </FieldWrapper>
                    <FieldWrapper label="Height" disabled={isMixedType()} disabledReason={MIXED_SELECTION_TOOLTIP}>
                      <DecimalInput
                        class="w-32"
                        value={keyH().value}
                        mixed={keyH().mixed}
                        disabled={isMixedType()}
                        positiveOnly
                        suffix="U"
                        step={moveStep()}
                        onStep={(delta) =>
                          mutateSelected(
                            (n) => {
                              if (n.type === "key") n.height = stepPositive(n.height, delta);
                            },
                            "Step key height",
                            "step-key-h",
                          )
                        }
                        onCommit={(val) =>
                          mutateSelected((n) => {
                            if (n.type === "key") n.height = val;
                          }, "Set key height")
                        }
                      />
                    </FieldWrapper>
                    <FieldWrapper label="Rotation" disabled={isMixedType()} disabledReason={MIXED_SELECTION_TOOLTIP}>
                      <DecimalInput
                        class="w-32"
                        value={keyRot().value}
                        mixed={keyRot().mixed}
                        disabled={isMixedType()}
                        suffix="°"
                        step={angleStep()}
                        onStep={(delta) =>
                          mutateSelected(
                            (n) => {
                              if (n.type === "key") n.rotation = stepAngle(n.rotation, delta);
                            },
                            "Step key rotation",
                            "step-key-rot",
                          )
                        }
                        onCommit={(val) =>
                          mutateSelected((n) => {
                            if (n.type === "key") n.rotation = val;
                          }, "Set key rotation")
                        }
                      />
                    </FieldWrapper>
                  </div>

                  {/* Optional single secondary element */}
                  <div class="mt-1 flex flex-wrap items-end gap-3 border-t border-border pt-2">
                    <Checkbox
                      label="Enable Secondary Element"
                      checked={Boolean(keyHasSecondary().value)}
                      indeterminate={keyHasSecondary().mixed}
                      disabled={isMixedType()}
                      disabledReason={MIXED_SELECTION_TOOLTIP}
                      onChange={(enabled) =>
                        mutateSelected((n) => {
                          if (n.type !== "key") return;
                          if (enabled) {
                            n.secondary = n.secondary ?? {
                              mode: "stepped",
                              width: "1.5",
                              height: "1",
                              offsetX: "0",
                              offsetY: "0",
                            };
                          } else {
                            delete n.secondary;
                          }
                        }, enabled ? "Enable secondary element" : "Disable secondary element")
                      }
                    />

                    <Show when={keysOnly() && keyHasSecondary().value === true}>
                      <FieldWrapper label="Mode">
                        <Select<SecondaryMode>
                          class="w-28"
                          value={keySecMode().value}
                          mixed={keySecMode().mixed}
                          options={ALL_SECONDARY_MODES.map((m) => ({
                            value: m,
                            label: m === "keytop" ? "Keytop (L-shape)" : "Stepped Skirt",
                          }))}
                          onChange={(mode) =>
                            mutateSelected((n) => {
                              if (n.type === "key" && n.secondary) n.secondary.mode = mode;
                            }, "Set secondary mode")
                          }
                        />
                      </FieldWrapper>
                      <FieldWrapper label="2nd W">
                        <DecimalInput
                          class="w-28"
                          value={keySecW().value}
                          mixed={keySecW().mixed}
                          positiveOnly
                          suffix="U"
                          step={moveStep()}
                          onStep={(delta) =>
                            mutateSelected(
                              (n) => {
                                if (n.type === "key" && n.secondary) {
                                  n.secondary.width = stepPositive(n.secondary.width, delta);
                                }
                              },
                              "Step secondary width",
                              "step-sec-w",
                            )
                          }
                          onCommit={(val) =>
                            mutateSelected((n) => {
                              if (n.type === "key" && n.secondary) n.secondary.width = val;
                            }, "Set secondary width")
                          }
                        />
                      </FieldWrapper>
                      <FieldWrapper label="2nd H">
                        <DecimalInput
                          class="w-28"
                          value={keySecH().value}
                          mixed={keySecH().mixed}
                          positiveOnly
                          suffix="U"
                          step={moveStep()}
                          onStep={(delta) =>
                            mutateSelected(
                              (n) => {
                                if (n.type === "key" && n.secondary) {
                                  n.secondary.height = stepPositive(n.secondary.height, delta);
                                }
                              },
                              "Step secondary height",
                              "step-sec-h",
                            )
                          }
                          onCommit={(val) =>
                            mutateSelected((n) => {
                              if (n.type === "key" && n.secondary) n.secondary.height = val;
                            }, "Set secondary height")
                          }
                        />
                      </FieldWrapper>
                      <FieldWrapper label="Offset X">
                        <DecimalInput
                          class="w-28"
                          value={keySecOX().value}
                          mixed={keySecOX().mixed}
                          suffix="U"
                          step={moveStep()}
                          onStep={(delta) =>
                            mutateSelected(
                              (n) => {
                                if (n.type === "key" && n.secondary) {
                                  n.secondary.offsetX = stepPlain(n.secondary.offsetX, delta);
                                }
                              },
                              "Step secondary offset X",
                              "step-sec-ox",
                            )
                          }
                          onCommit={(val) =>
                            mutateSelected((n) => {
                              if (n.type === "key" && n.secondary) n.secondary.offsetX = val;
                            }, "Set secondary offset X")
                          }
                        />
                      </FieldWrapper>
                      <FieldWrapper label="Offset Y">
                        <DecimalInput
                          class="w-28"
                          value={keySecOY().value}
                          mixed={keySecOY().mixed}
                          suffix="U"
                          step={moveStep()}
                          onStep={(delta) =>
                            mutateSelected(
                              (n) => {
                                if (n.type === "key" && n.secondary) {
                                  n.secondary.offsetY = stepPlain(n.secondary.offsetY, delta);
                                }
                              },
                              "Step secondary offset Y",
                              "step-sec-oy",
                            )
                          }
                          onCommit={(val) =>
                            mutateSelected((n) => {
                              if (n.type === "key" && n.secondary) n.secondary.offsetY = val;
                            }, "Set secondary offset Y")
                          }
                        />
                      </FieldWrapper>
                    </Show>
                  </div>
                </div>
              </Show>

              {/* Group Physical Properties */}
              <Show when={groupsOnly()}>
                <div class="flex flex-col gap-2">
                  <span class="text-[11px] font-semibold text-text">Group Transform & Pitch</span>
                  <div class="flex flex-wrap items-end gap-2">
                    <FieldWrapper label="Group Name">
                      <input
                        type="text"
                        value={grpName().mixed ? "" : (grpName().value ?? "")}
                        placeholder={grpName().mixed ? "Mixed" : "Group name"}
                        onInput={(e) => {
                          const val = e.currentTarget.value;
                          mutateSelected(
                            (n) => {
                              if (n.type === "group") n.name = val;
                            },
                            "Rename group",
                            "rename-group",
                          );
                        }}
                        class="h-[26px] w-40 rounded-[4px] border border-border bg-input px-2 text-xs font-medium text-text focus:border-selection focus:outline-none"
                      />
                    </FieldWrapper>

                    <Show when={!includesRoot()}>
                      <FieldWrapper label="Origin X">
                        <DecimalInput
                          class="w-30"
                          value={grpOriginX().value}
                          mixed={grpOriginX().mixed}
                          suffix="U"
                          step={moveStep()}
                          onStep={(delta) =>
                            mutateSelected(
                              (n) => {
                                if (n.type === "group") {
                                  n.parentOriginX = stepPlain(n.parentOriginX, delta);
                                }
                              },
                              "Step group origin X",
                              "step-grp-ox",
                            )
                          }
                          onCommit={(val) =>
                            mutateSelected((n) => {
                              if (n.type === "group") n.parentOriginX = val;
                            }, "Set group origin X")
                          }
                        />
                      </FieldWrapper>
                      <FieldWrapper label="Origin Y">
                        <DecimalInput
                          class="w-30"
                          value={grpOriginY().value}
                          mixed={grpOriginY().mixed}
                          suffix="U"
                          step={moveStep()}
                          onStep={(delta) =>
                            mutateSelected(
                              (n) => {
                                if (n.type === "group") {
                                  n.parentOriginY = stepPlain(n.parentOriginY, delta);
                                }
                              },
                              "Step group origin Y",
                              "step-grp-oy",
                            )
                          }
                          onCommit={(val) =>
                            mutateSelected((n) => {
                              if (n.type === "group") n.parentOriginY = val;
                            }, "Set group origin Y")
                          }
                        />
                      </FieldWrapper>
                      <FieldWrapper label="Pivot X (local)">
                        <DecimalInput
                          class="w-30"
                          value={grpRotOriginX().value}
                          mixed={grpRotOriginX().mixed}
                          suffix="U"
                          step={moveStep()}
                          onStep={(delta) =>
                            mutateSelected(
                              (n) => {
                                if (n.type === "group") {
                                  n.rotationOriginX = stepPlain(n.rotationOriginX, delta);
                                }
                              },
                              "Step group pivot X",
                              "step-grp-rx",
                            )
                          }
                          onCommit={(val) =>
                            mutateSelected((n) => {
                              if (n.type === "group") n.rotationOriginX = val;
                            }, "Set group rotation origin X")
                          }
                        />
                      </FieldWrapper>
                      <FieldWrapper label="Pivot Y (local)">
                        <DecimalInput
                          class="w-30"
                          value={grpRotOriginY().value}
                          mixed={grpRotOriginY().mixed}
                          suffix="U"
                          step={moveStep()}
                          onStep={(delta) =>
                            mutateSelected(
                              (n) => {
                                if (n.type === "group") {
                                  n.rotationOriginY = stepPlain(n.rotationOriginY, delta);
                                }
                              },
                              "Step group pivot Y",
                              "step-grp-ry",
                            )
                          }
                          onCommit={(val) =>
                            mutateSelected((n) => {
                              if (n.type === "group") n.rotationOriginY = val;
                            }, "Set group rotation origin Y")
                          }
                        />
                      </FieldWrapper>
                      <FieldWrapper label="Angle">
                        <DecimalInput
                          class="w-30"
                          value={grpRotAngle().value}
                          mixed={grpRotAngle().mixed}
                          suffix="°"
                          step={angleStep()}
                          onStep={(delta) =>
                            mutateSelected(
                              (n) => {
                                if (n.type === "group") {
                                  n.rotationAngle = stepAngle(n.rotationAngle, delta);
                                }
                              },
                              "Step group rotation",
                              "step-grp-rot",
                            )
                          }
                          onCommit={(val) =>
                            mutateSelected((n) => {
                              if (n.type === "group") n.rotationAngle = val;
                            }, "Set group rotation")
                          }
                        />
                      </FieldWrapper>
                    </Show>

                    <FieldWrapper
                      label="Pitch X"
                      inherited={grpGeomAgg().pitchX.inherited}
                      canRevert={grpGeomAgg().pitchX.canRevert}
                      onRevert={() =>
                        mutateSelected((n) => {
                          if (n.type === "group" && n.parentId !== null && n.geometry) {
                            delete n.geometry.pitchX;
                          }
                        }, "Reset group pitch X")
                      }
                    >
                      <DecimalInput
                        class="w-24"
                        value={grpGeomAgg().pitchX.value}
                        mixed={grpGeomAgg().pitchX.mixed}
                        inherited={grpGeomAgg().pitchX.inherited}
                        positiveOnly
                        suffix="mm"
                        onCommit={(val) =>
                          mutateSelected((n) => {
                            if (n.type === "group") {
                              n.geometry = { ...(n.geometry ?? {}), pitchX: val };
                            }
                          }, "Set group pitch X")
                        }
                      />
                    </FieldWrapper>

                    <FieldWrapper
                      label="Pitch Y"
                      inherited={grpGeomAgg().pitchY.inherited}
                      canRevert={grpGeomAgg().pitchY.canRevert}
                      onRevert={() =>
                        mutateSelected((n) => {
                          if (n.type === "group" && n.parentId !== null && n.geometry) {
                            delete n.geometry.pitchY;
                          }
                        }, "Reset group pitch Y")
                      }
                    >
                      <DecimalInput
                        class="w-24"
                        value={grpGeomAgg().pitchY.value}
                        mixed={grpGeomAgg().pitchY.mixed}
                        inherited={grpGeomAgg().pitchY.inherited}
                        positiveOnly
                        suffix="mm"
                        onCommit={(val) =>
                          mutateSelected((n) => {
                            if (n.type === "group") {
                              n.geometry = { ...(n.geometry ?? {}), pitchY: val };
                            }
                          }, "Set group pitch Y")
                        }
                      />
                    </FieldWrapper>
                  </div>
                </div>
              </Show>

              {/* Shared Per-Group / Per-Key Keycap Size & Fillets */}
              <div class="flex flex-col gap-2 border-l border-border pl-4">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] font-semibold text-text">
                    Keycap Size &amp; Fillets
                  </span>
                  <div class="flex items-center gap-1">
                    <For each={KEYCAP_INSET_PRESETS}>
                      {(preset) => (
                        <button
                          type="button"
                          title={`Apply ${preset.label}`}
                          onClick={() =>
                            patchSelectedKeycapSize(
                              {
                                insetX: preset.insetX,
                                insetY: preset.insetY,
                                insetYLinked: true,
                              },
                              `Apply ${preset.label}`,
                            )
                          }
                          class="rounded-[4px] border border-border bg-input px-1.5 py-0.5 text-[10px] font-medium text-text-muted transition-colors hover:border-border-strong hover:bg-input-hover hover:text-text"
                        >
                          {preset.insetX}mm
                        </button>
                      )}
                    </For>
                  </div>
                </div>

                <div class="grid grid-cols-4 gap-2">
                  <FieldWrapper
                    label="Inset X"
                    inherited={keycapSizeAgg().insetX.inherited}
                    canRevert={keycapSizeAgg().insetX.canRevert}
                    onRevert={() =>
                      resetSelectedKeycapSizeFields(["insetX"], "Reset keycap inset X")
                    }
                  >
                    <DecimalInput
                      class="w-24"
                      value={keycapSizeAgg().insetX.value}
                      mixed={keycapSizeAgg().insetX.mixed}
                      inherited={keycapSizeAgg().insetX.inherited}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        patchSelectedKeycapSize(
                          keycapSizeAgg().insetYLinked.value !== false
                            ? { insetX: val, insetY: val }
                            : { insetX: val },
                          "Set keycap inset X",
                        )
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Inset Y"
                    inherited={keycapSizeAgg().insetY.inherited}
                    canRevert={keycapSizeAgg().insetY.canRevert}
                    disabled={keycapSizeAgg().insetYLinked.value === true}
                    onRevert={() =>
                      resetSelectedKeycapSizeFields(
                        ["insetY", "insetYLinked"],
                        "Reset keycap inset Y",
                      )
                    }
                  >
                    <DecimalInput
                      class="w-24"
                      value={keycapSizeAgg().insetY.value}
                      mixed={keycapSizeAgg().insetY.mixed}
                      inherited={keycapSizeAgg().insetY.inherited}
                      disabled={keycapSizeAgg().insetYLinked.value === true}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        patchSelectedKeycapSize({ insetY: val }, "Set keycap inset Y")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Outer Fillet"
                    inherited={keycapSizeAgg().outerCornerRadius.inherited}
                    canRevert={keycapSizeAgg().outerCornerRadius.canRevert}
                    onRevert={() =>
                      resetSelectedKeycapSizeFields(
                        ["outerCornerRadius"],
                        "Reset outer fillet",
                      )
                    }
                  >
                    <DecimalInput
                      class="w-24"
                      value={keycapSizeAgg().outerCornerRadius.value}
                      mixed={keycapSizeAgg().outerCornerRadius.mixed}
                      inherited={keycapSizeAgg().outerCornerRadius.inherited}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        patchSelectedKeycapSize(
                          keycapSizeAgg().innerRadiusLinked.value !== false
                            ? { outerCornerRadius: val, innerCornerRadius: val }
                            : { outerCornerRadius: val },
                          "Set outer fillet radius",
                        )
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Inner Fillet"
                    inherited={keycapSizeAgg().innerCornerRadius.inherited}
                    canRevert={keycapSizeAgg().innerCornerRadius.canRevert}
                    disabled={keycapSizeAgg().innerRadiusLinked.value === true}
                    onRevert={() =>
                      resetSelectedKeycapSizeFields(
                        ["innerCornerRadius", "innerRadiusLinked"],
                        "Reset inner fillet",
                      )
                    }
                  >
                    <DecimalInput
                      class="w-24"
                      value={keycapSizeAgg().innerCornerRadius.value}
                      mixed={keycapSizeAgg().innerCornerRadius.mixed}
                      inherited={keycapSizeAgg().innerCornerRadius.inherited}
                      disabled={keycapSizeAgg().innerRadiusLinked.value === true}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        patchSelectedKeycapSize(
                          { innerCornerRadius: val },
                          "Set inner fillet radius",
                        )
                      }
                    />
                  </FieldWrapper>
                </div>

                <div class="flex flex-wrap items-center gap-4">
                  <Checkbox
                    label="Separate Y inset"
                    checked={keycapSizeAgg().insetYLinked.value === false}
                    indeterminate={keycapSizeAgg().insetYLinked.mixed}
                    onChange={(separate) =>
                      patchSelectedKeycapSize(
                        {
                          insetYLinked: !separate,
                          ...(separate
                            ? {}
                            : keycapSizeAgg().insetX.value
                              ? { insetY: keycapSizeAgg().insetX.value }
                              : {}),
                        },
                        "Toggle separate Y inset",
                      )
                    }
                  />
                  <Checkbox
                    label="Separate inner fillet"
                    checked={keycapSizeAgg().innerRadiusLinked.value === false}
                    indeterminate={keycapSizeAgg().innerRadiusLinked.mixed}
                    onChange={(separate) =>
                      patchSelectedKeycapSize(
                        {
                          innerRadiusLinked: !separate,
                          ...(separate
                            ? {}
                            : keycapSizeAgg().outerCornerRadius.value
                              ? { innerCornerRadius: keycapSizeAgg().outerCornerRadius.value }
                              : {}),
                        },
                        "Toggle separate inner fillet",
                      )
                    }
                  />
                </div>
              </div>

              {/* Shared Physical Toggle: Ignore Collisions */}
              <div class="flex flex-col gap-2 border-l border-border pl-4">
                <span class="text-[11px] font-semibold text-text">Collision</span>
                <Checkbox
                  label="Ignore collisions"
                  checked={Boolean(ignoreCollisionsAgg().value)}
                  indeterminate={ignoreCollisionsAgg().mixed}
                  onChange={(checked) =>
                    mutateSelected((n) => {
                      n.ignoreCollisions = checked;
                    }, "Toggle ignore collisions")
                  }
                />
              </div>
            </div>
          </Show>

          {/* COSMETIC TAB */}
          <Show when={activeTab() === "cosmetic"}>
            <div class="flex flex-wrap items-start gap-5">
              {/* Shared Appearance */}
              <div class="flex flex-col gap-2">
                <span class="text-[11px] font-semibold text-text">Appearance</span>
                <div class="grid grid-cols-3 gap-2">
                  <FieldWrapper
                    label="Keycap Color"
                    inherited={keycapColorAgg().inherited}
                    canRevert={keycapColorAgg().canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null) delete n.keycapColor;
                      }, "Reset keycap color")
                    }
                  >
                    <ColorInput
                      value={keycapColorAgg().value}
                      mixed={keycapColorAgg().mixed}
                      inherited={keycapColorAgg().inherited}
                      onChange={(hex) =>
                        mutateSelected(
                          (n) => {
                            n.keycapColor = hex;
                          },
                          "Set keycap color",
                          "keycap-color",
                        )
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper label="Opacity (0–1)">
                    <DecimalInput
                      class="w-28"
                      value={opacityAgg().value}
                      mixed={opacityAgg().mixed}
                      min={0}
                      max={1}
                      step="0.1"
                      onStep={(delta) =>
                        mutateSelected(
                          (n) => {
                            n.opacity = stepOpacity(n.opacity, delta);
                          },
                          "Step opacity",
                          "step-opacity",
                        )
                      }
                      onCommit={(val) =>
                        mutateSelected((n) => {
                          n.opacity = val;
                        }, "Set opacity")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Homing"
                    disabled={!keysOnly()}
                    disabledReason={
                      isMixedType() ? MIXED_SELECTION_TOOLTIP : "Homing applies to individual keys"
                    }
                  >
                    <Select<HomingType>
                      class="w-28"
                      value={keyHoming().value}
                      mixed={keyHoming().mixed}
                      disabled={!keysOnly()}
                      disabledReason={
                        isMixedType() ? MIXED_SELECTION_TOOLTIP : "Homing applies to individual keys"
                      }
                      options={ALL_HOMING_TYPES.map((h) => ({
                        value: h,
                        label: h.charAt(0).toUpperCase() + h.slice(1),
                      }))}
                      onChange={(homing) =>
                        mutateSelected((n) => {
                          if (n.type === "key") n.homing = homing;
                        }, "Set homing indicator")
                      }
                    />
                  </FieldWrapper>
                </div>

                <div class="grid grid-cols-3 gap-2">
                  <FieldWrapper
                    label="Legend Font"
                    inherited={legendFontAgg().inherited}
                    canRevert={legendFontAgg().canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null) delete n.legendFont;
                      }, "Reset legend font")
                    }
                  >
                    <Select<LegendFontId>
                      class="w-40"
                      value={legendFontAgg().value}
                      mixed={legendFontAgg().mixed}
                      inherited={legendFontAgg().inherited}
                      options={LEGEND_FONT_CATALOG.map((f) => ({ value: f.id, label: f.label }))}
                      onChange={(font) =>
                        mutateSelected((n) => {
                          n.legendFont = font;
                        }, "Set legend font")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Default Legend Size"
                    inherited={defaultLegendSizeAgg().inherited}
                    canRevert={defaultLegendSizeAgg().canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null && n.defaultLegendStyle) {
                          delete n.defaultLegendStyle.fontSize;
                        }
                      }, "Reset default legend size")
                    }
                  >
                    <DecimalInput
                      class="w-28"
                      value={defaultLegendSizeAgg().value}
                      mixed={defaultLegendSizeAgg().mixed}
                      inherited={defaultLegendSizeAgg().inherited}
                      positiveOnly
                      step="0.1"
                      onStep={(delta) => {
                        const d = editorStore.doc();
                        mutateSelected(
                          (n) => {
                            const curr =
                              n.type === "key"
                                ? resolveKeyAttributes(d, n.id).defaultLegendFontSize.value
                                : (n.defaultLegendStyle?.fontSize ??
                                  defaultLegendSizeAgg().value ??
                                  "3.4");
                            n.defaultLegendStyle = {
                              ...(n.defaultLegendStyle ?? {}),
                              fontSize: stepPositive(curr, delta),
                            };
                          },
                          "Step default legend size",
                          "step-default-legend-size",
                        );
                      }}
                      onCommit={(val) =>
                        mutateSelected((n) => {
                          n.defaultLegendStyle = { ...(n.defaultLegendStyle ?? {}), fontSize: val };
                        }, "Set default legend size")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Default Legend Color"
                    inherited={defaultLegendColorAgg().inherited}
                    canRevert={defaultLegendColorAgg().canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null && n.defaultLegendStyle) {
                          delete n.defaultLegendStyle.color;
                        }
                      }, "Reset default legend color")
                    }
                  >
                    <ColorInput
                      value={defaultLegendColorAgg().value}
                      mixed={defaultLegendColorAgg().mixed}
                      inherited={defaultLegendColorAgg().inherited}
                      onChange={(hex) =>
                        mutateSelected(
                          (n) => {
                            n.defaultLegendStyle = { ...(n.defaultLegendStyle ?? {}), color: hex };
                          },
                          "Set default legend color",
                          "legend-default-color",
                        )
                      }
                    />
                  </FieldWrapper>
                </div>
              </div>

              {/* Keytop Settings (presets + inheritable 3 insets + corner radius + surface-only shading) */}
              <div class="flex flex-col gap-2 border-l border-border pl-4">
                <div class="flex items-center justify-between gap-2">
                  <span class="text-[11px] font-semibold text-text">Keytop Settings</span>
                  {(() => {
                    const matchedPresetId = () => {
                      const kt = keytopAgg();
                      if (
                        kt.sideInset.mixed ||
                        kt.topInset.mixed ||
                        kt.bottomInset.mixed ||
                        kt.cornerRadius.mixed ||
                        !kt.sideInset.value ||
                        !kt.topInset.value ||
                        !kt.bottomInset.value ||
                        !kt.cornerRadius.value
                      ) {
                        return "custom";
                      }
                      const found = KEYTOP_PRESETS.find(
                        (p) =>
                          D(p.sideInset).equals(D(kt.sideInset.value!)) &&
                          D(p.topInset).equals(D(kt.topInset.value!)) &&
                          D(p.bottomInset).equals(D(kt.bottomInset.value!)) &&
                          D(p.cornerRadius).equals(D(kt.cornerRadius.value!)),
                      );
                      return found?.id ?? "custom";
                    };
                    return (
                      <Select<string>
                        class="w-48"
                        value={matchedPresetId()}
                        options={[
                          ...KEYTOP_PRESETS.map((p) => ({ value: p.id, label: p.label })),
                          { value: "custom", label: "Custom" },
                        ]}
                        onChange={(presetId) => {
                          const preset = KEYTOP_PRESETS.find((p) => p.id === presetId);
                          if (!preset) return;
                          mutateSelected((n) => {
                            n.keytop = {
                              ...(n.keytop ?? {}),
                              sideInset: preset.sideInset,
                              topInset: preset.topInset,
                              bottomInset: preset.bottomInset,
                              cornerRadius: preset.cornerRadius,
                            };
                          }, `Apply keytop preset: ${preset.id}`);
                        }}
                      />
                    );
                  })()}
                </div>
                <div class="grid grid-cols-3 gap-2">
                  <FieldWrapper
                    label="Side Inset"
                    inherited={keytopAgg().sideInset.inherited}
                    canRevert={keytopAgg().sideInset.canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null && n.keytop) delete n.keytop.sideInset;
                      }, "Reset keytop side inset")
                    }
                  >
                    <DecimalInput
                      class="w-24"
                      value={keytopAgg().sideInset.value}
                      mixed={keytopAgg().sideInset.mixed}
                      inherited={keytopAgg().sideInset.inherited}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        mutateSelected((n) => {
                          n.keytop = { ...(n.keytop ?? {}), sideInset: val };
                        }, "Set keytop side inset")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Top Inset"
                    inherited={keytopAgg().topInset.inherited}
                    canRevert={keytopAgg().topInset.canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null && n.keytop) delete n.keytop.topInset;
                      }, "Reset keytop top inset")
                    }
                  >
                    <DecimalInput
                      class="w-24"
                      value={keytopAgg().topInset.value}
                      mixed={keytopAgg().topInset.mixed}
                      inherited={keytopAgg().topInset.inherited}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        mutateSelected((n) => {
                          n.keytop = { ...(n.keytop ?? {}), topInset: val };
                        }, "Set keytop top inset")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Bottom Inset"
                    inherited={keytopAgg().bottomInset.inherited}
                    canRevert={keytopAgg().bottomInset.canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null && n.keytop) delete n.keytop.bottomInset;
                      }, "Reset keytop bottom inset")
                    }
                  >
                    <DecimalInput
                      class="w-24"
                      value={keytopAgg().bottomInset.value}
                      mixed={keytopAgg().bottomInset.mixed}
                      inherited={keytopAgg().bottomInset.inherited}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        mutateSelected((n) => {
                          n.keytop = { ...(n.keytop ?? {}), bottomInset: val };
                        }, "Set keytop bottom inset")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Corner Radius"
                    inherited={keytopAgg().cornerRadius.inherited}
                    canRevert={keytopAgg().cornerRadius.canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null && n.keytop) delete n.keytop.cornerRadius;
                      }, "Reset keytop corner radius")
                    }
                  >
                    <DecimalInput
                      class="w-24"
                      value={keytopAgg().cornerRadius.value}
                      mixed={keytopAgg().cornerRadius.mixed}
                      inherited={keytopAgg().cornerRadius.inherited}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        mutateSelected((n) => {
                          n.keytop = { ...(n.keytop ?? {}), cornerRadius: val };
                        }, "Set keytop corner radius")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Keytop Shading"
                    inherited={keytopAgg().shading.inherited}
                    canRevert={keytopAgg().shading.canRevert}
                    class="col-span-2"
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null && n.keytop) delete n.keytop.shading;
                      }, "Reset keytop shading")
                    }
                  >
                    <Select<KeytopShading>
                      class="w-36"
                      value={keytopAgg().shading.value}
                      mixed={keytopAgg().shading.mixed}
                      inherited={keytopAgg().shading.inherited}
                      options={ALL_KEYTOP_SHADINGS.map((s) => ({
                        value: s,
                        label: s.charAt(0).toUpperCase() + s.slice(1),
                      }))}
                      onChange={(shading) =>
                        mutateSelected((n) => {
                          n.keytop = { ...(n.keytop ?? {}), shading };
                        }, "Set keytop shading")
                      }
                    />
                  </FieldWrapper>
                </div>
              </div>

              {/* 12-Position Legend Editor (keys only, disabled with tooltip on mixed selection) */}
              <Show when={hasKeys()}>{renderLegendEditor()}</Show>
            </div>
          </Show>

          {/* MANUFACTURING TAB */}
          <Show when={activeTab() === "manufacturing"}>
            <div class="flex flex-wrap items-start gap-6">
              {/* Switch & Cutout Group */}
              <div class="flex flex-col gap-2">
                <span class="text-[11px] font-semibold text-text">Switch &amp; Stabilizer</span>
                <div class="flex flex-wrap items-start gap-3">
                  <FieldWrapper
                    label="Switch Type"
                    inherited={switchTypeAgg().inherited}
                    canRevert={switchTypeAgg().canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null) delete n.switchType;
                      }, "Reset switch type")
                    }
                  >
                    <Select<SwitchType>
                      class="w-52"
                      value={switchTypeAgg().value}
                      mixed={switchTypeAgg().mixed}
                      inherited={switchTypeAgg().inherited}
                      options={ALL_SWITCH_TYPES.map((s) => ({ value: s, label: s }))}
                      onChange={(switchType) =>
                        mutateSelected((n) => {
                          n.switchType = switchType;
                          if (
                            n.switchCutoutStyle !== undefined &&
                            !isValidSwitchCutoutStyleForSwitch(switchType, n.switchCutoutStyle)
                          ) {
                            delete n.switchCutoutStyle;
                          }
                          if (
                            n.pcbFootprintType !== undefined &&
                            !isValidPcbSwitchFootprintForSwitch(switchType, n.pcbFootprintType)
                          ) {
                            delete n.pcbFootprintType;
                          }
                          if (
                            n.stabilizerType !== undefined &&
                            !isValidStabilizerTypeForSwitch(switchType, n.stabilizerType)
                          ) {
                            delete n.stabilizerType;
                          }
                        }, "Set switch type")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Switch Cutout Style"
                    inherited={switchCutoutStyleAgg().inherited}
                    canRevert={switchCutoutStyleAgg().canRevert}
                    disabled={switchTypeAgg().mixed}
                    disabledReason="Select items sharing the same switch type to configure cutout style"
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null) delete n.switchCutoutStyle;
                      }, "Reset switch cutout style")
                    }
                  >
                    <RichSelect<SwitchCutoutStyleId>
                      class="w-48"
                      preferredDirection="up"
                      value={switchCutoutStyleAgg().value}
                      mixed={switchCutoutStyleAgg().mixed}
                      inherited={switchCutoutStyleAgg().inherited}
                      disabled={switchTypeAgg().mixed}
                      disabledReason="Select items sharing the same switch type"
                      options={availableSwitchCutoutStyles().map((s) => ({
                        value: s.id,
                        label: s.label,
                        description: s.description,
                        badge:
                          switchTypeAgg().value &&
                          getDefaultSwitchCutoutStyle(switchTypeAgg().value!) === s.id
                            ? "Default"
                            : undefined,
                      }))}
                      onChange={(style) =>
                        mutateSelected((n) => {
                          n.switchCutoutStyle = style;
                        }, "Set switch cutout style")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Manufacturing Switch Rotation"
                    helpTooltip="Rotates the switch cutout and PCB switch footprint in manufacturing outputs. Does not rotate stabilizers."
                    inherited={switchRotationAgg().inherited}
                    canRevert={switchRotationAgg().canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null) delete n.switchRotation;
                      }, "Reset switch rotation")
                    }
                  >
                    <DecimalInput
                      class="w-32"
                      value={switchRotationAgg().value}
                      mixed={switchRotationAgg().mixed}
                      inherited={switchRotationAgg().inherited}
                      suffix="°"
                      step="90"
                      onStep={(delta) => {
                        const d = editorStore.doc();
                        mutateSelected(
                          (n) => {
                            const curr = resolveManufacturingAttributes(d, n.id)
                              .switchRotation.value;
                            n.switchRotation = stepAngle(curr, delta);
                          },
                          "Step switch rotation",
                          "step-switch-rotation",
                        );
                      }}
                      onCommit={(val) =>
                        mutateSelected((n) => {
                          n.switchRotation = toDecimalStr(normalizeAngleDeg(D(val)));
                        }, "Set switch rotation")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="PCB Footprint"
                    inherited={pcbFootprintAgg().inherited}
                    canRevert={pcbFootprintAgg().canRevert}
                    disabled={switchTypeAgg().mixed || availablePcbFootprints().length === 0}
                    disabledReason="Select items sharing the same switch type to configure PCB footprint"
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null) delete n.pcbFootprintType;
                      }, "Reset PCB footprint")
                    }
                  >
                    <RichSelect<PcbSwitchFootprintId>
                      class="w-52"
                      preferredDirection="up"
                      value={pcbFootprintAgg().value}
                      mixed={pcbFootprintAgg().mixed}
                      inherited={pcbFootprintAgg().inherited}
                      disabled={switchTypeAgg().mixed || availablePcbFootprints().length === 0}
                      disabledReason="Select items sharing the same switch type"
                      options={availablePcbFootprints().map((fp) => ({
                        value: fp.id,
                        label: fp.label,
                        description: fp.description,
                        badge:
                          switchTypeAgg().value &&
                          getDefaultPcbSwitchFootprint(switchTypeAgg().value!) === fp.id
                            ? "Default"
                            : fp.flipToBottom
                              ? "Hotswap"
                              : undefined,
                      }))}
                      onChange={(fpId) =>
                        mutateSelected((n) => {
                          n.pcbFootprintType = fpId;
                        }, "Set PCB footprint")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Stabilizer Type"
                    inherited={stabilizerTypeAgg().inherited}
                    canRevert={stabilizerTypeAgg().canRevert}
                    disabled={switchTypeAgg().mixed || availableStabilizers().length <= 1}
                    disabledReason={
                      switchTypeAgg().mixed
                        ? "Select items sharing the same switch type to configure stabilizers"
                        : "No stabilizers available for this switch type"
                    }
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null) delete n.stabilizerType;
                      }, "Reset stabilizer type")
                    }
                  >
                    <RichSelect<StabilizerTypeId>
                      class="w-52"
                      preferredDirection="up"
                      value={stabilizerTypeAgg().value}
                      mixed={stabilizerTypeAgg().mixed}
                      inherited={stabilizerTypeAgg().inherited}
                      disabled={switchTypeAgg().mixed || availableStabilizers().length <= 1}
                      disabledReason={
                        switchTypeAgg().mixed
                          ? "Select items sharing the same switch type"
                          : "No stabilizers available for this switch type"
                      }
                      options={availableStabilizers().map((s) => ({
                        value: s.id,
                        label: s.label,
                        description: s.description,
                        badge:
                          switchTypeAgg().value &&
                          getDefaultStabilizerType(switchTypeAgg().value!) === s.id
                            ? "Default"
                            : undefined,
                      }))}
                      onChange={(stab) =>
                        mutateSelected((n) => {
                          n.stabilizerType = stab;
                        }, "Set stabilizer type")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Stabilizer Rotation"
                    helpTooltip="Rotates stabilizer cutouts clockwise relative to the key (e.g. 180° flips wire from south to north)."
                    inherited={stabilizerRotationAgg().inherited}
                    canRevert={stabilizerRotationAgg().canRevert}
                    onRevert={() =>
                      mutateSelected((n) => {
                        if (n.parentId !== null) delete n.stabilizerRotation;
                      }, "Reset stabilizer rotation")
                    }
                  >
                    <DecimalInput
                      class="w-32"
                      value={stabilizerRotationAgg().value}
                      mixed={stabilizerRotationAgg().mixed}
                      inherited={stabilizerRotationAgg().inherited}
                      suffix="°"
                      step="90"
                      onStep={(delta) => {
                        const d = editorStore.doc();
                        mutateSelected(
                          (n) => {
                            const curr = resolveManufacturingAttributes(d, n.id)
                              .stabilizerRotation.value;
                            n.stabilizerRotation = stepAngle(curr, delta);
                          },
                          "Step stabilizer rotation",
                          "step-stab-rotation",
                        );
                      }}
                      onCommit={(val) =>
                        mutateSelected((n) => {
                          n.stabilizerRotation = toDecimalStr(normalizeAngleDeg(D(val)));
                        }, "Set stabilizer rotation")
                      }
                    />
                  </FieldWrapper>
                </div>
              </div>

              {/* Per-Key Manufacturing Overrides */}
              <div class="flex flex-col gap-2 border-l border-border pl-4">
                <span class="text-[11px] font-semibold text-text">Per-Key Options</span>
                <div class="flex flex-wrap items-start gap-4">
                  <FieldWrapper
                    label="Switch Quirks"
                    helpTooltip="Per-key edge-case modifiers passed to switch and stabilizer cutout generators."
                    disabled={!keysOnly()}
                    disabledReason={
                      isMixedType()
                        ? MIXED_SELECTION_TOOLTIP
                        : "Switch quirks apply to individual keys only"
                    }
                  >
                    <QuirksMultiSelect
                      class="w-56"
                      options={SWITCH_QUIRK_CATALOG}
                      applicableIds={switchQuirksState().applicableIds}
                      selectedIds={switchQuirksState().selectedIds}
                      indeterminateIds={switchQuirksState().indeterminateIds}
                      mixed={switchQuirksState().mixed}
                      disabled={!keysOnly()}
                      disabledReason={
                        isMixedType()
                          ? MIXED_SELECTION_TOOLTIP
                          : "Switch quirks apply to individual keys only"
                      }
                      onToggle={(quirkId) => {
                        const allHave = switchQuirksState().selectedIds.includes(quirkId);
                        mutateSelected((n) => {
                          if (n.type !== "key") return;
                          const curr = new Set(n.switchQuirks ?? []);
                          if (allHave) {
                            curr.delete(quirkId);
                          } else {
                            curr.add(quirkId);
                          }
                          const next = normalizeSwitchQuirks(Array.from(curr));
                          if (next) n.switchQuirks = next;
                          else delete n.switchQuirks;
                        }, "Toggle switch quirk");
                      }}
                    />
                  </FieldWrapper>

                  <div class="flex flex-col gap-1.5 pt-4">
                    <Checkbox
                      label="Disable auto-orient for vertical keys"
                      checked={Boolean(disableAutoOrientAgg().value)}
                      indeterminate={disableAutoOrientAgg().mixed}
                      disabled={!keysOnly()}
                      disabledReason={
                        isMixedType()
                          ? MIXED_SELECTION_TOOLTIP
                          : "Auto-orient override applies to individual keys only"
                      }
                      onChange={(checked) =>
                        mutateSelected((n) => {
                          if (n.type !== "key") return;
                          if (checked) n.disableAutoOrient = true;
                          else delete n.disableAutoOrient;
                        }, "Toggle disable auto-orient")
                      }
                    />
                    <span class="max-w-xs text-[10px] text-text-muted">
                      By default, keys taller than wide rotate switch &amp; stabilizer cutouts by 90°.
                    </span>
                  </div>
                </div>
              </div>

              {/* Matrix & PCB Wiring */}
              <div class="flex flex-col gap-2 border-l border-border pl-4">
                <span class="text-[11px] font-semibold text-text">PCB Matrix</span>
                <div class="flex flex-wrap items-start gap-3">
                  <Show when={groupsOnly()}>
                    <FieldWrapper
                      label="Diode Direction"
                      inherited={diodeDirectionAgg().inherited}
                      canRevert={diodeDirectionAgg().canRevert}
                      onRevert={() =>
                        mutateSelected((n) => {
                          if (n.type === "group" && n.parentId !== null) delete n.diodeDirection;
                        }, "Reset diode direction")
                      }
                    >
                      <Select<DiodeDirection>
                        class="w-44"
                        value={diodeDirectionAgg().value}
                        mixed={diodeDirectionAgg().mixed}
                        inherited={diodeDirectionAgg().inherited}
                        options={ALL_DIODE_DIRECTIONS.map((dir) => ({
                          value: dir,
                          label: dir === "col2row" ? "COL2ROW (Default)" : "ROW2COL",
                        }))}
                        onChange={(dir) =>
                          mutateSelected((n) => {
                            if (n.type === "group") n.diodeDirection = dir;
                          }, "Set diode direction")
                        }
                      />
                    </FieldWrapper>
                  </Show>
                  <Show when={hasKeys()}>
                    <FieldWrapper
                      label="Row"
                      disabled={!keysOnly()}
                      disabledReason={MIXED_SELECTION_TOOLTIP}
                    >
                      <input
                        type="number"
                        min={0}
                        step={1}
                        disabled={!keysOnly()}
                        placeholder={matrixRowAgg().mixed ? "Mixed" : "—"}
                        value={
                          matrixRowAgg().mixed || matrixRowAgg().value === undefined
                            ? ""
                            : String(matrixRowAgg().value)
                        }
                        onChange={(e) => {
                          const raw = e.currentTarget.value.trim();
                          if (raw === "") {
                            mutateSelected((n) => {
                              if (n.type === "key") delete n.matrixRow;
                            }, "Clear matrix row");
                            return;
                          }
                          const parsed = Number.parseInt(raw, 10);
                          if (!Number.isInteger(parsed) || parsed < 0) return;
                          mutateSelected((n) => {
                            if (n.type === "key") n.matrixRow = parsed;
                          }, "Set matrix row");
                        }}
                        class="h-[26px] w-16 rounded-[4px] border border-border bg-input px-2 text-xs text-text focus:border-selection focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </FieldWrapper>
                    <FieldWrapper
                      label="Col"
                      disabled={!keysOnly()}
                      disabledReason={MIXED_SELECTION_TOOLTIP}
                    >
                      <input
                        type="number"
                        min={0}
                        step={1}
                        disabled={!keysOnly()}
                        placeholder={matrixColAgg().mixed ? "Mixed" : "—"}
                        value={
                          matrixColAgg().mixed || matrixColAgg().value === undefined
                            ? ""
                            : String(matrixColAgg().value)
                        }
                        onChange={(e) => {
                          const raw = e.currentTarget.value.trim();
                          if (raw === "") {
                            mutateSelected((n) => {
                              if (n.type === "key") delete n.matrixCol;
                            }, "Clear matrix column");
                            return;
                          }
                          const parsed = Number.parseInt(raw, 10);
                          if (!Number.isInteger(parsed) || parsed < 0) return;
                          mutateSelected((n) => {
                            if (n.type === "key") n.matrixCol = parsed;
                          }, "Set matrix column");
                        }}
                        class="h-[26px] w-16 rounded-[4px] border border-border bg-input px-2 text-xs text-text focus:border-selection focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </FieldWrapper>
                  </Show>
                </div>
              </div>

              {/* Exclusion Flag */}
              <div class="flex flex-col gap-1.5 border-l border-border pl-4 pt-5">
                <Checkbox
                  label="Ignore for manufacturing outputs"
                  checked={Boolean(ignoreMfgAgg().value)}
                  indeterminate={ignoreMfgAgg().mixed}
                  disabled={includesRoot()}
                  disabledReason="The root group cannot be ignored for manufacturing"
                  onChange={(checked) =>
                    mutateSelected((n) => {
                      if (n.parentId !== null) n.ignoreForManufacturing = checked;
                    }, "Toggle ignore for manufacturing")
                  }
                />
                <span class="max-w-xs text-[11px] text-text-muted">
                  Treats selected keys/groups as nonexistent when generating production files.
                </span>
              </div>
            </div>
          </Show>
        </Show>
      </div>
    </section>
  );
}
