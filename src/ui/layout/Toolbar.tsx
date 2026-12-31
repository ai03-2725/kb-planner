import { Show } from "solid-js";
import { formatDecimalForDisplay } from "../../engine/decimal";
import {
  DEFAULT_CANVAS_COLOR,
  DEFAULT_ZOOM_SENSITIVITY,
  MAX_ZOOM_SENSITIVITY,
  MIN_ZOOM_SENSITIVITY,
  ZOOM_SENSITIVITY_STEP,
} from "../../model/defaults";
import type { CollisionMode, EmptyGroupBehavior } from "../../model/schema";
import { editorStore } from "../../state/editorStore";
import { Button, SplitButton } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { ColorInput } from "../primitives/ColorInput";
import { DecimalInput } from "../primitives/DecimalInput";
import { FieldWrapper } from "../primitives/FieldWrapper";
import { PhIcon } from "../primitives/PhIcon";
import { Popover } from "../primitives/Popover";
import { Select } from "../primitives/Select";
import { Slider } from "../primitives/Slider";

export function Toolbar() {
  let fileInputRef: HTMLInputElement | undefined;
  let kleFileInputRef: HTMLInputElement | undefined;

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

  const isKeycapClearance = () => editorStore.preferences().collisionMode === "keycap";
  const currentCanvasColor = () => editorStore.doc().canvasColor ?? DEFAULT_CANVAS_COLOR;
  const isCustomCanvasColor = () => editorStore.doc().canvasColor !== undefined;
  const zoomSensitivity = () => editorStore.preferences().zoomSensitivity;
  const isCustomZoomSensitivity = () => zoomSensitivity() !== DEFAULT_ZOOM_SENSITIVITY;

  const formatStepDisplay = (val: string, decimals = 2) => {
    const num = Number(val);
    if (Number.isFinite(num)) {
      return num.toFixed(decimals);
    }
    return formatDecimalForDisplay(val, decimals);
  };

  return (
    <div class="flex min-h-[36px] shrink-0 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-border bg-toolbar px-2.5 py-[5px]">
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

      {/* Project Name (Inline Editable) */}
      <input
        type="text"
        aria-label="Project name"
        placeholder="Project Name (Click to edit)"
        title="Click to rename project"
        value={editorStore.doc().name}
        onInput={(e) => {
          const name = e.currentTarget.value;
          editorStore.mutateDocument(
            (draft) => {
              draft.name = name;
            },
            "Rename keyboard",
            "rename-doc",
          );
        }}
        class="h-[26px] w-44 rounded-[4px] border border-transparent bg-transparent px-1.5 text-[13px] font-medium text-text-secondary transition-colors placeholder:text-text-muted hover:border-border hover:bg-input/60 focus:border-selection focus:bg-input focus:text-text focus:outline-none xl:w-52"
      />

      {/* Clearance Check */}
      <div class="flex items-center gap-1.5">
        <div class="flex items-center gap-1 text-xs font-medium text-text select-none">
          <PhIcon name="arrows-horizontal" size={15} />
          <span class="hidden lg:inline">Clearance Check</span>
        </div>

        <div class="inline-flex h-[26px] items-stretch">
          <div class="relative inline-flex items-center">
            <select
              aria-label="Clearance check mode"
              value={editorStore.preferences().collisionMode}
              onChange={(e) =>
                editorStore.updatePreferences({
                  collisionMode: e.currentTarget.value as CollisionMode,
                })
              }
              class={`h-[26px] appearance-none border border-border bg-input pl-2 pr-7 text-xs font-medium text-text transition-colors hover:border-border-strong hover:bg-input-hover focus:border-selection focus:outline-none ${
                isKeycapClearance() ? "rounded-l-[4px]" : "rounded-[4px]"
              }`}
            >
              <option value="unit">Unit Bounds</option>
              <option value="keycap">Keycap</option>
              <option value="none">None</option>
            </select>
            <span class="pointer-events-none absolute right-0 top-0 flex h-[26px] w-[24px] items-center justify-center border-l border-border text-text">
              <PhIcon name="caret-down" size={13} />
            </span>
          </div>

          <Show when={isKeycapClearance()}>
            <div class="w-[82px]" title="Minimum keycap clearance threshold (mm)">
              <DecimalInput
                value={editorStore.preferences().keycapMinClearanceMm}
                min={0}
                prefix="≤"
                suffix="mm"
                inputClass="!rounded-l-none !border-l-0"
                onCommit={(val) => editorStore.updatePreferences({ keycapMinClearanceMm: val })}
              />
            </div>
          </Show>
        </div>
      </div>

      {/* Step Increment (opens unified Step Increments dialog) */}
      <div class="flex items-center gap-1.5">
        <div class="flex items-center gap-1 text-xs font-medium text-text select-none">
          <PhIcon name="ruler" size={15} />
          <span class="hidden lg:inline">Step Increment</span>
        </div>

        <Popover
          widthClass="w-72"
          trigger={(p) => (
            <button
              type="button"
              onClick={p.toggle}
              title="Edit nudge, fine nudge, and rotation step increments"
              class={`inline-flex h-[26px] items-center overflow-hidden rounded-[4px] border text-xs font-medium tabular-nums transition-colors select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-selection ${
                p.open
                  ? "border-control-active bg-control-active text-control-active-fg"
                  : "border-border bg-input text-text hover:border-border-strong hover:bg-input-hover active:bg-input-pressed"
              }`}
            >
              <span class="px-2">
                {formatDecimalForDisplay(editorStore.preferences().nudgeStepU, 4)}U
              </span>
              <span
                class={`h-full w-px ${p.open ? "bg-control-active-fg/25" : "bg-border"}`}
              />
              <span class="px-2">
                {formatStepDisplay(editorStore.preferences().angleStepDeg, 2)}°
              </span>
            </button>
          )}
        >
          {() => (
            <div class="flex flex-col gap-3">
              <div class="flex flex-col gap-0.5">
                <span class="text-xs font-semibold text-text">Step Increments</span>
                <span class="text-[10px] text-text-muted">
                  Used by arrow-key nudging, key resizing, Move Mode grid snap, and detail steppers.
                </span>
              </div>

              <FieldWrapper label="Default Step (Arrows / Shift+Arrows / Grid Snap)">
                <DecimalInput
                  value={editorStore.preferences().nudgeStepU}
                  positiveOnly
                  suffix="U"
                  onCommit={(val) => editorStore.updatePreferences({ nudgeStepU: val })}
                />
              </FieldWrapper>

              <FieldWrapper label="Fine Step (Alt+Arrows / Shift+Alt+Arrows)">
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

              <p class="border-t border-border pt-2 text-[10px] leading-snug text-text-muted">
                Tip: Hold <strong class="text-text">Ctrl/Cmd + Arrow</strong> to nudge by 1U,{" "}
                <strong class="text-text">Shift + Arrow</strong> to resize keys, or{" "}
                <strong class="text-text">Shift + Alt + Arrow</strong> for fine resize.
              </p>
            </div>
          )}
        </Popover>
      </div>

      {/* Options Popover (Canvas Color + Editing Safeguards) */}
      <Popover
        widthClass="w-72"
        trigger={(p) => (
          <Button
            variant="toolbar"
            active={p.open}
            onClick={p.toggle}
            title="Editor options, canvas background color, and safeguards"
          >
            <PhIcon name="gear-fine" size={15} />
            <span>Options</span>
          </Button>
        )}
      >
        {() => (
          <div class="flex flex-col gap-3">
            <span class="text-xs font-semibold text-text">Editor Options</span>

            <FieldWrapper
              label="Canvas Background Color (Saved in JSON)"
              canRevert={isCustomCanvasColor()}
              revertTitle="Reset to default"
              onRevert={() =>
                editorStore.mutateDocument((draft) => {
                  delete draft.canvasColor;
                }, "Reset canvas color")
              }
            >
              <ColorInput
                value={currentCanvasColor()}
                onChange={(hex) =>
                  editorStore.mutateDocument(
                    (draft) => {
                      if (hex.toLowerCase() === DEFAULT_CANVAS_COLOR) {
                        delete draft.canvasColor;
                      } else {
                        draft.canvasColor = hex;
                      }
                    },
                    "Set canvas color",
                    "canvas-color",
                  )
                }
              />
            </FieldWrapper>

            <div class="border-t border-border pt-2.5">
              <FieldWrapper
                label={`Scroll Zoom Sensitivity (${zoomSensitivity().toFixed(1)}×)`}
                canRevert={isCustomZoomSensitivity()}
                revertTitle="Reset to default (1.0×)"
                onRevert={() =>
                  editorStore.updatePreferences({
                    zoomSensitivity: DEFAULT_ZOOM_SENSITIVITY,
                  })
                }
              >
                <Slider
                  ariaLabel="Scroll zoom sensitivity"
                  min={MIN_ZOOM_SENSITIVITY}
                  max={MAX_ZOOM_SENSITIVITY}
                  step={ZOOM_SENSITIVITY_STEP}
                  defaultValue={DEFAULT_ZOOM_SENSITIVITY}
                  value={zoomSensitivity()}
                  minLabel={`${MIN_ZOOM_SENSITIVITY.toFixed(1)}×`}
                  defaultLabel={`${DEFAULT_ZOOM_SENSITIVITY.toFixed(1)}×`}
                  maxLabel={`${MAX_ZOOM_SENSITIVITY.toFixed(1)}×`}
                  onChange={(val) =>
                    editorStore.updatePreferences({ zoomSensitivity: val })
                  }
                />
              </FieldWrapper>
            </div>

            <div class="border-t border-border pt-2.5">
              <div class="flex flex-col gap-2.5">
                <Checkbox
                  label="Warn when deleting a group"
                  checked={editorStore.preferences().confirmDeleteGroup}
                  onChange={(checked) =>
                    editorStore.updatePreferences({ confirmDeleteGroup: checked })
                  }
                />

                <Checkbox
                  label="Accept KLE export risks by default"
                  checked={editorStore.preferences().acceptKleExportRisksByDefault}
                  onChange={(checked) =>
                    editorStore.updatePreferences({ acceptKleExportRisksByDefault: checked })
                  }
                />

                <FieldWrapper label="When deleting all keys in a non-root group">
                  <Select<EmptyGroupBehavior>
                    value={editorStore.preferences().emptyGroupBehavior}
                    options={[
                      { value: "ask", label: "Ask every time" },
                      { value: "keep", label: "Keep empty group" },
                      { value: "delete", label: "Delete empty group" },
                    ]}
                    onChange={(val) =>
                      editorStore.updatePreferences({ emptyGroupBehavior: val })
                    }
                  />
                </FieldWrapper>
              </div>
            </div>
          </div>
        )}
      </Popover>

      <div class="flex-1" />

      {/* Right Actions: New Project, Import, Export JSON, Layers Toggle */}
      <div class="flex items-center gap-1.5">
        <Button
          variant="toolbar"
          onClick={() => editorStore.requestNewProject()}
          title="Start a new blank layout or load a preset"
        >
          <PhIcon name="plus-square" size={15} />
          <span>New Project</span>
        </Button>

        <SplitButton
          variant="toolbar"
          label="Import"
          icon="upload-simple"
          title="Import Keyboard Planner JSON"
          onClick={() =>
            editorStore.guardUnsavedChanges("import a keyboard JSON file", () =>
              fileInputRef?.click(),
            )
          }
          options={[
            {
              id: "kle",
              label: "Import KLE JSON...",
              icon: "upload-simple",
              description: "Convert a downloaded KLE JSON file",
              onSelect: () =>
                editorStore.guardUnsavedChanges("import a KLE JSON layout", () =>
                  kleFileInputRef?.click(),
                ),
            },
            {
              id: "kle-raw",
              label: "Import KLE raw data...",
              icon: "code",
              description: 'Paste text from KLE\'s "Raw data" tab',
              onSelect: () =>
                editorStore.guardUnsavedChanges("import a KLE raw data layout", () =>
                  editorStore.openKleRawImportModal(),
                ),
            },
          ]}
        />

        <SplitButton
          variant="toolbar"
          label="Export JSON"
          icon="download-simple"
          title="Download Keyboard Planner JSON"
          onClick={() => editorStore.exportJsonToFile(true)}
          options={[
            {
              id: "export-json-without-timestamp",
              label: "Export JSON without timestamp in filename",
              icon: "download-simple",
              description: "Useful for final exports",
              onSelect: () => editorStore.exportJsonToFile(false),
            },
            {
              id: "export-kle",
              label: "Export KLE...",
              icon: "download-simple",
              description: "Lossy Keyboard Layout Editor JSON or raw data",
              onSelect: () => editorStore.openKleExportModal(),
            },
            {
              id: "print",
              label: "Print",
              icon: "printer",
              description: "Export 1:1 true-scale PDFs and print sheets",
              onSelect: () => editorStore.setActiveGlobalTab("print"),
            },
            {
              id: "image-export",
              label: "Image Export",
              icon: "image",
              description: "Export high-resolution raster and vector SVG images",
              onSelect: () => editorStore.setActiveGlobalTab("image-export"),
            },
          ]}
        />

        <Button
          variant="toolbar"
          active={editorStore.preferences().layersSidebarOpen}
          onClick={() =>
            editorStore.updatePreferences({
              layersSidebarOpen: !editorStore.preferences().layersSidebarOpen,
            })
          }
          title={
            editorStore.preferences().layersSidebarOpen
              ? "Hide Layers Browser"
              : "Show Layers Browser"
          }
        >
          <PhIcon name="stack" size={15} />
          <span>Layers</span>
        </Button>
      </div>
    </div>
  );
}
