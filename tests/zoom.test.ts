import { describe, expect, it } from "vitest";
import {
  BASE_ZOOM_FACTOR_PER_100PX,
  DEFAULT_ZOOM_SENSITIVITY,
  MAX_WHEEL_DELTA_PX,
  MAX_ZOOM_SENSITIVITY,
  MIN_ZOOM_SENSITIVITY,
  PINCH_ZOOM_MULTIPLIER,
  WHEEL_LINE_HEIGHT_PX,
  clampZoomSensitivity,
  computeWheelZoomFactor,
  normalizeWheelDeltaPx,
} from "../src/state/zoom";

describe("wheel zoom sensitivity and normalization", () => {
  it("clamps, rounds to 0.1 steps, and falls back to default for invalid sensitivities", () => {
    expect(clampZoomSensitivity(undefined)).toBe(DEFAULT_ZOOM_SENSITIVITY);
    expect(clampZoomSensitivity(null)).toBe(DEFAULT_ZOOM_SENSITIVITY);
    expect(clampZoomSensitivity(Number.NaN)).toBe(DEFAULT_ZOOM_SENSITIVITY);
    expect(clampZoomSensitivity(Number.POSITIVE_INFINITY)).toBe(DEFAULT_ZOOM_SENSITIVITY);
    expect(clampZoomSensitivity("1.2")).toBe(DEFAULT_ZOOM_SENSITIVITY);

    expect(clampZoomSensitivity(0)).toBe(MIN_ZOOM_SENSITIVITY);
    expect(clampZoomSensitivity(-1)).toBe(MIN_ZOOM_SENSITIVITY);
    expect(clampZoomSensitivity(0.1)).toBe(0.1);
    expect(clampZoomSensitivity(0.14)).toBe(0.1);
    expect(clampZoomSensitivity(0.16)).toBe(0.2);
    expect(clampZoomSensitivity(1.0)).toBe(1.0);
    expect(clampZoomSensitivity(2.0)).toBe(MAX_ZOOM_SENSITIVITY);
    expect(clampZoomSensitivity(5.5)).toBe(MAX_ZOOM_SENSITIVITY);
  });

  it("ignores zero or non-finite deltaY (e.g. horizontal-only trackpad scroll)", () => {
    expect(normalizeWheelDeltaPx({ deltaY: 0, deltaMode: 0 })).toBe(0);
    expect(computeWheelZoomFactor({ deltaY: 0, deltaMode: 0 }, 1.0)).toBe(1);
    expect(computeWheelZoomFactor({ deltaY: Number.NaN, deltaMode: 0 }, 1.0)).toBe(1);
  });

  it("matches the baseline 1.12x factor for a 100px mouse notch at 1.0x sensitivity", () => {
    const zoomIn = computeWheelZoomFactor({ deltaY: -100, deltaMode: 0 }, 1.0);
    const zoomOut = computeWheelZoomFactor({ deltaY: 100, deltaMode: 0 }, 1.0);

    expect(zoomIn).toBeCloseTo(BASE_ZOOM_FACTOR_PER_100PX, 10);
    expect(zoomOut).toBeCloseTo(1 / BASE_ZOOM_FACTOR_PER_100PX, 10);
    expect(zoomIn * zoomOut).toBeCloseTo(1, 10);
  });

  it("is event-splitting invariant so small trackpad ticks match one equivalent wheel notch", () => {
    const singleNotch = computeWheelZoomFactor({ deltaY: -100, deltaMode: 0 }, 1.0);
    const smallTick = computeWheelZoomFactor({ deltaY: -4, deltaMode: 0 }, 1.0);

    expect(Math.pow(smallTick, 25)).toBeCloseTo(singleNotch, 10);
  });

  it("normalizes DOM_DELTA_LINE and DOM_DELTA_PAGE modes and clamps extreme spikes", () => {
    expect(normalizeWheelDeltaPx({ deltaY: -3, deltaMode: 1 })).toBe(-3 * WHEEL_LINE_HEIGHT_PX);
    expect(normalizeWheelDeltaPx({ deltaY: 1, deltaMode: 2, viewportHeight: 500 })).toBe(
      MAX_WHEEL_DELTA_PX,
    );
    expect(normalizeWheelDeltaPx({ deltaY: -1, deltaMode: 2, viewportHeight: 200 })).toBe(-200);
    expect(normalizeWheelDeltaPx({ deltaY: -1000, deltaMode: 0 })).toBe(-MAX_WHEEL_DELTA_PX);
    expect(normalizeWheelDeltaPx({ deltaY: 1000, deltaMode: 0 })).toBe(MAX_WHEEL_DELTA_PX);
  });

  it("applies pinch multiplier when ctrlKey is pressed while still respecting clamp", () => {
    expect(normalizeWheelDeltaPx({ deltaY: -10, deltaMode: 0, ctrlKey: true })).toBeCloseTo(
      -10 * PINCH_ZOOM_MULTIPLIER,
      10,
    );
    expect(normalizeWheelDeltaPx({ deltaY: -200, deltaMode: 0, ctrlKey: true })).toBe(
      -MAX_WHEEL_DELTA_PX,
    );
  });

  it("scales zoom magnitude exponentially across the 0.1x to 2.0x sensitivity range", () => {
    const atMin = computeWheelZoomFactor({ deltaY: -100, deltaMode: 0 }, 0.1);
    const atDefault = computeWheelZoomFactor({ deltaY: -100, deltaMode: 0 }, 1.0);
    const atMax = computeWheelZoomFactor({ deltaY: -100, deltaMode: 0 }, 2.0);

    expect(atMin).toBeCloseTo(Math.pow(BASE_ZOOM_FACTOR_PER_100PX, 0.1), 10);
    expect(atDefault).toBeCloseTo(BASE_ZOOM_FACTOR_PER_100PX, 10);
    expect(atMax).toBeCloseTo(Math.pow(BASE_ZOOM_FACTOR_PER_100PX, 2.0), 10);
    expect(atMin).toBeLessThan(atDefault);
    expect(atDefault).toBeLessThan(atMax);
  });
});
