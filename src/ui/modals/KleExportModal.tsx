import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { D, formatDecimalForDisplay } from "../../engine/decimal";
import {
  exportKle,
  type KleExportOptions,
  type KleIgnoredManufacturingMode,
  type KleScaleMode,
} from "../../exporters/kle";
import { collectDescendantKeyIds, resolveGridGeometry, resolveKeyAttributes } from "../../model/resolve";
import { editorStore } from "../../state/editorStore";
import { Button } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { Modal } from "../primitives/Modal";
import { PhIcon } from "../primitives/PhIcon";

export interface KleExportModalProps {
  open: boolean;
  onClose: () => void;
}

export function KleExportModal(props: KleExportModalProps) {
  const [acceptedRisks, setAcceptedRisks] = createSignal(false);
  const [scaleMode, setScaleMode] = createSignal<KleScaleMode>("root-pitch");
  const [shiftToPositive, setShiftToPositive] = createSignal(true);
  const [ignoredManufacturingMode, setIgnoredManufacturingMode] =
    createSignal<KleIgnoredManufacturingMode>("decal");
  const [copying, setCopying] = createSignal(false);

  const acceptByDefault = () => editorStore.preferences().acceptKleExportRisksByDefault;

  // Reset modal options whenever opened (Choice 1 default every time, shiftToPositive on by default)
  createEffect(
    () => props.open,
    (isOpen) => {
      if (isOpen) {
        setAcceptedRisks(editorStore.preferences().acceptKleExportRisksByDefault);
        setScaleMode("root-pitch");
        setShiftToPositive(true);
        setIgnoredManufacturingMode("decal");
        setCopying(false);
      }
    },
  );

  const layoutMeta = createMemo(() => {
    if (!props.open) return null;
    const doc = editorStore.doc();
    const rootGeom = resolveGridGeometry(doc, doc.rootGroupId).effective;
    const px = D(rootGeom.pitchX);
    const py = D(rootGeom.pitchY);
    const nonSquare = !px.equals(py);
    const isStandard1905 = px.equals(D("19.05")) && py.equals(D("19.05"));

    const allKeyIds = collectDescendantKeyIds(doc, doc.rootGroupId);
    let ignoredCount = 0;
    for (const id of allKeyIds) {
      if (resolveKeyAttributes(doc, id).effectiveIgnoreForManufacturing) {
        ignoredCount += 1;
      }
    }

    const preview = exportKle(doc, {
      scaleMode: scaleMode(),
      shiftToPositive: shiftToPositive(),
      ignoredManufacturingMode: ignoredManufacturingMode(),
    });

    return {
      pitchXDisplay: formatDecimalForDisplay(rootGeom.pitchX, 4),
      pitchYDisplay: formatDecimalForDisplay(rootGeom.pitchY, 4),
      nonSquare,
      isStandard1905,
      totalKeyCount: allKeyIds.length,
      ignoredCount,
      stats: preview.stats,
    };
  });

  const currentOptions = (): KleExportOptions => ({
    scaleMode: scaleMode(),
    shiftToPositive: shiftToPositive(),
    ignoredManufacturingMode: ignoredManufacturingMode(),
  });

  const exportableKeyCount = () => layoutMeta()?.stats.keyCount ?? 0;
  const canExport = () => acceptedRisks() && exportableKeyCount() > 0;

  const handleToggleAcceptRisks = (checked: boolean) => {
    setAcceptedRisks(checked);
    if (!checked && acceptByDefault()) {
      editorStore.updatePreferences({ acceptKleExportRisksByDefault: false });
    }
  };

  const handleToggleAcceptByDefault = (checked: boolean) => {
    editorStore.updatePreferences({ acceptKleExportRisksByDefault: checked });
    if (checked) {
      setAcceptedRisks(true);
    }
  };

  const handleDownloadJson = () => {
    if (!canExport()) return;
    editorStore.exportKleToFile(currentOptions());
    props.onClose();
  };

  const handleCopyRawData = async () => {
    if (!canExport() || copying()) return;
    setCopying(true);
    try {
      const ok = await editorStore.copyKleRawDataToClipboard(currentOptions());
      if (ok) props.onClose();
    } finally {
      setCopying(false);
    }
  };

  return (
    <Modal
      open={props.open}
      title="Export to KLE Format"
      onClose={props.onClose}
      widthClass="w-full max-w-2xl"
      footer={
        <div class="flex w-full flex-wrap items-center justify-between gap-2">
          <div class="text-[11px] text-text-muted">
            <Show
              when={exportableKeyCount() > 0}
              fallback={<span class="text-warning">No keys to export</span>}
            >
              <span>
                {exportableKeyCount()} {exportableKeyCount() === 1 ? "key" : "keys"}
                <Show when={(layoutMeta()?.stats.decalCount ?? 0) > 0}>
                  {` (${layoutMeta()!.stats.decalCount} ${layoutMeta()!.stats.decalCount === 1 ? "decal" : "decals"})`}
                </Show>
                <Show when={(layoutMeta()?.stats.excludedKeyCount ?? 0) > 0}>
                  {` (${layoutMeta()!.stats.excludedKeyCount} excluded)`}
                </Show>
              </span>
            </Show>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <Button
              size="md"
              disabled={!canExport() || copying()}
              onClick={() => void handleCopyRawData()}
              title='Copy bracketless KLE rows for pasting into the KLE "Raw data" tab'
            >
              <PhIcon name="copy-simple" size={14} />
              <span>Copy KLE "Raw data" tab output to clipboard</span>
            </Button>
            <Button
              size="md"
              variant="primary"
              disabled={!canExport() || copying()}
              onClick={handleDownloadJson}
              title="Download strict KLE JSON (.kle.json)"
            >
              <PhIcon name="download-simple" size={14} />
              <span>Download KLE JSON file</span>
            </Button>
          </div>
        </div>
      }
    >
      <div class="flex flex-col gap-3.5">
        {/* Lossy Conversion Warning */}
        <div class="flex items-start gap-2.5 rounded-[4px] border border-warning/40 bg-warning/10 p-3">
          <span class="mt-0.5 shrink-0 text-warning">
            <PhIcon name="warning" size={18} />
          </span>
          <div class="flex flex-col gap-1.5 text-[11px] leading-relaxed text-text">
            <p class="font-semibold">
              Lossy conversion warning — KLE cannot represent all Keyboard Planner features
            </p>
            <ul class="list-disc space-y-0.5 pl-4 text-text-secondary">
              <li>
                Layer groups are flattened into KLE rotation clusters; nested group hierarchy,
                group names, and locks are lost.
              </li>
              <li>
                Coordinates and dimensions are simplified to 6 decimal places on a single unit grid; context on real-world unit size is lost.
              </li>
              <li>
                Keycap context is lost - each key is reduced down to a generic box without separation between unit bounds and keycap bounds.
              </li>
              <li>
                Unsupported properties are dropped or simplified: keycap insets and corner
                fillets, keytop geometry/shading, custom fonts, switch types, exact opacity
                (collapsed to ghost), exact legend mm sizes (1–9 scale), and homing styles
                (collapsed to standard nub).
              </li>
              <li>
                Always keep a native <code class="font-mono">.kbplan.json</code> save as your
                source of truth.
              </li>
            </ul>
          </div>
        </div>

        {/* Risk Acceptance Checkboxes */}
        <div class="flex flex-col gap-2 rounded-[4px] border border-border bg-panel p-3">
          <Checkbox
            label="I understand and accept the risks of lossy KLE conversion"
            checked={acceptedRisks()}
            onChange={handleToggleAcceptRisks}
          />
          <Checkbox
            label="Accept KLE export risks by default (configurable in the app options)"
            checked={acceptByDefault()}
            onChange={handleToggleAcceptByDefault}
          />
        </div>

        {/* Unit Scaling Mode */}
        <div class="flex flex-col gap-2">
          <div class="flex items-baseline justify-between gap-2">
            <span class="text-xs font-semibold text-text">Unit Scaling</span>
            <Show when={layoutMeta()}>
              {(meta) => (
                <span class="font-mono text-[11px] text-text-muted">
                  Root pitch: {meta().pitchXDisplay} × {meta().pitchYDisplay} mm
                </span>
              )}
            </Show>
          </div>

          <div class="flex flex-col gap-2">
            <label
              class={`flex cursor-pointer items-start gap-2.5 rounded-[4px] border p-2.5 transition-colors ${
                scaleMode() === "root-pitch"
                  ? "border-selection bg-selection-soft"
                  : "border-border bg-panel hover:border-border-strong"
              }`}
            >
              <input
                type="radio"
                name="kle-scale-mode"
                value="root-pitch"
                checked={scaleMode() === "root-pitch"}
                onChange={() => setScaleMode("root-pitch")}
                class="mt-0.5 h-3.5 w-3.5 shrink-0 accent-control-active"
              />
              <div class="flex flex-col gap-1">
                <span class="text-xs font-medium text-text">
                  Make units arbitrary — scale to root group unit size
                  <Show when={layoutMeta()}>
                    {(meta) => (
                      <span class="ml-1 font-mono text-[11px] text-text-secondary">
                        ({meta().nonSquare ? `${meta().pitchXDisplay} mm X` : `${meta().pitchXDisplay} mm`})
                      </span>
                    )}
                  </Show>
                </span>
                <p class="text-[11px] leading-snug text-text-muted">
                  Preserves clean root-grid coordinates (e.g., <span class="font-mono">1, 2, 3</span>)
                  with millimeter pitch context dropped. Recommended for tools that expect clean
                  KLE numbers and provide their own scaling setting.
                </p>
                <Show when={layoutMeta()?.nonSquare}>
                  <p class="mt-0.5 text-[11px] leading-snug text-warning">
                    Note: Root pitch is non-square ({layoutMeta()!.pitchXDisplay} ×{" "}
                    {layoutMeta()!.pitchYDisplay} mm). Because KLE only supports a single uniform
                    unit, all axes scale uniformly by {layoutMeta()!.pitchXDisplay} mm to preserve
                    physical aspect ratio and rigid rotations.
                  </p>
                </Show>
              </div>
            </label>

            <label
              class={`flex cursor-pointer items-start gap-2.5 rounded-[4px] border p-2.5 transition-colors ${
                scaleMode() === "standard-19.05"
                  ? "border-selection bg-selection-soft"
                  : "border-border bg-panel hover:border-border-strong"
              }`}
            >
              <input
                type="radio"
                name="kle-scale-mode"
                value="standard-19.05"
                checked={scaleMode() === "standard-19.05"}
                onChange={() => setScaleMode("standard-19.05")}
                class="mt-0.5 h-3.5 w-3.5 shrink-0 accent-control-active"
              />
              <div class="flex flex-col gap-1">
                <span class="text-xs font-medium text-text">
                  Define 1U as 19.05 mm — rescale keyboard to match
                </span>
                <p class="text-[11px] leading-snug text-text-muted">
                  Converts physical millimeter coordinates and key sizes onto a fixed{" "}
                  <span class="font-mono">19.05 mm</span> unit grid (e.g., a{" "}
                  <span class="font-mono">19.00 mm</span> 1U key becomes{" "}
                  <span class="font-mono">0.997375U</span>). Recommended for tools that assume a
                  standard <span class="font-mono">19.05 mm</span> grid.
                </p>
              </div>
            </label>
          </div>

          <Show when={layoutMeta()?.isStandard1905}>
            <p class="text-[11px] text-text-muted">
              Your root group already uses <span class="font-mono">19.05 × 19.05 mm</span>, so
              both scaling options produce identical coordinates.
            </p>
          </Show>
        </div>

        {/* Additional KLE Options */}
        <div class="flex flex-col gap-2.5 rounded-[4px] border border-border bg-panel p-3">
          <div class="flex flex-col gap-1">
            <Checkbox
              label="Shift layout to positive coordinates if needed"
              checked={shiftToPositive()}
              onChange={setShiftToPositive}
            />
            <p class="pl-5 text-[11px] leading-snug text-text-muted">
              Both KLE itself and most apps which use its format expect positive coordinates only.<br/>This setting ensures that keys don't clip out of view in such apps.
              <Show
                when={
                  shiftToPositive() &&
                  layoutMeta() &&
                  (layoutMeta()!.stats.shiftedByX !== "0" ||
                    layoutMeta()!.stats.shiftedByY !== "0")
                }
              >
                <span class="ml-1 font-mono text-text-secondary">
                  (Applying +{layoutMeta()!.stats.shiftedByX}U X, +{layoutMeta()!.stats.shiftedByY}U Y)
                </span>
              </Show>
            </p>
          </div>

          <div class="flex flex-col gap-1.5 border-t border-border pt-2.5">
            <div class="flex items-baseline justify-between gap-2">
              <span class="text-xs font-medium text-text">
                Keys marked "Ignore for manufacturing"
              </span>
              <Show when={(layoutMeta()?.ignoredCount ?? 0) > 0}>
                <span class="text-[11px] text-text-muted">
                  {layoutMeta()!.ignoredCount} in layout
                </span>
              </Show>
            </div>
            <div class="inline-flex w-fit rounded-[4px] border border-border bg-input p-0.5">
              <button
                type="button"
                onClick={() => setIgnoredManufacturingMode("decal")}
                class={`rounded-[3px] px-2.5 py-1 text-xs font-medium transition-colors ${
                  ignoredManufacturingMode() === "decal"
                    ? "bg-control-active text-control-active-fg"
                    : "text-text-secondary hover:bg-panel-hover hover:text-text"
                }`}
              >
                Export as decals (d: true)
              </button>
              <button
                type="button"
                onClick={() => setIgnoredManufacturingMode("exclude")}
                class={`rounded-[3px] px-2.5 py-1 text-xs font-medium transition-colors ${
                  ignoredManufacturingMode() === "exclude"
                    ? "bg-control-active text-control-active-fg"
                    : "text-text-secondary hover:bg-panel-hover hover:text-text"
                }`}
              >
                Do not export
              </button>
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
