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

  test("renders task lists without bullet discs, isolates checked text, and includes copy button", () => {
    const markup = renderToStaticMarkup(
      <MarkdownPreview
        content={"- [x] 父任务\n  - [ ] 未完成子任务\n- [ ] 独立待办"}
        onContentChange={() => {}}
      />,
    );

    expect(markup).toContain("contains-task-list");
    expect(markup).toContain("list-none");
    expect(markup).not.toContain("list-disc");
    expect(markup).toContain('data-task-checked="true"');
    expect(markup).toContain('data-task-checked="false"');
    expect(markup).toContain("task-list-item-text");
    expect(markup).toContain("task-copy-btn");

    const checkedTextIdx = markup.indexOf('<span class="task-list-item-text">父任务</span>');
    const nestedUlIdx = markup.indexOf('<ul class="contains-task-list', checkedTextIdx);
    expect(checkedTextIdx).toBeGreaterThan(-1);
    expect(nestedUlIdx).toBeGreaterThan(checkedTextIdx);
  });
});
