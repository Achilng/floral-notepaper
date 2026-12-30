import { describe, expect, test, vi } from "vitest";
import {
  applyTaskListFormat,
  computeListContinuation,
  handleListEnterKeyDown,
} from "./listContinuation";

describe("computeListContinuation", () => {
  test("continues unchecked and checked task lines with an unchecked task", () => {
    const unchecked = "- [ ] 买菜";
    expect(computeListContinuation(unchecked, unchecked.length, unchecked.length)).toEqual({
      replaceStart: unchecked.length,
      replaceEnd: unchecked.length,
      insertText: "\n- [ ] ",
      cursorStart: unchecked.length + 7,
      cursorEnd: unchecked.length + 7,
    });

    const checked = "  - [x] 已完成任务";
    expect(computeListContinuation(checked, checked.length, checked.length)).toEqual({
      replaceStart: checked.length,
      replaceEnd: checked.length,
      insertText: "\n  - [ ] ",
      cursorStart: checked.length + 9,
      cursorEnd: checked.length + 9,
    });
  });

  test("exits list when pressing Enter on an empty task, unordered, or ordered item", () => {
    const emptyTask = "  - [ ] ";
    expect(computeListContinuation(emptyTask, emptyTask.length, emptyTask.length)).toEqual({
      replaceStart: 0,
      replaceEnd: emptyTask.length,
      insertText: "",
      cursorStart: 0,
      cursorEnd: 0,
    });

    const emptyBullet = "首行\n- ";
    expect(computeListContinuation(emptyBullet, emptyBullet.length, emptyBullet.length)).toEqual({
      replaceStart: 3,
      replaceEnd: emptyBullet.length,
      insertText: "",
      cursorStart: 3,
      cursorEnd: 3,
    });

    const emptyOrdered = "1. ";
    expect(computeListContinuation(emptyOrdered, emptyOrdered.length, emptyOrdered.length)).toEqual(
      {
        replaceStart: 0,
        replaceEnd: emptyOrdered.length,
        insertText: "",
        cursorStart: 0,
        cursorEnd: 0,
      },
    );
  });

  test("continues unordered and ordered lists and ignores horizontal rules or mid-prefix cursors", () => {
    const ul = "  * 列表项";
    expect(computeListContinuation(ul, ul.length, ul.length)?.insertText).toBe("\n  * ");

    const ol = "2) 第二步";
    expect(computeListContinuation(ol, ol.length, ol.length)?.insertText).toBe("\n3) ");

    expect(computeListContinuation("---", 3, 3)).toBeNull();
    expect(computeListContinuation("- [ ] 任务", 2, 2)).toBeNull();
    expect(computeListContinuation("- [ ] 任务", 6, 8)).toBeNull();
  });
});

describe("applyTaskListFormat", () => {
  test("inserts placeholder on empty line, prepends/upgrades/toggles on non-empty lines", () => {
    expect(applyTaskListFormat("", 0, 0, "待办事项")).toEqual({
      result: "- [ ] 待办事项",
      cursorStart: 6,
      cursorEnd: 10,
    });

    expect(applyTaskListFormat("  整理思路", 6, 6, "待办事项")).toEqual({
      result: "  - [ ] 整理思路",
      cursorStart: 12,
      cursorEnd: 12,
    });

    expect(applyTaskListFormat("- 普通列表", 6, 6, "待办事项")).toEqual({
      result: "- [ ] 普通列表",
      cursorStart: 10,
      cursorEnd: 10,
    });

    expect(applyTaskListFormat("- [ ] 已有任务", 10, 10, "待办事项")).toEqual({
      result: "已有任务",
      cursorStart: 4,
      cursorEnd: 4,
    });
  });

  test("handles multi-line selections and toggles all-task selections off", () => {
    const multi = "第一条\n- 第二条\n\n第三条";
    expect(applyTaskListFormat(multi, 0, multi.length, "待办事项").result).toBe(
      "- [ ] 第一条\n- [ ] 第二条\n\n- [ ] 第三条",
    );

    const allTasks = "- [ ] A\n- [x] B";
    expect(applyTaskListFormat(allTasks, 0, allTasks.length, "待办事项").result).toBe("A\nB");
  });
});

describe("handleListEnterKeyDown", () => {
  test("ignores IME composing events and modifier keys", () => {
    const preventDefault = vi.fn();
    const onChange = vi.fn();
    const textarea = {
      value: "- [ ] 拼音",
      selectionStart: 8,
      selectionEnd: 8,
      disabled: false,
      scrollTop: 0,
      focus: vi.fn(),
      setSelectionRange: vi.fn(),
    } as unknown as HTMLTextAreaElement;

    expect(
      handleListEnterKeyDown(
        {
          key: "Enter",
          shiftKey: false,
          ctrlKey: false,
          altKey: false,
          metaKey: false,
          nativeEvent: { isComposing: true },
          preventDefault,
        },
        textarea,
        onChange,
      ),
    ).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
