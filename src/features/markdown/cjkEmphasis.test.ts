// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EditorState, type Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import type { SyntaxNode } from "@lezer/common";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cjkFriendlyEmphasis, cjkFriendlyStrikethrough } from "./liveEditor/cjkEmphasis";
import { MarkdownPreview } from "./MarkdownPreview";

vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

/** Shared corpus expectations (P3): lezer (live) and react-markdown (preview) must BOTH produce
 *  exactly these strong/em texts — locks consistency AND the fix itself (a regression that made
 *  both sides drop bold would still be consistent, so the expected arrays matter). */
interface EmphasisResult {
  strong: string[];
  em: string[];
}

/** Node text with descendant `EmphasisMark` delimiter ranges punched out — lezer spans include
 *  the `**` marks as children while the content is the node's own span, and mdast positions
 *  cover only the content, so strip before comparing. */
function strippedText(node: SyntaxNode, doc: Text): string {
  const marks: Array<[number, number]> = [];
  const walk = (n: SyntaxNode) => {
    if (n.name === "EmphasisMark" || n.name === "StrikethroughMark") marks.push([n.from, n.to]);
    else {
      let ch = n.firstChild;
      while (ch) {
        walk(ch);
        ch = ch.nextSibling;
      }
    }
  };
  let ch = node.firstChild;
  while (ch) {
    walk(ch);
    ch = ch.nextSibling;
  }
  marks.sort((a, b) => a[0] - b[0]);
  let out = "";
  let pos = node.from;
  for (const [from, to] of marks) {
    if (from > pos) out += doc.sliceString(pos, from);
    pos = Math.max(pos, to);
  }
  if (pos < node.to) out += doc.sliceString(pos, node.to);
  return out;
}

/** LiveEditor wires both CJK-friendly parsers. */
const liveExtensions = [cjkFriendlyEmphasis, cjkFriendlyStrikethrough];

/** Parse via the SAME wiring LiveEditor uses (markdownLanguage + the CJK extensions). */
function lezerEmph(text: string, cjk: boolean): EmphasisResult {
  const view = new EditorView({
    state: EditorState.create({
      doc: text,
      extensions: [
        markdown(
          cjk ? { base: markdownLanguage, extensions: liveExtensions } : { base: markdownLanguage },
        ),
      ],
    }),
  });
  const strong: string[] = [];
  const em: string[] = [];
  syntaxTree(view.state).iterate({
    enter(ref) {
      const node = ref.node;
      if (node.name === "StrongEmphasis") strong.push(strippedText(node, view.state.doc));
      else if (node.name === "Emphasis") em.push(strippedText(node, view.state.doc));
    },
  });
  view.destroy();
  return { strong, em };
}

/** Render through the REAL MarkdownPreview pipeline (remarkGfm + remarkCjkFriendly). */
function previewEmph(text: string): EmphasisResult {
  return emphFromMarkup(renderToStaticMarkup(createElement(MarkdownPreview, { content: text })));
}

/** Pre-change preview behavior: bare react-markdown + remarkGfm, no CJK plugin. */
function previewBareEmph(text: string): EmphasisResult {
  return emphFromMarkup(
    renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm] }, text)),
  );
}

function emphFromMarkup(markup: string): EmphasisResult {
  document.body.innerHTML = markup;
  const texts = (tag: string) =>
    Array.from(document.querySelectorAll(tag), (el) => el.textContent ?? "");
  return { strong: texts("strong"), em: texts("em") };
}

const cjkCorpus: Array<Required<{ line: string } & EmphasisResult>> = [
  { line: "**限制：**硬链接", strong: ["限制："], em: [] }, // THE reported case (upstream #376)
  { line: "**限制**硬链接", strong: ["限制"], em: [] },
  { line: "**限制：** 硬链接", strong: ["限制："], em: [] }, // already worked before
  { line: "中文**：限制**", strong: ["：限制"], em: [] }, // opening-side mirror (stock fails)
  { line: "*斜体，*中文", strong: [], em: ["斜体，"] },
  { line: "**「引号」**后文", strong: ["「引号」"], em: [] },
  { line: "**English:**中文", strong: ["English:"], em: [] }, // ASCII punct + CJK follower
  { line: "**中文：**English", strong: ["中文："], em: [] }, // only the non-CJK-punct rule closes it
  { line: "English**「引用」**中文", strong: ["「引用」"], em: [] }, // same rule, opening side
  { line: "中文**粗体**中文", strong: ["粗体"], em: [] },
  { line: "中国*china*中国", strong: [], em: ["china"] },
  { line: "**：限制**", strong: ["：限制"], em: [] }, // CJK punct right after opening
  { line: "***粗斜***体", strong: ["粗斜"], em: ["粗斜"] },
  { line: "`a **not** b`", strong: [], em: [] }, // code span wins
  { line: "[**bold** link](https://example.com)", strong: ["bold"], em: [] },
  { line: "\\*\\*转义\\*\\*", strong: [], em: [] },
  { line: "_中文_下划线", strong: [], em: [] }, // `_` stays intraword-blocked
];

describe("CJK 友好强调：即时(lezer) 与 预览(react-markdown) 一致", () => {
  for (const { line, strong, em } of cjkCorpus) {
    it(`「${line}」→ strong=${JSON.stringify(strong)} em=${JSON.stringify(em)}`, () => {
      expect(lezerEmph(line, true)).toEqual({ strong, em });
      expect(previewEmph(line)).toEqual({ strong, em });
    });
  }
});

const englishCorpus = [
  "**bold** text",
  "*emphasis* text",
  "a *b* c",
  "a**b**c",
  "**(paren)** x",
  "snake_case_word",
  "foo _bar_ baz",
  "**a** b",
  "**a**b**c**",
  "*nested **deep*** and back",
];

describe("纯英文解析与改动前完全一致（两侧各自对比）", () => {
  for (const line of englishCorpus) {
    it(`「${line}」`, () => {
      // lezer: with vs without the CJK extension must agree on pure-ASCII input.
      expect(lezerEmph(line, true)).toEqual(lezerEmph(line, false));
      // preview: MarkdownPreview (with plugin) vs bare react-markdown+gfm (pre-change behavior).
      expect(previewEmph(line)).toEqual(previewBareEmph(line));
    });
  }
});

/** Struck-through texts on the live side (lezer `Strikethrough`), same wiring as LiveEditor. */
function lezerDel(text: string, cjk: boolean): string[] {
  const view = new EditorView({
    state: EditorState.create({
      doc: text,
      extensions: [
        markdown(
          cjk ? { base: markdownLanguage, extensions: liveExtensions } : { base: markdownLanguage },
        ),
      ],
    }),
  });
  const del: string[] = [];
  syntaxTree(view.state).iterate({
    enter(ref) {
      if (ref.node.name === "Strikethrough") del.push(strippedText(ref.node, view.state.doc));
    },
  });
  view.destroy();
  return del;
}

function delFromMarkup(markup: string): string[] {
  document.body.innerHTML = markup;
  return Array.from(document.querySelectorAll("del"), (el) => el.textContent ?? "");
}

/** Preview side through the REAL MarkdownPreview pipeline. */
function previewDel(text: string): string[] {
  return delFromMarkup(renderToStaticMarkup(createElement(MarkdownPreview, { content: text })));
}

/** Pre-change preview behavior: bare react-markdown + remarkGfm, no CJK plugins. */
function previewBareDel(text: string): string[] {
  return delFromMarkup(
    renderToStaticMarkup(createElement(Markdown, { remarkPlugins: [remarkGfm] }, text)),
  );
}

const strikeCorpus: Array<{ line: string; del: string[] }> = [
  { line: "~~删除：~~中文", del: ["删除："] }, // 闭合 ~~ 前是全角标点、后接汉字（改动前两侧都不划线）
  { line: "中文~~：删除~~", del: ["：删除"] }, // 开启侧镜像
  { line: "~~「引号」~~后文", del: ["「引号」"] },
  { line: "~~English:~~中文", del: ["English:"] }, // ASCII 标点 + 后接 CJK
  { line: "~~中文：~~English", del: ["中文："] }, // 只靠「全角标点不算标点」那一项
  { line: "English~~「引用」~~中文", del: ["「引用」"] }, // 同上，开启侧
  { line: "中文~~删除~~中文", del: ["删除"] }, // 改动前就能用
  { line: "~~**粗体删除：**~~中文", del: ["粗体删除："] }, // 嵌套粗体
  { line: "`~~代码~~`", del: [] }, // 行内代码优先
  { line: "\\~\\~转义\\~\\~", del: [] },
];

describe("CJK 友好删除线：即时(lezer) 与 预览(react-markdown) 一致", () => {
  for (const { line, del } of strikeCorpus) {
    it(`「${line}」→ del=${JSON.stringify(del)}`, () => {
      expect(lezerDel(line, true)).toEqual(del);
      expect(previewDel(line)).toEqual(del);
    });
  }
});

// `~` 紧挨 `**`：预览（micromark）把 `~` 当 attention marker，紧邻一侧直接可开/可闭。
const tildeAdjacentCorpus: Array<{ line: string; strong: string[]; del: string[] }> = [
  { line: "a**~~b~~**c", strong: ["b"], del: ["b"] },
  { line: "中文**~~删除~~**中文", strong: ["删除"], del: ["删除"] },
  { line: "**~~both~~**", strong: ["both"], del: ["both"] },
];

describe("`~` 紧挨粗体：两侧一致", () => {
  for (const { line, strong, del } of tildeAdjacentCorpus) {
    it(`「${line}」→ strong=${JSON.stringify(strong)} del=${JSON.stringify(del)}`, () => {
      expect(lezerEmph(line, true).strong).toEqual(strong);
      expect(lezerDel(line, true)).toEqual(del);
      expect(previewEmph(line).strong).toEqual(strong);
      expect(previewDel(line)).toEqual(del);
    });
  }
});

const englishStrikeCorpus = [
  "~~strike~~ text",
  "a ~~b~~ c",
  "a~~b~~c",
  "~~(paren)~~ x",
  "~~a~~b~~c~~",
  "foo~~bar",
  "~~ not ~~",
  "x ~~a ~~b~~ c~~ y",
];

describe("纯英文删除线与改动前完全一致（两侧各自对比）", () => {
  for (const line of englishStrikeCorpus) {
    it(`「${line}」`, () => {
      expect(lezerDel(line, true)).toEqual(lezerDel(line, false));
      expect(previewDel(line)).toEqual(previewBareDel(line));
    });
  }
});

// 单个 `~` 不算删除线：预览关掉了 singleTilde，与即时一致，中文范围写法不会被误划线。
const singleTildeCorpus = ["需要 1~2 天，大约 3~5 人", "~单个~波浪号", "a ~one~ b"];

describe("单个 `~` 两侧都不算删除线", () => {
  for (const line of singleTildeCorpus) {
    it(`「${line}」`, () => {
      expect(lezerDel(line, true)).toEqual([]);
      expect(previewDel(line)).toEqual([]);
    });
  }
});
