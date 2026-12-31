import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { MarkdownPreview } from "./MarkdownPreview";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
}));

describe("MarkdownPreview", () => {
  test("spaces prose and quotes without splitting verse or changing line breaks", () => {
    const markup = renderToStaticMarkup(
      <MarkdownPreview
        content={"> First  \n> Second\n\nOne\n\nTwo\n\n\nThree"}
        lineHeight={1.6}
        paragraphSpacing={1}
        preserveBlankLines
      />,
    );
    expect(markup).toContain("--preview-line-height:1.6");
    expect(markup).toContain("<br");
    expect(markup.match(/margin-top:1lh/g)).toHaveLength(2);
    expect(markup).toContain("margin-top:2lh");
    expect(markup).toContain("margin-bottom:0");
  });

  test("keeps legacy defaults and supports fractional gaps with HTML enabled", () => {
    const content = "First\r\n  \r\n\r\nSecond";
    expect(renderToStaticMarkup(<MarkdownPreview content={content} />)).not.toContain(
      "margin-top:",
    );
    const markup = renderToStaticMarkup(
      <MarkdownPreview content={content} paragraphSpacing={0.5} renderHtml />,
    );
    expect(markup).toContain("margin-top:0.5lh");
  });

  test("does not insert spacing within lists or across code blocks", () => {
    const markup = renderToStaticMarkup(
      <MarkdownPreview
        content={"- One\n\n  Two\n\n~~~\nx\n\ny\n~~~\n\nEnd"}
        paragraphSpacing={1}
        preserveBlankLines
      />,
    );
    expect(markup).not.toContain("margin-top:");
  });

  test("marks rendered Markdown content as selectable", () => {
    const markup = renderToStaticMarkup(<MarkdownPreview content="# 花笺\n\n正文" />);

    expect(markup).toContain("markdown-selectable");
    expect(markup).toContain("<h1");
    expect(markup).toContain("花笺");
    expect(markup).toContain("正文");
  });

  test("keeps code block controls outside the horizontally scrollable pre", () => {
    const markup = renderToStaticMarkup(
      <MarkdownPreview content={"```text\nvery long code line\n```"} />,
    );

    const preCloseIndex = markup.indexOf("</pre>");
    const buttonIndex = markup.indexOf("<button");

    expect(markup).toContain("markdown-code-block");
    expect(markup).toContain("markdown-code-scroll");
    expect(preCloseIndex).toBeGreaterThan(-1);
    expect(buttonIndex).toBeGreaterThan(preCloseIndex);
  });
});
