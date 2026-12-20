import {
  DEFAULT_ZOOM_SENSITIVITY,
  MAX_ZOOM_SENSITIVITY,
  MIN_ZOOM_SENSITIVITY,
  ZOOM_SENSITIVITY_STEP,
} from "../model/defaults";

export {
  DEFAULT_ZOOM_SENSITIVITY,
  MAX_ZOOM_SENSITIVITY,
  MIN_ZOOM_SENSITIVITY,
  ZOOM_SENSITIVITY_STEP,
};

/** Base zoom multiplier per normalized 100px scroll step at 1.0x sensitivity. */
export const BASE_ZOOM_FACTOR_PER_100PX = 1.12;
/** Pixel equivalent per line for DOM_DELTA_LINE (e.g. Firefox mouse wheel ~3 lines ≈ 99px). */
export const WHEEL_LINE_HEIGHT_PX = 33;
/** Fallback pixel equivalent for DOM_DELTA_PAGE when viewport height is unavailable. */
export const WHEEL_DEFAULT_PAGE_HEIGHT_PX = 800;
/** Multiplier for browser-synthesized trackpad pinch wheel events (ctrlKey === true). */
export const PINCH_ZOOM_MULTIPLIER = 3.5;
/** Maximum per-event normalized delta in pixels to prevent extreme single-event jumps. */
export const MAX_WHEEL_DELTA_PX = 300;

export interface WheelZoomInput {
  deltaY: number;
  deltaMode: number;
  ctrlKey?: boolean;
  viewportHeight?: number;
}

/**
 * Validates, clamps, and snaps a zoom sensitivity value to 0.1 increments
 * within [MIN_ZOOM_SENSITIVITY, MAX_ZOOM_SENSITIVITY].
 */
export function clampZoomSensitivity(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_ZOOM_SENSITIVITY;
  }
  const clamped = Math.min(MAX_ZOOM_SENSITIVITY, Math.max(MIN_ZOOM_SENSITIVITY, value));
  return Math.round(clamped * 10) / 10;
}

/**
 * Normalizes a browser WheelEvent's deltaY across pixel, line, and page modes
 * into a clamped pixel-equivalent scroll delta.
 */
export function normalizeWheelDeltaPx(input: WheelZoomInput): number {
  if (!Number.isFinite(input.deltaY) || input.deltaY === 0) {
    return 0;
  }

  let deltaPx: number;
  if (input.deltaMode === 1) {
    // DOM_DELTA_LINE
    deltaPx = input.deltaY * WHEEL_LINE_HEIGHT_PX;
  } else if (input.deltaMode === 2) {
    // DOM_DELTA_PAGE
    const pageHeight =
      input.viewportHeight !== undefined &&
      Number.isFinite(input.viewportHeight) &&
      input.viewportHeight > 0
        ? input.viewportHeight
        : WHEEL_DEFAULT_PAGE_HEIGHT_PX;
    deltaPx = input.deltaY * pageHeight;
  } else {
    // DOM_DELTA_PIXEL (0)
    deltaPx = input.deltaY;
  }

  if (input.ctrlKey) {
    deltaPx *= PINCH_ZOOM_MULTIPLIER;
  }

  return Math.max(-MAX_WHEEL_DELTA_PX, Math.min(MAX_WHEEL_DELTA_PX, deltaPx));
}

/**
 * Computes a scale-invariant, reversible exponential zoom factor from a wheel
 * event and user sensitivity multiplier.
 */
export function computeWheelZoomFactor(
  input: WheelZoomInput,
  sensitivity: number = DEFAULT_ZOOM_SENSITIVITY,
): number {
  const deltaPx = normalizeWheelDeltaPx(input);
  if (deltaPx === 0) return 1;

  const clampedSensitivity = clampZoomSensitivity(sensitivity);
  return Math.pow(BASE_ZOOM_FACTOR_PER_100PX, (-deltaPx / 100) * clampedSensitivity);
}
