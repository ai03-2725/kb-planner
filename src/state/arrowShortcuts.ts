import { D, toDecimalStr } from "../engine/decimal";
import type { DecimalStr } from "../model/schema";

export interface ArrowShortcutEvent {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

export interface ArrowStepPreferences {
  nudgeStepU: DecimalStr;
  fineNudgeStepU: DecimalStr;
}

export type ArrowShortcutResolution =
  | { type: "nudge"; dx: DecimalStr; dy: DecimalStr; preventDefault: boolean }
  | { type: "resize"; dw: DecimalStr; dh: DecimalStr; preventDefault: boolean }
  | { type: "noop"; preventDefault: boolean };

/**
 * Resolves arrow-key shortcuts:
 * - Arrow / Alt+Arrow -> nudge by default step / fine step
 * - Ctrl/Cmd+Arrow -> nudge by 1U step (always prevents default to block browser Back/Forward)
 * - Shift+Arrow / Shift+Alt+Arrow -> resize selected key(s) by default step / fine step
 * - Ctrl/Cmd+Shift+Arrow / Ctrl/Cmd+Alt+Arrow / Ctrl/Cmd+Shift+Alt+Arrow -> no-op (prevents default)
 */
export function resolveArrowShortcut(
  e: ArrowShortcutEvent,
  prefs: ArrowStepPreferences,
  hasSelection: boolean,
): ArrowShortcutResolution | null {
  if (
    e.key !== "ArrowLeft" &&
    e.key !== "ArrowRight" &&
    e.key !== "ArrowUp" &&
    e.key !== "ArrowDown"
  ) {
    return null;
  }

  const mod = e.metaKey || e.ctrlKey;

  // Ctrl/Cmd + arrow combinations: always prevent default (blocks browser Back/Forward)
  if (mod) {
    if (e.shiftKey || e.altKey || !hasSelection) {
      return { type: "noop", preventDefault: true };
    }
    const dx = e.key === "ArrowLeft" ? "-1" : e.key === "ArrowRight" ? "1" : "0";
    const dy = e.key === "ArrowUp" ? "-1" : e.key === "ArrowDown" ? "1" : "0";
    return { type: "nudge", dx, dy, preventDefault: true };
  }

  // Without a selection, still block Alt+Arrow browser Back/Forward (Windows/Linux)
  if (!hasSelection) {
    return { type: "noop", preventDefault: e.altKey };
  }

  const step = e.altKey ? D(prefs.fineNudgeStepU) : D(prefs.nudgeStepU);
  const negStep = toDecimalStr(step.neg());
  const posStep = toDecimalStr(step);

  // Shift + Arrow / Shift + Alt + Arrow -> resize key(s)
  if (e.shiftKey) {
    const dw = e.key === "ArrowLeft" ? negStep : e.key === "ArrowRight" ? posStep : "0";
    const dh = e.key === "ArrowUp" ? negStep : e.key === "ArrowDown" ? posStep : "0";
    return { type: "resize", dw, dh, preventDefault: true };
  }

  // Plain Arrow / Alt + Arrow -> nudge
  const dx = e.key === "ArrowLeft" ? negStep : e.key === "ArrowRight" ? posStep : "0";
  const dy = e.key === "ArrowUp" ? negStep : e.key === "ArrowDown" ? posStep : "0";
  return { type: "nudge", dx, dy, preventDefault: true };
}
