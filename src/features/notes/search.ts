import { invoke } from "@tauri-apps/api/core";

export interface SearchHit {
  id: string;
  snippet: string;
  titleMatch: boolean;
}

/** 全文检索：匹配标题、分类与完整正文；空格分隔的多个关键词需全部命中 */
export function searchNotes(query: string): Promise<SearchHit[]> {
  return invoke("notes_search", { query });
}

export function searchTerms(query: string): string[] {
  return query
    .split(/\s+/)
    .map((term) => term.trim())
    .filter(Boolean);
}

export interface HighlightPart {
  text: string;
  match: boolean;
}

/** 把文本按关键词切分，用于高亮显示（不区分大小写） */
export function splitHighlight(text: string, terms: string[]): HighlightPart[] {
  if (terms.length === 0 || !text) return [{ text, match: false }];
  const escaped = terms.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(`(${escaped.join("|")})`, "gi");
  return text
    .split(pattern)
    .filter((part) => part !== "")
    .map((part) => ({
      text: part,
      match: terms.some((term) => term.toLowerCase() === part.toLowerCase()),
    }));
}
