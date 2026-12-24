import type { Element, ElementContent, Root } from "hast";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";

const BLOCK_TAGS = new Set([
  "ul",
  "ol",
  "blockquote",
  "pre",
  "div",
  "table",
  "hr",
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);

function wrapTaskLabelNodes(container: Element, input: Element): void {
  const inputIndex = container.children.indexOf(input);
  if (inputIndex === -1) return;

  let endIndex = inputIndex + 1;
  while (endIndex < container.children.length) {
    const sibling = container.children[endIndex];
    if (sibling.type === "element" && BLOCK_TAGS.has(sibling.tagName)) {
      break;
    }
    endIndex += 1;
  }

  const labelNodes = container.children.slice(inputIndex + 1, endIndex);
  if (labelNodes.length === 0) return;

  const trimmedNodes: ElementContent[] = labelNodes.map((child, idx) => {
    if (child.type !== "text") return child;
    let nextValue = child.value;
    if (idx === 0) nextValue = nextValue.replace(/^[ \t]+/, "");
    if (idx === labelNodes.length - 1) nextValue = nextValue.replace(/[ \t\r\n]+$/, "");
    return nextValue === child.value ? child : { ...child, value: nextValue };
  });

  const hasVisibleContent = trimmedNodes.some(
    (child) => child.type !== "text" || child.value.trim().length > 0,
  );
  if (!hasVisibleContent) return;

  const wrapper: Element = {
    type: "element",
    tagName: "span",
    properties: { className: ["task-list-item-text"] },
    children: trimmedNodes,
  };

  container.children.splice(inputIndex + 1, labelNodes.length, wrapper);
}

// GFM 已负责识别任务项；这里只利用语法树的位置找回原文中的勾选字符，
// 不重新序列化 Markdown，避免改变缩进、换行和其他格式。
const rehypeTaskLists: Plugin<[], Root> = () => (tree, file) => {
  const source = String(file.value);
  visit(tree, "element", (node) => {
    if (
      node.tagName !== "li" ||
      !node.properties.className?.toString().includes("task-list-item")
    ) {
      return;
    }
    const start = node.position?.start.offset;
    if (start == null) return;

    const marker = source
      .slice(start, node.position?.end.offset)
      .match(/^(?:[-+*]|\d+[.)])[\t >\r\n]*\[[ xX]\]/);
    if (!marker) return;

    const first = node.children.find((child) => child.type === "element");
    const container = first?.type === "element" && first.tagName === "p" ? first : node;
    const input =
      first?.type === "element" && first.tagName === "p"
        ? first.children.find((child) => child.type === "element")
        : first;
    if (
      input?.type !== "element" ||
      input.tagName !== "input" ||
      input.properties.type !== "checkbox"
    ) {
      return;
    }

    const offset = start + marker[0].length - 2;
    const taskLabel = source
      .slice(start + marker[0].length)
      .split(/\r?\n/, 1)[0]
      .trim();
    const isChecked = /^[xX]$/.test(source[offset] ?? "");

    input.properties.dataTaskOffset = offset;
    input.properties.dataTaskLabel = taskLabel;
    node.properties.dataTaskChecked = isChecked ? "true" : "false";
    if (taskLabel.length > 0) {
      node.properties.dataTaskText = taskLabel;
    }

    wrapTaskLabelNodes(container, input);
  });
};

export default rehypeTaskLists;
