import { useLayoutEffect, type ComponentPropsWithoutRef, type RefObject } from "react";

type Props = ComponentPropsWithoutRef<"textarea"> & {
  ref: RefObject<HTMLTextAreaElement | null>;
};

const CARET_EXTENSION_PX = 1.5;

// WebKit 的原生光标从第二行开始会占满行高。用相同排版的文本范围测量字形位置，
// 将光标画在随内容滚动的背景上，保留原生文本框的选区、输入法和行距。
export function EditorTextarea({ ref, ...props }: Props) {
  useLayoutEffect(() => {
    const editor = ref.current;
    if (!editor || !CSS.supports("-webkit-hyphens", "none") || !("onselectionchange" in editor)) {
      return;
    }

    const mirror = document.createElement("div");
    mirror.setAttribute("aria-hidden", "true");
    // 保留原来的倍数行高。复制换算后的像素值会让长文的取整误差逐行累积。
    mirror.className = editor.className;
    mirror.style.cssText =
      "position:fixed;inset:0;visibility:hidden;contain:strict;white-space:pre-wrap;overflow-wrap:break-word";
    mirror.style.fontSize = editor.style.fontSize;
    mirror.style.tabSize = editor.style.tabSize;
    const text = document.createTextNode("");
    mirror.append(text);
    document.body.append(mirror);

    let frame = 0;
    const hide = () => editor.removeAttribute("data-editor-caret");
    const update = () => {
      if (
        document.activeElement !== editor ||
        !document.hasFocus() ||
        editor.selectionStart !== editor.selectionEnd
      ) {
        hide();
        return;
      }

      mirror.style.width = getComputedStyle(editor).width;

      // 保留光标所在段落的下文以匹配折行，末尾零宽字符用于测量空行。
      const offset = editor.selectionStart;
      const value = editor.value;
      const end = value.indexOf("\n", offset);
      const prefix = value.slice(0, end < 0 ? value.length : end) + "\u200b";
      if (text.data !== prefix) text.data = prefix;
      const range = document.createRange();
      range.setStart(text, offset);
      range.collapse(true);
      const { x, y, height } = range.getBoundingClientRect();
      if (!height) {
        hide();
        return;
      }

      // 行尾给输入法的下划线留出位置，行内则让光标居中于两个字符之间。
      const atLineEnd = offset === value.length || offset === end;
      const left = Math.max(0, Math.min(atLineEnd ? x : x - 1, editor.clientWidth - 2));
      editor.style.setProperty("--caret-x", `${left}px`);
      editor.style.setProperty("--caret-y", `${y - CARET_EXTENSION_PX}px`);
      editor.style.setProperty("--caret-height", `${height + 2 * CARET_EXTENSION_PX}px`);
      editor.setAttribute("data-editor-caret", "");
      for (const animation of editor.getAnimations()) {
        if (animation instanceof CSSAnimation && animation.animationName === "editor-caret-blink") {
          animation.currentTime = 0;
        }
      }
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };

    const controller = new AbortController();
    const options = { signal: controller.signal };
    // 组词时 textarea 已包含未上屏的拼音，继续按当前选区测量，避免切回整行高的原生光标。
    for (const event of [
      "focus",
      "input",
      "selectionchange",
      "compositionupdate",
      "compositionend",
    ]) {
      editor.addEventListener(event, schedule, options);
    }
    editor.addEventListener("blur", hide, options);
    window.addEventListener("focus", schedule, options);
    window.addEventListener("blur", hide, options);
    document.fonts.addEventListener("loadingdone", schedule, options);
    const observer = new ResizeObserver(schedule);
    observer.observe(editor);
    return () => {
      controller.abort();
      observer.disconnect();
      cancelAnimationFrame(frame);
      mirror.remove();
      hide();
    };
  }, [ref, props.className, props.style?.fontSize, props.style?.tabSize]);

  return <textarea ref={ref} {...props} />;
}
