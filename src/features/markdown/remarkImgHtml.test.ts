import { describe, expect, it } from "vitest";
import type { Html, Image, Paragraph, Root } from "mdast";
import remarkImgHtml, { type RemarkImgHtmlOptions } from "./remarkImgHtml";

const run = (tree: Root, options: RemarkImgHtmlOptions = { convertHtml: true }): Root => {
  // Plugin<[options], Root> — calling the plugin returns the tree transformer.
  (remarkImgHtml as (o: RemarkImgHtmlOptions) => (tree: Root) => void)(options)(tree);
  return tree;
};

const html = (value: string): Html => ({ type: "html", value });

describe("remarkImgHtml", () => {
  it("converts a block-level img-only html node into an image node", () => {
    const tree: Root = { type: "root", children: [html('<img src="images/a.png" alt="猫">')] };
    run(tree);
    expect(tree.children[0]).toMatchObject({
      type: "image",
      url: "images/a.png",
      alt: "猫",
      title: null,
    });
  });

  it("converts an inline img html node inside a paragraph", () => {
    const para: Paragraph = {
      type: "paragraph",
      children: [{ type: "text", value: "看 " }, html('<img src="a.png">')],
    };
    const tree: Root = { type: "root", children: [para] };
    run(tree);
    expect(para.children[1]).toMatchObject({ type: "image", url: "a.png" });
  });

  it("carries a px width through hProperties as a clean re-emitted style", () => {
    const tree: Root = {
      type: "root",
      children: [html('<img src="a.png" style="width: 240px; border: 1px solid red">')],
    };
    run(tree);
    expect(tree.children[0]).toMatchObject({
      type: "image",
      data: { hProperties: { style: "width: 240px; max-width: 100%;" } },
    });
  });

  it("pins the RAW src on hProperties so normalizeUri's percent-encoding can't double-mangle it", () => {
    // Converted <img> with a CJK path…
    const tree: Root = {
      type: "root",
      children: [html('<img src="/Users/薄荷/图 1.png">')],
    };
    run(tree);
    expect((tree.children[0] as Image).data?.hProperties).toMatchObject({
      src: "/Users/薄荷/图 1.png",
    });
    // …and plain markdown image nodes get the same raw-src carry (their url is normalizeUri'd too).
    const mdImage: Image = { type: "image", url: "images/图 2.png", alt: "x", title: null };
    const tree2: Root = { type: "root", children: [{ type: "paragraph", children: [mdImage] }] };
    run(tree2);
    expect(mdImage.data?.hProperties).toMatchObject({ src: "images/图 2.png" });
  });

  it("does not convert html when convertHtml is off (renderHtml ON → rehype-raw owns the tag)", () => {
    const node = html('<img src="a.png" class="big" align="right">');
    const tree: Root = { type: "root", children: [node] };
    run(tree, { convertHtml: false });
    expect(tree.children[0]).toBe(node);
  });

  it("leaves non-img html nodes untouched (still gated behind renderHtml)", () => {
    const table = html("<table><tr><td>x</td></tr></table>");
    const withText = html('<img src="a.png"> trailing');
    const tree: Root = { type: "root", children: [table, withText] };
    run(tree);
    expect(tree.children[0]).toBe(table);
    expect(tree.children[1]).toBe(withText);
  });

  it("leaves an img without src untouched", () => {
    const node = html("<img alt=lonely>");
    const tree: Root = { type: "root", children: [node] };
    run(tree);
    expect(tree.children[0]).toBe(node);
  });
});
