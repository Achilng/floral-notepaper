import { EditorView, type Rect, WidgetType } from "@codemirror/view";
import { redo, undo } from "@codemirror/commands";
import { foldEffect, foldedRanges, syntaxTree, unfoldEffect } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import {
  type CodeToken,
  ensureLanguage,
  getLoadedLanguage,
  highlightCodeToLines,
} from "./codeHighlight";
import { parseTableModel, serializeTable, type TableAlign, type TableModel } from "./tableModel";
import {
  buildImgTag,
  isImageOnlyHtml,
  parseImgTag,
  setImgTagWidth,
  unescapeMarkdown,
} from "../imageSizing";
import DOMPurify from "dompurify";
import { getImageHeight, imageHeightKey, setImageHeight } from "./imageHeightCache";

const COPY_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const CHECK_ICON =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
const CHEVRON_UP =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 15l-6-6-6 6"/></svg>';
const CHEVRON_DOWN =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>';

function rangeFolded(view: EditorView, from: number, to: number): boolean {
  let folded = false;
  foldedRanges(view.state).between(from, to, () => {
    folded = true;
  });
  return folded;
}

export interface CodeToolbarOptions {
  lang: string;
  /** Range collapsed when folding (everything after the opening fence line). */
  foldFrom: number;
  foldTo: number;
  /** Code text used for the copy button. */
  codeFrom: number;
  codeTo: number;
  folded: boolean;
}

/**
 * Build the top-right code-block toolbar DOM (language · copy · fold/expand).
 * Shared by `CodeToolbarWidget` (active per-line render) and `CodeBlockWidget`
 * (inactive block-replace render) so the toolbar stays identical across both.
 */
export function buildCodeToolbar(view: EditorView, opts: CodeToolbarOptions): HTMLElement {
  const { lang, foldFrom, foldTo, codeFrom, codeTo, folded } = opts;
  const bar = document.createElement("div");
  bar.className = "cm-md-code-toolbar";
  bar.contentEditable = "false";
  bar.setAttribute("aria-hidden", "true");

  if (lang) {
    const el = document.createElement("span");
    el.className = "cm-md-code-lang";
    el.textContent = lang;
    bar.appendChild(el);
  }

  const copy = document.createElement("button");
  copy.type = "button";
  copy.className = "cm-md-code-btn";
  copy.title = "复制";
  copy.innerHTML = COPY_ICON;
  copy.addEventListener("mousedown", (e) => e.preventDefault());
  copy.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const text = view.state.doc.sliceString(codeFrom, codeTo);
    void navigator.clipboard?.writeText(text).then(() => {
      copy.innerHTML = CHECK_ICON;
      copy.classList.add("is-copied");
      window.setTimeout(() => {
        copy.innerHTML = COPY_ICON;
        copy.classList.remove("is-copied");
      }, 1200);
    });
  });
  bar.appendChild(copy);

  const fold = document.createElement("button");
  fold.type = "button";
  fold.className = "cm-md-code-btn";
  fold.title = folded ? "展开" : "折叠";
  fold.innerHTML = folded ? CHEVRON_DOWN : CHEVRON_UP;
  fold.addEventListener("mousedown", (e) => e.preventDefault());
  fold.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (foldTo <= foldFrom) return;
    view.dispatch({
      effects: rangeFolded(view, foldFrom, foldTo)
        ? unfoldEffect.of({ from: foldFrom, to: foldTo })
        : foldEffect.of({ from: foldFrom, to: foldTo }),
    });
  });
  bar.appendChild(fold);

  return bar;
}

/**
 * Top-right toolbar on a fenced code block: language · copy · fold/expand.
 * `foldFrom..foldTo` is the range collapsed when folding (everything after the
 * opening fence line); `codeFrom..codeTo` is the code text used for copy.
 */
export class CodeToolbarWidget extends WidgetType {
  constructor(
    readonly lang: string,
    readonly foldFrom: number,
    readonly foldTo: number,
    readonly codeFrom: number,
    readonly codeTo: number,
    readonly folded: boolean,
  ) {
    super();
  }
  eq(other: CodeToolbarWidget) {
    return (
      other.lang === this.lang &&
      other.foldFrom === this.foldFrom &&
      other.foldTo === this.foldTo &&
      other.codeFrom === this.codeFrom &&
      other.codeTo === this.codeTo &&
      other.folded === this.folded
    );
  }
  toDOM(view: EditorView) {
    return buildCodeToolbar(view, {
      lang: this.lang,
      foldFrom: this.foldFrom,
      foldTo: this.foldTo,
      codeFrom: this.codeFrom,
      codeTo: this.codeTo,
      folded: this.folded,
    });
  }
  ignoreEvent() {
    return true;
  }
}

/** Measured code-block geometry, fed in so `estimatedHeight` is accurate off-screen. */
export interface CodeMetrics {
  /** px height of one code line (0.88em × editor line-height). */
  lineHeight: number;
  /** px width of one monospace char at the code font size (0.88em). */
  charWidth: number;
  /** px width usable for code text inside a block (content width − padding − ln gutter). */
  contentWidth: number;
}

function metricsEqual(a: CodeMetrics | null, b: CodeMetrics | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.lineHeight === b.lineHeight &&
    a.charWidth === b.charWidth &&
    a.contentWidth === b.contentWidth
  );
}

/**
 * An inactive (cursor-outside) fenced code block rendered as a block-replace widget.
 * Visually mirrors the active per-line source render (same monospace lines), but is a
 * single atomic block — which lets us hand CM6 an accurate `estimatedHeight` for the
 * off-screen height map. That is the root fix for the "first click after switch/scroll
 * jumps the viewport": CM6's global HeightOracle mis-estimates wrapped 0.88em code
 * lines, and the accumulated error releases on the first real measurement; an accurate
 * widget height removes the error. `mousedown` enters editing at the clicked line
 * (the StateField then re-renders that block as editable per-line source — swap-to-source).
 */
export class CodeBlockWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
    readonly lang: string,
    readonly folded: boolean,
    readonly showLineNumbers: boolean,
    readonly codeWrap: boolean,
    readonly foldFrom: number,
    readonly foldTo: number,
    readonly codeFrom: number,
    readonly codeTo: number,
    readonly metrics: CodeMetrics | null,
  ) {
    super();
  }

  eq(other: CodeBlockWidget) {
    return (
      other.source === this.source &&
      other.from === this.from &&
      other.folded === this.folded &&
      other.showLineNumbers === this.showLineNumbers &&
      other.codeWrap === this.codeWrap &&
      metricsEqual(other.metrics, this.metrics)
    );
  }

  /** Visual line count incl. soft-wrap — drives estimatedHeight + swap-height parity. */
  private visualLineCount(): number {
    if (this.folded) return 1;
    const lines = this.source.split("\n");
    if (!this.codeWrap || !this.metrics || this.metrics.charWidth <= 0) return lines.length;
    const perRow = Math.max(1, Math.floor(this.metrics.contentWidth / this.metrics.charWidth));
    return lines.reduce((n, ln) => n + Math.max(1, Math.ceil(ln.length / perRow)), 0);
  }

  get estimatedHeight() {
    const lh = this.metrics?.lineHeight ?? 22;
    // Vertical padding mirrors .cm-md-code-block-first/last (0.3em top + 0.3em bottom).
    return this.visualLineCount() * lh + lh * 0.32;
  }

  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-code-block-widget" + (this.codeWrap ? "" : " code-nowrap");
    wrap.setAttribute("contenteditable", "false");

    wrap.appendChild(
      buildCodeToolbar(view, {
        lang: this.lang,
        foldFrom: this.foldFrom,
        foldTo: this.foldTo,
        codeFrom: this.codeFrom,
        codeTo: this.codeTo,
        folded: this.folded,
      }),
    );

    const body = document.createElement("div");
    body.className = "cm-md-code-widget-body";
    const lines = this.source.split("\n");
    const lastIdx = lines.length - 1;

    // Syntax colours (Option B): if the grammar is loaded, colour the code content;
    // otherwise render plain text and kick off the async load (re-renders on completion).
    const support = this.lang && !this.folded ? getLoadedLanguage(this.lang) : undefined;
    let tokenLines: CodeToken[][] | null = null;
    if (support) {
      try {
        tokenLines = highlightCodeToLines(lines.slice(1, lastIdx).join("\n"), support);
      } catch {
        tokenLines = null;
      }
    }

    let offset = this.from;
    const shown = this.folded ? 1 : lines.length;
    for (let i = 0; i < shown; i++) {
      const text = lines[i];
      const row = document.createElement("div");
      row.className = "cm-md-code-widget-line";
      row.dataset.from = String(offset);
      const isFence = i === 0 || i === lastIdx;
      if (this.showLineNumbers && !isFence) {
        const ln = document.createElement("span");
        ln.className = "cm-md-code-widget-ln";
        ln.textContent = String(i);
        row.appendChild(ln);
      }
      const code = document.createElement("span");
      code.className = isFence ? "cm-md-code-widget-fence" : "cm-md-code-widget-code";
      const tokens = !isFence && tokenLines ? tokenLines[i - 1] : null;
      if (tokens && tokens.length) {
        for (const tok of tokens) {
          const span = document.createElement("span");
          if (tok.cls) span.className = tok.cls;
          span.textContent = tok.text;
          code.appendChild(span);
        }
      } else {
        // Zero-width space keeps empty lines at full line height.
        code.textContent = text.length ? text : "​";
      }
      row.appendChild(code);
      body.appendChild(row);
      offset += text.length + 1; // + newline
    }
    if (this.folded) {
      const more = document.createElement("span");
      more.className = "cm-md-fold-placeholder";
      more.textContent = "⋯";
      body.appendChild(more);
    }
    wrap.appendChild(body);

    if (!support && this.lang && !this.folded) ensureLanguage(this.lang, view);

    // Click → enter editing at the clicked line (swap the widget back to source).
    wrap.addEventListener("mousedown", (event) => {
      const target = event.target as HTMLElement;
      if (target.closest(".cm-md-code-toolbar")) return; // toolbar buttons handle themselves
      const row = target.closest(".cm-md-code-widget-line") as HTMLElement | null;
      const pos = row?.dataset.from ? Number(row.dataset.from) : this.from;
      event.preventDefault();
      // No scrollIntoView: the click target is already on-screen; scrolling it to the
      // viewport top is the "cursor jumps to first line" bug. The scroll-anchor extension
      // keeps the click point stable against CM6's height-estimate correction.
      view.dispatch({ selection: { anchor: pos } });
      view.focus();
    });

    return wrap;
  }

  /**
   * Map a doc position inside the block to its on-screen rect (the containing row's
   * vertical extent). Lets CM6 resolve cursor/scroll coordinates over the widget
   * instead of guessing, trimming the residual first-click jitter that an accurate
   * estimatedHeight alone leaves.
   */
  coordsAt(dom: HTMLElement, pos: number): Rect | null {
    const rows = dom.querySelectorAll<HTMLElement>(".cm-md-code-widget-line");
    let target: HTMLElement | null = null;
    for (const row of rows) {
      const f = Number(row.dataset.from);
      if (Number.isNaN(f)) continue;
      if (f <= pos) target = row;
      else break;
    }
    const el = target ?? rows[0] ?? dom;
    const rect = el.getBoundingClientRect();
    return { left: rect.left, right: rect.left, top: rect.top, bottom: rect.bottom };
  }

  ignoreEvent() {
    return false;
  }
}

/** A round bullet replacing a `-` / `*` / `+` list marker. */
export class BulletWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "cm-md-bullet";
    span.textContent = "•";
    return span;
  }
  ignoreEvent() {
    return true;
  }
}

/** A rendered horizontal rule replacing a `---` / `***` / `___` line. */
export class HorizontalRuleWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const hr = document.createElement("span");
    hr.className = "cm-md-hr";
    hr.setAttribute("aria-hidden", "true");
    return hr;
  }
  ignoreEvent() {
    return false;
  }
}

/** An interactive task-list checkbox. Toggling rewrites the source marker. */
export class CheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly pos: number,
  ) {
    super();
  }
  eq(other: CheckboxWidget) {
    return other.checked === this.checked && other.pos === this.pos;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = this.checked;
    box.className = "cm-md-task";
    box.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const next = this.checked ? " " : "x";
      view.dispatch({
        changes: { from: this.pos, to: this.pos + 1, insert: next },
      });
    });
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

/** Renders an inline image. `resolve` maps the markdown src to a usable URL. */
/** The source range of the syntax node named in `names` covering `pos` (computed at runtime — edits
 *  shift construction-time offsets; same pattern as `tableRangeAt`). */
function nodeRangeAt(
  view: EditorView,
  pos: number,
  names: readonly string[],
): { from: number; to: number } | null {
  let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(pos, 1);
  while (node && !names.includes(node.name)) node = node.parent;
  return node ? { from: node.from, to: node.to } : null;
}

/** `nodeRangeAt` with a same-line scan fallback. A block widget anchors at the LINE start, but the
 *  node can begin after 1–3 spaces of indentation (lezer's HTMLBlock excludes the indent), where a
 *  side-1 resolve at line start cannot enter it — the scan finds the named node within the line. */
function nodeRangeNear(
  view: EditorView,
  pos: number,
  names: readonly string[],
): { from: number; to: number } | null {
  const direct = nodeRangeAt(view, pos, names);
  if (direct) return direct;
  const line = view.state.doc.lineAt(pos);
  let found: { from: number; to: number } | null = null;
  syntaxTree(view.state).iterate({
    from: line.from,
    to: line.to,
    enter: (n) => {
      if (found) return false;
      if (names.includes(n.name)) {
        found = { from: n.from, to: n.to };
        return false;
      }
      return undefined;
    },
  });
  return found;
}

/**
 * Rendered image heights by resolved src + width spec (persisted in localStorage via bounded
 * LRU), feeding `estimatedHeight` so an off-screen image line is not under-estimated to one text
 * line even on cold launch — the same anti-teleport lever as code blocks and tables (task #8). CM6
 * consumes inline widgets' estimatedHeight too (its height map raises a line's estimate for any
 * widget ≥5px).
 */

/**
 * Track an image's contribution to its line's height, and — critically — tell CM6 to RE-MEASURE
 * when the async load lands. The img loads after CM6's post-update measure has already run, and
 * nothing else re-triggers one (CM6's ResizeObserver watches only scrollDOM, whose border-box does
 * not change when content grows; an img load is not a DOM mutation) → without requestMeasure the
 * height map understates the image line by the whole image height, and BOTH click resolution and
 * ↑/↓ (which resolve real pixels against the height map) land ~one line below the target. This was
 * the maintainer-reported "click lands on the next line / ArrowDown skips the line under the image"
 * — pre-existing (the old bare-<img> widget never re-measured either), diagnosed via the patched
 * CM6 dist: posAtCoords picks the line purely via the height map in this CM version.
 *
 * The cached value is the widget ROOT's margin-box height (not the bare img rect): the wrap's
 * vertical margins are part of the line's real height, so an estimate without them keeps a
 * same-sign residual skew. When a cached height exists, the img is pre-sized to it until load so
 * the pre-load layout already matches — closing the race window entirely on revisits.
 */
function trackImageHeight(
  view: EditorView,
  img: HTMLImageElement,
  root: HTMLElement,
  key: string,
): void {
  const cached = getImageHeight(key);
  if (cached != null && cached > 0) {
    // The cache holds the root's margin-box; the root wraps the img tightly, so pre-sizing the
    // img to (cached − margins) reproduces the loaded layout. When toDOM() calls us before CM6
    // inserts `root` into the document, getComputedStyle returns 0 margin; refine on a microtask
    // right after CM6 mounts it (before paint and rAF measure).
    img.style.height = `${Math.max(1, Math.round(cached - rootVerticalMargins(root)))}px`;
    if (!root.isConnected) {
      queueMicrotask(() => {
        if (root.isConnected && img.style.height) {
          const m = rootVerticalMargins(root);
          if (m > 0) img.style.height = `${Math.max(1, Math.round(cached - m))}px`;
        }
      });
    }
  }
  const settle = (shouldCache: boolean) => {
    img.style.height = "";
    if (shouldCache) {
      const h = root.getBoundingClientRect().height + rootVerticalMargins(root);
      if (h > 0) setImageHeight(key, h);
    }
    try {
      view.requestMeasure();
    } catch {
      // view torn down before the load/error landed — nothing to re-measure
    }
  };
  img.addEventListener("load", () => settle(true));
  img.addEventListener("error", () => settle(false));
}

/** Vertical margins of the widget root (they push following lines but sit outside its rect). */
function rootVerticalMargins(root: HTMLElement): number {
  const cs = window.getComputedStyle(root);
  return (parseFloat(cs.marginTop) || 0) + (parseFloat(cs.marginBottom) || 0);
}

/**
 * Typora-style resize: a drag handle in the image's bottom-right corner. Dragging previews the
 * width live (inline style only); releasing calls `applyWidth` once, which writes the width back
 * into the note's source. The gesture is fully owned by the handle — mousedown/pointerdown are
 * stopped so neither CM6 nor the widget's own swap-to-source click sees it, and NOTHING is
 * dispatched or measured until pointerup (orthogonal to the click-teleport guards by design).
 */
function attachImageResizeHandle(
  view: EditorView,
  wrap: HTMLElement,
  img: HTMLImageElement,
  /** Writes the width into the note source; returns whether a dispatch actually happened. */
  applyWidth: (widthPx: number) => boolean,
): void {
  const handle = document.createElement("span");
  handle.className = "cm-md-image-handle";
  handle.setAttribute("aria-hidden", "true");
  handle.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  let active = false;
  handle.addEventListener("pointerdown", (e) => {
    // Left/primary pointer only: a right-button press must stay a context-menu click (macOS fires
    // contextmenu while the button is held — arming the drag would commit a width write on release),
    // and a second touch mid-drag must not start a competing gesture.
    if (e.button !== 0 || !e.isPrimary || active) return;
    e.preventDefault();
    e.stopPropagation();
    active = true;
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startW = img.getBoundingClientRect().width;
    const prevInlineWidth = img.style.width;
    const prevInlineMax = img.style.maxWidth;
    const maxW = Math.max(60, view.contentDOM.clientWidth - 8);
    let lastW = Math.round(startW);
    handle.setPointerCapture(pointerId);
    wrap.classList.add("cm-md-image-resizing");
    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      lastW = Math.round(Math.min(maxW, Math.max(40, startW + (ev.clientX - startX))));
      img.style.width = `${lastW}px`;
      img.style.maxWidth = "100%";
    };
    const finish = (commit: boolean) => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onCancel);
      wrap.classList.remove("cm-md-image-resizing");
      active = false;
      const committed = commit && Math.abs(lastW - startW) >= 1 && applyWidth(lastW);
      if (!committed) {
        // Cancelled, unchanged, or the write-back aborted (range not found / surgery bailed):
        // restore the source-driven inline width so the screen never diverges from the file.
        img.style.width = prevInlineWidth;
        img.style.maxWidth = prevInlineMax;
      }
    };
    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) finish(true);
    };
    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId === pointerId) finish(false);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onCancel);
  });
  wrap.appendChild(handle);
}

export class ImageWidget extends WidgetType {
  /** src/alt/title are the RAW markdown slices (backslash escapes intact) — the raw src is what a
   *  write-back verifies against the document bytes. Unescaped forms are derived for rendering and
   *  for the `<img>` conversion (baking `\(`/`\"` into the tag would corrupt the note). */
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly title: string | null,
    readonly resolve: (src: string) => string,
    readonly resizable: boolean,
  ) {
    super();
  }
  eq(other: ImageWidget) {
    return (
      other.src === this.src &&
      other.alt === this.alt &&
      other.title === this.title &&
      other.resizable === this.resizable
    );
  }
  private get resolvedSrc(): string {
    return this.resolve(unescapeMarkdown(this.src));
  }
  /** Markdown images carry no width — keyed as "auto" (the rendered, 60%-capped height). */
  get estimatedHeight() {
    return getImageHeight(imageHeightKey(this.resolvedSrc, null)) ?? -1;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("span");
    wrap.className = "cm-md-image-wrap";
    wrap.setAttribute("contenteditable", "false");
    const resolved = this.resolvedSrc;
    const img = document.createElement("img");
    img.src = resolved;
    img.alt = unescapeMarkdown(this.alt);
    if (this.title) img.title = unescapeMarkdown(this.title);
    // No loading="lazy": CM6 only renders lines near the viewport anyway, and a deferred decode
    // grows the line after CM6 measured it — one more late height change under the reader.
    img.className = "cm-md-image";
    trackImageHeight(view, img, wrap, imageHeightKey(resolved, null));
    wrap.appendChild(img);
    if (this.resizable) {
      // Releasing the handle converts the markdown image into a Typora-style HTML <img> — inline
      // HTML is the only markdown-portable width carrier. alt/title survive the conversion.
      attachImageResizeHandle(view, wrap, img, (widthPx) => {
        let pos: number;
        try {
          pos = view.posAtDOM(wrap);
        } catch {
          return false;
        }
        const range = nodeRangeAt(view, pos, ["Image"]);
        if (!range) return false;
        // posAtDOM does NOT throw for a node CM6 disowned mid-gesture — it resolves to 0 or
        // doc.length, which could name a DIFFERENT image. Only rewrite a range whose bytes still
        // contain this widget's raw src.
        if (!view.state.doc.sliceString(range.from, range.to).includes(this.src)) return false;
        view.dispatch({
          changes: {
            from: range.from,
            to: range.to,
            insert: buildImgTag({
              src: unescapeMarkdown(this.src),
              alt: unescapeMarkdown(this.alt),
              title: this.title ? unescapeMarkdown(this.title) : null,
              widthPx,
            }),
          },
          userEvent: "input",
        });
        return true;
      });
    }
    return wrap;
  }
  ignoreEvent(event: Event) {
    // Let mousedown through to CM6: with it ignored, eventBelongsToEditor drops the event and
    // WKWebView's NATIVE caret placement alone decides clicks on the contenteditable=false island —
    // and with the block-level wrap it resolves lower-half hits as "after the island", landing the
    // caret on the NEXT line (the reported mislanded image clicks). CM6's own mousedown resolves
    // via posAtCoords (accurate now that img load re-measures) and preventDefaults the native
    // behavior. The resize handle stops its own mousedown/pointerdown, so dragging is unaffected;
    // all other events stay ignored as before.
    return event.type !== "mousedown";
  }
}

/** The source range of the Table node covering `pos`, computed at runtime (cell edits shift the
 *  cached offset). Walks the syntax tree up to the Table node, then snaps to full lines. */
export function tableRangeAt(view: EditorView, pos: number): { from: number; to: number } | null {
  let node: SyntaxNode | null = syntaxTree(view.state).resolveInner(pos, 1);
  while (node && node.name !== "Table") node = node.parent;
  if (!node) return null;
  const doc = view.state.doc;
  return { from: doc.lineAt(node.from).from, to: doc.lineAt(Math.min(node.to, doc.length)).to };
}

/** WebKit inserts U+00A0 (no-break space) where the user typed a plain space in several typing
 *  positions (cell end, doubled spaces) — `white-space: pre-wrap` prevents most of it, but the
 *  commit path must not serialize whatever remains into the file. GFM cell semantics are plain
 *  spaces, so normalize; `parseTableModel`'s edge trim then drops the trailing ones. */
function normalizeCellText(text: string): string {
  return text.replace(/\u00A0/g, " ");
}

/** Text to serialize for one cell. A cell the user did not edit reads back (NBSP-normalized)
 *  equal to its current source text → keep that source text verbatim, so a U+00A0 the file
 *  already has in an UNTOUCHED cell survives the whole-table rewrite; only edited cells are
 *  normalized. Both sides are normalized before comparing, so this holds even where `innerText`
 *  reports an NBSP as a plain space. */
function cellTextFromDOM(cell: HTMLElement, current: string | undefined): string {
  const typed = normalizeCellText(cell.innerText ?? "");
  return current !== undefined && typed === normalizeCellText(current) ? current : typed;
}

/** Read the whole editable table back from the DOM into a model. `current` is the table parsed
 *  from the current source: its aligns pass through (cells don't carry alignment text) and its
 *  cell texts keep untouched cells byte-exact (`cellTextFromDOM`). Uses `innerText`, not
 *  `textContent`: a multi-line paste makes WebKit insert `<br>`/`<div>`, and `textContent` would
 *  flatten `a<br>b` into `ab` (silently merging two lines); `innerText` yields `a\nb`, which
 *  `escapeCell` then collapses to a space — cells are single-line, so the boundary is kept. */
function tableModelFromDOM(wrap: HTMLElement, current: TableModel): TableModel {
  const { aligns } = current;
  const table = wrap.querySelector("table");
  if (!table) return { header: [], aligns, rows: [] };
  const header = Array.from(table.querySelectorAll<HTMLElement>("thead th"), (c, col) =>
    cellTextFromDOM(c, current.header[col]),
  );
  const rows = Array.from(table.querySelectorAll<HTMLElement>("tbody tr"), (tr, row) =>
    Array.from(tr.querySelectorAll<HTMLElement>("td"), (td, col) =>
      cellTextFromDOM(td, current.rows[row]?.[col]),
    ),
  );
  return { header, aligns, rows };
}

/** Focus a table cell and collapse the caret to its start (`atStart`) or end. */
export function focusCellAt(cell: HTMLElement, atStart: boolean): void {
  cell.focus();
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(cell);
  range.collapse(atStart);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function focusCellEnd(cell: HTMLElement): void {
  focusCellAt(cell, false);
}

/** All contenteditable cells of a table wrap, in DOM (reading) order — the Tab / ←→ traversal order. */
function editableCells(wrap: HTMLElement): HTMLElement[] {
  return Array.from(
    wrap.querySelectorAll<HTMLElement>('th[contenteditable="true"], td[contenteditable="true"]'),
  );
}

/** Move focus to the same column one row up/down (Enter / Shift+Enter). Returns whether it moved
 *  (false at the last row → the caller appends a new row). */
function moveCellByRow(wrap: HTMLElement, target: HTMLElement, dir: 1 | -1): boolean {
  const cell = target.closest("th,td") as HTMLElement | null;
  const row = cell?.parentElement;
  if (!cell || !row) return false;
  const col = Array.from(row.children).indexOf(cell);
  const rows = Array.from(wrap.querySelectorAll<HTMLElement>("tr"));
  const next = rows[rows.indexOf(row) + dir]?.children[col] as HTMLElement | undefined;
  if (next?.isContentEditable) {
    focusCellEnd(next);
    return true;
  }
  return false;
}

/** Viewport x of the collapsed caret (a table cell's DOM selection), for column-preserving exits.
 *  Null when geometry is unavailable → the caller falls back to the line's natural edge. */
function caretClientX(): number | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  const rects = range.getClientRects();
  const rect = rects.length > 0 ? rects[0] : range.getBoundingClientRect();
  return rect && rect.left > 0 ? rect.left : null;
}

/** The document position on `line` nearest viewport x `x` (Word-style column preservation across the
 *  text↔table boundary). `atBottom` picks which VISUAL row of a wrapped line to land on: the last row
 *  (exiting UP into the line above — its bottom row is the one touching the table) vs the first row
 *  (exiting DOWN into the line below). Falls back to that same edge (line end / start) when x is null
 *  or geometry fails. */
function posAtLineX(
  view: EditorView,
  line: { from: number; to: number },
  x: number | null,
  atBottom: boolean,
): number {
  const fallback = atBottom ? line.to : line.from;
  if (x == null) return fallback;
  const coords = view.coordsAtPos(atBottom ? line.to : line.from);
  if (!coords) return fallback;
  // Sample the MIDDLE of the target visual row's height so posAtCoords can't snap onto the adjacent
  // row at a row boundary.
  const pos = view.posAtCoords({ x, y: (coords.top + coords.bottom) / 2 });
  if (pos == null) return fallback;
  return Math.max(line.from, Math.min(pos, line.to));
}

/** Whether the collapsed caret sits at the very start (`atStart`) or end of `cell`'s text — decides
 *  when ←/→ should cross to the adjacent cell / exit the table rather than move within the text. */
function caretAtCellEdge(cell: HTMLElement, atStart: boolean): boolean {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || !sel.isCollapsed) return false;
  const caret = sel.getRangeAt(0);
  if (!cell.contains(caret.startContainer)) return false;
  const probe = document.createRange();
  probe.selectNodeContents(cell);
  if (atStart) probe.setEnd(caret.startContainer, caret.startOffset);
  else probe.setStart(caret.startContainer, caret.startOffset);
  return probe.toString().length === 0;
}

/** Move the cursor OUT of the table, below it (Enter at the last row / ArrowDown / → past the
 *  bottom-right cell). Aligns with Word: `ensureBlank` (Enter) always drops a fresh empty paragraph
 *  after the table and lands there; otherwise the cursor moves onto the line already below, at the
 *  column matching `x` (↓ preserves the column; → passes null → the line start), and only makes a
 *  line when the table is the last block (nowhere to go otherwise). */
function exitTableBelow(
  view: EditorView,
  wrap: HTMLElement,
  ensureBlank: boolean,
  x: number | null = null,
): void {
  const range = tableRangeAt(view, view.posAtDOM(wrap));
  if (!range) return;
  const doc = view.state.doc;
  const after = range.to; // end of the last table line, before its trailing newline
  if (!ensureBlank) {
    // Arrow navigation must never mutate the document: move onto the line already below, or — when
    // the table is the last block, so there is nowhere to go — stay put. (Enter creates a line.)
    if (after < doc.length) {
      // Land on the line below the table — its FIRST visual row is the one adjacent to the table.
      view.dispatch({ selection: { anchor: posAtLineX(view, doc.lineAt(after + 1), x, false) } });
      view.focus();
    }
    return;
  }
  // Insert a BLANK separator line, not just one "\n". GFM (verified against @lezer/markdown) absorbs
  // any non-blank line sitting DIRECTLY below a table body as another TableRow — so with a single
  // newline the caret lands adjacent to the table and the first character typed there gets sucked
  // into the table as a new row (the reported "输入中文时直接新建表格行" bug; not IME-specific, but
  // an IME commit makes it obvious). Two newlines land the caret on a genuine paragraph separated by
  // a blank line — exactly the correct markdown structure "table ⏎⏎ text". (The mirror exitTableAbove
  // needs no such guard: a paragraph line immediately above a table header does not break the table.)
  view.dispatch({
    changes: { from: after, insert: "\n\n" },
    selection: { anchor: after + 2 },
    userEvent: "input",
  });
  view.focus();
}

/** Move the cursor OUT of the table, above it (Shift+Enter at the header / ArrowUp / ← past the
 *  top-left cell). Mirror of `exitTableBelow`; `ensureBlank` inserts a paragraph before the table.
 *  Otherwise lands on the line already above — at the column matching `x` (↑ preserves column), or
 *  at the line END when x is null (← naturally exits to the end of the preceding line). */
function exitTableAbove(
  view: EditorView,
  wrap: HTMLElement,
  ensureBlank: boolean,
  x: number | null = null,
): void {
  const range = tableRangeAt(view, view.posAtDOM(wrap));
  if (!range) return;
  const doc = view.state.doc;
  const before = range.from; // start of the first table line
  if (!ensureBlank) {
    // Arrow navigation must never mutate the document: move onto the line already above, or — when
    // the table is pinned to the top (offset 0), stay put. (Shift+Enter creates a line.)
    if (before > 0) {
      // Land on the line above the table — its LAST visual row is the one adjacent to the table.
      view.dispatch({ selection: { anchor: posAtLineX(view, doc.lineAt(before - 1), x, true) } });
      view.focus();
    }
    return;
  }
  view.dispatch({
    changes: { from: before, insert: "\n" },
    selection: { anchor: before },
    userEvent: "input",
  });
  view.focus();
}

/** Find the (possibly just-rebuilt) editable table wrap whose source position matches `pos`, so
 *  focus can be restored after a structure change (add row) rebuilds the widget DOM. */
export function findTableWrap(view: EditorView, pos: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestDelta = Infinity;
  for (const w of view.contentDOM.querySelectorAll<HTMLElement>(".cm-md-table-wrap")) {
    try {
      const delta = Math.abs(view.posAtDOM(w) - pos);
      if (delta < bestDelta) {
        bestDelta = delta;
        best = w;
      }
    } catch {
      // posAtDOM can throw for a node detached mid-update — skip it.
    }
  }
  return best;
}

/** Re-focus the cell at (row, col) — row < 0 = header — after a structure change rebuilds the widget
 *  DOM. Used by the right-click structure commands (tableCommands) AND the in-cell undo/redo route:
 *  an undo/redo that crosses a row/column-count change makes updateDOM bail → CM6 rebuilds the
 *  widget and destroys the focused cell, so the caret must be put back. Tries synchronously, then
 *  falls back to double-rAF once CM6 has flushed the rebuilt DOM. */
export function restoreCellFocus(
  view: EditorView,
  tableFrom: number,
  row: number,
  col: number,
): void {
  const attempt = (): boolean => {
    const w = findTableWrap(view, tableFrom);
    if (!w) return false;
    const cell =
      row < 0
        ? w.querySelectorAll<HTMLElement>("thead th")[col]
        : w.querySelectorAll<HTMLElement>("tbody tr")[row]?.querySelectorAll<HTMLElement>("td")[
            col
          ];
    if (cell) {
      focusCellEnd(cell);
      return true;
    }
    return false;
  };
  if (!attempt()) requestAnimationFrame(() => requestAnimationFrame(attempt));
}

/**
 * Returns the document start offset of each non-empty line in `source` (matching `parseTableModel`'s
 * `line.trim().length > 0` filter so `[0]` is the header, `[1]` the separator, and `[2 + r]` body row `r`).
 */
export function tableRowOffsets(source: string, baseFrom: number): number[] {
  const offsets: number[] = [];
  let pos = baseFrom;
  for (const line of source.split("\n")) {
    if (line.trim().length > 0) {
      offsets.push(pos);
    }
    pos += line.length + 1;
  }
  return offsets;
}

/**
 * Maps a vertical click ratio (`[0, 1]`) inside a tall read-only block widget to the line-start
 * document offset inside `source` for multi-line blocks; single-line blocks return `baseFrom`.
 */
export function sourceOffsetAtRatio(source: string, baseFrom: number, ratio: number): number {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 0));
  const lines = source.split("\n");
  if (lines.length > 1) {
    const targetIdx = Math.min(lines.length - 1, Math.floor(clamped * lines.length));
    let pos = baseFrom;
    for (let i = 0; i < targetIdx; i++) {
      pos += lines[i].length + 1;
    }
    return pos;
  }
  return baseFrom;
}

/**
 * When a tall read-only block widget whose top was scrolled above the viewport swaps to raw source,
 * CM6's scrollAnchor stays anchored on the block's top above the viewport and does not adjust
 * scrollTop if the clicked lower line shifts vertically. Wait one rAF so CM6 finishes its own
 * measure/scrollAnchor pass for any height changes above the block first (preventing CM6's
 * scrollAnchor from double-adding its offset on top of ours), then measure the new caret line
 * and shift scrollTop (updating scroll-freeze via `_onAnchorCorrect`) so the clicked row stays
 * at `clickedY`.
 */
function keepClickedPosOnScreen(
  view: EditorView,
  pos: number,
  clickedY: number,
  wasTopOffscreen: boolean,
): void {
  if (!wasTopOffscreen) return;
  requestAnimationFrame(() => {
    if (!view.dom.isConnected) return;
    view.requestMeasure({
      read(v) {
        try {
          const c = v.coordsAtPos(pos);
          return c ? c.top - clickedY : null;
        } catch {
          return null;
        }
      },
      write(delta, v) {
        if (delta == null || Math.abs(delta) <= 2) return;
        const prev = v.scrollDOM.scrollTop;
        v.scrollDOM.scrollTop = Math.max(0, prev + delta);
        const actual = v.scrollDOM.scrollTop - prev;
        if (Math.abs(actual) > 0.5) {
          (v as unknown as { _onAnchorCorrect?: (d: number) => void })._onAnchorCorrect?.(actual);
        }
      },
    });
  });
}

/**
 * Renders a GFM pipe table via the fuzz-hardened `tableModel` (the same parse/serialize for both
 * render and edit — no duplicate parser). Reports an `estimatedHeight` so an off-screen table is
 * not under-estimated to ~0 — the same anti-jump lever as `CodeBlockWidget` (task #8).
 *
 * Read-only (`editable=false`): a static table; clicking drops the cursor into the source
 * (swap-to-source). Used for ambiguous/overflow tables and read-only editors.
 *
 * Editable (`editable=true`, Level B): every cell is `contentEditable`; the cursor lives in the
 * cell and the table never swaps to source. On input the WHOLE table is read from the DOM,
 * re-serialized through `serializeTable` (byte fidelity locked by tableModel's fuzz suite) and the
 * table's source range — found at runtime via `posAtDOM` + the syntax tree — is replaced in one
 * `input.type` transaction. `updateDOM` then patches the cells in place (skipping the focused one),
 * so the caret + IME composition survive a keystroke while undo / external edits still show up. A
 * composition gate defers the rewrite until the IME ends.
 *
 * ★ The interaction layer (contenteditable inside a CM6 block widget, IME, focus across rebuilds)
 * MUST be verified on the real WKWebView — the headless suite cannot exercise it. Byte fidelity of
 * the serialize path is already locked by tableModel.test.ts.
 */
export class TableWidget extends WidgetType {
  private readonly model: TableModel | null;
  constructor(
    readonly source: string,
    readonly from: number,
    readonly lineHeightPx: number,
    readonly editable: boolean,
  ) {
    super();
    this.model = parseTableModel(source);
  }
  eq(other: TableWidget) {
    return (
      other.editable === this.editable &&
      other.from === this.from &&
      other.lineHeightPx === this.lineHeightPx &&
      other.source === this.source
    );
  }
  /**
   * Sync the existing DOM to the new model instead of rebuilding — the key to making undo / any
   * external content change show up WHILE a keystroke keeps its caret. (Earlier this widget used a
   * structure-only `eq` to dodge rebuilds on keystroke, but that also dodged them on *undo* → the
   * doc reverted yet the cell DOM stayed stale, so undo looked broken.) Now `eq` compares source, so
   * any content change calls `updateDOM`: we patch each cell's text in place, skipping the focused
   * cell (the user is typing there; the browser already shows it and we must not move the caret).
   * A structure change (row/col added) can't be reconciled in place → return false so CM6 rebuilds
   * (focus is then restored by the appendRow path).
   */
  updateDOM(dom: HTMLElement, _view: EditorView): boolean {
    if (!this.editable) return false; // read-only: cheap to rebuild, no caret to protect
    const model = this.model;
    const table = dom.querySelector("table");
    if (!model || !table) return false;
    const headerCells = Array.from(table.querySelectorAll<HTMLElement>("thead th"));
    const bodyRows = Array.from(table.querySelectorAll<HTMLElement>("tbody tr"));
    if (headerCells.length !== model.header.length || bodyRows.length !== model.rows.length) {
      return false; // structure changed → let CM6 rebuild
    }
    const active = document.activeElement;
    const sync = (cell: HTMLElement | undefined, text: string, col: number) => {
      if (!cell) return;
      // Alignment can change without a structure change (the "set column align" command edits the
      // separator row only) → reconcile textAlign too, else the menu action wouldn't show.
      const align = model.aligns[col];
      cell.style.textAlign = align ?? "";
      // The FOCUSED cell is compared edge-whitespace-tolerantly: the model trims cell edges (GFM
      // ignores them) while the browser keeps what was typed (incl. WebKit's U+00A0 stand-in), so a
      // strict compare would reset the cell under the caret during normal typing — the "cell-end
      // space is swallowed / NBSP lands in the file" bug. NBSP counts as a space and leading/
      // trailing whitespace is ignored on both sides; only genuinely different content (undo or an
      // external change) still resets. Non-focused cells keep the strict sync below.
      const same =
        cell === active
          ? normalizeCellText(cell.textContent ?? "").trim() === text.trim()
          : cell.textContent === text;
      if (same) return;
      if (cell === active) {
        // The focused cell's DOM differs from the model. During the user's own typing the commit
        // serializes from this DOM, so model === DOM and we returned above. Reaching here means an
        // undo/redo or external change reverted the doc while this cell stayed focused → its DOM is
        // stale (the "Cmd+Z shows old text, keep typing resurrects it" bug). Sync it, then put the
        // caret back at the end so editing continues on the corrected text.
        cell.textContent = text;
        focusCellEnd(cell);
      } else {
        cell.textContent = text;
      }
    };
    model.header.forEach((text, c) => sync(headerCells[c], text, c));
    bodyRows.forEach((tr, r) => {
      const tds = tr.querySelectorAll<HTMLElement>("td");
      model.header.forEach((_, c) => sync(tds[c], model.rows[r]?.[c] ?? "", c));
    });
    return true;
  }
  /**
   * One rendered row ≈ one editor line (0.93em text + 0.35em×2 cell padding ≈ the default
   * line height) plus ~1 line for the wrap's vertical margin. Approximate on purpose: tables
   * are not the teleport main driver, this just keeps CM6's off-screen height map honest.
   */
  get estimatedHeight() {
    const rowCount = this.model
      ? 1 + this.model.rows.length
      : this.source.split("\n").filter((l) => l.trim().length > 0).length;
    return rowCount * this.lineHeightPx + this.lineHeightPx;
  }
  private makeCell(tag: "th" | "td", text: string, align: TableAlign): HTMLElement {
    const cell = document.createElement(tag);
    cell.textContent = text;
    if (align) cell.style.textAlign = align;
    if (this.editable) {
      cell.contentEditable = "true";
      cell.spellcheck = false;
    }
    return cell;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-table-wrap";
    const model = this.model;
    if (!model) {
      wrap.textContent = this.source;
      return wrap;
    }
    // Mark the widget atomic so CM6 does not manage its content; editable cells are nested
    // contenteditable=true islands inside (CM6 ignores mutations within widget DOM).
    wrap.setAttribute("contenteditable", "false");
    const aligns = model.aligns;
    const table = document.createElement("table");
    table.className = "cm-md-table";
    const rowOffsets = !this.editable ? tableRowOffsets(this.source, this.from) : null;
    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    if (rowOffsets) headRow.dataset.from = String(rowOffsets[0] ?? this.from);
    model.header.forEach((cell, i) =>
      headRow.appendChild(this.makeCell("th", cell, aligns[i] ?? null)),
    );
    thead.appendChild(headRow);
    table.appendChild(thead);
    const tbody = document.createElement("tbody");
    model.rows.forEach((row, r) => {
      const tr = document.createElement("tr");
      if (rowOffsets) tr.dataset.from = String(rowOffsets[2 + r] ?? this.from);
      model.header.forEach((_, i) =>
        tr.appendChild(this.makeCell("td", row[i] ?? "", aligns[i] ?? null)),
      );
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    wrap.appendChild(table);

    if (!this.editable) {
      wrap.addEventListener("mousedown", (event) => {
        const wrapRect = wrap.getBoundingClientRect();
        const scRect = view.scrollDOM.getBoundingClientRect();
        const wasTopOffscreen = wrapRect.top < scRect.top;
        let baseFrom = this.from;
        try {
          baseFrom = view.posAtDOM(wrap);
        } catch {
          // fall back to construction-time offset
        }
        const row = (event.target as HTMLElement | null)?.closest("tr") as HTMLElement | null;
        const rowFrom = row?.dataset.from ? Number(row.dataset.from) : Number.NaN;
        const rawPos = Number.isFinite(rowFrom)
          ? rowFrom + (baseFrom - this.from)
          : sourceOffsetAtRatio(
              this.source,
              baseFrom,
              wrapRect.height > 0 ? (event.clientY - wrapRect.top) / wrapRect.height : 0,
            );
        const pos = Math.min(view.state.doc.length, Math.max(0, rawPos));
        event.preventDefault();
        // No scrollIntoView (see CodeBlockWidget): the table is already on-screen; keep the
        // clicked line anchored at clickedY if the widget top was scrolled out of view.
        view.dispatch({ selection: { anchor: pos } });
        view.focus();
        keepClickedPosOnScreen(view, pos, event.clientY, wasTopOffscreen);
      });
      return wrap;
    }
    this.wireEditing(view, wrap);
    return wrap;
  }
  /** Attach the Level B edit handlers (delegated on the wrap; input/composition bubble). */
  private wireEditing(view: EditorView, wrap: HTMLElement): void {
    let composing = false;
    // Resolve the table's CURRENT source range + model (column alignments, cell texts) fresh on
    // every commit/append. The model must NOT be captured in this closure: the "set column align"
    // command edits only the separator row and applies via updateDOM (no rebuild → this closure
    // keeps living), so a captured aligns would go stale and silently rewrite the alignment back to
    // the old value on the next cell edit or add-row — corrupting the user's file.
    const currentTable = (): { range: { from: number; to: number }; model: TableModel } => {
      const range = tableRangeAt(view, view.posAtDOM(wrap)) ?? {
        from: this.from,
        to: this.from + this.source.length,
      };
      const model = parseTableModel(view.state.doc.sliceString(range.from, range.to)) ??
        this.model ?? { header: [], aligns: [], rows: [] };
      return { range, model };
    };
    const commit = () => {
      const { range, model } = currentTable();
      const next = serializeTable(tableModelFromDOM(wrap, model));
      // No-op guard: skip the dispatch (and its undo entry) when nothing changed.
      if (view.state.doc.sliceString(range.from, range.to) === next) return;
      // userEvent input.type → merges consecutive keystrokes into one undo step and marks the
      // note dirty. NOT externalSync (this is a real edit). Range is replaced wholesale, so the
      // serialize path's byte-fidelity (fuzz-locked) is what guarantees no corruption.
      view.dispatch({
        changes: { from: range.from, to: range.to, insert: next },
        userEvent: "input.type",
      });
    };
    wrap.addEventListener("compositionstart", () => {
      composing = true;
    });
    wrap.addEventListener("compositionend", () => {
      composing = false;
      commit();
    });
    wrap.addEventListener("input", () => {
      // Defer while an IME composition is active — committing mid-compose would rebuild and break
      // the candidate window / drop CJK. compositionend commits once.
      if (composing) return;
      commit();
    });
    // Navigation only — Tab/Enter/arrows move between cells and exit the table; they NEVER add a
    // table row (all structure changes go through the right-click menu, so behaviour is uniform).
    // preventDefault + stopPropagation so CM6's indentWithTab / Enter-newline / caret movement don't
    // fire inside the cell.
    wrap.addEventListener("keydown", (event) => {
      // IME composition: a CJK candidate is confirmed with Enter (and paged with Tab). Let the IME
      // handle those — hijacking them would drop the candidate, and stopPropagation would also rob
      // CM6's own composition guards. keyCode 229 is the legacy "input pending" signal Safari /
      // WebView2 still emit during composition.
      if (event.isComposing || event.keyCode === 229) return;
      const target = event.target as HTMLElement;

      // Undo/redo: the cell is a widget island (ignoreEvent=true) so CM6's keymap never sees the
      // keystroke and the browser's native contenteditable undo — which knows nothing of our
      // dispatched transactions — swallows it (Cmd+Z looked dead). Route it to CM6's history.
      // Cmd/Ctrl+Z = undo, Cmd/Ctrl+Shift+Z or Cmd/Ctrl+Y = redo.
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (mod && (key === "z" || key === "y")) {
        event.preventDefault();
        event.stopPropagation();
        // If the history step crosses a structural change (row/col count differs) updateDOM bails and
        // CM6 rebuilds the widget, destroying the focused cell → capture its coords now and restore
        // focus after, mirroring the menu commands' restoreCellFocus. (For a content-only step
        // updateDOM patches in place; the restore then just re-lands on the same cell — harmless.)
        let tableFrom = this.from;
        try {
          tableFrom = view.posAtDOM(wrap);
        } catch {
          // detached — fall back to the construction-time position
        }
        const cellEl = target.closest("th,td") as HTMLElement | null;
        let row = 0;
        let col = 0;
        if (cellEl?.parentElement) {
          col = Array.from(cellEl.parentElement.children).indexOf(cellEl);
          const tbody = cellEl.parentElement.parentElement;
          row =
            cellEl.tagName === "TH" || !tbody
              ? -1
              : Array.from(tbody.children).indexOf(cellEl.parentElement);
        }
        const isRedo = event.shiftKey || key === "y";
        (isRedo ? redo : undo)(view);
        restoreCellFocus(view, tableFrom, row, col);
        return;
      }

      // Alt/Cmd/Ctrl+Arrow are the OS word / line / document caret commands — never repurpose them as
      // cell navigation (that would hijack Alt+→ word-right, Cmd+→ line-end, etc. at a cell edge).
      const arrowMod = event.altKey || event.metaKey || event.ctrlKey;
      if (event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        const cells = editableCells(wrap);
        const next = cells[cells.indexOf(target) + (event.shiftKey ? -1 : 1)];
        if (next) focusCellEnd(next);
      } else if (event.key === "ArrowUp" && !arrowMod) {
        event.preventDefault();
        event.stopPropagation();
        // Same-column cell above; at the header row, exit above the table keeping the column (x).
        if (!moveCellByRow(wrap, target, -1)) exitTableAbove(view, wrap, false, caretClientX());
      } else if (event.key === "ArrowDown" && !arrowMod) {
        event.preventDefault();
        event.stopPropagation();
        // Same-column cell below; past the last row, exit below the table keeping the column (x).
        if (!moveCellByRow(wrap, target, 1)) exitTableBelow(view, wrap, false, caretClientX());
      } else if (event.key === "ArrowRight" && !arrowMod && !event.shiftKey) {
        // Only act at the cell's text END — mid-text, let native move the caret one char right.
        const cell = target.closest<HTMLElement>("th,td");
        if (cell && caretAtCellEdge(cell, false)) {
          event.preventDefault();
          event.stopPropagation();
          const cells = editableCells(wrap);
          const next = cells[cells.indexOf(cell) + 1];
          // → into the start of the next cell; past the bottom-right cell → after the table (B3).
          if (next) focusCellAt(next, true);
          else exitTableBelow(view, wrap, false);
        }
      } else if (event.key === "ArrowLeft" && !arrowMod && !event.shiftKey) {
        // Only act at the cell's text START — mid-text, let native move the caret one char left.
        const cell = target.closest<HTMLElement>("th,td");
        if (cell && caretAtCellEdge(cell, true)) {
          event.preventDefault();
          event.stopPropagation();
          const cells = editableCells(wrap);
          const prev = cells[cells.indexOf(cell) - 1];
          // ← into the end of the previous cell; before the top-left cell → before the table (B4).
          if (prev) focusCellAt(prev, false);
          else exitTableAbove(view, wrap, false);
        }
      } else if (event.key === "Enter") {
        // Cells are single-line: block the newline. Enter goes down a row; at the last row it exits
        // the table by opening a fresh paragraph below (Word-style "type after the table"). Shift+
        // Enter is the mirror upward — the only way to add text above a table pinned to the top.
        event.preventDefault();
        event.stopPropagation();
        if (event.shiftKey) {
          if (!moveCellByRow(wrap, target, -1)) exitTableAbove(view, wrap, true);
        } else {
          if (!moveCellByRow(wrap, target, 1)) exitTableBelow(view, wrap, true);
        }
      }
    });
  }
  ignoreEvent() {
    // Editable: let native contenteditable handle clicks/keys inside the widget. Read-only: false
    // so the mousedown handler can swap to source.
    return this.editable;
  }
}

// ===== Raw HTML rendering (HTMLBlock / HTMLTag) — read-only, swap-to-source. =====

// Tags/attributes allowed when rendering raw HTML inside a live-preview widget: tables +
// inline formatting + images. DOMPurify strips <script>, event handlers and javascript: URLs.
const HTML_ALLOWED_TAGS = [
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
  "caption",
  "colgroup",
  "col",
  "img",
  "a",
  "b",
  "strong",
  "i",
  "em",
  "u",
  "s",
  "del",
  "ins",
  "mark",
  "sub",
  "sup",
  "br",
  "span",
  "div",
  "p",
  "code",
  "pre",
  "kbd",
  "samp",
  "small",
  "abbr",
  "center",
  "ul",
  "ol",
  "li",
  "hr",
  "blockquote",
  "details",
  "summary",
];
const HTML_ALLOWED_ATTR = [
  "href",
  "title",
  "src",
  "alt",
  "width",
  "height",
  "style",
  "align",
  "valign",
  "colspan",
  "rowspan",
  "scope",
  "class",
  "target",
  "rel",
  "open",
];

/**
 * Sanitizes a raw HTML fragment (DOMPurify) and resolves any `<img src>` through the same
 * resolver markdown images use, so vault-local paths load. Returns a fragment ready to append.
 */
function renderHtmlFragment(
  source: string,
  resolveImageSrc: (src: string) => string,
): DocumentFragment {
  const frag = DOMPurify.sanitize(source, {
    ALLOWED_TAGS: HTML_ALLOWED_TAGS,
    ALLOWED_ATTR: HTML_ALLOWED_ATTR,
    RETURN_DOM_FRAGMENT: true,
  }) as DocumentFragment | null;
  if (!frag) return document.createDocumentFragment();
  for (const img of frag.querySelectorAll("img")) {
    const raw = img.getAttribute("src");
    if (raw) img.setAttribute("src", resolveImageSrc(raw));
  }
  return frag;
}

/** Estimated height for an img-only raw-HTML widget, from the rendered-height cache. */
function imgOnlyHtmlEstimatedHeight(source: string, resolve: (src: string) => string): number {
  if (!isImageOnlyHtml(source)) return -1;
  const info = parseImgTag(source);
  if (!info) return -1;
  return getImageHeight(imageHeightKey(resolve(info.src), info.widthPx)) ?? -1;
}

/**
 * When an img-only raw-HTML widget just rendered, wire up height tracking + the resize handle.
 * Resizing surgically updates the tag's style width in the note source (`setImgTagWidth` — every
 * other byte of the user's tag is preserved; on any parse doubt it returns null and the resize is
 * dropped). The tag source and its range are re-read from the CURRENT document at release time —
 * never from construction-time state (the aligns-staleness lesson from tables).
 */
function wireImgOnlyHtml(
  view: EditorView,
  host: HTMLElement,
  source: string,
  resolve: (src: string) => string,
  resizable: boolean,
  nodeNames: readonly string[],
): void {
  if (!isImageOnlyHtml(source)) return;
  const info = parseImgTag(source);
  const img = host.querySelector("img");
  if (!info || !img) return;
  trackImageHeight(view, img, host, imageHeightKey(resolve(info.src), info.widthPx));
  if (!resizable) return;
  // Position the handle on the image itself, not the (possibly full-width) widget box.
  const imgWrap = document.createElement("span");
  imgWrap.className = "cm-md-image-wrap cm-md-image-wrap--html";
  img.replaceWith(imgWrap);
  imgWrap.appendChild(img);
  attachImageResizeHandle(view, imgWrap, img, (widthPx) => {
    let pos: number;
    try {
      pos = view.posAtDOM(host);
    } catch {
      return false;
    }
    // nodeRangeNear: an indented HTMLBlock starts AFTER the line-start the widget anchors at.
    const range = nodeRangeNear(view, pos, nodeNames);
    if (!range) return false;
    const current = view.state.doc.sliceString(range.from, range.to);
    // posAtDOM does NOT throw for a disowned node (it resolves to 0/doc.length) — only operate on
    // a range that still holds THIS image's tag. setImgTagWidth's img-only guard does the rest.
    if (parseImgTag(current)?.src !== info.src) return false;
    const next = setImgTagWidth(current, widthPx);
    if (next == null || next === current) return false;
    view.dispatch({
      changes: { from: range.from, to: range.to, insert: next },
      userEvent: "input",
    });
    return true;
  });
}

/** Read-only render of a block-level raw HTML node (`<table>`, `<div>`, …). Click → edit source. */
export class HtmlBlockWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
    readonly resolveImageSrc: (src: string) => string,
    readonly resizable: boolean,
    readonly lineHeightPx: number,
  ) {
    super();
  }
  eq(other: HtmlBlockWidget) {
    return (
      other.source === this.source &&
      other.from === this.from &&
      other.resizable === this.resizable &&
      other.lineHeightPx === this.lineHeightPx
    );
  }
  get estimatedHeight() {
    const imgOnly = imgOnlyHtmlEstimatedHeight(this.source, this.resolveImageSrc);
    if (imgOnly > 0) return imgOnly;
    // Crude seed for arbitrary rendered HTML (a <table> block etc.): one rendered line per source
    // line. Without it the whole block is estimated at ONE line height — the same off-screen
    // under-estimate class as the click-teleport family (task #8 principle).
    const lines = this.source.split("\n").filter((l) => l.trim().length > 0).length;
    return Math.max(1, lines) * this.lineHeightPx;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-html-block";
    wrap.appendChild(renderHtmlFragment(this.source, this.resolveImageSrc));
    // Read-only: clicking drops the cursor at the row corresponding to the click position
    // instead of always jumping to `this.from` (which sits off-screen for tall blocks).
    // The resize handle stops its own mousedown, so a drag never triggers the swap.
    wrap.addEventListener("mousedown", (event) => {
      const wrapRect = wrap.getBoundingClientRect();
      const scRect = view.scrollDOM.getBoundingClientRect();
      const wasTopOffscreen = wrapRect.top < scRect.top;
      let baseFrom = this.from;
      try {
        baseFrom = view.posAtDOM(wrap);
      } catch {
        // fall back to construction-time offset
      }
      const ratio = wrapRect.height > 0 ? (event.clientY - wrapRect.top) / wrapRect.height : 0;
      const pos = Math.min(
        view.state.doc.length,
        Math.max(0, sourceOffsetAtRatio(this.source, baseFrom, ratio)),
      );
      event.preventDefault();
      view.dispatch({ selection: { anchor: pos } });
      view.focus();
      keepClickedPosOnScreen(view, pos, event.clientY, wasTopOffscreen);
    });
    wireImgOnlyHtml(view, wrap, this.source, this.resolveImageSrc, this.resizable, ["HTMLBlock"]);
    return wrap;
  }
  ignoreEvent() {
    return false;
  }
}

/** Read-only render of an inline raw HTML node (`<img>`, `<span>`, …). */
export class HtmlInlineWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly resolveImageSrc: (src: string) => string,
    readonly resizable: boolean,
  ) {
    super();
  }
  eq(other: HtmlInlineWidget) {
    return other.source === this.source && other.resizable === this.resizable;
  }
  get estimatedHeight() {
    return imgOnlyHtmlEstimatedHeight(this.source, this.resolveImageSrc);
  }
  toDOM(view: EditorView) {
    const span = document.createElement("span");
    span.className = "cm-md-html-inline";
    span.appendChild(renderHtmlFragment(this.source, this.resolveImageSrc));
    wireImgOnlyHtml(view, span, this.source, this.resolveImageSrc, this.resizable, ["HTMLTag"]);
    return span;
  }
  ignoreEvent(event: Event) {
    // Same as ImageWidget: let CM6 place the caret for a mousedown on this contenteditable=false
    // island instead of WKWebView's native island heuristic (which lands lower-half clicks on the
    // next line). The resize handle stops its own mousedown, so dragging is unaffected.
    return event.type !== "mousedown";
  }
}
