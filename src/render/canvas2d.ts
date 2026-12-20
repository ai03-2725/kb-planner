import type { CollisionReport, MoveClearanceInfo } from "../engine/collision";
import type { ResolvedScene } from "../engine/geometry";
import type { MarqueeMode } from "../engine/hitTest";
import type { SnapHitKind } from "../engine/snapping";
import { getLegendFontCss, getLegendFontWeight } from "../fonts/fontStacks";
import { DEFAULT_CANVAS_COLOR } from "../model/defaults";
import {
  ALL_LEGEND_POSITIONS,
  type KeyboardDocument,
  type NodeId,
} from "../model/schema";
import type { CameraState } from "../state/editorStore";
import { computeLegendPlacement } from "./exportCommon";
import { computeWrappedLineYs, wrapLegendText } from "./legendWrap";
import type { ContourPath, Point2D, ResolvedKeyGeometry } from "./types";

export interface MarqueeOverlay {
  startMm: Point2D;
  endMm: Point2D;
  mode: MarqueeMode;
}

export interface TwoKeyMeasurementOverlay {
  keyA: NodeId;
  keyB: NodeId;
  mode: "unit" | "keycap";
  distanceMm: number;
  witnessA: Point2D;
  witnessB: Point2D;
}

export interface MoveModeOverlay {
  movingKeyIds: Set<NodeId>;
  anchorStartMm: Point2D;
  snappedAnchorMm: Point2D;
  deltaWorldMm: Point2D;
  snapKind: SnapHitKind;
  shiftFreeform: boolean;
  liveClearance: MoveClearanceInfo | null;
}

export interface CanvasRenderOptions {
  doc: KeyboardDocument;
  scene: ResolvedScene;
  camera: CameraState;
  viewportWidth: number;
  viewportHeight: number;
  activeGroupId: NodeId;
  activeGroupKeyIds: Set<NodeId>;
  selectedKeyIds: Set<NodeId>;
  hoveredKeyIds: Set<NodeId>;
  collisionReport: CollisionReport;
  twoKeyMeasurement: TwoKeyMeasurementOverlay | null;
  marquee: MarqueeOverlay | null;
  moveOverlay?: MoveModeOverlay | null;
  showGrid?: boolean;
  showUnitBounds?: boolean;
}

export interface KeyDrawStyle {
  showUnitBounds: boolean;
  isSelected: boolean;
  isHovered: boolean;
  dimmed: boolean;
  wireframe?: boolean;
  showStemCrosshair?: boolean;
}

const SELECTION_CYAN = "#06b6d4";
const SELECTION_FILL = "rgba(6, 182, 212, 0.14)";
const HOVER_STROKE = "rgba(56, 189, 248, 0.6)";
const COLLISION_RED = "#ef4444";
const COLLISION_RED_FILL = "rgba(239, 68, 68, 0.34)";
const CLEARANCE_ORANGE = "#f97316";
const CLEARANCE_ORANGE_FILL = "rgba(249, 115, 22, 0.28)";

function parseHexColor(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    const r = parseInt(clean[0]! + clean[0]!, 16);
    const g = parseInt(clean[1]! + clean[1]!, 16);
    const b = parseInt(clean[2]! + clean[2]!, 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [226, 230, 236];
}

function adjustHexBrightness(hex: string, factor: number): string {
  const [r, g, b] = parseHexColor(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clamp(r * factor)}, ${clamp(g * factor)}, ${clamp(b * factor)})`;
}

function isLightColor(hex: string): boolean {
  const [r, g, b] = parseHexColor(hex);
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  return lum > 140;
}

export function traceContour(ctx: CanvasRenderingContext2D, contour: ContourPath): void {
  const segs = contour.segments;
  if (segs.length === 0) return;
  ctx.moveTo(segs[0]!.from.x, segs[0]!.from.y);
  for (const seg of segs) {
    if (seg.type === "line") {
      ctx.lineTo(seg.to.x, seg.to.y);
    } else {
      ctx.arc(
        seg.center.x,
        seg.center.y,
        seg.radius,
        seg.startAngle,
        seg.endAngle,
        seg.anticlockwise,
      );
    }
  }
  ctx.closePath();
}

export function traceContours(ctx: CanvasRenderingContext2D, contours: readonly ContourPath[]): void {
  ctx.beginPath();
  for (const c of contours) {
    traceContour(ctx, c);
  }
}

function drawActiveGroupGrid(
  ctx: CanvasRenderingContext2D,
  scene: ResolvedScene,
  activeGroupId: NodeId,
  camera: CameraState,
  viewportWidth: number,
  viewportHeight: number,
  isLightBg: boolean,
): void {
  const gBounds = scene.groups[activeGroupId];
  if (!gBounds) return;

  const { worldMatrix: m, pitchXMm, pitchYMm } = gBounds;
  if (pitchXMm <= 0 || pitchYMm <= 0) return;

  // Compute visible world corners and transform into active group's local mm
  const screenCorners: Point2D[] = [
    { x: 0, y: 0 },
    { x: viewportWidth, y: 0 },
    { x: viewportWidth, y: viewportHeight },
    { x: 0, y: viewportHeight },
  ];

  let minLx = Infinity;
  let maxLx = -Infinity;
  let minLy = Infinity;
  let maxLy = -Infinity;

  for (const sc of screenCorners) {
    const wx = (sc.x - camera.panX) / camera.zoom;
    const wy = (sc.y - camera.panY) / camera.zoom;
    // Inverse rigid transform: R^T * (w - t)
    const dx = wx - m.tx;
    const dy = wy - m.ty;
    const lx = m.cos * dx + m.sin * dy;
    const ly = -m.sin * dx + m.cos * dy;
    if (lx < minLx) minLx = lx;
    if (lx > maxLx) maxLx = lx;
    if (ly < minLy) minLy = ly;
    if (ly > maxLy) maxLy = ly;
  }

  const startIx = Math.floor(minLx / pitchXMm) - 1;
  const endIx = Math.ceil(maxLx / pitchXMm) + 1;
  const startIy = Math.floor(minLy / pitchYMm) - 1;
  const endIy = Math.ceil(maxLy / pitchYMm) + 1;

  // Guard against excessive grid lines when zoomed very far out
  const maxLines = 180;
  const stepX = Math.max(1, Math.ceil((endIx - startIx) / maxLines));
  const stepY = Math.max(1, Math.ceil((endIy - startIy) / maxLines));

  ctx.save();
  ctx.transform(m.cos, m.sin, -m.sin, m.cos, m.tx, m.ty);

  const pxLine = 1 / camera.zoom;

  // Minor 0.25U grid when zoomed in comfortably
  if (camera.zoom * Math.min(pitchXMm, pitchYMm) >= 40 && stepX === 1 && stepY === 1) {
    ctx.beginPath();
    ctx.strokeStyle = isLightBg ? "rgba(0, 0, 0, 0.055)" : "rgba(255, 255, 255, 0.045)";
    ctx.lineWidth = pxLine;
    for (let ix = startIx * 4; ix <= endIx * 4; ix += 1) {
      if (ix % 4 === 0) continue;
      const x = (ix / 4) * pitchXMm;
      ctx.moveTo(x, startIy * pitchYMm);
      ctx.lineTo(x, endIy * pitchYMm);
    }
    for (let iy = startIy * 4; iy <= endIy * 4; iy += 1) {
      if (iy % 4 === 0) continue;
      const y = (iy / 4) * pitchYMm;
      ctx.moveTo(startIx * pitchXMm, y);
      ctx.lineTo(endIx * pitchXMm, y);
    }
    ctx.stroke();
  }

  // Major 1U grid
  ctx.beginPath();
  ctx.strokeStyle = isLightBg ? "rgba(0, 0, 0, 0.14)" : "rgba(255, 255, 255, 0.11)";
  ctx.lineWidth = pxLine;
  for (let ix = startIx; ix <= endIx; ix += stepX) {
    const x = ix * pitchXMm;
    ctx.moveTo(x, startIy * pitchYMm);
    ctx.lineTo(x, endIy * pitchYMm);
  }
  for (let iy = startIy; iy <= endIy; iy += stepY) {
    const y = iy * pitchYMm;
    ctx.moveTo(startIx * pitchXMm, y);
    ctx.lineTo(endIx * pitchXMm, y);
  }
  ctx.stroke();

  // Subtle origin crosshair for the active group (0, 0)
  ctx.beginPath();
  ctx.strokeStyle = isLightBg ? "rgba(2, 132, 199, 0.55)" : "rgba(56, 189, 248, 0.45)";
  ctx.lineWidth = pxLine * 1.5;
  ctx.moveTo(-4, 0);
  ctx.lineTo(4, 0);
  ctx.moveTo(0, -4);
  ctx.lineTo(0, 4);
  ctx.stroke();

  ctx.restore();
}

export function drawSingleKey(
  ctx: CanvasRenderingContext2D,
  keyGeom: ResolvedKeyGeometry,
  zoomPxPerMm: number,
  style: KeyDrawStyle,
): void {
  const attrs = keyGeom.attributes;
  const pxLine = 1 / Math.max(0.1, zoomPxPerMm);
  const baseAlpha = attrs.effectiveOpacity.toNumber() * (style.dimmed ? 0.26 : 1);

  ctx.save();
  ctx.globalAlpha = baseAlpha;

  if (style.wireframe) {
    // Wireframe / ink-saving mode (used in 1:1 print previews)
    traceContours(ctx, keyGeom.unitContours);
    ctx.strokeStyle = "rgba(100, 116, 139, 0.5)";
    ctx.lineWidth = pxLine * 0.75;
    ctx.stroke();

    traceContours(ctx, keyGeom.keycapContours);
    ctx.strokeStyle = "#111827";
    ctx.lineWidth = pxLine * 1.25;
    ctx.stroke();

    traceContours(ctx, keyGeom.keytopContours);
    ctx.strokeStyle = "rgba(17, 24, 39, 0.45)";
    ctx.lineWidth = pxLine * 0.8;
    ctx.stroke();

    if (style.showStemCrosshair) {
      const c = keyGeom.stemCenterMm;
      ctx.beginPath();
      ctx.strokeStyle = "#111827";
      ctx.lineWidth = pxLine;
      ctx.moveTo(c.x - 1.5, c.y);
      ctx.lineTo(c.x + 1.5, c.y);
      ctx.moveTo(c.x, c.y - 1.5);
      ctx.lineTo(c.x, c.y + 1.5);
      ctx.stroke();
    }

    ctx.restore();
    return;
  }

  const keycapColor = attrs.keycapColor.value;
  const skirtColor = adjustHexBrightness(keycapColor, 0.82);
  const skirtStroke = adjustHexBrightness(keycapColor, 0.52);
  const keytopStroke = adjustHexBrightness(keycapColor, 0.72);
  const lightCap = isLightColor(keycapColor);

  // 1. Keycap outer skirt
  traceContours(ctx, keyGeom.keycapContours);
  ctx.fillStyle = skirtColor;
  ctx.fill();
  ctx.strokeStyle = skirtStroke;
  ctx.lineWidth = Math.max(0.18, pxLine);
  ctx.stroke();

  // 2. Raised keytop surface + surface-only shading (flat / spherical / cylindrical)
  traceContours(ctx, keyGeom.keytopContours);
  ctx.fillStyle = keycapColor;
  ctx.fill();

  const shading = attrs.keytop.shading.value;
  const m = keyGeom.worldMatrix;
  const kt = keyGeom.keytopLocalBoundsMm;

  if (shading !== "flat") {
    ctx.save();
    traceContours(ctx, keyGeom.keytopContours);
    ctx.clip();
    ctx.transform(m.cos, m.sin, -m.sin, m.cos, m.tx, m.ty);

    const ktCx = (kt.minX + kt.maxX) / 2;
    const ktCy = (kt.minY + kt.maxY) / 2;
    const ktW = Math.max(1, kt.maxX - kt.minX);
    const ktH = Math.max(1, kt.maxY - kt.minY);

    if (shading === "spherical") {
      const rOuter = Math.hypot(ktW, ktH) * 0.55;
      const grad = ctx.createRadialGradient(ktCx, ktCy, 0, ktCx, ktCy, rOuter);
      grad.addColorStop(0, lightCap ? "rgba(0,0,0,0.13)" : "rgba(0,0,0,0.34)");
      grad.addColorStop(0.65, "rgba(0,0,0,0.03)");
      grad.addColorStop(1, lightCap ? "rgba(255,255,255,0.22)" : "rgba(255,255,255,0.10)");
      ctx.fillStyle = grad;
      ctx.fillRect(kt.minX - 1, kt.minY - 1, ktW + 2, ktH + 2);
    } else if (shading === "cylindrical") {
      const grad = ctx.createLinearGradient(kt.minX, ktCy, kt.maxX, ktCy);
      grad.addColorStop(0, lightCap ? "rgba(255,255,255,0.24)" : "rgba(255,255,255,0.12)");
      grad.addColorStop(0.5, lightCap ? "rgba(0,0,0,0.11)" : "rgba(0,0,0,0.30)");
      grad.addColorStop(1, lightCap ? "rgba(255,255,255,0.24)" : "rgba(255,255,255,0.12)");
      ctx.fillStyle = grad;
      ctx.fillRect(kt.minX - 1, kt.minY - 1, ktW + 2, ktH + 2);
    }
    ctx.restore();
  }

  traceContours(ctx, keyGeom.keytopContours);
  ctx.strokeStyle = keytopStroke;
  ctx.lineWidth = Math.max(0.12, pxLine * 0.75);
  ctx.stroke();

  // 3. Homing indicator & 12-position legends in key-local mm coordinates
  ctx.save();
  ctx.transform(m.cos, m.sin, -m.sin, m.cos, m.tx, m.ty);

  // Homing indicator (read from key node via doc? Passed through keyGeom? Let's draw from keytop bounds)
  const homing = keyGeom.homing;
  if (homing && homing !== "none") {
    const ktCx = (kt.minX + kt.maxX) / 2;
    const ktCy = (kt.minY + kt.maxY) / 2;
    const ktW = Math.max(1, kt.maxX - kt.minX);
    const ktH = Math.max(1, kt.maxY - kt.minY);
    const indicatorColor = lightCap ? "rgba(15, 23, 42, 0.36)" : "rgba(255, 255, 255, 0.42)";

    if (homing === "bar") {
      const barW = Math.min(4.6, ktW * 0.42);
      const barH = 0.55;
      const barY = kt.maxY - Math.min(2.1, ktH * 0.18);
      ctx.fillStyle = indicatorColor;
      ctx.beginPath();
      ctx.roundRect(ktCx - barW / 2, barY - barH / 2, barW, barH, barH / 2);
      ctx.fill();
    } else if (homing === "dot") {
      const dotY = kt.maxY - Math.min(2.4, ktH * 0.22);
      ctx.fillStyle = indicatorColor;
      ctx.beginPath();
      ctx.arc(ktCx, dotY, 0.65, 0, Math.PI * 2);
      ctx.fill();
    } else if (homing === "scoop") {
      const r = Math.min(ktW, ktH) * 0.46;
      const scoopGrad = ctx.createRadialGradient(ktCx, ktCy, r * 0.1, ktCx, ktCy, r);
      scoopGrad.addColorStop(0, lightCap ? "rgba(0,0,0,0.18)" : "rgba(0,0,0,0.42)");
      scoopGrad.addColorStop(0.8, "rgba(0,0,0,0.04)");
      scoopGrad.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = scoopGrad;
      ctx.beginPath();
      ctx.arc(ktCx, ktCy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Legends
  drawKeyLegends(ctx, keyGeom);
  ctx.restore();

  // 4. Unit bounding box & selection / hover highlights
  if (style.showUnitBounds || style.isSelected || style.isHovered) {
    ctx.save();
    ctx.globalAlpha = style.dimmed ? 0.22 : 1;
    traceContours(ctx, keyGeom.unitContours);

    if (style.isSelected) {
      ctx.fillStyle = SELECTION_FILL;
      ctx.fill();
      ctx.strokeStyle = SELECTION_CYAN;
      ctx.lineWidth = Math.max(0.35, pxLine * 2);
      ctx.stroke();
    } else if (style.isHovered) {
      ctx.strokeStyle = HOVER_STROKE;
      ctx.lineWidth = Math.max(0.25, pxLine * 1.4);
      ctx.stroke();
    } else if (style.showUnitBounds) {
      ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
      ctx.lineWidth = pxLine;
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawKeyLegends(ctx: CanvasRenderingContext2D, keyGeom: ResolvedKeyGeometry): void {
  const attrs = keyGeom.attributes;
  const fontCss = getLegendFontCss(attrs.legendFont.value);
  const fontWeight = getLegendFontWeight(attrs.legendFont.value);
  const kt = keyGeom.keytopLocalBoundsMm;
  const kc = keyGeom.keycapLocalBoundsMm;

  for (const pos of ALL_LEGEND_POSITIONS) {
    const slot = attrs.legends[pos];
    if (!slot || slot.text.length === 0) continue;

    const placement = computeLegendPlacement(
      pos,
      kt,
      kc,
      Number(slot.fontSize.value) || 3.4,
    );

    ctx.font = `${fontWeight} ${placement.fontSizeMm}px ${fontCss}`;
    ctx.fillStyle = slot.color.value;
    ctx.textAlign = placement.align;
    ctx.textBaseline = placement.baseline;

    const lines = wrapLegendText(
      slot.text,
      placement.maxWidthMm,
      (str) => ctx.measureText(str).width,
    );
    const lineYs = computeWrappedLineYs(placement, lines.length);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i]!;
      if (line.length > 0) {
        ctx.fillText(line, placement.x, lineYs[i]!);
      }
    }
  }
}

function drawCaliper(
  ctx: CanvasRenderingContext2D,
  a: Point2D,
  b: Point2D,
  label: string,
  color: string,
  zoom: number,
): void {
  const pxLine = 1 / zoom;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = pxLine * 1.8;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();

  // Endpoint dots
  ctx.fillStyle = color;
  for (const p of [a, b]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, pxLine * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Screen-constant pill badge at midpoint
  const midX = (a.x + b.x) / 2;
  const midY = (a.y + b.y) / 2;
  ctx.save();
  ctx.translate(midX, midY);
  ctx.scale(pxLine, pxLine);
  ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
  const metrics = ctx.measureText(label);
  const padX = 6;
  const boxW = metrics.width + padX * 2;
  const boxH = 18;
  ctx.fillStyle = "rgba(20, 23, 28, 0.92)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(-boxW / 2, -boxH - 6, boxW, boxH, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#f8fafc";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, 0, -boxH / 2 - 6);
  ctx.restore();

  ctx.restore();
}

function drawCollisions(
  ctx: CanvasRenderingContext2D,
  scene: ResolvedScene,
  report: CollisionReport,
  zoom: number,
): void {
  if (report.mode === "none" || report.issues.length === 0) return;

  const pxLine = 1 / zoom;
  const useKeycap = report.mode === "keycap";

  // Outline flagged keys
  for (const keyId of report.flaggedKeyIds) {
    const k = scene.keys[keyId];
    if (!k) continue;
    const hasOverlap = report.issues.some(
      (i) => i.kind === "overlap" && (i.keyA === keyId || i.keyB === keyId),
    );
    const contours = useKeycap ? k.keycapContours : k.unitContours;
    traceContours(ctx, contours);
    ctx.strokeStyle = hasOverlap ? COLLISION_RED : CLEARANCE_ORANGE;
    ctx.lineWidth = pxLine * 2.2;
    ctx.stroke();
  }

  // Shade overlap intersection polygons & witness calipers
  for (const issue of report.issues) {
    const color = issue.kind === "overlap" ? COLLISION_RED : CLEARANCE_ORANGE;
    const fill = issue.kind === "overlap" ? COLLISION_RED_FILL : CLEARANCE_ORANGE_FILL;

    for (const poly of issue.overlapPolygons) {
      if (poly.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(poly[0]!.x, poly[0]!.y);
      for (let i = 1; i < poly.length; i += 1) {
        ctx.lineTo(poly[i]!.x, poly[i]!.y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    }

    const label =
      issue.kind === "overlap"
        ? `-${Math.abs(issue.distanceMm).toFixed(2)} mm`
        : `${issue.distanceMm.toFixed(2)} mm`;
    drawCaliper(ctx, issue.witnessA, issue.witnessB, label, color, zoom);
  }
}

export function renderInteractiveCanvas(
  ctx: CanvasRenderingContext2D,
  opts: CanvasRenderOptions,
): void {
  const {
    doc,
    scene,
    camera,
    viewportWidth,
    viewportHeight,
    activeGroupId,
    activeGroupKeyIds,
    selectedKeyIds,
    hoveredKeyIds,
    collisionReport,
    twoKeyMeasurement,
    marquee,
    moveOverlay = null,
    showGrid = true,
    showUnitBounds = true,
  } = opts;

  const canvasBg = doc.canvasColor ?? DEFAULT_CANVAS_COLOR;
  const isLightBg = isLightColor(canvasBg);

  ctx.save();
  ctx.fillStyle = canvasBg;
  ctx.fillRect(0, 0, viewportWidth, viewportHeight);

  // Apply camera transform (world mm -> screen px)
  ctx.translate(camera.panX, camera.panY);
  ctx.scale(camera.zoom, camera.zoom);

  if (showGrid) {
    drawActiveGroupGrid(ctx, scene, activeGroupId, camera, viewportWidth, viewportHeight, isLightBg);
  }

  const isIsolated = activeGroupId !== doc.rootGroupId;

  // Draw dimmed background keys outside active isolation group first
  if (isIsolated) {
    for (const keyGeom of scene.keyList) {
      if (activeGroupKeyIds.has(keyGeom.keyId)) continue;
      drawSingleKey(ctx, keyGeom, camera.zoom, {
        showUnitBounds: false,
        isSelected: false,
        isHovered: false,
        dimmed: true,
      });
    }
  }

  // Draw active keys (unselected first, then selected on top so cyan highlights stay crisp)
  for (const keyGeom of scene.keyList) {
    if (isIsolated && !activeGroupKeyIds.has(keyGeom.keyId)) continue;
    if (selectedKeyIds.has(keyGeom.keyId)) continue;
    drawSingleKey(ctx, keyGeom, camera.zoom, {
      showUnitBounds,
      isSelected: false,
      isHovered: hoveredKeyIds.has(keyGeom.keyId),
      dimmed: false,
    });
  }

  for (const keyGeom of scene.keyList) {
    if (isIsolated && !activeGroupKeyIds.has(keyGeom.keyId)) continue;
    if (!selectedKeyIds.has(keyGeom.keyId)) continue;
    const isMoving = moveOverlay?.movingKeyIds.has(keyGeom.keyId) ?? false;
    drawSingleKey(ctx, keyGeom, camera.zoom, {
      showUnitBounds,
      isSelected: !isMoving,
      isHovered: hoveredKeyIds.has(keyGeom.keyId),
      dimmed: isMoving,
    });
  }

  // Live translated preview & snap reticle for M Move Mode
  if (moveOverlay) {
    ctx.save();
    ctx.translate(moveOverlay.deltaWorldMm.x, moveOverlay.deltaWorldMm.y);
    for (const keyGeom of scene.keyList) {
      if (!moveOverlay.movingKeyIds.has(keyGeom.keyId)) continue;
      drawSingleKey(ctx, keyGeom, camera.zoom, {
        showUnitBounds: true,
        isSelected: true,
        isHovered: false,
        dimmed: false,
      });
    }
    ctx.restore();

    drawMoveSnapReticle(ctx, moveOverlay, camera.zoom);

    if (moveOverlay.liveClearance) {
      const lc = moveOverlay.liveClearance;
      for (const poly of lc.overlapPolygons) {
        if (poly.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(poly[0]!.x, poly[0]!.y);
        for (let i = 1; i < poly.length; i += 1) {
          ctx.lineTo(poly[i]!.x, poly[i]!.y);
        }
        ctx.closePath();
        ctx.fillStyle = COLLISION_RED_FILL;
        ctx.fill();
      }
      const color =
        lc.severity === "overlap"
          ? COLLISION_RED
          : lc.severity === "clearance"
            ? CLEARANCE_ORANGE
            : "#38bdf8";
      const label =
        lc.severity === "overlap"
          ? `${lc.mode === "unit" ? "Unit overlap" : "Overlap"} ${Math.abs(lc.distanceMm).toFixed(2)} mm`
          : `Clearance ${lc.distanceMm.toFixed(2)} mm`;
      drawCaliper(ctx, lc.witnessA, lc.witnessB, label, color, camera.zoom);
    }
  }

  // Dotted bounding box for active isolation group
  if (isIsolated) {
    const gBounds = scene.groups[activeGroupId];
    if (gBounds?.worldAabb) {
      const aabb = gBounds.worldAabb;
      const pad = 3.5;
      const pxLine = 1 / camera.zoom;
      ctx.save();
      ctx.strokeStyle = "rgba(56, 189, 248, 0.78)";
      ctx.lineWidth = pxLine * 1.5;
      ctx.setLineDash([pxLine * 5, pxLine * 4]);
      ctx.strokeRect(
        aabb.minX - pad,
        aabb.minY - pad,
        aabb.maxX - aabb.minX + pad * 2,
        aabb.maxY - aabb.minY + pad * 2,
      );
      ctx.restore();
    }
  }

  // Collisions & clearance warnings
  drawCollisions(ctx, scene, collisionReport, camera.zoom);

  // Two-key clearance measurement caliper (when not already covered by a collision issue)
  if (twoKeyMeasurement) {
    const alreadyShown = collisionReport.issues.some(
      (i) =>
        (i.keyA === twoKeyMeasurement.keyA && i.keyB === twoKeyMeasurement.keyB) ||
        (i.keyA === twoKeyMeasurement.keyB && i.keyB === twoKeyMeasurement.keyA),
    );
    if (!alreadyShown) {
      const label =
        twoKeyMeasurement.distanceMm < -1e-4
          ? `Overlap ${Math.abs(twoKeyMeasurement.distanceMm).toFixed(2)} mm`
          : `Gap ${twoKeyMeasurement.distanceMm.toFixed(2)} mm`;
      drawCaliper(
        ctx,
        twoKeyMeasurement.witnessA,
        twoKeyMeasurement.witnessB,
        label,
        "#38bdf8",
        camera.zoom,
      );
    }
  }

  // CAD marquee box (solid blue for L->R enclosed, dashed cyan for R->L crossing)
  if (marquee) {
    const x = Math.min(marquee.startMm.x, marquee.endMm.x);
    const y = Math.min(marquee.startMm.y, marquee.endMm.y);
    const w = Math.abs(marquee.endMm.x - marquee.startMm.x);
    const h = Math.abs(marquee.endMm.y - marquee.startMm.y);
    const pxLine = 1 / camera.zoom;

    ctx.save();
    if (marquee.mode === "enclosed") {
      ctx.fillStyle = "rgba(56, 189, 248, 0.12)";
      ctx.strokeStyle = "#38bdf8";
    } else {
      ctx.fillStyle = "rgba(6, 182, 212, 0.12)";
      ctx.strokeStyle = "#22d3ee";
      ctx.setLineDash([pxLine * 5, pxLine * 3]);
    }
    ctx.lineWidth = pxLine * 1.4;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  ctx.restore();
}

const SNAP_KIND_LABELS: Record<SnapHitKind, string> = {
  corner: "Corner",
  center: "Center",
  edge: "Edge",
  "group-grid": "Group Grid",
  "global-grid": "Global Grid",
  none: "Free",
};

function drawMoveSnapReticle(
  ctx: CanvasRenderingContext2D,
  overlay: MoveModeOverlay,
  zoom: number,
): void {
  const pxLine = 1 / zoom;
  const start = overlay.anchorStartMm;
  const target = overlay.snappedAnchorMm;
  const isObjectSnap =
    overlay.snapKind === "corner" ||
    overlay.snapKind === "center" ||
    overlay.snapKind === "edge";
  const color = overlay.shiftFreeform
    ? "#94a3b8"
    : isObjectSnap
      ? "#10b981"
      : "#38bdf8";

  ctx.save();

  // Origin ring at starting anchor
  ctx.strokeStyle = "rgba(148, 163, 184, 0.7)";
  ctx.lineWidth = pxLine * 1.4;
  ctx.beginPath();
  ctx.arc(start.x, start.y, pxLine * 4, 0, Math.PI * 2);
  ctx.stroke();

  // Dashed vector from starting anchor to snapped destination
  ctx.strokeStyle = color;
  ctx.lineWidth = pxLine * 1.4;
  ctx.setLineDash([pxLine * 4, pxLine * 3]);
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(target.x, target.y);
  ctx.stroke();
  ctx.setLineDash([]);

  // Screen-constant snap reticle at snappedAnchorMm
  ctx.save();
  ctx.translate(target.x, target.y);
  ctx.scale(pxLine, pxLine);

  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;

  if (overlay.snapKind === "corner") {
    ctx.strokeRect(-6, -6, 12, 12);
  } else if (overlay.snapKind === "center") {
    ctx.beginPath();
    ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
    ctx.stroke();
  } else if (overlay.snapKind === "edge") {
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(7, 0);
    ctx.lineTo(0, 7);
    ctx.lineTo(-7, 0);
    ctx.closePath();
    ctx.stroke();
  }

  // Crosshair inside reticle
  ctx.beginPath();
  ctx.moveTo(-10, 0);
  ctx.lineTo(10, 0);
  ctx.moveTo(0, -10);
  ctx.lineTo(0, 10);
  ctx.stroke();

  // Snap label badge
  const badge = overlay.shiftFreeform ? "Free (Shift)" : SNAP_KIND_LABELS[overlay.snapKind];
  ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
  const tw = ctx.measureText(badge).width + 10;
  ctx.fillStyle = "rgba(20, 23, 28, 0.92)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(10, -22, tw, 17, 4);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#f8fafc";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(badge, 15, -13.5);

  ctx.restore();
  ctx.restore();
}
