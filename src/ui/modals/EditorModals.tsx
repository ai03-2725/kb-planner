import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { KEYBOARD_PRESETS, matchesPresetQuery } from "../../data/presets";
import { buildResolvedKeyGeometry } from "../../engine/geometry";
import {
  createEmptyDocument,
  createSpecialKeyNode,
  SPECIAL_KEY_PRESETS,
  type SpecialKeyPresetId,
} from "../../model/defaults";
import type { GroupNode } from "../../model/schema";
import { contoursToSvgPathD } from "../../render/svgPath";
import { editorStore } from "../../state/editorStore";
import { Button } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { Modal } from "../primitives/Modal";
import { PhIcon } from "../primitives/PhIcon";
import { KleExportModal } from "./KleExportModal";
import { KleRawImportModal } from "./KleRawImportModal";

interface SpecialKeyPreviewData {
  viewBox: string;
  unitD: string;
  keycapD: string;
  keytopD: string;
  stemX: number;
  stemY: number;
}

const specialKeyPreviewCache = new Map<SpecialKeyPresetId, SpecialKeyPreviewData>();

function getSpecialKeyPreview(presetId: SpecialKeyPresetId): SpecialKeyPreviewData {
  const cached = specialKeyPreviewCache.get(presetId);
  if (cached) return cached;

  const doc = createEmptyDocument();
  const root = doc.nodes[doc.rootGroupId] as GroupNode;
  const key = createSpecialKeyNode(root.id, presetId, "0", "0");
  doc.nodes[key.id] = key;
  root.childIds.push(key.id);

  const geom = buildResolvedKeyGeometry(doc, key.id);
  const pad = 2.5;
  const vbX = geom.unitAabb.minX - pad;
  const vbY = geom.unitAabb.minY - pad;
  const vbW = geom.unitAabb.maxX - geom.unitAabb.minX + pad * 2;
  const vbH = geom.unitAabb.maxY - geom.unitAabb.minY + pad * 2;

  const data: SpecialKeyPreviewData = {
    viewBox: `${vbX} ${vbY} ${vbW} ${vbH}`,
    unitD: contoursToSvgPathD(geom.unitContours),
    keycapD: contoursToSvgPathD(geom.keycapContours),
    keytopD: contoursToSvgPathD(geom.keytopContours),
    stemX: geom.stemCenterMm.x,
    stemY: geom.stemCenterMm.y,
  };
  specialKeyPreviewCache.set(presetId, data);
  return data;
}

export function EditorModals() {
  const [dontAskDeleteGroup, setDontAskDeleteGroup] = createSignal(false);
  const [rememberEmptyGroup, setRememberEmptyGroup] = createSignal(false);
  const [presetQuery, setPresetQuery] = createSignal("");
  const [selectedPresetId, setSelectedPresetId] = createSignal<string | null>(null);
  const [loadingPreset, setLoadingPreset] = createSignal(false);

  const modal = () => editorStore.pendingModal();

  const filteredPresets = createMemo(() =>
    KEYBOARD_PRESETS.filter((preset) => matchesPresetQuery(preset, presetQuery())),
  );

  // Reset New Project modal state whenever it opens or closes
  createEffect(
    () => modal()?.type === "new-project",
    (isOpen) => {
      if (isOpen) {
        setPresetQuery("");
        setSelectedPresetId(null);
        setLoadingPreset(false);
      }
    },
  );

  // Clear selected preset if search filtering hides it
  createEffect(
    () => ({
      presets: filteredPresets(),
      selected: selectedPresetId(),
    }),
    ({ presets, selected }) => {
      if (selected !== null && !presets.some((p) => p.id === selected)) {
        setSelectedPresetId(null);
      }
    },
  );

  const close = () => {
    setDontAskDeleteGroup(false);
    setRememberEmptyGroup(false);
    setLoadingPreset(false);
    editorStore.setPendingModal(null);
  };

  const handleLoadPreset = async (mode: "grouped" | "ungrouped") => {
    const id = selectedPresetId();
    if (!id || loadingPreset()) return;
    setLoadingPreset(true);
    try {
      await editorStore.loadPreset(id, mode);
    } finally {
      setLoadingPreset(false);
    }
  };

  return (
    <>
      {/* New Project Modal (Blank Layout or Filterable Preset Picker) */}
      <Modal
        open={modal()?.type === "new-project"}
        title="New Project"
        onClose={close}
        widthClass="w-full max-w-md"
        footer={
          <div class="flex w-full items-center gap-2">
            <Button
              class="flex-1"
              size="md"
              variant="primary"
              disabled={selectedPresetId() === null || loadingPreset()}
              onClick={() => void handleLoadPreset("grouped")}
              title="Load selected preset preserving its layer groups"
            >
              Load preset grouped
            </Button>
            <Button
              class="flex-1"
              size="md"
              disabled={selectedPresetId() === null || loadingPreset()}
              onClick={() => void handleLoadPreset("ungrouped")}
              title="Load selected preset flattened into the root group"
            >
              Load preset ungrouped
            </Button>
          </div>
        }
      >
        <div class="flex flex-col gap-3">
          <Button
            size="md"
            variant="primary"
            class="w-full"
            disabled={loadingPreset()}
            onClick={() => editorStore.startBlankProject()}
          >
            <PhIcon name="plus-square" size={15} />
            <span>Start new blank layout</span>
          </Button>

          <div class="flex items-center gap-2 text-[11px] text-text-muted select-none">
            <div class="h-px flex-1 bg-border" />
            <span>...or start from a preset</span>
            <div class="h-px flex-1 bg-border" />
          </div>

          <div class="relative flex items-center">
            <span class="pointer-events-none absolute left-2.5 text-text-muted">
              <PhIcon name="magnifying-glass" size={14} />
            </span>
            <input
              type="text"
              aria-label="Search presets"
              placeholder="Search presets..."
              autocomplete="off"
              value={presetQuery()}
              onInput={(e) => setPresetQuery(e.currentTarget.value)}
              class="h-8 w-full rounded-[4px] border border-border bg-input pl-8 pr-7 text-xs text-text placeholder:text-text-muted transition-colors hover:border-border-strong focus:border-selection focus:outline-none"
            />
            <Show when={presetQuery().length > 0}>
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setPresetQuery("")}
                class="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-text-muted hover:bg-panel-hover hover:text-text"
              >
                <PhIcon name="x" size={12} />
              </button>
            </Show>
          </div>

          <div
            role="listbox"
            aria-label="Keyboard presets"
            class="h-64 overflow-y-auto rounded-[4px] border border-border bg-panel p-1"
          >
            <Show
              when={filteredPresets().length > 0}
              fallback={
                <div class="flex h-full items-center justify-center px-4 text-center text-xs text-text-muted">
                  No presets match "{presetQuery().trim()}"
                </div>
              }
            >
              <div class="flex flex-col gap-0.5">
                <For each={filteredPresets()}>
                  {(preset) => {
                    const isSelected = () => selectedPresetId() === preset.id;
                    return (
                      <button
                        type="button"
                        role="option"
                        aria-selected={isSelected() ? "true" : "false"}
                        onClick={() => setSelectedPresetId(preset.id)}
                        class={`flex w-full items-center justify-between rounded-[4px] px-2.5 py-2 text-left text-xs transition-colors select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-selection ${
                          isSelected()
                            ? "bg-control-active font-medium text-control-active-fg"
                            : "text-text hover:bg-panel-hover"
                        }`}
                      >
                        <span class="truncate">{preset.name}</span>
                        <Show when={isSelected()}>
                          <PhIcon name="check" size={14} />
                        </Show>
                      </button>
                    );
                  }}
                </For>
              </div>
            </Show>
          </div>
        </div>
      </Modal>

      {/* Unsaved Changes Overwrite Safeguard Modal */}
      <Show when={modal()?.type === "unsaved-changes" ? modal() : null}>
        {(m) => {
          const info = () =>
            m() as Extract<NonNullable<ReturnType<typeof modal>>, { type: "unsaved-changes" }>;
          return (
            <Modal
              open
              title="Unsaved Changes"
              onClose={close}
              widthClass="w-full max-w-md"
              footer={
                <div class="flex w-full flex-col gap-2">
                  <Button
                    size="md"
                    variant="primary"
                    class="w-full"
                    onClick={() => {
                      const next = info().onContinue;
                      editorStore.exportJsonToFile(true);
                      close();
                      next();
                    }}
                  >
                    Save current data to JSON and continue
                  </Button>
                  <Button
                    size="md"
                    variant="danger"
                    class="w-full"
                    onClick={() => {
                      const next = info().onContinue;
                      close();
                      next();
                    }}
                  >
                    Discard unsaved changes and continue
                  </Button>
                  <Button size="md" class="w-full" onClick={close}>
                    Cancel and return
                  </Button>
                </div>
              }
            >
              <div class="flex items-start gap-3">
                <span class="mt-0.5 text-warning">
                  <PhIcon name="warning" size={20} />
                </span>
                <p class="leading-relaxed text-text-muted">
                  Your current keyboard (<strong class="text-text">{editorStore.doc().name || "Untitled Keyboard"}</strong>)
                  has been edited since its last JSON export. Would you like to save it to JSON
                  before you {info().actionLabel}, or discard your unsaved changes?
                </p>
              </div>
            </Modal>
          );
        }}
      </Show>

      {/* Special Key Picker Modal with live exact contour previews */}
      <Modal
        open={modal()?.type === "special-key"}
        title="Add Special Key"
        onClose={close}
        widthClass="w-full max-w-xl"
      >
        <div class="grid grid-cols-2 gap-3">
          <For each={SPECIAL_KEY_PRESETS}>
            {(preset) => {
              const preview = getSpecialKeyPreview(preset.id);
              return (
                <button
                  type="button"
                  onClick={() => editorStore.addSpecialKey(preset.id)}
                  class="flex items-center gap-3 rounded-[4px] border border-border bg-input p-3 text-left transition-colors hover:border-border-strong hover:bg-panel-hover"
                >
                  <svg
                    viewBox={preview.viewBox}
                    class="h-16 w-20 shrink-0 rounded-[4px] bg-[#1e1e1e] p-1"
                  >
                    <path
                      d={preview.unitD}
                      fill="none"
                      stroke="#64748b"
                      stroke-width="0.4"
                      stroke-dasharray="1.2 0.8"
                    />
                    <path
                      d={preview.keycapD}
                      fill="#b8c0cc"
                      stroke="#475569"
                      stroke-width="0.5"
                    />
                    <path
                      d={preview.keytopD}
                      fill="#e2e6ec"
                      stroke="#94a3b8"
                      stroke-width="0.35"
                    />
                    {/* Switch / stem center crosshair */}
                    <line
                      x1={preview.stemX - 2}
                      y1={preview.stemY}
                      x2={preview.stemX + 2}
                      y2={preview.stemY}
                      stroke="#06b6d4"
                      stroke-width="0.6"
                    />
                    <line
                      x1={preview.stemX}
                      y1={preview.stemY - 2}
                      x2={preview.stemX}
                      y2={preview.stemY + 2}
                      stroke="#06b6d4"
                      stroke-width="0.6"
                    />
                  </svg>
                  <div class="flex flex-col gap-1">
                    <span class="text-xs font-semibold text-text">{preset.label}</span>
                    <span class="text-[11px] leading-snug text-text-muted">
                      {preset.description}
                    </span>
                  </div>
                </button>
              );
            }}
          </For>
        </div>
      </Modal>

      {/* Pitch Conversion Warning Modal (Ungroup / Drag-Reparent across differing pitches) */}
      <Show when={modal()?.type === "pitch-conversion" ? modal() : null}>
        {(m) => {
          const info = () =>
            m() as Extract<NonNullable<ReturnType<typeof modal>>, { type: "pitch-conversion" }>;
          return (
            <Modal
              open
              title={info().title}
              onClose={close}
              footer={
                <>
                  <Button onClick={close}>Cancel</Button>
                  <Button variant="primary" onClick={() => info().onConfirm()}>
                    Convert & Proceed
                  </Button>
                </>
              }
            >
              <div class="flex flex-col gap-3">
                <p class="leading-relaxed text-text-muted">{info().description}</p>
                <div class="grid grid-cols-2 gap-2 rounded-[4px] border border-border bg-panel p-2.5 font-mono text-xs">
                  <div>
                    <div class="font-sans text-[10px] uppercase text-text-muted">Source Pitch</div>
                    <div class="mt-0.5 text-text">{info().sourcePitch}</div>
                  </div>
                  <div>
                    <div class="font-sans text-[10px] uppercase text-text-muted">Target Pitch</div>
                    <div class="mt-0.5 text-accent">{info().targetPitch}</div>
                  </div>
                </div>
              </div>
            </Modal>
          );
        }}
      </Show>

      {/* Delete Group Warning Modal */}
      <Show when={modal()?.type === "delete-group" ? modal() : null}>
        {(m) => {
          const info = () =>
            m() as Extract<NonNullable<ReturnType<typeof modal>>, { type: "delete-group" }>;
          return (
            <Modal
              open
              title="Delete Group?"
              onClose={close}
              footer={
                <>
                  <Button onClick={close}>Cancel</Button>
                  <Button
                    onClick={() => {
                      const gids = info().groupIds;
                      close();
                      editorStore.executeUngroup(gids);
                    }}
                  >
                    Ungroup Instead
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => {
                      const allIds = info().allNodeIds;
                      if (dontAskDeleteGroup()) {
                        editorStore.updatePreferences({ confirmDeleteGroup: false });
                      }
                      close();
                      editorStore.executeDeleteNodes(allIds);
                    }}
                  >
                    Delete Group
                  </Button>
                </>
              }
            >
              <div class="flex flex-col gap-3">
                <p class="leading-relaxed text-text-muted">
                  Deleting {info().groupIds.length === 1 ? "this group" : "these groups"} will
                  permanently remove all keys and subgroups inside. You can ungroup instead to keep
                  the child keys in the parent group.
                </p>
                <Checkbox
                  label="Always delete without confirmation in the future"
                  checked={dontAskDeleteGroup()}
                  onChange={setDontAskDeleteGroup}
                />
              </div>
            </Modal>
          );
        }}
      </Show>

      {/* Empty Non-Root Group Modal */}
      <Show when={modal()?.type === "empty-group" ? modal() : null}>
        {(m) => {
          const info = () =>
            m() as Extract<NonNullable<ReturnType<typeof modal>>, { type: "empty-group" }>;
          return (
            <Modal
              open
              title="Group Now Empty"
              onClose={close}
              footer={
                <>
                  <Button
                    onClick={() => {
                      if (rememberEmptyGroup()) {
                        editorStore.updatePreferences({ emptyGroupBehavior: "keep" });
                      }
                      close();
                    }}
                  >
                    Keep Empty Group
                  </Button>
                  <Button
                    variant="danger"
                    onClick={() => {
                      const gids = info().groupIds;
                      if (rememberEmptyGroup()) {
                        editorStore.updatePreferences({ emptyGroupBehavior: "delete" });
                      }
                      close();
                      editorStore.executeDeleteNodes(gids);
                    }}
                  >
                    Delete Empty Group
                  </Button>
                </>
              }
            >
              <div class="flex flex-col gap-3">
                <p class="leading-relaxed text-text-muted">
                  All keys in{" "}
                  {info().groupIds.length === 1
                    ? "this subgroup"
                    : `${info().groupIds.length} subgroups`}{" "}
                  have been deleted. Would you like to keep or remove the empty group?
                </p>
                <Checkbox
                  label="Remember my choice (configurable in Options)"
                  checked={rememberEmptyGroup()}
                  onChange={setRememberEmptyGroup}
                />
              </div>
            </Modal>
          );
        }}
      </Show>

      {/* Import Error Modal (with one-click KLE fallback when KLE array detected) */}
      <Show when={modal()?.type === "import-error" ? modal() : null}>
        {(m) => {
          const info = () =>
            m() as Extract<NonNullable<ReturnType<typeof modal>>, { type: "import-error" }>;
          return (
            <Modal
              open
              title="Import Failed"
              onClose={close}
              footer={
                <>
                  <Show when={info().looksLikeKle && info().rawText}>
                    <Button
                      variant="primary"
                      onClick={() => {
                        const raw = info().rawText!;
                        close();
                        editorStore.importKleText(raw);
                      }}
                    >
                      Import as KLE JSON
                    </Button>
                  </Show>
                  <Button variant={info().looksLikeKle ? "default" : "primary"} onClick={close}>
                    OK
                  </Button>
                </>
              }
            >
              <p class="leading-relaxed text-text-muted">{info().message}</p>
            </Modal>
          );
        }}
      </Show>

      {/* KLE Raw Data Paste Import Modal */}
      <KleRawImportModal open={modal()?.type === "import-kle-raw"} onClose={close} />

      {/* Lossy KLE Export Modal */}
      <KleExportModal open={modal()?.type === "export-kle"} onClose={close} />
    </>
  );
}
