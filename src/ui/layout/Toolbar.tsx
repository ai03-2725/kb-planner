import { For, Show } from "solid-js";
import { D, formatDecimalForDisplay } from "../../engine/decimal";
import { KEYCAP_INSET_PRESETS, PITCH_PRESETS } from "../../model/defaults";
import { resolveGridGeometry } from "../../model/resolve";
import type {
  CollisionMode,
  EmptyGroupBehavior,
  GroupNode,
  SnapGridMode,
} from "../../model/schema";
import { editorStore } from "../../state/editorStore";
import { Button, SplitButton } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { DecimalInput } from "../primitives/DecimalInput";
import { FieldWrapper } from "../primitives/FieldWrapper";
import { Popover } from "../primitives/Popover";
import { Select } from "../primitives/Select";

function ToolbarDivider() {
  return <div class="mx-0.5 h-5 w-px shrink-0 bg-border" />;
}

export function Toolbar() {
  let fileInputRef: HTMLInputElement | undefined;
  let kleFileInputRef: HTMLInputElement | undefined;

  const activeGroupName = () => {
    const n = editorStore.doc().nodes[editorStore.activeGroupId()];
    return n?.type === "group" ? n.name : "Root";
  };

  const activeGeom = () => resolveGridGeometry(editorStore.doc(), editorStore.activeGroupId());
  const isRootActive = () => editorStore.activeGroupId() === editorStore.doc().rootGroupId;

  const updateActiveGroupGeometry = (
    patch: Partial<NonNullable<GroupNode["geometry"]>>,
    label: string,
  ) => {
    const gid = editorStore.activeGroupId();
    editorStore.mutateDocument((draft) => {
      const grp = draft.nodes[gid];
      if (!grp || grp.type !== "group") return;
      grp.geometry = { ...(grp.geometry ?? {}), ...patch };
    }, label);
  };

  const resetActiveGroupGeometryField = (
    keys: (keyof NonNullable<GroupNode["geometry"]>)[],
    label: string,
  ) => {
    const gid = editorStore.activeGroupId();
    if (gid === editorStore.doc().rootGroupId) return;
    editorStore.mutateDocument((draft) => {
      const grp = draft.nodes[gid];
      if (!grp || grp.type !== "group" || !grp.geometry) return;
      for (const k of keys) delete grp.geometry[k];
    }, label);
  };

  const handleExportJson = () => {
    const text = editorStore.exportJsonText();
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = (editorStore.doc().name || "keyboard")
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-");
    a.href = url;
    a.download = `${safeName}.kbp.json`;
    a.click();
    URL.revokeObjectURL(url);
    editorStore.showToast("Exported Keyboard Planner JSON");
  };

  const handleFileChange = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      editorStore.importJsonText(text);
    });
    input.value = "";
  };

  const handleKleFileChange = (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      editorStore.importKleText(text);
    });
    input.value = "";
  };

  const preview1U = () => {
    const eff = activeGeom().effective;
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
  };

  const hasSelection = () => editorStore.selectedIds().length > 0;
  const hasSelectedSubgroup = () =>
    editorStore.selectedIds().some((id) => {
      const n = editorStore.doc().nodes[id];
      return n?.type === "group" && n.parentId !== null;
    });

  return (
    <div class="flex flex-wrap items-center gap-1.5 border-b border-border bg-panel px-2.5 py-1.5">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        class="hidden"
        onChange={handleFileChange}
      />
      <input
        ref={kleFileInputRef}
        type="file"
        accept=".json,.txt,application/json,text/plain"
        class="hidden"
        onChange={handleKleFileChange}
      />

      {/* Add Key / Special Key */}
      <div class="flex items-center gap-1">
        <Button onClick={() => editorStore.addKey()} title="Add a 1×1U key into the active group">
          + Key
        </Button>
        <Button
          onClick={() => editorStore.setPendingModal({ type: "special-key" })}
          title="Add ISO Enter, Big-Ass Enter, or Stepped key"
        >
          + Special
        </Button>
      </div>

      <ToolbarDivider />

      {/* Group / Delete */}
      <div class="flex items-center gap-1">
        <Button onClick={() => editorStore.addGroup()} title="Create an empty subgroup">
          + Group
        </Button>
        <Button
          disabled={!hasSelection()}
          onClick={() => editorStore.groupSelected()}
          title="Group selected items (Ctrl/Cmd+G)"
        >
          Group
        </Button>
        <Button
          disabled={!hasSelectedSubgroup()}
          onClick={() => editorStore.requestUngroupSelected()}
          title="Ungroup selected subgroup (Ctrl/Cmd+Shift+G)"
        >
          Ungroup
        </Button>
        <Button
          variant="danger"
          disabled={!hasSelection()}
          onClick={() => editorStore.requestDeleteSelected()}
          title="Delete selected items (Delete / Backspace)"
        >
          Delete
        </Button>
      </div>

      <ToolbarDivider />

      {/* Move Mode (M) & Mirror */}
      <div class="flex items-center gap-1">
        <Button
          active={editorStore.moveMode() !== null}
          disabled={!hasSelection() && editorStore.moveMode() === null}
          onClick={() =>
            editorStore.moveMode() !== null
              ? editorStore.cancelMoveMode()
              : editorStore.startMoveMode()
          }
          title="Move selected items by cursor motion with snapping (M)"
        >
          Move (M)
        </Button>
        <Popover
          widthClass="w-64"
          trigger={(p) => (
            <Button active={p.open} onClick={p.toggle} title="Move mode snap filters">
              Snap
            </Button>
          )}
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
                  Hold <strong class="text-text">Shift</strong> during Move mode to temporarily
                  disable all snapping for free-form placement.
                </p>
              </div>
            );
          }}
        </Popover>
        <Button
          disabled={!hasSelection()}
          onClick={() => editorStore.mirrorSelected("horizontal")}
          title="Mirror selected items horizontally"
        >
          Flip H
        </Button>
        <Button
          disabled={!hasSelection()}
          onClick={() => editorStore.mirrorSelected("vertical")}
          title="Mirror selected items vertically"
        >
          Flip V
        </Button>
      </div>

      <ToolbarDivider />

      {/* Undo / Redo */}
      <div class="flex items-center gap-1">
        <Button
          disabled={!editorStore.canUndo()}
          onClick={() => editorStore.undo()}
          title="Undo (Ctrl/Cmd+Z)"
        >
          Undo
        </Button>
        <Button
          disabled={!editorStore.canRedo()}
          onClick={() => editorStore.redo()}
          title="Redo (Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y)"
        >
          Redo
        </Button>
      </div>

      <ToolbarDivider />

      {/* Unit / Grid Size Popover */}
      <Popover
        widthClass="w-72"
        trigger={(p) => (
          <Button active={p.open} onClick={p.toggle} title="Unit / Grid Size (applies to active group)">
            Pitch: {formatDecimalForDisplay(activeGeom().effective.pitchX, 2)}×
            {formatDecimalForDisplay(activeGeom().effective.pitchY, 2)} mm
          </Button>
        )}
      >
        {() => {
          const g = () => activeGeom();
          return (
            <div class="flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-text">
                  Unit / Grid Size ({isRootActive() ? "Root Default" : `Group: ${activeGroupName()}`})
                </span>
                <Show when={!isRootActive() && (!g().pitchX.inheritedFrom || !g().pitchY.inheritedFrom)}>
                  <button
                    type="button"
                    onClick={() => resetActiveGroupGeometryField(["pitchX", "pitchY"], "Reset pitch")}
                    class="text-[11px] text-accent hover:underline"
                  >
                    Reset to inherited
                  </button>
                </Show>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <FieldWrapper label="Pitch X" inherited={g().pitchX.inheritedFrom !== null}>
                  <DecimalInput
                    value={g().pitchX.value}
                    inherited={g().pitchX.inheritedFrom !== null}
                    positiveOnly
                    suffix="mm"
                    onCommit={(val) => updateActiveGroupGeometry({ pitchX: val }, "Set pitch X")}
                  />
                </FieldWrapper>
                <FieldWrapper label="Pitch Y" inherited={g().pitchY.inheritedFrom !== null}>
                  <DecimalInput
                    value={g().pitchY.value}
                    inherited={g().pitchY.inheritedFrom !== null}
                    positiveOnly
                    suffix="mm"
                    onCommit={(val) => updateActiveGroupGeometry({ pitchY: val }, "Set pitch Y")}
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
                          updateActiveGroupGeometry(
                            { pitchX: preset.pitchX, pitchY: preset.pitchY },
                            `Apply preset ${preset.label}`,
                          )
                        }
                        class="rounded border border-border bg-canvas px-2 py-1 text-left text-xs text-text hover:border-border-strong hover:bg-panel-hover"
                      >
                        {preset.label}
                      </button>
                    )}
                  </For>
                </div>
              </FieldWrapper>
              <p class="text-[10px] leading-snug text-text-muted">
                Sets the pitch for {isRootActive() ? "the root keyboard" : `"${activeGroupName()}"`}. Subgroups can override pitch in the Physical details pane.
              </p>
            </div>
          );
        }}
      </Popover>

      {/* Keycap Size / Inset / Corner Fillet Popover */}
      <Popover
        widthClass="w-80"
        trigger={(p) => (
          <Button active={p.open} onClick={p.toggle} title="Keycap Inset & Corner Fillets (applies to active group)">
            Keycap Size
          </Button>
        )}
      >
        {() => {
          const g = () => activeGeom();
          const prev = () => preview1U();
          return (
            <div class="flex flex-col gap-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-text">
                  Keycap Size &amp; Fillets ({isRootActive() ? "Root Default" : `Group: ${activeGroupName()}`})
                </span>
                <Show
                  when={
                    !isRootActive() &&
                    (g().insetX.inheritedFrom === null ||
                      g().insetY.inheritedFrom === null ||
                      g().outerCornerRadius.inheritedFrom === null ||
                      g().innerCornerRadius.inheritedFrom === null)
                  }
                >
                  <button
                    type="button"
                    onClick={() =>
                      resetActiveGroupGeometryField(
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
                    class="text-[11px] text-accent hover:underline"
                  >
                    Reset all
                  </button>
                </Show>
              </div>

              {/* Live 1U Key Preview */}
              <div class="flex items-center gap-3 rounded border border-border bg-canvas p-2.5">
                <svg
                  viewBox={`-1 -1 ${prev().pitchW + 2} ${prev().pitchH + 2}`}
                  class="h-16 w-16 shrink-0"
                >
                  <rect
                    x="0"
                    y="0"
                    width={prev().pitchW}
                    height={prev().pitchH}
                    fill="none"
                    stroke="#64748b"
                    stroke-width="0.25"
                    stroke-dasharray="0.8 0.6"
                  />
                  <rect
                    x={prev().insetX}
                    y={prev().insetY}
                    width={prev().capW}
                    height={prev().capH}
                    rx={Math.min(prev().outerR, prev().capW / 2, prev().capH / 2)}
                    fill="#cbd5e1"
                    stroke="#475569"
                    stroke-width="0.3"
                  />
                </svg>
                <div class="flex flex-col text-xs">
                  <span class="text-[11px] text-text-muted">Resulting 1U Keycap</span>
                  <span class="font-mono font-semibold text-text">
                    {prev().capWStr} × {prev().capHStr} mm
                  </span>
                  <span class="mt-0.5 text-[11px] text-text-muted">
                    Unit: {formatDecimalForDisplay(g().effective.pitchX, 2)} ×{" "}
                    {formatDecimalForDisplay(g().effective.pitchY, 2)} mm
                  </span>
                </div>
              </div>

              <div class="grid grid-cols-2 gap-2">
                <FieldWrapper label="Inset X" inherited={g().insetX.inheritedFrom !== null}>
                  <DecimalInput
                    value={g().insetX.value}
                    inherited={g().insetX.inheritedFrom !== null}
                    min={0}
                    suffix="mm"
                    onCommit={(val) =>
                      updateActiveGroupGeometry(
                        g().insetYLinked.value ? { insetX: val, insetY: val } : { insetX: val },
                        "Set keycap inset X",
                      )
                    }
                  />
                </FieldWrapper>
                <FieldWrapper
                  label="Inset Y"
                  inherited={g().insetY.inheritedFrom !== null}
                  disabled={g().insetYLinked.value}
                >
                  <DecimalInput
                    value={g().effective.insetY}
                    inherited={g().insetY.inheritedFrom !== null}
                    disabled={g().insetYLinked.value}
                    min={0}
                    suffix="mm"
                    onCommit={(val) => updateActiveGroupGeometry({ insetY: val }, "Set keycap inset Y")}
                  />
                </FieldWrapper>
              </div>

              <Checkbox
                label="Define Y inset separately from X"
                checked={!g().insetYLinked.value}
                onChange={(separate) =>
                  updateActiveGroupGeometry(
                    {
                      insetYLinked: !separate,
                      insetY: separate ? g().effective.insetY : g().effective.insetX,
                    },
                    "Toggle separate Y inset",
                  )
                }
              />

              <div class="grid grid-cols-2 gap-2">
                <FieldWrapper
                  label="Outer Fillet"
                  inherited={g().outerCornerRadius.inheritedFrom !== null}
                >
                  <DecimalInput
                    value={g().outerCornerRadius.value}
                    inherited={g().outerCornerRadius.inheritedFrom !== null}
                    min={0}
                    suffix="mm"
                    onCommit={(val) =>
                      updateActiveGroupGeometry(
                        g().innerRadiusLinked.value
                          ? { outerCornerRadius: val, innerCornerRadius: val }
                          : { outerCornerRadius: val },
                        "Set outer fillet radius",
                      )
                    }
                  />
                </FieldWrapper>
                <FieldWrapper
                  label="Inner Fillet"
                  inherited={g().innerCornerRadius.inheritedFrom !== null}
                  disabled={g().innerRadiusLinked.value}
                >
                  <DecimalInput
                    value={g().effective.innerCornerRadius}
                    inherited={g().innerCornerRadius.inheritedFrom !== null}
                    disabled={g().innerRadiusLinked.value}
                    min={0}
                    suffix="mm"
                    onCommit={(val) =>
                      updateActiveGroupGeometry(
                        { innerCornerRadius: val },
                        "Set inner fillet radius",
                      )
                    }
                  />
                </FieldWrapper>
              </div>

              <Checkbox
                label="Define inner fillet radius separately"
                checked={!g().innerRadiusLinked.value}
                onChange={(separate) =>
                  updateActiveGroupGeometry(
                    {
                      innerRadiusLinked: !separate,
                      innerCornerRadius: separate
                        ? g().effective.innerCornerRadius
                        : g().effective.outerCornerRadius,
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
                          updateActiveGroupGeometry(
                            {
                              insetX: preset.insetX,
                              insetY: preset.insetY,
                              insetYLinked: true,
                            },
                            `Apply preset ${preset.label}`,
                          )
                        }
                        class="rounded border border-border bg-canvas px-2 py-1 text-left text-xs text-text hover:border-border-strong hover:bg-panel-hover"
                      >
                        {preset.label}
                      </button>
                    )}
                  </For>
                </div>
              </FieldWrapper>
              <p class="text-[10px] leading-snug text-text-muted">
                Sets the default for {isRootActive() ? "the root keyboard" : `"${activeGroupName()}"`}. Individual subgroups and keys can override these values in the Physical details pane.
              </p>
            </div>
          );
        }}
      </Popover>

      <ToolbarDivider />

      {/* Collision Mode & Step Size */}
      <div class="flex items-center gap-1.5">
        <span class="text-[11px] text-text-muted">Check:</span>
        <Select<CollisionMode>
          class="w-32"
          value={editorStore.preferences().collisionMode}
          options={[
            { value: "unit", label: "Unit Bounds" },
            { value: "keycap", label: "Keycap Clearance" },
            { value: "none", label: "None" },
          ]}
          onChange={(mode) => editorStore.updatePreferences({ collisionMode: mode })}
        />
        <Show when={editorStore.preferences().collisionMode === "keycap"}>
          <div class="w-28" title="Minimum keycap clearance threshold (mm)">
            <DecimalInput
              value={editorStore.preferences().keycapMinClearanceMm}
              min={0}
              suffix="mm"
              onCommit={(val) => editorStore.updatePreferences({ keycapMinClearanceMm: val })}
            />
          </div>
        </Show>
      </div>

      <div class="flex items-center gap-1.5">
        <span class="text-[11px] text-text-muted">Step:</span>
        <div class="w-24" title="Arrow-key nudge step size in U (Shift=1U, Alt=Fine step)">
          <DecimalInput
            value={editorStore.preferences().nudgeStepU}
            positiveOnly
            suffix="U"
            onCommit={(val) => editorStore.updatePreferences({ nudgeStepU: val })}
          />
        </div>
      </div>

      {/* Editing Settings Popover */}
      <Popover
        align="right"
        widthClass="w-72"
        trigger={(p) => (
          <Button active={p.open} onClick={p.toggle} title="Editing settings & safeguards">
            Settings
          </Button>
        )}
      >
        {() => (
          <div class="flex flex-col gap-3">
            <span class="text-xs font-semibold text-text">Editing Settings</span>

            <FieldWrapper label="Fine Nudge Step (Alt/Option + Arrow)">
              <DecimalInput
                value={editorStore.preferences().fineNudgeStepU}
                positiveOnly
                suffix="U"
                onCommit={(val) => editorStore.updatePreferences({ fineNudgeStepU: val })}
              />
            </FieldWrapper>

            <FieldWrapper label="Rotation Step (Increment / Decrement)">
              <DecimalInput
                value={editorStore.preferences().angleStepDeg}
                positiveOnly
                suffix="°"
                onCommit={(val) => editorStore.updatePreferences({ angleStepDeg: val })}
              />
            </FieldWrapper>

            <Checkbox
              label="Warn when deleting a group"
              checked={editorStore.preferences().confirmDeleteGroup}
              onChange={(checked) => editorStore.updatePreferences({ confirmDeleteGroup: checked })}
            />

            <FieldWrapper label="When deleting all keys in a non-root group">
              <Select<EmptyGroupBehavior>
                value={editorStore.preferences().emptyGroupBehavior}
                options={[
                  { value: "ask", label: "Ask every time" },
                  { value: "keep", label: "Keep empty group" },
                  { value: "delete", label: "Delete empty group" },
                ]}
                onChange={(val) => editorStore.updatePreferences({ emptyGroupBehavior: val })}
              />
            </FieldWrapper>
          </div>
        )}
      </Popover>

      <div class="flex-1" />

      {/* Import (SplitButton with KLE dropdown) / Export JSON / New */}
      <div class="flex items-center gap-1">
        <SplitButton
          label="Import"
          title="Import Keyboard Planner JSON"
          onClick={() => fileInputRef?.click()}
          options={[
            {
              id: "kle",
              label: "Import KLE JSON...",
              onSelect: () => kleFileInputRef?.click(),
            },
          ]}
        />
        <Button onClick={handleExportJson} title="Export Keyboard Planner JSON">
          Export JSON
        </Button>
        <Button variant="ghost" onClick={() => editorStore.newDocument()} title="Start a blank layout">
          New
        </Button>
      </div>
    </div>
  );
}
