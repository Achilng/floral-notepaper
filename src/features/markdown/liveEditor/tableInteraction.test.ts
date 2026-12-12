// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest";
import { EditorState, StateField } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { TableWidget } from "./widgets";
import { getTableCellContext, insertTableAtCursor, runTableCommand } from "./tableCommands";
import { parseTableModel } from "./tableModel";
import { inTableSourceMode, tableSourceModeField } from "./tableSourceMode";

/**
 * Keyboard-simulation harness for the editable-table interaction layer. Mounts a REAL EditorView
 * (happy-dom) with an editable TableWidget and drives it with real KeyboardEvents / command calls.
 *
 * WHAT THIS COVERS: every table code path that touches only DOM structure, the syntax tree and
 * `dispatch` — Enter/Shift+Enter exits, Tab navigation, in-cell Cmd+Z routing, and all the
 * right-click structure commands (add/delete row/col, align, delete, edit-source). These land no
 * differently under happy-dom than in the browser because they never call a layout API.
 *
 * WHAT THIS CANNOT COVER (still ★真机): anything geometric — column-preserving ↑/↓ exits and ←/→
 * edge crossing (coordsAtPos / getClientRects), click landing — and IME composition (happy-dom has
 * no input method). Those stay real-machine-only by nature.
 */

const TABLE = "| a | b |\n| - | - |\n| c | d |"; // header [a,b] + 1 body row [c,d]

// happy-dom fires `selectionchange` SYNCHRONOUSLY out of Selection.collapse (browsers queue it as
// a task, per spec). With @codemirror/view 6.43.15 the native-selection write inside view.update
// then re-enters view.update through CM6's selectionchange listener and trips its re-entrancy
// guard ("Calls to EditorView.update are not allowed while an update is in progress") — a
// harness-only artifact, impossible in a real browser. Re-queue the event as a task to match
// browser timing so the harness exercises the real (async) path. (Patched on the live document's
// own prototype — the module-scope `Document` global is NOT this document's constructor.)
{
  const proto = Object.getPrototypeOf(document) as Document;
  const origDispatch = proto.dispatchEvent;
  proto.dispatchEvent = function (event: Event): boolean {
    if (event.type === "selectionchange") {
      setTimeout(() => origDispatch.call(this, event), 0);
      return true;
    }
    return origDispatch.call(this, event);
  };
}

// Minimal decoration field mirroring livePreview's editable-table branch.
const editableTableField = StateField.define<DecorationSet>({
  create: buildDeco,
  update: (value, tr) => (tr.docChanged || tr.selection ? buildDeco(tr.state) : value),
  provide: (f) => EditorView.decorations.from(f),
});

function buildDeco(state: EditorState): DecorationSet {
  let deco = Decoration.none;
  syntaxTree(state).iterate({
    enter(node) {
      if (node.name !== "Table") return;
      const from = state.doc.lineAt(node.from).from;
      const to = state.doc.lineAt(Math.min(node.to, state.doc.length)).to;
      deco = Decoration.set([
        Decoration.replace({
          widget: new TableWidget(state.doc.sliceString(from, to), from, 20, true),
          block: true,
        }).range(from, to),
      ]);
    },
  });
  return deco;
}

let view: EditorView;

function mount(doc: string): EditorView {
  const parent = document.createElement("div");
  document.body.appendChild(parent);
  view = new EditorView({
    state: EditorState.create({
      doc,
      extensions: [
        history(),
        markdown({ base: markdownLanguage }),
        tableSourceModeField,
        editableTableField,
      ],
    }),
    parent,
  });
  return view;
}

afterEach(() => view?.destroy());

const wrap = () => view.contentDOM.querySelector<HTMLElement>(".cm-md-table-wrap")!;
const cells = () => Array.from(wrap().querySelectorAll<HTMLElement>('[contenteditable="true"]'));
const headerCells = () =>
  Array.from(wrap().querySelectorAll<HTMLElement>('th[contenteditable="true"]'));
const bodyCells = () =>
  Array.from(wrap().querySelectorAll<HTMLElement>('td[contenteditable="true"]'));

function press(el: HTMLElement, key: string, opts: KeyboardEventInit = {}): void {
  el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...opts }));
}

/** Current table's source (whole-line range of the Table node), or "" if no table. */
function tableSource(): string {
  let src = "";
  syntaxTree(view.state).iterate({
    enter(node) {
      if (node.name !== "Table") return;
      const from = view.state.doc.lineAt(node.from).from;
      const to = view.state.doc.lineAt(Math.min(node.to, view.state.doc.length)).to;
      src = view.state.doc.sliceString(from, to);
    },
  });
  return src;
}

/** Whether the char at the very end of the doc parses inside a Table node (the absorption check). */
function lastCharInTable(): boolean {
  for (
    let n = syntaxTree(view.state).resolveInner(view.state.doc.length, -1) as
      | ReturnType<typeof syntaxTree>["topNode"]
      | null;
    n;
    n = n.parent
  ) {
    if (n.name === "Table") return true;
  }
  return false;
}

describe("editable table renders under happy-dom", () => {
  it("mounts an editable table widget with contenteditable cells", () => {
    mount(TABLE);
    expect(wrap()).toBeTruthy();
    expect(cells()).toHaveLength(4); // 2 header + 2 body
  });
});

describe("Enter / Shift+Enter exits", () => {
  it("Enter at the last row exits below with a BLANK separator (\\n\\n), caret past both", () => {
    mount(TABLE);
    press(bodyCells()[bodyCells().length - 1], "Enter");
    // Single "\n" would leave the caret adjacent → the next char is absorbed as a row. Fix = "\n\n".
    expect(view.state.doc.toString()).toBe(TABLE + "\n\n");
    expect(view.state.selection.main.head).toBe(TABLE.length + 2);
  });

  it("typing on the exited-below line parses as a Paragraph, not a table row", () => {
    mount(TABLE);
    press(bodyCells()[bodyCells().length - 1], "Enter");
    const head = view.state.selection.main.head;
    view.dispatch({ changes: { from: head, insert: "你" }, selection: { anchor: head + 1 } });
    expect(lastCharInTable()).toBe(false);
  });

  it("REGRESSION GUARD: single \\n WOULD be absorbed, \\n\\n would not (proves the assertion bites)", () => {
    const inTable = (doc: string): boolean => {
      const state = EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage })] });
      for (
        let n = syntaxTree(state).resolveInner(doc.length, -1) as
          | ReturnType<typeof syntaxTree>["topNode"]
          | null;
        n;
        n = n.parent
      ) {
        if (n.name === "Table") return true;
      }
      return false;
    };
    expect(inTable(TABLE + "\n你")).toBe(true); // the bug
    expect(inTable(TABLE + "\n\n你")).toBe(false); // the fix
  });

  it("Enter on a non-last row moves down a row without mutating the doc", () => {
    mount(TABLE);
    press(headerCells()[0], "Enter"); // header cell → same column, body row
    expect(view.state.doc.toString()).toBe(TABLE); // no document change
    expect(document.activeElement).toBe(bodyCells()[0]);
  });

  it("Shift+Enter at the header exits above (single \\n is safe — table survives)", () => {
    mount(TABLE);
    press(headerCells()[0], "Enter", { shiftKey: true });
    expect(view.state.doc.toString()).toBe("\n" + TABLE);
    expect(view.state.selection.main.head).toBe(0);
    // Typing above keeps the table intact (a paragraph line above a header does not break it).
    view.dispatch({ changes: { from: 0, insert: "你" }, selection: { anchor: 1 } });
    expect(tableSource()).toBe(TABLE);
  });

  it("Shift+Enter on a body cell moves up a row without mutating the doc", () => {
    mount(TABLE);
    press(bodyCells()[0], "Enter", { shiftKey: true });
    expect(view.state.doc.toString()).toBe(TABLE);
    expect(document.activeElement).toBe(headerCells()[0]);
  });
});

describe("Tab / Shift+Tab cell navigation", () => {
  it("Tab moves focus to the next cell in reading order", () => {
    mount(TABLE);
    press(cells()[0], "Tab");
    expect(document.activeElement).toBe(cells()[1]);
  });

  it("Shift+Tab moves focus to the previous cell", () => {
    mount(TABLE);
    press(cells()[1], "Tab", { shiftKey: true });
    expect(document.activeElement).toBe(cells()[0]);
  });

  it("Tab at the last cell is a no-op (never appends a row — structure only via menu)", () => {
    mount(TABLE);
    press(cells()[cells().length - 1], "Tab");
    expect(view.state.doc.toString()).toBe(TABLE);
  });
});

describe("in-cell Cmd+Z / Cmd+Y routes to CM6 history", () => {
  it("Cmd+Z reverts a committed cell edit", () => {
    mount(TABLE);
    const edited = "| aX | b |\n| - | - |\n| c | d |";
    view.dispatch({
      changes: { from: 0, to: TABLE.length, insert: edited },
      userEvent: "input.type",
    });
    expect(view.state.doc.toString()).toBe(edited);
    press(cells()[0], "z", { metaKey: true }); // in-cell undo (ignoreEvent=true → keymap never sees it)
    expect(view.state.doc.toString()).toBe(TABLE);
  });

  it("Cmd+Shift+Z redoes", () => {
    mount(TABLE);
    const edited = "| aX | b |\n| - | - |\n| c | d |";
    view.dispatch({
      changes: { from: 0, to: TABLE.length, insert: edited },
      userEvent: "input.type",
    });
    press(cells()[0], "z", { metaKey: true });
    expect(view.state.doc.toString()).toBe(TABLE);
    press(cells()[0], "z", { metaKey: true, shiftKey: true });
    expect(view.state.doc.toString()).toBe(edited);
  });

  it("IME guard: keyCode 229 short-circuits (no exit / no navigation while composing)", () => {
    mount(TABLE);
    // A composing Enter (keyCode 229) must be ignored — otherwise the CJK candidate is stolen.
    bodyCells()[bodyCells().length - 1].dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true }),
    );
    expect(view.state.doc.toString()).toBe(TABLE); // unchanged — the guard held
  });
});

describe("right-click structure commands (getTableCellContext + runTableCommand)", () => {
  const ctxFor = (cell: HTMLElement) => {
    const ctx = getTableCellContext(cell, view);
    expect(ctx).toBeTruthy();
    return ctx!;
  };

  it("insertRowBelow adds an empty body row", () => {
    mount(TABLE);
    runTableCommand(ctxFor(headerCells()[0]), "insertRowBelow");
    expect(parseTableModel(tableSource())!.rows).toHaveLength(2);
  });

  it("insertRowAbove adds a row above the clicked body row", () => {
    mount(TABLE);
    runTableCommand(ctxFor(bodyCells()[0]), "insertRowAbove");
    const m = parseTableModel(tableSource())!;
    expect(m.rows).toHaveLength(2);
    expect(m.rows[1]).toEqual(["c", "d"]); // original row pushed down
  });

  it("insertColRight adds a column", () => {
    mount(TABLE);
    runTableCommand(ctxFor(headerCells()[0]), "insertColRight");
    expect(parseTableModel(tableSource())!.header).toHaveLength(3);
  });

  it("insertColLeft adds a column", () => {
    mount(TABLE);
    runTableCommand(ctxFor(headerCells()[1]), "insertColLeft");
    expect(parseTableModel(tableSource())!.header).toHaveLength(3);
  });

  it("deleteRow removes the clicked body row", () => {
    mount(TABLE);
    runTableCommand(ctxFor(bodyCells()[0]), "deleteRow");
    expect(parseTableModel(tableSource())!.rows).toHaveLength(0);
  });

  it("deleteColumn removes the clicked column", () => {
    mount(TABLE);
    runTableCommand(ctxFor(headerCells()[1]), "deleteColumn");
    const m = parseTableModel(tableSource())!;
    expect(m.header).toHaveLength(1);
    expect(m.header[0]).toBe("a");
  });

  it("deleteColumn keeps at least one column (no-op on a single-column table)", () => {
    mount("| a |\n| - |\n| c |");
    runTableCommand(ctxFor(headerCells()[0]), "deleteColumn");
    expect(parseTableModel(tableSource())!.header).toHaveLength(1);
  });

  it("alignCenter writes the column alignment into the delimiter row", () => {
    mount(TABLE);
    runTableCommand(ctxFor(headerCells()[0]), "alignCenter");
    expect(parseTableModel(tableSource())!.aligns[0]).toBe("center");
  });

  it("alignRight then alignLeft round-trips the alignment", () => {
    mount(TABLE);
    runTableCommand(ctxFor(headerCells()[1]), "alignRight");
    expect(parseTableModel(tableSource())!.aligns[1]).toBe("right");
    runTableCommand(ctxFor(headerCells()[1]), "alignLeft");
    expect(parseTableModel(tableSource())!.aligns[1]).toBe("left");
  });

  it("deleteTable empties the table's source range", () => {
    mount(TABLE);
    runTableCommand(ctxFor(headerCells()[0]), "deleteTable");
    expect(tableSource()).toBe("");
  });

  it("editSource puts the table into raw-source mode over its range", () => {
    mount(TABLE);
    const ctx = ctxFor(headerCells()[0]);
    runTableCommand(ctx, "editSource");
    expect(inTableSourceMode(view.state, ctx.from, ctx.to)).toBe(true);
  });
});

describe("insertTableAtCursor keeps a blank separator from following text", () => {
  it("mid-text insert separates the table from the trailing content (no absorption)", () => {
    mount("hello world");
    insertTableAtCursor(view, 5); // after "hello"
    // The char after the table must be separated so it is not sucked in as a row.
    expect(lastCharInTable()).toBe(false);
    // And the following text remains a Paragraph.
    const paras: string[] = [];
    syntaxTree(view.state).iterate({
      enter(n) {
        if (n.name === "Paragraph") paras.push(view.state.doc.sliceString(n.from, n.to));
      },
    });
    expect(paras.some((p) => p.includes("world"))).toBe(true);
  });

  it("insert at end of doc adds only one trailing newline (no needless blank line)", () => {
    mount("hello");
    insertTableAtCursor(view, 5);
    expect(view.state.doc.toString().endsWith("\n\n")).toBe(false);
    expect(view.state.doc.toString().endsWith("\n")).toBe(true);
  });
});

/** Simulate browser typing into a contenteditable cell: set the text (as the editor's own input
 *  path would leave it, incl. WebKit's U+00A0 stand-ins) and fire the `input` event that drives
 *  the commit (tableModelFromDOM → serializeTable → dispatch → updateDOM). */
function typeInto(cell: HTMLElement, text: string) {
  cell.focus();
  cell.textContent = text;
  cell.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("cell whitespace survives editing (no NBSP in file, no swallowed spaces)", () => {
  it("cell-end plain space stays in the DOM; continuing to type keeps it in the source", () => {
    mount(TABLE);
    const cell = cells()[0]; // header "a"
    typeInto(cell, "c ");
    // updateDOM must NOT reset the focused cell just because the model trims edges.
    expect(cell.textContent).toBe("c ");
    // The typed space is serialized (padding + the space itself).
    expect(tableSource()).toContain("| c  |");
    typeInto(cells()[0], "c d");
    expect(cells()[0].textContent).toBe("c d");
    expect(tableSource()).toContain("| c d |");
  });

  it("cell-end NBSP (WebKit's space stand-in) is normalized away — never reaches the document", () => {
    mount(TABLE);
    const cell = cells()[0];
    typeInto(cell, "c\u00A0");
    // Tolerant compare → no reset under the caret while focused …
    expect(cell.textContent).toBe("c\u00A0");
    // … and the commit normalized it to a plain space, so the file has no NBSP.
    expect(view.state.doc.toString()).not.toContain("\u00A0");
    expect(tableSource()).toContain("| c  |");
  });

  it("doubled spaces mid-cell are written as plain spaces, never NBSP", () => {
    mount(TABLE);
    typeInto(cells()[0], "c\u00A0 x"); // WebKit turns the first of two spaces into NBSP
    expect(cells()[0].textContent).toBe("c\u00A0 x"); // no reset while focused
    expect(view.state.doc.toString()).not.toContain("\u00A0");
    expect(tableSource()).toContain("| c  x |");
    // A plain-ASCII double space round-trips byte-for-byte.
    typeInto(cells()[0], "c  x");
    expect(tableSource()).toContain("| c  x |");
  });
});

describe("a whole-table rewrite keeps untouched cells byte-for-byte", () => {
  it("an NBSP already in an UNTOUCHED cell survives editing another cell", () => {
    mount("| a | b |\n| - | - |\n| c\u00A0x | d |");
    typeInto(cells()[0], "a2"); // edit the header only
    const doc = view.state.doc.toString();
    expect(doc).toContain("| a2 |");
    expect(doc).toContain("c\u00A0x"); // the body cell was not edited → its bytes are kept
  });

  it("…even where innerText reports that NBSP as a plain space", () => {
    mount("| a | b |\n| - | - |\n| c\u00A0x | d |");
    const body = cells()[2];
    Object.defineProperty(body, "innerText", {
      get: () => (body.textContent ?? "").replace(/\u00A0/g, " "),
    });
    typeInto(cells()[0], "a2");
    expect(view.state.doc.toString()).toContain("c\u00A0x");
  });

  it("the edited cell itself is still normalized", () => {
    mount("| a | b |\n| - | - |\n| c\u00A0x | d |");
    typeInto(cells()[2], "c\u00A0xy"); // typing in the cell that holds the NBSP
    expect(view.state.doc.toString()).not.toContain("\u00A0");
    expect(tableSource()).toContain("| c xy |");
  });
});
