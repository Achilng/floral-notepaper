import { type EditorState, MapMode, StateEffect, StateField } from "@codemirror/state";

/**
 * "编辑源码" escape hatch for Level B tables. An editable table NEVER swaps to source on its own
 * (the cursor lives in its contenteditable cells, so cursor-based swap can't apply) — this field
 * holds the ranges of tables the user explicitly forced into raw-source view via the right-click
 * menu, e.g. to hand-edit the `:---:` separator or fix odd markup.
 *
 * Lifecycle mirrors every other swap-to-source block, just entered explicitly:
 * - enter: `enterTableSourceEffect` (dispatched together with a selection INTO the table);
 * - while inside: ranges follow document edits (mapped through changes);
 * - exit: the moment a selection lands OUTSIDE the range, it is dropped and the table re-renders
 *   as the editable widget. Switching notes replaces the whole doc → ranges collapse → cleared.
 */
export interface TableSourceRange {
  from: number;
  to: number;
}

export const enterTableSourceEffect = StateEffect.define<TableSourceRange>({
  map: (value, mapping) => ({ from: mapping.mapPos(value.from), to: mapping.mapPos(value.to, 1) }),
});

export const tableSourceModeField = StateField.define<readonly TableSourceRange[]>({
  create: () => [],
  update(ranges, tr) {
    let next = ranges;
    if (tr.docChanged && next.length > 0) {
      // TrackDel: plain mapPos would let a range survive a WHOLE-DOC replacement (note switch),
      // leaving a phantom source-mode range over the next note. When both endpoints were deleted
      // the table itself is gone — drop the range; otherwise map and keep following edits.
      // `to` maps with assoc +1 so an insertion EXACTLY at the range end grows the range — typing
      // or pressing Enter at the end of the table's last line is the escape hatch's core use
      // (hand-adding a row); with assoc -1 the boundary insertion would leave `to` behind, the
      // keystroke's own selection (head = to + n) would fail the exit prune below, and source mode
      // would silently drop mid-edit, re-rendering the widget under the user's caret.
      next = next
        .map((r) => {
          const from = tr.changes.mapPos(r.from, 1, MapMode.TrackDel);
          const to = tr.changes.mapPos(r.to, 1, MapMode.TrackDel);
          if (from == null && to == null) return null;
          return {
            from: from ?? tr.changes.mapPos(r.from, 1),
            to: to ?? tr.changes.mapPos(r.to, 1),
          };
        })
        .filter((r): r is TableSourceRange => r != null && r.to > r.from);
    }
    for (const effect of tr.effects) {
      if (effect.is(enterTableSourceEffect)) next = [...next, effect.value];
    }
    // Exit check only on transactions that actually move the selection — mapping-only updates
    // (e.g. an edit elsewhere in the doc) must not kick a table out of source mode.
    if (tr.selection && next.length > 0) {
      const head = tr.state.selection.main.head;
      const kept = next.filter((r) => head >= r.from && head <= r.to);
      if (kept.length !== next.length) next = kept;
    }
    return next;
  },
});

/** Whether any source-mode range overlaps [from, to) — the live-preview Table branch consults this
 *  and renders raw source instead of the editable widget. */
export function inTableSourceMode(state: EditorState, from: number, to: number): boolean {
  const ranges = state.field(tableSourceModeField, false);
  if (!ranges || ranges.length === 0) return false;
  return ranges.some((r) => r.from < to && r.to > from);
}
