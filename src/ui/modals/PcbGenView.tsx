import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { D, normalizeAngleDeg, toDecimalStr } from "../../engine/decimal";
import {
  DEFAULT_CANVAS_COLOR,
  isValidPcbSwitchFootprintForSwitch,
  isValidStabilizerTypeForSwitch,
  isValidSwitchCutoutStyleForSwitch,
  resolvePcbGenSettings,
} from "../../model/defaults";
import { collectDescendantKeyIds, resolveKeyAttributes } from "../../model/resolve";
import {
  ALL_DIODE_FOOTPRINTS,
  ALL_MCU_TEMPLATES,
  ALL_PCB_SIDES,
  ALL_PCB_SWITCH_FOOTPRINTS,
  ALL_SWITCH_TYPES,
  ALL_USB_TEMPLATES,
  type DiodeFootprintId,
  type DiodePlacementSpec,
  type KeyNode,
  type McuTemplateId,
  type NodeId,
  type PcbSide,
  type PcbSwitchFootprintId,
  type SwitchType,
  type UsbTemplateId,
} from "../../model/schema";
import { loadPcbPreviews } from "../../pcb/assets";
import {
  DIODE_FOOTPRINT_CATALOG,
  getDefaultDiodePlacement,
  getDefaultPcbSwitchFootprint,
  getPcbSwitchFootprintDef,
  getPcbSwitchFootprintsForSwitch,
  MCU_TEMPLATE_CATALOG,
  USB_TEMPLATE_CATALOG,
} from "../../pcb/catalog";
import { buildPcbMatrixPlan } from "../../pcb/matrix";
import type {
  FootprintPreviewGeometry,
  PcbKeyBoundOverlay,
  PcbPreviewBundle,
} from "../../pcb/types";
import { isLightHex, triggerBlobDownload } from "../../render/exportCommon";
import type { ContourPath, Point2D } from "../../render/types";
import { editorStore } from "../../state/editorStore";
import { computeWheelZoomFactor } from "../../state/zoom";
import { Button } from "../primitives/Button";
import { Checkbox } from "../primitives/Checkbox";
import { DecimalInput } from "../primitives/DecimalInput";
import { FieldWrapper } from "../primitives/FieldWrapper";
import { PhIcon } from "../primitives/PhIcon";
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

type PcbSubTab = "board" | "diode";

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

function hitTestBoardKey(
  boardPtMm: Point2D,
  offset: Point2D,
  overlays: readonly PcbKeyBoundOverlay[],
): NodeId | null {
  const framePt = { x: boardPtMm.x - offset.x, y: boardPtMm.y - offset.y };
  for (let i = overlays.length - 1; i >= 0; i -= 1) {
    const ov = overlays[i]!;
    for (const c of ov.unitContours) {
      if (pointInContour(framePt, c)) return ov.keyId;
    }
  }
  return null;
}

/**
 * Draws a KiCad footprint preview geometry in board-space Y-down mm.
 * Matches KiCad's exact B.Cu mirror (`y -> -y`, `F.* <-> B.*`) and CCW rotation (`-rad`).
 */
function drawFootprintPreview(
  ctx: CanvasRenderingContext2D,
  geom: FootprintPreviewGeometry | undefined,
  xMm: number,
  yMm: number,
  kicadRotDeg: number,
  side: PcbSide,
  zoom: number,
  opts: { accent?: boolean; dim?: boolean } = {},
): void {
  if (!geom) return;
  const flipY = side === "B.Cu";
  const rad = (-kicadRotDeg * Math.PI) / 180; // KiCad CCW -> Y-down canvas CW

  ctx.save();
  ctx.translate(xMm, yMm);
  ctx.rotate(rad);
  if (flipY) ctx.scale(1, -1);

  const alpha = opts.dim ? 0.45 : 1;

  // 1. Shapes (courtyards, silkscreen, Edge.Cuts slots)
  for (const sh of geom.shapes) {
    const effLayer = flipY
      ? sh.layer.startsWith("F.")
        ? `B.${sh.layer.slice(2)}`
        : sh.layer.startsWith("B.")
          ? `F.${sh.layer.slice(2)}`
          : sh.layer
      : sh.layer;

    if (effLayer === "Edge.Cuts") {
      ctx.strokeStyle = `rgba(250, 204, 21, ${0.95 * alpha})`;
      ctx.lineWidth = Math.max(0.14, 1.3 / zoom);
    } else if (effLayer.endsWith("SilkS")) {
      ctx.strokeStyle =
        effLayer === "B.SilkS"
          ? `rgba(192, 132, 252, ${0.85 * alpha})`
          : `rgba(241, 245, 249, ${0.85 * alpha})`;
      ctx.lineWidth = Math.max(0.12, 1.0 / zoom);
    } else if (effLayer.endsWith("CrtYd")) {
      ctx.strokeStyle = opts.accent
        ? `rgba(56, 189, 248, ${0.9 * alpha})`
        : effLayer === "B.CrtYd"
          ? `rgba(96, 165, 250, ${0.42 * alpha})`
          : `rgba(148, 163, 184, ${0.42 * alpha})`;
      ctx.lineWidth = Math.max(0.08, 0.85 / zoom);
    } else {
      ctx.strokeStyle = `rgba(148, 163, 184, ${0.28 * alpha})`;
      ctx.lineWidth = Math.max(0.07, 0.7 / zoom);
    }

    ctx.beginPath();
    if (sh.kind === "rect") {
      ctx.rect(
        Math.min(sh.x1, sh.x2),
        Math.min(sh.y1, sh.y2),
        Math.abs(sh.x2 - sh.x1),
        Math.abs(sh.y2 - sh.y1),
      );
    } else if (sh.kind === "line") {
      ctx.moveTo(sh.x1, sh.y1);
      ctx.lineTo(sh.x2, sh.y2);
    } else if (sh.kind === "circle") {
      ctx.arc(sh.cx, sh.cy, sh.r, 0, Math.PI * 2);
    } else if (sh.kind === "poly" && sh.pts.length >= 2) {
      ctx.moveTo(sh.pts[0]![0], sh.pts[0]![1]);
      for (let i = 1; i < sh.pts.length; i += 1) {
        ctx.lineTo(sh.pts[i]![0], sh.pts[i]![1]);
      }
      ctx.closePath();
    }
    ctx.stroke();
  }

  // 2. Pads & drills
  for (const pad of geom.pads) {
    ctx.save();
    ctx.translate(pad.x, pad.y);
    if (pad.rot) ctx.rotate((-pad.rot * Math.PI) / 180);

    const drawShape = (w: number, h: number, shape: string) => {
      ctx.beginPath();
      if (shape === "circle") {
        ctx.arc(0, 0, w * 0.5, 0, Math.PI * 2);
      } else if (shape === "oval") {
        const r = Math.min(w, h) * 0.5;
        ctx.roundRect(-w * 0.5, -h * 0.5, w, h, r);
      } else if (shape === "roundrect") {
        const r = Math.min(w, h) * 0.18;
        ctx.roundRect(-w * 0.5, -h * 0.5, w, h, r);
      } else {
        ctx.rect(-w * 0.5, -h * 0.5, w, h);
      }
    };

    if (pad.type === "np_thru_hole") {
      drawShape(pad.w, pad.h, pad.shape);
      ctx.fillStyle = `rgba(30, 41, 59, ${0.85 * alpha})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(148, 163, 184, ${0.7 * alpha})`;
      ctx.lineWidth = Math.max(0.08, 0.8 / zoom);
      ctx.stroke();
    } else if (pad.type === "thru_hole") {
      drawShape(pad.w, pad.h, pad.shape);
      ctx.fillStyle = `rgba(234, 179, 8, ${0.9 * alpha})`;
      ctx.fill();
      if (pad.drillW > 0) {
        drawShape(pad.drillW, pad.drillH || pad.drillW, pad.drillW !== pad.drillH ? "oval" : "circle");
        ctx.fillStyle = "#0f172a";
        ctx.fill();
      }
    } else {
      // SMD pad: red for F.Cu, blue for B.Cu
      const onBack = flipY ? pad.layers.includes("F.Cu") : pad.layers.includes("B.Cu");
      drawShape(pad.w, pad.h, pad.shape);
      ctx.fillStyle = onBack
        ? `rgba(59, 130, 246, ${0.92 * alpha})`
        : `rgba(239, 68, 68, ${0.92 * alpha})`;
      ctx.fill();
    }

    // Pin 1 indicator on zoomed diode view
    if (opts.accent && pad.number) {
      ctx.scale(1, flipY ? -1 : 1);
      ctx.fillStyle = "#ffffff";
      ctx.font = `700 ${Math.min(1.1, Math.max(0.55, 10 / zoom))}px ui-monospace, monospace`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(pad.number, 0, 0);
    }
    ctx.restore();
  }

  ctx.restore();
}

export function PcbGenView() {
  const [activeSubTab, setActiveSubTab] = createSignal<PcbSubTab>("board");
  const [targetGroupId, setTargetGroupId] = createSignal<NodeId | null>(null);
  const [customFilename, setCustomFilename] = createSignal<string | null>(null);
  const [previews, setPreviews] = createSignal<PcbPreviewBundle | null>(null);
  const [exporting, setExporting] = createSignal(false);
  const [exportError, setExportError] = createSignal<string | null>(null);
  const [diagnosticsExpanded, setDiagnosticsExpanded] = createSignal(false);

  // Board Preview viewport state
  const [viewSize, setViewSize] = createSignal({ width: 800, height: 520 });
  const [camera, setCamera] = createSignal({ panX: 60, panY: 80, zoom: 2.5 });
  const [hoveredKeyId, setHoveredKeyId] = createSignal<NodeId | null>(null);
  const [editingKey, setEditingKey] = createSignal<{
    keyId: NodeId;
    x: number;
    y: number;
  } | null>(null);

  // Diode Placement Editor state
  const [diodeSwitchFp, setDiodeSwitchFp] = createSignal<PcbSwitchFootprintId | null>(null);
  const [showAllSwitchFps, setShowAllSwitchFps] = createSignal(false);
  const [diodeSnapMm, setDiodeSnapMm] = createSignal<number>(0.79375); // 1/32" default KiCad keyboard grid
  const [diodeViewSize, setDiodeViewSize] = createSignal({ width: 640, height: 480 });

  let boardViewportRef: HTMLDivElement | undefined;
  let boardCanvasRef: HTMLCanvasElement | undefined;
  let diodeViewportRef: HTMLDivElement | undefined;
  let diodeCanvasRef: HTMLCanvasElement | undefined;
  let popoverRef: HTMLDivElement | undefined;
  let lastAutoFitKey = "";

  let boardDrag: {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  } | null = null;

  let diodeDrag: {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startOx: number;
    startOy: number;
  } | null = null;

  // Lazy-fetch compact 2D preview bundle once on mount
  createEffect(
    () => undefined,
    () => {
      let alive = true;
      void loadPcbPreviews()
        .then((bundle) => {
          if (alive) setPreviews(bundle);
        })
        .catch((err) => {
          console.error("Failed to load PCB previews:", err);
        });
      return () => {
        alive = false;
      };
    },
  );

  const validTargetGroupId = createMemo<NodeId>(() =>
    resolveValidTargetGroupId(editorStore.doc(), targetGroupId()),
  );

  const groupOptions = createMemo(() =>
    buildTargetGroupOptions(editorStore.doc(), editorStore.scene(), true),
  );

  const totalKeysInGroup = createMemo(
    () => collectDescendantKeyIds(editorStore.doc(), validTargetGroupId()).length,
  );

  const pcbSettings = createMemo(() => resolvePcbGenSettings(editorStore.doc().pcbGen));

  const plan = createMemo(() =>
    buildPcbMatrixPlan(editorStore.doc(), editorStore.scene(), validTargetGroupId()),
  );

  const effectiveProjectName = createMemo(() => {
    const custom = customFilename();
    if (custom !== null) return custom;
    return getExportBaseFilename(editorStore.doc(), validTargetGroupId());
  });

  // Active switch footprint in Diode Placement Editor
  const activeDiodeSwitchFp = createMemo<PcbSwitchFootprintId>(() => {
    const chosen = diodeSwitchFp();
    const used = plan().usedSwitchFootprints;
    if (chosen && (showAllSwitchFps() || used.length === 0 || used.includes(chosen))) {
      return chosen;
    }
    return used[0] ?? "mx";
  });

  const diodeSwitchOptions = createMemo(() => {
    const ids = showAllSwitchFps()
      ? ALL_PCB_SWITCH_FOOTPRINTS
      : plan().usedSwitchFootprints.length > 0
        ? plan().usedSwitchFootprints
        : ALL_PCB_SWITCH_FOOTPRINTS;
    return ids.map((id) => {
      const def = getPcbSwitchFootprintDef(id);
      const hasOverride = pcbSettings().diodePlacements?.[id] !== undefined;
      return {
        value: id,
        label: def.label,
        description: def.description,
        badge: hasOverride ? "Custom" : def.flipToBottom ? "Hotswap" : undefined,
      };
    });
  });

  const activeDiodeSpec = createMemo<DiodePlacementSpec>(() => {
    const fpId = activeDiodeSwitchFp();
    const override = pcbSettings().diodePlacements?.[fpId];
    return override ?? getDefaultDiodePlacement(fpId, pcbSettings().diodeFootprint);
  });

  const isDiodeSpecCustom = createMemo(
    () => pcbSettings().diodePlacements?.[activeDiodeSwitchFp()] !== undefined,
  );

  const updateActiveDiodeSpec = (
    patch: Partial<DiodePlacementSpec>,
    coalesceKey?: string,
  ) => {
    const fpId = activeDiodeSwitchFp();
    const curr = activeDiodeSpec();
    const nextSpec: DiodePlacementSpec = { ...curr, ...patch };
    const existingMap = pcbSettings().diodePlacements ?? {};
    editorStore.updatePcbGenSettings(
      {
        diodePlacements: {
          ...existingMap,
          [fpId]: nextSpec,
        },
      },
      `Adjust diode placement (${fpId})`,
      coalesceKey,
    );
  };

  const resetActiveDiodeSpec = () => {
    const fpId = activeDiodeSwitchFp();
    const existingMap = { ...(pcbSettings().diodePlacements ?? {}) };
    delete existingMap[fpId];
    editorStore.mutateDocument((draft) => {
      const nextPcb = { ...(draft.pcbGen ?? {}) };
      if (Object.keys(existingMap).length > 0) {
        nextPcb.diodePlacements = existingMap;
      } else {
        delete nextPcb.diodePlacements;
      }
      draft.pcbGen = nextPcb;
    }, `Reset diode placement (${fpId})`);
  };

  // Observe Board Preview & Diode Editor viewport sizes
  createEffect(
    () => activeSubTab(),
    (tab) => {
      const el = tab === "board" ? boardViewportRef : diodeViewportRef;
      if (!el) return;
      const update = () => {
        const rect = el.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          if (tab === "board") setViewSize({ width: rect.width, height: rect.height });
          else setDiodeViewSize({ width: rect.width, height: rect.height });
        }
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    },
  );

  // Close key popover on Escape or outside click
  createEffect(
    () => editingKey(),
    (ed) => {
      if (!ed) return;
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") setEditingKey(null);
      };
      const onDown = (e: PointerEvent) => {
        if (popoverRef && !popoverRef.contains(e.target as Node)) {
          setEditingKey(null);
        }
      };
      window.addEventListener("keydown", onKey);
      window.addEventListener("pointerdown", onDown);
      return () => {
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("pointerdown", onDown);
      };
    },
  );

  const fitBoardView = () => {
    const p = plan();
    const { width, height } = viewSize();
    if (!p.matrixBoundsMm || width <= 0 || height <= 0) return;
    const { x: ox, y: oy } = p.boardOffsetMm;
    const minX = Math.min(p.matrixBoundsMm.minX + ox, p.settings.usbTemplate !== "none" ? -14 : Infinity);
    const minY = Math.min(
      p.matrixBoundsMm.minY + oy,
      p.settings.mcuTemplate !== "none" || p.settings.usbTemplate !== "none" ? -38 : Infinity,
    );
    const maxX = Math.max(p.matrixBoundsMm.maxX + ox, p.settings.mcuTemplate !== "none" ? 38 : -Infinity);
    const maxY = p.matrixBoundsMm.maxY + oy;

    const pad = 42;
    const bw = Math.max(30, maxX - minX);
    const bh = Math.max(30, maxY - minY);
    const zoom = Math.max(
      MIN_ZOOM,
      Math.min(10, Math.min((width - pad * 2) / bw, (height - pad * 2) / bh)),
    );
    setCamera({
      zoom,
      panX: width / 2 - ((minX + maxX) / 2) * zoom,
      panY: height / 2 - ((minY + maxY) / 2) * zoom,
    });
  };

  createEffect(
    () => ({
      tab: activeSubTab(),
      gid: validTargetGroupId(),
      hasBounds: plan().matrixBoundsMm !== null,
      w: viewSize().width,
      h: viewSize().height,
    }),
    (next) => {
      if (next.tab !== "board" || !next.hasBounds || next.w <= 0 || next.h <= 0) return;
      const key = `${next.gid}`;
      if (key !== lastAutoFitKey) {
        lastAutoFitKey = key;
        fitBoardView();
      }
    },
  );

  // Render Board Preview Canvas 2D
  createEffect(
    () => ({
      tab: activeSubTab(),
      p: plan(),
      prev: previews(),
      doc: editorStore.doc(),
      cam: camera(),
      size: viewSize(),
      hov: hoveredKeyId(),
      ed: editingKey()?.keyId ?? null,
    }),
    ({ tab, p, prev, doc, cam, size, hov, ed }) => {
      if (tab !== "board") return;
      const canvas = boardCanvasRef;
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

      ctx.translate(cam.panX, cam.panY);
      ctx.scale(cam.zoom, cam.zoom);

      const { x: ox, y: oy } = p.boardOffsetMm;

      // 1. Optional placeholder Edge.Cuts rect
      if (p.settings.edgeCutsEnabled && p.matrixBoundsMm) {
        const pad = Math.max(0, D(p.settings.edgeCutsPaddingMm).toNumber());
        const b = p.matrixBoundsMm;
        const rx = b.minX + ox - pad;
        const ry = b.minY + oy - pad;
        const rw = b.maxX - b.minX + pad * 2;
        const rh = b.maxY - b.minY + pad * 2;
        ctx.fillStyle = lightBg ? "rgba(22, 101, 52, 0.08)" : "rgba(22, 101, 52, 0.2)";
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = "#facc15";
        ctx.lineWidth = Math.max(0.15, 1.5 / cam.zoom);
        ctx.strokeRect(rx, ry, rw, rh);
      }

      // 2. Locked Dwgs.User key unit bounds polygons
      for (const ov of p.keyOverlays) {
        const isHi = ov.keyId === hov || ov.keyId === ed;
        for (const poly of ov.unitPolygons) {
          if (poly.length < 3) continue;
          ctx.beginPath();
          ctx.moveTo(poly[0]!.x + ox, poly[0]!.y + oy);
          for (let i = 1; i < poly.length; i += 1) {
            ctx.lineTo(poly[i]!.x + ox, poly[i]!.y + oy);
          }
          ctx.closePath();
          if (isHi) {
            ctx.fillStyle = "rgba(56, 189, 248, 0.14)";
            ctx.fill();
          }
          ctx.strokeStyle = isHi
            ? "#38bdf8"
            : lightBg
              ? "rgba(71, 85, 105, 0.45)"
              : "rgba(203, 213, 225, 0.35)";
          ctx.lineWidth = (isHi ? 1.5 : 0.9) / cam.zoom;
          ctx.stroke();
        }
      }

      // 3. Pre-placed MCU & USB template footprints in Y < 0 zone
      if (prev) {
        const drawTemplateBlock = (
          fps: readonly { ref: string; x: number; y: number; w: number; h: number; layer: string }[],
          label: string,
        ) => {
          if (fps.length === 0) return;
          let minX = Infinity,
            minY = Infinity,
            maxX = -Infinity,
            maxY = -Infinity;
          for (const fp of fps) {
            const hw = Math.max(1.2, fp.w * 0.5);
            const hh = Math.max(1.2, fp.h * 0.5);
            minX = Math.min(minX, fp.x - hw);
            minY = Math.min(minY, fp.y - hh);
            maxX = Math.max(maxX, fp.x + hw);
            maxY = Math.max(maxY, fp.y + hh);
            ctx.fillStyle =
              fp.layer === "B.Cu" ? "rgba(59,130,246,0.35)" : "rgba(239,68,68,0.35)";
            ctx.strokeStyle = fp.layer === "B.Cu" ? "#60a5fa" : "#f87171";
            ctx.lineWidth = 0.8 / cam.zoom;
            ctx.fillRect(fp.x - hw, fp.y - hh, hw * 2, hh * 2);
            ctx.strokeRect(fp.x - hw, fp.y - hh, hw * 2, hh * 2);
          }
          ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
          ctx.setLineDash([4 / cam.zoom, 3 / cam.zoom]);
          ctx.lineWidth = 1 / cam.zoom;
          ctx.strokeRect(minX - 2, minY - 2, maxX - minX + 4, maxY - minY + 4);
          ctx.setLineDash([]);
          ctx.fillStyle = lightBg ? "#334155" : "#cbd5e1";
          ctx.font = `600 ${Math.min(3.5, 11 / cam.zoom)}px system-ui, sans-serif`;
          ctx.textAlign = "left";
          ctx.textBaseline = "bottom";
          ctx.fillText(label, minX - 2, minY - 2.8);
        };

        if (p.settings.usbTemplate !== "none") {
          drawTemplateBlock(
            prev.usb[p.settings.usbTemplate] ?? [],
            USB_TEMPLATE_CATALOG[p.settings.usbTemplate].label,
          );
        }
        if (p.settings.mcuTemplate !== "none") {
          drawTemplateBlock(
            prev.mcu[p.settings.mcuTemplate] ?? [],
            MCU_TEMPLATE_CATALOG[p.settings.mcuTemplate].label,
          );
        }
      }

      // 4. Placed stabilizers
      for (const st of p.stabilizers) {
        drawFootprintPreview(
          ctx,
          prev?.mxV2i[st.kicadFootprint],
          st.xMm + ox,
          st.yMm + oy,
          -st.rotationCwDeg,
          "F.Cu",
          cam.zoom,
        );
      }

      // 5. Placed switches
      for (const sw of p.switches) {
        const kicadRot = sw.flipToBottom ? 180 - sw.rotationCwDeg : -sw.rotationCwDeg;
        drawFootprintPreview(
          ctx,
          prev?.mxV2i[sw.kicadFootprint],
          sw.xMm + ox,
          sw.yMm + oy,
          kicadRot,
          sw.flipToBottom ? "B.Cu" : "F.Cu",
          cam.zoom,
        );
      }

      // 6. Placed diodes
      for (const di of p.diodes) {
        drawFootprintPreview(
          ctx,
          prev?.diodes[di.kicadFullId],
          di.xMm + ox,
          di.yMm + oy,
          di.kicadRotationDeg,
          di.side,
          cam.zoom,
        );
      }

      ctx.restore();
    },
  );

  // Render Diode Placement Editor Canvas 2D (zoomed on single switch at origin 0,0)
  const getDiodeEditorZoom = () => {
    const s = diodeViewSize();
    return Math.max(8, Math.min(28, Math.min(s.width, s.height) / 30));
  };

  createEffect(
    () => ({
      tab: activeSubTab(),
      fpId: activeDiodeSwitchFp(),
      diodeId: pcbSettings().diodeFootprint,
      spec: activeDiodeSpec(),
      prev: previews(),
      doc: editorStore.doc(),
      size: diodeViewSize(),
      snap: diodeSnapMm(),
    }),
    ({ tab, fpId, diodeId, spec, prev, doc, size, snap }) => {
      if (tab !== "diode") return;
      const canvas = diodeCanvasRef;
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

      const zoom = getDiodeEditorZoom();
      const cx = size.width / 2;
      const cy = size.height / 2;

      ctx.translate(cx, cy);
      ctx.scale(zoom, zoom);

      // Snap grid
      const gridStep = snap > 0 ? snap : 1.27;
      const halfSpanX = size.width / (2 * zoom) + gridStep;
      const halfSpanY = size.height / (2 * zoom) + gridStep;
      ctx.strokeStyle = lightBg ? "rgba(15,23,42,0.08)" : "rgba(255,255,255,0.07)";
      ctx.lineWidth = 0.8 / zoom;
      ctx.beginPath();
      for (let gx = -Math.ceil(halfSpanX / gridStep) * gridStep; gx <= halfSpanX; gx += gridStep) {
        ctx.moveTo(gx, -halfSpanY);
        ctx.lineTo(gx, halfSpanY);
      }
      for (let gy = -Math.ceil(halfSpanY / gridStep) * gridStep; gy <= halfSpanY; gy += gridStep) {
        ctx.moveTo(-halfSpanX, gy);
        ctx.lineTo(halfSpanX, gy);
      }
      ctx.stroke();

      // 19.05 x 19.05 mm 1U reference boundary
      ctx.strokeStyle = lightBg ? "rgba(15,23,42,0.28)" : "rgba(203,213,225,0.32)";
      ctx.setLineDash([4 / zoom, 3 / zoom]);
      ctx.lineWidth = 1.1 / zoom;
      ctx.strokeRect(-9.525, -9.525, 19.05, 19.05);
      ctx.setLineDash([]);

      // Origin crosshair
      ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
      ctx.lineWidth = 1 / zoom;
      ctx.beginPath();
      ctx.moveTo(-1.8, 0);
      ctx.lineTo(1.8, 0);
      ctx.moveTo(0, -1.8);
      ctx.lineTo(0, 1.8);
      ctx.stroke();

      // Render switch footprint (flipped to B.Cu 180° for hotswap)
      const swDef = getPcbSwitchFootprintDef(fpId);
      drawFootprintPreview(
        ctx,
        prev?.mxV2i[swDef.kicadFootprint],
        0,
        0,
        swDef.flipToBottom ? 180 : 0,
        swDef.flipToBottom ? "B.Cu" : "F.Cu",
        zoom,
      );

      // Render draggable diode footprint with highlight
      const diodeDef = DIODE_FOOTPRINT_CATALOG[diodeId];
      const ox = D(spec.offsetXMm).toNumber();
      const oy = D(spec.offsetYMm).toNumber();
      const rot = D(spec.rotationDeg).toNumber();
      drawFootprintPreview(
        ctx,
        prev?.diodes[diodeDef.kicadFullId],
        ox,
        oy,
        rot,
        spec.side,
        zoom,
        { accent: true },
      );

      // Origin handle dot on diode
      ctx.beginPath();
      ctx.arc(ox, oy, 3.5 / zoom, 0, Math.PI * 2);
      ctx.fillStyle = "#38bdf8";
      ctx.fill();
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.2 / zoom;
      ctx.stroke();

      ctx.restore();
    },
  );

  // Board Preview pointer handlers
  const boardScreenToMm = (clientX: number, clientY: number): Point2D => {
    const el = boardViewportRef;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const cam = camera();
    return {
      x: (clientX - rect.left - cam.panX) / cam.zoom,
      y: (clientY - rect.top - cam.panY) / cam.zoom,
    };
  };

  const onBoardPointerDown = (e: PointerEvent) => {
    if (!boardViewportRef) return;
    boardViewportRef.setPointerCapture(e.pointerId);
    const cam = camera();
    boardDrag = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: cam.panX,
      startPanY: cam.panY,
      moved: false,
    };
  };

  const onBoardPointerMove = (e: PointerEvent) => {
    const p = plan();
    const hit = hitTestBoardKey(boardScreenToMm(e.clientX, e.clientY), p.boardOffsetMm, p.keyOverlays);
    setHoveredKeyId(hit);
    if (!boardDrag || boardDrag.pointerId !== e.pointerId) return;
    const dx = e.clientX - boardDrag.startClientX;
    const dy = e.clientY - boardDrag.startClientY;
    if (Math.hypot(dx, dy) > 4) {
      boardDrag.moved = true;
      setCamera((c) => ({
        ...c,
        panX: boardDrag!.startPanX + dx,
        panY: boardDrag!.startPanY + dy,
      }));
    }
  };

  const onBoardPointerUp = (e: PointerEvent) => {
    if (!boardDrag || boardDrag.pointerId !== e.pointerId) return;
    const wasClick = !boardDrag.moved && e.button === 0;
    boardDrag = null;
    if (wasClick) {
      const p = plan();
      const hit = hitTestBoardKey(
        boardScreenToMm(e.clientX, e.clientY),
        p.boardOffsetMm,
        p.keyOverlays,
      );
      if (hit) {
        const rect = boardViewportRef?.getBoundingClientRect();
        const px = Math.min(
          Math.max(12, e.clientX - (rect?.left ?? 0) + 12),
          Math.max(12, (rect?.width ?? 400) - 290),
        );
        const py = Math.min(
          Math.max(12, e.clientY - (rect?.top ?? 0) + 12),
          Math.max(12, (rect?.height ?? 400) - 320),
        );
        setEditingKey({ keyId: hit, x: px, y: py });
      } else {
        setEditingKey(null);
      }
    }
  };

  const onBoardWheel = (e: WheelEvent) => {
    e.preventDefault();
    const el = boardViewportRef;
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

  // Diode Placement Editor drag handlers
  const onDiodePointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || !diodeViewportRef) return;
    diodeViewportRef.setPointerCapture(e.pointerId);
    const spec = activeDiodeSpec();
    diodeDrag = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startOx: D(spec.offsetXMm).toNumber(),
      startOy: D(spec.offsetYMm).toNumber(),
    };
  };

  const onDiodePointerMove = (e: PointerEvent) => {
    if (!diodeDrag || diodeDrag.pointerId !== e.pointerId) return;
    const zoom = getDiodeEditorZoom();
    let nx = diodeDrag.startOx + (e.clientX - diodeDrag.startClientX) / zoom;
    let ny = diodeDrag.startOy + (e.clientY - diodeDrag.startClientY) / zoom;
    const snap = diodeSnapMm();
    if (snap > 0 && !e.shiftKey) {
      nx = Math.round(nx / snap) * snap;
      ny = Math.round(ny / snap) * snap;
    }
    nx = Math.max(-25, Math.min(25, nx));
    ny = Math.max(-25, Math.min(25, ny));
    updateActiveDiodeSpec(
      {
        offsetXMm: toDecimalStr(D(nx.toFixed(5))),
        offsetYMm: toDecimalStr(D(ny.toFixed(5))),
      },
      `drag-diode-${activeDiodeSwitchFp()}`,
    );
  };

  const onDiodePointerUp = (e: PointerEvent) => {
    if (!diodeDrag || diodeDrag.pointerId !== e.pointerId) return;
    diodeDrag = null;
  };

  // Click-to-edit key popover data
  const editingKeyData = createMemo(() => {
    const ed = editingKey();
    if (!ed) return null;
    const node = editorStore.doc().nodes[ed.keyId];
    if (!node || node.type !== "key") return null;
    const attrs = resolveKeyAttributes(editorStore.doc(), ed.keyId);
    return {
      key: node,
      attrs,
      pcbFootprints: getPcbSwitchFootprintsForSwitch(attrs.switchType.value),
    };
  });

  const mutateEditingKey = (mutator: (k: KeyNode) => void, label: string) => {
    const ed = editingKey();
    if (!ed) return;
    editorStore.mutateDocument((draft) => {
      const n = draft.nodes[ed.keyId];
      if (n && n.type === "key") mutator(n);
    }, label);
  };

  const handleExportZip = async () => {
    if (exporting() || plan().hasBlockingErrors || plan().includedKeyCount === 0) return;
    setExporting(true);
    setExportError(null);
    try {
      const { exportKiCadPcbProject } = await import("../../pcb/exportProject");
      const result = await exportKiCadPcbProject(editorStore.doc(), editorStore.scene(), {
        targetGroupId: validTargetGroupId(),
        projectName: effectiveProjectName(),
      });
      const blob = new Blob([result.zipBytes.slice().buffer], { type: "application/zip" });
      triggerBlobDownload(blob, result.zipFilename);
      editorStore.showToast(
        `Exported ${result.zipFilename} (${result.switchCount} SW, ${result.diodeCount} D, ${result.stabilizerCount} H)`,
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const blockingErrors = createMemo(() =>
    plan().diagnostics.filter((d) => d.severity === "error"),
  );
  const warnings = createMemo(() =>
    plan().diagnostics.filter((d) => d.severity === "warning"),
  );

  return (
    <div class="flex min-h-0 flex-1 overflow-hidden bg-panel">
      {/* Left Settings Rail */}
      <aside class="flex w-[296px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-border bg-panel p-3">
        <div>
          <h2 class="text-sm font-semibold text-text">KiCad 10 PCB Generator</h2>
          <p class="mt-0.5 text-[11px] text-text-muted">
            Export a KiCad 10 starter project with pre-placed switches, diodes, stabilizers, and
            templates.
          </p>
        </div>

        {/* Target Group & Project Name */}
        <FieldWrapper label="Target Group">
          <Select<NodeId>
            value={validTargetGroupId()}
            options={groupOptions()}
            onChange={(id) => {
              setTargetGroupId(id);
              setEditingKey(null);
            }}
          />
          <span class="text-[10px] text-text-muted">
            {formatKeyCountSummary(plan().includedKeyCount, totalKeysInGroup())}
          </span>
        </FieldWrapper>

        <Show when={plan().targetGroupIsRotated}>
          <Checkbox
            label="Use local group orientation"
            checked={pcbSettings().useLocalGroupOrientation}
            onChange={(v) =>
              editorStore.updatePcbGenSettings({ useLocalGroupOrientation: v })
            }
          />
        </Show>

        <FieldWrapper label="Project Filename">
          <input
            type="text"
            value={effectiveProjectName()}
            onInput={(e) => setCustomFilename(e.currentTarget.value)}
            class="h-[26px] w-full rounded-[4px] border border-border bg-input px-2 text-xs text-text focus:border-selection focus:outline-none"
          />
        </FieldWrapper>

        {/* Starter Circuit Templates */}
        <div class="flex flex-col gap-2.5 border-t border-border pt-2.5">
          <span class="text-[11px] font-semibold text-text">Starter Templates</span>

          <FieldWrapper label="Microcontroller">
            <RichSelect<McuTemplateId>
              class="w-full"
              value={pcbSettings().mcuTemplate}
              options={ALL_MCU_TEMPLATES.map((id) => ({
                value: id,
                label: MCU_TEMPLATE_CATALOG[id].label,
                description: MCU_TEMPLATE_CATALOG[id].description,
              }))}
              onChange={(mcuTemplate) =>
                editorStore.updatePcbGenSettings({ mcuTemplate }, "Select MCU template")
              }
            />
          </FieldWrapper>

          <FieldWrapper label="USB Interface">
            <RichSelect<UsbTemplateId>
              class="w-full"
              value={pcbSettings().usbTemplate}
              options={ALL_USB_TEMPLATES.map((id) => ({
                value: id,
                label: USB_TEMPLATE_CATALOG[id].label,
                description: USB_TEMPLATE_CATALOG[id].description,
              }))}
              onChange={(usbTemplate) =>
                editorStore.updatePcbGenSettings({ usbTemplate }, "Select USB template")
              }
            />
          </FieldWrapper>

          <FieldWrapper label="Diode Footprint">
            <RichSelect<DiodeFootprintId>
              class="w-full"
              value={pcbSettings().diodeFootprint}
              options={ALL_DIODE_FOOTPRINTS.map((id) => ({
                value: id,
                label: DIODE_FOOTPRINT_CATALOG[id].label,
                description: DIODE_FOOTPRINT_CATALOG[id].description,
                badge: id === "sod-123" ? "Default" : undefined,
              }))}
              onChange={(diodeFootprint) =>
                editorStore.updatePcbGenSettings({ diodeFootprint }, "Select diode footprint")
              }
            />
          </FieldWrapper>
        </div>

        {/* Board Outline & Deduplication */}
        <div class="flex flex-col gap-2 border-t border-border pt-2.5">
          <span class="text-[11px] font-semibold text-text">Board Options</span>
          <Checkbox
            label="Place placeholder Edge.Cuts bounding box"
            checked={pcbSettings().edgeCutsEnabled}
            onChange={(edgeCutsEnabled) =>
              editorStore.updatePcbGenSettings({ edgeCutsEnabled })
            }
          />
          <Show when={pcbSettings().edgeCutsEnabled}>
            <FieldWrapper label="Outline Padding">
              <DecimalInput
                class="w-28"
                value={pcbSettings().edgeCutsPaddingMm}
                min={0}
                suffix="mm"
                onCommit={(edgeCutsPaddingMm) =>
                  editorStore.updatePcbGenSettings({ edgeCutsPaddingMm })
                }
              />
            </FieldWrapper>
          </Show>
          <Checkbox
            label="Deduplicate overlapping identical switches"
            checked={pcbSettings().deduplicateSwitches}
            onChange={(deduplicateSwitches) =>
              editorStore.updatePcbGenSettings({ deduplicateSwitches })
            }
          />
          <Checkbox
            label="Deduplicate overlapping stabilizers"
            checked={pcbSettings().deduplicateStabilizers}
            onChange={(deduplicateStabilizers) =>
              editorStore.updatePcbGenSettings({ deduplicateStabilizers })
            }
          />
          <div class="flex flex-col gap-2 border-t border-border pt-2.5">
            <span class="text-[11px] font-semibold text-text">Notes</span>
            <p class="text-text text-[11px]">This PCB generator generates locked footprints and key bound drawings to prevent accidentally moving them.</p>
            <p class="text-text text-[11px]">If you find the default magenta highlights in the KiCad PCB editor annoying, switch to "Objects" in the right Appearance pane and deselect "Locked Item Shadow".</p>
            <br/>
            <p class="text-text text-[11px]">For rotating switch footprints, it is highly recommended to use Keyboard Planner's built-in "Manufacturing Switch Rotation" option (click a key in this PCB generator screen to show) rather than manually unlocking footprints in KiCad and risking de-sync and misplacement.</p>
            
          </div>
        </div>

        {/* Export Summary & Action */}
        <div class="mt-auto flex flex-col gap-2 border-t border-border pt-3">
          <div class="grid grid-cols-3 gap-1 rounded-[5px] border border-border bg-panel-elevated p-2 text-center">
            <div>
              <div class="font-mono text-xs font-semibold text-text">{plan().switches.length}</div>
              <div class="text-[10px] text-text-muted">Switches</div>
            </div>
            <div>
              <div class="font-mono text-xs font-semibold text-text">{plan().diodes.length}</div>
              <div class="text-[10px] text-text-muted">Diodes</div>
            </div>
            <div>
              <div class="font-mono text-xs font-semibold text-text">
                {plan().stabilizers.length}
              </div>
              <div class="text-[10px] text-text-muted">Stabilizers</div>
            </div>
          </div>

          <Show when={blockingErrors().length > 0}>
            <div class="flex flex-col gap-1.5 rounded-[5px] border border-red-500/40 bg-red-950/30 p-2 text-[11px] text-red-400">
              <div class="flex items-center gap-1.5 font-semibold">
                <PhIcon name="warning" size={14} />
                Cannot export yet ({blockingErrors().length} error
                {blockingErrors().length === 1 ? "" : "s"})
              </div>
              <p class="text-[10px] leading-snug text-red-300">
                {blockingErrors()[0]!.message}
              </p>
              <Button
                class="mt-0.5 w-full justify-center"
                onClick={() => editorStore.setActiveGlobalTab("wiring")}
              >
                <PhIcon name="circuitry" size={14} />
                Fix in Matrix Wiring
              </Button>
            </div>
          </Show>

          <Show when={exportError()}>
            {(err) => (
              <div class="rounded-[5px] border border-red-500/40 bg-red-950/30 p-2 text-[11px] text-red-300">
                {err()}
              </div>
            )}
          </Show>

          <Button
            variant="primary"
            class="w-full justify-center"
            disabled={
              exporting() || plan().hasBlockingErrors || plan().includedKeyCount === 0
            }
            onClick={handleExportZip}
          >
            <PhIcon name="download-simple" size={14} />
            {exporting() ? "Generating KiCad 10 ZIP..." : "Export KiCad 10 Project (.zip)"}
          </Button>
          <p class="text-[10px] leading-snug text-text-muted">
            Includes initialized Git repo, initial commit, and pre-populated{" "}
            <code class="font-mono">MX_V2i.pretty</code> submodule.
          </p>
        </div>
      </aside>

      {/* Right Main Area: Sub-Tab Bar + Active Canvas */}
      <div class="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Sub-tab header */}
        <div class="flex h-10 shrink-0 items-center justify-between border-b border-border bg-panel px-3">
          <div class="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveSubTab("board")}
              class={`h-7 rounded-[4px] px-3 text-xs font-medium transition-colors ${
                activeSubTab() === "board"
                  ? "bg-control-active text-control-active-fg"
                  : "text-text-muted hover:bg-panel-hover hover:text-text"
              }`}
            >
              Board Preview
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab("diode")}
              class={`h-7 rounded-[4px] px-3 text-xs font-medium transition-colors ${
                activeSubTab() === "diode"
                  ? "bg-control-active text-control-active-fg"
                  : "text-text-muted hover:bg-panel-hover hover:text-text"
              }`}
            >
              Diode Placement Editor
            </button>
          </div>

          <Show when={activeSubTab() === "board"}>
            <div class="flex items-center gap-2 text-[11px] text-text-muted">
              <span class="inline-flex items-center gap-1">
                <span class="h-2 w-2 rounded-full bg-red-500" /> F.Cu
              </span>
              <span class="inline-flex items-center gap-1">
                <span class="h-2 w-2 rounded-full bg-blue-500" /> B.Cu
              </span>
              <span class="inline-flex items-center gap-1">
                <span class="h-2 w-2 rounded-full bg-yellow-400" /> Edge.Cuts / THT
              </span>
              <Button onClick={fitBoardView}>
                <PhIcon name="cube-focus" size={14} />
                Fit
              </Button>
            </div>
          </Show>
        </div>

        {/* BOARD PREVIEW TAB */}
        <Show when={activeSubTab() === "board"}>
          <div
            ref={boardViewportRef}
            onPointerDown={onBoardPointerDown}
            onPointerMove={onBoardPointerMove}
            onPointerUp={onBoardPointerUp}
            onWheel={onBoardWheel}
            class="relative min-h-0 flex-1 overflow-hidden select-none"
            style={{ cursor: "grab" }}
          >
            <canvas ref={boardCanvasRef} class="block h-full w-full" />

            {/* Bottom-left Diagnostics Pill */}
            <div class="absolute bottom-3 left-3 z-20 max-w-sm">
              <button
                type="button"
                onClick={() => setDiagnosticsExpanded((v) => !v)}
                class={`flex items-center gap-2 rounded-[6px] border px-3 py-1.5 text-xs font-medium shadow-lg ${
                  blockingErrors().length > 0
                    ? "border-red-500/50 bg-red-950/90 text-red-100"
                    : warnings().length > 0
                      ? "border-amber-500/50 bg-amber-950/90 text-amber-100"
                      : "border-emerald-500/40 bg-emerald-950/90 text-emerald-100"
                }`}
              >
                <PhIcon
                  name={plan().diagnostics.length > 0 ? "warning" : "check"}
                  size={14}
                />
                <span>
                  {blockingErrors().length > 0
                    ? `${blockingErrors().length} Blocking Error${blockingErrors().length === 1 ? "" : "s"}`
                    : warnings().length > 0
                      ? `${warnings().length} Notice${warnings().length === 1 ? "" : "s"} (Export Ready)`
                      : `Ready to Export (${plan().diodeDirection.toUpperCase()})`}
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
                <div class="mt-1.5 max-h-56 overflow-y-auto rounded-[6px] border border-border-strong bg-panel-elevated p-2 shadow-2xl">
                  <div class="flex flex-col gap-1.5">
                    <For each={plan().diagnostics}>
                      {(diag) => (
                        <div class="flex items-start gap-2 rounded-[4px] border border-border bg-panel p-1.5 text-[11px] text-text">
                          <span
                            class={`mt-0.5 inline-block h-2 w-2 shrink-0 rounded-full ${
                              diag.severity === "error" ? "bg-red-500" : "bg-amber-400"
                            }`}
                          />
                          <span>{diag.message}</span>
                        </div>
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </div>

            {/* Click-to-edit Key Manufacturing Popover */}
            <Show when={editingKeyData()}>
              {(kd) => (
                <div
                  ref={popoverRef}
                  onPointerDown={(e) => e.stopPropagation()}
                  style={{
                    left: `${editingKey()?.x ?? 16}px`,
                    top: `${editingKey()?.y ?? 16}px`,
                  }}
                  class="absolute z-30 flex w-[272px] flex-col gap-2.5 rounded-[6px] border border-border-strong bg-panel-elevated p-3 shadow-2xl"
                >
                  <div class="flex items-center justify-between border-b border-border pb-1.5">
                    <span class="text-xs font-semibold text-text">Key PCB Options</span>
                    <button
                      type="button"
                      onClick={() => setEditingKey(null)}
                      class="text-text-muted hover:text-text"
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

                  <div class="grid grid-cols-[1fr_88px] gap-2">
                    <FieldWrapper
                      label="PCB Footprint"
                      inherited={kd().attrs.pcbFootprintType.inheritedFrom !== null}
                      canRevert={kd().key.pcbFootprintType !== undefined}
                      onRevert={() =>
                        mutateEditingKey((k) => {
                          delete k.pcbFootprintType;
                        }, "Reset key PCB footprint")
                      }
                    >
                      <RichSelect<PcbSwitchFootprintId>
                        class="w-full"
                        value={kd().attrs.pcbFootprintType.value}
                        inherited={kd().attrs.pcbFootprintType.inheritedFrom !== null}
                        options={kd().pcbFootprints.map((fp) => ({
                          value: fp.id,
                          label: fp.label,
                          description: fp.description,
                          badge:
                            getDefaultPcbSwitchFootprint(kd().attrs.switchType.value) === fp.id
                              ? "Default"
                              : fp.flipToBottom
                                ? "Hotswap"
                                : undefined,
                        }))}
                        onChange={(fpId) =>
                          mutateEditingKey((k) => {
                            k.pcbFootprintType = fpId;
                          }, "Set key PCB footprint")
                        }
                      />
                    </FieldWrapper>

                    <FieldWrapper
                      label="Switch Rotation"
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

                  <div class="grid grid-cols-2 gap-2">
                    <FieldWrapper label="Matrix Row">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={kd().key.matrixRow ?? ""}
                        placeholder="—"
                        onChange={(e) => {
                          const raw = e.currentTarget.value.trim();
                          if (raw === "") {
                            mutateEditingKey((k) => {
                              delete k.matrixRow;
                            }, "Clear key row");
                            return;
                          }
                          const v = Number.parseInt(raw, 10);
                          if (Number.isInteger(v) && v >= 0) {
                            mutateEditingKey((k) => {
                              k.matrixRow = v;
                            }, "Set key row");
                          }
                        }}
                        class="h-[26px] w-full rounded-[4px] border border-border bg-input px-2 text-xs text-text focus:border-selection focus:outline-none"
                      />
                    </FieldWrapper>
                    <FieldWrapper label="Matrix Col">
                      <input
                        type="number"
                        min={0}
                        step={1}
                        value={kd().key.matrixCol ?? ""}
                        placeholder="—"
                        onChange={(e) => {
                          const raw = e.currentTarget.value.trim();
                          if (raw === "") {
                            mutateEditingKey((k) => {
                              delete k.matrixCol;
                            }, "Clear key column");
                            return;
                          }
                          const v = Number.parseInt(raw, 10);
                          if (Number.isInteger(v) && v >= 0) {
                            mutateEditingKey((k) => {
                              k.matrixCol = v;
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
          </div>
        </Show>

        {/* DIODE PLACEMENT EDITOR TAB */}
        <Show when={activeSubTab() === "diode"}>
          <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Top Controls Strip */}
            <div class="flex flex-wrap items-end gap-3 border-b border-border bg-panel-elevated px-3 py-2">
              <FieldWrapper label="Switch Footprint">
                <RichSelect<PcbSwitchFootprintId>
                  class="w-56"
                  value={activeDiodeSwitchFp()}
                  options={diodeSwitchOptions()}
                  onChange={(fp) => setDiodeSwitchFp(fp)}
                />
              </FieldWrapper>

              <FieldWrapper label="Offset X">
                <DecimalInput
                  class="w-24"
                  value={activeDiodeSpec().offsetXMm}
                  suffix="mm"
                  step="0.79375"
                  onStep={(delta) =>
                    updateActiveDiodeSpec(
                      {
                        offsetXMm: toDecimalStr(
                          D(activeDiodeSpec().offsetXMm).plus(D(delta)),
                        ),
                      },
                      "step-diode-x",
                    )
                  }
                  onCommit={(offsetXMm) => updateActiveDiodeSpec({ offsetXMm })}
                />
              </FieldWrapper>

              <FieldWrapper label="Offset Y">
                <DecimalInput
                  class="w-24"
                  value={activeDiodeSpec().offsetYMm}
                  suffix="mm"
                  step="0.79375"
                  onStep={(delta) =>
                    updateActiveDiodeSpec(
                      {
                        offsetYMm: toDecimalStr(
                          D(activeDiodeSpec().offsetYMm).plus(D(delta)),
                        ),
                      },
                      "step-diode-y",
                    )
                  }
                  onCommit={(offsetYMm) => updateActiveDiodeSpec({ offsetYMm })}
                />
              </FieldWrapper>

              <FieldWrapper label="Rotation (CCW)">
                <DecimalInput
                  class="w-24"
                  value={activeDiodeSpec().rotationDeg}
                  suffix="°"
                  step="90"
                  onStep={(delta) =>
                    updateActiveDiodeSpec(
                      {
                        rotationDeg: toDecimalStr(
                          normalizeAngleDeg(D(activeDiodeSpec().rotationDeg).plus(D(delta))),
                        ),
                      },
                      "step-diode-rot",
                    )
                  }
                  onCommit={(val) =>
                    updateActiveDiodeSpec({
                      rotationDeg: toDecimalStr(normalizeAngleDeg(D(val))),
                    })
                  }
                />
              </FieldWrapper>

              <FieldWrapper label="PCB Side">
                <Select<PcbSide>
                  class="w-24"
                  value={activeDiodeSpec().side}
                  options={ALL_PCB_SIDES.map((s) => ({ value: s, label: s }))}
                  onChange={(side) => updateActiveDiodeSpec({ side })}
                />
              </FieldWrapper>

              <FieldWrapper label="Drag Snap">
                <Select<string>
                  class="w-28"
                  value={String(diodeSnapMm())}
                  options={[
                    { value: "0.79375", label: "0.794 mm (1/32″)" },
                    { value: "0.635", label: "0.635 mm (25 mil)" },
                    { value: "0.25", label: "0.25 mm" },
                    { value: "0", label: "Freeform" },
                  ]}
                  onChange={(v) => setDiodeSnapMm(parseFloat(v))}
                />
              </FieldWrapper>

              <div class="flex items-center gap-2 pb-0.5">
                <Button disabled={!isDiodeSpecCustom()} onClick={resetActiveDiodeSpec}>
                  Reset Default
                </Button>
                <Checkbox
                  label="Show all 15 switch types"
                  checked={showAllSwitchFps()}
                  onChange={(v) => setShowAllSwitchFps(v)}
                />
              </div>
            </div>

            {/* Interactive Zoomed Diode Canvas */}
            <div
              ref={diodeViewportRef}
              onPointerDown={onDiodePointerDown}
              onPointerMove={onDiodePointerMove}
              onPointerUp={onDiodePointerUp}
              class="relative min-h-0 flex-1 overflow-hidden select-none"
              style={{ cursor: "move" }}
            >
              <canvas ref={diodeCanvasRef} class="block h-full w-full" />
              <div class="pointer-events-none absolute bottom-3 left-3 rounded-[5px] border border-border bg-panel-elevated/90 px-2.5 py-1 text-[11px] text-text-muted shadow">
                Drag anywhere to reposition{" "}
                <strong class="text-text">
                  {DIODE_FOOTPRINT_CATALOG[pcbSettings().diodeFootprint].label}
                </strong>{" "}
                relative to{" "}
                <strong class="text-text">
                  {getPcbSwitchFootprintDef(activeDiodeSwitchFp()).label}
                </strong>{" "}
                (hold <kbd class="font-mono text-text">Shift</kbd> for freeform). Pad 1 = Cathode
                (K), Pad 2 = Anode (A).
              </div>
            </div>
          </div>
        </Show>
      </div>
    </div>
  );
}
