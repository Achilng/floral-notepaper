import { useCallback, useEffect, useMemo, useState } from "react";
import type { RefObject } from "react";

export interface TextMatch {
  start: number;
  end: number;
}

/**
 * 在文本里查找所有匹配（大小写不敏感，支持重叠匹配）。
 * 纯函数，独立导出便于单测。
 */
export function findMatches(content: string, query: string): TextMatch[] {
  const needle = query.trim();
  if (!needle) return [];
  const haystack = content.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const matches: TextMatch[] = [];
  let index = haystack.indexOf(lowerNeedle);
  while (index !== -1) {
    matches.push({ start: index, end: index + lowerNeedle.length });
    // index + 1 而非 + length，让「aa」在「aaa」里能匹配到重叠的两个位置
    index = haystack.indexOf(lowerNeedle, index + 1);
  }
  return matches;
}

/** 转义正则特殊字符，供 replaceAllMatches 安全使用。 */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 替换单个匹配（精确 slice 拼接，保留原文其余部分）。 */
export function replaceMatch(content: string, match: TextMatch, replacement: string): string {
  return content.slice(0, match.start) + replacement + content.slice(match.end);
}

/**
 * 替换所有匹配（大小写不敏感）。
 * 用正则 gi 替换，需转义查询词里的正则特殊字符 + 替换文本里的 $。
 */
export function replaceAllMatches(content: string, query: string, replacement: string): string {
  const needle = query.trim();
  if (!needle) return content;
  const pattern = new RegExp(escapeRegExp(needle), "gi");
  const safeReplacement = replacement.replace(/\$/g, "$$$$");
  return content.replace(pattern, safeReplacement);
}

export interface UseTextSearchResult {
  isOpen: boolean;
  query: string;
  matches: TextMatch[];
  currentIndex: number;
  matchCount: number;
  open: () => void;
  close: () => void;
  toggle: () => void;
  setQuery: (value: string) => void;
  findNext: () => void;
  findPrev: () => void;
}

/**
 * 文本内查找（针对原生 textarea）：计算匹配、循环跳转、选中并滚动。
 * textarea 是纯文本，只能「选中当前匹配 + 自动滚动」，无法同时高亮所有匹配。
 */
export function useTextSearch(
  content: string,
  textareaRef: RefObject<HTMLTextAreaElement | null>,
): UseTextSearchResult {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  // -1 = 尚未选中任何匹配。移动端软键盘跟着焦点走：输入查询词时若抢焦点到正文，
  // 会打断查找输入框的输入，导致输入混乱。所以只在点「上/下一个」时才聚焦正文选中。
  const [currentIndex, setCurrentIndex] = useState(-1);

  const matches = useMemo(() => findMatches(content, query), [content, query]);

  // 查询词或正文变化时，重置为「未选中」——只更新计数，不聚焦正文。
  useEffect(() => {
    setCurrentIndex(-1);
  }, [content, query]);

  const selectAt = useCallback(
    (index: number) => {
      const textarea = textareaRef.current;
      const match = matches[index];
      if (textarea && match) {
        textarea.focus();
        textarea.setSelectionRange(match.start, match.end);
      }
    },
    [matches, textareaRef],
  );

  const open = useCallback(() => {
    setIsOpen(true);
    // 若编辑器里有选中文本，打开时预填为查询词。
    const textarea = textareaRef.current;
    if (textarea && textarea.selectionStart !== textarea.selectionEnd) {
      setQuery(content.slice(textarea.selectionStart, textarea.selectionEnd));
    }
  }, [content, textareaRef]);

  const close = useCallback(() => {
    setIsOpen(false);
    setQuery("");
    setCurrentIndex(-1);
  }, []);

  const toggle = useCallback(() => {
    if (isOpen) {
      close();
    } else {
      open();
    }
  }, [isOpen, open, close]);

  const findNext = useCallback(() => {
    if (matches.length === 0) return;
    const next = currentIndex < 0 ? 0 : (currentIndex + 1) % matches.length;
    setCurrentIndex(next);
    selectAt(next);
  }, [currentIndex, matches.length, selectAt]);

  const findPrev = useCallback(() => {
    if (matches.length === 0) return;
    const prev =
      currentIndex < 0 ? matches.length - 1 : (currentIndex - 1 + matches.length) % matches.length;
    setCurrentIndex(prev);
    selectAt(prev);
  }, [currentIndex, matches.length, selectAt]);

  return {
    isOpen,
    query,
    matches,
    currentIndex,
    matchCount: matches.length,
    open,
    close,
    toggle,
    setQuery,
    findNext,
    findPrev,
  };
}
