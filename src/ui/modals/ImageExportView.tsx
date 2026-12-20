import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { DEFAULT_CANVAS_COLOR } from "../../model/defaults";
import { collectDescendantKeyIds } from "../../model/resolve";
import type { NodeId } from "../../model/schema";
import { drawSingleKey } from "../../render/canvas2d";
import { collectExportKeys, triggerBlobDownload } from "../../render/exportCommon";
import {
  computeRasterDimensions,
  exportRasterImage,
  type RasterFormat,
} from "../../render/exportRaster";
import { exportSvgString } from "../../render/exportSvg";
import { editorStore } from "../../state/editorStore";
import { Button } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { ColorInput } from "../primitives/ColorInput";
import { DecimalInput } from "../primitives/DecimalInput";
import { FieldWrapper } from "../primitives/FieldWrapper";
import { Select } from "../primitives/Select";
import {
  buildTargetGroupOptions,
  formatKeyCountSummary,
  getExportBaseFilename,
  resolveValidTargetGroupId,
} from "./exportViewShared";

type ImageFormat = RasterFormat | "svg";
type ScalePreset = "1" | "2" | "4" | "custom";

export function ImageExportView() {
  const [targetGroupId, setTargetGroupId] = createSignal<NodeId | null>(null);
  const [excludeIgnoredForManufacturing, setExcludeIgnoredForManufacturing] = createSignal(false);
  const [busyMessage, setBusyMessage] = createSignal<string | null>(null);

  // Image Export state
  const [imageFormat, setImageFormat] = createSignal<ImageFormat>("png");
  const [scalePreset, setScalePreset] = createSignal<ScalePreset>("2");
  const [customWidthPx, setCustomWidthPx] = createSignal("2400");
  const [transparentBg, setTransparentBg] = createSignal(true);
  const [backgroundColor, setBackgroundColor] = createSignal("#ffffff");
  const [paddingMm, setPaddingMm] = createSignal("6");
  const [imageWireframe, setImageWireframe] = createSignal(false);
  const [svgOutlineLegends, setSvgOutlineLegends] = createSignal(true);
  const [rasterQuality, setRasterQuality] = createSignal("92");

  let previewContainerRef: HTMLDivElement | undefined;
  let previewCanvasRef: HTMLCanvasElement | undefined;
  const [previewSize, setPreviewSize] = createSignal({ width: 640, height: 420 });

  // Observe preview container resize
  createEffect(
    () => undefined,
    () => {
      if (!previewContainerRef) return;
      const update = () => {
        if (!previewContainerRef) return;
        setPreviewSize({
          width: previewContainerRef.clientWidth,
          height: previewContainerRef.clientHeight,
        });
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(previewContainerRef);
      return () => ro.disconnect();
    },
  );

  // Ensure targetGroupId stays valid if document changes
  const validTargetGroupId = createMemo<NodeId>(() =>
    resolveValidTargetGroupId(editorStore.doc(), targetGroupId()),
  );

  // Hierarchical list of selectable groups
  const groupOptions = createMemo(() =>
    buildTargetGroupOptions(
      editorStore.doc(),
      editorStore.scene(),
      excludeIgnoredForManufacturing(),
    ),
  );

  const totalKeysInGroup = createMemo(
    () => collectDescendantKeyIds(editorStore.doc(), validTargetGroupId()).length,
  );

  const exportTargetData = createMemo(() =>
    collectExportKeys(
      editorStore.doc(),
      editorStore.scene(),
      validTargetGroupId(),
      imageWireframe(),
      excludeIgnoredForManufacturing(),
    ),
  );

  const numericScale = () => {
    const p = scalePreset();
    return p === "custom" ? 2 : Number(p);
  };

  const numericCustomWidth = () =>
    scalePreset() === "custom" ? Math.max(64, Number(customWidthPx()) || 1600) : undefined;

  const rasterDims = createMemo(() =>
    computeRasterDimensions(editorStore.doc(), editorStore.scene(), {
      targetGroupId: validTargetGroupId(),
      scale: numericScale(),
      customWidthPx: numericCustomWidth(),
      paddingMm: Math.max(0, Number(paddingMm()) || 0),
      wireframe: imageWireframe(),
      excludeIgnoredForManufacturing: excludeIgnoredForManufacturing(),
    }),
  );

  // Render live Canvas preview
  createEffect(
    () => ({
      data: exportTargetData(),
      size: previewSize(),
      imageWireframe: imageWireframe(),
      imageFormat: imageFormat(),
      transparentBg: transparentBg(),
      bgColor: backgroundColor(),
      padMm: Math.max(0, Number(paddingMm()) || 0),
    }),
    (s) => {
      const canvas = previewCanvasRef;
      if (!canvas || s.size.width <= 0 || s.size.height <= 0) return;

      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(s.size.width * dpr);
      canvas.height = Math.round(s.size.height * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, s.size.width, s.size.height);

      if (s.data.keys.length === 0) {
        ctx.restore();
        return;
      }

      const viewPadPx = 36;
      const b = s.data.boundsMm;
      const pad = s.padMm;
      const contentW = Math.max(10, b.maxX - b.minX + pad * 2);
      const contentH = Math.max(10, b.maxY - b.minY + pad * 2);

      const zoom = Math.min(
        (s.size.width - viewPadPx * 2) / contentW,
        (s.size.height - viewPadPx * 2) / contentH,
      );
      const boxW = contentW * zoom;
      const boxH = contentH * zoom;
      const boxX = (s.size.width - boxW) / 2;
      const boxY = (s.size.height - boxH) / 2;

      const isTransparent = s.transparentBg && s.imageFormat !== "jpg";

      // Draw output frame background (checkerboard if transparent, else solid color)
      if (isTransparent) {
        const cell = 10;
        ctx.save();
        ctx.beginPath();
        ctx.rect(boxX, boxY, boxW, boxH);
        ctx.clip();
        for (let y = boxY; y < boxY + boxH; y += cell) {
          for (let x = boxX; x < boxX + boxW; x += cell) {
            const even =
              (Math.floor((x - boxX) / cell) + Math.floor((y - boxY) / cell)) % 2 === 0;
            ctx.fillStyle = even ? "#252b35" : "#1c2129";
            ctx.fillRect(x, y, cell, cell);
          }
        }
        ctx.restore();
      } else {
        ctx.fillStyle = s.bgColor || "#ffffff";
        ctx.fillRect(boxX, boxY, boxW, boxH);
      }

      ctx.strokeStyle = "#434e60";
      ctx.lineWidth = 1;
      ctx.strokeRect(boxX, boxY, boxW, boxH);

      ctx.save();
      ctx.translate(boxX + (-b.minX + pad) * zoom, boxY + (-b.minY + pad) * zoom);
      ctx.scale(zoom, zoom);
      for (const keyGeom of s.data.keys) {
        drawSingleKey(ctx, keyGeom, zoom, {
          showUnitBounds: false,
          isSelected: false,
          isHovered: false,
          dimmed: false,
          wireframe: s.imageWireframe,
          showStemCrosshair: s.imageWireframe,
        });
      }
      ctx.restore();

      ctx.restore();
    },
  );

  const handleExportImage = async () => {
    const fmt = imageFormat();
    const baseFilename = getExportBaseFilename(editorStore.doc(), validTargetGroupId());
    setBusyMessage(
      fmt === "avif"
        ? "Loading WASM AVIF encoder & encoding..."
        : fmt === "svg"
          ? "Generating vector SVG..."
          : `Encoding ${fmt.toUpperCase()}...`,
    );
    try {
      if (fmt === "svg") {
        const { svg } = await exportSvgString(editorStore.doc(), editorStore.scene(), {
          targetGroupId: validTargetGroupId(),
          outlineLegends: svgOutlineLegends(),
          transparentBackground: transparentBg(),
          backgroundColor: backgroundColor(),
          paddingMm: Math.max(0, Number(paddingMm()) || 0),
          wireframe: imageWireframe(),
          showStemCrosshairs: imageWireframe(),
          includeLegends: true,
          excludeIgnoredForManufacturing: excludeIgnoredForManufacturing(),
        });
        const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
        triggerBlobDownload(blob, `${baseFilename}.svg`);
        editorStore.showToast("Exported SVG image");
      } else {
        const q = Math.max(0.1, Math.min(1, (Number(rasterQuality()) || 92) / 100));
        const { blob, widthPx, heightPx } = await exportRasterImage(
          editorStore.doc(),
          editorStore.scene(),
          {
            targetGroupId: validTargetGroupId(),
            format: fmt,
            scale: numericScale(),
            customWidthPx: numericCustomWidth(),
            transparentBackground: transparentBg(),
            backgroundColor: backgroundColor(),
            paddingMm: Math.max(0, Number(paddingMm()) || 0),
            wireframe: imageWireframe(),
            quality: q,
            excludeIgnoredForManufacturing: excludeIgnoredForManufacturing(),
          },
        );
        triggerBlobDownload(blob, `${baseFilename}.${fmt}`);
        editorStore.showToast(`Exported ${fmt.toUpperCase()} (${widthPx} × ${heightPx} px)`);
      }
    } catch (err) {
      editorStore.showToast(
        `Export failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setBusyMessage(null);
    }
  };

  return (
    <div class="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Image Export Controls Panel */}
      <aside class="flex w-84 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border bg-navbar p-4">
        {/* Target Group & Filter */}
        <div class="flex flex-col gap-3 border-b border-border pb-3">
          <FieldWrapper label="Target Group to Export">
            <Select<NodeId>
              value={validTargetGroupId()}
              options={groupOptions()}
              onChange={setTargetGroupId}
            />
          </FieldWrapper>

          <div class="flex flex-col gap-1">
            <Checkbox
              label='Exclude "Ignore for manufacturing outputs"'
              checked={excludeIgnoredForManufacturing()}
              onChange={setExcludeIgnoredForManufacturing}
            />
            <span class="pl-5.5 text-[10px] leading-snug text-text-muted">
              Omits keys and groups marked as ignored for manufacturing outputs.
            </span>
          </div>
        </div>

        {/* Image Export Controls */}
        <div class="flex flex-col gap-3">
          <FieldWrapper label="Format">
            <Select<ImageFormat>
              value={imageFormat()}
              options={[
                { value: "png", label: "PNG (Lossless Raster)" },
                { value: "webp", label: "WebP (Modern Raster)" },
                { value: "avif", label: "AVIF (WASM High-Efficiency)" },
                { value: "jpg", label: "JPG (Solid Background)" },
                { value: "svg", label: "SVG (Scalable Vector)" },
              ]}
              onChange={setImageFormat}
            />
          </FieldWrapper>

          {/* Raster-specific scale & quality */}
          <Show when={imageFormat() !== "svg"}>
            <FieldWrapper label="Resolution / Scale">
              <div class="grid grid-cols-4 gap-1">
                {(["1", "2", "4", "custom"] as const).map((preset) => (
                  <Button
                    size="xs"
                    active={scalePreset() === preset}
                    onClick={() => setScalePreset(preset)}
                  >
                    {preset === "custom" ? "Custom" : `${preset}×`}
                  </Button>
                ))}
              </div>
            </FieldWrapper>

            <Show when={scalePreset() === "custom"}>
              <FieldWrapper label="Custom Output Width">
                <DecimalInput
                  value={customWidthPx()}
                  positiveOnly
                  suffix="px"
                  onCommit={setCustomWidthPx}
                />
              </FieldWrapper>
            </Show>

            <Show when={imageFormat() !== "png"}>
              <FieldWrapper label={`Compression Quality (${rasterQuality()}%)`}>
                <input
                  type="range"
                  min="50"
                  max="100"
                  value={rasterQuality()}
                  onInput={(e) => setRasterQuality(e.currentTarget.value)}
                  class="w-full accent-selection"
                />
              </FieldWrapper>
            </Show>
          </Show>

          {/* SVG-specific legend path toggle */}
          <Show when={imageFormat() === "svg"}>
            <FieldWrapper label="SVG Legend Mode">
              <div class="grid grid-cols-2 gap-1.5">
                <Button
                  active={svgOutlineLegends()}
                  onClick={() => setSvgOutlineLegends(true)}
                  title="Converts legends to vector paths for universal portability in Illustrator/Inkscape"
                >
                  Vector Paths
                </Button>
                <Button
                  active={!svgOutlineLegends()}
                  onClick={() => setSvgOutlineLegends(false)}
                  title="Keeps editable <text> elements (requires font installed offline)"
                >
                  Keep &lt;text&gt;
                </Button>
              </div>
            </FieldWrapper>
          </Show>

          <Checkbox
            label="Transparent background"
            checked={imageFormat() !== "jpg" && transparentBg()}
            disabled={imageFormat() === "jpg"}
            disabledReason="JPG does not support transparency"
            onChange={setTransparentBg}
          />

          <Show when={imageFormat() === "jpg" || !transparentBg()}>
            <FieldWrapper label="Background Color">
              <ColorInput value={backgroundColor()} onChange={setBackgroundColor} />
            </FieldWrapper>
          </Show>

          <div class="grid grid-cols-2 gap-2">
            <FieldWrapper label="Padding">
              <DecimalInput value={paddingMm()} min={0} suffix="mm" onCommit={setPaddingMm} />
            </FieldWrapper>
            <div class="flex items-end pb-1">
              <Checkbox label="Wireframe" checked={imageWireframe()} onChange={setImageWireframe} />
            </div>
          </div>

          <div class="rounded-[4px] border border-border bg-panel-elevated p-2.5 text-[11px] text-text-muted">
            <div class="flex justify-between">
              <span>Output Size:</span>
              <span class="font-mono text-text">
                <Show
                  when={exportTargetData().keys.length > 0}
                  fallback={imageFormat() === "svg" ? "0.00 × 0.00 mm" : "0 × 0 px"}
                >
                  <Show
                    when={imageFormat() === "svg"}
                    fallback={`${rasterDims().widthPx} × ${rasterDims().heightPx} px`}
                  >
                    {rasterDims().widthMm.toFixed(2)} × {rasterDims().heightMm.toFixed(2)} mm
                  </Show>
                </Show>
              </span>
            </div>
          </div>

          <Button
            variant="primary"
            size="md"
            disabled={busyMessage() !== null || exportTargetData().keys.length === 0}
            onClick={handleExportImage}
          >
            {busyMessage() ?? `Export ${imageFormat().toUpperCase()}`}
          </Button>
        </div>
      </aside>

      {/* Right Live Preview Pane */}
      <div
        style={{ background: editorStore.doc().canvasColor ?? DEFAULT_CANVAS_COLOR }}
        class="flex min-w-0 flex-1 flex-col"
      >
        <div class="flex h-9 shrink-0 items-center justify-between border-b border-border bg-toolbar px-4 text-xs text-text-muted">
          <span>
            Live Preview —{" "}
            <strong class="font-semibold text-text">
              {imageFormat().toUpperCase()} Image Export
            </strong>
          </span>
          <span class="tabular-nums">
            {formatKeyCountSummary(exportTargetData().keys.length, totalKeysInGroup())}
          </span>
        </div>
        <div ref={previewContainerRef} class="relative flex-1 overflow-hidden">
          <canvas ref={previewCanvasRef} class="block h-full w-full" />
          <Show when={exportTargetData().keys.length === 0}>
            <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div class="rounded-[6px] border border-border-strong bg-panel-elevated/95 px-3.5 py-2 text-xs text-text-muted shadow-lg">
                {totalKeysInGroup() > 0
                  ? 'All keys in this target group are marked "Ignore for manufacturing outputs".'
                  : "No keys in target group to export."}
              </div>
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}
