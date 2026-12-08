import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { MarkdownPreview } from "./MarkdownPreview";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
}));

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

  test(
    "renders a document with tens of thousands of table cells in bounded time",
    { timeout: 60_000 },
    () => {
      // 100 张表 × 40 行，贴近数据字典类文档的结构
      const document = Array.from({ length: 100 }, (_, table) =>
        [
          `#### 数据表 ${table}`,
          "",
          "| 序号 | 字段中文名 | 字段英文名 | 类型 | 长度 |",
          "| --- | --- | --- | --- | --- |",
          ...Array.from(
            { length: 40 },
            (_, row) => `| ${row + 1} | 集团名称 | CORPORATION_CREDIT_CODE | 文本 | 18 |`,
          ),
          "",
        ].join("\n"),
      ).join("\n");

      const started = performance.now();
      const markup = renderToStaticMarkup(<MarkdownPreview content={document} />);
      const elapsedMs = performance.now() - started;

      expect(markup.match(/<td/g)).toHaveLength(20_000);
      // 表格解析退回平方级时（micromark-extension-gfm-table 2.1.1 的 EditMap 线性扫描），
      // 这个规模要 14 秒左右，会让界面卡死；线性解析连同渲染约 1.7 秒，余量留给较慢的 CI 机器
      expect(elapsedMs).toBeLessThan(5000);
    },
  );
});
