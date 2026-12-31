import { createMemo, createSignal } from "solid-js";
import {
  createHistoryState,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryState,
} from "../commands/history";
import {
  hashDocument,
  loadAutosavedDocument,
  loadCleanDocumentHash,
  loadEditorPreferences,
  saveAutosavedDocument,
  saveCleanDocumentHash,
  saveEditorPreferences,
} from "../commands/persistence";
import { loadPresetDocument } from "../data/presets";
import {
  detectCollisions,
  measureKeyPairDistance,
  measureMovingKeysClearance,
} from "../engine/collision";
import { D } from "../engine/decimal";
import { buildResolvedScene, mergeAabbs } from "../engine/geometry";
import {
  addGroupToGroup,
  addKeyToGroup,
  canReparentNodesToGroup,
  checkPitchMismatch,
  cloneDocument,
  deleteNodes,
  duplicateNodes,
  flattenDocument,
  groupNodes,
  isNodeEffectivelyLocked,
  mirrorNodes,
  normalizeReparentNodeIds,
  nudgeNodes,
  reparentNodesToGroup,
  resizeKeys,
  rotateNodes,
  ungroupGroup,
  willNodesReparentChangePitch,
} from "../engine/operations";
import {
  createEmptyDocument,
  createKeyNode,
  createNodeId,
  createSpecialKeyNode,
  type SpecialKeyPresetId,
} from "../model/defaults";
import { collectDescendantKeyIds, getAncestorChain } from "../model/resolve";
import {
  computeSnappedMove,
  pickNearestSelectionAnchor,
  type SelectionAnchor,
} from "../engine/snapping";
import { exportKle, type KleExportOptions } from "../exporters/kle";
import { importKleJson, importKleRawData, type KleImportResult } from "../importers/kle";
import { deserializeDocument, serializeDocument } from "../model/serialize";
import { sanitizeFilename, triggerBlobDownload } from "../render/exportCommon";
import type {
  DecimalStr,
  EditorPreferences,
  GroupNode,
  KeyboardDocument,
  KeyNode,
  NodeId,
  PcbGenSettings,
  PlateGenPreferences,
  SceneNode,
  SnapSettings,
} from "../model/schema";
import type { Point2D, Rect2D } from "../render/types";
import { clampZoomSensitivity } from "./zoom";

export type GlobalTab =
  | "editor"
  | "wiring"
  | "plate-gen"
  | "pcb-gen"
  | "print"
  | "image-export"
  | "about";

export interface CameraState {
  panX: number;
  panY: number;
  /** Pixels per millimeter */
  zoom: number;
}

export interface CameraRequest {
  id: number;
  kind: "fit" | "reset";
}

export type PendingModal =
  | { type: "new-project" }
  | { type: "unsaved-changes"; actionLabel: string; onContinue: () => void }
  | { type: "special-key" }
  | { type: "delete-group"; groupIds: NodeId[]; allNodeIds: NodeId[] }
  | { type: "empty-group"; groupIds: NodeId[] }
  | {
      type: "pitch-conversion";
      title: string;
      description: string;
      sourcePitch: string;
      targetPitch: string;
      onConfirm: () => void;
    }
  | { type: "import-error"; message: string; looksLikeKle?: boolean; rawText?: string }
  | { type: "import-kle-raw" }
  | { type: "export-kle" };

export interface ClipboardPayload {
  sourceGroupId: NodeId;
  nodes: Record<NodeId, SceneNode>;
  topLevelIds: NodeId[];
}

export interface MoveModeState {
  activeGroupId: NodeId;
  selectedIds: NodeId[];
  anchor: SelectionAnchor;
  cursorStartMm: Point2D;
  cursorCurrentMm: Point2D;
  shiftFreeform: boolean;
}

export function createStarterDocument(): KeyboardDocument {
  const doc = createEmptyDocument("My Keyboard");
  const root = doc.nodes[doc.rootGroupId] as GroupNode;
  const starterLabels = ["Esc", "Q", "W", "E", "R"];
  starterLabels.forEach((label, idx) => {
    const key = createKeyNode(root.id, {
      x: String(idx),
      y: "0",
      width: "1",
      height: "1",
      legends: { "top-left": { text: label } },
    });
    doc.nodes[key.id] = key;
    root.childIds.push(key.id);
  });
  return doc;
}

function getFormattedTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const year = now.getFullYear();
  const month = pad(now.getMonth() + 1);
  const day = pad(now.getDate());
  const hours = pad(now.getHours());
  const minutes = pad(now.getMinutes());
  return `${year}-${month}-${day}_${hours}-${minutes}`;
}

function createEditorStore() {
  const autosavedDoc = loadAutosavedDocument();
  const initialDoc = autosavedDoc ?? createStarterDocument();
  const initialPrefs = loadEditorPreferences();

  // Track clean-state document fingerprint across reloads without per-edit cost.
  // If an existing autosaved doc has no stored clean hash yet (legacy upgrade),
  // leave cleanDocHash null so it is treated as dirty until exported or replaced.
  let cleanDocHash: string | null = loadCleanDocumentHash();
  if (!autosavedDoc) {
    cleanDocHash = hashDocument(initialDoc);
    saveCleanDocumentHash(cleanDocHash);
  }

  const [history, setHistory] = createSignal<HistoryState>(createHistoryState(initialDoc));
  const [preferences, setPreferencesSignal] = createSignal<EditorPreferences>(initialPrefs);
  const [activeGlobalTab, setActiveGlobalTab] = createSignal<GlobalTab>("editor");
  const [isolationPath, setIsolationPath] = createSignal<NodeId[]>([initialDoc.rootGroupId]);
  const [selectedIds, setSelectedIds] = createSignal<NodeId[]>([]);
  const [hoveredNodeId, setHoveredNodeId] = createSignal<NodeId | null>(null);
  const [camera, setCamera] = createSignal<CameraState>({
    panX: 80,
    panY: 80,
    zoom: 3.0, // ~57px per 19.05mm 1U key
  });
  const [cameraRequest, setCameraRequest] = createSignal<CameraRequest | null>(null);
  const [pendingModal, setPendingModal] = createSignal<PendingModal | null>(null);
  const [clipboard, setClipboard] = createSignal<ClipboardPayload | null>(null);
  const [toast, setToast] = createSignal<string | null>(null);
  const [lastCursorWorldMm, setLastCursorWorldMm] = createSignal<Point2D | null>(null);
  const [moveMode, setMoveMode] = createSignal<MoveModeState | null>(null);

  let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let cameraRequestSeq = 0;

  const showToast = (msg: string, durationMs = 2800) => {
    setToast(msg);
    if (toastTimer !== undefined) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => setToast(null), durationMs);
  };

  const scheduleAutosave = (doc: KeyboardDocument) => {
    if (autosaveTimer !== undefined) clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(() => {
      saveAutosavedDocument(doc);
    }, 300);
  };

  const doc = createMemo(() => history().present);
  const canUndo = createMemo(() => history().past.length > 0);
  const canRedo = createMemo(() => history().future.length > 0);

  const activeGroupId = createMemo(() => {
    const path = isolationPath();
    const d = doc();
    // Sanitize path in case undo/delete removed a subgroup
    for (let i = path.length - 1; i >= 0; i -= 1) {
      const id = path[i]!;
      const n = d.nodes[id];
      if (n && n.type === "group") return id;
    }
    return d.rootGroupId;
  });

  const validIsolationPath = createMemo(() => {
    const d = doc();
    const active = activeGroupId();
    const chain = getAncestorChain(d, active);
    return chain.map((n) => n.id).reverse();
  });

  const validSelectedIds = createMemo(() => {
    const d = doc();
    return selectedIds().filter((id) => d.nodes[id] !== undefined);
  });

  const scene = createMemo(() => buildResolvedScene(doc()));

  const collisionReport = createMemo(() => {
    const p = preferences();
    const clearance = Math.max(0, Number(p.keycapMinClearanceMm) || 0);
    return detectCollisions(scene(), p.collisionMode, clearance);
  });

  /** Live clearance/overlap measurement when exactly 2 keys are selected. */
  const twoKeyMeasurement = createMemo(() => {
    const ids = validSelectedIds();
    if (ids.length !== 2) return null;
    const s = scene();
    const kA = s.keys[ids[0]!];
    const kB = s.keys[ids[1]!];
    if (!kA || !kB) return null;
    const mode: "unit" | "keycap" = preferences().collisionMode === "unit" ? "unit" : "keycap";
    return {
      keyA: kA.keyId,
      keyB: kB.keyId,
      mode,
      ...measureKeyPairDistance(kA, kB, mode),
    };
  });

  const commitDoc = (nextDoc: KeyboardDocument, label: string, coalesceKey?: string) => {
    setHistory((prev) => pushHistory(prev, nextDoc, label, coalesceKey));
    scheduleAutosave(nextDoc);
  };

  const updatePreferences = (patch: Partial<EditorPreferences>) => {
    setPreferencesSignal((prev) => {
      const sanitizedPatch: Partial<EditorPreferences> =
        patch.zoomSensitivity !== undefined
          ? { ...patch, zoomSensitivity: clampZoomSensitivity(patch.zoomSensitivity) }
          : patch;
      const next = { ...prev, ...sanitizedPatch };
      saveEditorPreferences(next);
      return next;
    });
  };

  const updateSnapSettings = (patch: Partial<SnapSettings>) => {
    setPreferencesSignal((prev) => {
      const next: EditorPreferences = {
        ...prev,
        snap: { ...prev.snap, ...patch },
      };
      saveEditorPreferences(next);
      return next;
    });
  };

  const updatePlateGenPreferences = (patch: Partial<PlateGenPreferences>) => {
    setPreferencesSignal((prev) => {
      const next: EditorPreferences = {
        ...prev,
        plateGen: { ...prev.plateGen, ...patch },
      };
      saveEditorPreferences(next);
      return next;
    });
  };

  const moveModePreview = createMemo(() => {
    const m = moveMode();
    if (!m) return null;
    const p = preferences();
    const snapRadiusMm = Math.max(1.5, 11 / Math.max(0.4, camera().zoom));
    return computeSnappedMove({
      doc: doc(),
      activeGroupId: m.activeGroupId,
      selectedIds: m.selectedIds,
      anchorStartMm: m.anchor.worldMm,
      cursorStartMm: m.cursorStartMm,
      cursorCurrentMm: m.cursorCurrentMm,
      snapSettings: p.snap,
      stepU: p.nudgeStepU,
      snapRadiusMm,
      disableSnapping: m.shiftFreeform,
    });
  });

  const moveModeClearance = createMemo(() => {
    const m = moveMode();
    const preview = moveModePreview();
    if (!m || !preview) return null;
    const d = doc();
    const movingKeyIds = new Set<NodeId>();
    for (const id of m.selectedIds) {
      const n = d.nodes[id];
      if (!n) continue;
      if (n.type === "key") movingKeyIds.add(id);
      else for (const kid of collectDescendantKeyIds(d, id)) movingKeyIds.add(kid);
    }
    const prefs = preferences();
    const minClearance = Math.max(0, Number(prefs.keycapMinClearanceMm) || 0);
    return measureMovingKeysClearance(
      scene(),
      movingKeyIds,
      preview.deltaWorldMm,
      prefs.collisionMode,
      minClearance,
    );
  });

  const focusWorldPoint = (
    worldPt: Point2D,
    viewportW: number,
    viewportH: number,
    minZoom = 4.5,
  ) => {
    if (viewportW <= 0 || viewportH <= 0) return;
    setCamera((cam) => {
      const nextZoom = Math.min(20, Math.max(cam.zoom, minZoom));
      return {
        zoom: nextZoom,
        panX: viewportW / 2 - worldPt.x * nextZoom,
        panY: viewportH / 2 - worldPt.y * nextZoom,
      };
    });
  };

  const cancelMoveMode = () => {
    setMoveMode(null);
  };

  const startMoveMode = (explicitCursorMm?: Point2D) => {
    const d = doc();
    const activeGid = activeGroupId();
    const movableIds = validSelectedIds().filter((id) => {
      const n = d.nodes[id];
      return n !== undefined && n.parentId === activeGid && !isNodeEffectivelyLocked(d, id);
    });
    if (movableIds.length === 0) {
      showToast("Select unlocked items in the active group to move (M)");
      return;
    }

    // Use live cursor world position if known, else selection center
    let cursorPt = explicitCursorMm ?? lastCursorWorldMm();
    if (!cursorPt) {
      const s = scene();
      const aabbs: Rect2D[] = [];
      for (const id of movableIds) {
        const n = d.nodes[id];
        if (n?.type === "key" && s.keys[id]) aabbs.push(s.keys[id]!.unitAabb);
        else if (n?.type === "group" && s.groups[id]?.worldAabb) aabbs.push(s.groups[id]!.worldAabb!);
      }
      const merged = mergeAabbs(aabbs);
      cursorPt = merged
        ? { x: (merged.minX + merged.maxX) / 2, y: (merged.minY + merged.maxY) / 2 }
        : { x: 0, y: 0 };
    }

    const anchor = pickNearestSelectionAnchor(d, movableIds, cursorPt);
    if (!anchor) {
      showToast("Selected items have no keys to anchor move mode");
      return;
    }

    setMoveMode({
      activeGroupId: activeGid,
      selectedIds: movableIds,
      anchor,
      cursorStartMm: cursorPt,
      cursorCurrentMm: cursorPt,
      shiftFreeform: false,
    });
  };

  const updateMoveCursor = (worldMm: Point2D, shiftFreeform: boolean) => {
    setLastCursorWorldMm(worldMm);
    setMoveMode((prev) =>
      prev
        ? {
            ...prev,
            cursorCurrentMm: worldMm,
            shiftFreeform,
          }
        : null,
    );
  };

  const setMoveShiftFreeform = (shiftFreeform: boolean) => {
    setMoveMode((prev) => (prev ? { ...prev, shiftFreeform } : null));
  };

  const commitMoveMode = () => {
    const m = moveMode();
    const preview = moveModePreview();
    setMoveMode(null);
    if (!m || !preview) return;
    if (preview.deltaActiveU.dx === "0" && preview.deltaActiveU.dy === "0") return;
    const nextDoc = nudgeNodes(doc(), m.selectedIds, preview.deltaActiveU.dx, preview.deltaActiveU.dy);
    if (nextDoc !== doc()) {
      commitDoc(nextDoc, "Move");
    }
  };

  const undo = () => {
    setMoveMode(null);
    setHistory((prev) => {
      const next = undoHistory(prev);
      scheduleAutosave(next.present);
      return next;
    });
  };

  const redo = () => {
    setMoveMode(null);
    setHistory((prev) => {
      const next = redoHistory(prev);
      scheduleAutosave(next.present);
      return next;
    });
  };

  const selectNodes = (ids: readonly NodeId[]) => {
    const unique = Array.from(new Set(ids));
    setSelectedIds(unique);
  };

  const toggleSelectNode = (id: NodeId) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const selectAllInActiveGroup = () => {
    const d = doc();
    const group = d.nodes[activeGroupId()];
    if (!group || group.type !== "group") return;
    const selectableIds = group.childIds.filter(
      (id) => d.nodes[id] !== undefined && !isNodeEffectivelyLocked(d, id),
    );
    selectNodes(selectableIds);
  };

  const enterGroup = (groupId: NodeId) => {
    setMoveMode(null);
    const d = doc();
    const node = d.nodes[groupId];
    if (!node || node.type !== "group") return;
    const chain = getAncestorChain(d, groupId)
      .map((n) => n.id)
      .reverse();
    setIsolationPath(chain);
    setSelectedIds([]);
  };

  const leaveGroup = () => {
    setMoveMode(null);
    const path = validIsolationPath();
    if (path.length <= 1) return;
    const leftId = path[path.length - 1]!;
    setIsolationPath(path.slice(0, -1));
    setSelectedIds([leftId]);
  };

  const navigateIsolationTo = (groupId: NodeId) => {
    enterGroup(groupId);
  };

  const findNextKeySpawnPos = (groupId: NodeId): { x: DecimalStr; y: DecimalStr } => {
    const d = doc();
    const grp = d.nodes[groupId] as GroupNode | undefined;
    if (!grp) return { x: "0", y: "0" };

    // If a single key inside this group is selected, place the new key directly to its right
    const sel = validSelectedIds();
    if (sel.length === 1) {
      const selNode = d.nodes[sel[0]!];
      if (selNode && selNode.type === "key" && selNode.parentId === groupId) {
        return {
          x: D(selNode.x).plus(D(selNode.width)).toString(),
          y: selNode.y,
        };
      }
    }

    // Otherwise place to the right of the rightmost key in the active group
    let maxRight = D(0);
    let refY = "0";
    let hasKey = false;
    for (const cid of grp.childIds) {
      const c = d.nodes[cid];
      if (c && c.type === "key") {
        const r = D(c.x).plus(D(c.width));
        if (!hasKey || r.gt(maxRight)) {
          maxRight = r;
          refY = c.y;
          hasKey = true;
        }
      }
    }
    return hasKey ? { x: maxRight.toString(), y: refY } : { x: "0", y: "0" };
  };

  const addKey = () => {
    const groupId = activeGroupId();
    const pos = findNextKeySpawnPos(groupId);
    const { doc: nextDoc, keyId } = addKeyToGroup(doc(), groupId, {
      x: pos.x,
      y: pos.y,
      width: "1",
      height: "1",
    });
    commitDoc(nextDoc, "Add key");
    selectNodes([keyId]);
  };

  const addSpecialKey = (presetId: SpecialKeyPresetId) => {
    const groupId = activeGroupId();
    const pos = findNextKeySpawnPos(groupId);
    const key = createSpecialKeyNode(groupId, presetId, pos.x, pos.y);
    const nextDoc = cloneDocument(doc());
    const grp = nextDoc.nodes[groupId] as GroupNode;
    nextDoc.nodes[key.id] = key;
    grp.childIds.push(key.id);
    commitDoc(nextDoc, `Add ${presetId}`);
    selectNodes([key.id]);
    setPendingModal(null);
  };

  const addGroup = () => {
    const groupId = activeGroupId();
    const { doc: nextDoc, groupId: newId } = addGroupToGroup(doc(), groupId, "New Group");
    commitDoc(nextDoc, "Add group");
    selectNodes([newId]);
  };

  const groupSelected = () => {
    const groupId = activeGroupId();
    const directIds = validSelectedIds().filter((id) => doc().nodes[id]?.parentId === groupId);
    if (directIds.length === 0) {
      showToast("Select one or more items in the active group to group");
      return;
    }
    const { doc: nextDoc, groupId: newGroupId } = groupNodes(doc(), groupId, directIds, "Group");
    commitDoc(nextDoc, "Group items");
    selectNodes([newGroupId]);
  };

  const executeUngroup = (groupIds: readonly NodeId[]) => {
    let curr = doc();
    const promoted: NodeId[] = [];
    for (const gid of groupIds) {
      const node = curr.nodes[gid];
      if (!node || node.type !== "group" || node.parentId === null) continue;
      const res = ungroupGroup(curr, gid);
      curr = res.doc;
      promoted.push(...res.promotedChildIds);
    }
    commitDoc(curr, "Ungroup");
    selectNodes(promoted);
  };

  const requestUngroupSelected = () => {
    const d = doc();
    const groupIds = validSelectedIds().filter((id) => {
      const n = d.nodes[id];
      return n !== undefined && n.type === "group" && n.parentId !== null;
    });
    if (groupIds.length === 0) {
      showToast("Select a subgroup to ungroup");
      return;
    }

    // Check if any selected subgroup has a pitch different from its parent
    const mismatched = groupIds
      .map((gid) => {
        const g = d.nodes[gid] as GroupNode;
        return { gid, info: checkPitchMismatch(d, gid, g.parentId!) };
      })
      .find((x) => x.info.mismatch);

    if (mismatched) {
      setPendingModal({
        type: "pitch-conversion",
        title: "Ungroup Across Differing Keypitches?",
        description:
          "One or more selected subgroups use a different keypitch than their parent group. Ungrouping will convert child key sizes and positions into equivalent U values in the parent pitch.",
        sourcePitch: `${mismatched.info.sourcePitchX} × ${mismatched.info.sourcePitchY} mm`,
        targetPitch: `${mismatched.info.targetPitchX} × ${mismatched.info.targetPitchY} mm`,
        onConfirm: () => {
          setPendingModal(null);
          executeUngroup(groupIds);
        },
      });
      return;
    }

    executeUngroup(groupIds);
  };

  const executeDeleteNodes = (ids: readonly NodeId[]) => {
    const res = deleteNodes(doc(), ids);
    commitDoc(res.doc, "Delete");
    setSelectedIds([]);

    if (res.emptiedGroupIds.length > 0) {
      const behavior = preferences().emptyGroupBehavior;
      if (behavior === "delete") {
        const cleaned = deleteNodes(res.doc, res.emptiedGroupIds);
        commitDoc(cleaned.doc, "Delete empty group");
      } else if (behavior === "ask") {
        setPendingModal({ type: "empty-group", groupIds: res.emptiedGroupIds });
      }
    }
  };

  const requestDeleteNodes = (ids: readonly NodeId[]) => {
    const d = doc();
    const deletable = ids.filter((id) => id !== d.rootGroupId && d.nodes[id] !== undefined);
    if (deletable.length === 0) return;

    const groupIds = deletable.filter((id) => d.nodes[id]?.type === "group");
    if (groupIds.length > 0 && preferences().confirmDeleteGroup) {
      setPendingModal({
        type: "delete-group",
        groupIds,
        allNodeIds: deletable,
      });
      return;
    }

    executeDeleteNodes(deletable);
  };

  const requestDeleteSelected = () => {
    requestDeleteNodes(validSelectedIds());
  };

  const requestReparentNodes = (
    nodeIds: readonly NodeId[],
    targetGroupId: NodeId,
    insertIndex?: number,
  ) => {
    const d = doc();
    if (!canReparentNodesToGroup(d, nodeIds, targetGroupId)) return;

    const normalized = normalizeReparentNodeIds(d, nodeIds);
    const movableCount = normalized.filter((id) => d.nodes[id]?.parentId !== targetGroupId).length;
    if (movableCount === 0) return;

    const doMove = () => {
      try {
        const res = reparentNodesToGroup(doc(), normalized, targetGroupId, insertIndex);
        if (res.movedIds.length === 0) return;
        const label =
          res.movedIds.length === 1
            ? "Reparent item"
            : `Reparent ${res.movedIds.length} items`;
        commitDoc(res.doc, label);
        selectNodes(res.normalizedIds);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Cannot move items there");
      }
    };

    const pitchCheck = willNodesReparentChangePitch(d, normalized, targetGroupId);
    if (pitchCheck.mismatch) {
      const sourcePitch = pitchCheck.sourcePitches
        .map((p) => `${p.pitchX} × ${p.pitchY} mm`)
        .join(", ");
      const itemNoun = movableCount === 1 ? "this item" : "these items";
      setPendingModal({
        type: "pitch-conversion",
        title: "Move Across Differing Keypitches?",
        description: `The destination group uses a different keypitch. Moving ${itemNoun} will convert affected key sizes and positions into equivalent U values in the target pitch.`,
        sourcePitch,
        targetPitch: `${pitchCheck.targetPitchX} × ${pitchCheck.targetPitchY} mm`,
        onConfirm: () => {
          setPendingModal(null);
          doMove();
        },
      });
      return;
    }

    doMove();
  };

  const requestReparentNode = (nodeId: NodeId, targetGroupId: NodeId, insertIndex?: number) => {
    requestReparentNodes([nodeId], targetGroupId, insertIndex);
  };

  const nudgeSelected = (dxU: DecimalStr, dyU: DecimalStr) => {
    const ids = validSelectedIds();
    if (ids.length === 0) return;
    const nextDoc = nudgeNodes(doc(), ids, dxU, dyU);
    if (nextDoc !== doc()) {
      commitDoc(nextDoc, "Nudge", "nudge");
    }
  };

  const resizeSelectedKeys = (dwU: DecimalStr, dhU: DecimalStr) => {
    const ids = validSelectedIds();
    if (ids.length === 0) return;
    const nextDoc = resizeKeys(doc(), ids, dwU, dhU);
    if (nextDoc !== doc()) {
      commitDoc(nextDoc, "Resize", "resize");
    }
  };

  const rotateSelected = (deltaDeg: DecimalStr) => {
    const ids = validSelectedIds();
    if (ids.length === 0) return;
    const nextDoc = rotateNodes(doc(), ids, deltaDeg);
    if (nextDoc !== doc()) {
      commitDoc(nextDoc, "Rotate", "rotate");
    }
  };

  const mirrorSelected = (axis: "horizontal" | "vertical") => {
    const ids = validSelectedIds();
    if (ids.length === 0) return;
    const nextDoc = mirrorNodes(doc(), activeGroupId(), ids, axis);
    if (nextDoc !== doc()) {
      commitDoc(nextDoc, axis === "horizontal" ? "Mirror horizontal" : "Mirror vertical");
    }
  };

  const copySelected = () => {
    const d = doc();
    const ids = validSelectedIds().filter((id) => id !== d.rootGroupId);
    if (ids.length === 0) return;

    // Collect top-level selected nodes + all descendants
    const idSet = new Set(ids);
    const topLevelIds = ids.filter((id) => {
      let p = d.nodes[id]?.parentId ?? null;
      while (p !== null) {
        if (idSet.has(p)) return false;
        p = d.nodes[p]?.parentId ?? null;
      }
      return true;
    });

    const copiedNodes: Record<NodeId, SceneNode> = {};
    const collect = (id: NodeId) => {
      const n = d.nodes[id];
      if (!n) return;
      copiedNodes[id] = structuredClone(n);
      if (n.type === "group") {
        for (const cid of n.childIds) collect(cid);
      }
    };
    for (const id of topLevelIds) collect(id);

    setClipboard({
      sourceGroupId: activeGroupId(),
      nodes: copiedNodes,
      topLevelIds,
    });
    showToast(`Copied ${topLevelIds.length} item${topLevelIds.length === 1 ? "" : "s"}`);
  };

  const pasteClipboard = () => {
    const clip = clipboard();
    if (!clip || clip.topLevelIds.length === 0) return;

    const targetGroupId = activeGroupId();
    const nextDoc = cloneDocument(doc());
    const targetGroup = nextDoc.nodes[targetGroupId] as GroupNode;
    const step = D(preferences().nudgeStepU);
    const pastedIds: NodeId[] = [];

    const instantiate = (origId: NodeId, newParentId: NodeId, isTop: boolean): NodeId => {
      const orig = clip.nodes[origId]!;
      if (orig.type === "key") {
        const copy = structuredClone(orig);
        copy.id = createNodeId("key");
        copy.parentId = newParentId;
        delete copy.matrixRow;
        delete copy.matrixCol;
        if (isTop) {
          copy.x = D(copy.x).plus(step).toString();
          copy.y = D(copy.y).plus(step).toString();
        }
        nextDoc.nodes[copy.id] = copy;
        return copy.id;
      }
      const copy = structuredClone(orig);
      copy.id = createNodeId("grp");
      copy.parentId = newParentId;
      copy.childIds = [];
      if (isTop) {
        copy.name = `${copy.name} Copy`;
        copy.parentOriginX = D(copy.parentOriginX).plus(step).toString();
        copy.parentOriginY = D(copy.parentOriginY).plus(step).toString();
      }
      nextDoc.nodes[copy.id] = copy;
      for (const cid of orig.childIds) {
        copy.childIds.push(instantiate(cid, copy.id, false));
      }
      return copy.id;
    };

    for (const id of clip.topLevelIds) {
      const newId = instantiate(id, targetGroupId, true);
      targetGroup.childIds.push(newId);
      pastedIds.push(newId);
    }

    commitDoc(nextDoc, "Paste");
    selectNodes(pastedIds);
  };

  const updatePcbGenSettings = (
    patch: Partial<PcbGenSettings>,
    label = "Update PCB settings",
    coalesceKey?: string,
  ) => {
    mutateDocument(
      (draft) => {
        draft.pcbGen = { ...(draft.pcbGen ?? {}), ...patch };
      },
      label,
      coalesceKey,
    );
  };

  const duplicateSelected = () => {
    const ids = validSelectedIds();
    if (ids.length === 0) return;
    const step = preferences().nudgeStepU;
    const { doc: nextDoc, duplicatedIds } = duplicateNodes(doc(), ids, step, step);
    if (duplicatedIds.length > 0) {
      commitDoc(nextDoc, "Duplicate");
      selectNodes(duplicatedIds);
    }
  };

  const mutateDocument = (
    mutator: (draft: KeyboardDocument) => void,
    label: string,
    coalesceKey?: string,
  ) => {
    const nextDoc = cloneDocument(doc());
    mutator(nextDoc);
    commitDoc(nextDoc, label, coalesceKey);
  };

  const markDocumentClean = (targetDoc: KeyboardDocument = doc()) => {
    cleanDocHash = hashDocument(targetDoc);
    saveCleanDocumentHash(cleanDocHash);
  };

  const hasUnsavedChanges = (): boolean => {
    if (cleanDocHash === null) return true;
    return hashDocument(doc()) !== cleanDocHash;
  };

  const requestCameraAction = (kind: "fit" | "reset") => {
    cameraRequestSeq += 1;
    setCameraRequest({ id: cameraRequestSeq, kind });
  };

  const loadDocumentIntoEditor = (nextDoc: KeyboardDocument, cameraMode: "fit" | "reset") => {
    if (autosaveTimer !== undefined) {
      clearTimeout(autosaveTimer);
      autosaveTimer = undefined;
    }
    setMoveMode(null);
    setHoveredNodeId(null);
    setHistory(createHistoryState(nextDoc));
    setIsolationPath([nextDoc.rootGroupId]);
    setSelectedIds([]);
    saveAutosavedDocument(nextDoc);
    markDocumentClean(nextDoc);
    requestCameraAction(cameraMode);
  };

  const guardUnsavedChanges = (actionLabel: string, onContinue: () => void) => {
    if (!hasUnsavedChanges()) {
      onContinue();
      return;
    }
    setPendingModal({
      type: "unsaved-changes",
      actionLabel,
      onContinue,
    });
  };

  const importJsonText = (rawText: string) => {
    const res = deserializeDocument(rawText);
    if (!res.ok) {
      setPendingModal({
        type: "import-error",
        message: res.error,
        looksLikeKle: res.looksLikeKle,
        rawText: res.looksLikeKle ? rawText : undefined,
      });
      return false;
    }
    loadDocumentIntoEditor(res.document, "fit");
    showToast(`Imported "${res.document.name}"`);
    return true;
  };

  const finalizeKleImport = (res: Extract<KleImportResult, { ok: true }>) => {
    loadDocumentIntoEditor(res.document, "fit");
    const groupNote =
      res.stats.rotatedGroupCount > 0
        ? ` (${res.stats.rotatedGroupCount} rotated subgroup${res.stats.rotatedGroupCount === 1 ? "" : "s"})`
        : "";
    const rcNote =
      res.stats.ignoredSwitchRotationCount > 0
        ? ` — skipped ${res.stats.ignoredSwitchRotationCount} _rc flag${res.stats.ignoredSwitchRotationCount === 1 ? "" : "s"} (rotate keys directly)`
        : "";
    showToast(`Imported KLE layout: ${res.stats.keyCount} keys${groupNote}${rcNote}`);
  };

  const importKleText = (rawText: string) => {
    const res = importKleJson(rawText);
    if (!res.ok) {
      setPendingModal({
        type: "import-error",
        message: res.error,
      });
      return false;
    }
    finalizeKleImport(res);
    return true;
  };

  const openKleRawImportModal = () => {
    setPendingModal({ type: "import-kle-raw" });
  };

  const importKleRawText = (rawText: string): { ok: true } | { ok: false; error: string } => {
    const res = importKleRawData(rawText);
    if (!res.ok) {
      return { ok: false, error: res.error };
    }
    setPendingModal(null);
    finalizeKleImport(res);
    return { ok: true };
  };

  const exportJsonText = (): string => serializeDocument(doc());

  const exportJsonToFile = (includeTimestamp = true) => {
    const currentDoc = doc();
    const text = serializeDocument(currentDoc);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const safeName = (currentDoc.name || "keyboard")
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-");

    a.href = url;
    a.download = `${safeName}${includeTimestamp ? " " + getFormattedTimestamp() : ""}.kbplan.json`;
    a.click();
    URL.revokeObjectURL(url);
    markDocumentClean(currentDoc);
    showToast("Exported Keyboard Planner JSON");
  };

  const openKleExportModal = () => {
    setPendingModal({ type: "export-kle" });
  };

  const exportKleToFile = (options: Partial<KleExportOptions>) => {
    const currentDoc = doc();
    const res = exportKle(currentDoc, options);
    const safeName = sanitizeFilename(currentDoc.name);
    const blob = new Blob([res.json], { type: "application/json" });
    triggerBlobDownload(blob, `${safeName}.kle.json`);
    // Intentionally do NOT call markDocumentClean: KLE export is lossy and does not
    // replace saving the full-fidelity .kbplan.json project.
    showToast(`Exported KLE JSON (${res.stats.keyCount} ${res.stats.keyCount === 1 ? "key" : "keys"})`);
  };

  const copyKleRawDataToClipboard = async (
    options: Partial<KleExportOptions>,
  ): Promise<boolean> => {
    const currentDoc = doc();
    const res = exportKle(currentDoc, options);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(res.rawData);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = res.rawData;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        const copied = document.execCommand("copy");
        document.body.removeChild(textarea);
        if (!copied) throw new Error("Copy command rejected");
      }
      showToast(
        `Copied KLE raw data to clipboard (${res.stats.keyCount} ${res.stats.keyCount === 1 ? "key" : "keys"})`,
      );
      return true;
    } catch {
      showToast("Failed to copy KLE raw data to clipboard", 3600);
      return false;
    }
  };

  const requestNewProject = () => {
    guardUnsavedChanges("start a new project", () => {
      setPendingModal({ type: "new-project" });
    });
  };

  const startBlankProject = () => {
    const fresh = createEmptyDocument("Untitled Keyboard");
    setPendingModal(null);
    loadDocumentIntoEditor(fresh, "reset");
    showToast("Created new blank keyboard");
  };

  const loadPreset = async (
    presetId: string,
    mode: "grouped" | "ungrouped",
  ): Promise<boolean> => {
    const res = await loadPresetDocument(presetId);
    if (!res.ok) {
      setPendingModal({
        type: "import-error",
        message: res.error,
      });
      return false;
    }
    const nextDoc = mode === "ungrouped" ? flattenDocument(res.document) : res.document;
    setPendingModal(null);
    loadDocumentIntoEditor(nextDoc, "fit");
    showToast(`Loaded "${nextDoc.name}"${mode === "ungrouped" ? " (ungrouped)" : ""}`);
    return true;
  };

  const newDocument = startBlankProject;

  // Camera helpers
  const zoomAtScreenPoint = (
    screenX: number,
    screenY: number,
    factor: number,
  ) => {
    setCamera((cam) => {
      const nextZoom = Math.max(0.4, Math.min(24, cam.zoom * factor));
      const worldX = (screenX - cam.panX) / cam.zoom;
      const worldY = (screenY - cam.panY) / cam.zoom;
      return {
        zoom: nextZoom,
        panX: screenX - worldX * nextZoom,
        panY: screenY - worldY * nextZoom,
      };
    });
  };

  const panBy = (dxPx: number, dyPx: number) => {
    setCamera((cam) => ({
      ...cam,
      panX: cam.panX + dxPx,
      panY: cam.panY + dyPx,
    }));
  };

  const fitBoundsInViewport = (aabb: Rect2D | null, viewportW: number, viewportH: number) => {
    if (!aabb || viewportW <= 0 || viewportH <= 0) {
      setCamera({ panX: 80, panY: 80, zoom: 3.0 });
      return;
    }
    const pad = 64;
    const contentW = Math.max(19.05, aabb.maxX - aabb.minX);
    const contentH = Math.max(19.05, aabb.maxY - aabb.minY);
    const zoom = Math.max(
      0.5,
      Math.min(12, Math.min((viewportW - pad * 2) / contentW, (viewportH - pad * 2) / contentH)),
    );
    const centerX = (aabb.minX + aabb.maxX) / 2;
    const centerY = (aabb.minY + aabb.maxY) / 2;
    setCamera({
      zoom,
      panX: viewportW / 2 - centerX * zoom,
      panY: viewportH / 2 - centerY * zoom,
    });
  };

  const zoomToFit = (viewportW: number, viewportH: number) => {
    const rootBounds = scene().groups[doc().rootGroupId]?.worldAabb ?? null;
    fitBoundsInViewport(rootBounds, viewportW, viewportH);
  };

  const zoomToSelection = (viewportW: number, viewportH: number) => {
    const ids = validSelectedIds();
    if (ids.length === 0) {
      zoomToFit(viewportW, viewportH);
      return;
    }
    const s = scene();
    const d = doc();
    const aabbs: Rect2D[] = [];
    for (const id of ids) {
      const n = d.nodes[id];
      if (!n) continue;
      if (n.type === "key") {
        const k = s.keys[id];
        if (k) aabbs.push(k.unitAabb);
      } else {
        const g = s.groups[id];
        if (g?.worldAabb) aabbs.push(g.worldAabb);
      }
    }
    fitBoundsInViewport(mergeAabbs(aabbs), viewportW, viewportH);
  };

  const screenToWorldMm = (screenX: number, screenY: number): Point2D => {
    const cam = camera();
    return {
      x: (screenX - cam.panX) / cam.zoom,
      y: (screenY - cam.panY) / cam.zoom,
    };
  };

  const isSelectedOrAncestorSelected = (keyId: NodeId): boolean => {
    const sel = new Set(validSelectedIds());
    if (sel.size === 0) return false;
    const chain = getAncestorChain(doc(), keyId);
    return chain.some((n) => sel.has(n.id));
  };

  const getActiveGroupDescendantKeySet = createMemo(() => {
    return new Set(collectDescendantKeyIds(doc(), activeGroupId()));
  });

  return {
    // Reactive getters
    doc,
    scene,
    collisionReport,
    twoKeyMeasurement,
    preferences,
    activeGlobalTab,
    activeGroupId,
    isolationPath: validIsolationPath,
    selectedIds: validSelectedIds,
    hoveredNodeId,
    camera,
    cameraRequest,
    pendingModal,
    toast,
    moveMode,
    moveModePreview,
    moveModeClearance,
    canUndo,
    canRedo,
    getActiveGroupDescendantKeySet,

    // Setters & actions
    setActiveGlobalTab: (tab: GlobalTab) => {
      setMoveMode(null);
      setActiveGlobalTab(tab);
    },
    setHoveredNodeId,
    setPendingModal,
    setCamera,
    setLastCursorWorldMm,
    updatePreferences,
    updateSnapSettings,
    updatePlateGenPreferences,
    startMoveMode,
    updateMoveCursor,
    setMoveShiftFreeform,
    commitMoveMode,
    cancelMoveMode,
    showToast,
    undo,
    redo,
    selectNodes,
    toggleSelectNode,
    selectAllInActiveGroup,
    enterGroup,
    leaveGroup,
    navigateIsolationTo,
    addKey,
    addSpecialKey,
    addGroup,
    groupSelected,
    requestUngroupSelected,
    executeUngroup,
    requestDeleteSelected,
    requestDeleteNodes,
    executeDeleteNodes,
    requestReparentNode,
    requestReparentNodes,
    nudgeSelected,
    resizeSelectedKeys,
    rotateSelected,
    mirrorSelected,
    copySelected,
    pasteClipboard,
    duplicateSelected,
    mutateDocument,
    updatePcbGenSettings,
    hasUnsavedChanges,
    guardUnsavedChanges,
    importJsonText,
    importKleText,
    openKleRawImportModal,
    importKleRawText,
    exportJsonText,
    exportJsonToFile,
    openKleExportModal,
    exportKleToFile,
    copyKleRawDataToClipboard,
    requestNewProject,
    startBlankProject,
    loadPreset,
    newDocument,
    zoomAtScreenPoint,
    panBy,
    fitBoundsInViewport,
    zoomToFit,
    zoomToSelection,
    focusWorldPoint,
    screenToWorldMm,
    isSelectedOrAncestorSelected,
    isNodeEffectivelyLocked: (id: NodeId) => isNodeEffectivelyLocked(doc(), id),
  };
}

export const editorStore = createEditorStore();
export type EditorStore = typeof editorStore;
