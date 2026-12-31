import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { D, normalizeAngleDeg, toDecimalStr } from "../../engine/decimal";
import {
  DEFAULT_CANVAS_COLOR,
  isValidPcbSwitchFootprintForSwitch,
  isValidStabilizerTypeForSwitch,
  isValidSwitchCutoutStyleForSwitch,
  normalizeSwitchQuirks,
} from "../../model/defaults";
import { collectDescendantKeyIds, resolveKeyAttributes } from "../../model/resolve";
import {
  ALL_SWITCH_TYPES,
  type DxfLayerMode,
  type KeyNode,
  type NodeId,
  type PlateOutlineMode,
  type StabilizerTypeId,
  type SwitchCutoutStyleId,
  type SwitchQuirkId,
  type SwitchType,
} from "../../model/schema";
import { buildPlateGeometry } from "../../plate/builder";
import {
  getDefaultStabilizerType,
  getDefaultSwitchCutoutStyle,
  getStabilizersForSwitch,
  getSwitchCutoutStylesForSwitch,
  SWITCH_QUIRK_CATALOG,
} from "../../plate/catalog";
import { exportPlateDxf } from "../../plate/exportDxf";
import { exportPlateSvg, formatPlateFilenameTimestamp } from "../../plate/exportSvg";
import type { PlateBuildResult, PlateKeyOverlayInfo } from "../../plate/types";
import { traceContour } from "../../render/canvas2d";
import { isLightHex, triggerBlobDownload } from "../../render/exportCommon";
import type { ContourPath, Point2D } from "../../render/types";
import { editorStore } from "../../state/editorStore";
import { computeWheelZoomFactor } from "../../state/zoom";
import { Button } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { DecimalInput } from "../primitives/DecimalInput";
import { FieldWrapper } from "../primitives/FieldWrapper";
import { PhIcon } from "../primitives/PhIcon";
import { QuirksMultiSelect } from "../primitives/QuirksMultiSelect";
import { RichSelect } from "../primitives/RichSelect";
import { Select } from "../primitives/Select";
import {
  buildTargetGroupOptions,
  formatKeyCountSummary,
  getExportBaseFilename,
  resolveValidTargetGroupId,
} from "./exportViewShared";

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 40;

function pointInContour(pt: Point2D, contour: ContourPath): boolean {
  // Ray-casting against segment endpoints (sufficient for unit/keycap polygons)
  const verts = contour.segments.map((s) => s.from);
  const n = verts.length;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const xi = verts[i]!.x;
    const yi = verts[i]!.y;
    const xj = verts[j]!.x;
    const yj = verts[j]!.y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function hitTestPlateOverlayKey(
  platePtMm: Point2D,
  overlays: readonly PlateKeyOverlayInfo[],
): NodeId | null {
  for (let i = overlays.length - 1; i >= 0; i -= 1) {
    const ov = overlays[i]!;
    for (const c of ov.unitContours) {
      if (pointInContour(platePtMm, c)) {
        return ov.keyId;
      }
    }
  }
  return null;
}

export function PlateGenView() {
  const [targetGroupId, setTargetGroupId] = createSignal<NodeId | null>(null);
  const [plateResult, setPlateResult] = createSignal<PlateBuildResult | null>(null);
  const [buildError, setBuildError] = createSignal<string | null>(null);
  const [building, setBuilding] = createSignal(false);
  const [diagnosticsExpanded, setDiagnosticsExpanded] = createSignal(false);

  // Interactive viewport state
  const [viewSize, setViewSize] = createSignal({ width: 800, height: 520 });
  const [camera, setCamera] = createSignal({ panX: 60, panY: 60, zoom: 3.0 });
  const [hoveredKeyId, setHoveredKeyId] = createSignal<NodeId | null>(null);
  const [editingKey, setEditingKey] = createSignal<{
    keyId: NodeId;
    x: number;
    y: number;
  } | null>(null);

  let viewportRef: HTMLDivElement | undefined;
  let canvasRef: HTMLCanvasElement | undefined;
  let popoverRef: HTMLDivElement | undefined;
  let buildCounter = 0;
  let lastAutoFitKey = "";

  // Drag-to-pan tracking (distinguish click vs drag)
  let dragState: {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  } | null = null;

  const platePrefs = () => editorStore.preferences().plateGen;
  const updatePlatePrefs = editorStore.updatePlateGenPreferences;

  const validTargetGroupId = createMemo<NodeId>(() =>
    resolveValidTargetGroupId(editorStore.doc(), targetGroupId()),
  );

  const groupOptions = createMemo(() =>
    buildTargetGroupOptions(editorStore.doc(), editorStore.scene(), true),
  );

  const totalKeysInGroup = createMemo(
    () => collectDescendantKeyIds(editorStore.doc(), validTargetGroupId()).length,
  );

  // Observe preview container size
  createEffect(
    () => undefined,
    () => {
      if (!viewportRef) return;
      const update = () => {
        if (!viewportRef) return;
        setViewSize({
          width: viewportRef.clientWidth,
          height: viewportRef.clientHeight,
        });
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(viewportRef);
      return () => ro.disconnect();
    },
  );

  // Close key quick-edit popover on Escape or outside click
  createEffect(
    () => editingKey(),
    (active) => {
      if (!active) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") setEditingKey(null);
      };
      const onPointerDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (popoverRef?.contains(target)) return;
        // Allow interactions with portaled dropdowns (e.g. QuirksMultiSelect)
        if (target.closest("[data-plate-popover-portal]")) return;
        if (canvasRef?.contains(target)) return;
        setEditingKey(null);
      };
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("pointerdown", onPointerDown);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("pointerdown", onPointerDown);
      };
    },
  );

  const fitToPlate = (res: PlateBuildResult | null) => {
    const b = res?.boundsMm;
    const size = viewSize();
    if (!b || size.width <= 0 || size.height <= 0) return;
    const contentW = Math.max(10, b.maxX - b.minX);
    const contentH = Math.max(10, b.maxY - b.minY);
    const padPx = 48;
    const zoom = Math.max(
      MIN_ZOOM,
      Math.min(
        MAX_ZOOM,
        Math.min((size.width - padPx * 2) / contentW, (size.height - padPx * 2) / contentH),
      ),
    );
    const panX = (size.width - contentW * zoom) / 2 - b.minX * zoom;
    const panY = (size.height - contentH * zoom) / 2 - b.minY * zoom;
    setCamera({ panX, panY, zoom });
  };

  // Rebuild plate geometry reactively whenever doc or plate preferences change
  createEffect(
    () => ({
      doc: editorStore.doc(),
      scene: editorStore.scene(),
      targetGroupId: validTargetGroupId(),
      prefs: platePrefs(),
    }),
    (input) => {
      const token = ++buildCounter;
      setBuilding(true);
      setBuildError(null);

      const numOr = (s: string, fallback: number) => {
        const v = Number(s);
        return Number.isFinite(v) ? v : fallback;
      };

      void buildPlateGeometry(input.doc, input.scene, {
        targetGroupId: input.targetGroupId,
        outlineMode: input.prefs.outlineMode,
        outlinePaddingMm: Math.max(0, numOr(input.prefs.outlinePaddingMm, 0)),
        concaveFilletMm: Math.max(0, numOr(input.prefs.concaveFilletMm, 0.5)),
        convexFilletMm: Math.max(0, numOr(input.prefs.convexFilletMm, 0.25)),
        kerfMm: Math.max(0, numOr(input.prefs.kerfMm, 0)),
        combineCutouts: input.prefs.combineCutouts,
        useLocalGroupOrientation: input.prefs.useLocalGroupOrientation,
      })
        .then((res) => {
          if (token !== buildCounter) return;
          setPlateResult(res);
          setBuilding(false);

          // Auto-fit when target group or orientation mode changes (or on first build)
          const fitKey = `${res.targetGroupId}|${res.usedLocalOrientation ? "L" : "W"}`;
          if (fitKey !== lastAutoFitKey && res.boundsMm) {
            lastAutoFitKey = fitKey;
            fitToPlate(res);
          }

          // Clear editing key popover if key was removed or marked ignored
          const ed = editingKey();
          if (ed && !res.keyOverlays.some((k) => k.keyId === ed.keyId)) {
            setEditingKey(null);
          }
        })
        .catch((err) => {
          if (token !== buildCounter) return;
          setBuilding(false);
          setBuildError(err instanceof Error ? err.message : String(err));
        });
    },
  );

  // Render live Canvas 2D preview
  createEffect(
    () => ({
      plate: plateResult(),
      size: viewSize(),
      cam: camera(),
      prefs: platePrefs(),
      hoveredId: hoveredKeyId(),
      editingId: editingKey()?.keyId ?? null,
      canvasBg: editorStore.doc().canvasColor ?? DEFAULT_CANVAS_COLOR,
    }),
    (s) => {
      const canvas = canvasRef;
      if (!canvas || s.size.width <= 0 || s.size.height <= 0) return;

      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(s.size.width * dpr);
      canvas.height = Math.round(s.size.height * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const lightBg = isLightHex(s.canvasBg);
      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, s.size.width, s.size.height);

      // Apply plate mm -> screen px transform
      ctx.translate(s.cam.panX, s.cam.panY);
      ctx.scale(s.cam.zoom, s.cam.zoom);

      const px = 1 / s.cam.zoom;

      // Subtle origin crosshair at (0, 0)
      const axisHalf = 8 * px;
      ctx.save();
      ctx.strokeStyle = lightBg ? "rgba(0,0,0,0.22)" : "rgba(255,255,255,0.22)";
      ctx.lineWidth = px;
      ctx.beginPath();
      ctx.moveTo(-axisHalf, 0);
      ctx.lineTo(axisHalf, 0);
      ctx.moveTo(0, -axisHalf);
      ctx.lineTo(0, axisHalf);
      ctx.stroke();
      ctx.restore();

      const plate = s.plate;
      if (!plate || plate.includedKeyCount === 0) {
        ctx.restore();
        return;
      }

      // 1. Keycap overlay (drawn beneath CAD lines for clear cross-checking)
      if (s.prefs.showKeyOverlay) {
        for (const ov of plate.keyOverlays) {
          const isEditing = ov.keyId === s.editingId;
          const isHovered = ov.keyId === s.hoveredId;

          ctx.save();
          ctx.beginPath();
          for (const c of ov.keycapContours) {
            traceContour(ctx, c);
          }
          if (isEditing) {
            ctx.fillStyle = lightBg ? "rgba(59, 130, 246, 0.22)" : "rgba(96, 165, 250, 0.24)";
            ctx.strokeStyle = lightBg ? "rgba(37, 99, 235, 0.85)" : "rgba(147, 197, 253, 0.9)";
            ctx.lineWidth = 1.6 * px;
          } else if (isHovered) {
            ctx.fillStyle = lightBg ? "rgba(59, 130, 246, 0.12)" : "rgba(255, 255, 255, 0.12)";
            ctx.strokeStyle = lightBg ? "rgba(37, 99, 235, 0.55)" : "rgba(255, 255, 255, 0.5)";
            ctx.lineWidth = 1.2 * px;
          } else {
            ctx.fillStyle = lightBg ? "rgba(15, 23, 42, 0.06)" : "rgba(255, 255, 255, 0.06)";
            ctx.strokeStyle = lightBg ? "rgba(15, 23, 42, 0.22)" : "rgba(255, 255, 255, 0.18)";
            ctx.lineWidth = 0.9 * px;
          }
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      // 2. Reference outer plate outline (sharp, dashed reference look)
      if (plate.outlines.length > 0) {
        ctx.save();
        ctx.beginPath();
        for (const outline of plate.outlines) {
          traceContour(ctx, outline);
        }
        ctx.strokeStyle = lightBg ? "rgba(15, 23, 42, 0.8)" : "rgba(226, 232, 240, 0.8)";
        ctx.lineWidth = 1.35 * px;
        ctx.setLineDash([6 * px, 4 * px]);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Cutouts (switches, stabilizers, or combined)
      for (const cutout of plate.cutouts) {
        ctx.save();
        ctx.beginPath();
        traceContour(ctx, cutout.contour);
        if (cutout.overhanging) {
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 1.8 * px;
        } else if (cutout.role === "island") {
          ctx.strokeStyle = "#f97316";
          ctx.lineWidth = 1.5 * px;
        } else if (cutout.category === "combined") {
          ctx.strokeStyle = lightBg ? "#0284c7" : "#38bdf8";
          ctx.lineWidth = 1.45 * px;
        } else if (cutout.category === "stabilizer") {
          ctx.strokeStyle = lightBg ? "#db2777" : "#f472b6";
          ctx.lineWidth = 1.35 * px;
        } else {
          ctx.strokeStyle = lightBg ? "#0284c7" : "#38bdf8";
          ctx.lineWidth = 1.35 * px;
        }
        ctx.stroke();
        ctx.restore();
      }

      // 4. Stabilizer wire-side direction indicator
      if (s.prefs.showStabDirection) {
        for (const ov of plate.keyOverlays) {
          if (!ov.hasStabilizer) continue;
          const rad = (ov.stabilizerWireAngleDeg * Math.PI) / 180;
          // 0° = south (+Y): direction vector = (-sin, cos)
          const dx = -Math.sin(rad);
          const dy = Math.cos(rad);
          const perpX = Math.cos(rad);
          const perpY = Math.sin(rad);

          const barDist = 7.6;
          const barHalfLen = 4.2;
          const stabOrigin = ov.stabilizerCenterMm ?? ov.stemCenterMm;
          const cx = stabOrigin.x + dx * barDist;
          const cy = stabOrigin.y + dy * barDist;

          ctx.save();
          ctx.strokeStyle = lightBg ? "rgba(219, 39, 119, 0.78)" : "rgba(244, 114, 182, 0.85)";
          ctx.lineWidth = 1.6 * px;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cx - perpX * barHalfLen, cy - perpY * barHalfLen);
          ctx.lineTo(cx + perpX * barHalfLen, cy + perpY * barHalfLen);
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.restore();
    },
  );

  const screenToPlateMm = (clientX: number, clientY: number): Point2D => {
    const rect = canvasRef?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const cam = camera();
    return {
      x: (sx - cam.panX) / cam.zoom,
      y: (sy - cam.panY) / cam.zoom,
    };
  };

  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const rect = canvasRef?.getBoundingClientRect();
    if (!rect) return;
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = computeWheelZoomFactor(e, editorStore.preferences().zoomSensitivity);

    setCamera((prev) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prev.zoom * factor));
      const ratio = nextZoom / prev.zoom;
      return {
        zoom: nextZoom,
        panX: sx - (sx - prev.panX) * ratio,
        panY: sy - (sy - prev.panY) * ratio,
      };
    });
  };

  const handlePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 && e.button !== 1) return;
    canvasRef?.setPointerCapture(e.pointerId);
    const cam = camera();
    dragState = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: cam.panX,
      startPanY: cam.panY,
      moved: false,
    };
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (dragState && dragState.pointerId === e.pointerId) {
      const dx = e.clientX - dragState.startClientX;
      const dy = e.clientY - dragState.startClientY;
      if (!dragState.moved && Math.hypot(dx, dy) > 4) {
        dragState.moved = true;
      }
      if (dragState.moved) {
        setCamera((prev) => ({
          ...prev,
          panX: dragState!.startPanX + dx,
          panY: dragState!.startPanY + dy,
        }));
      }
      return;
    }

    const plate = plateResult();
    if (!plate || !platePrefs().showKeyOverlay) {
      if (hoveredKeyId() !== null) setHoveredKeyId(null);
      return;
    }
    const pt = screenToPlateMm(e.clientX, e.clientY);
    const hit = hitTestPlateOverlayKey(pt, plate.keyOverlays);
    if (hit !== hoveredKeyId()) setHoveredKeyId(hit);
  };

  const handlePointerUp = (e: PointerEvent) => {
    const state = dragState;
    dragState = null;
    if (canvasRef?.hasPointerCapture(e.pointerId)) {
      canvasRef.releasePointerCapture(e.pointerId);
    }

    if (!state || state.moved || e.button !== 0) return;

    const plate = plateResult();
    if (!plate || !platePrefs().showKeyOverlay) {
      setEditingKey(null);
      return;
    }

    const pt = screenToPlateMm(e.clientX, e.clientY);
    const hit = hitTestPlateOverlayKey(pt, plate.keyOverlays);
    if (!hit) {
      setEditingKey(null);
      return;
    }

    const popW = 296;
    const popH = 340;
    const x = Math.max(12, Math.min(window.innerWidth - popW - 12, e.clientX + 12));
    const y = Math.max(56, Math.min(window.innerHeight - popH - 12, e.clientY - 24));
    setEditingKey({ keyId: hit, x, y });
  };

  const handleDownloadDxf = () => {
    const plate = plateResult();
    if (!plate || plate.includedKeyCount === 0) return;
    const dxf = exportPlateDxf(plate, { layerMode: platePrefs().dxfLayerMode });
    const base = getExportBaseFilename(editorStore.doc(), validTargetGroupId());
    const filename = `${base}-plate-${formatPlateFilenameTimestamp()}.dxf`;
    triggerBlobDownload(new Blob([dxf], { type: "application/dxf" }), filename);
    editorStore.showToast(`Downloaded ${filename}`);
  };

  const handleDownloadSvg = () => {
    const plate = plateResult();
    if (!plate || plate.includedKeyCount === 0) return;
    const svg = exportPlateSvg(plate);
    const base = getExportBaseFilename(editorStore.doc(), validTargetGroupId());
    const filename = `${base}-plate-${formatPlateFilenameTimestamp()}.svg`;
    triggerBlobDownload(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), filename);
    editorStore.showToast(`Downloaded ${filename}`);
  };

  // Active key quick-edit helpers
  const editingKeyData = createMemo(() => {
    const ed = editingKey();
    if (!ed) return null;
    const d = editorStore.doc();
    const node = d.nodes[ed.keyId];
    if (!node || node.type !== "key") return null;
    const key = node as KeyNode;
    const attrs = resolveKeyAttributes(d, key.id);
    const widthU = D(key.width);
    const heightU = D(key.height);
    const autoOriented = !attrs.disableAutoOrient && heightU.gt(widthU);
    const applicableQuirks = new Set<SwitchQuirkId>();
    for (const q of SWITCH_QUIRK_CATALOG) {
      if (
        q.isApplicable({
          switchType: attrs.switchType.value,
          widthU,
          heightU,
          autoOriented,
          secondary: key.secondary,
        })
      ) {
        applicableQuirks.add(q.id);
      }
    }
    return {
      key,
      attrs,
      cutoutStyles: getSwitchCutoutStylesForSwitch(attrs.switchType.value),
      stabilizers: getStabilizersForSwitch(attrs.switchType.value),
      applicableQuirks,
      x: ed.x,
      y: ed.y,
    };
  });

  const mutateEditingKey = (fn: (key: KeyNode) => void, label: string) => {
    const ed = editingKey();
    if (!ed) return;
    editorStore.mutateDocument((draft) => {
      const node = draft.nodes[ed.keyId];
      if (node && node.type === "key") fn(node);
    }, label);
  };

  const plateDimensionsLabel = createMemo(() => {
    const b = plateResult()?.referenceBoundsMm ?? plateResult()?.boundsMm;
    if (!b || (plateResult()?.includedKeyCount ?? 0) === 0) return "0.00 × 0.00 mm";
    const w = Math.max(0, b.maxX - b.minX);
    const h = Math.max(0, b.maxY - b.minY);
    return `${w.toFixed(2)} × ${h.toFixed(2)} mm`;
  });

  const warningCount = createMemo(
    () =>
      (plateResult()?.diagnostics ?? []).filter((d) => d.severity === "warning").length,
  );

  return (
    <div class="flex min-h-0 flex-1 overflow-hidden">
      {/* Left Plate Settings Panel */}
      <aside class="flex w-84 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border bg-navbar p-4">
        <div class="text-xs leading-relaxed">
          <div class="flex flex-row items-top gap-1.25">
            <h2 class="text text-[18px] font-[475]">Plate Generator</h2>
            <p class="text-[10px] text-text-muted">V3.0</p>
          </div>
        </div>
        {/* Target Group */}
        <div class="flex flex-col gap-3 border-b border-border pb-3">
          <FieldWrapper label="Target Group">
            <Select<NodeId>
              value={validTargetGroupId()}
              options={groupOptions()}
              onChange={setTargetGroupId}
            />
          </FieldWrapper>

          <Show when={plateResult()?.targetGroupIsRotated}>
            <Checkbox
              label="Use group's local orientation"
              checked={platePrefs().useLocalGroupOrientation}
              onChange={(checked) => updatePlatePrefs({ useLocalGroupOrientation: checked })}
            />
          </Show>

          <span class="text-[10px] leading-snug text-text-muted">
            Keys/groups marked &quot;Ignore for manufacturing outputs&quot; are automatically excluded.
          </span>
        </div>

        {/* Plate Outline */}
        <div class="flex flex-col gap-3 border-b border-border pb-3">
          <span class="text-[11px] font-semibold text-text">Reference Outline</span>
          <FieldWrapper
            label="Outline Mode"
            helpTooltip="The reference outer outline is kept sharp (0 mm fillet) and un-kerfed for reliable CAD post-processing, and is never merged with cutouts."
          >
            <Select<PlateOutlineMode>
              value={platePrefs().outlineMode}
              options={[
                { value: "bounding-box", label: "Bounding Rectangle (Unit Bounds)" },
                { value: "tight", label: "Tight Outline (Unioned Unit Bounds)" },
                { value: "none", label: "None (Cutouts Only)" },
              ]}
              onChange={(outlineMode) => updatePlatePrefs({ outlineMode })}
            />
          </FieldWrapper>

          <Show when={platePrefs().outlineMode !== "none"}>
            <FieldWrapper label="Outline Padding">
              <DecimalInput
                value={platePrefs().outlinePaddingMm}
                min={0}
                suffix="mm"
                onCommit={(outlinePaddingMm) => updatePlatePrefs({ outlinePaddingMm })}
              />
            </FieldWrapper>
          </Show>
        </div>

        {/* Cutout Fillets & Manufacturing Compensation */}
        <div class="flex flex-col gap-3 border-b border-border pb-3">
          <span class="text-[11px] font-semibold text-text">Cutout Manufacturing</span>
          <div class="grid grid-cols-2 gap-2">
            <FieldWrapper
              label="Concave Fillet"
              helpTooltip="Inside corners of the plate material (such as switch cutout corners). Helps prevent stress cracks and matches CNC tool radii."
            >
              <DecimalInput
                value={platePrefs().concaveFilletMm}
                min={0}
                suffix="mm"
                onCommit={(concaveFilletMm) => updatePlatePrefs({ concaveFilletMm })}
              />
            </FieldWrapper>

            <FieldWrapper
              label="Convex Fillet"
              helpTooltip="Protruding corners and tabs of the plate material (such as stabilizer tabs). Provides slight deburring."
            >
              <DecimalInput
                value={platePrefs().convexFilletMm}
                min={0}
                suffix="mm"
                onCommit={(convexFilletMm) => updatePlatePrefs({ convexFilletMm })}
              />
            </FieldWrapper>
          </div>

          <FieldWrapper
            label="Kerf"
            helpTooltip="Total material width removed by the laser/cutter. Cutouts are inset by half this value per edge. Does not apply to the reference outer bounding box as it is only a CAD reference for post-processing."
          >
            <DecimalInput
              value={platePrefs().kerfMm}
              min={0}
              suffix="mm"
              onCommit={(kerfMm) => updatePlatePrefs({ kerfMm })}
            />
          </FieldWrapper>

          <div class="flex flex-col gap-1">
            <Checkbox
              label="Combine overlapping cutouts"
              checked={platePrefs().combineCutouts}
              onChange={(combineCutouts) => updatePlatePrefs({ combineCutouts })}
            />
            <span class="pl-5.5 text-[10px] leading-snug text-text-muted">
              Merges overlapping switch and stabilizer cutouts into unified contours. Leave off to keep separate switch and stabilizer contours.
            </span>
          </div>
        </div>

        {/* Preview Overlays */}
        <div class="flex flex-col gap-2 border-b border-border pb-3">
          <span class="text-[11px] font-semibold text-text">Preview Overlay</span>
          <Checkbox
            label="Show keycaps overlay"
            checked={platePrefs().showKeyOverlay}
            onChange={(showKeyOverlay) => {
              updatePlatePrefs({ showKeyOverlay });
              if (!showKeyOverlay) setEditingKey(null);
            }}
          />
          <Checkbox
            label="Show stabilizer wire direction"
            checked={platePrefs().showStabDirection}
            onChange={(showStabDirection) => updatePlatePrefs({ showStabDirection })}
          />
          <Show when={platePrefs().showKeyOverlay}>
            <span class="text-[10px] leading-snug text-text-muted">
              Tip: Click any overlaid key in the preview to edit its switch/stabilizer options directly.
            </span>
          </Show>
        </div>

        {/* Summary & Download Buttons */}
        <div class="flex flex-col gap-3">
          <FieldWrapper
            label="DXF Layers"
            helpTooltip="Merged places all outlines and cutouts onto a single layer (recommended for Fusion and similar CAD suits to import everything into one sketch). Separated places outlines, switches, and stabilizers on distinct CAD layers."
          >
            <Select<DxfLayerMode>
              value={platePrefs().dxfLayerMode}
              options={[
                { value: "merged", label: "Single Layer (Merged)" },
                { value: "separated", label: "Separated (Outline / Switches / Stabilizers)" },
              ]}
              onChange={(dxfLayerMode) => updatePlatePrefs({ dxfLayerMode })}
            />
          </FieldWrapper>

          <div class="flex flex-col gap-1 rounded-[4px] border border-border bg-panel-elevated p-2.5 text-[11px] text-text-muted">
            <div class="flex justify-between">
              <span>Reference Size:</span>
              <span class="font-mono text-text">{plateDimensionsLabel()}</span>
            </div>
            <div class="flex justify-between">
              <span>Cutout Contours:</span>
              <span class="font-mono text-text">{plateResult()?.cutouts.length ?? 0}</span>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-2">
            <Button
              variant="primary"
              size="md"
              disabled={building() || (plateResult()?.includedKeyCount ?? 0) === 0}
              onClick={handleDownloadDxf}
            >
              <PhIcon name="download-simple" size={14} />
              <span>Download DXF</span>
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={building() || (plateResult()?.includedKeyCount ?? 0) === 0}
              onClick={handleDownloadSvg}
            >
              <PhIcon name="download-simple" size={14} />
              <span>Download SVG</span>
            </Button>
          </div>
        </div>
      </aside>

      {/* Right Interactive Preview Viewport */}
      <div
        style={{ background: editorStore.doc().canvasColor ?? DEFAULT_CANVAS_COLOR }}
        class="flex min-w-0 flex-1 flex-col"
      >
        <div class="flex h-9 shrink-0 items-center justify-between border-b border-border bg-toolbar px-4 text-xs text-text-muted">
          <div class="flex items-center gap-3">
            <span>
              Live Preview — <strong class="font-semibold text-text">Plate Generator</strong>
            </span>
            <span class="hidden items-center gap-2 text-[10px] sm:inline-flex">
              <span class="inline-flex items-center gap-1">
                <span class="h-2 w-2 rounded-full bg-[#38bdf8]" />
                {platePrefs().combineCutouts ? "Combined" : "Switches"}
              </span>
              <Show when={!platePrefs().combineCutouts}>
                <span class="inline-flex items-center gap-1">
                  <span class="h-2 w-2 rounded-full bg-[#f472b6]" />
                  Stabilizers
                </span>
              </Show>
            </span>
          </div>

          <div class="flex items-center gap-3">
            <span class="tabular-nums">
              {formatKeyCountSummary(
                plateResult()?.includedKeyCount ?? 0,
                totalKeysInGroup(),
              )}
            </span>
            <Button
              variant="toolbar"
              size="xs"
              onClick={() => fitToPlate(plateResult())}
              title="Reset zoom and center plate"
            >
              Fit View
            </Button>
          </div>
        </div>

        <div ref={viewportRef} class="relative flex-1 overflow-hidden">
          <canvas
            ref={canvasRef}
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={() => setHoveredKeyId(null)}
            class={`block h-full w-full ${
              hoveredKeyId() ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
            }`}
          />

          {/* Empty / Error State */}
          <Show when={buildError()}>
            {(err) => (
              <div class="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
                <div class="max-w-md rounded-[6px] border border-danger bg-panel-elevated/95 px-4 py-3 text-xs text-text shadow-xl">
                  <div class="font-semibold text-danger">Plate generation error</div>
                  <div class="mt-1 text-text-muted">{err()}</div>
                </div>
              </div>
            )}
          </Show>

          <Show when={!buildError() && !building() && (plateResult()?.includedKeyCount ?? 0) === 0}>
            <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div class="rounded-[6px] border border-border-strong bg-panel-elevated/95 px-3.5 py-2 text-xs text-text-muted shadow-lg">
                {totalKeysInGroup() > 0
                  ? 'All keys in this target group are marked "Ignore for manufacturing outputs".'
                  : "No keys in target group to generate a plate for."}
              </div>
            </div>
          </Show>

          {/* Non-blocking Diagnostics Banner */}
          <Show when={(plateResult()?.diagnostics.length ?? 0) > 0}>
            <div class="absolute bottom-3 left-3 z-20 max-w-md rounded-[6px] border border-border-strong bg-panel-elevated/95 text-xs text-text shadow-xl backdrop-blur">
              <button
                type="button"
                onClick={() => setDiagnosticsExpanded((v) => !v)}
                class="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left hover:bg-panel-hover/60"
              >
                <span class="flex items-center gap-1.5 font-medium">
                  <PhIcon
                    name={warningCount() > 0 ? "warning" : "info"}
                    size={14}
                    class={warningCount() > 0 ? "text-amber-500" : "text-accent"}
                  />
                  <span>
                    {plateResult()!.diagnostics.length} plate note
                    {plateResult()!.diagnostics.length === 1 ? "" : "s"}
                  </span>
                </span>
                <PhIcon
                  name="caret-down"
                  size={12}
                  class={`text-text-muted transition-transform ${diagnosticsExpanded() ? "rotate-180" : ""}`}
                />
              </button>
              <Show when={diagnosticsExpanded()}>
                <div class="flex flex-col gap-1.5 border-t border-border px-3 py-2">
                  <For each={plateResult()!.diagnostics} keyed={(d) => d.code}>
                    {(diag) => (
                      <div class="flex items-start gap-2 text-[11px] leading-snug">
                        <PhIcon
                          name={diag().severity === "warning" ? "warning" : "info"}
                          size={13}
                          class={`mt-0.5 shrink-0 ${
                            diag().severity === "warning" ? "text-amber-500" : "text-accent"
                          }`}
                        />
                        <span class="text-text-muted">{diag().message}</span>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </div>
          </Show>

          {/* Click-to-Edit Key Manufacturing Popover */}
          <Show when={editingKeyData()}>
            {(kd) => (
              <div
                ref={popoverRef}
                style={{ left: `${kd().x}px`, top: `${kd().y}px` }}
                class="fixed z-40 flex w-[296px] flex-col gap-2.5 rounded-[6px] border border-border-strong bg-panel-elevated p-3 text-text shadow-2xl"
              >
                <div class="flex items-center justify-between border-b border-border pb-1.5">
                  <div class="flex flex-col">
                    <span class="text-xs font-semibold text-text">Key Manufacturing Options</span>
                    <span class="font-mono text-[10px] text-text-muted">
                      {kd().key.width} × {kd().key.height}U
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingKey(null)}
                    class="rounded p-1 text-text-muted hover:bg-panel-hover hover:text-text"
                    title="Close"
                  >
                    <PhIcon name="x" size={14} />
                  </button>
                </div>

                <FieldWrapper
                  label="Switch Type"
                  inherited={kd().attrs.switchType.inheritedFrom !== null}
                  canRevert={kd().key.switchType !== undefined}
                  onRevert={() =>
                    mutateEditingKey((k) => {
                      delete k.switchType;
                    }, "Reset key switch type")
                  }
                >
                  <Select<SwitchType>
                    value={kd().attrs.switchType.value}
                    inherited={kd().attrs.switchType.inheritedFrom !== null}
                    options={ALL_SWITCH_TYPES.map((s) => ({ value: s, label: s }))}
                    onChange={(switchType) =>
                      mutateEditingKey((k) => {
                        k.switchType = switchType;
                        if (
                          k.switchCutoutStyle !== undefined &&
                          !isValidSwitchCutoutStyleForSwitch(switchType, k.switchCutoutStyle)
                        ) {
                          delete k.switchCutoutStyle;
                        }
                        if (
                          k.pcbFootprintType !== undefined &&
                          !isValidPcbSwitchFootprintForSwitch(switchType, k.pcbFootprintType)
                        ) {
                          delete k.pcbFootprintType;
                        }
                        if (
                          k.stabilizerType !== undefined &&
                          !isValidStabilizerTypeForSwitch(switchType, k.stabilizerType)
                        ) {
                          delete k.stabilizerType;
                        }
                      }, "Set key switch type")
                    }
                  />
                </FieldWrapper>

                <div class="grid grid-cols-[1fr_92px] gap-2">
                  <FieldWrapper
                    label="Switch Cutout Style"
                    inherited={kd().attrs.switchCutoutStyle.inheritedFrom !== null}
                    canRevert={kd().key.switchCutoutStyle !== undefined}
                    onRevert={() =>
                      mutateEditingKey((k) => {
                        delete k.switchCutoutStyle;
                      }, "Reset key switch cutout style")
                    }
                  >
                    <RichSelect<SwitchCutoutStyleId>
                      class="w-full"
                      value={kd().attrs.switchCutoutStyle.value}
                      inherited={kd().attrs.switchCutoutStyle.inheritedFrom !== null}
                      options={kd().cutoutStyles.map((s) => ({
                        value: s.id,
                        label: s.label,
                        description: s.description,
                        badge:
                          getDefaultSwitchCutoutStyle(kd().attrs.switchType.value) === s.id
                            ? "Default"
                            : undefined,
                      }))}
                      onChange={(style) =>
                        mutateEditingKey((k) => {
                          k.switchCutoutStyle = style;
                        }, "Set key switch cutout style")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Switch Rot."
                    inherited={kd().attrs.switchRotation.inheritedFrom !== null}
                    canRevert={kd().key.switchRotation !== undefined}
                    onRevert={() =>
                      mutateEditingKey((k) => {
                        delete k.switchRotation;
                      }, "Reset key switch rotation")
                    }
                  >
                    <DecimalInput
                      value={kd().attrs.switchRotation.value}
                      inherited={kd().attrs.switchRotation.inheritedFrom !== null}
                      suffix="°"
                      step="90"
                      onStep={(delta) =>
                        mutateEditingKey((k) => {
                          const curr = resolveKeyAttributes(editorStore.doc(), k.id)
                            .switchRotation.value;
                          k.switchRotation = toDecimalStr(
                            normalizeAngleDeg(D(curr).plus(D(delta))),
                          );
                        }, "Step key switch rotation")
                      }
                      onCommit={(val) =>
                        mutateEditingKey((k) => {
                          k.switchRotation = toDecimalStr(normalizeAngleDeg(D(val)));
                        }, "Set key switch rotation")
                      }
                    />
                  </FieldWrapper>
                </div>

                <div class="grid grid-cols-[1fr_92px] gap-2">
                  <FieldWrapper
                    label="Stabilizer Type"
                    inherited={kd().attrs.stabilizerType.inheritedFrom !== null}
                    canRevert={kd().key.stabilizerType !== undefined}
                    disabled={kd().stabilizers.length <= 1}
                    disabledReason="No stabilizers available for this switch type"
                    onRevert={() =>
                      mutateEditingKey((k) => {
                        delete k.stabilizerType;
                      }, "Reset key stabilizer type")
                    }
                  >
                    <RichSelect<StabilizerTypeId>
                      class="w-full"
                      value={kd().attrs.stabilizerType.value}
                      inherited={kd().attrs.stabilizerType.inheritedFrom !== null}
                      disabled={kd().stabilizers.length <= 1}
                      disabledReason="No stabilizers available for this switch type"
                      options={kd().stabilizers.map((s) => ({
                        value: s.id,
                        label: s.label,
                        description: s.description,
                        badge:
                          getDefaultStabilizerType(kd().attrs.switchType.value) === s.id
                            ? "Default"
                            : undefined,
                      }))}
                      onChange={(stab) =>
                        mutateEditingKey((k) => {
                          k.stabilizerType = stab;
                        }, "Set key stabilizer type")
                      }
                    />
                  </FieldWrapper>

                  <FieldWrapper
                    label="Stab Rot."
                    inherited={kd().attrs.stabilizerRotation.inheritedFrom !== null}
                    canRevert={kd().key.stabilizerRotation !== undefined}
                    onRevert={() =>
                      mutateEditingKey((k) => {
                        delete k.stabilizerRotation;
                      }, "Reset key stabilizer rotation")
                    }
                  >
                    <DecimalInput
                      value={kd().attrs.stabilizerRotation.value}
                      inherited={kd().attrs.stabilizerRotation.inheritedFrom !== null}
                      suffix="°"
                      step="90"
                      onStep={(delta) =>
                        mutateEditingKey((k) => {
                          const curr = resolveKeyAttributes(editorStore.doc(), k.id)
                            .stabilizerRotation.value;
                          k.stabilizerRotation = toDecimalStr(
                            normalizeAngleDeg(D(curr).plus(D(delta))),
                          );
                        }, "Step key stabilizer rotation")
                      }
                      onCommit={(val) =>
                        mutateEditingKey((k) => {
                          k.stabilizerRotation = toDecimalStr(normalizeAngleDeg(D(val)));
                        }, "Set key stabilizer rotation")
                      }
                    />
                  </FieldWrapper>
                </div>

                <FieldWrapper label="Switch Quirks">
                  <QuirksMultiSelect
                    class="w-full"
                    options={SWITCH_QUIRK_CATALOG}
                    applicableIds={kd().applicableQuirks}
                    selectedIds={kd().attrs.switchQuirks}
                    onToggle={(quirkId) =>
                      mutateEditingKey((k) => {
                        const curr = new Set(k.switchQuirks ?? []);
                        if (curr.has(quirkId)) curr.delete(quirkId);
                        else curr.add(quirkId);
                        const next = normalizeSwitchQuirks(Array.from(curr));
                        if (next) k.switchQuirks = next;
                        else delete k.switchQuirks;
                      }, "Toggle key switch quirk")
                    }
                  />
                </FieldWrapper>

                <div class="flex flex-col gap-1.5 border-t border-border pt-2">
                  <Checkbox
                    label="Disable auto-orient for vertical keys"
                    checked={kd().attrs.disableAutoOrient}
                    onChange={(checked) =>
                      mutateEditingKey((k) => {
                        if (checked) k.disableAutoOrient = true;
                        else delete k.disableAutoOrient;
                      }, "Toggle key disable auto-orient")
                    }
                  />
                  <Checkbox
                    label="Ignore for manufacturing outputs"
                    checked={kd().key.ignoreForManufacturing}
                    onChange={(checked) =>
                      mutateEditingKey((k) => {
                        k.ignoreForManufacturing = checked;
                      }, "Toggle key ignore for manufacturing")
                    }
                  />
                </div>
              </div>
            )}
          </Show>
        </div>
      </div>
    </div>
  );
}
