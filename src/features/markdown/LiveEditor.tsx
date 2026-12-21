import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import {
  Annotation,
  Compartment,
  EditorState,
  Prec,
  type TransactionSpec,
} from "@codemirror/state";
import {
  EditorView,
  highlightActiveLine,
  keymap,
  lineNumbers,
  placeholder as cmPlaceholder,
} from "@codemirror/view";
import {
  history,
  historyKeymap,
  defaultKeymap,
  indentWithTab,
  undo as cmUndo,
  redo as cmRedo,
} from "@codemirror/commands";
import { markdown, markdownLanguage, markdownKeymap } from "@codemirror/lang-markdown";
import { codeFolding } from "@codemirror/language";
import { languages } from "@codemirror/language-data";
import { cjkFriendlyEmphasis, cjkFriendlyStrikethrough } from "./liveEditor/cjkEmphasis";

const codeFoldingExtension = codeFolding({
  placeholderDOM(_view, onclick) {
    const el = document.createElement("span");
    el.className = "cm-md-fold-placeholder";
    el.textContent = "⋯";
    el.title = "展开";
    el.setAttribute("aria-label", "展开代码块");
    el.onclick = onclick;
    return el;
  },
});
import { liveEditorTheme, liveHighlighting } from "./liveEditor/theme";
import { livePreview, rebuildLivePreviewEffect } from "./liveEditor/livePreview";
import type { CodeMetrics } from "./liveEditor/widgets";
import {
  getTableCellContext,
  insertTableAtCursor,
  runTableCommand,
  type TableCommand,
} from "./liveEditor/tableCommands";
import {
  arrowIntoTableAbove,
  arrowIntoTableBelow,
  arrowLeftIntoTable,
  arrowRightIntoTable,
} from "./liveEditor/tableNav";
import { getImageFiles } from "../images/useImagePaste";

export interface LiveEditorProps {
  value: string;
  onChange: (value: string) => void;
  fontSize?: number;
  placeholder?: string;
  readOnly?: boolean;
  autoFocus?: boolean;
  resolveImageSrc?: (src: string) => string;
  /**
   * Saves pasted/dropped image files to the note's store and returns the markdown to insert
   * (`![](images/…)`), or `""` if nothing was saved. When provided, the live editor accepts
   * image paste/drop (parity with edit mode, which only the `<textarea>` had).
   */
  saveImageFiles?: (files: File[]) => Promise<string>;
  showCodeLineNumbers?: boolean;
  showEditorLineNumbers?: boolean;
  activeHighlight?: "off" | "line" | "block" | "block-line";
  /** When false, fenced code blocks scroll horizontally instead of wrapping. */
  codeWrap?: boolean;
  /** Render raw HTML (HTMLBlock/HTMLTag) as sanitized read-only widgets — default off. */
  renderHtml?: boolean;
  /**
   * Identity of the document currently shown (e.g. note id / external file path).
   * Lets value-sync tell a *switch* (docKey changes → cursor may reset) apart from
   * an in-place *reload* of the same doc (docKey unchanged → preserve the cursor).
   */
  docKey?: string | number;
}

export interface LiveEditorHandle {
  /** Undo via CodeMirror's own history (the textarea's execCommand can't reach it). */
  undo: () => boolean;
  /** Redo via CodeMirror's own history. */
  redo: () => boolean;
}

const identity = (src: string) => src;

// 标记"把外部 value 同步进编辑器"的事务（切换笔记/外部文件时触发）。
// 这类事务不是用户编辑，updateListener 据此跳过 onChange，避免新载入的笔记被误标脏
// → 否则下一次切换会触发"保存"（外部文件会被无谓回写到磁盘、改 mtime）。
const externalSync = Annotation.define<boolean>();

// Measure code-block geometry from the live editor so inactive code-block widgets can
// report an accurate `estimatedHeight` (the root fix for the first-click viewport jump).
// Code is monospace at 0.88em with the editor's unitless 1.9 line-height, so one code
// line ≈ defaultLineHeight × 0.88; char width is probed directly (proportional → mono
// can't be scaled by a constant). Block padding is 1em L+R at the code size; the optional
// line-number gutter adds 3.2em.
function measureCodeMetrics(view: EditorView, showLineNumbers: boolean): CodeMetrics {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;visibility:hidden;left:-9999px;top:0;white-space:pre;margin:0;padding:0;" +
    "font-family:var(--font-mono);font-size:0.88em;line-height:1.9;";
  probe.textContent = "0".repeat(100);
  view.contentDOM.appendChild(probe);
  const rect = probe.getBoundingClientRect();
  const codeFontPx = parseFloat(getComputedStyle(probe).fontSize) || 12;
  view.contentDOM.removeChild(probe);

  const charWidth = rect.width / 100 || codeFontPx * 0.6;
  const lineHeight = rect.height || view.defaultLineHeight * 0.88;
  const horizPad = codeFontPx * 2;
  const lnGutter = showLineNumbers ? codeFontPx * 3.2 : 0;
  const contentWidth = Math.max(charWidth * 4, view.contentDOM.clientWidth - horizPad - lnGutter);
  return { lineHeight, charWidth, contentWidth };
}

// Insert image markdown at `pos`, putting it on its own line (mirrors the textarea path's
// leading-newline rule). Tagged as a normal user edit so onChange fires → the note is marked
// dirty and the new `![]()` renders via the live image widget.
function insertImageMarkdown(view: EditorView, markdown: string, pos: number): void {
  const doc = view.state.doc;
  const at = Math.min(Math.max(pos, 0), doc.length);
  const before = at > 0 ? doc.sliceString(at - 1, at) : "";
  const lead = at > 0 && before !== "\n" ? "\n" : "";
  const text = lead + markdown + "\n";
  view.dispatch({ changes: { from: at, insert: text }, selection: { anchor: at + text.length } });
  view.focus();
}

export const LiveEditor = forwardRef<LiveEditorHandle, LiveEditorProps>(function LiveEditor(
  {
    value,
    onChange,
    fontSize = 14,
    placeholder,
    readOnly = false,
    autoFocus = false,
    resolveImageSrc = identity,
    saveImageFiles,
    showCodeLineNumbers = false,
    showEditorLineNumbers = false,
    activeHighlight = "off",
    codeWrap = true,
    renderHtml = false,
    docKey,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  // Tracks the docKey of the value currently in the editor (see value-sync below).
  const lastDocKeyRef = useRef(docKey);

  useImperativeHandle(
    ref,
    () => ({
      undo() {
        const view = viewRef.current;
        if (!view) return false;
        const did = cmUndo(view);
        if (did) view.focus(); // dispatched change flows through onChange (setContent + markDirty)
        return did;
      },
      redo() {
        const view = viewRef.current;
        if (!view) return false;
        const did = cmRedo(view);
        if (did) view.focus();
        return did;
      },
    }),
    [],
  );
  const themeCompartment = useRef(new Compartment());
  const previewCompartment = useRef(new Compartment());
  const editableCompartment = useRef(new Compartment());
  const lineNumbersCompartment = useRef(new Compartment());
  const activeLineCompartment = useRef(new Compartment());

  // Keep latest callbacks/values accessible from CodeMirror without rebuilding.
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const resolveImageSrcRef = useRef(resolveImageSrc);
  resolveImageSrcRef.current = resolveImageSrc;
  const saveImageFilesRef = useRef(saveImageFiles);
  saveImageFilesRef.current = saveImageFiles;
  const showCodeLineNumbersRef = useRef(showCodeLineNumbers);
  showCodeLineNumbersRef.current = showCodeLineNumbers;
  const activeHighlightRef = useRef(activeHighlight);
  activeHighlightRef.current = activeHighlight;
  const codeWrapRef = useRef(codeWrap);
  codeWrapRef.current = codeWrap;
  const renderHtmlRef = useRef(renderHtml);
  renderHtmlRef.current = renderHtml;
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;
  // Latest measured code geometry (null until the view has mounted + been measured).
  const codeMetricsRef = useRef<CodeMetrics | null>(null);
  // Lets the updateListener (built with the view) reach armSuppress (defined later in the same
  // effect) so undo/redo can reuse the click scroll-freeze guard — see the updateListener below.
  const armSuppressRef = useRef<(() => void) | null>(null);

  const makePreviewExtension = () =>
    livePreview({
      resolveImageSrc: (src) => resolveImageSrcRef.current(src),
      showCodeLineNumbers: showCodeLineNumbersRef.current,
      activeBlock:
        activeHighlightRef.current === "block" || activeHighlightRef.current === "block-line",
      activeLineInBlock: activeHighlightRef.current === "block-line",
      codeWrap: codeWrapRef.current,
      codeMetrics: codeMetricsRef.current,
      renderHtml: renderHtmlRef.current,
      // Default line height (px) for the table widget's off-screen height estimate. Undefined on
      // first mount (view not yet constructed) → widget falls back to a constant; applyCodeMetrics
      // reconfigures with the real value on the first post-mount frame.
      editorLineHeight: viewRef.current?.defaultLineHeight,
      // Gates editable-table cells off when the editor is read-only.
      readOnly: readOnlyRef.current,
      // Freeze decoration rebuilds while an IME composition is in progress (see livePreview).
      isComposing: () => viewRef.current?.composing ?? false,
    });

  // Re-measure code geometry and, if it changed, rebuild decorations so inactive
  // code-block widgets re-estimate their height. Called on mount, resize, font change.
  const applyCodeMetrics = () => {
    const view = viewRef.current;
    if (!view) return;
    const next = measureCodeMetrics(view, showCodeLineNumbersRef.current);
    const prev = codeMetricsRef.current;
    if (
      prev &&
      prev.lineHeight === next.lineHeight &&
      prev.charWidth === next.charWidth &&
      prev.contentWidth === next.contentWidth
    ) {
      return;
    }
    codeMetricsRef.current = next;
    view.dispatch({ effects: previewCompartment.current.reconfigure(makePreviewExtension()) });
  };

  // Create the editor once on mount.
  useEffect(() => {
    if (!hostRef.current) return;

    const view = new EditorView({
      parent: hostRef.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          // Higher precedence than the default cursor keymap: when the caret sits on a text line
          // directly adjacent to a table, arrow keys step INTO the table's edge cell instead of
          // skipping past the atomic block (Word-style seamless text↔table navigation). ↓/↑ enter
          // the near row keeping the column (A1/A2); → at line end / ← at line start enter the
          // first / last cell (A3/A4).
          Prec.high(
            keymap.of([
              { key: "ArrowDown", run: arrowIntoTableBelow },
              { key: "ArrowUp", run: arrowIntoTableAbove },
              { key: "ArrowRight", run: arrowRightIntoTable },
              { key: "ArrowLeft", run: arrowLeftIntoTable },
            ]),
          ),
          keymap.of([...markdownKeymap, indentWithTab, ...defaultKeymap, ...historyKeymap]),
          history(),
          lineNumbersCompartment.current.of(showEditorLineNumbers ? lineNumbers() : []),
          activeLineCompartment.current.of(activeHighlight === "line" ? highlightActiveLine() : []),
          EditorView.lineWrapping,
          // CJK 友好强调与删除线（**限制：**硬链接、~~删除：~~中文 之类；与预览的
          // remark-cjk-friendly / remark-cjk-friendly-gfm-strikethrough 同规格）
          markdown({
            base: markdownLanguage,
            codeLanguages: languages,
            extensions: [cjkFriendlyEmphasis, cjkFriendlyStrikethrough],
          }),
          codeFoldingExtension,
          // Image paste/drop (parity with edit mode). Only claims the event when image files are
          // present — normal text paste/drop and DnD fall through to CodeMirror untouched. The save
          // is async (writes to the note's images/ store), so we capture the insertion position up
          // front and insert when it resolves.
          EditorView.domEventHandlers({
            paste(event, view) {
              const save = saveImageFilesRef.current;
              if (!save || !event.clipboardData) return false;
              const files = getImageFiles(event.clipboardData);
              if (files.length === 0) return false;
              event.preventDefault();
              const at = view.state.selection.main.head;
              void save(files).then((md) => {
                if (md) insertImageMarkdown(view, md, at);
              });
              return true;
            },
            drop(event, view) {
              const save = saveImageFilesRef.current;
              if (!save || !event.dataTransfer) return false;
              const files = getImageFiles(event.dataTransfer);
              if (files.length === 0) return false;
              event.preventDefault();
              const at =
                view.posAtCoords({ x: event.clientX, y: event.clientY }) ??
                view.state.selection.main.head;
              void save(files).then((md) => {
                if (md) insertImageMarkdown(view, md, at);
              });
              return true;
            },
            dragover(event) {
              const dt = event.dataTransfer;
              if (!saveImageFilesRef.current || !dt) return false;
              const hasImage = Array.from(dt.items).some(
                (it) => it.kind === "file" && it.type.startsWith("image/"),
              );
              if (!hasImage) return false;
              event.preventDefault();
              dt.dropEffect = "copy";
              return true;
            },
          }),
          liveHighlighting,
          themeCompartment.current.of(liveEditorTheme(fontSize)),
          previewCompartment.current.of(makePreviewExtension()),
          editableCompartment.current.of(EditorView.editable.of(!readOnly)),
          cmPlaceholder(placeholder ?? ""),
          EditorView.updateListener.of((update) => {
            // Undo/redo can fire CM6's scrollIntoView to a stale selection — after a table-cell edit
            // the selection lives at the widget boundary, so undo teleports the viewport to line 1.
            // Reuse the click scroll-freeze guard to pin the viewport across the undo/redo measure.
            if (
              update.transactions.some((tr) => tr.isUserEvent("undo") || tr.isUserEvent("redo"))
            ) {
              armSuppressRef.current?.();
            }
            if (update.docChanged) {
              // 外部 value 同步（切换笔记/文件）不算用户编辑，不上报 onChange（不标脏）；
              // 真实键入、撤销/重做等不带此注解，照常上报。
              const isExternalSync = update.transactions.some((tr) => tr.annotation(externalSync));
              if (!isExternalSync) {
                onChangeRef.current(update.state.doc.toString());
              }
            }
          }),
        ],
      }),
    });
    viewRef.current = view;

    if (autoFocus) view.focus();

    // Click guard: a plain pointer click must never scroll the viewport. On mousedown we set
    // `view._noClickScroll`; while it is set the patched CM6 measure() (patches/@codemirror+view)
    // drops any pending scrollTarget. (A plain text click in CM6 6.43 carries no scrollIntoView —
    // the old note here claimed it did; the guard stays as a net for other paths.) CM6's
    // height-anchor correction is NOT suppressed: it is what keeps the clicked text still when
    // content above the viewport changes height, and suppressing it turned every such change into
    // a visible jump (2026-11 harness: 436px). Instead it reports each correction through
    // `_onAnchorCorrect` so the scroll-freeze below pins the corrected position. The guard clears
    // on keydown or after 1.5s.
    const setNoClickScroll = (on: boolean) => {
      (view as unknown as { _noClickScroll?: boolean })._noClickScroll = on;
    };
    let clearTimer = 0;
    let pinTop = 0;
    let pinUntil = 0;
    let pinRaf = 0;
    const pinTick = () => {
      if (Date.now() >= pinUntil) {
        pinRaf = 0;
        return;
      }
      if (view.scrollDOM.scrollTop !== pinTop) view.scrollDOM.scrollTop = pinTop;
      pinRaf = requestAnimationFrame(pinTick);
    };
    const armSuppress = () => {
      if (view.composing) return; // never interfere with IME composition
      setNoClickScroll(true); // kernel guard: drop any pending CM6 scrollTarget
      // Freeze scrollTop at the click position for one short window to also catch the NATIVE
      // click-scroll teleport (WKWebView pulling the focused caret into view on click — goes
      // through no JS scroll path, so the kernel guard misses it). rAF restores before paint;
      // the `scroll` listener catches WKWebView's async-painted scroll. Native wheel resumes when
      // the window ends or the user types (keydown). 150ms: on a real WKWebView the native jump
      // lands 21–80ms after the click (T11 device run), and a 300ms window pulled back a quick
      // trackpad scroll started right after the click.
      pinTop = view.scrollDOM.scrollTop;
      pinUntil = Date.now() + 150;
      if (!pinRaf) pinRaf = requestAnimationFrame(pinTick);
      window.clearTimeout(clearTimer);
      clearTimer = window.setTimeout(() => setNoClickScroll(false), 1500);
    };
    armSuppressRef.current = armSuppress; // updateListener (undo/redo) reuses this guard
    // CM6's scroll-anchor correction (content above the viewport changed height) is a legitimate
    // scroll that keeps the visible text still; the patched measure() reports it here so the
    // freeze pins the corrected position instead of dragging the page back by that height.
    (view as unknown as { _onAnchorCorrect?: (diff: number) => void })._onAnchorCorrect = (
      diff: number,
    ) => {
      if (Date.now() < pinUntil) pinTop += diff;
    };
    const endGuard = () => {
      window.clearTimeout(clearTimer);
      setNoClickScroll(false);
      pinUntil = 0;
    };
    const onScroll = () => {
      if (Date.now() < pinUntil && Math.abs(view.scrollDOM.scrollTop - pinTop) > 4) {
        view.scrollDOM.scrollTop = pinTop;
      }
    };
    // When an IME composition ends, rebuild decorations once for the just-composed text
    // (rebuilds were deferred during composition — see livePreview's isComposing gate).
    // Deferred a frame so CM6 applies the final composed-text transaction first.
    const onCompositionEnd = () => {
      requestAnimationFrame(() => {
        viewRef.current?.dispatch({ effects: rebuildLivePreviewEffect.of(null) });
      });
    };
    // Right-click table menu (in the global ContextMenu, which has no CM6 access) fires these
    // CustomEvents on the cell / editor; here — where we own the view — resolve + run the command.
    const onTableCommand = (event: Event) => {
      const command = (event as CustomEvent<{ command: TableCommand }>).detail?.command;
      if (!command) return;
      const ctx = getTableCellContext(event.target as HTMLElement, view);
      if (ctx) runTableCommand(ctx, command);
    };
    const onInsertTable = (event: Event) => {
      const v = viewRef.current;
      if (!v) return;
      const detail = (event as CustomEvent<{ x: number; y: number }>).detail;
      const pos = detail ? (v.posAtCoords({ x: detail.x, y: detail.y }) ?? undefined) : undefined;
      insertTableAtCursor(v, pos);
    };

    view.contentDOM.addEventListener("mousedown", armSuppress, true);
    view.scrollDOM.addEventListener("keydown", endGuard, true);
    view.scrollDOM.addEventListener("scroll", onScroll, { passive: true });
    view.contentDOM.addEventListener("compositionend", onCompositionEnd, true);
    view.contentDOM.addEventListener("live-table-command", onTableCommand);
    view.contentDOM.addEventListener("live-insert-table", onInsertTable);

    // Measure code geometry once the view has laid out, then keep it current on resize
    // (window resize, sidebar/outline toggle, split-pane drag all change the wrap width).
    const rafId = requestAnimationFrame(() => applyCodeMetrics());
    let resizePending = false;
    const resizeObserver = new ResizeObserver(() => {
      if (resizePending) return;
      resizePending = true;
      requestAnimationFrame(() => {
        resizePending = false;
        applyCodeMetrics();
      });
    });
    resizeObserver.observe(view.scrollDOM);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      view.contentDOM.removeEventListener("mousedown", armSuppress, true);
      view.scrollDOM.removeEventListener("keydown", endGuard, true);
      view.scrollDOM.removeEventListener("scroll", onScroll);
      view.contentDOM.removeEventListener("compositionend", onCompositionEnd, true);
      view.contentDOM.removeEventListener("live-table-command", onTableCommand);
      view.contentDOM.removeEventListener("live-insert-table", onInsertTable);
      window.clearTimeout(clearTimer);
      if (pinRaf) cancelAnimationFrame(pinRaf);
      armSuppressRef.current = null;
      view.destroy();
      viewRef.current = null;
    };
    // Editor is created once; prop changes are handled by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value changes (switching notes / external-file reloads) into the editor.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    // 是否仍是同一篇文档（仅 value 变、docKey 未变）= 原地回读，需保留光标。
    const sameDoc = docKey !== undefined && docKey === lastDocKeyRef.current;
    lastDocKeyRef.current = docKey;

    const current = view.state.doc.toString();
    if (value === current) return;

    const spec: TransactionSpec = {
      changes: { from: 0, to: current.length, insert: value },
      annotations: externalSync.of(true),
    };
    // 原地回读（如外部文件 mtime 轮询、被别的程序改动后重载）整篇替换会丢光标 →
    // 保留并钳制原选区，避免光标乱跳。切换到另一篇（docKey 改变）则不保留、沿用归位行为。
    if (sameDoc) {
      const prev = view.state.selection.main;
      spec.selection = {
        anchor: Math.min(prev.anchor, value.length),
        head: Math.min(prev.head, value.length),
      };
    }
    view.dispatch(spec);
    // Force CM6 to fully measure the just-loaded doc NOW (synchronously) instead of next frame:
    // `view.dispatch` only schedules an async rAF measure, so until then the new doc sits with an
    // ESTIMATED height map — the FIRST interaction would trigger that deferred measure as a visible
    // scroll flicker. Reading coordsAtPos runs readMeasured() → measure() right here, settling the
    // viewport. (An earlier comment blamed the first-click column drop on the imprecise posAtCoords
    // path — REFUTED by a later dist trace: that branch requires the block to be OUTSIDE the
    // viewport, and its fallback clamps toward the line END. The measure here is for the flicker
    // only; the column drop is the focusing-click mechanism handled below.)
    try {
      view.coordsAtPos(view.state.selection.main.head);
    } catch {
      /* empty doc or out-of-range head — settle is best-effort */
    }
    // First-click column drop, the REAL mechanism (multi-agent dist trace, 2026-07-05): after a
    // note switch the editor is unfocused (focus sits on the sidebar), so the first click is a
    // FOCUSING click (CM6 mustFocus). CM6 computes the correct column and writes it to the native
    // selection — but the same update reveals the clicked line (DOM rebuilt), and WKWebView's async
    // focus commit re-normalizes the caret on that layout-dirty contenteditable to the LINE start.
    // CM6's post-focus defense only checks the DOCUMENT start, so the line-start caret is read back
    // and adopted into state: right line, column 0, first click only. Handing focus to the editor
    // right after the switch removes the focusing-click window entirely. Guarded: never steal focus
    // from an input / textarea / other editable (search box, title field, rename input). Side
    // effect: after switching notes you can type immediately (Typora behaves the same).
    if (!sameDoc) {
      const active = document.activeElement as HTMLElement | null;
      const activeIsEditable =
        active != null &&
        (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable);
      if (!activeIsEditable && !view.hasFocus) {
        view.focus();
      }
    }
  }, [value, docKey]);

  // React to font-size changes.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartment.current.reconfigure(liveEditorTheme(fontSize)),
    });
    // Font size changes the code line height / char width → re-measure after relayout.
    requestAnimationFrame(() => applyCodeMetrics());
  }, [fontSize]);

  // React to image-resolver / code-line-number / highlight / code-wrap changes.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    // showCodeLineNumbers (gutter) and codeWrap change the usable code width → re-measure
    // into the ref first so the rebuilt widgets pick up the new metrics in one pass.
    codeMetricsRef.current = measureCodeMetrics(view, showCodeLineNumbersRef.current);
    view.dispatch({
      effects: previewCompartment.current.reconfigure(makePreviewExtension()),
    });
    // makePreviewExtension reads the latest values via refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolveImageSrc, showCodeLineNumbers, activeHighlight, codeWrap, renderHtml, readOnly]);

  // React to read-only changes.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: editableCompartment.current.reconfigure(EditorView.editable.of(!readOnly)),
    });
  }, [readOnly]);

  // Toggle the whole-document line-number gutter.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: lineNumbersCompartment.current.reconfigure(
        showEditorLineNumbers ? lineNumbers() : [],
      ),
    });
  }, [showEditorLineNumbers]);

  // Toggle active-line highlighting (block highlighting is handled in livePreview).
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: activeLineCompartment.current.reconfigure(
        activeHighlight === "line" ? highlightActiveLine() : [],
      ),
    });
  }, [activeHighlight]);

  return (
    <div
      ref={hostRef}
      className={`cm-live-editor h-full overflow-hidden ${codeWrap ? "" : "code-nowrap"}`}
    />
  );
});
