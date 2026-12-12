/**
 * Pure helpers for Typora-style image resizing. A markdown image `![alt](src)` that gets resized
 * becomes an HTML `<img src alt style="width:Npx">` — inline HTML is the only markdown-portable way
 * to carry a width — and an existing `<img>` tag gets its style width surgically updated without
 * touching any other byte of the user's tag (byte fidelity: unknown attributes, spacing and quoting
 * are preserved; when the tag cannot be parsed confidently the surgery returns null and the caller
 * must abort rather than risk corrupting the note).
 *
 * Shared by the live editor (drag-handle write-back in widgets.ts) and the preview (narrow-allow
 * rendering of img-only raw HTML). Zero DOM / CodeMirror dependencies — fully unit-testable.
 */

/** A raw HTML node that is nothing but a single `<img …>` tag (the narrow-allow case). */
const IMG_ONLY_HTML_RE = /^<img\b[^>]*>$/i;

export function isImageOnlyHtml(source: string): boolean {
  return IMG_ONLY_HTML_RE.test(source.trim());
}

export function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function decodeHtmlEntities(value: string): string {
  return value.replace(/&(amp|#38|quot|#34|apos|#39|lt|#60|gt|#62);/gi, (m) => {
    switch (m.toLowerCase()) {
      case "&amp;":
      case "&#38;":
        return "&";
      case "&quot;":
      case "&#34;":
        return '"';
      case "&apos;":
      case "&#39;":
        return "'";
      case "&lt;":
      case "&#60;":
        return "<";
      default:
        return ">";
    }
  });
}

/** The style string a resize writes: fixed width, never overflowing the container. */
export function imgWidthStyle(widthPx: number): string {
  return `width: ${Math.round(widthPx)}px; max-width: 100%;`;
}

/**
 * Undo CommonMark backslash escapes (`\(` `\"` `\\` …) in a raw markdown source slice. The parser
 * exposes url / alt / title spans UNPROCESSED; rendering them raw shows stray backslashes, and
 * baking them into an `<img>` tag on resize would corrupt the note permanently (a `\(`-escaped URL
 * becomes a literally-backslashed, broken src). Only ASCII punctuation is escapable per CommonMark.
 */
export function unescapeMarkdown(value: string): string {
  return value.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, "$1");
}

export interface ImgTagInfo {
  /** Entity-decoded attribute values. */
  src: string;
  alt: string;
  title: string | null;
  /** Effective width in px: a px style width, else a numeric `width` attribute; null otherwise. */
  widthPx: number | null;
}

/** name(="…"|='…'|=bare)? attribute tokens inside the tag. */
const ATTR_RE = /([^\s=/>"'`]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`<>]+)))?/g;

function collectAttrs(source: string): Map<string, string> | null {
  const trimmed = source.trim();
  if (!IMG_ONLY_HTML_RE.test(trimmed)) return null;
  const inner = trimmed.replace(/^<img\b/i, "").replace(/\/?>$/, "");
  const attrs = new Map<string, string>();
  for (const m of inner.matchAll(ATTR_RE)) {
    const name = m[1].toLowerCase();
    if (!attrs.has(name)) attrs.set(name, m[2] ?? m[3] ?? m[4] ?? "");
  }
  return attrs;
}

/** Width in px declared in a CSS style string, or null (non-px widths don't count). */
function styleWidthPx(style: string): number | null {
  const m = /(?:^|;)\s*width\s*:\s*([0-9]+(?:\.[0-9]+)?)px\s*(?:;|$)/i.exec(style);
  return m ? Math.round(parseFloat(m[1])) : null;
}

/** Parse an img-only HTML fragment into its render-relevant attributes. Null when it isn't one. */
export function parseImgTag(source: string): ImgTagInfo | null {
  const attrs = collectAttrs(source);
  if (!attrs) return null;
  const src = attrs.get("src");
  if (!src) return null;
  let widthPx: number | null = null;
  const style = attrs.get("style");
  if (style) widthPx = styleWidthPx(decodeHtmlEntities(style));
  if (widthPx == null) {
    const widthAttr = attrs.get("width");
    if (widthAttr && /^[0-9]+$/.test(widthAttr)) widthPx = parseInt(widthAttr, 10);
  }
  return {
    src: decodeHtmlEntities(src),
    alt: decodeHtmlEntities(attrs.get("alt") ?? ""),
    title: attrs.has("title") ? decodeHtmlEntities(attrs.get("title") ?? "") : null,
    widthPx,
  };
}

/** Build the `<img>` tag a resized markdown image converts into. */
export function buildImgTag(opts: {
  src: string;
  alt?: string;
  title?: string | null;
  widthPx?: number | null;
}): string {
  const attrs = [`src="${escapeHtmlAttr(opts.src)}"`, `alt="${escapeHtmlAttr(opts.alt ?? "")}"`];
  if (opts.title) attrs.push(`title="${escapeHtmlAttr(opts.title)}"`);
  if (opts.widthPx != null) attrs.push(`style="${imgWidthStyle(opts.widthPx)}"`);
  return `<img ${attrs.join(" ")}>`;
}

const STYLE_ATTR_RE = /\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'`<>]+))/i;

/** Replace (or prepend) the `width` declaration inside a style string, leaving the rest untouched. */
function withWidthDecl(style: string, widthPx: number): string {
  const decl = /(^|;)(\s*)width\s*:\s*[^;]*/i;
  if (decl.test(style)) return style.replace(decl, `$1$2width: ${Math.round(widthPx)}px`);
  const sep = style.trim().length === 0 ? "" : style.startsWith(";") ? "" : " ";
  return `width: ${Math.round(widthPx)}px;${sep}${style}`;
}

/**
 * Surgically set the width of an existing img-only HTML fragment. Every byte outside the style
 * attribute (unknown attrs, spacing, quoting, surrounding whitespace) is preserved. Returns null
 * when the fragment can't be edited confidently — the caller must abort the resize, never rewrite.
 */
export function setImgTagWidth(source: string, widthPx: number): string | null {
  const bounds = /^(\s*)(<img\b[^>]*>)(\s*)$/i.exec(source);
  if (!bounds) return null;
  const [, prefix, tag, suffix] = bounds;

  const styleMatch = STYLE_ATTR_RE.exec(tag);
  if (styleMatch) {
    if (styleMatch[3] != null) {
      // Unquoted style value — rewrite the whole token as a quoted attribute (the new value
      // contains spaces). Only the style token changes; everything around it is untouched.
      const content = withWidthDecl(decodeHtmlEntities(styleMatch[3]), widthPx);
      const start = styleMatch.index;
      const end = start + styleMatch[0].length;
      return `${prefix}${tag.slice(0, start)}style="${escapeHtmlAttr(content)}"${tag.slice(end)}${suffix}`;
    }
    const raw = styleMatch[1] ?? styleMatch[2] ?? "";
    const quote = styleMatch[1] != null ? '"' : "'";
    const newContent = withWidthDecl(raw, widthPx);
    if (quote === "'" && newContent.includes("'")) return null; // can't re-quote safely
    const contentStart = styleMatch.index + styleMatch[0].indexOf(quote) + 1;
    return `${prefix}${tag.slice(0, contentStart)}${newContent}${tag.slice(contentStart + raw.length)}${suffix}`;
  }

  // A bare `style` attribute without a value would make our inserted style attr the duplicate
  // (browsers keep the first) — bail instead of writing a tag that silently ignores the width.
  if (/\bstyle\b/i.test(tag)) return null;

  const close = /\s*\/?>$/.exec(tag);
  if (!close) return null;
  const at = close.index;
  return `${prefix}${tag.slice(0, at)} style="${imgWidthStyle(widthPx)}"${tag.slice(at)}${suffix}`;
}
