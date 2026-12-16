import { describe, expect, it } from "vitest";
import {
  createHistoryState,
  pushHistory,
  redoHistory,
  undoHistory,
} from "../src/commands/history";
import { addKeyToGroup } from "../src/engine/operations";
import { createEmptyDocument } from "../src/model/defaults";

describe("undo/redo history stack", () => {
  it("pushes, undoes, redoes, and clears future on new branch", () => {
    const doc0 = createEmptyDocument("v0");
    const doc1 = addKeyToGroup(doc0, doc0.rootGroupId, { x: "0" }).doc;
    const doc2 = addKeyToGroup(doc1, doc1.rootGroupId, { x: "1" }).doc;

    let h = createHistoryState(doc0);
    h = pushHistory(h, doc1, "Add key 1", undefined, 1000);
    h = pushHistory(h, doc2, "Add key 2", undefined, 2000);

    expect(h.past).toHaveLength(2);
    expect(h.present).toBe(doc2);

    h = undoHistory(h);
    expect(h.present).toBe(doc1);
    expect(h.future).toHaveLength(1);

    h = redoHistory(h);
    expect(h.present).toBe(doc2);
    expect(h.future).toHaveLength(0);

    // Undo once then branch -> clears future
    h = undoHistory(h);
    const docAlt = addKeyToGroup(doc1, doc1.rootGroupId, { x: "5" }).doc;
    h = pushHistory(h, docAlt, "Branch edit", undefined, 3000);
    expect(h.present).toBe(docAlt);
    expect(h.future).toHaveLength(0);
  });

  it("coalesces rapid edits sharing the same coalesceKey within the merge window", () => {
    const doc0 = createEmptyDocument("v0");
    const doc1 = addKeyToGroup(doc0, doc0.rootGroupId, { x: "0.25" }).doc;
    const doc2 = addKeyToGroup(doc0, doc0.rootGroupId, { x: "0.5" }).doc;
    const doc3 = addKeyToGroup(doc0, doc0.rootGroupId, { x: "0.75" }).doc;

    let h = createHistoryState(doc0);
    h = pushHistory(h, doc1, "Nudge", "nudge", 1000);
    h = pushHistory(h, doc2, "Nudge", "nudge", 1150);
    h = pushHistory(h, doc3, "Nudge", "nudge", 1300);

    // All three nudges collapsed into 1 undo step returning to doc0
    expect(h.past).toHaveLength(1);
    expect(undoHistory(h).present).toBe(doc0);

    // An edit after the coalesce window starts a new entry
    const doc4 = addKeyToGroup(doc0, doc0.rootGroupId, { x: "1" }).doc;
    h = pushHistory(h, doc4, "Nudge", "nudge", 2500);
    expect(h.past).toHaveLength(2);
  });
});
