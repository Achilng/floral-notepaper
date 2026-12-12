// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { type DecorationSet, EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { forceParsing, syntaxTree } from "@codemirror/language";
import { livePreview } from "./livePreview";

const mounted: EditorView[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.destroy();
});

function mount(doc: string): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage }),
        livePreview({ resolveImageSrc: (src) => src }),
      ],
    }),
  });
  mounted.push(view);
  return view;
}

/** Line-decoration classes the live preview put on the line starting at `pos`. */
function lineClassesAt(view: EditorView, pos: number): string[] {
  const out: string[] = [];
  for (const source of view.state.facet(EditorView.decorations)) {
    const set = typeof source === "function" ? source(view) : (source as DecorationSet);
    set.between(pos, pos, (from, _to, deco) => {
      const cls = (deco.spec as { class?: string }).class;
      if (from === pos && cls) out.push(cls);
    });
  }
  return out;
}

describe("livePreview decorations follow the background parse", () => {
  // A long note is parsed in chunks after load. Decorations built from the partial tree must be
  // rebuilt when the parser catches up — not on the next click, which used to rebuild the whole
  // note at once and shift every height estimate above the viewport (a click-time catapult).
  it("decorates a heading the initial parse did not reach once parsing completes", () => {
    const filler = "花笺是一款本地的 Markdown 笔记应用，这一段模拟长中文段落。".repeat(40);
    const body = Array.from({ length: 120 }, (_, i) => `${filler}（${i}）`).join("\n\n");
    const doc = `${body}\n\n## Tail heading`;
    const view = mount(doc);
    const tailPos = doc.lastIndexOf("## Tail heading");

    // Precondition: the initial parse stopped well short of the end of the document.
    expect(syntaxTree(view.state).length).toBeLessThan(tailPos);
    expect(lineClassesAt(view, tailPos)).not.toContain("cm-md-h2");

    expect(forceParsing(view, doc.length, 5000)).toBe(true);
    expect(syntaxTree(view.state).length).toBe(doc.length);
    expect(lineClassesAt(view, tailPos)).toContain("cm-md-h2");
  });
});
