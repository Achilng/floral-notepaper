import type { Element, Root } from "hast";
import type { Plugin } from "unified";

declare module "hast" {
  interface ElementData {
    previewGap?: number;
    trimPreviewBottom?: boolean;
  }
}

// Count blank lines in the original source only between adjacent top-level prose blocks.
// Keep layout metadata out of the HTML attributes and the editable Markdown.
const rehypeParagraphSpacing: Plugin<[number, boolean], Root> =
  (spacing, preserve) => (tree, file) => {
    const source = String(file.value);
    let previous: Element | undefined;
    for (const node of tree.children) {
      if (node.type === "text" && !node.value.trim()) continue;
      if (
        node.type !== "element" ||
        (node.tagName !== "p" && node.tagName !== "blockquote") ||
        node.properties.dataAlertType ||
        node.properties["data-alert-type"]
      ) {
        previous = undefined;
        continue;
      }

      const end = previous?.position?.end;
      const start = node.position?.start;
      if (
        previous &&
        end?.offset != null &&
        start?.offset != null &&
        start.line - end.line > 1 &&
        /^\s+$/.test(source.slice(end.offset, start.offset))
      ) {
        const gap = spacing + (preserve ? start.line - end.line - 2 : 0);
        if (gap > 0) {
          node.data = { ...node.data, previewGap: gap };
          if (previous.tagName === "blockquote") {
            previous.data = { ...previous.data, trimPreviewBottom: true };
          }
        }
      }
      previous = node;
    }
  };

export default rehypeParagraphSpacing;
