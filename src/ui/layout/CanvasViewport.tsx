import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { CollisionIssue } from "../../engine/collision";
import { formatDecimalForDisplay } from "../../engine/decimal";
import { hitTestMarquee, hitTestPoint } from "../../engine/hitTest";
import {
  ensureLegendFontLoaded,
  ensureSymbolsFallbackLoaded,
  subscribeFontLoads,
} from "../../fonts/registry";
import { DEFAULT_CANVAS_COLOR } from "../../model/defaults";
import { collectDescendantKeyIds } from "../../model/resolve";
import type { GroupNode, KeyNode, LegendFontId, NodeId, SnapGridMode } from "../../model/schema";
import {
  renderInteractiveCanvas,
  type MarqueeOverlay,
  type MoveModeOverlay,
} from "../../render/canvas2d";
import type { Point2D } from "../../render/types";
import { editorStore } from "../../state/editorStore";
import { computeWheelZoomFactor } from "../../state/zoom";
import { Button } from "../primitives/Button";
import { PhIcon } from "../primitives/PhIcon";

export function CanvasViewport() {
  let containerRef: HTMLDivElement | undefined;
  let canvasRef: HTMLCanvasElement | undefined;

  const [size, setSize] = createSignal({ width: 800, height: 500 });
  const [fontRevision, setFontRevision] = createSignal(0);
  const [spaceDown, setSpaceDown] = createSignal(false);
  const [isPanning, setIsPanning] = createSignal(false);
  const [marquee, setMarquee] = createSignal<MarqueeOverlay | null>(null);
  const [groupTooltip, setGroupTooltip] = createSignal<{ x: number; y: number } | null>(null);
  const [issuesOpen, setIssuesOpen] = createSignal(false);

  // Subscribe to font loads and lazily load fonts referenced by the current scene
  createEffect(
    () => undefined,
    () => {
      void ensureLegendFontLoaded("google-sans-flex");
      void ensureSymbolsFallbackLoaded();
      return subscribeFontLoads(() => setFontRevision((r) => r + 1));
    },
  );

  createEffect(
    () => {
      const fonts = new Set<LegendFontId>();
      for (const k of editorStore.scene().keyList) {
        fonts.add(k.attributes.legendFont.value);
      }
      return Array.from(fonts);
    },
    (fonts) => {
      for (const f of fonts) {
        void ensureLegendFontLoaded(f);
      }
    },
  );

  let panStart: { x: number; y: number } | null = null;
  let marqueeDragStartScreen: { x: number; y: number } | null = null;
  let marqueeStartMm: Point2D | null = null;
  let tooltipTimer: ReturnType<typeof setTimeout> | undefined;

  // Observe container resize
  createEffect(
    () => undefined,
    () => {
      if (!containerRef) return;
      const updateSize = () => {
        if (!containerRef) return;
        setSize({ width: containerRef.clientWidth, height: containerRef.clientHeight });
      };
      updateSize();
      const ro = new ResizeObserver(updateSize);
      ro.observe(containerRef);
      return () => ro.disconnect();
    },
  );

  // Respond to camera fit/reset requests (e.g. after loading a preset, blank layout, or import)
  let lastHandledCameraReqId = 0;
  createEffect(
    () => {
      const req = editorStore.cameraRequest();
      if (!req || req.id === lastHandledCameraReqId) return null;
      if (req.kind === "reset") {
        return { id: req.id, kind: "reset" as const };
      }
      const { width, height } = size();
      const d = editorStore.doc();
      const bounds = editorStore.scene().groups[d.rootGroupId]?.worldAabb ?? null;
      return { id: req.id, kind: "fit" as const, width, height, bounds };
    },
    (action) => {
      if (!action) return;
      lastHandledCameraReqId = action.id;
      if (action.kind === "reset") {
        editorStore.setCamera({ panX: 80, panY: 80, zoom: 3.0 });
      } else {
        editorStore.fitBoundsInViewport(action.bounds, action.width, action.height);
      }
    },
  );

  // Track Spacebar for Space+Drag panning
  createEffect(
    () => undefined,
    () => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (
          e.code === "Space" &&
          editorStore.pendingModal() === null &&
          !isEditableElement(e.target)
        ) {
          e.preventDefault();
          setSpaceDown(true);
        }
      };
      const onKeyUp = (e: KeyboardEvent) => {
        if (e.code === "Space") setSpaceDown(false);
      };
      const onBlur = () => setSpaceDown(false);
      window.addEventListener("keydown", onKeyDown);
      window.addEventListener("keyup", onKeyUp);
      window.addEventListener("blur", onBlur);
      return () => {
        window.removeEventListener("keydown", onKeyDown);
        window.removeEventListener("keyup", onKeyUp);
        window.removeEventListener("blur", onBlur);
      };
    },
  );

  const expandIdsToKeys = (ids: readonly NodeId[]): Set<NodeId> => {
    const d = editorStore.doc();
    const out = new Set<NodeId>();
    for (const id of ids) {
      const n = d.nodes[id];
      if (!n) continue;
      if (n.type === "key") out.add(id);
      else for (const kid of collectDescendantKeyIds(d, id)) out.add(kid);
    }
    return out;
  };

  const selectedKeySet = createMemo(() => expandIdsToKeys(editorStore.selectedIds()));
  const hoveredKeySet = createMemo(() => {
    const h = editorStore.hoveredNodeId();
    return h ? expandIdsToKeys([h]) : new Set<NodeId>();
  });

  const moveOverlay = createMemo<MoveModeOverlay | null>(() => {
    const m = editorStore.moveMode();
    const preview = editorStore.moveModePreview();
    if (!m || !preview) return null;
    return {
      movingKeyIds: expandIdsToKeys(m.selectedIds),
      anchorStartMm: { x: m.anchor.worldMm.x.toNumber(), y: m.anchor.worldMm.y.toNumber() },
      snappedAnchorMm: {
        x: preview.snappedWorldMm.x.toNumber(),
        y: preview.snappedWorldMm.y.toNumber(),
      },
      deltaWorldMm: preview.deltaWorldMm,
      snapKind: preview.kind,
      shiftFreeform: m.shiftFreeform,
      liveClearance: editorStore.moveModeClearance(),
    };
  });

  // Coalesced RAF Canvas 2D rendering
  let rafId = 0;
  createEffect(
    () => ({
      doc: editorStore.doc(),
      scene: editorStore.scene(),
      camera: editorStore.camera(),
      size: size(),
      activeGroupId: editorStore.activeGroupId(),
      activeGroupKeys: editorStore.getActiveGroupDescendantKeySet(),
      selectedKeys: selectedKeySet(),
      hoveredKeys: hoveredKeySet(),
      collisions: editorStore.collisionReport(),
      twoKey: editorStore.twoKeyMeasurement(),
      marquee: marquee(),
      moveOverlay: moveOverlay(),
      fontRev: fontRevision(),
    }),
    (state) => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const canvas = canvasRef;
        if (!canvas) return;
        const { width, height } = state.size;
        if (width <= 0 || height <= 0) return;

        const dpr = window.devicePixelRatio || 1;
        const targetW = Math.round(width * dpr);
        const targetH = Math.round(height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext("2d");
        if (!ctx) return;

        ctx.save();
        ctx.scale(dpr, dpr);
        renderInteractiveCanvas(ctx, {
          doc: state.doc,
          scene: state.scene,
          camera: state.camera,
          viewportWidth: width,
          viewportHeight: height,
          activeGroupId: state.activeGroupId,
          activeGroupKeyIds: state.activeGroupKeys,
          selectedKeyIds: state.selectedKeys,
          hoveredKeyIds: state.hoveredKeys,
          collisionReport: state.collisions,
          twoKeyMeasurement: state.twoKey,
          marquee: state.marquee,
          moveOverlay: state.moveOverlay,
        });
        ctx.restore();
      });
      return () => cancelAnimationFrame(rafId);
    },
  );

  const getLocalScreenPt = (e: MouseEvent | PointerEvent | WheelEvent): Point2D => {
    const rect = canvasRef!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const clearGroupTooltip = () => {
    if (tooltipTimer !== undefined) {
      clearTimeout(tooltipTimer);
      tooltipTimer = undefined;
    }
    setGroupTooltip(null);
  };

  // Attach explicit non-passive wheel listener for cross-platform delta-normalized zoom
  createEffect(
    () => undefined,
    () => {
      const canvas = canvasRef;
      if (!canvas) return;
      const onWheel = (e: WheelEvent) => {
        e.preventDefault();
        const factor = computeWheelZoomFactor(
          {
            deltaY: e.deltaY,
            deltaMode: e.deltaMode,
            ctrlKey: e.ctrlKey,
            viewportHeight: size().height,
          },
          editorStore.preferences().zoomSensitivity,
        );
        if (factor === 1) return;
        const pt = getLocalScreenPt(e);
        editorStore.zoomAtScreenPoint(pt.x, pt.y, factor);
      };
      canvas.addEventListener("wheel", onWheel, { passive: false });
      return () => canvas.removeEventListener("wheel", onWheel);
    },
  );

  const handlePointerDown = (e: PointerEvent) => {
    if (!canvasRef) return;
    clearGroupTooltip();
    canvasRef.setPointerCapture(e.pointerId);

    // Middle mouse or Space+Left -> Pan (allowed even during Move mode!)
    if (e.button === 1 || (e.button === 0 && spaceDown())) {
      e.preventDefault();
      setIsPanning(true);
      panStart = { x: e.clientX, y: e.clientY };
      return;
    }

    // Move Mode active: left-click commits, right-click cancels
    if (editorStore.moveMode() !== null) {
      e.preventDefault();
      if (e.button === 0) {
        const pt = getLocalScreenPt(e);
        editorStore.updateMoveCursor(editorStore.screenToWorldMm(pt.x, pt.y), e.shiftKey);
        editorStore.commitMoveMode();
      } else if (e.button === 2) {
        editorStore.cancelMoveMode();
      }
      return;
    }

    if (e.button !== 0) return;

    // Outside Move mode, direct click-drag moves are disabled — drag always does marquee selection
    const pt = getLocalScreenPt(e);
    marqueeDragStartScreen = pt;
    marqueeStartMm = editorStore.screenToWorldMm(pt.x, pt.y);
  };

  const handlePointerMove = (e: PointerEvent) => {
    if (!canvasRef) return;

    if (isPanning() && panStart) {
      editorStore.panBy(e.clientX - panStart.x, e.clientY - panStart.y);
      panStart = { x: e.clientX, y: e.clientY };
      return;
    }

    const pt = getLocalScreenPt(e);
    const worldPt = editorStore.screenToWorldMm(pt.x, pt.y);
    editorStore.setLastCursorWorldMm(worldPt);

    if (editorStore.moveMode() !== null) {
      editorStore.updateMoveCursor(worldPt, e.shiftKey);
      return;
    }

    if (marqueeDragStartScreen && marqueeStartMm) {
      const distPx = Math.hypot(
        pt.x - marqueeDragStartScreen.x,
        pt.y - marqueeDragStartScreen.y,
      );
      if (distPx > 4) {
        setMarquee({
          startMm: marqueeStartMm,
          endMm: worldPt,
          mode: worldPt.x >= marqueeStartMm.x ? "enclosed" : "crossing",
        });
      }
      return;
    }

    // Hover hit test
    const hitId = hitTestPoint(
      editorStore.doc(),
      editorStore.scene(),
      editorStore.activeGroupId(),
      worldPt,
    );
    if (hitId !== editorStore.hoveredNodeId()) {
      editorStore.setHoveredNodeId(hitId);
      clearGroupTooltip();
      if (hitId) {
        const hitNode = editorStore.doc().nodes[hitId];
        if (hitNode?.type === "group") {
          tooltipTimer = setTimeout(() => {
            setGroupTooltip({ x: pt.x + 12, y: pt.y + 16 });
          }, 550);
        }
      }
    }
  };

  const handlePointerUp = (e: PointerEvent) => {
    if (canvasRef?.hasPointerCapture(e.pointerId)) {
      canvasRef.releasePointerCapture(e.pointerId);
    }

    if (isPanning()) {
      setIsPanning(false);
      panStart = null;
      return;
    }

    const activeMarquee = marquee();
    if (activeMarquee) {
      const res = hitTestMarquee(
        editorStore.doc(),
        editorStore.scene(),
        editorStore.activeGroupId(),
        activeMarquee.startMm,
        activeMarquee.endMm,
      );
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        editorStore.selectNodes([...editorStore.selectedIds(), ...res.selectedIds]);
      } else {
        editorStore.selectNodes(res.selectedIds);
      }
      setMarquee(null);
      marqueeDragStartScreen = null;
      marqueeStartMm = null;
      return;
    }

    if (marqueeDragStartScreen && marqueeStartMm) {
      const hitId = hitTestPoint(
        editorStore.doc(),
        editorStore.scene(),
        editorStore.activeGroupId(),
        marqueeStartMm,
      );
      if (hitId) {
        if (e.shiftKey || e.metaKey || e.ctrlKey) {
          editorStore.toggleSelectNode(hitId);
        } else {
          editorStore.selectNodes([hitId]);
        }
      } else if (!e.shiftKey && !e.metaKey && !e.ctrlKey) {
        editorStore.selectNodes([]);
      }
    }

    marqueeDragStartScreen = null;
    marqueeStartMm = null;
  };

  const handleDoubleClick = (e: MouseEvent) => {
    const pt = getLocalScreenPt(e);
    const worldPt = editorStore.screenToWorldMm(pt.x, pt.y);
    const hitId = hitTestPoint(
      editorStore.doc(),
      editorStore.scene(),
      editorStore.activeGroupId(),
      worldPt,
    );
    if (!hitId) return;
    const node = editorStore.doc().nodes[hitId];
    if (node?.type === "group") {
      clearGroupTooltip();
      editorStore.enterGroup(hitId);
    }
  };

  // Screen position for the active isolation group's floating corner label
  const isolationLabelPos = createMemo(() => {
    const activeId = editorStore.activeGroupId();
    if (activeId === editorStore.doc().rootGroupId) return null;
    const gBounds = editorStore.scene().groups[activeId];
    const groupNode = editorStore.doc().nodes[activeId] as GroupNode | undefined;
    if (!groupNode) return null;
    const cam = editorStore.camera();
    const aabb = gBounds?.worldAabb;
    const x = aabb ? (aabb.minX - 3.5) * cam.zoom + cam.panX : 24;
    const y = aabb ? (aabb.minY - 3.5) * cam.zoom + cam.panY - 28 : 48;
    return {
      name: groupNode.name,
      x: Math.max(12, Math.min(size().width - 220, x)),
      y: Math.max(44, Math.min(size().height - 40, y)),
    };
  });

  const zoomPercent = () => Math.round((editorStore.camera().zoom / 3.0) * 100);

  const getKeyDisplayName = (keyId: NodeId): string => {
    const n = editorStore.doc().nodes[keyId];
    if (!n || n.type !== "key") return keyId;
    const key = n as KeyNode;
    const legend = Object.values(key.legends).find((l) => l && l.text.trim() !== "")?.text;
    const dims = `${formatDecimalForDisplay(key.width, 2)}×${formatDecimalForDisplay(key.height, 2)}U`;
    return legend ? `"${legend}" (${dims})` : `Key ${dims} @ (${formatDecimalForDisplay(key.x, 2)}, ${formatDecimalForDisplay(key.y, 2)})`;
  };

  const jumpToIssue = (issue: CollisionIssue) => {
    const mid: Point2D = {
      x: (issue.witnessA.x + issue.witnessB.x) / 2,
      y: (issue.witnessA.y + issue.witnessB.y) / 2,
    };
    editorStore.focusWorldPoint(mid, size().width, size().height, 4.5);

    const d = editorStore.doc();
    const nodeA = d.nodes[issue.keyA];
    const nodeB = d.nodes[issue.keyB];
    if (nodeA && nodeB && nodeA.parentId === nodeB.parentId && nodeA.parentId) {
      editorStore.navigateIsolationTo(nodeA.parentId);
    } else {
      editorStore.navigateIsolationTo(d.rootGroupId);
    }
    editorStore.selectNodes([issue.keyA, issue.keyB]);
  };

  const hasOverlapIssues = () =>
    editorStore.collisionReport().issues.some((i) => i.kind === "overlap");

  return (
    <div
      ref={containerRef}
      style={{ background: editorStore.doc().canvasColor ?? DEFAULT_CANVAS_COLOR }}
      class={`relative flex-1 overflow-hidden select-none ${
        isPanning()
          ? "cursor-grabbing"
          : spaceDown()
            ? "cursor-grab"
            : editorStore.moveMode() !== null
              ? "cursor-crosshair"
              : "cursor-default"
      }`}
    >
      <canvas
        ref={canvasRef}
        class="block h-full w-full"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onContextMenu={(e) => {
          if (editorStore.moveMode() !== null) e.preventDefault();
        }}
        onPointerLeave={() => {
          editorStore.setHoveredNodeId(null);
          clearGroupTooltip();
        }}
        onDblClick={handleDoubleClick}
      />

      {/* Isolation Breadcrumb Trail */}
      <Show when={editorStore.isolationPath().length > 1}>
        <div class="absolute left-3 top-3 z-20 flex items-center gap-1 rounded-md border border-border-strong bg-panel/95 px-2.5 py-1 text-xs shadow-lg backdrop-blur">
          <For each={editorStore.isolationPath()}>
            {(gid, idx) => {
              const name = () => {
                const n = editorStore.doc().nodes[gid];
                return n?.type === "group" ? n.name : gid;
              };
              const isLast = () => idx() === editorStore.isolationPath().length - 1;
              return (
                <>
                  <Show when={idx() > 0}>
                    <span class="text-text-muted">/</span>
                  </Show>
                  <button
                    type="button"
                    disabled={isLast()}
                    onClick={() => editorStore.navigateIsolationTo(gid)}
                    class={`rounded px-1 py-0.5 ${isLast() ? "font-semibold text-accent" : "text-text-muted hover:bg-panel-hover hover:text-text"}`}
                  >
                    {name()}
                  </button>
                </>
              );
            }}
          </For>
          <Button
            size="xs"
            class="ml-2"
            onClick={() => editorStore.leaveGroup()}
            title="Leave active group (Esc)"
          >
            Leave Group
          </Button>
        </div>
      </Show>

      {/* Floating Corner Group Pill + Leave Group button on dotted bounding box */}
      <Show when={isolationLabelPos()}>
        {(pos) => (
          <div
            style={{ left: `${pos().x}px`, top: `${pos().y}px` }}
            class="absolute z-10 flex items-center gap-1.5 rounded border border-accent/60 bg-panel/95 px-2 py-0.5 text-[11px] shadow"
          >
            <span class="font-medium text-accent">{pos().name}</span>
            <button
              type="button"
              onClick={() => editorStore.leaveGroup()}
              class="rounded bg-panel-hover px-1.5 py-px text-[10px] text-text hover:bg-selection/25"
            >
              Leave
            </button>
          </div>
        )}
      </Show>

      {/* Top-Right Collision / Clearance Status Dialog & Expandable Issue List */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        class="absolute right-3 top-3 z-20 flex flex-col items-end gap-1.5"
      >
        <Show when={editorStore.preferences().collisionMode !== "none"}>
          {(() => {
            const report = () => editorStore.collisionReport();
            const count = () => report().issues.length;
            const isClean = () => count() === 0;
            const isOverlap = () => hasOverlapIssues();

            return (
              <div class="flex flex-col items-end">
                <div
                  class={`flex items-center gap-2 rounded-[6px] border bg-panel-elevated/95 px-2.5 py-1 text-xs shadow-lg backdrop-blur ${
                    isClean()
                      ? "border-ok/50 text-ok"
                      : isOverlap()
                        ? "border-collision/60 text-collision"
                        : "border-warning/60 text-warning"
                  }`}
                >
                  <Show
                    when={!isClean()}
                    fallback={
                      <span class="flex items-center gap-1.5 font-medium">
                        <PhIcon name="check" size={13} />
                        <span>
                          {editorStore.preferences().collisionMode === "unit"
                            ? "No unit overlaps"
                            : `Clearance OK (≥ ${formatDecimalForDisplay(editorStore.preferences().keycapMinClearanceMm, 2)} mm)`}
                        </span>
                      </span>
                    }
                  >
                    <button
                      type="button"
                      onClick={() => setIssuesOpen((o) => !o)}
                      class="flex items-center gap-2 text-left"
                      title="Click to inspect collision / clearance issues"
                    >
                      <PhIcon name="warning" size={13} />
                      <span class="font-semibold">{count()}</span>
                      <span class="text-text-muted">
                        {editorStore.preferences().collisionMode === "unit"
                          ? `unit overlap${count() === 1 ? "" : "s"}`
                          : `clearance / overlap issue${count() === 1 ? "" : "s"}`}
                      </span>
                      <PhIcon
                        name="caret-down"
                        size={12}
                        class={`text-text-muted transition-transform ${issuesOpen() ? "rotate-180" : ""}`}
                      />
                    </button>
                  </Show>
                </div>

                <Show when={!isClean() && issuesOpen()}>
                  <div class="mt-1.5 w-84 overflow-hidden rounded-md border border-border-strong bg-panel-elevated/98 shadow-2xl backdrop-blur">
                    <div class="flex items-center justify-between border-b border-border px-3 py-1.5 text-[11px] text-text-muted">
                      <span class="font-semibold text-text">Detected Issues</span>
                      <span>Click an entry to jump</span>
                    </div>
                    <div class="max-h-64 divide-y divide-border/60 overflow-y-auto">
                      <For each={report().issues}>
                        {(issue) => (
                          <button
                            type="button"
                            onClick={() => jumpToIssue(issue)}
                            class="flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-panel-hover"
                          >
                            <div class="flex items-center gap-1.5 text-xs">
                              <span
                                class={`inline-block h-2 w-2 shrink-0 rounded-full ${
                                  issue.kind === "overlap" ? "bg-collision" : "bg-warning"
                                }`}
                              />
                              <span class="truncate font-medium text-text">
                                {getKeyDisplayName(issue.keyA)} ↔ {getKeyDisplayName(issue.keyB)}
                              </span>
                            </div>
                            <span
                              class={`pl-3.5 font-mono text-[11px] ${
                                issue.kind === "overlap" ? "text-collision" : "text-warning"
                              }`}
                            >
                              {issue.kind === "overlap"
                                ? `Overlap: ${Math.abs(issue.distanceMm).toFixed(2)} mm`
                                : `Distance ${issue.distanceMm.toFixed(2)} mm < ${report().minClearanceMm.toFixed(2)} mm clearance`}
                            </span>
                          </button>
                        )}
                      </For>
                    </div>
                  </div>
                </Show>
              </div>
            );
          })()}
        </Show>

        <Show when={editorStore.twoKeyMeasurement()}>
          {(m) => (
            <div class="pointer-events-none rounded-md border border-selection/60 bg-panel/95 px-2.5 py-1 font-mono text-xs text-text shadow-lg">
              {m().distanceMm < -1e-4 ? (
                <span class="text-collision">
                  Overlap ({m().mode}): {Math.abs(m().distanceMm).toFixed(3)} mm
                </span>
              ) : (
                <span class="text-accent">
                  Clearance ({m().mode}): {m().distanceMm.toFixed(3)} mm
                </span>
              )}
            </div>
          )}
        </Show>
      </div>

      {/* Hover Tooltip for Groups */}
      <Show when={groupTooltip()}>
        {(pos) => (
          <div
            style={{ left: `${pos().x}px`, top: `${pos().y}px` }}
            class="pointer-events-none absolute z-30 max-w-64 rounded-md border border-border-strong bg-panel-elevated px-2.5 py-1.5 text-[11px] text-text shadow-xl"
          >
            Currently selecting the whole group; double-click or press Enter to enter group
          </div>
        )}
      </Show>

      {/* Live Move Mode (M) HUD Bar */}
      <Show when={editorStore.moveMode() !== null && editorStore.moveModePreview()}>
        {(preview) => {
          const snap = () => editorStore.preferences().snap;
          const setGrid = (mode: SnapGridMode) =>
            editorStore.updateSnapSettings({ gridMode: mode });
          return (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              class="absolute bottom-3 left-3 z-20 flex flex-wrap items-center gap-2 rounded-md border border-selection/70 bg-panel/95 px-3 py-1.5 text-xs shadow-xl backdrop-blur"
            >
              <span class="font-semibold text-accent">Move Mode</span>
              <span class="font-mono text-[11px] text-text">
                Δ {formatDecimalForDisplay(preview().deltaActiveU.dx, 3)}U,{" "}
                {formatDecimalForDisplay(preview().deltaActiveU.dy, 3)}U
              </span>
              <Show when={editorStore.moveModeClearance()}>
                {(lc) => (
                  <span
                    class={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-medium ${
                      lc().severity === "overlap"
                        ? "border-collision/60 bg-collision/15 text-collision"
                        : lc().severity === "clearance"
                          ? "border-warning/60 bg-warning/15 text-warning"
                          : "border-accent/60 bg-accent/15 text-accent"
                    }`}
                  >
                    {lc().severity === "overlap"
                      ? `${lc().mode === "unit" ? "Unit overlap" : "Overlap"}: ${Math.abs(lc().distanceMm).toFixed(2)} mm`
                      : `Min gap: ${lc().distanceMm.toFixed(2)} mm`}
                  </span>
                )}
              </Show>
              <div class="h-3.5 w-px bg-border" />
              <div class="flex items-center gap-1">
                {(
                  [
                    ["group", "Group Grid"],
                    ["global", "Global Grid"],
                    ["none", "No Grid"],
                  ] as const
                ).map(([mode, label]) => (
                  <Button
                    size="xs"
                    canvasAccent
                    active={snap().gridMode === mode}
                    onClick={() => setGrid(mode)}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <div class="flex items-center gap-1">
                <Button
                  size="xs"
                  canvasAccent
                  active={snap().keyCorners}
                  onClick={() =>
                    editorStore.updateSnapSettings({ keyCorners: !snap().keyCorners })
                  }
                >
                  Corners
                </Button>
                <Button
                  size="xs"
                  canvasAccent
                  active={snap().keyEdges}
                  onClick={() =>
                    editorStore.updateSnapSettings({ keyEdges: !snap().keyEdges })
                  }
                >
                  Edges
                </Button>
                <Button
                  size="xs"
                  canvasAccent
                  active={snap().keyCenters}
                  onClick={() =>
                    editorStore.updateSnapSettings({ keyCenters: !snap().keyCenters })
                  }
                >
                  Centers
                </Button>
              </div>
              <span class="text-[10px] text-text-muted">
                Click/Enter = Place • Shift = Free • Esc = Cancel
              </span>
            </div>
          );
        }}
      </Show>

      {/* Bottom-Right Zoom & Navigation HUD */}
      <div class="absolute bottom-3 right-3 z-20 flex items-center gap-1 rounded-md border border-border bg-panel/95 p-1 shadow-lg backdrop-blur">
        <Button
          size="xs"
          variant="ghost"
          onClick={() =>
            editorStore.zoomAtScreenPoint(size().width / 2, size().height / 2, 1 / 1.2)
          }
          title="Zoom out"
        >
          −
        </Button>
        <span class="min-w-11 text-center font-mono text-[11px] text-text-muted">
          {zoomPercent()}%
        </span>
        <Button
          size="xs"
          variant="ghost"
          onClick={() =>
            editorStore.zoomAtScreenPoint(size().width / 2, size().height / 2, 1.2)
          }
          title="Zoom in"
        >
          +
        </Button>
        <div class="mx-0.5 h-3.5 w-px bg-border" />
        <Button
          size="xs"
          variant="ghost"
          onClick={() => editorStore.zoomToFit(size().width, size().height)}
          title="Zoom to fit whole keyboard"
        >
          Fit
        </Button>
        <Button
          size="xs"
          variant="ghost"
          disabled={editorStore.selectedIds().length === 0}
          onClick={() => editorStore.zoomToSelection(size().width, size().height)}
          title="Zoom to selected items"
        >
          Selection
        </Button>
      </div>
    </div>
  );
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}
