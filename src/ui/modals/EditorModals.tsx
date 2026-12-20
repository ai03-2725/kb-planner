import { createSignal, For, Show } from "solid-js";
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

  const modal = () => editorStore.pendingModal();
  const close = () => {
    setDontAskDeleteGroup(false);
    setRememberEmptyGroup(false);
    editorStore.setPendingModal(null);
  };

  return (
    <>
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
    </>
  );
}
