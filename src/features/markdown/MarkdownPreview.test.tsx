import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import { MarkdownPreview } from "./MarkdownPreview";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
}));

afterEach(() => {
  vi.useRealTimers();
});

describe("MarkdownPreview", () => {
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

  test("renders inline countdown markers in paragraphs using the local clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20, 21, 17, 0));

    const markup = renderToStaticMarkup(
      <MarkdownPreview content={"健康宣讲 PPT 截止时间：\n\n{{countdown:2026-12-20 23:59}}"} />,
    );

    expect(markup).toContain("健康宣讲 PPT 截止时间：");
    expect(markup).toContain('role="timer"');
    expect(markup).toContain('data-countdown-state="remaining"');
    expect(markup).toContain("markdown-countdown");
    expect(markup).toContain("02h 42m");
    expect(markup).not.toContain("{{countdown:");
  });

  test("renders compact countdown markers alongside the original format", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20, 21, 17, 0));

    const markup = renderToStaticMarkup(
      <MarkdownPreview
        content={"原格式：{{countdown:2026-12-20 23:59}}，紧凑格式：{{countdown:20261220 2359}}"}
      />,
    );

    expect(markup.match(/role="timer"/g)).toHaveLength(2);
    expect(markup.match(/02h 42m/g)).toHaveLength(2);
    expect(markup).not.toContain("{{countdown:");
  });

  test("renders multiple countdowns in list items and GFM table cells", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20, 21, 17, 0));
    const content = [
      "同一段两个倒计时：{{countdown:2026-12-20 23:59}} 和 {{countdown:2026-12-21 01:00}}",
      "",
      "- 列表中的作业：{{countdown:2026-12-20 23:59}}",
      "",
      "| 项目 | 剩余时间 |",
      "| --- | --- |",
      "| 外拍作业 | {{countdown:20261221 0100}} |",
    ].join("\n");

    const markup = renderToStaticMarkup(<MarkdownPreview content={content} />);

    expect(markup).toContain("<ul");
    expect(markup).toContain("<table");
    expect(markup.match(/role="timer"/g)).toHaveLength(4);
    expect(markup.match(/02h 42m/g)).toHaveLength(2);
    expect(markup.match(/03h 43m/g)).toHaveLength(2);
    expect(markup).not.toContain("{{countdown:");
  });

  test("leaves markers inside inline code and fenced code blocks untouched", () => {
    const content = [
      "行内：`{{countdown:2026-12-20 23:59}}` 和 `{{countdown:20261220 2359}}`",
      "",
      "```text",
      "{{countdown:2026-12-20 23:59}}",
      "{{countdown:20261220 2359}}",
      "```",
    ].join("\n");

    const markup = renderToStaticMarkup(<MarkdownPreview content={content} />);

    expect(markup).not.toContain('role="timer"');
    expect(markup.match(/\{\{countdown:2026-12-20 23:59\}\}/g)).toHaveLength(2);
    expect(markup.match(/\{\{countdown:20261220 2359\}\}/g)).toHaveLength(2);
    expect(markup).toContain("<code");
    expect(markup).toContain("markdown-code-block");
  });

  test("leaves invalid countdown syntax as text without failing the rest of the document", () => {
    const content = [
      "无效日期：{{countdown:2026-02-30 23:59}}",
      "",
      "无效时间：{{countdown:2026-12-20 25:70}}",
      "",
      "无效紧凑日期：{{countdown:20260230 2359}}",
      "",
      "无效紧凑时间：{{countdown:20261220 2500}}",
      "",
      "缺少时间：{{countdown:2026-12-20}}，错误格式：{{countdown:tomorrow}}",
      "",
      "仍然正常：**正文**",
    ].join("\n");

    const markup = renderToStaticMarkup(<MarkdownPreview content={content} />);

    expect(markup).not.toContain('role="timer"');
    expect(markup).toContain("{{countdown:2026-02-30 23:59}}");
    expect(markup).toContain("{{countdown:2026-12-20 25:70}}");
    expect(markup).toContain("{{countdown:20260230 2359}}");
    expect(markup).toContain("{{countdown:20261220 2500}}");
    expect(markup).toContain("{{countdown:2026-12-20}}");
    expect(markup).toContain("{{countdown:tomorrow}}");
    expect(markup).toContain("<strong");
    expect(markup).toContain("仍然正常");
  });

  test("keeps valid countdowns working next to invalid syntax and rich Markdown", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20, 21, 17, 0));
    const content =
      "**有效**：{{countdown:2026-12-20 23:59}}，无效：{{countdown:2026-02-30 23:59}}，[链接](https://example.com)";

    const markup = renderToStaticMarkup(<MarkdownPreview content={content} />);

    expect(markup.match(/role="timer"/g)).toHaveLength(1);
    expect(markup).toContain("02h 42m");
    expect(markup).toContain("{{countdown:2026-02-30 23:59}}");
    expect(markup).toContain("<strong");
    expect(markup).toContain("<a ");
  });

  test("keeps countdowns rendered when raw HTML mode is enabled and sanitized", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 20, 21, 17, 0));

    const markup = renderToStaticMarkup(
      <MarkdownPreview
        content={"<div>原始 HTML</div>\n\n{{countdown:2026-12-20 23:59}}"}
        renderHtml
      />,
    );

    expect(markup).toContain("原始 HTML");
    expect(markup).toContain('role="timer"');
    expect(markup).toContain("02h 42m");
  });
});
