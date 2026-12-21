import type { Html, Image, Root } from "mdast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import { imgWidthStyle, isImageOnlyHtml, parseImgTag } from "./imageSizing";

export interface RemarkImgHtmlOptions {
  /**
   * Convert img-only raw-HTML nodes into image nodes (the narrow-allow). Enabled only when
   * `renderHtml` is OFF: with HTML rendering ON, rehype-raw + sanitize handle the tag with ALL its
   * presentation attributes (class / height / align / % width), which this whitelist conversion
   * would silently drop — the plugin must not preempt that richer path.
   */
  convertHtml: boolean;
}

/** Raw-src carry: mdast-util-to-hast percent-encodes `image.url` (normalizeUri), and Tauri's
 *  convertFileSrc encodes AGAIN — a local path with CJK / spaces ends up double-encoded and 404s.
 *  Pinning the raw url on `hProperties.src` overrides the encoded value (applyData runs after the
 *  handler), so the preview's resolver sees the exact same string the live editor does. */
function carryRawSrc(image: Image): void {
  image.data ??= {};
  image.data.hProperties = {
    ...(image.data.hProperties as Record<string, unknown> | undefined),
    src: image.url,
  };
}

/**
 * Preview-side image pipeline fixes, at the REMARK (mdast) stage — the only place raw HTML still
 * has provenance (after rehype-raw merges the tree, user HTML and markdown-generated elements are
 * indistinguishable; a narrow sanitize schema strips the whole document — tried and reverted).
 *
 * 1. Every markdown `image` node carries its raw url via `hProperties.src` (see carryRawSrc).
 * 2. With `convertHtml` (renderHtml OFF): an html node that is nothing but a single `<img …>` tag
 *    becomes a proper `image` node — so `<img>` renders like the live editor's narrow-allow while
 *    every other raw HTML node stays gated. A `style="width:Npx"` written by the resize handle is
 *    carried through as a clean re-emitted width style (whitelist src/alt/title/width — never the
 *    raw attribute value).
 */
const remarkImgHtml: Plugin<[RemarkImgHtmlOptions], Root> = (options) => (tree) => {
  visit(tree, ["html", "image"], (node, index, parent) => {
    if (node.type === "image") {
      carryRawSrc(node as Image);
      return;
    }
    if (!options.convertHtml || !parent || index === undefined) return;
    const html = node as Html;
    if (!isImageOnlyHtml(html.value)) return;
    const info = parseImgTag(html.value);
    if (!info) return;
    const image: Image = {
      type: "image",
      url: info.src,
      alt: info.alt,
      title: info.title,
      position: html.position,
    };
    carryRawSrc(image);
    if (info.widthPx != null) {
      image.data!.hProperties = {
        ...(image.data!.hProperties as Record<string, unknown>),
        style: imgWidthStyle(info.widthPx),
      };
    }
    parent.children[index] = image;
  });
};

export default remarkImgHtml;
