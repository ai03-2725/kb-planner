import { createMemo, For, Show } from "solid-js";
import { D, formatDecimalForDisplay } from "../../engine/decimal";
import {
  KEYCAP_INSET_PRESETS,
  PITCH_PRESETS,
  SPECIAL_KEY_PRESETS,
} from "../../model/defaults";
import { resolveGridGeometry } from "../../model/resolve";
import type { GroupNode, NodeId, SnapGridMode } from "../../model/schema";
import { editorStore } from "../../state/editorStore";
import { SplitButton } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { DecimalInput } from "../primitives/DecimalInput";
import { FieldWrapper } from "../primitives/FieldWrapper";
import { PhIcon, type PhIconName } from "../primitives/PhIcon";
import { Popover } from "../primitives/Popover";
import { Select } from "../primitives/Select";

interface SegmentItem {
  label: string;
  icon: PhIconName;
  title?: string;
  disabled?: boolean;
  active?: boolean;
  dangerHover?: boolean;
  onClick: () => void;
}

function DualSegmentedButton(props: { left: SegmentItem; right: SegmentItem }) {
  const bothDisabled = () => Boolean(props.left.disabled && props.right.disabled);

  const segClasses = (item: SegmentItem) => {
    if (item.disabled) {
      return "cursor-not-allowed bg-control-disabled text-text-disabled";
    }
    if (item.active) {
      return "bg-control-active text-control-active-fg";
    }
    if (item.dangerHover) {
      return "bg-control text-text hover:bg-danger-bg hover:text-danger-fg active:brightness-95";
    }
    return "bg-control text-text hover:bg-control-hover active:bg-control-pressed";
  };

  return (
    <div
      class={`grid h-[26px] w-full grid-cols-2 overflow-hidden rounded-[4px] border transition-colors ${
        bothDisabled()
          ? "border-transparent bg-control-disabled"
          : "border-border bg-control hover:border-border-strong"
      }`}
    >
      <button
        type="button"
        disabled={props.left.disabled}
        title={props.left.title}
        onClick={() => props.left.onClick()}
        class={`flex min-w-0 items-center gap-1.5 px-2 text-xs font-medium transition-colors select-none focus:outline-none ${segClasses(props.left)}`}
      >
        <PhIcon name={props.left.icon} size={15} />
        <span class="truncate">{props.left.label}</span>
      </button>

      <button
        type="button"
        disabled={props.right.disabled}
        title={props.right.title}
        onClick={() => props.right.onClick()}
        class={`flex min-w-0 items-center gap-1.5 border-l px-2 text-xs font-medium transition-colors select-none focus:outline-none ${
          bothDisabled() ? "border-transparent" : "border-border"
        } ${segClasses(props.right)}`}
      >
        <PhIcon name={props.right.icon} size={15} />
        <span class="truncate">{props.right.label}</span>
      </button>
    </div>
  );
}

interface AggregatedGroupField<T> {
  mixed: boolean;
  value: T | undefined;
  allInherited: boolean;
  inheritedFromName: string | null;
  canReset: boolean;
}

function aggregateGroupField<T>(
  groups: readonly GroupNode[],
  getter: (g: GroupNode) => { value: T; inheritedFrom: NodeId | null },
  getNodeName: (id: NodeId) => string,
): AggregatedGroupField<T> {
  if (groups.length === 0) {
    return {
      mixed: false,
      value: undefined,
      allInherited: false,
      inheritedFromName: null,
      canReset: false,
    };
  }
  const resolved = groups.map((g) => ({
    group: g,
    res: getter(g),
  }));
  const firstVal = resolved[0]!.res.value;
  const mixed = resolved.some((r) => r.res.value !== firstVal);
  const allInherited = resolved.every((r) => r.res.inheritedFrom !== null);
  const canReset = resolved.some((r) => r.group.parentId !== null && r.res.inheritedFrom === null);

  let inheritedFromName: string | null = null;
  if (allInherited) {
    const firstSrc = resolved[0]!.res.inheritedFrom;
    const sameSrc = firstSrc !== null && resolved.every((r) => r.res.inheritedFrom === firstSrc);
    if (sameSrc && firstSrc) {
      inheritedFromName = getNodeName(firstSrc);
    }
  }

  return {
    mixed,
    value: mixed ? undefined : firstVal,
    allInherited,
    inheritedFromName,
    canReset,
  };
}

export function ToolsSidebar() {
  const hasSelection = () => editorStore.selectedIds().length > 0;
  const hasSelectedSubgroup = () =>
    editorStore.selectedIds().some((id) => {
      const n = editorStore.doc().nodes[id];
      return n?.type === "group" && n.parentId !== null;
    });

  // Target groups for "Per-Group Sizing":
  // 1. If one or more groups are selected, target all selected groups.
  // 2. Otherwise target the actively edited / isolated group (Root if not isolated).
  const sizingTargetGroups = createMemo<GroupNode[]>(() => {
    const d = editorStore.doc();
    const selectedGroups = editorStore
      .selectedIds()
      .map((id) => d.nodes[id])
      .filter((n): n is GroupNode => n?.type === "group");
    if (selectedGroups.length > 0) return selectedGroups;
    const active = d.nodes[editorStore.activeGroupId()];
    if (active?.type === "group") return [active];
    const root = d.nodes[d.rootGroupId];
    return root?.type === "group" ? [root] : [];
  });

  const getGroupName = (id: NodeId): string => {
    const n = editorStore.doc().nodes[id];
    return n?.type === "group" ? n.name : id;
  };

  const targetSummary = createMemo(() => {
    const grps = sizingTargetGroups();
    if (grps.length === 0) return { short: "Root", dialogTarget: 'group "Root"' };
    if (grps.length === 1) {
      const g = grps[0]!;
      const label = g.parentId === null ? `${g.name} (Root)` : g.name;
      return { short: g.name, dialogTarget: `group "${label}"` };
    }
    const names = grps.slice(0, 3).map((g) => `"${g.name}"`).join(", ");
    const suffix = grps.length > 3 ? ` +${grps.length - 3} more` : "";
    return {
      short: `${grps.length} groups`,
      dialogTarget: `${grps.length} groups (${names}${suffix})`,
    };
  });

  const sizingAgg = createMemo(() => {
    const d = editorStore.doc();
    const grps = sizingTargetGroups();
    return {
      pitchX: aggregateGroupField(grps, (g) => resolveGridGeometry(d, g.id).pitchX, getGroupName),
      pitchY: aggregateGroupField(grps, (g) => resolveGridGeometry(d, g.id).pitchY, getGroupName),
      insetX: aggregateGroupField(grps, (g) => resolveGridGeometry(d, g.id).insetX, getGroupName),
      insetY: aggregateGroupField(
        grps,
        (g) => {
          const r = resolveGridGeometry(d, g.id);
          return { value: r.effective.insetY, inheritedFrom: r.insetY.inheritedFrom };
        },
        getGroupName,
      ),
      insetYLinked: aggregateGroupField(
        grps,
        (g) => resolveGridGeometry(d, g.id).insetYLinked,
        getGroupName,
      ),
      outerCornerRadius: aggregateGroupField(
        grps,
        (g) => resolveGridGeometry(d, g.id).outerCornerRadius,
        getGroupName,
      ),
      innerCornerRadius: aggregateGroupField(
        grps,
        (g) => {
          const r = resolveGridGeometry(d, g.id);
          return {
            value: r.effective.innerCornerRadius,
            inheritedFrom: r.innerCornerRadius.inheritedFrom,
          };
        },
        getGroupName,
      ),
      innerRadiusLinked: aggregateGroupField(
        grps,
        (g) => resolveGridGeometry(d, g.id).innerRadiusLinked,
        getGroupName,
      ),
    };
  });

  const unitSizeSummary = createMemo(() => {
    const agg = sizingAgg();
    if (agg.pitchX.mixed || agg.pitchY.mixed || !agg.pitchX.value || !agg.pitchY.value) {
      return { text: "Mixed", inherited: false };
    }
    const px = Number(agg.pitchX.value).toFixed(2);
    const py = Number(agg.pitchY.value).toFixed(2);
    return {
      text: `${px} × ${py} mm`,
      inherited: agg.pitchX.allInherited && agg.pitchY.allInherited,
    };
  });

  const keycapSizeSummary = createMemo(() => {
    const d = editorStore.doc();
    const grps = sizingTargetGroups();
    if (grps.length === 0) return { text: "—", inherited: false };
    const dims = grps.map((g) => {
      const r = resolveGridGeometry(d, g.id);
      const eff = r.effective;
      const capW = D(eff.pitchX).minus(D(eff.insetX).times(2));
      const capH = D(eff.pitchY).minus(D(eff.insetY).times(2));
      return {
        w: Math.max(0, capW.toNumber()).toFixed(2),
        h: Math.max(0, capH.toNumber()).toFixed(2),
        inherited: r.insetX.inheritedFrom !== null && r.insetY.inheritedFrom !== null,
      };
    });
    const first = dims[0]!;
    const mixed = dims.some((x) => x.w !== first.w || x.h !== first.h);
    if (mixed) return { text: "Mixed", inherited: false };
    return {
      text: `${first.w} × ${first.h} mm`,
      inherited: dims.every((x) => x.inherited),
    };
  });

  const preview1U = createMemo(() => {
    const grps = sizingTargetGroups();
    if (grps.length === 0) return null;
    const agg = sizingAgg();
    if (agg.pitchX.mixed || agg.pitchY.mixed || agg.insetX.mixed || agg.insetY.mixed) {
      return null;
    }
    const eff = resolveGridGeometry(editorStore.doc(), grps[0]!.id).effective;
    const px = D(eff.pitchX);
    const py = D(eff.pitchY);
    const ix = D(eff.insetX);
    const iy = D(eff.insetY);
    const capW = px.minus(ix.times(2));
    const capH = py.minus(iy.times(2));
    const outerR = D(eff.outerCornerRadius).toNumber();
    return {
      pitchW: px.toNumber(),
      pitchH: py.toNumber(),
      capW: Math.max(0, capW.toNumber()),
      capH: Math.max(0, capH.toNumber()),
      capWStr: formatDecimalForDisplay(capW.gt(0) ? capW.toString() : "0", 2),
      capHStr: formatDecimalForDisplay(capH.gt(0) ? capH.toString() : "0", 2),
      insetX: ix.toNumber(),
      insetY: iy.toNumber(),
      outerR,
    };
  });

  const updateTargetGroupsGeometry = (
    patch: Partial<NonNullable<GroupNode["geometry"]>>,
    label: string,
  ) => {
    const ids = sizingTargetGroups().map((g) => g.id);
    if (ids.length === 0) return;
    editorStore.mutateDocument((draft) => {
      for (const gid of ids) {
        const grp = draft.nodes[gid];
        if (!grp || grp.type !== "group") continue;
        grp.geometry = { ...(grp.geometry ?? {}), ...patch };
      }
    }, label);
  };

  const resetTargetGroupsGeometryFields = (
    keys: (keyof NonNullable<GroupNode["geometry"]>)[],
    label: string,
  ) => {
    const ids = sizingTargetGroups()
      .filter((g) => g.parentId !== null)
      .map((g) => g.id);
    if (ids.length === 0) return;
    editorStore.mutateDocument((draft) => {
      for (const gid of ids) {
        const grp = draft.nodes[gid];
        if (!grp || grp.type !== "group" || !grp.geometry) continue;
        for (const k of keys) delete grp.geometry[k];
      }
    }, label);
  };

  const pitchInheritanceBanner = createMemo(() => {
    const agg = sizingAgg();
    if (!agg.pitchX.allInherited || !agg.pitchY.allInherited) return null;
    if (agg.pitchX.inheritedFromName && agg.pitchX.inheritedFromName === agg.pitchY.inheritedFromName) {
      return `Inherited from group "${agg.pitchX.inheritedFromName}"`;
    }
    return "Inherited from parent group";
  });

  const keycapInheritanceBanner = createMemo(() => {
    const agg = sizingAgg();
    if (
      !agg.insetX.allInherited ||
      !agg.insetY.allInherited ||
      !agg.outerCornerRadius.allInherited ||
      !agg.innerCornerRadius.allInherited
    ) {
      return null;
    }
    if (agg.insetX.inheritedFromName) {
      return `Inherited from group "${agg.insetX.inheritedFromName}"`;
    }
    return "Inherited from parent group";
  });

  return (
    <aside class="flex w-[231px] shrink-0 flex-col gap-3.5 overflow-y-auto border-r border-border bg-navbar px-[15px] py-2.5 select-none">
      {/* Keys */}
      <div class="flex flex-col gap-1.5">
        <span class="text-xs font-medium text-text-muted">Keys</span>
        <SplitButton
          fullWidth
          align="left"
          label="Add Key"
          icon="plus"
          title="Add a 1×1U key into the active group"
          onClick={() => editorStore.addKey()}
          options={[
            {
              id: "special-modal",
              label: "Special Key Dialog...",
              icon: "keyboard",
              description: "Preview and insert ISO / Stepped keys",
              onSelect: () => editorStore.setPendingModal({ type: "special-key" }),
            },
            ...SPECIAL_KEY_PRESETS.map((preset) => ({
              id: preset.id,
              label: `Add ${preset.label}`,
              description: preset.description,
              onSelect: () => editorStore.addSpecialKey(preset.id),
            })),
          ]}
        />
      </div>

      {/* Groups */}
      <div class="flex flex-col gap-1.5">
        <span class="text-xs font-medium text-text-muted">Groups</span>
        <DualSegmentedButton
          left={{
            label: "Group",
            icon: "unite-square",
            title: "Group selected items (Ctrl/Cmd+G)",
            disabled: !hasSelection(),
            onClick: () => editorStore.groupSelected(),
          }}
          right={{
            label: "Ungroup",
            icon: "subtract-square",
            title: "Ungroup selected subgroup (Ctrl/Cmd+Shift+G)",
            disabled: !hasSelectedSubgroup(),
            onClick: () => editorStore.requestUngroupSelected(),
          }}
        />
      </div>

      {/* Transform */}
      <div class="flex flex-col gap-1.5">
        <span class="text-xs font-medium text-text-muted">Transform</span>

        {/* Free Move | Snap (Snap opens popover to the right) */}
        <Popover
          side="right"
          widthClass="w-64"
          triggerClass="w-full"
          trigger={(p) => {
            const moveDisabled = !hasSelection() && editorStore.moveMode() === null;
            const moveActive = editorStore.moveMode() !== null;
            return (
              <div class="grid h-[26px] w-full grid-cols-2 overflow-hidden rounded-[4px] border border-border bg-control transition-colors hover:border-border-strong">
                <button
                  type="button"
                  disabled={moveDisabled}
                  title="Move selected items by cursor motion with snapping (M)"
                  onClick={() =>
                    moveActive ? editorStore.cancelMoveMode() : editorStore.startMoveMode()
                  }
                  class={`flex min-w-0 items-center gap-1.5 px-2 text-xs font-medium transition-colors select-none focus:outline-none ${
                    moveDisabled
                      ? "cursor-not-allowed bg-control-disabled text-text-disabled"
                      : moveActive
                        ? "bg-control-active text-control-active-fg"
                        : "bg-control text-text hover:bg-control-hover active:bg-control-pressed"
                  }`}
                >
                  <PhIcon name="arrows-out-cardinal" size={15} />
                  <span class="truncate">Free Move</span>
                </button>
                <button
                  type="button"
                  title="Move Mode snap filters"
                  onClick={p.toggle}
                  class={`flex min-w-0 items-center gap-1.5 border-l border-border px-2 text-xs font-medium transition-colors select-none focus:outline-none ${
                    p.open
                      ? "bg-control-active text-control-active-fg"
                      : "bg-control text-text hover:bg-control-hover active:bg-control-pressed"
                  }`}
                >
                  <PhIcon name="cursor-click" size={15} />
                  <span class="truncate">Snap</span>
                </button>
              </div>
            );
          }}
        >
          {() => {
            const snap = () => editorStore.preferences().snap;
            return (
              <div class="flex flex-col gap-3">
                <span class="text-xs font-semibold text-text">Move Mode Snap Filters</span>
                <FieldWrapper label="Grid Snap (Mutually Exclusive)">
                  <Select<SnapGridMode>
                    value={snap().gridMode}
                    options={[
                      { value: "group", label: "Group Grid (Active Group)" },
                      { value: "global", label: "Global Grid (Root)" },
                      { value: "none", label: "Disabled" },
                    ]}
                    onChange={(gridMode) => editorStore.updateSnapSettings({ gridMode })}
                  />
                </FieldWrapper>
                <div class="flex flex-col gap-1.5">
                  <span class="text-[11px] font-medium text-text-muted">Object Snaps</span>
                  <Checkbox
                    label="Key unit corners"
                    checked={snap().keyCorners}
                    onChange={(keyCorners) => editorStore.updateSnapSettings({ keyCorners })}
                  />
                  <Checkbox
                    label="Key unit edges"
                    checked={snap().keyEdges}
                    onChange={(keyEdges) => editorStore.updateSnapSettings({ keyEdges })}
                  />
                  <Checkbox
                    label="Key centers (switch stems)"
                    checked={snap().keyCenters}
                    onChange={(keyCenters) => editorStore.updateSnapSettings({ keyCenters })}
                  />
                </div>
                <p class="text-[10px] leading-snug text-text-muted">
                  Hold <strong class="text-text">Shift</strong> during Free Move mode to temporarily
                  disable all snapping for free-form placement.
                </p>
              </div>
            );
          }}
        </Popover>

        <DualSegmentedButton
          left={{
            label: "Flip H",
            icon: "flip-horizontal-fill",
            title: "Mirror selected items horizontally",
            disabled: !hasSelection(),
            onClick: () => editorStore.mirrorSelected("horizontal"),
          }}
          right={{
            label: "Flip V",
            icon: "flip-vertical-fill",
            title: "Mirror selected items vertically",
            disabled: !hasSelection(),
            onClick: () => editorStore.mirrorSelected("vertical"),
          }}
        />
      </div>

      {/* Modify */}
      <div class="flex flex-col gap-1.5">
        <span class="text-xs font-medium text-text-muted">Modify</span>
        <DualSegmentedButton
          left={{
            label: "Duplicate",
            icon: "copy-simple",
            title: "Duplicate selected items (Ctrl/Cmd+D)",
            disabled: !hasSelection(),
            onClick: () => editorStore.duplicateSelected(),
          }}
          right={{
            label: "Delete",
            icon: "trash",
            title: "Delete selected items (Delete / Backspace)",
            disabled: !hasSelection(),
            dangerHover: true,
            onClick: () => editorStore.requestDeleteSelected(),
          }}
        />
        <DualSegmentedButton
          left={{
            label: "Undo",
            icon: "arrow-counter-clockwise",
            title: "Undo (Ctrl/Cmd+Z)",
            disabled: !editorStore.canUndo(),
            onClick: () => editorStore.undo(),
          }}
          right={{
            label: "Redo",
            icon: "arrow-clockwise",
            title: "Redo (Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y)",
            disabled: !editorStore.canRedo(),
            onClick: () => editorStore.redo(),
          }}
        />
      </div>

      {/* Per-Group Sizing */}
      <div class="flex flex-col gap-1.5">
        <div class="flex items-center justify-between gap-1">
          <span class="text-xs font-medium text-text-muted">Per-Group Sizing</span>
          <span
            title={`Targeting ${targetSummary().dialogTarget}`}
            class="max-w-[92px] truncate rounded bg-control px-1.5 py-px text-[10px] font-medium text-text-muted"
          >
            {targetSummary().short}
          </span>
        </div>

        {/* Unit Size Popover Trigger */}
        <Popover
          side="right"
          widthClass="w-80"
          triggerClass="w-full"
          trigger={(p) => (
            <button
              type="button"
              onClick={p.toggle}
              title={`Edit unit / grid pitch for ${targetSummary().dialogTarget}`}
              class={`flex h-[26px] w-full items-stretch overflow-hidden rounded-[4px] border text-xs font-medium transition-colors select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-selection ${
                p.open
                  ? "border-control-active bg-control-active text-control-active-fg"
                  : "border-border bg-control text-text hover:border-border-strong hover:bg-control-hover active:bg-control-pressed"
              }`}
            >
              <span class="flex w-[96px] shrink-0 items-center gap-1.5 px-1.5">
                <PhIcon name="bounding-box" size={15} />
                <span class="truncate">Unit Size</span>
              </span>
              <span
                class={`flex min-w-0 flex-1 items-center border-l px-2 text-[11px] tabular-nums ${
                  p.open
                    ? "border-control-active-fg/25 text-control-active-fg"
                    : unitSizeSummary().inherited
                      ? "border-border italic text-text-inherited"
                      : "border-border text-text"
                }`}
              >
                <span class="truncate">{unitSizeSummary().text}</span>
              </span>
            </button>
          )}
        >
          {() => {
            const agg = () => sizingAgg();
            return (
              <div class="flex flex-col gap-3">
                <div class="flex items-start justify-between gap-2">
                  <div class="flex min-w-0 flex-col gap-0.5">
                    <span class="text-xs font-semibold text-text">
                      Unit Size for {targetSummary().dialogTarget}
                    </span>
                    <Show when={pitchInheritanceBanner()}>
                      {(banner) => (
                        <span class="text-[10px] italic text-text-inherited">{banner()}</span>
                      )}
                    </Show>
                  </div>
                  <Show when={agg().pitchX.canReset || agg().pitchY.canReset}>
                    <button
                      type="button"
                      onClick={() =>
                        resetTargetGroupsGeometryFields(["pitchX", "pitchY"], "Reset unit size")
                      }
                      class="shrink-0 text-[11px] font-medium text-accent hover:underline"
                    >
                      Reset
                    </button>
                  </Show>
                </div>

                <div class="grid grid-cols-2 gap-2">
                  <FieldWrapper
                    label="Pitch X"
                    inherited={agg().pitchX.allInherited}
                    inheritedFromLabel={agg().pitchX.inheritedFromName}
                  >
                    <DecimalInput
                      value={agg().pitchX.value}
                      mixed={agg().pitchX.mixed}
                      inherited={agg().pitchX.allInherited}
                      positiveOnly
                      suffix="mm"
                      onCommit={(val) => updateTargetGroupsGeometry({ pitchX: val }, "Set pitch X")}
                    />
                  </FieldWrapper>
                  <FieldWrapper
                    label="Pitch Y"
                    inherited={agg().pitchY.allInherited}
                    inheritedFromLabel={agg().pitchY.inheritedFromName}
                  >
                    <DecimalInput
                      value={agg().pitchY.value}
                      mixed={agg().pitchY.mixed}
                      inherited={agg().pitchY.allInherited}
                      positiveOnly
                      suffix="mm"
                      onCommit={(val) => updateTargetGroupsGeometry({ pitchY: val }, "Set pitch Y")}
                    />
                  </FieldWrapper>
                </div>

                <FieldWrapper label="Presets">
                  <div class="flex flex-col gap-1">
                    <For each={PITCH_PRESETS}>
                      {(preset) => (
                        <button
                          type="button"
                          onClick={() =>
                            updateTargetGroupsGeometry(
                              { pitchX: preset.pitchX, pitchY: preset.pitchY },
                              `Apply preset ${preset.label}`,
                            )
                          }
                          class="rounded-[4px] border border-border bg-input px-2 py-1 text-left text-xs text-text transition-colors hover:border-border-strong hover:bg-panel-hover"
                        >
                          {preset.label}
                        </button>
                      )}
                    </For>
                  </div>
                </FieldWrapper>

                <div class="rounded-[4px] border border-border bg-panel px-2 py-1.5 text-[10px] leading-snug text-text-muted">
                  Unit size settings apply per group. Changes affect {targetSummary().dialogTarget}{" "}
                  and any child groups that inherit from it.
                </div>
              </div>
            );
          }}
        </Popover>

        {/* Keycap Size Popover Trigger */}
        <Popover
          side="right"
          widthClass="w-80"
          triggerClass="w-full"
          trigger={(p) => (
            <button
              type="button"
              onClick={p.toggle}
              title={`Edit keycap insets & corner fillets for ${targetSummary().dialogTarget}`}
              class={`flex h-[26px] w-full items-stretch overflow-hidden rounded-[4px] border text-xs font-medium transition-colors select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-selection ${
                p.open
                  ? "border-control-active bg-control-active text-control-active-fg"
                  : "border-border bg-control text-text hover:border-border-strong hover:bg-control-hover active:bg-control-pressed"
              }`}
            >
              <span class="flex w-[96px] shrink-0 items-center gap-1.5 px-1.5">
                <PhIcon name="cube-focus" size={15} />
                <span class="truncate">Keycap Size</span>
              </span>
              <span
                class={`flex min-w-0 flex-1 items-center border-l px-2 text-[11px] tabular-nums ${
                  p.open
                    ? "border-control-active-fg/25 text-control-active-fg"
                    : keycapSizeSummary().inherited
                      ? "border-border italic text-text-inherited"
                      : "border-border text-text"
                }`}
              >
                <span class="truncate">{keycapSizeSummary().text}</span>
              </span>
            </button>
          )}
        >
          {() => {
            const agg = () => sizingAgg();
            const prev = () => preview1U();
            const canResetAny = () =>
              agg().insetX.canReset ||
              agg().insetY.canReset ||
              agg().outerCornerRadius.canReset ||
              agg().innerCornerRadius.canReset;
            const yLinked = () => agg().insetYLinked.value === true && !agg().insetYLinked.mixed;
            const innerLinked = () =>
              agg().innerRadiusLinked.value === true && !agg().innerRadiusLinked.mixed;

            return (
              <div class="flex flex-col gap-3">
                <div class="flex items-start justify-between gap-2">
                  <div class="flex min-w-0 flex-col gap-0.5">
                    <span class="text-xs font-semibold text-text">
                      Keycap Size for {targetSummary().dialogTarget}
                    </span>
                    <Show when={keycapInheritanceBanner()}>
                      {(banner) => (
                        <span class="text-[10px] italic text-text-inherited">{banner()}</span>
                      )}
                    </Show>
                  </div>
                  <Show when={canResetAny()}>
                    <button
                      type="button"
                      onClick={() =>
                        resetTargetGroupsGeometryFields(
                          [
                            "insetX",
                            "insetY",
                            "insetYLinked",
                            "outerCornerRadius",
                            "innerCornerRadius",
                            "innerRadiusLinked",
                          ],
                          "Reset keycap geometry",
                        )
                      }
                      class="shrink-0 text-[11px] font-medium text-accent hover:underline"
                    >
                      Reset all
                    </button>
                  </Show>
                </div>

                {/* Live 1U Key Preview (shown when target groups share uniform unit/inset) */}
                <Show when={prev()}>
                  {(pv) => (
                    <div class="flex items-center gap-3 rounded-[4px] border border-border bg-panel p-2.5">
                      <svg
                        viewBox={`-1 -1 ${pv().pitchW + 2} ${pv().pitchH + 2}`}
                        class="h-14 w-14 shrink-0"
                      >
                        <rect
                          x="0"
                          y="0"
                          width={pv().pitchW}
                          height={pv().pitchH}
                          fill="none"
                          stroke="#64748b"
                          stroke-width="0.25"
                          stroke-dasharray="0.8 0.6"
                        />
                        <rect
                          x={pv().insetX}
                          y={pv().insetY}
                          width={pv().capW}
                          height={pv().capH}
                          rx={Math.min(pv().outerR, pv().capW / 2, pv().capH / 2)}
                          fill="#cbd5e1"
                          stroke="#475569"
                          stroke-width="0.3"
                        />
                      </svg>
                      <div class="flex flex-col text-xs">
                        <span class="text-[11px] text-text-muted">Resulting 1U Keycap</span>
                        <span class="font-mono font-semibold text-text">
                          {pv().capWStr} × {pv().capHStr} mm
                        </span>
                        <span class="mt-0.5 text-[11px] text-text-muted">
                          Unit: {formatDecimalForDisplay(String(pv().pitchW), 2)} ×{" "}
                          {formatDecimalForDisplay(String(pv().pitchH), 2)} mm
                        </span>
                      </div>
                    </div>
                  )}
                </Show>

                <div class="grid grid-cols-2 gap-2">
                  <FieldWrapper
                    label="Inset X"
                    inherited={agg().insetX.allInherited}
                    inheritedFromLabel={agg().insetX.inheritedFromName}
                  >
                    <DecimalInput
                      value={agg().insetX.value}
                      mixed={agg().insetX.mixed}
                      inherited={agg().insetX.allInherited}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        updateTargetGroupsGeometry(
                          yLinked() ? { insetX: val, insetY: val } : { insetX: val },
                          "Set keycap inset X",
                        )
                      }
                    />
                  </FieldWrapper>
                  <FieldWrapper
                    label="Inset Y"
                    inherited={agg().insetY.allInherited}
                    inheritedFromLabel={agg().insetY.inheritedFromName}
                    disabled={yLinked()}
                  >
                    <DecimalInput
                      value={agg().insetY.value}
                      mixed={agg().insetY.mixed}
                      inherited={agg().insetY.allInherited}
                      disabled={yLinked()}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        updateTargetGroupsGeometry({ insetY: val }, "Set keycap inset Y")
                      }
                    />
                  </FieldWrapper>
                </div>

                <Checkbox
                  label="Define Y inset separately from X"
                  checked={!yLinked()}
                  indeterminate={agg().insetYLinked.mixed}
                  onChange={(separate) =>
                    updateTargetGroupsGeometry(
                      {
                        insetYLinked: !separate,
                        ...(separate
                          ? {}
                          : agg().insetX.value !== undefined
                            ? { insetY: agg().insetX.value }
                            : {}),
                      },
                      "Toggle separate Y inset",
                    )
                  }
                />

                <div class="grid grid-cols-2 gap-2">
                  <FieldWrapper
                    label="Outer Fillet"
                    inherited={agg().outerCornerRadius.allInherited}
                    inheritedFromLabel={agg().outerCornerRadius.inheritedFromName}
                  >
                    <DecimalInput
                      value={agg().outerCornerRadius.value}
                      mixed={agg().outerCornerRadius.mixed}
                      inherited={agg().outerCornerRadius.allInherited}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        updateTargetGroupsGeometry(
                          innerLinked()
                            ? { outerCornerRadius: val, innerCornerRadius: val }
                            : { outerCornerRadius: val },
                          "Set outer fillet radius",
                        )
                      }
                    />
                  </FieldWrapper>
                  <FieldWrapper
                    label="Inner Fillet"
                    inherited={agg().innerCornerRadius.allInherited}
                    inheritedFromLabel={agg().innerCornerRadius.inheritedFromName}
                    disabled={innerLinked()}
                  >
                    <DecimalInput
                      value={agg().innerCornerRadius.value}
                      mixed={agg().innerCornerRadius.mixed}
                      inherited={agg().innerCornerRadius.allInherited}
                      disabled={innerLinked()}
                      min={0}
                      suffix="mm"
                      onCommit={(val) =>
                        updateTargetGroupsGeometry(
                          { innerCornerRadius: val },
                          "Set inner fillet radius",
                        )
                      }
                    />
                  </FieldWrapper>
                </div>

                <Checkbox
                  label="Define inner fillet radius separately"
                  checked={!innerLinked()}
                  indeterminate={agg().innerRadiusLinked.mixed}
                  onChange={(separate) =>
                    updateTargetGroupsGeometry(
                      {
                        innerRadiusLinked: !separate,
                        ...(separate
                          ? {}
                          : agg().outerCornerRadius.value !== undefined
                            ? { innerCornerRadius: agg().outerCornerRadius.value }
                            : {}),
                      },
                      "Toggle separate inner fillet",
                    )
                  }
                />

                <FieldWrapper label="Inset Presets">
                  <div class="flex flex-col gap-1">
                    <For each={KEYCAP_INSET_PRESETS}>
                      {(preset) => (
                        <button
                          type="button"
                          onClick={() =>
                            updateTargetGroupsGeometry(
                              {
                                insetX: preset.insetX,
                                insetY: preset.insetY,
                                insetYLinked: true,
                              },
                              `Apply preset ${preset.label}`,
                            )
                          }
                          class="rounded-[4px] border border-border bg-input px-2 py-1 text-left text-xs text-text transition-colors hover:border-border-strong hover:bg-panel-hover"
                        >
                          {preset.label}
                        </button>
                      )}
                    </For>
                  </div>
                </FieldWrapper>

                <div class="rounded-[4px] border border-border bg-panel px-2 py-1.5 text-[10px] leading-snug text-text-muted">
                  Keycap size &amp; fillet settings apply per group. Changes affect{" "}
                  {targetSummary().dialogTarget} and inheriting children (keys can still override
                  individually in the Physical pane).
                </div>
              </div>
            );
          }}
        </Popover>
      </div>
    </aside>
  );
}
