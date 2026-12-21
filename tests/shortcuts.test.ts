import { describe, expect, it } from "vitest";
import { resolveArrowShortcut, type ArrowShortcutEvent } from "../src/state/arrowShortcuts";

const PREFS = {
  nudgeStepU: "0.25",
  fineNudgeStepU: "0.05",
};

function makeEvent(
  key: string,
  mods: Partial<Omit<ArrowShortcutEvent, "key">> = {},
): ArrowShortcutEvent {
  return {
    key,
    metaKey: mods.metaKey ?? false,
    ctrlKey: mods.ctrlKey ?? false,
    shiftKey: mods.shiftKey ?? false,
    altKey: mods.altKey ?? false,
  };
}

describe("arrow key shortcut resolution", () => {
  it("returns null for non-arrow keys", () => {
    expect(resolveArrowShortcut(makeEvent("a"), PREFS, true)).toBeNull();
    expect(resolveArrowShortcut(makeEvent("Enter", { shiftKey: true }), PREFS, true)).toBeNull();
  });

  it("nudges by default step on plain arrows and fine step on Alt+arrows", () => {
    expect(resolveArrowShortcut(makeEvent("ArrowLeft"), PREFS, true)).toEqual({
      type: "nudge",
      dx: "-0.25",
      dy: "0",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowRight"), PREFS, true)).toEqual({
      type: "nudge",
      dx: "0.25",
      dy: "0",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowUp", { altKey: true }), PREFS, true)).toEqual({
      type: "nudge",
      dx: "0",
      dy: "-0.05",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowDown", { altKey: true }), PREFS, true)).toEqual({
      type: "nudge",
      dx: "0",
      dy: "0.05",
      preventDefault: true,
    });
  });

  it("nudges by 1U on Ctrl/Cmd+arrows and always prevents default even without selection", () => {
    expect(resolveArrowShortcut(makeEvent("ArrowLeft", { metaKey: true }), PREFS, true)).toEqual({
      type: "nudge",
      dx: "-1",
      dy: "0",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowRight", { ctrlKey: true }), PREFS, true)).toEqual({
      type: "nudge",
      dx: "1",
      dy: "0",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowUp", { metaKey: true }), PREFS, true)).toEqual({
      type: "nudge",
      dx: "0",
      dy: "-1",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowDown", { ctrlKey: true }), PREFS, true)).toEqual({
      type: "nudge",
      dx: "0",
      dy: "1",
      preventDefault: true,
    });

    // Prevents browser Back/Forward even when nothing is selected
    expect(resolveArrowShortcut(makeEvent("ArrowLeft", { metaKey: true }), PREFS, false)).toEqual({
      type: "noop",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowRight", { ctrlKey: true }), PREFS, false)).toEqual({
      type: "noop",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowLeft", { altKey: true }), PREFS, false)).toEqual({
      type: "noop",
      preventDefault: true,
    });
  });

  it("resizes keys by default step on Shift+arrows and fine step on Shift+Alt+arrows", () => {
    expect(resolveArrowShortcut(makeEvent("ArrowRight", { shiftKey: true }), PREFS, true)).toEqual({
      type: "resize",
      dw: "0.25",
      dh: "0",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowLeft", { shiftKey: true }), PREFS, true)).toEqual({
      type: "resize",
      dw: "-0.25",
      dh: "0",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowDown", { shiftKey: true }), PREFS, true)).toEqual({
      type: "resize",
      dw: "0",
      dh: "0.25",
      preventDefault: true,
    });
    expect(resolveArrowShortcut(makeEvent("ArrowUp", { shiftKey: true }), PREFS, true)).toEqual({
      type: "resize",
      dw: "0",
      dh: "-0.25",
      preventDefault: true,
    });

    // Shift + Alt -> fine step resize
    expect(
      resolveArrowShortcut(makeEvent("ArrowRight", { shiftKey: true, altKey: true }), PREFS, true),
    ).toEqual({
      type: "resize",
      dw: "0.05",
      dh: "0",
      preventDefault: true,
    });
    expect(
      resolveArrowShortcut(makeEvent("ArrowUp", { shiftKey: true, altKey: true }), PREFS, true),
    ).toEqual({
      type: "resize",
      dw: "0",
      dh: "-0.05",
      preventDefault: true,
    });
  });

  it("treats ambiguous Ctrl/Cmd + Shift/Alt arrow combinations as no-ops with preventDefault", () => {
    const ambiguous = [
      { metaKey: true, shiftKey: true },
      { ctrlKey: true, shiftKey: true },
      { metaKey: true, altKey: true },
      { ctrlKey: true, altKey: true },
      { metaKey: true, shiftKey: true, altKey: true },
      { ctrlKey: true, shiftKey: true, altKey: true },
    ];

    for (const mods of ambiguous) {
      for (const hasSelection of [true, false]) {
        expect(resolveArrowShortcut(makeEvent("ArrowLeft", mods), PREFS, hasSelection)).toEqual({
          type: "noop",
          preventDefault: true,
        });
      }
    }
  });
});
