import { describe, expect, it } from "vitest";
import {
  buildImgTag,
  escapeHtmlAttr,
  imgWidthStyle,
  isImageOnlyHtml,
  parseImgTag,
  setImgTagWidth,
  unescapeMarkdown,
} from "./imageSizing";

describe("isImageOnlyHtml", () => {
  it("matches a lone img tag, any case, self-closing or not, with surrounding whitespace", () => {
    expect(isImageOnlyHtml('<img src="a.png">')).toBe(true);
    expect(isImageOnlyHtml('<IMG SRC="a.png" />')).toBe(true);
    expect(isImageOnlyHtml('  <img src="a.png">  ')).toBe(true);
  });
  it("rejects anything beyond a single tag", () => {
    expect(isImageOnlyHtml('<img src="a.png"> tail')).toBe(false);
    expect(isImageOnlyHtml('<img src="a.png">\n<img src="b.png">')).toBe(false);
    expect(isImageOnlyHtml('<div><img src="a.png"></div>')).toBe(false);
    expect(isImageOnlyHtml("<imgs>")).toBe(false);
  });
});

describe("parseImgTag", () => {
  it("reads src / alt / title with entity decoding", () => {
    const info = parseImgTag('<img src="a&amp;b.png" alt="x &quot;y&quot;" title="t&#39;s">');
    expect(info).toEqual({ src: "a&b.png", alt: 'x "y"', title: "t's", widthPx: null });
  });
  it("handles single-quoted and unquoted attribute values", () => {
    const info = parseImgTag("<img src='images/猫.png' width=400>");
    expect(info?.src).toBe("images/猫.png");
    expect(info?.widthPx).toBe(400);
  });
  it("prefers a px style width over the width attribute", () => {
    const info = parseImgTag('<img src="a.png" width="999" style="color:red; width: 240.6px">');
    expect(info?.widthPx).toBe(241);
  });
  it("ignores non-px style widths and non-numeric width attrs", () => {
    expect(parseImgTag('<img src="a.png" style="width: 50%">')?.widthPx).toBeNull();
    expect(parseImgTag('<img src="a.png" width="50%">')?.widthPx).toBeNull();
  });
  it("does not confuse max-width with width", () => {
    expect(parseImgTag('<img src="a.png" style="max-width: 100px">')?.widthPx).toBeNull();
  });
  it("returns null without src or for non-img fragments", () => {
    expect(parseImgTag("<img alt=lonely>")).toBeNull();
    expect(parseImgTag("<span>x</span>")).toBeNull();
  });
  it("alt defaults to empty, title to null", () => {
    expect(parseImgTag('<img src="a.png">')).toEqual({
      src: "a.png",
      alt: "",
      title: null,
      widthPx: null,
    });
  });
});

describe("buildImgTag", () => {
  it("escapes attribute values", () => {
    expect(buildImgTag({ src: 'a"b&c<d>.png', alt: 'say "hi"' })).toBe(
      '<img src="a&quot;b&amp;c&lt;d&gt;.png" alt="say &quot;hi&quot;">',
    );
  });
  it("includes title only when present and width only when set", () => {
    expect(buildImgTag({ src: "a.png", alt: "x", title: "t", widthPx: 320.4 })).toBe(
      '<img src="a.png" alt="x" title="t" style="width: 320px; max-width: 100%;">',
    );
    expect(buildImgTag({ src: "a.png" })).toBe('<img src="a.png" alt="">');
  });
  it("round-trips through parseImgTag", () => {
    const tag = buildImgTag({ src: "images/猫 咪.png", alt: 'a"b', title: "t't", widthPx: 200 });
    expect(parseImgTag(tag)).toEqual({
      src: "images/猫 咪.png",
      alt: 'a"b',
      title: "t't",
      widthPx: 200,
    });
  });
});

describe("setImgTagWidth", () => {
  it("replaces an existing width declaration, preserving every other byte", () => {
    const out = setImgTagWidth(
      '<img data-x="1" src="a.png" style="border:1px solid red; width: 120px ; color:blue" class="c">',
      300,
    );
    expect(out).toBe(
      '<img data-x="1" src="a.png" style="border:1px solid red; width: 300px; color:blue" class="c">',
    );
  });
  it("prepends width when the style attr has none", () => {
    expect(setImgTagWidth('<img src="a.png" style="border:0">', 250)).toBe(
      '<img src="a.png" style="width: 250px; border:0">',
    );
  });
  it("inserts a style attribute when absent — before > and before />", () => {
    expect(setImgTagWidth('<img src="a.png">', 200)).toBe(
      '<img src="a.png" style="width: 200px; max-width: 100%;">',
    );
    expect(setImgTagWidth('<img src="a.png" />', 200)).toBe(
      '<img src="a.png" style="width: 200px; max-width: 100%;" />',
    );
  });
  it("preserves surrounding whitespace (block HTML slices keep their line shape)", () => {
    expect(setImgTagWidth('  <img src="a.png">  ', 180)).toBe(
      '  <img src="a.png" style="width: 180px; max-width: 100%;">  ',
    );
  });
  it("handles single-quoted style values", () => {
    expect(setImgTagWidth("<img src='a.png' style='width:90px'>", 111)).toBe(
      "<img src='a.png' style='width: 111px'>",
    );
  });
  it("re-quotes an unquoted style value", () => {
    expect(setImgTagWidth("<img src=a.png style=width:90px>", 140)).toBe(
      '<img src=a.png style="width: 140px">',
    );
  });
  it("is idempotent", () => {
    const once = setImgTagWidth('<img src="a.png" alt="x">', 260)!;
    expect(setImgTagWidth(once, 260)).toBe(once);
  });
  it("updates a tag produced by buildImgTag", () => {
    const built = buildImgTag({ src: "a.png", alt: "x", widthPx: 100 });
    expect(setImgTagWidth(built, 480)).toBe(
      '<img src="a.png" alt="x" style="width: 480px; max-width: 100%;">',
    );
  });
  it("bails (null) on fragments it can't edit confidently", () => {
    expect(setImgTagWidth('<img src="a.png"> extra', 100)).toBeNull(); // not img-only
    expect(setImgTagWidth('<img src="a.png" style>', 100)).toBeNull(); // valueless style attr
    expect(setImgTagWidth("<div>x</div>", 100)).toBeNull();
  });
  it("never touches width inside other declarations (max-width stays)", () => {
    expect(setImgTagWidth('<img src="a.png" style="max-width: 100%;">', 90)).toBe(
      '<img src="a.png" style="width: 90px; max-width: 100%;">',
    );
  });
});

describe("unescapeMarkdown", () => {
  it("removes backslash escapes before ASCII punctuation", () => {
    expect(unescapeMarkdown("Foo_\\(bar\\).png")).toBe("Foo_(bar).png");
    expect(unescapeMarkdown('say \\"hi\\"')).toBe('say "hi"');
    expect(unescapeMarkdown("a\\\\b")).toBe("a\\b");
  });
  it("keeps backslashes that are not CommonMark escapes", () => {
    expect(unescapeMarkdown("中\\文")).toBe("中\\文");
    expect(unescapeMarkdown("a\\ b")).toBe("a\\ b");
  });
});

describe("imgWidthStyle / escapeHtmlAttr", () => {
  it("rounds the px value", () => {
    expect(imgWidthStyle(123.7)).toBe("width: 124px; max-width: 100%;");
  });
  it("escapes ampersands first", () => {
    expect(escapeHtmlAttr('&quot;"')).toBe("&amp;quot;&quot;");
  });
});
