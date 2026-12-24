import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";

/**
 * 检测容器宽度是否达到宽屏阈值（默认 840px，Material 3 Expanded 断点）。
 *
 * 用 ResizeObserver 监听「容器」宽度（而非 window.innerWidth），
 * 这样在 Android 分屏 / 悬浮窗 / 折叠屏展开时，判断依据是「组件实际可用
 * 空间」而不是「屏幕视口」——正是 Container Queries 的思路。
 *
 * 旧 WebView 无 ResizeObserver 时降级为 matchMedia（视口宽度）。
 */
export function useContainerWidth<T extends HTMLElement>(
  thresholdPx = 840,
): [RefObject<T | null>, boolean] {
  const ref = useRef<T | null>(null);
  const [isWide, setIsWide] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (typeof ResizeObserver === "undefined") {
      const mq = window.matchMedia(`(min-width: ${thresholdPx}px)`);
      const update = () => setIsWide(mq.matches);
      update();
      mq.addEventListener("change", update);
      return () => mq.removeEventListener("change", update);
    }

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setIsWide(entry.contentRect.width >= thresholdPx);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [thresholdPx]);

  return [ref, isWide];
}
