import { describe, expect, it } from "vitest";
import { findMatches, replaceAllMatches, replaceMatch } from "./useTextSearch";

describe("findMatches", () => {
  it("找到所有大小写不敏感的匹配", () => {
    expect(findMatches("Hello hello HELLO", "hello")).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 11 },
      { start: 12, end: 17 },
    ]);
  });

  it("空查询 / 全空格返回空数组", () => {
    expect(findMatches("anything", "")).toEqual([]);
    expect(findMatches("anything", "   ")).toEqual([]);
  });

  it("无匹配返回空数组", () => {
    expect(findMatches("abc", "xyz")).toEqual([]);
  });

  it("支持重叠匹配（aa 在 aaa 里匹配两个位置）", () => {
    expect(findMatches("aaa", "aa")).toEqual([
      { start: 0, end: 2 },
      { start: 1, end: 3 },
    ]);
  });

  it("查询词首尾空格被修剪", () => {
    expect(findMatches("abc", " b ")).toEqual([{ start: 1, end: 2 }]);
  });

  it("多字节字符按 JS 字符串索引计位", () => {
    expect(findMatches("你好世界", "世界")).toEqual([{ start: 2, end: 4 }]);
  });
});

describe("replaceMatch", () => {
  it("只替换给定匹配，其余部分不动", () => {
    expect(replaceMatch("hello world", { start: 6, end: 11 }, "earth")).toBe("hello earth");
  });

  it("替换为空串 = 删除该匹配", () => {
    expect(replaceMatch("a b c", { start: 1, end: 2 }, "")).toBe("ab c");
  });
});

describe("replaceAllMatches", () => {
  it("大小写不敏感替换全部", () => {
    expect(replaceAllMatches("Hello hello HELLO", "hello", "world")).toBe("world world world");
  });

  it("空查询返回原内容", () => {
    expect(replaceAllMatches("anything", "", "x")).toBe("anything");
    expect(replaceAllMatches("anything", "   ", "x")).toBe("anything");
  });

  it("查询词里的正则特殊字符按字面处理", () => {
    expect(replaceAllMatches("a.b a.b", "a.b", "x")).toBe("x x");
  });

  it("替换文本里的 $ 按字面处理，不触发正则反向引用", () => {
    expect(replaceAllMatches("price", "price", "$5")).toBe("$5");
  });

  it("替换为空串 = 删除全部匹配", () => {
    expect(replaceAllMatches("a b a b", "a", "")).toBe(" b  b");
  });
});
