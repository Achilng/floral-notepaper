import { describe, expect, it } from "vitest";
import { searchTerms, splitHighlight } from "./search";

describe("searchTerms", () => {
  it("splits on whitespace and drops empties", () => {
    expect(searchTerms("  SSH   端口 ")).toEqual(["SSH", "端口"]);
    expect(searchTerms("   ")).toEqual([]);
  });
});

describe("splitHighlight", () => {
  it("marks case-insensitive matches", () => {
    expect(splitHighlight("Root ssh 端口 22", ["SSH", "端口"])).toEqual([
      { text: "Root ", match: false },
      { text: "ssh", match: true },
      { text: " ", match: false },
      { text: "端口", match: true },
      { text: " 22", match: false },
    ]);
  });

  it("escapes regex characters in terms", () => {
    expect(splitHighlight("a.b axb", ["a.b"])).toEqual([
      { text: "a.b", match: true },
      { text: " axb", match: false },
    ]);
  });

  it("returns whole text when there are no terms", () => {
    expect(splitHighlight("hello", [])).toEqual([{ text: "hello", match: false }]);
  });
});
