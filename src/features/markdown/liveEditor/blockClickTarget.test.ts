// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { livePreview } from "./livePreview";
import { sourceOffsetAtRatio, tableRowOffsets } from "./widgets";

const mounted: EditorView[] = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.destroy();
});

function mount(doc: string, renderHtml = false): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        markdown({ base: markdownLanguage }),
        livePreview({ resolveImageSrc: (src) => src, renderHtml }),
      ],
    }),
  });
  mounted.push(view);
  return view;
}

describe("tall read-only block click targeting", () => {
  it("tableRowOffsets computes exact line-start offsets and skips blank lines", () => {
    const src = "| A | B |\n\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |";
    const offsets = tableRowOffsets(src, 100);
    expect(offsets).toEqual([
      100,
      100 + src.indexOf("| --- |"),
      100 + src.indexOf("| 1 |"),
      100 + src.indexOf("| 3 |"),
    ]);
  });

  it("sourceOffsetAtRatio maps multi-line ratios to line starts and returns baseFrom for single-line blocks", () => {
    const multi = "<tr>1</tr>\n<tr>2</tr>\n<tr>3</tr>\n<tr>4</tr>";
    expect(sourceOffsetAtRatio(multi, 50, -0.5)).toBe(50);
    expect(sourceOffsetAtRatio(multi, 50, 0)).toBe(50);
    expect(sourceOffsetAtRatio(multi, 50, 0.5)).toBe(50 + multi.indexOf("<tr>3</tr>"));
    expect(sourceOffsetAtRatio(multi, 50, 1)).toBe(50 + multi.indexOf("<tr>4</tr>"));
    expect(sourceOffsetAtRatio(multi, 50, 2)).toBe(50 + multi.indexOf("<tr>4</tr>"));

    const single = '<img src="test.png" alt="photo">';
    expect(sourceOffsetAtRatio(single, 10, 0)).toBe(10);
    expect(sourceOffsetAtRatio(single, 10, 0.5)).toBe(10);
    expect(sourceOffsetAtRatio(single, 10, 1)).toBe(10);
  });

  it("clicking a body row in an ambiguous read-only TableWidget lands on that row instead of block start", () => {
    const rows = ["| Col1 | Col2 |", "| --- | --- |"];
    for (let r = 1; r <= 15; r++) rows.push(`| R${r}A | R${r}B | overflow${r} |`);
    const tableSrc = rows.join("\n");
    const doc = `Intro paragraph.\n\n${tableSrc}\n\nOutro paragraph.`;
    const tableFrom = doc.indexOf("| Col1 |");
    const view = mount(doc);

    const wrap = view.dom.querySelector(".cm-md-table-wrap") as HTMLElement | null;
    expect(wrap).not.toBeNull();
    const trs = wrap!.querySelectorAll("tbody tr");
    expect(trs.length).toBe(15);

    const targetRow = trs[9] as HTMLElement; // 10th body row (R10A)
    targetRow.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));

    const expectedOffset = tableFrom + tableSrc.indexOf("| R10A |");
    expect(view.state.selection.main.head).toBe(expectedOffset);
    expect(view.state.selection.main.head).not.toBe(tableFrom);
  });

  it("clicking the lower half of a multi-line HtmlBlockWidget lands near that vertical ratio instead of block start", () => {
    const lines = ["<table>"];
    for (let r = 1; r <= 8; r++) lines.push(`  <tr><td>Row ${r}</td></tr>`);
    lines.push("</table>");
    const htmlSrc = lines.join("\n");
    const doc = `Intro paragraph.\n\n${htmlSrc}\n\nOutro.`;
    const htmlFrom = doc.indexOf("<table>");
    const view = mount(doc, true);

    const wrap = view.dom.querySelector(".cm-md-html-block") as HTMLElement | null;
    expect(wrap).not.toBeNull();
    wrap!.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 400,
        left: 0,
        right: 600,
        width: 600,
        height: 400,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    wrap!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: 50, clientY: 300 }),
    );

    const expectedIdx = Math.floor(0.75 * lines.length); // line 7
    const expectedLine = lines[expectedIdx];
    const expectedPos = htmlFrom + htmlSrc.indexOf(expectedLine);
    expect(view.state.selection.main.head).toBe(expectedPos);
    expect(view.state.selection.main.head).toBeGreaterThan(htmlFrom);
  });

  it("clicking the lower half of a single-line HtmlBlockWidget lands at block start", () => {
    const htmlSrc = '<img src="https://example.com/photo.png" alt="photo">';
    const doc = `Intro paragraph.\n\n${htmlSrc}\n\nOutro.`;
    const htmlFrom = doc.indexOf(htmlSrc);
    const view = mount(doc, true);

    const wrap = view.dom.querySelector(".cm-md-html-block") as HTMLElement | null;
    expect(wrap).not.toBeNull();
    wrap!.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 400,
        left: 0,
        right: 600,
        width: 600,
        height: 400,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    wrap!.dispatchEvent(
      new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: 50, clientY: 300 }),
    );

    expect(view.state.selection.main.head).toBe(htmlFrom);
  });

  it("defers keepClickedPosOnScreen until after the initial measure rAF and adjusts scrollTop + _onAnchorCorrect", () => {
    const lines = ["<table>"];
    for (let r = 1; r <= 8; r++) lines.push(`  <tr><td>Row ${r}</td></tr>`);
    lines.push("</table>");
    const doc = `Intro.\n\n${lines.join("\n")}\n\nOutro.`;
    const view = mount(doc, true);

    const wrap = view.dom.querySelector(".cm-md-html-block") as HTMLElement;
    expect(wrap).not.toBeNull();
    wrap.getBoundingClientRect = () =>
      ({
        top: -500,
        bottom: 400,
        left: 0,
        right: 600,
        width: 600,
        height: 900,
        x: 0,
        y: -500,
        toJSON: () => ({}),
      }) as DOMRect;
    view.scrollDOM.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 600,
        left: 0,
        right: 800,
        width: 800,
        height: 600,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    let scrollVal = 1000;
    Object.defineProperty(view.scrollDOM, "scrollTop", {
      configurable: true,
      get: () => scrollVal,
      set: (v: number) => {
        scrollVal = v;
      },
    });
    const anchorSpy = vi.fn();
    (view as unknown as { _onAnchorCorrect?: (d: number) => void })._onAnchorCorrect = anchorSpy;
    vi.spyOn(view, "coordsAtPos").mockReturnValue({
      top: 520,
      bottom: 546,
      left: 0,
      right: 100,
    });
    const reqSpy = vi.spyOn(view, "requestMeasure");

    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });

    try {
      wrap.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true, clientX: 50, clientY: 320 }),
      );

      // Must NOT schedule keepClickedPosOnScreen's requestMeasure in the same iteration as dispatch().
      const measureCallsAtClick = reqSpy.mock.calls.length;
      expect(rafQueue.length).toBeGreaterThanOrEqual(1);

      // Simulate Frame 1 completing CM6's initial measure/scrollAnchor, then firing our deferred rAF.
      const ourRaf = rafQueue.pop()!;
      ourRaf(16);
      expect(reqSpy.mock.calls.length).toBe(measureCallsAtClick + 1);

      const measureSpec = reqSpy.mock.calls[reqSpy.mock.calls.length - 1][0] as {
        read: (v: EditorView) => number | null;
        write: (d: number | null, v: EditorView) => void;
      };
      const delta = measureSpec.read(view);
      expect(delta).toBe(200);
      measureSpec.write(delta, view);

      expect(scrollVal).toBe(1200);
      expect(anchorSpy).toHaveBeenCalledWith(200);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});
