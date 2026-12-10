//! 笔记全文检索：匹配标题、分类与完整正文（不区分大小写）。
//! 多个关键词用空格分隔，需全部命中；结果附带命中位置附近的正文片段。

use crate::services::notes::{default_store, AppError};
use serde::Serialize;

const SNIPPET_BEFORE: usize = 24;
const SNIPPET_AFTER: usize = 72;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    pub id: String,
    /// 正文中命中处附近的片段；仅标题/分类命中时为正文开头
    pub snippet: String,
    /// 标题命中的笔记排在前面
    pub title_match: bool,
}

fn keywords(query: &str) -> Vec<String> {
    query
        .split_whitespace()
        .map(|k| k.to_lowercase())
        .filter(|k| !k.is_empty())
        .collect()
}

/// 在 `content` 中找到第一个关键词的位置，截取前后片段（按字符计，避免截断多字节字符）
fn snippet_around(content: &str, terms: &[String]) -> String {
    let flat: String = content.split_whitespace().collect::<Vec<_>>().join(" ");
    let chars: Vec<char> = flat.chars().collect();
    let lower: Vec<char> = flat.to_lowercase().chars().collect();
    // to_lowercase 可能改变字符数（极少见），此时退化为从头截取
    let hit = if lower.len() == chars.len() {
        terms
            .iter()
            .filter_map(|term| {
                let needle: Vec<char> = term.chars().collect();
                lower
                    .windows(needle.len().max(1))
                    .position(|w| w == needle.as_slice())
            })
            .min()
    } else {
        None
    };
    let start = hit.map(|h| h.saturating_sub(SNIPPET_BEFORE)).unwrap_or(0);
    let end = (hit.unwrap_or(0) + SNIPPET_AFTER).min(chars.len());
    let mut out: String = chars[start..end].iter().collect();
    if start > 0 {
        out.insert(0, '…');
    }
    if end < chars.len() {
        out.push('…');
    }
    out
}

#[tauri::command]
pub fn notes_search(query: String) -> Result<Vec<SearchHit>, AppError> {
    let terms = keywords(&query);
    if terms.is_empty() {
        return Ok(Vec::new());
    }
    let store = default_store()?;
    let mut hits = Vec::new();
    for meta in store.list_notes()? {
        let content = store
            .read_note(&meta.id)
            .map(|n| n.content)
            .unwrap_or_default();
        let title_lower = meta.title.to_lowercase();
        let haystack = format!(
            "{}\n{}\n{}",
            title_lower,
            meta.category.to_lowercase(),
            content.to_lowercase()
        );
        if !terms.iter().all(|term| haystack.contains(term.as_str())) {
            continue;
        }
        hits.push(SearchHit {
            snippet: snippet_around(&content, &terms),
            title_match: terms.iter().any(|term| title_lower.contains(term.as_str())),
            id: meta.id,
        });
    }
    // 稳定排序：标题命中优先，其余保持原有（按更新时间）的顺序
    hits.sort_by_key(|hit| !hit.title_match);
    Ok(hits)
}

#[cfg(test)]
mod tests {
    use super::{keywords, snippet_around};

    #[test]
    fn splits_keywords() {
        assert_eq!(keywords("  SSH  端口 "), vec!["ssh", "端口"]);
    }

    #[test]
    fn snippet_centers_on_match() {
        let content = format!("{}目标词{}", "前".repeat(50), "后".repeat(100));
        let s = snippet_around(&content, &["目标词".to_string()]);
        assert!(s.starts_with('…'));
        assert!(s.contains("目标词"));
        assert!(s.ends_with('…'));
    }

    #[test]
    fn snippet_without_match_starts_at_beginning() {
        let s = snippet_around("短正文", &["标题词".to_string()]);
        assert_eq!(s, "短正文");
    }
}
