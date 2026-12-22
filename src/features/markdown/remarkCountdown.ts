import type { Root, Text } from "mdast";
import type { Plugin } from "unified";
import { SKIP, visit } from "unist-util-visit";
import { parseCountdownTarget } from "./countdownTime";

export const COUNTDOWN_TARGET_ATTRIBUTE = "data-countdown-target";

const COUNTDOWN_MARKER_RE = /\{\{countdown:(\d{4}-\d{2}-\d{2} \d{2}:\d{2}|\d{8} \d{4})\}\}/g;

/** Splits one Markdown text node into text and countdown markers, preserving the rest. */
function splitCountdownText(value: string): Text[] | null {
  const pattern = new RegExp(COUNTDOWN_MARKER_RE.source, "g");
  const parts: Text[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(value)) !== null) {
    const target = match[1];
    if (parseCountdownTarget(target) === null) continue;

    if (match.index > lastIndex) {
      parts.push({ type: "text", value: value.slice(lastIndex, match.index) });
    }
    parts.push({
      type: "text",
      value: match[0],
      data: {
        hName: "span",
        hProperties: { [COUNTDOWN_TARGET_ATTRIBUTE]: target },
      },
    });
    lastIndex = match.index + match[0].length;
  }

  if (parts.length === 0) return null;
  if (lastIndex < value.length) parts.push({ type: "text", value: value.slice(lastIndex) });
  return parts;
}

/**
 * Turns `{{countdown:YYYY-MM-DD HH:mm}}` and `{{countdown:YYYYMMDD HHmm}}` occurrences in
 * ordinary Markdown text nodes into marker spans. Inline code and code blocks are not text
 * nodes, so they stay intact.
 */
const remarkCountdown: Plugin<[], Root> = () => (tree) => {
  visit(tree, "text", (node, index, parent) => {
    if (index === undefined || parent === undefined) return;

    const parts = splitCountdownText(node.value);
    if (!parts) return;

    parent.children.splice(index, 1, ...parts);
    return [SKIP, index + parts.length];
  });
};

export default remarkCountdown;
