import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { enterTableSourceEffect, inTableSourceMode, tableSourceModeField } from "./tableSourceMode";

// Doc layout: "before\n|a|b|\n|-|-|\n|c|d|\nafter" — table spans [7, 25).
const DOC = "before\n|a|b|\n|-|-|\n|c|d|\nafter";
const TABLE = { from: 7, to: 25 };

const create = () => EditorState.create({ doc: DOC, extensions: [tableSourceModeField] });

const enter = (state: EditorState) =>
  state.update({
    selection: { anchor: TABLE.from },
    effects: enterTableSourceEffect.of({ ...TABLE }),
  }).state;

describe("tableSourceMode", () => {
  it("is empty until entered, then covers the table range", () => {
    const s0 = create();
    expect(inTableSourceMode(s0, TABLE.from, TABLE.to)).toBe(false);
    const s1 = enter(s0);
    expect(inTableSourceMode(s1, TABLE.from, TABLE.to)).toBe(true);
    // A different range (the text before the table) is not in source mode.
    expect(inTableSourceMode(s1, 0, 6)).toBe(false);
  });

  it("stays in source mode while the selection moves within the table", () => {
    const s1 = enter(create());
    const s2 = s1.update({ selection: { anchor: TABLE.from + 5 } }).state;
    expect(inTableSourceMode(s2, TABLE.from, TABLE.to)).toBe(true);
    // Cursor at the very end of the last table line is still inside (inclusive `to`).
    const s3 = s2.update({ selection: { anchor: TABLE.to } }).state;
    expect(inTableSourceMode(s3, TABLE.from, TABLE.to)).toBe(true);
  });

  it("exits when the selection leaves the range", () => {
    const s1 = enter(create());
    const s2 = s1.update({ selection: { anchor: 0 } }).state;
    expect(inTableSourceMode(s2, TABLE.from, TABLE.to)).toBe(false);
  });

  it("follows document edits (typing inside the table keeps + shifts the range)", () => {
    const s1 = enter(create());
    // Type one char at the start of the table (selection lands inside the grown range).
    const s2 = s1.update({
      changes: { from: TABLE.from, insert: "x" },
      selection: { anchor: TABLE.from + 1 },
    }).state;
    expect(inTableSourceMode(s2, TABLE.from, TABLE.to + 1)).toBe(true);
    // An edit BEFORE the table shifts the range without dropping it (no selection in that tr).
    const s3 = s2.update({ changes: { from: 0, insert: "yy" } }).state;
    expect(inTableSourceMode(s3, TABLE.from + 2, TABLE.to + 3)).toBe(true);
    expect(inTableSourceMode(s3, 0, 6)).toBe(false);
  });

  it("stays in mode when typing at the very END of the table (the review-caught boundary)", () => {
    // The escape hatch's core use: extend the last cell / hand-add a row at the end. An insertion
    // exactly at r.to must GROW the range (assoc +1); with assoc -1 the keystroke's own selection
    // (head = to + 1) would fail the exit prune and source mode would drop mid-edit.
    const s1 = enter(create());
    const s2 = s1.update({
      changes: { from: TABLE.to, insert: "x" },
      selection: { anchor: TABLE.to + 1 },
    }).state;
    expect(inTableSourceMode(s2, TABLE.from, TABLE.to + 1)).toBe(true);
  });

  it("stays in mode when hand-adding a row via Enter at the end of the last line", () => {
    const s1 = enter(create());
    const s2 = s1.update({
      changes: { from: TABLE.to, insert: "\n" },
      selection: { anchor: TABLE.to + 1 },
    }).state;
    expect(inTableSourceMode(s2, TABLE.from, TABLE.to + 1)).toBe(true);
    // …and typing the new row's first char keeps extending.
    const s3 = s2.update({
      changes: { from: TABLE.to + 1, insert: "|" },
      selection: { anchor: TABLE.to + 2 },
    }).state;
    expect(inTableSourceMode(s3, TABLE.from, TABLE.to + 2)).toBe(true);
  });

  it("clears when the whole doc is replaced (note switch)", () => {
    const s1 = enter(create());
    const s2 = s1.update({
      changes: { from: 0, to: s1.doc.length, insert: "different note" },
    }).state;
    expect(s2.field(tableSourceModeField)).toHaveLength(0);
  });

  it("drops a range deleted from the doc", () => {
    const s1 = enter(create());
    const s2 = s1.update({ changes: { from: TABLE.from, to: TABLE.to } }).state;
    expect(s2.field(tableSourceModeField)).toHaveLength(0);
  });
});
