import type { EditorView } from "@codemirror/view";
import { findTableWrap, focusCellAt, tableRangeAt } from "./widgets";

/**
 * Editor-level (NOT widget-level) keyboard navigation for crossing the text↔table boundary, so a
 * table behaves like just another set of rows in the vertical caret sequence (Word-style):
 * `…text line · [header row] · [body rows] · text line…`.
 *
 * An editable table renders as a `block:true` replace widget, which CM6 treats as an atomic block —
 * so the default ArrowDown/ArrowUp skip straight PAST the whole table instead of entering it. These
 * commands run at higher precedence than the default cursor keymap and, when the caret is on the
 * text line directly adjacent to a table, drop DOM focus into the correct edge cell instead.
 *
 * The mirror half (moving OUT of a table, and moving BETWEEN cells) lives in the TableWidget keydown
 * handler; this file only owns "cursor is in CM6 text, about to cross into a table". When focus is
 * already inside a cell these commands bail (the widget owns that case).
 *
 * ★ Geometry-driven (moveVertically / coordsAtPos / getBoundingClientRect) → must be verified on the
 * real WKWebView; the headless suite cannot exercise layout.
 */

/** Focus the cell in `cells` whose horizontal span best matches `x` (preserves the column across the
 *  boundary, like Word). Caret at the cell start (entering from above) or end (entering from below). */
function focusCellByX(cells: ArrayLike<HTMLElement>, x: number | null, atStart: boolean): boolean {
  const arr = Array.from(cells);
  if (arr.length === 0) return false;
  let target = arr[0];
  if (x != null) {
    let best = Infinity;
    for (const cell of arr) {
      const r = cell.getBoundingClientRect();
      if (x >= r.left && x <= r.right) {
        target = cell;
        break;
      }
      const d = Math.min(Math.abs(x - r.left), Math.abs(x - r.right));
      if (d < best) {
        best = d;
        target = cell;
      }
    }
  }
  focusCellAt(target, atStart);
  return true;
}

/** Guard against findTableWrap's nearest-match returning a different table's DOM. */
function wrapWithinRange(
  view: EditorView,
  wrap: HTMLElement,
  range: { from: number; to: number },
): boolean {
  try {
    const pos = view.posAtDOM(wrap);
    return pos >= range.from && pos <= range.to;
  } catch {
    return false;
  }
}

function enterTable(view: EditorView, dir: "up" | "down"): boolean {
  // Focus already in a cell → the widget's own keydown owns navigation; don't double-handle.
  const active = view.root.activeElement as HTMLElement | null;
  if (active?.closest(".cm-md-table-wrap")) return false;

  const cur = view.state.selection.main;
  if (!cur.empty) return false; // let a range selection extend normally

  const doc = view.state.doc;
  const line = doc.lineAt(cur.head);
  const adjNo = dir === "down" ? line.number + 1 : line.number - 1;
  if (adjNo < 1 || adjNo > doc.lines) return false;

  const adjLine = doc.line(adjNo);
  // Probe the adjacent line's START (not its end) for BOTH directions. tableRangeAt resolves with
  // side +1, and a table's last-line END offset == Table.to, where side +1 walks UP out of the Table
  // (to <= pos) → null. A line START is strictly inside the Table node, so it resolves correctly
  // whether the table sits below (adjLine is its first line) or above (adjLine is its last line).
  const range = tableRangeAt(view, adjLine.from);
  if (!range) return false;
  // The table must be exactly adjacent — its first (down) / last (up) line is the neighbouring line.
  const edgeLineNo = doc.lineAt(dir === "down" ? range.from : range.to).number;
  if (edgeLineNo !== adjNo) return false;

  // Only hijack when the vertical move would actually cross INTO the table. moveVertically respects
  // the atomic block, so from a wrapped line above the table it stays within the line until the last
  // visual row — exactly the Word rule (arrow within the line first, enter the table only at the edge).
  const moved = view.moveVertically(cur, dir === "down").head;
  if (dir === "down" ? moved < range.from : moved > range.to) return false;

  const wrap = findTableWrap(view, range.from);
  // Editable tables only: a read-only table has no contenteditable cells to land the caret in.
  if (!wrap || !wrap.querySelector('[contenteditable="true"]')) return false;
  // findTableWrap returns the NEAREST wrap in the whole editor — when THIS table renders as raw
  // source (编辑源码 escape hatch) or read-only, that wrap can belong to a DIFFERENT table, and
  // entering it would teleport the caret across the document. Require it to sit in OUR range.
  if (!wrapWithinRange(view, wrap, range)) return false;

  const x = view.coordsAtPos(cur.head)?.left ?? null;
  if (dir === "down") {
    // Enter the header row (markdown's top row), caret at the cell start.
    return focusCellByX(wrap.querySelectorAll<HTMLElement>("thead th"), x, true);
  }
  // Enter the last body row (or the header if the table has no body rows), caret at the cell end.
  const bodyRows = wrap.querySelectorAll<HTMLElement>("tbody tr");
  const lastRow = bodyRows[bodyRows.length - 1];
  const cells = lastRow
    ? lastRow.querySelectorAll<HTMLElement>("td")
    : wrap.querySelectorAll<HTMLElement>("thead th");
  return focusCellByX(cells, x, false);
}

/** ArrowDown from the text line directly above a table → enter its header row (Word A1). */
export function arrowIntoTableBelow(view: EditorView): boolean {
  return enterTable(view, "down");
}

/** ArrowUp from the text line directly below a table → enter its last row (Word A2). */
export function arrowIntoTableAbove(view: EditorView): boolean {
  return enterTable(view, "up");
}

/**
 * Horizontal boundary crossing (Word A3/A4): → at the END of the text line directly above a table
 * enters its first (top-left) cell; ← at the START of the text line directly below enters its last
 * (bottom-right) cell. Exactly mirrors the widget's ←/→ corner exits (B3/B4). No wrapped-line
 * ambiguity here — the caret is either at the logical line edge (`head === line.to/from`) or not.
 */
function enterTableHorizontal(view: EditorView, dir: "right" | "left"): boolean {
  const active = view.root.activeElement as HTMLElement | null;
  if (active?.closest(".cm-md-table-wrap")) return false;

  const cur = view.state.selection.main;
  if (!cur.empty) return false;

  const doc = view.state.doc;
  const line = doc.lineAt(cur.head);
  // → only crosses at the line END, ← only at the line START.
  if (dir === "right" ? cur.head !== line.to : cur.head !== line.from) return false;

  const adjNo = dir === "right" ? line.number + 1 : line.number - 1;
  if (adjNo < 1 || adjNo > doc.lines) return false;

  // Probe the adjacent line START (unambiguously inside the Table node — see enterTable).
  const range = tableRangeAt(view, doc.line(adjNo).from);
  if (!range) return false;
  const edgeLineNo = doc.lineAt(dir === "right" ? range.from : range.to).number;
  if (edgeLineNo !== adjNo) return false;

  const wrap = findTableWrap(view, range.from);
  if (!wrap || !wrap.querySelector('[contenteditable="true"]')) return false;
  if (!wrapWithinRange(view, wrap, range)) return false; // never enter a DIFFERENT table's DOM
  const cells = wrap.querySelectorAll<HTMLElement>(
    'th[contenteditable="true"], td[contenteditable="true"]',
  );
  if (cells.length === 0) return false;

  if (dir === "right")
    focusCellAt(cells[0], true); // → into the first cell, caret at start
  else focusCellAt(cells[cells.length - 1], false); // ← into the last cell, caret at end
  return true;
}

/** ArrowRight at the end of the text line directly above a table → enter its first cell (Word A3). */
export function arrowRightIntoTable(view: EditorView): boolean {
  return enterTableHorizontal(view, "right");
}

/** ArrowLeft at the start of the text line directly below a table → enter its last cell (Word A4). */
export function arrowLeftIntoTable(view: EditorView): boolean {
  return enterTableHorizontal(view, "left");
}
