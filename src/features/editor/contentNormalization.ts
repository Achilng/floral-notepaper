export interface ContentSaveOptions {
  trimTrailingWhitespace: boolean;
  insertFinalNewline: boolean;
}

export interface NormalizedContent {
  content: string;
  selectionStart: number;
  selectionEnd: number;
  changed: boolean;
}

interface NormalizedContentWithMap {
  content: string;
  map: number[];
}

// 行尾空格 / 末尾换行在保存瞬间统一处理；映射表用于把光标位置从旧文本
// 换算到规范化后的文本，避免保存后光标跳到末尾。
function normalizeWithOffsetMap(
  content: string,
  options: ContentSaveOptions,
): NormalizedContentWithMap {
  let removed: Uint8Array | null = null;

  if (options.trimTrailingWhitespace) {
    removed = new Uint8Array(content.length);
    const trailingWhitespace = /[ \t]+(?=\r\n|\r|\n|$)/g;
    let match: RegExpExecArray | null;
    while ((match = trailingWhitespace.exec(content)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      for (let index = start; index < end; index += 1) {
        removed[index] = 1;
      }
    }
  }

  let normalized = "";
  const map = Array.from({ length: content.length + 1 }, () => 0);
  let newOffset = 0;

  for (let index = 0; index < content.length; index += 1) {
    map[index] = newOffset;
    if (!removed || removed[index] === 0) {
      normalized += content[index];
      newOffset += 1;
    }
  }
  map[content.length] = newOffset;

  if (options.insertFinalNewline && normalized.length > 0 && !normalized.endsWith("\n")) {
    normalized += "\n";
  }

  return { content: normalized, map };
}

function clampOffset(offset: number, length: number): number {
  if (!Number.isFinite(offset)) return 0;
  return Math.min(length, Math.max(0, Math.floor(offset)));
}

export function normalizeContentForSave(content: string, options: ContentSaveOptions): string {
  return normalizeWithOffsetMap(content, options).content;
}

export function normalizeContentForSaveWithSelection(
  content: string,
  selectionStart: number,
  selectionEnd: number,
  options: ContentSaveOptions,
): NormalizedContent {
  const { content: normalized, map } = normalizeWithOffsetMap(content, options);
  const start = map[clampOffset(selectionStart, content.length)];
  const end = map[clampOffset(selectionEnd, content.length)];

  return {
    content: normalized,
    selectionStart: Math.min(start, end),
    selectionEnd: Math.max(start, end),
    changed: normalized !== content,
  };
}
