export interface TextEditPlan {
  replaceStart: number;
  replaceEnd: number;
  insertText: string;
  cursorStart: number;
  cursorEnd: number;
}

const TASK_LINE_RE = /^([ \t]*)([-+*]|\d+[.)])[ \t]+\[[ xX]\][ \t]+(.*)$/;
const UNORDERED_LINE_RE = /^([ \t]*)([-+*])[ \t]+(.*)$/;
const ORDERED_LINE_RE = /^([ \t]*)(\d+)([.)])[ \t]+(.*)$/;
const HORIZONTAL_RULE_RE = /^[ \t]*(?:[-*_][ \t]*){3,}$/;

function nextMarkerForTask(marker: string): string {
  const ordered = marker.match(/^(\d+)([.)])$/);
  if (ordered) {
    return `${Number(ordered[1]) + 1}${ordered[2]}`;
  }
  return marker;
}

export function computeListContinuation(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TextEditPlan | null {
  if (selectionStart !== selectionEnd) return null;

  const lineStart = value.lastIndexOf("\n", selectionStart - 1) + 1;
  const nextNewline = value.indexOf("\n", selectionStart);
  const lineEnd = nextNewline === -1 ? value.length : nextNewline;
  const line = value.slice(lineStart, lineEnd);

  if (HORIZONTAL_RULE_RE.test(line)) return null;

  const cursorInLine = selectionStart - lineStart;

  const taskMatch = line.match(TASK_LINE_RE);
  if (taskMatch) {
    const [, indent, marker, body] = taskMatch;
    const prefixLen = line.length - body.length;
    if (cursorInLine < prefixLen) return null;
    if (body.trim() === "") {
      return {
        replaceStart: lineStart,
        replaceEnd: lineEnd,
        insertText: "",
        cursorStart: lineStart,
        cursorEnd: lineStart,
      };
    }
    const insertText = `\n${indent}${nextMarkerForTask(marker)} [ ] `;
    const nextCursor = selectionStart + insertText.length;
    return {
      replaceStart: selectionStart,
      replaceEnd: selectionStart,
      insertText,
      cursorStart: nextCursor,
      cursorEnd: nextCursor,
    };
  }

  const unorderedMatch = line.match(UNORDERED_LINE_RE);
  if (unorderedMatch) {
    const [, indent, marker, body] = unorderedMatch;
    const prefixLen = line.length - body.length;
    if (cursorInLine < prefixLen) return null;
    if (body.trim() === "") {
      return {
        replaceStart: lineStart,
        replaceEnd: lineEnd,
        insertText: "",
        cursorStart: lineStart,
        cursorEnd: lineStart,
      };
    }
    const insertText = `\n${indent}${marker} `;
    const nextCursor = selectionStart + insertText.length;
    return {
      replaceStart: selectionStart,
      replaceEnd: selectionStart,
      insertText,
      cursorStart: nextCursor,
      cursorEnd: nextCursor,
    };
  }

  const orderedMatch = line.match(ORDERED_LINE_RE);
  if (orderedMatch) {
    const [, indent, digits, delim, body] = orderedMatch;
    const prefixLen = line.length - body.length;
    if (cursorInLine < prefixLen) return null;
    if (body.trim() === "") {
      return {
        replaceStart: lineStart,
        replaceEnd: lineEnd,
        insertText: "",
        cursorStart: lineStart,
        cursorEnd: lineStart,
      };
    }
    const insertText = `\n${indent}${Number(digits) + 1}${delim} `;
    const nextCursor = selectionStart + insertText.length;
    return {
      replaceStart: selectionStart,
      replaceEnd: selectionStart,
      insertText,
      cursorStart: nextCursor,
      cursorEnd: nextCursor,
    };
  }

  return null;
}

export interface FormatResult {
  result: string;
  cursorStart: number;
  cursorEnd: number;
}

const LEADING_TASK_PREFIX_RE = /^([ \t]*)(?:[-+*]|\d+[.)])[ \t]+\[[ xX]\][ \t]+/;
const LEADING_UNORDERED_PREFIX_RE = /^([ \t]*)[-+*][ \t]+/;

export function applyTaskListFormat(
  value: string,
  start: number,
  end: number,
  fallbackText: string,
): FormatResult {
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);

  if (selected.includes("\n")) {
    const rawLines = selected.split("\n");
    const nonEmptyLines = rawLines.filter((line) => line.trim().length > 0);
    const allTasks =
      nonEmptyLines.length > 0 && nonEmptyLines.every((line) => LEADING_TASK_PREFIX_RE.test(line));

    const transformed = rawLines
      .map((line) => {
        if (line.trim().length === 0) return line;
        if (allTasks) return line.replace(LEADING_TASK_PREFIX_RE, "$1");
        if (LEADING_TASK_PREFIX_RE.test(line)) return line;
        if (LEADING_UNORDERED_PREFIX_RE.test(line)) {
          return line.replace(LEADING_UNORDERED_PREFIX_RE, "$1- [ ] ");
        }
        const indent = line.match(/^[ \t]*/)?.[0] ?? "";
        return `${indent}- [ ] ${line.slice(indent.length)}`;
      })
      .join("\n");

    return {
      result: before + transformed + after,
      cursorStart: start,
      cursorEnd: start + transformed.length,
    };
  }

  if (start !== end) {
    const item = `- [ ] ${selected}`;
    return {
      result: before + item + after,
      cursorStart: start + 6,
      cursorEnd: start + 6 + selected.length,
    };
  }

  const lineStart = value.lastIndexOf("\n", start - 1) + 1;
  const nextNewline = value.indexOf("\n", start);
  const lineEnd = nextNewline === -1 ? value.length : nextNewline;
  const line = value.slice(lineStart, lineEnd);

  if (line.trim().length === 0) {
    const item = `- [ ] ${fallbackText}`;
    return {
      result: before + item + after,
      cursorStart: start + 6,
      cursorEnd: start + 6 + fallbackText.length,
    };
  }

  const existingTask = line.match(LEADING_TASK_PREFIX_RE);
  if (existingTask) {
    const removedLen = existingTask[0].length - existingTask[1].length;
    const nextLine = existingTask[1] + line.slice(existingTask[0].length);
    const cursor = Math.max(lineStart + existingTask[1].length, start - removedLen);
    return {
      result: value.slice(0, lineStart) + nextLine + value.slice(lineEnd),
      cursorStart: cursor,
      cursorEnd: cursor,
    };
  }

  const existingBullet = line.match(LEADING_UNORDERED_PREFIX_RE);
  if (existingBullet) {
    const replacement = `${existingBullet[1]}- [ ] `;
    const delta = replacement.length - existingBullet[0].length;
    const nextLine = replacement + line.slice(existingBullet[0].length);
    const cursor = Math.max(lineStart + replacement.length, start + delta);
    return {
      result: value.slice(0, lineStart) + nextLine + value.slice(lineEnd),
      cursorStart: cursor,
      cursorEnd: cursor,
    };
  }

  const indent = line.match(/^[ \t]*/)?.[0] ?? "";
  const insertAt = lineStart + indent.length;
  const nextLine = `${indent}- [ ] ${line.slice(indent.length)}`;
  const cursor = start >= insertAt ? start + 6 : start;
  return {
    result: value.slice(0, lineStart) + nextLine + value.slice(lineEnd),
    cursorStart: cursor,
    cursorEnd: cursor,
  };
}

export function handleListEnterKeyDown(
  event: {
    key: string;
    shiftKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    metaKey: boolean;
    nativeEvent?: { isComposing?: boolean; keyCode?: number };
    preventDefault: () => void;
  },
  textarea: HTMLTextAreaElement | null,
  onValueChange: (nextValue: string) => void,
): boolean {
  if (!textarea || textarea.disabled) return false;
  if (event.key !== "Enter") return false;
  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
  if (event.nativeEvent?.isComposing || event.nativeEvent?.keyCode === 229) return false;

  const plan = computeListContinuation(
    textarea.value,
    textarea.selectionStart,
    textarea.selectionEnd,
  );
  if (!plan) return false;

  event.preventDefault();
  const previousScrollTop = textarea.scrollTop;
  textarea.focus();
  textarea.setSelectionRange(plan.replaceStart, plan.replaceEnd);

  const inserted =
    typeof document !== "undefined" &&
    typeof document.execCommand === "function" &&
    document.execCommand("insertText", false, plan.insertText);

  const nextValue = inserted
    ? textarea.value
    : textarea.value.slice(0, plan.replaceStart) +
      plan.insertText +
      textarea.value.slice(plan.replaceEnd);

  onValueChange(nextValue);

  const restore = () => {
    textarea.setSelectionRange(plan.cursorStart, plan.cursorEnd);
    textarea.scrollTop = previousScrollTop;
  };
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(restore);
  } else {
    restore();
  }
  return true;
}
