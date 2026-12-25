import { describe, expect, test } from "vitest";
import {
  clampEditorFontSize,
  EDITOR_FONT_SIZE_MAX,
  EDITOR_FONT_SIZE_MIN,
  WHEEL_ZOOM_THRESHOLD,
  zoomDirectionFromWheelDelta,
} from "./editorZoom";

describe("editor zoom helpers", () => {
  test("clamps font sizes to the supported editor range", () => {
    expect(clampEditorFontSize(4)).toBe(EDITOR_FONT_SIZE_MIN);
    expect(clampEditorFontSize(16.4)).toBe(16);
    expect(clampEditorFontSize(99)).toBe(EDITOR_FONT_SIZE_MAX);
    expect(clampEditorFontSize(Number.NaN)).toBe(EDITOR_FONT_SIZE_MIN);
  });

  test("wheel up (negative delta) zooms in and wheel down zooms out", () => {
    expect(zoomDirectionFromWheelDelta(-WHEEL_ZOOM_THRESHOLD)).toBe(1);
    expect(zoomDirectionFromWheelDelta(WHEEL_ZOOM_THRESHOLD)).toBe(-1);
  });

  test("ignores accumulated deltas below the threshold", () => {
    expect(zoomDirectionFromWheelDelta(0)).toBe(0);
    expect(zoomDirectionFromWheelDelta(WHEEL_ZOOM_THRESHOLD - 1)).toBe(0);
    expect(zoomDirectionFromWheelDelta(-(WHEEL_ZOOM_THRESHOLD - 1))).toBe(0);
  });
});
