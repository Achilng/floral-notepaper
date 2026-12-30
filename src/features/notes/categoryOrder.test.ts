import { describe, expect, it } from "vitest";
import { moveCategory, renameInOrder } from "./categoryOrder";

describe("moveCategory", () => {
  const visible = ["A", "B", "C", "D"];

  it("moves a category before the target", () => {
    expect(moveCategory(visible, "D", "B", "before")).toEqual(["A", "D", "B", "C"]);
  });

  it("moves a category after the target", () => {
    expect(moveCategory(visible, "A", "C", "after")).toEqual(["B", "C", "A", "D"]);
  });

  it("moves to the very end", () => {
    expect(moveCategory(visible, "B", "D", "after")).toEqual(["A", "C", "D", "B"]);
  });

  it("is a no-op when dropping onto itself or an unknown target", () => {
    expect(moveCategory(visible, "B", "B", "after")).toEqual(visible);
    expect(moveCategory(visible, "B", "X", "after")).toEqual(visible);
  });
});

describe("renameInOrder", () => {
  it("keeps the renamed category in place", () => {
    expect(renameInOrder(["A", "B", "C"], "B", "Z")).toEqual(["A", "Z", "C"]);
  });
});
