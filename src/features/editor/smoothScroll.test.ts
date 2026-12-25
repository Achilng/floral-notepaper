import { describe, expect, test } from "vitest";
import {
  clampScrollOffset,
  easeOutCubic,
  normalizeWheelDelta,
  smoothScrollDuration,
} from "./smoothScroll";

describe("smooth scroll helpers", () => {
  test("normalizes pixel, line and page wheel deltas", () => {
    expect(normalizeWheelDelta(120, 0, 600)).toBe(120);
    expect(normalizeWheelDelta(3, 1, 600)).toBe(48);
    expect(normalizeWheelDelta(1, 2, 600)).toBe(600);
  });

  test("eases out cubically and clamps progress", () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(0.5)).toBeCloseTo(0.875);
    expect(easeOutCubic(1)).toBe(1);
    expect(easeOutCubic(-1)).toBe(0);
    expect(easeOutCubic(2)).toBe(1);
  });

  test("clamps scroll targets within the scrollable range", () => {
    expect(clampScrollOffset(-20, 100)).toBe(0);
    expect(clampScrollOffset(40, 100)).toBe(40);
    expect(clampScrollOffset(180, 100)).toBe(100);
    expect(clampScrollOffset(10, -5)).toBe(0);
  });

  test("scales animation duration with distance and keeps it bounded", () => {
    expect(smoothScrollDuration(0)).toBe(160);
    expect(smoothScrollDuration(100)).toBe(160);
    expect(smoothScrollDuration(200)).toBeCloseTo(190);
    expect(smoothScrollDuration(2000)).toBe(360);
  });
});
