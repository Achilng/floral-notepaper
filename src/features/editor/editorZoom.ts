import { useEffect, useRef } from "react";
import type { RefObject } from "react";

export const EDITOR_FONT_SIZE_MIN = 8;
export const EDITOR_FONT_SIZE_MAX = 30;
export const WHEEL_ZOOM_THRESHOLD = 100;
const WHEEL_ZOOM_RESET_MS = 300;

export function clampEditorFontSize(value: number): number {
  if (!Number.isFinite(value)) return EDITOR_FONT_SIZE_MIN;
  return Math.min(EDITOR_FONT_SIZE_MAX, Math.max(EDITOR_FONT_SIZE_MIN, Math.round(value)));
}

export function zoomDirectionFromWheelDelta(accumulatedDelta: number): -1 | 0 | 1 {
  if (accumulatedDelta <= -WHEEL_ZOOM_THRESHOLD) return 1;
  if (accumulatedDelta >= WHEEL_ZOOM_THRESHOLD) return -1;
  return 0;
}

function normalizeZoomWheelDelta(delta: number, deltaMode: number): number {
  if (deltaMode === 1) return delta * 16;
  if (deltaMode === 2) return delta * window.innerHeight;
  return delta;
}

// 按住 Ctrl（macOS 也接受 Cmd）+ 滚轮调整编辑器字号；通过累计阈值过滤触控板
// 的小幅滚动，鼠标滚轮一格稳定缩放一级。
export function useCtrlWheelZoom<T extends HTMLElement>(
  textareaRef: RefObject<T | null>,
  active: boolean,
  enabled: boolean,
  onZoom: (direction: 1 | -1) => void,
  remountKey: unknown = null,
) {
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  useEffect(() => {
    if (!active) return undefined;
    const textarea = textareaRef.current;
    if (!textarea) return undefined;

    let accumulated = 0;
    let resetTimer: number | undefined;

    const handleWheel = (event: WheelEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      // 即使功能关闭也拦截 Ctrl+滚轮，避免 WebView 整页缩放
      event.preventDefault();
      event.stopPropagation();
      if (!enabledRef.current) return;

      if (event.deltaY === 0) return;
      accumulated += normalizeZoomWheelDelta(event.deltaY, event.deltaMode);

      if (resetTimer !== undefined) window.clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => {
        accumulated = 0;
        resetTimer = undefined;
      }, WHEEL_ZOOM_RESET_MS);

      const direction = zoomDirectionFromWheelDelta(accumulated);
      if (direction !== 0) {
        accumulated = 0;
        onZoomRef.current(direction);
      }
    };

    textarea.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      textarea.removeEventListener("wheel", handleWheel);
      if (resetTimer !== undefined) window.clearTimeout(resetTimer);
    };
  }, [active, remountKey, textareaRef]);
}
