import { useEffect } from "react";

export const SMOOTH_SCROLL_ATTRIBUTE = "data-smooth-scroll";
export const SMOOTH_SCROLL_SELECTOR = `[${SMOOTH_SCROLL_ATTRIBUTE}="true"]`;

const LINE_HEIGHT_PX = 16;

export function normalizeWheelDelta(delta: number, deltaMode: number, pageSize: number): number {
  if (deltaMode === 1) return delta * LINE_HEIGHT_PX;
  if (deltaMode === 2) return delta * pageSize;
  return delta;
}

export function easeOutCubic(progress: number): number {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - (1 - clamped) ** 3;
}

export function clampScrollOffset(value: number, max: number): number {
  return Math.min(Math.max(value, 0), Math.max(0, max));
}

export function smoothScrollDuration(distance: number): number {
  return Math.min(360, Math.max(160, 120 + Math.abs(distance) * 0.35));
}

interface ScrollAnimation {
  frame: number;
  startTop: number;
  startLeft: number;
  targetTop: number;
  targetLeft: number;
  startTime: number;
  duration: number;
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

function nodeCanScroll(node: HTMLElement, axis: "x" | "y", delta: number): boolean {
  if (axis === "y") {
    const max = node.scrollHeight - node.clientHeight;
    if (max <= 0.5) return false;
    return delta < 0 ? node.scrollTop > 0.5 : node.scrollTop < max - 0.5;
  }

  const max = node.scrollWidth - node.clientWidth;
  if (max <= 0.5) return false;
  return delta < 0 ? node.scrollLeft > 0.5 : node.scrollLeft < max - 0.5;
}

function hasScrollableInnerAncestor(
  target: Element,
  boundary: HTMLElement,
  axis: "x" | "y",
  delta: number,
): boolean {
  let node: HTMLElement | null = target instanceof HTMLElement ? target : null;

  while (node && node !== boundary) {
    if (nodeCanScroll(node, axis, delta)) {
      return true;
    }
    node = node.parentElement;
  }

  return false;
}

function findSmoothContainer(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const container = target.closest(SMOOTH_SCROLL_SELECTOR);
  return container instanceof HTMLElement ? container : null;
}

export function attachGlobalSmoothScrolling(): () => void {
  if (prefersReducedMotion()) return () => undefined;

  const animations = new WeakMap<HTMLElement, ScrollAnimation>();
  const activeContainers = new Set<HTMLElement>();

  const cancelAnimation = (container: HTMLElement) => {
    const animation = animations.get(container);
    if (!animation) return;
    window.cancelAnimationFrame(animation.frame);
    animations.delete(container);
    activeContainers.delete(container);
  };

  const handleWheel = (event: WheelEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
    if (event.deltaY === 0 && event.deltaX === 0) return;

    const target = event.target;
    if (!(target instanceof Element)) return;
    const container = findSmoothContainer(target);
    if (!container) return;

    const maxTop = container.scrollHeight - container.clientHeight;
    const maxLeft = container.scrollWidth - container.clientWidth;
    const pageHeight = container.clientHeight || window.innerHeight;
    const pageWidth = container.clientWidth || window.innerWidth;
    const deltaX = normalizeWheelDelta(event.deltaX, event.deltaMode, pageWidth);
    let deltaY = normalizeWheelDelta(event.deltaY, event.deltaMode, pageHeight);
    let nextDeltaX = deltaX;

    // Shift + 滚轮按水平方向滚动
    if (event.shiftKey && nextDeltaX === 0) {
      nextDeltaX = deltaY;
      deltaY = 0;
    }

    const canScrollY = deltaY !== 0 && maxTop > 0.5;
    const canScrollX = nextDeltaX !== 0 && maxLeft > 0.5;
    if (!canScrollY && !canScrollX) return;

    if (canScrollY && hasScrollableInnerAncestor(target, container, "y", deltaY)) return;
    if (canScrollX && hasScrollableInnerAncestor(target, container, "x", nextDeltaX)) return;

    event.preventDefault();

    const running = animations.get(container);
    const targetTop = canScrollY
      ? clampScrollOffset((running?.targetTop ?? container.scrollTop) + deltaY, maxTop)
      : container.scrollTop;
    const targetLeft = canScrollX
      ? clampScrollOffset((running?.targetLeft ?? container.scrollLeft) + nextDeltaX, maxLeft)
      : container.scrollLeft;

    const startTop = container.scrollTop;
    const startLeft = container.scrollLeft;
    const distance = Math.hypot(targetTop - startTop, targetLeft - startLeft);
    if (distance < 0.5) {
      cancelAnimation(container);
      return;
    }

    cancelAnimation(container);

    const animation: ScrollAnimation = {
      frame: 0,
      startTop,
      startLeft,
      targetTop,
      targetLeft,
      startTime: performance.now(),
      duration: smoothScrollDuration(distance),
    };

    const tick = (now: number) => {
      if (animations.get(container) !== animation) return;
      const progress = Math.min(1, (now - animation.startTime) / animation.duration);
      const eased = easeOutCubic(progress);
      container.scrollTop = animation.startTop + (animation.targetTop - animation.startTop) * eased;
      container.scrollLeft =
        animation.startLeft + (animation.targetLeft - animation.startLeft) * eased;

      if (progress < 1) {
        animation.frame = window.requestAnimationFrame(tick);
      } else {
        animations.delete(container);
        activeContainers.delete(container);
      }
    };

    animations.set(container, animation);
    activeContainers.add(container);
    animation.frame = window.requestAnimationFrame(tick);
  };

  const cancelFromUserInput = (event: Event) => {
    const container = findSmoothContainer(event.target);
    if (container) cancelAnimation(container);
  };

  window.addEventListener("wheel", handleWheel, { passive: false, capture: true });
  window.addEventListener("pointerdown", cancelFromUserInput, true);
  window.addEventListener("touchstart", cancelFromUserInput, true);
  window.addEventListener("keydown", cancelFromUserInput, true);

  return () => {
    window.removeEventListener("wheel", handleWheel, true);
    window.removeEventListener("pointerdown", cancelFromUserInput, true);
    window.removeEventListener("touchstart", cancelFromUserInput, true);
    window.removeEventListener("keydown", cancelFromUserInput, true);
    for (const container of activeContainers) {
      const animation = animations.get(container);
      if (animation) window.cancelAnimationFrame(animation.frame);
    }
    activeContainers.clear();
  };
}

export function useSmoothScrolling(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return undefined;
    return attachGlobalSmoothScrolling();
  }, [enabled]);
}
