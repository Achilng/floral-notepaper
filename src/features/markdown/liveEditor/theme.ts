import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

/**
 * CodeMirror theme for the WYSIWYG live editor. Colors are pulled from the
 * app's CSS custom properties so light/dark themes follow automatically.
 */
export function liveEditorTheme(fontSize: number) {
  return EditorView.theme({
    "&": {
      color: "var(--color-ink-soft)",
      backgroundColor: "transparent",
      fontSize: `${fontSize}px`,
      height: "100%",
    },
    ".cm-scroller": {
      fontFamily: "var(--font-body)",
      lineHeight: "1.9",
      overflow: "auto",
      padding: "0",
    },
    ".cm-content": {
      caretColor: "var(--color-bamboo)",
      padding: "4px 0 40vh 0",
      maxWidth: "100%",
    },
    "&.cm-focused": {
      outline: "none",
    },
    ".cm-cursor, .cm-dropCursor": {
      borderLeftColor: "var(--color-bamboo)",
      borderLeftWidth: "2px",
    },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": {
      backgroundColor: "color-mix(in srgb, var(--color-bamboo) 22%, transparent)",
    },
    ".cm-line": {
      padding: "0 2px",
    },
    ".cm-gutters": {
      backgroundColor: "transparent",
      color: "var(--color-ink-ghost)",
      border: "none",
      borderRight: "1px solid color-mix(in srgb, var(--color-paper-deep) 70%, transparent)",
      marginRight: "0.6em",
    },
    ".cm-lineNumbers .cm-gutterElement": {
      color: "var(--color-ink-ghost)",
      opacity: "0.55",
      minWidth: "2.2em",
      padding: "0 0.5em 0 0.6em",
      fontVariantNumeric: "tabular-nums",
    },
    // “行”模式：活动【源码行】= 染色 + 行前竖线（inset 阴影画，不挤内容）。
    // 注：高光的是整条源码行；中文长段=单源码行折行时即整段（非单视觉行，见设置说明）。
    ".cm-activeLine": {
      backgroundColor: "color-mix(in srgb, var(--color-bamboo) 12%, transparent)",
      boxShadow: "inset 2px 0 0 var(--color-bamboo)",
    },
    // “块 / 块+行”模式：所在块整体淡染（覆盖整块、无竖线，浅一点让当前行更突出）。
    ".cm-md-active-block": {
      backgroundColor: "color-mix(in srgb, var(--color-bamboo) 6%, transparent)",
    },
    // “块+行”模式下块内当前源码行：更深 + 行前竖线。定义晚于 .cm-md-active-block，
    // 当前行同时带两类时此规则的底色胜出。
    ".cm-md-active-block-line": {
      backgroundColor: "color-mix(in srgb, var(--color-bamboo) 14%, transparent)",
      boxShadow: "inset 2px 0 0 var(--color-bamboo)",
    },

    // --- Markdown live-preview element styling ---
    ".cm-md-h1": {
      fontSize: "1.57em",
      fontWeight: "700",
      fontFamily: "var(--font-display)",
      color: "var(--color-ink)",
      lineHeight: "1.5",
    },
    ".cm-md-h2": {
      fontSize: "1.32em",
      fontWeight: "700",
      fontFamily: "var(--font-display)",
      color: "var(--color-ink)",
      lineHeight: "1.5",
    },
    ".cm-md-h3": {
      fontSize: "1.15em",
      fontWeight: "700",
      fontFamily: "var(--font-display)",
      color: "var(--color-ink)",
      lineHeight: "1.6",
    },
    ".cm-md-h4, .cm-md-h5, .cm-md-h6": {
      fontSize: "1.04em",
      fontWeight: "600",
      fontFamily: "var(--font-display)",
      color: "var(--color-ink)",
      lineHeight: "1.6",
    },
    ".cm-md-strong": {
      fontWeight: "700",
      color: "var(--color-ink)",
    },
    ".cm-md-em": {
      fontStyle: "italic",
      color: "var(--color-bamboo-light)",
    },
    ".cm-md-strike": {
      textDecoration: "line-through",
      color: "var(--color-ink-faint)",
    },
    ".cm-md-inline-code": {
      fontFamily: "var(--font-mono)",
      fontSize: "0.88em",
      backgroundColor: "var(--color-paper-warm)",
      color: "var(--color-bamboo)",
      borderRadius: "4px",
      padding: "0.1em 0.35em",
    },
    ".cm-md-link": {
      color: "var(--color-bamboo)",
      textDecoration: "underline",
      textUnderlineOffset: "2px",
      cursor: "pointer",
    },
    ".cm-md-url, .cm-md-mark-hidden": {
      color: "var(--color-ink-ghost)",
    },
    ".cm-md-quote": {
      color: "color-mix(in srgb, var(--color-ink-soft) 80%, transparent)",
      fontStyle: "italic",
      borderLeft: "2px solid color-mix(in srgb, var(--color-bamboo) 40%, transparent)",
      paddingLeft: "0.9em !important",
    },
    ".cm-md-list-line": {
      // nothing special yet, hook for future
    },

    // --- Fenced code block ---
    ".cm-md-code-block": {
      backgroundColor: "color-mix(in srgb, var(--color-paper-warm) 80%, transparent)",
      fontFamily: "var(--font-mono)",
      fontSize: "0.88em",
      paddingLeft: "1em",
      paddingRight: "1em",
    },
    ".cm-md-code-block-first": {
      borderTopLeftRadius: "6px",
      borderTopRightRadius: "6px",
      paddingTop: "0.3em !important",
    },
    ".cm-md-code-block-last": {
      borderBottomLeftRadius: "6px",
      borderBottomRightRadius: "6px",
      paddingBottom: "0.3em !important",
    },
    ".cm-md-fence-mark": {
      color: "var(--color-ink-ghost)",
      fontFamily: "var(--font-mono)",
      fontSize: "0.85em",
    },

    // --- Widgets ---
    ".cm-md-hr": {
      display: "inline-block",
      width: "100%",
      verticalAlign: "middle",
      height: "1px",
      backgroundColor: "var(--color-paper-deep)",
    },
    ".cm-md-task": {
      marginRight: "0.4em",
      accentColor: "var(--color-bamboo)",
      cursor: "pointer",
      verticalAlign: "middle",
    },
    ".cm-md-image": {
      display: "block",
      maxWidth: "60%",
      margin: "0.4em auto",
      borderRadius: "4px",
    },
    // Resize wrapper: takes over the image's layout role (block / 60% cap / centered) so the
    // handle can anchor to the image's own corner; `fit-content` keeps margin-auto centering.
    ".cm-md-image-wrap": {
      position: "relative",
      display: "block",
      width: "fit-content",
      maxWidth: "60%",
      margin: "0.4em auto",
    },
    ".cm-md-image-wrap > .cm-md-image": {
      maxWidth: "100%",
      margin: "0",
    },
    // Raw-HTML <img> keeps its natural inline placement — no 60% cap, the user's width rules.
    ".cm-md-image-wrap.cm-md-image-wrap--html": {
      display: "inline-block",
      maxWidth: "100%",
      margin: "0",
      verticalAlign: "bottom",
    },
    // While dragging, lift the 60% cap so the live preview can grow past it (the written width
    // is an explicit HTML width and won't be capped after commit either).
    ".cm-md-image-wrap.cm-md-image-resizing": {
      maxWidth: "100%",
    },
    ".cm-md-image-handle": {
      position: "absolute",
      right: "3px",
      bottom: "6px",
      width: "11px",
      height: "11px",
      boxSizing: "border-box",
      border: "2px solid var(--color-bamboo)",
      backgroundColor: "var(--color-paper)",
      borderRadius: "3px",
      cursor: "nwse-resize",
      opacity: "0",
      transition: "opacity 0.12s ease",
      touchAction: "none",
    },
    ".cm-md-image-wrap:hover .cm-md-image-handle, .cm-md-image-resizing .cm-md-image-handle": {
      opacity: "1",
    },
    // Padding, not margin: CM6 measures block widgets by border box (see .cm-md-table-wrap).
    ".cm-md-html-block": {
      padding: "0.4em 0",
      overflowX: "auto",
    },
    ".cm-md-html-block table": {
      borderCollapse: "collapse",
    },
    ".cm-md-html-block th, .cm-md-html-block td": {
      border: "1px solid color-mix(in srgb, var(--color-paper-deep) 70%, transparent)",
      padding: "0.3em 0.6em",
    },
    ".cm-md-html-block img": {
      maxWidth: "100%",
    },
    ".cm-md-html-inline img": {
      maxWidth: "100%",
      verticalAlign: "middle",
    },
    ".cm-md-bullet, .cm-md-bullet-raw": {
      display: "inline-block",
      width: "1.3em",
      textAlign: "center",
    },
    ".cm-md-bullet": {
      color: "var(--color-bamboo)",
    },
    ".cm-md-bullet-raw": {
      color: "var(--color-ink-ghost)",
    },
  });
}

/**
 * Syntax highlighting for code inside fenced blocks. Kept muted to match the
 * paper aesthetic.
 */
export const liveHighlightStyle = HighlightStyle.define([
  { tag: t.keyword, color: "var(--color-bamboo)" },
  { tag: [t.string, t.special(t.string)], color: "#a06a3d" },
  {
    tag: [t.comment, t.lineComment, t.blockComment],
    color: "var(--color-ink-ghost)",
    fontStyle: "italic",
  },
  { tag: [t.number, t.bool, t.null], color: "#9a5b9a" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#3a6ea5" },
  { tag: [t.typeName, t.className, t.namespace], color: "#2d7d6f" },
  { tag: [t.propertyName, t.attributeName], color: "#7a6a3d" },
  { tag: [t.operator, t.punctuation], color: "var(--color-ink-faint)" },
  { tag: [t.variableName], color: "var(--color-ink-soft)" },
  { tag: t.invalid, color: "#d04545" },
]);

export const liveHighlighting = syntaxHighlighting(liveHighlightStyle);
