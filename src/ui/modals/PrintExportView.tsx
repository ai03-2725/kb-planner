import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { DEFAULT_CANVAS_COLOR } from "../../model/defaults";
import { collectDescendantKeyIds } from "../../model/resolve";
import type { GroupNode, NodeId } from "../../model/schema";
import { drawSingleKey } from "../../render/canvas2d";
import {
  collectExportKeys,
  sanitizeFilename,
  triggerBlobDownload,
} from "../../render/exportCommon";
import {
  computePrintTiling,
  exportTrueScalePdf,
  openDirectBrowserPrint,
  PAGE_SIZES,
  type PageOrientation,
  type PageSizeId,
} from "../../render/exportPdf";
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
import { Select, type SelectOption } from "../primitives/Select";

type ExportSectionMode = "print" | "image";
type ImageFormat = RasterFormat | "svg";
type ScalePreset = "1" | "2" | "4" | "custom";

export function PrintExportView() {
  const [section, setSection] = createSignal<ExportSectionMode>("print");
  const [targetGroupId, setTargetGroupId] = createSignal<NodeId | null>(null);
  const [busyMessage, setBusyMessage] = createSignal<string | null>(null);

  // 1:1 Print state
  const [pageSize, setPageSize] = createSignal<PageSizeId>("a4");
  const [orientation, setOrientation] = createSignal<PageOrientation>("auto");
  const [printWireframe, setPrintWireframe] = createSignal(true);
  const [printIncludeLegends, setPrintIncludeLegends] = createSignal(true);
  const [printUnitBounds, setPrintUnitBounds] = createSignal(true);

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
  const validTargetGroupId = createMemo<NodeId>(() => {
    const d = editorStore.doc();
    const id = targetGroupId();
    const n = id ? d.nodes[id] : undefined;
    return id && n && n.type === "group" ? id : d.rootGroupId;
  });

  // Hierarchical list of selectable groups
  const groupOptions = createMemo<SelectOption<NodeId>[]>(() => {
    const d = editorStore.doc();
    const out: SelectOption<NodeId>[] = [];
    const visit = (id: NodeId, depth: number) => {
      const n = d.nodes[id];
      if (!n || n.type !== "group") return;
      const keyCount = collectDescendantKeyIds(d, id).length;
      const prefix = depth === 0 ? "" : `${"— ".repeat(depth)}`;
      const suffix = depth === 0 ? ` (Whole Keyboard, ${keyCount} keys)` : ` (${keyCount} keys)`;
      out.push({ value: id, label: `${prefix}${n.name}${suffix}` });
      for (const cid of n.childIds) {
        if (d.nodes[cid]?.type === "group") visit(cid, depth + 1);
      }
    };
    visit(d.rootGroupId, 0);
    return out;
  });

  const exportTargetData = createMemo(() =>
    collectExportKeys(
      editorStore.doc(),
      editorStore.scene(),
      validTargetGroupId(),
      section() === "print" ? true : imageWireframe(),
    ),
  );

  const printTilingPlan = createMemo(() =>
    computePrintTiling(exportTargetData().boundsMm, pageSize(), orientation()),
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
    }),
  );

  // Render live Canvas preview
  createEffect(
    () => ({
      mode: section(),
      data: exportTargetData(),
      plan: printTilingPlan(),
      size: previewSize(),
      printWireframe: printWireframe(),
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

      const viewPadPx = 36;

      if (s.mode === "print") {
        // Compute total tiled bounds in world mm
        const tiles = s.plan.tiles;
        const minX = Math.min(...tiles.map((t) => t.worldMinXMm));
        const minY = Math.min(...tiles.map((t) => t.worldMinYMm));
        const maxX = Math.max(...tiles.map((t) => t.worldMaxXMm));
        const maxY = Math.max(...tiles.map((t) => t.worldMaxYMm));
        const spanW = Math.max(10, maxX - minX);
        const spanH = Math.max(10, maxY - minY);

        const zoom = Math.min(
          (s.size.width - viewPadPx * 2) / spanW,
          (s.size.height - viewPadPx * 2) / spanH,
        );
        const offsetX = (s.size.width - spanW * zoom) / 2 - minX * zoom;
        const offsetY = (s.size.height - spanH * zoom) / 2 - minY * zoom;

        ctx.translate(offsetX, offsetY);
        ctx.scale(zoom, zoom);

        // Draw paper tile sheets
        for (const tile of tiles) {
          ctx.fillStyle = "#ffffff";
          ctx.fillRect(
            tile.worldMinXMm,
            tile.worldMinYMm,
            s.plan.tileWidthMm,
            s.plan.tileHeightMm,
          );
        }

        // Draw keys at true relative scale
        for (const keyGeom of s.data.keys) {
          drawSingleKey(ctx, keyGeom, zoom, {
            showUnitBounds: false,
            isSelected: false,
            isHovered: false,
            dimmed: false,
            wireframe: s.printWireframe,
            showStemCrosshair: s.printWireframe,
          });
        }

        // Overlay tile borders & labels
        const pxLine = 1 / zoom;
        for (const tile of tiles) {
          ctx.save();
          ctx.strokeStyle = "#06b6d4";
          ctx.lineWidth = pxLine * 1.4;
          ctx.setLineDash([pxLine * 5, pxLine * 3]);
          ctx.strokeRect(
            tile.worldMinXMm,
            tile.worldMinYMm,
            s.plan.tileWidthMm,
            s.plan.tileHeightMm,
          );
          ctx.restore();

          // Tile tag
          ctx.save();
          ctx.translate(tile.worldMinXMm + 2 / zoom, tile.worldMinYMm + 2 / zoom);
          ctx.scale(pxLine, pxLine);
          const tag = `Page R${tile.row + 1} C${tile.col + 1}`;
          ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
          const tw = ctx.measureText(tag).width + 8;
          ctx.fillStyle = "rgba(6, 182, 212, 0.9)";
          ctx.fillRect(0, 0, tw, 16);
          ctx.fillStyle = "#0f172a";
          ctx.textBaseline = "middle";
          ctx.fillText(tag, 4, 8);
          ctx.restore();
        }
      } else {
        // Image Export preview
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
              const even = (Math.floor((x - boxX) / cell) + Math.floor((y - boxY) / cell)) % 2 === 0;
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
      }

      ctx.restore();
    },
  );

  const getBaseFilename = () => {
    const doc = editorStore.doc();
    const grp = doc.nodes[validTargetGroupId()] as GroupNode | undefined;
    const base = sanitizeFilename(doc.name);
    if (!grp || grp.parentId === null) return base;
    return `${base}-${sanitizeFilename(grp.name)}`;
  };

  const handleExportPdf = async () => {
    setBusyMessage("Generating 1:1 vector PDF...");
    try {
      const { pdfBytes, plan } = await exportTrueScalePdf(
        editorStore.doc(),
        editorStore.scene(),
        {
          targetGroupId: validTargetGroupId(),
          pageSize: pageSize(),
          orientation: orientation(),
          wireframe: printWireframe(),
          includeLegends: printIncludeLegends(),
          showUnitBounds: printUnitBounds(),
        },
      );
      const blob = new Blob([pdfBytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
      triggerBlobDownload(blob, `${getBaseFilename()}-1to1-${plan.pageSize}.pdf`);
      editorStore.showToast(
        `Exported 1:1 PDF (${plan.tiles.length} ${plan.tiles.length === 1 ? "page" : "pages"})`,
      );
    } catch (err) {
      editorStore.showToast(
        `PDF export failed: ${err instanceof Error ? err.message : String(err)}`,
      );
    } finally {
      setBusyMessage(null);
    }
  };

  const handleDirectPrint = async () => {
    setBusyMessage("Preparing direct print sheets...");
    try {
      const opened = await openDirectBrowserPrint(editorStore.doc(), editorStore.scene(), {
        targetGroupId: validTargetGroupId(),
        pageSize: pageSize(),
        orientation: orientation(),
        wireframe: printWireframe(),
        includeLegends: printIncludeLegends(),
        showUnitBounds: printUnitBounds(),
      });
      if (!opened) {
        editorStore.showToast("Popup blocked — please allow popups or use True-Scale PDF");
      }
    } finally {
      setBusyMessage(null);
    }
  };

  const handleExportImage = async () => {
    const fmt = imageFormat();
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
        });
        const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
        triggerBlobDownload(blob, `${getBaseFilename()}.svg`);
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
          },
        );
        triggerBlobDownload(blob, `${getBaseFilename()}.${fmt}`);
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
      {/* Left Export Controls Panel */}
      <aside class="flex w-84 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border bg-navbar p-4">
        {/* Target Group Selector */}
        <FieldWrapper label="Target Group to Print / Export">
          <Select<NodeId>
            value={validTargetGroupId()}
            options={groupOptions()}
            onChange={setTargetGroupId}
          />
        </FieldWrapper>

        {/* Mode Switcher */}
        <div class="grid h-[28px] grid-cols-2 overflow-hidden rounded-[4px] border border-border bg-control">
          <button
            type="button"
            onClick={() => setSection("print")}
            class={`text-xs font-medium transition-colors ${
              section() === "print"
                ? "bg-control-active text-control-active-fg"
                : "text-text-muted hover:bg-control-hover hover:text-text"
            }`}
          >
            1:1 Physical Print
          </button>
          <button
            type="button"
            onClick={() => setSection("image")}
            class={`border-l border-border text-xs font-medium transition-colors ${
              section() === "image"
                ? "bg-control-active text-control-active-fg"
                : "text-text-muted hover:bg-control-hover hover:text-text"
            }`}
          >
            Image Export
          </button>
        </div>

        {/* 1:1 PHYSICAL PRINT CONTROLS */}
        <Show when={section() === "print"}>
          <div class="flex flex-col gap-3">
            <FieldWrapper label="Paper Size">
              <Select<PageSizeId>
                value={pageSize()}
                options={Object.values(PAGE_SIZES).map((p) => ({
                  value: p.id,
                  label: p.label,
                }))}
                onChange={setPageSize}
              />
            </FieldWrapper>

            <FieldWrapper label="Orientation">
              <Select<PageOrientation>
                value={orientation()}
                options={[
                  { value: "auto", label: "Auto (Minimize Pages)" },
                  { value: "landscape", label: "Landscape" },
                  { value: "portrait", label: "Portrait" },
                ]}
                onChange={setOrientation}
              />
            </FieldWrapper>

            <FieldWrapper label="Print Style">
              <div class="grid grid-cols-2 gap-1.5">
                <Button
                  active={printWireframe()}
                  onClick={() => setPrintWireframe(true)}
                >
                  Wireframe
                </Button>
                <Button
                  active={!printWireframe()}
                  onClick={() => setPrintWireframe(false)}
                >
                  Full Color
                </Button>
              </div>
            </FieldWrapper>

            <div class="flex flex-col gap-2">
              <Checkbox
                label="Include keycap legends"
                checked={printIncludeLegends()}
                onChange={setPrintIncludeLegends}
              />
              <Checkbox
                label="Show unit bounding boxes (dashed)"
                checked={printUnitBounds()}
                onChange={setPrintUnitBounds}
              />
            </div>

            {/* Tiling & Scale Summary */}
            <div class="rounded-[4px] border border-border bg-panel-elevated p-2.5 text-[11px] text-text-muted">
              <div class="flex justify-between">
                <span>Layout Size:</span>
                <span class="font-mono text-text">
                  {(
                    exportTargetData().boundsMm.maxX - exportTargetData().boundsMm.minX
                  ).toFixed(1)}{" "}
                  ×{" "}
                  {(
                    exportTargetData().boundsMm.maxY - exportTargetData().boundsMm.minY
                  ).toFixed(1)}{" "}
                  mm
                </span>
              </div>
              <div class="mt-1 flex justify-between">
                <span>Multi-Page Tiling:</span>
                <span class="font-mono text-accent">
                  {printTilingPlan().cols} × {printTilingPlan().rows} ({printTilingPlan().tiles.length}{" "}
                  {printTilingPlan().tiles.length === 1 ? "page" : "pages"},{" "}
                  {printTilingPlan().resolvedOrientation})
                </span>
              </div>
              <div class="mt-1 text-[10px]">
                Includes 100.0 mm ruler calibration bar &amp; 10 mm alignment overlap marks.
              </div>
            </div>

            <Button
              variant="primary"
              size="md"
              disabled={busyMessage() !== null || exportTargetData().keys.length === 0}
              onClick={handleExportPdf}
            >
              {busyMessage() ?? "Export True-Scale PDF (Recommended)"}
            </Button>

            {/* Secondary Direct Browser Print with explicit warning */}
            <div class="flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/10 p-2.5">
              <div class="text-[11px] font-semibold text-warning">
                Direct Browser Print (Not Recommended)
              </div>
              <p class="text-[11px] leading-snug text-text-muted">
                Browser print dialogs often apply automatic margins or &ldquo;Fit to Page&rdquo;
                scaling that breaks 1:1 accuracy. Prefer True-Scale PDF printed at 100% / Actual
                Size.
              </p>
              <Button
                size="xs"
                disabled={busyMessage() !== null || exportTargetData().keys.length === 0}
                onClick={handleDirectPrint}
              >
                Print Directly Anyway
              </Button>
            </div>
          </div>
        </Show>

        {/* IMAGE EXPORT CONTROLS */}
        <Show when={section() === "image"}>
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
                <DecimalInput
                  value={paddingMm()}
                  min={0}
                  suffix="mm"
                  onCommit={setPaddingMm}
                />
              </FieldWrapper>
              <div class="flex items-end pb-1">
                <Checkbox
                  label="Wireframe"
                  checked={imageWireframe()}
                  onChange={setImageWireframe}
                />
              </div>
            </div>

            <div class="rounded-[4px] border border-border bg-panel-elevated p-2.5 text-[11px] text-text-muted">
              <div class="flex justify-between">
                <span>Output Size:</span>
                <span class="font-mono text-text">
                  <Show
                    when={imageFormat() === "svg"}
                    fallback={`${rasterDims().widthPx} × ${rasterDims().heightPx} px`}
                  >
                    {rasterDims().widthMm.toFixed(2)} × {rasterDims().heightMm.toFixed(2)} mm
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
        </Show>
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
              {section() === "print"
                ? `1:1 Tiled Print (${PAGE_SIZES[pageSize()].label})`
                : `${imageFormat().toUpperCase()} Image Export`}
            </strong>
          </span>
          <span class="tabular-nums">{exportTargetData().keys.length} keys in target group</span>
        </div>
        <div ref={previewContainerRef} class="relative flex-1 overflow-hidden">
          <canvas ref={previewCanvasRef} class="block h-full w-full" />
        </div>
      </div>
    </div>
  );
}
