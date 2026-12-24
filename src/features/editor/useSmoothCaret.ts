import { useEffect, useRef } from "react";
import type { RefObject } from "react";

const CARET_WIDTH = 2;
const BLINK_DURATION_MS = 1100;

const MIRROR_STYLE_PROPERTIES = [
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "font-variant",
  "font-stretch",
  "line-height",
  "letter-spacing",
  "word-spacing",
  "text-align",
  "text-indent",
  "text-transform",
  "text-rendering",
  "tab-size",
  "direction",
] as const;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
  );
}

function createMeasurementMirror(): HTMLDivElement {
  const mirror = document.createElement("div");
  mirror.setAttribute("aria-hidden", "true");
  mirror.style.position = "absolute";
  mirror.style.top = "0";
  mirror.style.left = "-10000px";
  mirror.style.visibility = "hidden";
  mirror.style.pointerEvents = "none";
  mirror.style.zIndex = "-1";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.overflowWrap = "break-word";
  mirror.style.wordBreak = "normal";
  mirror.style.boxSizing = "content-box";
  mirror.style.margin = "0";
  mirror.style.border = "0";
  mirror.style.padding = "0";
  document.body.appendChild(mirror);
  return mirror;
}

function syncMirrorStyles(textarea: HTMLTextAreaElement, mirror: HTMLDivElement) {
  const computed = window.getComputedStyle(textarea);
  for (const property of MIRROR_STYLE_PROPERTIES) {
    mirror.style.setProperty(property, computed.getPropertyValue(property));
  }
  const paddingLeft = parseFloat(computed.getPropertyValue("padding-left")) || 0;
  const paddingRight = parseFloat(computed.getPropertyValue("padding-right")) || 0;
  const contentWidth = Math.max(0, textarea.clientWidth - paddingLeft - paddingRight);
  mirror.style.width = `${contentWidth}px`;
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.overflowWrap = "break-word";
  mirror.style.wordBreak = "normal";
}

function parsePixel(value: string): number {
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

// 原生 textarea 的光标无法做平滑移动与呼吸闪烁，这里隐藏原生光标并用
// 绝对定位的叠加光标跟随选区位置；角色仍是原生 textarea，输入、选区和
// 输入法组合逻辑保持不变。
export function useSmoothCaret(
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  value: string,
  active: boolean,
  enabled: boolean,
  smoothMovement: boolean,
  smoothBlinking: boolean,
  remountKey: unknown = null,
) {
  const measureRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!enabled || (!smoothMovement && !smoothBlinking) || !active) {
      measureRef.current = () => undefined;
      return undefined;
    }

    const textarea = textareaRef.current;
    const parent = textarea?.parentElement;
    if (!textarea || !parent) return undefined;

    const reducedMotion = prefersReducedMotion();
    const previousCaretColor = textarea.style.caretColor;
    const previousParentPosition = parent.style.position;
    const parentComputed = window.getComputedStyle(parent);
    if (parentComputed.position === "static") {
      parent.style.position = "relative";
    }
    textarea.style.caretColor = "transparent";

    const overlay = document.createElement("div");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.position = "absolute";
    overlay.style.pointerEvents = "none";
    overlay.style.overflow = "hidden";
    overlay.style.zIndex = "1";

    const caret = document.createElement("div");
    caret.setAttribute("aria-hidden", "true");
    caret.style.position = "absolute";
    caret.style.top = "0";
    caret.style.left = "0";
    caret.style.width = `${CARET_WIDTH}px`;
    caret.style.borderRadius = "1px";
    caret.style.background = "var(--color-ink-soft, currentColor)";
    caret.style.opacity = "0";
    caret.style.willChange = "transform, opacity";
    caret.style.transition =
      smoothMovement && !reducedMotion ? "transform 85ms cubic-bezier(0.2, 0, 0, 1)" : "none";
    overlay.appendChild(caret);
    parent.appendChild(overlay);

    const mirror = createMeasurementMirror();
    let blinkAnimation: Animation | null = null;
    let raf = 0;
    let composedFrame = false;
    let lastX = 0;
    let lastY = 0;
    let hasPosition = false;

    const scheduleMeasure = () => {
      if (raf || composedFrame) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        measure();
      });
    };

    const cancelBlink = () => {
      blinkAnimation?.cancel();
      blinkAnimation = null;
    };

    const hideCaret = () => {
      cancelBlink();
      caret.style.opacity = "0";
    };

    const restartBlink = () => {
      cancelBlink();
      if (!smoothBlinking || reducedMotion) {
        caret.style.opacity = "1";
        return;
      }
      if (typeof caret.animate === "function") {
        blinkAnimation = caret.animate([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }], {
          duration: BLINK_DURATION_MS,
          iterations: Infinity,
          easing: "ease-in-out",
        });
      } else {
        caret.style.opacity = "1";
      }
    };

    const syncOverlayGeometry = () => {
      const parentRect = parent.getBoundingClientRect();
      const textareaRect = textarea.getBoundingClientRect();
      const parentStyle = window.getComputedStyle(parent);
      const borderLeft = parsePixel(parentStyle.borderLeftWidth);
      const borderTop = parsePixel(parentStyle.borderTopWidth);
      overlay.style.left = `${textareaRect.left - parentRect.left - borderLeft + parent.scrollLeft}px`;
      overlay.style.top = `${textareaRect.top - parentRect.top - borderTop + parent.scrollTop}px`;
      overlay.style.width = `${textareaRect.width}px`;
      overlay.style.height = `${textareaRect.height}px`;
    };

    const measure = () => {
      if (composedFrame) return;
      if (
        !textarea.isConnected ||
        document.activeElement !== textarea ||
        textarea.disabled ||
        textarea.readOnly
      ) {
        hideCaret();
        return;
      }

      const selectionStart = textarea.selectionStart;
      const selectionEnd = textarea.selectionEnd;
      if (selectionStart !== selectionEnd) {
        hideCaret();
        return;
      }

      syncMirrorStyles(textarea, mirror);
      mirror.textContent = "";
      mirror.appendChild(document.createTextNode(textarea.value.slice(0, selectionStart)));
      const marker = document.createElement("span");
      marker.textContent = "\u200b";
      mirror.appendChild(marker);

      const computed = window.getComputedStyle(textarea);
      const paddingLeft = parsePixel(computed.getPropertyValue("padding-left"));
      const paddingTop = parsePixel(computed.getPropertyValue("padding-top"));
      const borderLeft = textarea.clientLeft;
      const borderTop = textarea.clientTop;
      const fontSize = parseFloat(computed.getPropertyValue("font-size")) || 14;
      const rawLineHeight = computed.getPropertyValue("line-height").trim();
      const parsedLineHeight = parseFloat(rawLineHeight);
      const lineHeight =
        !Number.isFinite(parsedLineHeight) || rawLineHeight === "normal"
          ? fontSize * 1.4
          : rawLineHeight.endsWith("px")
            ? parsedLineHeight
            : parsedLineHeight * fontSize;
      const caretHeight = Math.min(
        lineHeight,
        Math.max(fontSize * 1.15, Math.round(fontSize * 1.25)),
      );
      const verticalOffset = Math.max(0, (lineHeight - caretHeight) / 2);

      const x = borderLeft + paddingLeft + marker.offsetLeft - textarea.scrollLeft;
      const y = borderTop + paddingTop + marker.offsetTop - textarea.scrollTop + verticalOffset;

      syncOverlayGeometry();
      caret.style.height = `${caretHeight}px`;
      caret.style.transform = `translate3d(${x}px, ${y}px, 0)`;

      const moved = !hasPosition || Math.abs(x - lastX) > 0.25 || Math.abs(y - lastY) > 0.25;
      lastX = x;
      lastY = y;
      hasPosition = true;
      if (moved) {
        restartBlink();
      } else if (!blinkAnimation && smoothBlinking && !reducedMotion) {
        restartBlink();
      } else if (!smoothBlinking || reducedMotion) {
        caret.style.opacity = "1";
      }
    };

    measureRef.current = () => {
      hasPosition = false;
      scheduleMeasure();
    };

    const handleBlur = () => {
      composedFrame = false;
      hideCaret();
    };
    const handleFocus = () => {
      hasPosition = false;
      scheduleMeasure();
    };
    const handleCompositionStart = () => {
      composedFrame = true;
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
      hideCaret();
    };
    const handleCompositionEnd = () => {
      composedFrame = false;
      scheduleMeasure();
    };
    const handleScroll = () => {
      scheduleMeasure();
    };

    textarea.addEventListener("input", scheduleMeasure);
    textarea.addEventListener("keydown", scheduleMeasure);
    textarea.addEventListener("keyup", scheduleMeasure);
    textarea.addEventListener("click", scheduleMeasure);
    textarea.addEventListener("select", scheduleMeasure);
    textarea.addEventListener("mouseup", scheduleMeasure);
    textarea.addEventListener("scroll", handleScroll, { passive: true });
    textarea.addEventListener("focus", handleFocus);
    textarea.addEventListener("blur", handleBlur);
    textarea.addEventListener("compositionstart", handleCompositionStart);
    textarea.addEventListener("compositionend", handleCompositionEnd);
    document.addEventListener("selectionchange", scheduleMeasure);
    window.addEventListener("resize", scheduleMeasure);
    document.fonts?.addEventListener("loadingdone", scheduleMeasure);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(scheduleMeasure);
      resizeObserver.observe(textarea);
    }

    scheduleMeasure();

    return () => {
      textarea.removeEventListener("input", scheduleMeasure);
      textarea.removeEventListener("keydown", scheduleMeasure);
      textarea.removeEventListener("keyup", scheduleMeasure);
      textarea.removeEventListener("click", scheduleMeasure);
      textarea.removeEventListener("select", scheduleMeasure);
      textarea.removeEventListener("mouseup", scheduleMeasure);
      textarea.removeEventListener("scroll", handleScroll);
      textarea.removeEventListener("focus", handleFocus);
      textarea.removeEventListener("blur", handleBlur);
      textarea.removeEventListener("compositionstart", handleCompositionStart);
      textarea.removeEventListener("compositionend", handleCompositionEnd);
      document.removeEventListener("selectionchange", scheduleMeasure);
      window.removeEventListener("resize", scheduleMeasure);
      document.fonts?.removeEventListener("loadingdone", scheduleMeasure);
      resizeObserver?.disconnect();
      if (raf) window.cancelAnimationFrame(raf);
      cancelBlink();
      overlay.remove();
      mirror.remove();
      textarea.style.caretColor = previousCaretColor;
      if (parentComputed.position === "static") {
        parent.style.position = previousParentPosition;
      }
      measureRef.current = () => undefined;
    };
  }, [active, enabled, remountKey, smoothBlinking, smoothMovement, textareaRef]);

  useEffect(() => {
    measureRef.current();
  }, [value]);
}
