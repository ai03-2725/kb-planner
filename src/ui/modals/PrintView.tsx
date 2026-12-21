import { createEffect, createMemo, createSignal, Show } from "solid-js";
import { DEFAULT_CANVAS_COLOR } from "../../model/defaults";
import { collectDescendantKeyIds } from "../../model/resolve";
import type { NodeId } from "../../model/schema";
import { drawSingleKey } from "../../render/canvas2d";
import { collectExportKeys, triggerBlobDownload } from "../../render/exportCommon";
import {
  computePrintTiling,
  exportTrueScalePdf,
  openDirectBrowserPrint,
  PAGE_SIZES,
  type PageOrientation,
  type PageSizeId,
} from "../../render/exportPdf";
import { editorStore } from "../../state/editorStore";
import { Button } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { FieldWrapper } from "../primitives/FieldWrapper";
import { Select } from "../primitives/Select";
import {
  buildTargetGroupOptions,
  formatKeyCountSummary,
  getExportBaseFilename,
  resolveValidTargetGroupId,
} from "./exportViewShared";

export function PrintView() {
  const [targetGroupId, setTargetGroupId] = createSignal<NodeId | null>(null);
  const [excludeIgnoredForManufacturing, setExcludeIgnoredForManufacturing] = createSignal(false);
  const [busyMessage, setBusyMessage] = createSignal<string | null>(null);

  // 1:1 Print state
  const [pageSize, setPageSize] = createSignal<PageSizeId>("a4");
  const [orientation, setOrientation] = createSignal<PageOrientation>("auto");
  const [printWireframe, setPrintWireframe] = createSignal(true);
  const [printIncludeLegends, setPrintIncludeLegends] = createSignal(true);
  const [printUnitBounds, setPrintUnitBounds] = createSignal(true);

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
      true,
      excludeIgnoredForManufacturing(),
    ),
  );

  const printTilingPlan = createMemo(() =>
    computePrintTiling(exportTargetData().boundsMm, pageSize(), orientation()),
  );

  // Render live Canvas preview
  createEffect(
    () => ({
      data: exportTargetData(),
      plan: printTilingPlan(),
      size: previewSize(),
      printWireframe: printWireframe(),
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

      ctx.restore();
    },
  );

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
          excludeIgnoredForManufacturing: excludeIgnoredForManufacturing(),
        },
      );
      const blob = new Blob([pdfBytes as Uint8Array<ArrayBuffer>], { type: "application/pdf" });
      const baseFilename = getExportBaseFilename(editorStore.doc(), validTargetGroupId());
      triggerBlobDownload(blob, `${baseFilename}-1to1-${plan.pageSize}.pdf`);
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
        excludeIgnoredForManufacturing: excludeIgnoredForManufacturing(),
      });
      if (!opened) {
        editorStore.showToast("Popup blocked — please allow popups or use True-Scale PDF");
      }
    } finally {
      setBusyMessage(null);
    }
  };

  return (
    <div class="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Print Controls Panel */}
      <aside class="flex w-84 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border bg-navbar p-4">
        {/* Target Group & Filter */}
        <div class="flex flex-col gap-3 border-b border-border pb-3">
          <FieldWrapper label="Target Group to Print">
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

        {/* 1:1 Physical Print Controls */}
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
              <Button active={printWireframe()} onClick={() => setPrintWireframe(true)}>
                Wireframe
              </Button>
              <Button active={!printWireframe()} onClick={() => setPrintWireframe(false)}>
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
                <Show when={exportTargetData().keys.length > 0} fallback="0.0 × 0.0 mm">
                  {(
                    exportTargetData().boundsMm.maxX - exportTargetData().boundsMm.minX
                  ).toFixed(1)}{" "}
                  ×{" "}
                  {(
                    exportTargetData().boundsMm.maxY - exportTargetData().boundsMm.minY
                  ).toFixed(1)}{" "}
                  mm
                </Show>
              </span>
            </div>
            <div class="mt-1 flex justify-between">
              <span>Multi-Page Tiling:</span>
              <span class="font-mono text-accent">
                <Show when={exportTargetData().keys.length > 0} fallback="0 pages">
                  {printTilingPlan().cols} × {printTilingPlan().rows} (
                  {printTilingPlan().tiles.length}{" "}
                  {printTilingPlan().tiles.length === 1 ? "page" : "pages"},{" "}
                  {printTilingPlan().resolvedOrientation})
                </Show>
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
              scaling which breaks 1:1 accuracy. Ideally print the true-scale PDF at 100% / actual
              size.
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
              1:1 Tiled Print ({PAGE_SIZES[pageSize()].label})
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
                  : "No keys in target group to print."}
              </div>
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}
