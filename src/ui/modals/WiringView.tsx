import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { DEFAULT_CANVAS_COLOR } from "../../model/defaults";
import { collectDescendantKeyIds, resolveManufacturingAttributes } from "../../model/resolve";
import {
  ALL_DIODE_DIRECTIONS,
  type DiodeDirection,
  type GroupNode,
  type KeyNode,
  type NodeId,
} from "../../model/schema";
import { autoAssignMatrix, buildPcbMatrixPlan, clearGroupMatrix } from "../../pcb/matrix";
import type { PcbKeyBoundOverlay } from "../../pcb/types";
import { traceContour } from "../../render/canvas2d";
import { isLightHex } from "../../render/exportCommon";
import type { ContourPath, Point2D } from "../../render/types";
import { editorStore } from "../../state/editorStore";
import { computeWheelZoomFactor } from "../../state/zoom";
import { Button } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { FieldWrapper } from "../primitives/FieldWrapper";
import { PhIcon } from "../primitives/PhIcon";
import { Select } from "../primitives/Select";
import {
  buildTargetGroupOptions,
  formatKeyCountSummary,
  resolveValidTargetGroupId,
} from "./exportViewShared";

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 32;

type WiringToolMode = "select" | "paint-row" | "paint-col" | "trace-row";

const ROW_PALETTE = [
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#14b8a6",
  "#f43f5e",
] as const;

const COL_PALETTE = [
  "#38bdf8",
  "#a78bfa",
  "#fb7185",
  "#34d399",
  "#fbbf24",
  "#60a5fa",
  "#c084fc",
  "#2dd4bf",
  "#f87171",
  "#a3e635",
  "#f472b6",
  "#818cf8",
] as const;

const SHARED_RING_PALETTE = [
  "#f59e0b",
  "#ec4899",
  "#06b6d4",
  "#a855f7",
  "#10b981",
  "#f97316",
] as const;

function colorForIndex(palette: readonly string[], idx: number): string {
  return palette[Math.abs(idx) % palette.length]!;
}

function pointInContour(pt: Point2D, contour: ContourPath): boolean {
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

function hitTestOverlayKey(
  ptMm: Point2D,
  overlays: readonly PcbKeyBoundOverlay[],
): NodeId | null {
  for (let i = overlays.length - 1; i >= 0; i -= 1) {
    const ov = overlays[i]!;
    for (const c of ov.unitContours) {
      if (pointInContour(ptMm, c)) return ov.keyId;
    }
  }
  return null;
}

export function WiringView() {
  const [targetGroupId, setTargetGroupId] = createSignal<NodeId | null>(null);
  const [toolMode, setToolMode] = createSignal<WiringToolMode>("select");
  const [paintRow, setPaintRow] = createSignal(0);
  const [paintCol, setPaintCol] = createSignal(0);
  const [traceRow, setTraceRow] = createSignal(0);
  const [traceNextCol, setTraceNextCol] = createSignal(0);
  const [selectedKeyId, setSelectedKeyId] = createSignal<NodeId | null>(null);
  const [hoveredKeyId, setHoveredKeyId] = createSignal<NodeId | null>(null);
  const [showRows, setShowRows] = createSignal(true);
  const [showCols, setShowCols] = createSignal(true);
  const [showLegends, setShowLegends] = createSignal(true);
  const [diagnosticsExpanded, setDiagnosticsExpanded] = createSignal(false);

  const [viewSize, setViewSize] = createSignal({ width: 800, height: 520 });
  const [camera, setCamera] = createSignal({ panX: 60, panY: 60, zoom: 3.0 });

  let viewportRef: HTMLDivElement | undefined;
  let canvasRef: HTMLCanvasElement | undefined;
  let lastAutoFitKey = "";

  let dragState: {
    pointerId: number;
    button: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
    paintedKeys: Set<NodeId>;
  } | null = null;

  const validTargetGroupId = createMemo<NodeId>(() =>
    resolveValidTargetGroupId(editorStore.doc(), targetGroupId()),
  );

  const groupOptions = createMemo(() =>
    buildTargetGroupOptions(editorStore.doc(), editorStore.scene(), true),
  );

  const totalKeysInGroup = createMemo(
    () => collectDescendantKeyIds(editorStore.doc(), validTargetGroupId()).length,
  );

  const plan = createMemo(() =>
    buildPcbMatrixPlan(editorStore.doc(), editorStore.scene(), validTargetGroupId()),
  );

  const targetDiodeDirection = createMemo<DiodeDirection>(() => {
    const d = editorStore.doc();
    return resolveManufacturingAttributes(d, validTargetGroupId()).diodeDirection.value;
  });

  const selectedKeyData = createMemo(() => {
    const kid = selectedKeyId();
    if (!kid) return null;
    const node = editorStore.doc().nodes[kid];
    if (!node || node.type !== "key") return null;
    const ov = plan().keyOverlays.find((o) => o.keyId === kid);
    if (!ov) return null;
    return { key: node, overlay: ov };
  });

  // Observe viewport resize
  createEffect(
    () => undefined,
    () => {
      const el = viewportRef;
      if (!el) return;
      const update = () => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          setViewSize({ width: rect.width, height: rect.height });
        }
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    },
  );

  // Keyboard shortcuts while in Wiring View (Enter/Space advances row in Trace Row mode)
  createEffect(
    () => toolMode(),
    (mode) => {
      if (mode !== "trace-row") return;
      const onKeyDown = (e: KeyboardEvent) => {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.tagName === "SELECT")
        ) {
          return;
        }
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          setTraceRow((r) => r + 1);
          setTraceNextCol(0);
        }
      };
      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    },
  );

  const fitView = () => {
    const bounds = plan().matrixBoundsMm;
    const { width, height } = viewSize();
    if (!bounds || width <= 0 || height <= 0) return;
    const pad = 48;
    const bw = Math.max(19.05, bounds.maxX - bounds.minX);
    const bh = Math.max(19.05, bounds.maxY - bounds.minY);
    const zoom = Math.max(
      MIN_ZOOM,
      Math.min(12, Math.min((width - pad * 2) / bw, (height - pad * 2) / bh)),
    );
    const cx = (bounds.minX + bounds.maxX) / 2;
    const cy = (bounds.minY + bounds.maxY) / 2;
    setCamera({
      zoom,
      panX: width / 2 - cx * zoom,
      panY: height / 2 - cy * zoom,
    });
  };

  // Auto-fit when switching target group or initial mount
  createEffect(
    () => ({
      gid: validTargetGroupId(),
      hasBounds: plan().matrixBoundsMm !== null,
      w: viewSize().width,
      h: viewSize().height,
    }),
    (next) => {
      if (!next.hasBounds || next.w <= 0 || next.h <= 0) return;
      const key = `${next.gid}`;
      if (key !== lastAutoFitKey) {
        lastAutoFitKey = key;
        fitView();
      }
    },
  );

  const screenToFrameMm = (clientX: number, clientY: number): Point2D => {
    const el = viewportRef;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const cam = camera();
    return {
      x: (clientX - rect.left - cam.panX) / cam.zoom,
      y: (clientY - rect.top - cam.panY) / cam.zoom,
    };
  };

  const focusKeyIds = (keyIds: readonly NodeId[]) => {
    if (keyIds.length === 0) return;
    const overlays = plan().keyOverlays.filter((o) => keyIds.includes(o.keyId));
    if (overlays.length === 0) return;
    let sumX = 0;
    let sumY = 0;
    for (const o of overlays) {
      sumX += o.stemCenterMm.x;
      sumY += o.stemCenterMm.y;
    }
    const cx = sumX / overlays.length;
    const cy = sumY / overlays.length;
    const { width, height } = viewSize();
    const zoom = Math.max(camera().zoom, 4.5);
    setCamera({
      zoom,
      panX: width / 2 - cx * zoom,
      panY: height / 2 - cy * zoom,
    });
    setSelectedKeyId(keyIds[0]!);
  };

  const applyToolToKey = (keyId: NodeId) => {
    const mode = toolMode();
    if (mode === "select") {
      setSelectedKeyId(keyId);
      return;
    }
    if (mode === "paint-row") {
      const r = paintRow();
      editorStore.mutateDocument(
        (draft) => {
          const n = draft.nodes[keyId];
          if (n && n.type === "key") n.matrixRow = r;
        },
        `Assign Row ${r}`,
        `paint-row-${r}`,
      );
      setSelectedKeyId(keyId);
      return;
    }
    if (mode === "paint-col") {
      const c = paintCol();
      editorStore.mutateDocument(
        (draft) => {
          const n = draft.nodes[keyId];
          if (n && n.type === "key") n.matrixCol = c;
        },
        `Assign Col ${c}`,
        `paint-col-${c}`,
      );
      setSelectedKeyId(keyId);
      return;
    }
    if (mode === "trace-row") {
      const r = traceRow();
      const c = traceNextCol();
      editorStore.mutateDocument(
        (draft) => {
          const n = draft.nodes[keyId];
          if (n && n.type === "key") {
            n.matrixRow = r;
            n.matrixCol = c;
          }
        },
        `Wire R${r}C${c}`,
      );
      setTraceNextCol(c + 1);
      setSelectedKeyId(keyId);
    }
  };

  const handleAutoAssign = () => {
    const gid = validTargetGroupId();
    const res = autoAssignMatrix(editorStore.doc(), gid);
    if (res.assignedCount === 0) {
      editorStore.showToast("No manufacturing keys in target group");
      return;
    }
    editorStore.mutateDocument((draft) => {
      for (const [id, node] of Object.entries(res.doc.nodes)) {
        if (node.type === "key") {
          const tgt = draft.nodes[id];
          if (tgt && tgt.type === "key") {
            tgt.matrixRow = node.matrixRow;
            tgt.matrixCol = node.matrixCol;
          }
        }
      }
    }, "Auto-assign matrix rows & columns");
    editorStore.showToast(
      `Auto-assigned ${res.assignedCount} keys (${res.rowCount} rows × ${res.colCount} cols)`,
    );
  };

  const handleClearWiring = () => {
    const gid = validTargetGroupId();
    const cleared = clearGroupMatrix(editorStore.doc(), gid);
    editorStore.mutateDocument((draft) => {
      for (const [id, node] of Object.entries(cleared.nodes)) {
        if (node.type === "key") {
          const tgt = draft.nodes[id];
          if (tgt && tgt.type === "key") {
            delete tgt.matrixRow;
            delete tgt.matrixCol;
          }
        }
      }
    }, "Clear group matrix wiring");
    setTraceRow(0);
    setTraceNextCol(0);
    editorStore.showToast("Cleared matrix wiring for target group");
  };

  // Canvas 2D renderer
  createEffect(
    () => ({
      p: plan(),
      doc: editorStore.doc(),
      cam: camera(),
      size: viewSize(),
      sel: selectedKeyId(),
      hov: hoveredKeyId(),
      rowsOn: showRows(),
      colsOn: showCols(),
      legendsOn: showLegends(),
    }),
    ({ p, doc, cam, size, sel, hov, rowsOn, colsOn, legendsOn }) => {
      const canvas = canvasRef;
      if (!canvas || size.width <= 0 || size.height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const pw = Math.round(size.width * dpr);
      const ph = Math.round(size.height * dpr);
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.save();
      ctx.scale(dpr, dpr);

      const bgHex = doc.canvasColor ?? DEFAULT_CANVAS_COLOR;
      const lightBg = isLightHex(bgHex);
      ctx.fillStyle = bgHex;
      ctx.fillRect(0, 0, size.width, size.height);

      // Build shared-coord and error highlight lookup maps
      const sharedColorByKey = new Map<NodeId, string>();
      p.sharedCoordGroups.forEach((grp, idx) => {
        const col = colorForIndex(SHARED_RING_PALETTE, idx);
        for (const kid of grp.keyIds) sharedColorByKey.set(kid, col);
      });

      const conflictKeyIds = new Set<NodeId>();
      for (const diag of p.diagnostics) {
        if (
          diag.code === "coincident-different-matrix" ||
          diag.code === "coincident-incompatible-footprint"
        ) {
          for (const kid of diag.keyIds) conflictKeyIds.add(kid);
        }
      }

      ctx.translate(cam.panX, cam.panY);
      ctx.scale(cam.zoom, cam.zoom);

      // 1. Draw key unit & keycap outlines
      for (const ov of p.keyOverlays) {
        const isSel = ov.keyId === sel;
        const isHov = ov.keyId === hov;
        const isUnassigned = ov.matrixRow === undefined || ov.matrixCol === undefined;
        const sharedCol = sharedColorByKey.get(ov.keyId);
        const isConflict = conflictKeyIds.has(ov.keyId);

        ctx.fillStyle = isSel
          ? lightBg
            ? "rgba(59, 130, 246, 0.2)"
            : "rgba(59, 130, 246, 0.24)"
          : sharedCol
            ? `${sharedCol}22`
            : lightBg
              ? "rgba(15, 23, 42, 0.05)"
              : "rgba(255, 255, 255, 0.06)";

        for (const c of ov.unitContours) {
          ctx.beginPath();
          traceContour(ctx, c);
          ctx.fill();

          ctx.lineWidth = (isSel || isConflict ? 2.2 : isHov || sharedCol ? 1.6 : 1) / cam.zoom;
          if (isConflict) {
            ctx.strokeStyle = "#ef4444";
            ctx.setLineDash([]);
          } else if (isSel) {
            ctx.strokeStyle = "#3b82f6";
            ctx.setLineDash([]);
          } else if (sharedCol) {
            ctx.strokeStyle = sharedCol;
            ctx.setLineDash([]);
          } else if (isUnassigned) {
            ctx.strokeStyle = "rgba(239, 68, 68, 0.72)";
            ctx.setLineDash([4 / cam.zoom, 3 / cam.zoom]);
          } else {
            ctx.strokeStyle = lightBg
              ? "rgba(15, 23, 42, 0.26)"
              : "rgba(255, 255, 255, 0.22)";
            ctx.setLineDash([]);
          }
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Subtle legend hint in top-left of key
        if (legendsOn && cam.zoom >= 1.5) {
          const keyNode = doc.nodes[ov.keyId] as KeyNode | undefined;
          const legendText =
            keyNode?.legends["top-left"]?.text ||
            keyNode?.legends["center-center"]?.text ||
            "";
          if (legendText) {
            ctx.save();
            ctx.translate(ov.stemCenterMm.x, ov.stemCenterMm.y);
            ctx.fillStyle = lightBg ? "rgba(15,23,42,0.45)" : "rgba(255,255,255,0.42)";
            ctx.font = `500 ${Math.min(3.1, 11 / cam.zoom)}px system-ui, sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(legendText.slice(0, 6), 0, -5.2);
            ctx.restore();
          }
        }
      }

      // 2. Group key overlays by row and by col for trace lines
      const byRow = new Map<number, PcbKeyBoundOverlay[]>();
      const byCol = new Map<number, PcbKeyBoundOverlay[]>();
      for (const ov of p.keyOverlays) {
        if (ov.matrixRow !== undefined) {
          const arr = byRow.get(ov.matrixRow);
          if (arr) arr.push(ov);
          else byRow.set(ov.matrixRow, [ov]);
        }
        if (ov.matrixCol !== undefined) {
          const arr = byCol.get(ov.matrixCol);
          if (arr) arr.push(ov);
          else byCol.set(ov.matrixCol, [ov]);
        }
      }

      // Draw Column traces first (dashed, slightly thinner so row traces pop clearly)
      if (colsOn) {
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const [colIdx, list] of byCol.entries()) {
          if (list.length < 2) continue;
          const sorted = [...list].sort(
            (a, b) =>
              (a.matrixRow ?? 999) - (b.matrixRow ?? 999) ||
              a.stemCenterMm.y - b.stemCenterMm.y ||
              a.stemCenterMm.x - b.stemCenterMm.x,
          );
          ctx.beginPath();
          ctx.moveTo(sorted[0]!.stemCenterMm.x, sorted[0]!.stemCenterMm.y);
          for (let i = 1; i < sorted.length; i += 1) {
            ctx.lineTo(sorted[i]!.stemCenterMm.x, sorted[i]!.stemCenterMm.y);
          }
          ctx.strokeStyle = colorForIndex(COL_PALETTE, colIdx);
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = 2.0 / cam.zoom;
          ctx.setLineDash([5 / cam.zoom, 3 / cam.zoom]);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      // Draw Row traces (solid)
      if (rowsOn) {
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        for (const [rowIdx, list] of byRow.entries()) {
          if (list.length < 2) continue;
          const sorted = [...list].sort(
            (a, b) =>
              (a.matrixCol ?? 999) - (b.matrixCol ?? 999) ||
              a.stemCenterMm.x - b.stemCenterMm.x ||
              a.stemCenterMm.y - b.stemCenterMm.y,
          );
          ctx.beginPath();
          ctx.moveTo(sorted[0]!.stemCenterMm.x, sorted[0]!.stemCenterMm.y);
          for (let i = 1; i < sorted.length; i += 1) {
            ctx.lineTo(sorted[i]!.stemCenterMm.x, sorted[i]!.stemCenterMm.y);
          }
          ctx.strokeStyle = colorForIndex(ROW_PALETTE, rowIdx);
          ctx.globalAlpha = 0.88;
          ctx.lineWidth = 2.4 / cam.zoom;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // 3. Draw stem dots & R/C coordinate pills
      for (const ov of p.keyOverlays) {
        const hasR = ov.matrixRow !== undefined;
        const hasC = ov.matrixCol !== undefined;
        const dotRadius = 3.2 / cam.zoom;

        ctx.beginPath();
        ctx.arc(ov.stemCenterMm.x, ov.stemCenterMm.y, dotRadius, 0, Math.PI * 2);
        ctx.fillStyle = hasR && hasC
          ? colorForIndex(ROW_PALETTE, ov.matrixRow!)
          : "#ef4444";
        ctx.fill();
        ctx.lineWidth = 1.2 / cam.zoom;
        ctx.strokeStyle = lightBg ? "#ffffff" : "#111827";
        ctx.stroke();

        // Compact coordinate label below stem center
        if (cam.zoom >= 1.2) {
          const label =
            hasR || hasC
              ? `R${hasR ? ov.matrixRow : "?"} C${hasC ? ov.matrixCol : "?"}`
              : "—";
          const fontSize = Math.min(3.5, 11 / cam.zoom);
          ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
          const textW = ctx.measureText(label).width;
          const padX = 1.2;
          const padY = 0.6;
          const boxW = textW + padX * 2;
          const boxH = fontSize + padY * 2;
          const bx = ov.stemCenterMm.x - boxW / 2;
          const by = ov.stemCenterMm.y + 1.6;

          ctx.fillStyle = lightBg ? "rgba(255,255,255,0.88)" : "rgba(17,24,39,0.85)";
          ctx.fillRect(bx, by, boxW, boxH);
          ctx.fillStyle =
            hasR && hasC
              ? lightBg
                ? "#0f172a"
                : "#f8fafc"
              : "#ef4444";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(label, ov.stemCenterMm.x, by + boxH / 2);
        }
      }

      ctx.restore();
    },
  );

  const handlePointerDown = (e: PointerEvent) => {
    const el = viewportRef;
    if (!el) return;
    el.setPointerCapture(e.pointerId);
    const cam = camera();
    const isMiddleOrRight = e.button === 1 || e.button === 2;
    dragState = {
      pointerId: e.pointerId,
      button: e.button,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: cam.panX,
      startPanY: cam.panY,
      moved: isMiddleOrRight,
      paintedKeys: new Set<NodeId>(),
    };

    // Immediate paint on left click in Paint Row / Paint Col modes
    if (e.button === 0 && (toolMode() === "paint-row" || toolMode() === "paint-col")) {
      const hit = hitTestOverlayKey(screenToFrameMm(e.clientX, e.clientY), plan().keyOverlays);
      if (hit) {
        dragState.paintedKeys.add(hit);
        applyToolToKey(hit);
      }
    }
  };

  const handlePointerMove = (e: PointerEvent) => {
    const pt = screenToFrameMm(e.clientX, e.clientY);
    const hit = hitTestOverlayKey(pt, plan().keyOverlays);
    setHoveredKeyId(hit);

    if (!dragState || dragState.pointerId !== e.pointerId) return;

    const dx = e.clientX - dragState.startClientX;
    const dy = e.clientY - dragState.startClientY;

    // Paint-drag in Paint Row / Paint Col mode on left button
    if (dragState.button === 0 && (toolMode() === "paint-row" || toolMode() === "paint-col")) {
      if (hit && !dragState.paintedKeys.has(hit)) {
        dragState.paintedKeys.add(hit);
        applyToolToKey(hit);
      }
      return;
    }

    if (Math.hypot(dx, dy) > 4 || dragState.button === 1 || dragState.button === 2) {
      dragState.moved = true;
      setCamera((c) => ({
        ...c,
        panX: dragState!.startPanX + dx,
        panY: dragState!.startPanY + dy,
      }));
    }
  };

  const handlePointerUp = (e: PointerEvent) => {
    if (!dragState || dragState.pointerId !== e.pointerId) return;
    const wasClick =
      !dragState.moved &&
      dragState.button === 0 &&
      (toolMode() === "select" || toolMode() === "trace-row");
    dragState = null;

    if (wasClick) {
      const hit = hitTestOverlayKey(screenToFrameMm(e.clientX, e.clientY), plan().keyOverlays);
      if (hit) {
        applyToolToKey(hit);
      } else if (toolMode() === "select") {
        setSelectedKeyId(null);
      }
    }
  };

  const handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    const el = viewportRef;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = computeWheelZoomFactor(e, editorStore.preferences().zoomSensitivity);
    setCamera((c) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, c.zoom * factor));
      const ratio = nextZoom / c.zoom;
      return {
        zoom: nextZoom,
        panX: sx - (sx - c.panX) * ratio,
        panY: sy - (sy - c.panY) * ratio,
      };
    });
  };

  const errorCount = createMemo(
    () => plan().diagnostics.filter((d) => d.severity === "error").length,
  );
  const warningCount = createMemo(
    () => plan().diagnostics.filter((d) => d.severity === "warning").length,
  );

  return (
    <div class="flex min-h-0 flex-1 overflow-hidden bg-panel">
      {/* Left Wiring Tools Sidebar */}
      <aside class="flex w-[280px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-border bg-panel p-3">
        <div>
          <h2 class="text-sm font-semibold text-text">Matrix Wiring</h2>
          <p class="mt-0.5 text-[11px] text-text-muted">
            Assign electrical rows &amp; columns for PCB generation.
          </p>
        </div>

        {/* Target Group */}
        <FieldWrapper label="Target Group">
          <Select<NodeId>
            value={validTargetGroupId()}
            options={groupOptions()}
            onChange={(id) => {
              setTargetGroupId(id);
              setSelectedKeyId(null);
            }}
          />
          <span class="text-[10px] text-text-muted">
            {formatKeyCountSummary(plan().includedKeyCount, totalKeysInGroup())}
          </span>
        </FieldWrapper>

        {/* Auto-Assign & Clear */}
        <div class="flex flex-col gap-1.5 border-t border-border pt-2.5">
          <span class="text-[11px] font-semibold text-text">Quick Assignment</span>
          <Button variant="primary" onClick={handleAutoAssign} class="w-full justify-center">
            <PhIcon name="magic-wand" size={14} />
            Auto-Assign Rows &amp; Columns
          </Button>
          <Button onClick={handleClearWiring} class="w-full justify-center">
            <PhIcon name="trash" size={14} />
            Clear Group Wiring
          </Button>
        </div>

        {/* Interactive Tool Mode */}
        <div class="flex flex-col gap-2 border-t border-border pt-2.5">
          <span class="text-[11px] font-semibold text-text">Pointer Tool</span>
          <div class="grid grid-cols-2 gap-1">
            {(
              [
                { id: "select", label: "Select" },
                { id: "trace-row", label: "Trace Row" },
                { id: "paint-row", label: "Paint Row" },
                { id: "paint-col", label: "Paint Col" },
              ] as const
            ).map((opt) => (
              <button
                type="button"
                onClick={() => setToolMode(opt.id)}
                class={`h-7 rounded-[4px] border px-2 text-xs font-medium transition-colors ${
                  toolMode() === opt.id
                    ? "border-control-active bg-control-active text-control-active-fg"
                    : "border-border bg-control text-text hover:bg-control-hover"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <Show when={toolMode() === "paint-row"}>
            <div class="flex items-center justify-between rounded-[5px] border border-border bg-panel-elevated p-2">
              <span class="text-xs font-medium text-text">Active Row</span>
              <div class="flex items-center gap-1">
                <Button onClick={() => setPaintRow((r) => Math.max(0, r - 1))}>−</Button>
                <span class="w-8 text-center font-mono text-xs font-semibold text-text">
                  R{paintRow()}
                </span>
                <Button onClick={() => setPaintRow((r) => r + 1)}>+</Button>
              </div>
            </div>
            <p class="text-[10px] text-text-muted">
              Click or drag across keys to assign Row {paintRow()}.
            </p>
          </Show>

          <Show when={toolMode() === "paint-col"}>
            <div class="flex items-center justify-between rounded-[5px] border border-border bg-panel-elevated p-2">
              <span class="text-xs font-medium text-text">Active Col</span>
              <div class="flex items-center gap-1">
                <Button onClick={() => setPaintCol((c) => Math.max(0, c - 1))}>−</Button>
                <span class="w-8 text-center font-mono text-xs font-semibold text-text">
                  C{paintCol()}
                </span>
                <Button onClick={() => setPaintCol((c) => c + 1)}>+</Button>
              </div>
            </div>
            <p class="text-[10px] text-text-muted">
              Click or drag across keys to assign Column {paintCol()}.
            </p>
          </Show>

          <Show when={toolMode() === "trace-row"}>
            <div class="flex flex-col gap-1.5 rounded-[5px] border border-border bg-panel-elevated p-2">
              <div class="flex items-center justify-between">
                <span class="text-xs text-text-muted">Next Click Assigns:</span>
                <span class="font-mono text-xs font-semibold text-text">
                  R{traceRow()} C{traceNextCol()}
                </span>
              </div>
              <div class="flex gap-1">
                <Button
                  class="flex-1 justify-center"
                  onClick={() => {
                    setTraceRow((r) => r + 1);
                    setTraceNextCol(0);
                  }}
                >
                  Next Row (Enter)
                </Button>
                <Button
                  onClick={() => {
                    setTraceRow(0);
                    setTraceNextCol(0);
                  }}
                >
                  Reset
                </Button>
              </div>
            </div>
          </Show>
        </div>

        {/* Selected Key Quick Editor */}
        <Show when={selectedKeyData()}>
          {(kd) => (
            <div class="flex flex-col gap-2 rounded-[5px] border border-border bg-panel-elevated p-2.5">
              <div class="flex items-center justify-between">
                <span class="text-[11px] font-semibold text-text">Selected Key</span>
                <button
                  type="button"
                  onClick={() => setSelectedKeyId(null)}
                  class="text-text-muted hover:text-text"
                >
                  <PhIcon name="x" size={13} />
                </button>
              </div>
              <div class="grid grid-cols-2 gap-2">
                <FieldWrapper label="Row">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={kd().key.matrixRow ?? ""}
                    placeholder="—"
                    onChange={(e) => {
                      const raw = e.currentTarget.value.trim();
                      const kid = kd().key.id;
                      if (raw === "") {
                        editorStore.mutateDocument((d) => {
                          const n = d.nodes[kid];
                          if (n && n.type === "key") delete n.matrixRow;
                        }, "Clear key row");
                        return;
                      }
                      const v = Number.parseInt(raw, 10);
                      if (Number.isInteger(v) && v >= 0) {
                        editorStore.mutateDocument((d) => {
                          const n = d.nodes[kid];
                          if (n && n.type === "key") n.matrixRow = v;
                        }, "Set key row");
                      }
                    }}
                    class="h-[26px] w-full rounded-[4px] border border-border bg-input px-2 text-xs text-text focus:border-selection focus:outline-none"
                  />
                </FieldWrapper>
                <FieldWrapper label="Col">
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={kd().key.matrixCol ?? ""}
                    placeholder="—"
                    onChange={(e) => {
                      const raw = e.currentTarget.value.trim();
                      const kid = kd().key.id;
                      if (raw === "") {
                        editorStore.mutateDocument((d) => {
                          const n = d.nodes[kid];
                          if (n && n.type === "key") delete n.matrixCol;
                        }, "Clear key column");
                        return;
                      }
                      const v = Number.parseInt(raw, 10);
                      if (Number.isInteger(v) && v >= 0) {
                        editorStore.mutateDocument((d) => {
                          const n = d.nodes[kid];
                          if (n && n.type === "key") n.matrixCol = v;
                        }, "Set key column");
                      }
                    }}
                    class="h-[26px] w-full rounded-[4px] border border-border bg-input px-2 text-xs text-text focus:border-selection focus:outline-none"
                  />
                </FieldWrapper>
              </div>
            </div>
          )}
        </Show>

        {/* Diode Direction */}
        <div class="flex flex-col gap-2 border-t border-border pt-2.5">
          <FieldWrapper
            label="Diode Direction (Target Group)"
            helpTooltip="COL2ROW: cathode toward ROW (QMK/ZMK default). ROW2COL: cathode toward COL."
          >
            <Select<DiodeDirection>
              value={targetDiodeDirection()}
              options={ALL_DIODE_DIRECTIONS.map((dir) => ({
                value: dir,
                label: dir === "col2row" ? "COL2ROW (Default)" : "ROW2COL",
              }))}
              onChange={(dir) => {
                const gid = validTargetGroupId();
                editorStore.mutateDocument((draft) => {
                  const grp = draft.nodes[gid] as GroupNode | undefined;
                  if (grp && grp.type === "group") {
                    grp.diodeDirection = dir;
                  }
                }, `Set diode direction to ${dir.toUpperCase()}`);
              }}
            />
          </FieldWrapper>
        </div>

        {/* Display toggles */}
        <div class="flex flex-col gap-1.5 border-t border-border pt-2.5">
          <span class="text-[11px] font-semibold text-text">Display</span>
          <Checkbox
            label="Show Row Traces"
            checked={showRows()}
            onChange={(v) => setShowRows(v)}
          />
          <Checkbox
            label="Show Column Traces"
            checked={showCols()}
            onChange={(v) => setShowCols(v)}
          />
          <Checkbox
            label="Show Key Legends"
            checked={showLegends()}
            onChange={(v) => setShowLegends(v)}
          />
        </div>

        {/* Summary & CTA */}
        <div class="mt-auto flex flex-col gap-2 border-t border-border pt-3">
          <div class="flex items-center justify-between text-[11px] text-text-muted">
            <span>Matrix Size</span>
            <span class="font-mono font-semibold text-text">
              {plan().rows.length} rows × {plan().cols.length} cols
            </span>
          </div>
          <Button
            variant="primary"
            class="w-full justify-center"
            onClick={() => editorStore.setActiveGlobalTab("pcb-gen")}
          >
            <PhIcon name="cpu" size={14} />
            Open PCB Generator
          </Button>
        </div>
      </aside>

      {/* Main Interactive Wiring Canvas */}
      <div
        ref={viewportRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        class="relative min-w-0 flex-1 overflow-hidden select-none"
        style={{
          cursor:
            toolMode() === "paint-row" || toolMode() === "paint-col" || toolMode() === "trace-row"
              ? "crosshair"
              : "grab",
        }}
      >
        <canvas ref={canvasRef} class="block h-full w-full" />

        {/* Top-right viewport controls */}
        <div class="absolute right-3 top-3 flex items-center gap-1.5">
          <Button onClick={fitView} title="Fit layout to viewport">
            <PhIcon name="cube-focus" size={14} />
            Fit
          </Button>
        </div>

        {/* Bottom-left Diagnostics & Shared Matrix Groups Card */}
        <div class="absolute bottom-3 left-3 z-20 max-w-sm">
          <button
            type="button"
            onClick={() => setDiagnosticsExpanded((v) => !v)}
            class={`flex items-center gap-2 rounded-[6px] border px-3 py-1.5 text-xs font-medium shadow-lg transition-colors ${
              errorCount() > 0
                ? "border-red-500/50 bg-red-950/90 text-red-100"
                : warningCount() > 0
                  ? "border-amber-500/50 bg-amber-950/90 text-amber-100"
                  : "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
            }`}
          >
            <PhIcon name={errorCount() > 0 || warningCount() > 0 ? "warning" : "check"} size={14} />
            <span>
              {errorCount() > 0
                ? `${errorCount()} Wiring Error${errorCount() === 1 ? "" : "s"}`
                : warningCount() > 0
                  ? `${warningCount()} Shared Matrix Group${warningCount() === 1 ? "" : "s"}`
                  : `Matrix Ready (${plan().switches.length} SW, ${plan().diodes.length} D)`}
            </span>
            <Show when={plan().diagnostics.length > 0}>
              <PhIcon
                name="caret-down"
                size={12}
                class={`transition-transform ${diagnosticsExpanded() ? "rotate-180" : ""}`}
              />
            </Show>
          </button>

          <Show when={diagnosticsExpanded() && plan().diagnostics.length > 0}>
            <div class="mt-1.5 max-h-60 overflow-y-auto rounded-[6px] border border-border-strong bg-panel-elevated p-2 shadow-2xl">
              <div class="flex flex-col gap-1.5">
                <For each={plan().diagnostics}>
                  {(diag) => (
                    <button
                      type="button"
                      onClick={() => focusKeyIds(diag.keyIds)}
                      class="flex items-start gap-2 rounded-[4px] border border-border bg-panel p-1.5 text-left text-[11px] hover:bg-panel-hover"
                    >
                      <span
                        class={`mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full ${
                          diag.severity === "error" ? "bg-red-500" : "bg-amber-400"
                        }`}
                      />
                      <span class="text-text">{diag.message}</span>
                    </button>
                  )}
                </For>
              </div>
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}
