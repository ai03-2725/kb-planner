import { createEffect, createSignal, For, Show } from "solid-js";
import { formatDecimalForDisplay } from "../../engine/decimal";
import { getAncestorChain } from "../../model/resolve";
import type { GroupNode, KeyNode, NodeId } from "../../model/schema";
import { editorStore } from "../../state/editorStore";
import { PhIcon } from "../primitives/PhIcon";

export function LayerTree() {
  const [collapsed, setCollapsed] = createSignal<Record<NodeId, boolean>>({});
  const [draggedId, setDraggedId] = createSignal<NodeId | null>(null);
  const [dropTargetId, setDropTargetId] = createSignal<NodeId | null>(null);
  const rowRefs = new Map<NodeId, HTMLDivElement>();

  // Auto-expand ancestors and scroll to the newly selected item when selection changes
  createEffect(
    () => {
      const sel = editorStore.selectedIds();
      if (sel.length === 0) return null;
      const targetId = sel[sel.length - 1]!;
      const doc = editorStore.doc();
      if (!doc.nodes[targetId]) return null;
      const ancestorIds = getAncestorChain(doc, targetId)
        .slice(1)
        .map((anc) => anc.id);
      return { targetId, ancestorIds };
    },
    (info) => {
      if (!info) return;

      setCollapsed((prev) => {
        let changed = false;
        let next: Record<NodeId, boolean> | null = null;
        for (const ancId of info.ancestorIds) {
          if (prev[ancId]) {
            if (!next) next = { ...prev };
            next[ancId] = false;
            changed = true;
          }
        }
        return changed && next ? next : prev;
      });

      requestAnimationFrame(() => {
        rowRefs.get(info.targetId)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    },
  );

  const toggleCollapse = (id: NodeId) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const toggleLock = (id: NodeId, e: MouseEvent) => {
    e.stopPropagation();
    editorStore.mutateDocument((draft) => {
      const n = draft.nodes[id];
      if (!n) return;
      n.locked = !n.locked;
    }, "Toggle lock");
  };

  const sortedChildren = (group: GroupNode): NodeId[] => {
    const d = editorStore.doc();
    const subgroups: NodeId[] = [];
    const keys: NodeId[] = [];
    for (const cid of group.childIds) {
      const c = d.nodes[cid];
      if (!c) continue;
      if (c.type === "group") subgroups.push(cid);
      else keys.push(cid);
    }
    return [...subgroups, ...keys];
  };

  const getKeyLabel = (key: KeyNode): string => {
    const firstLegend = Object.values(key.legends).find((l) => l && l.text.trim() !== "")?.text;
    const dims = `${formatDecimalForDisplay(key.width, 2)}×${formatDecimalForDisplay(key.height, 2)}U`;
    return firstLegend ? `${firstLegend} (${dims})` : `Key ${dims}`;
  };

  const renderNode = (id: NodeId, depth: number) => {
    const node = () => editorStore.doc().nodes[id];
    const isSelected = () => editorStore.selectedIds().includes(id);
    const isActiveIsolation = () => editorStore.activeGroupId() === id;
    const isLockedSelf = () => Boolean(node()?.locked);
    const isLockedEffective = () => editorStore.isNodeEffectivelyLocked(id);
    const isDropTarget = () => dropTargetId() === id;

    return (
      <Show when={node()}>
        {(n) => {
          const isGroup = () => n().type === "group";
          const isRoot = () => n().parentId === null;
          const isCollapsed = () => Boolean(collapsed()[id]);

          return (
            <div>
              <div
                ref={(el) => rowRefs.set(id, el)}
                draggable={isRoot() ? "false" : "true"}
                onDragStart={(e) => {
                  if (isRoot()) return;
                  setDraggedId(id);
                  e.dataTransfer?.setData("text/plain", id);
                }}
                onDragEnd={() => {
                  setDraggedId(null);
                  setDropTargetId(null);
                }}
                onDragOver={(e) => {
                  if (!isGroup()) return;
                  const src = draggedId();
                  if (!src || src === id) return;
                  e.preventDefault();
                  setDropTargetId(id);
                }}
                onDragLeave={() => {
                  if (dropTargetId() === id) setDropTargetId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const src = draggedId();
                  setDraggedId(null);
                  setDropTargetId(null);
                  if (src && isGroup() && src !== id) {
                    editorStore.requestReparentNode(src, id);
                  }
                }}
                onClick={(e) => {
                  if (e.shiftKey || e.metaKey || e.ctrlKey) {
                    editorStore.toggleSelectNode(id);
                  } else {
                    editorStore.selectNodes([id]);
                  }
                }}
                onDblClick={() => {
                  if (isGroup()) {
                    editorStore.enterGroup(id);
                  }
                }}
                style={{ "padding-left": `${depth * 14 + 8}px` }}
                class={`group flex h-7 cursor-pointer items-center gap-1 pr-2 text-xs transition-colors select-none ${
                  isDropTarget()
                    ? "bg-selection/20 text-text ring-1 ring-inset ring-selection"
                    : isSelected()
                      ? "bg-selection-soft font-medium text-text"
                      : "text-text-secondary hover:bg-panel-hover hover:text-text"
                }`}
              >
                {/* Expand/Collapse toggle for groups */}
                <Show
                  when={isGroup()}
                  fallback={
                    <span class="inline-flex h-4 w-4 shrink-0 items-center justify-center text-text-muted/60">
                      <span class="h-1.5 w-1.5 rounded-[1px] border border-current" />
                    </span>
                  }
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleCollapse(id);
                    }}
                    class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] text-text-muted hover:bg-control-hover hover:text-text"
                  >
                    <PhIcon name={isCollapsed() ? "caret-right" : "caret-down"} size={11} />
                  </button>
                </Show>

                <Show when={isGroup()}>
                  <PhIcon
                    name="folder"
                    size={13}
                    class={isActiveIsolation() ? "text-accent" : "text-text-muted"}
                  />
                </Show>

                {/* Name */}
                <span
                  class={`flex-1 truncate ${isGroup() ? "font-medium" : ""} ${
                    isActiveIsolation() && !isRoot() ? "text-accent" : ""
                  }`}
                >
                  {isGroup() ? (n() as GroupNode).name : getKeyLabel(n() as KeyNode)}
                </span>

                {/* Active isolation indicator */}
                <Show when={isActiveIsolation() && !isRoot()}>
                  <span class="rounded bg-selection-soft px-1 text-[9px] font-semibold text-accent">
                    Active
                  </span>
                </Show>

                {/* Lock toggle */}
                <Show when={!isRoot()}>
                  <button
                    type="button"
                    title={
                      isLockedSelf()
                        ? "Unlock item"
                        : isLockedEffective()
                          ? "Locked via parent group (click to lock individually)"
                          : "Lock item (prevents accidental selection/moves on canvas)"
                    }
                    onClick={(e) => toggleLock(id, e)}
                    class={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] transition-opacity ${
                      isLockedSelf()
                        ? "text-warning opacity-100"
                        : isLockedEffective()
                          ? "text-warning/60 opacity-85"
                          : "text-text-muted opacity-0 hover:bg-control-hover hover:text-text group-hover:opacity-100"
                    }`}
                  >
                    <PhIcon
                      name={isLockedSelf() || isLockedEffective() ? "lock" : "lock-open"}
                      size={13}
                    />
                  </button>
                </Show>
              </div>

              {/* Children (subgroups first, then loose keys) */}
              <Show when={isGroup() && !isCollapsed()}>
                <For each={sortedChildren(n() as GroupNode)}>
                  {(childId) => renderNode(childId, depth + 1)}
                </For>
              </Show>
            </div>
          );
        }}
      </Show>
    );
  };

  const keyCount = () => editorStore.scene().keyList.length;

  return (
    <aside class="flex w-[231px] shrink-0 flex-col border-l border-border bg-layers">
      <div class="flex items-center justify-between border-b border-border px-3 py-2">
        <span class="text-xs font-medium text-text-muted">Layers Browser</span>
        <span class="text-[11px] font-medium tabular-nums text-text-muted">
          {keyCount()} key{keyCount() === 1 ? "" : "s"}
        </span>
      </div>
      <div class="flex-1 overflow-y-auto py-1">
        {renderNode(editorStore.doc().rootGroupId, 0)}
      </div>
    </aside>
  );
}
