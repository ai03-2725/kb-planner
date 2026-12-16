import { D, toDecimalStr } from "../engine/decimal";
import { editorStore } from "./editorStore";

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

/**
 * Installs global cross-platform (Cmd on macOS, Ctrl on Windows/Linux) keyboard shortcuts.
 * Returns a cleanup disposer.
 */
export function registerGlobalShortcuts(): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    // Do not intercept shortcuts while a modal is open or user is typing in a field
    if (editorStore.pendingModal() !== null) return;
    if (editorStore.activeGlobalTab() !== "editor") return;
    if (isEditableTarget(e.target)) return;

    const mod = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();

    // Move Mode active intercepts
    if (editorStore.moveMode() !== null) {
      if (e.key === "Shift") {
        editorStore.setMoveShiftFreeform(true);
        return;
      }
      if (e.key === "Escape" || (!mod && key === "m")) {
        e.preventDefault();
        editorStore.cancelMoveMode();
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        editorStore.commitMoveMode();
        return;
      }
      return;
    }

    // M hotkey -> enter Move mode
    if (!mod && key === "m") {
      e.preventDefault();
      editorStore.startMoveMode();
      return;
    }

    // R / Shift+R -> rotate selected keys & subgroups CW / CCW by angle step
    if (!mod && !e.altKey && key === "r") {
      e.preventDefault();
      const step = D(editorStore.preferences().angleStepDeg);
      const delta = e.shiftKey ? toDecimalStr(step.neg()) : toDecimalStr(step);
      editorStore.rotateSelected(delta);
      return;
    }

    if (mod) {
      if (key === "a" && !e.shiftKey) {
        e.preventDefault();
        editorStore.selectAllInActiveGroup();
        return;
      }
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        editorStore.undo();
        return;
      }
      if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault();
        editorStore.redo();
        return;
      }
      if (key === "g" && !e.shiftKey) {
        e.preventDefault();
        editorStore.groupSelected();
        return;
      }
      if (key === "g" && e.shiftKey) {
        e.preventDefault();
        editorStore.requestUngroupSelected();
        return;
      }
      if (key === "c") {
        e.preventDefault();
        editorStore.copySelected();
        return;
      }
      if (key === "v") {
        e.preventDefault();
        editorStore.pasteClipboard();
        return;
      }
      if (key === "d") {
        e.preventDefault();
        editorStore.duplicateSelected();
        return;
      }
      return;
    }

    // Arrow-key nudging (Step / Shift=1U / Alt=Fine step)
    if (
      e.key === "ArrowLeft" ||
      e.key === "ArrowRight" ||
      e.key === "ArrowUp" ||
      e.key === "ArrowDown"
    ) {
      if (editorStore.selectedIds().length === 0) return;
      e.preventDefault();
      const prefs = editorStore.preferences();
      const step = e.shiftKey
        ? D("1")
        : e.altKey
          ? D(prefs.fineNudgeStepU)
          : D(prefs.nudgeStepU);
      const negStep = toDecimalStr(step.neg());
      const posStep = toDecimalStr(step);

      if (e.key === "ArrowLeft") editorStore.nudgeSelected(negStep, "0");
      else if (e.key === "ArrowRight") editorStore.nudgeSelected(posStep, "0");
      else if (e.key === "ArrowUp") editorStore.nudgeSelected("0", negStep);
      else if (e.key === "ArrowDown") editorStore.nudgeSelected("0", posStep);
      return;
    }

    // Enter -> enter selected subgroup
    if (e.key === "Enter") {
      const sel = editorStore.selectedIds();
      if (sel.length === 1) {
        const node = editorStore.doc().nodes[sel[0]!];
        if (node?.type === "group") {
          e.preventDefault();
          editorStore.enterGroup(node.id);
        }
      }
      return;
    }

    // Escape -> move up one group in isolation mode, or clear selection
    if (e.key === "Escape") {
      if (editorStore.isolationPath().length > 1) {
        e.preventDefault();
        editorStore.leaveGroup();
      } else if (editorStore.selectedIds().length > 0) {
        e.preventDefault();
        editorStore.selectNodes([]);
      }
      return;
    }

    // Delete / Backspace -> delete selected
    if (e.key === "Delete" || e.key === "Backspace") {
      if (editorStore.selectedIds().length > 0) {
        e.preventDefault();
        editorStore.requestDeleteSelected();
      }
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (e.key === "Shift" && editorStore.moveMode() !== null) {
      editorStore.setMoveShiftFreeform(false);
    }
  };

  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  return () => {
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
  };
}
