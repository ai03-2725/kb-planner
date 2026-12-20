import type { ResolvedScene } from "../../engine/geometry";
import { collectDescendantKeyIds } from "../../model/resolve";
import type { GroupNode, KeyboardDocument, NodeId } from "../../model/schema";
import { collectExportKeys, sanitizeFilename } from "../../render/exportCommon";
import type { SelectOption } from "../primitives/Select";

/**
 * Resolves a valid target group ID in `doc`, falling back to `doc.rootGroupId`.
 */
export function resolveValidTargetGroupId(
  doc: KeyboardDocument,
  targetGroupId: NodeId | null,
): NodeId {
  const node = targetGroupId ? doc.nodes[targetGroupId] : undefined;
  return targetGroupId && node && node.type === "group" ? targetGroupId : doc.rootGroupId;
}

/**
 * Builds hierarchical target group `<Select>` options with live key counts
 * (reflecting manufacturing-ignored exclusion when enabled).
 */
export function buildTargetGroupOptions(
  doc: KeyboardDocument,
  scene: ResolvedScene,
  excludeIgnoredForManufacturing: boolean,
): SelectOption<NodeId>[] {
  const out: SelectOption<NodeId>[] = [];
  const visit = (id: NodeId, depth: number) => {
    const node = doc.nodes[id];
    if (!node || node.type !== "group") return;
    const totalCount = collectDescendantKeyIds(doc, id).length;
    const includedCount = excludeIgnoredForManufacturing
      ? collectExportKeys(doc, scene, id, false, true).keys.length
      : totalCount;
    const keyLabel =
      excludeIgnoredForManufacturing && includedCount !== totalCount
        ? `${includedCount}/${totalCount} keys`
        : `${includedCount} ${includedCount === 1 ? "key" : "keys"}`;
    const prefix = depth === 0 ? "" : "— ".repeat(depth);
    const suffix = depth === 0 ? ` (Whole Keyboard, ${keyLabel})` : ` (${keyLabel})`;
    out.push({ value: id, label: `${prefix}${node.name}${suffix}` });
    for (const cid of node.childIds) {
      if (doc.nodes[cid]?.type === "group") visit(cid, depth + 1);
    }
  };
  visit(doc.rootGroupId, 0);
  return out;
}

/**
 * Computes a sanitized base filename for the selected document / subgroup.
 */
export function getExportBaseFilename(doc: KeyboardDocument, targetGroupId: NodeId): string {
  const grp = doc.nodes[targetGroupId] as GroupNode | undefined;
  const base = sanitizeFilename(doc.name);
  if (!grp || grp.parentId === null) return base;
  return `${base}-${sanitizeFilename(grp.name)}`;
}

/**
 * Formats the live preview header key count summary.
 */
export function formatKeyCountSummary(includedCount: number, totalCount: number): string {
  const noun = includedCount === 1 ? "key" : "keys";
  if (includedCount < totalCount) {
    return `${includedCount} ${noun} (${totalCount - includedCount} excluded)`;
  }
  return `${includedCount} ${noun} in target group`;
}
