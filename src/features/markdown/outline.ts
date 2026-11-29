import type { Element, ElementContent, Root } from "hast";
import type { Plugin } from "unified";
import { SKIP, visit } from "unist-util-visit";

export interface OutlineHeading {
  label: string;
  level: number;
  offset: number;
}

export interface OutlineDocument {
  source: string;
  headings: OutlineHeading[];
}

interface PreviewLocation {
  element: HTMLElement;
  offset: number;
}

export interface PreviewStructure extends OutlineDocument {
  locations: PreviewLocation[];
}

export function normalizeMarkdownSource(source: string): string {
  return source.replace(/\r\n?/g, "\n");
}

const headingPattern = /^h[1-6]$/;
const sourceBlocks = new Set([
  "p",
  "pre",
  "li",
  "blockquote",
  "tr",
  "hr",
  "div",
  "details",
  "summary",
  "dt",
  "dd",
  "center",
  "section",
  "article",
  "figure",
  "figcaption",
]);

function headingText(node: ElementContent): string {
  if (node.type === "text") return node.value;
  if (node.type !== "element") return "";
  if (node.tagName === "img") return String(node.properties.alt ?? "");
  if (node.tagName === "br") return " ";
  return node.children.map(headingText).join("");
}

function headingFromNode(node: Element, offset: number): OutlineHeading | undefined {
  if (!headingPattern.test(node.tagName)) return;
  const label = headingText(node).replace(/\s+/g, " ").trim();
  if (label) return { label, offset, level: Number(node.tagName[1]) };
}

function visitSourceElements(
  tree: Root,
  source: string,
  read: (node: Element, offset: number, index?: number, parent?: Element | Root) => void,
) {
  // A textarea normalizes CRLF to LF. Keep its selection offsets in the same coordinate space.
  const crlf = Array.from(source.matchAll(/\r\n/g), (match) => match.index);
  visit(tree, "element", (node, index, parent) => {
    if (node.properties.hidden || node.properties.dataFootnotes) return SKIP;
    const offset = node.position?.start.offset;
    if (offset == null) return;
    let low = 0;
    let high = crlf.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (crlf[middle] < offset) low = middle + 1;
      else high = middle;
    }
    read(node, offset - low, index, parent);
  });
}

export function getSourceHeadings(tree: Root, source: string): OutlineHeading[] {
  const headings: OutlineHeading[] = [];
  visitSourceElements(tree, source, (node, offset) => {
    const heading = headingFromNode(node, offset);
    if (heading) headings.push(heading);
  });
  return headings;
}

// Record locations before KaTeX replaces the original math nodes.
export const rehypeSourceLocations: Plugin<[], Root> = () => (tree, file) => {
  visitSourceElements(tree, String(file.value), (node, offset, index, parent) => {
    if (!headingPattern.test(node.tagName) && !sourceBlocks.has(node.tagName)) return;
    const mathBlock =
      node.tagName === "pre" &&
      node.children.some(
        (child) =>
          child.type === "element" &&
          child.tagName === "code" &&
          Array.isArray(child.properties.className) &&
          child.properties.className.includes("language-math"),
      );
    if (mathBlock && parent && index !== undefined) {
      // KaTeX replaces the pre element entirely. Keep its source location on the enclosing block.
      parent.children[index] = {
        type: "element",
        tagName: "div",
        properties: { dataMarkdownOffset: offset },
        children: [node],
      };
      return;
    }
    node.properties.dataMarkdownOffset = offset;
    const heading = headingFromNode(node, offset);
    if (heading) node.properties.dataMarkdownHeading = heading.label;
  });
};

export function sourceLocationAttributes(node: Element | undefined) {
  return {
    "data-markdown-offset": node?.properties.dataMarkdownOffset as number | undefined,
    "data-markdown-heading": node?.properties.dataMarkdownHeading as string | undefined,
  };
}

export function getPreviewStructure(preview: HTMLElement, source: string): PreviewStructure {
  const headings: OutlineHeading[] = [];
  const locations: PreviewLocation[] = [];
  for (const element of preview.querySelectorAll<HTMLElement>("[data-markdown-offset]")) {
    const offset = Number(element.dataset.markdownOffset);
    const label = element.dataset.markdownHeading;
    if (label) headings.push({ label, offset, level: Number(element.tagName[1]) });
    locations.push({ element, offset });
  }
  locations.sort((a, b) => a.offset - b.offset);
  return { source: normalizeMarkdownSource(source), headings, locations };
}

export function findPreviewLocation(
  locations: PreviewStructure["locations"],
  offset: number,
): HTMLElement | undefined {
  let low = 0;
  let high = locations.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (locations[middle].offset <= offset) low = middle + 1;
    else high = middle;
  }
  return locations[Math.max(0, low - 1)]?.element;
}
