import { InlineContext, type MarkdownConfig } from "@lezer/markdown";
import { eastAsianWidthType } from "get-east-asian-width";

/**
 * CJK 友好强调（粗体/斜体）——即时模式 lezer 侧（live-editor-v2 P3，上游 issue #376 同症）。
 *
 * CommonMark 的左右侧翼（flanking）规则把全角标点（「：」「，」「」」等）算作 punctuation：
 * 闭合 `**` 前面是全角标点、后面紧跟汉字时不算右侧翼 → `**限制：**硬链接` 无法闭合、不加粗。
 * 本扩展按 tats-u 的「CommonMark CJK-friendly Amendments」（remark-cjk-friendly 的规格，
 * 预览侧所用同一规格）把侧翼判定里的 punctuation 读作「非 CJK 标点」，并把 CJK 字符加进
 * 可接受的邻接上下文，使两侧解析一致。
 *
 * 替换机制：@lezer/markdown 的 configure 对与内置同名的 parseInline 条目做【原位替换】。
 * 替换件用公开 API（`InlineContext.emphasisAsterisk/emphasisUnderscore` 单例 + `addDelimiter`）
 * 追加分隔符——`resolveMarkers` 靠这两个单例的身份决定 `**` 变 StrongEmphasis，必须复用。
 * 替换思路参考 SoloMD（MIT，app/src/lib/cm-cjk-emphasis.ts）；字符分类按上述规格实现。
 *
 * 删除线（`~~删除：~~中文`）用同一套侧翼判定，见下方 `cjkFriendlyStrikethrough`；预览侧对应
 * remark-cjk-friendly-gfm-strikethrough。
 *
 * 与规格的已知偏差（同 SoloMD）：不追踪变体选择符序列（IVS / U+FE00–U+FE0F），只按基字符
 * 分类——仅影响紧邻变体字形两侧的强调判定，正文场景不可达。
 */

const ASTERISK = 42;
const UNDERSCORE = 95;
const TILDE = 126;

// CommonMark（以及 @lezer/markdown 内置的 Emphasis 解析器）把 Unicode P 类与 S 类都算 punctuation。
const PUNCT_RE = /[\p{S}\p{P}]/u;
const EMOJI_PRESENTATION_RE = /^\p{Emoji_Presentation}/u;
const HANGUL_RE = /^\p{sc=Hangul}/u;

/** 规格 2.1「CJK character」：East Asian Width 为 W/F/H 且非默认 emoji 表现，或 Hangul 音节。 */
function isCjk(cp: number): boolean {
  if (cp < 0x1100) return false;
  switch (eastAsianWidthType(cp)) {
    case "fullwidth":
    case "halfwidth":
      return true;
    case "wide":
      return !EMOJI_PRESENTATION_RE.test(String.fromCodePoint(cp));
    case "neutral":
      return HANGUL_RE.test(String.fromCodePoint(cp));
    default:
      return false;
  }
}

function isPunct(cp: number): boolean {
  return cp >= 0 && PUNCT_RE.test(String.fromCodePoint(cp));
}

/** 规格 2.1「non-CJK punctuation」——侧翼判定里的 punctuation 指这个类。 */
function isNonCjkPunct(cp: number): boolean {
  return isPunct(cp) && !isCjk(cp);
}

/** -1 表示 inline 区间边界（行首/行尾），规格当作空白。 */
function isSpace(cp: number): boolean {
  return cp < 0 || /\s/.test(String.fromCodePoint(cp));
}

/** 结束于 `pos` 的码点（回退跨代理对），供 emoji 等增补平面字符正确分类。 */
function codePointBefore(text: string, pos: number): number {
  if (pos <= 0) return -1;
  const unit = text.charCodeAt(pos - 1);
  if (unit >= 0xdc00 && unit <= 0xdfff && pos >= 2) {
    const high = text.charCodeAt(pos - 2);
    if (high >= 0xd800 && high <= 0xdbff) return (high - 0xd800) * 0x400 + unit - 0xdc00 + 0x10000;
  }
  return unit;
}

function codePointFrom(text: string, pos: number): number {
  if (pos >= text.length) return -1;
  return text.codePointAt(pos) ?? -1;
}

/** CJK 友好的侧翼判定（`*`/`_` 与 `~~` 共用）：判定里的 punctuation 一律读作「非 CJK 标点」，
 *  并把 CJK 字符加进 2b 子句的可接受邻接上下文（规格 §6.2）。 */
function flanking(lastCp: number, nextCp: number): { left: boolean; right: boolean } {
  const lastSpace = isSpace(lastCp);
  const nextSpace = isSpace(nextCp);
  const lastNonCjkPunct = isNonCjkPunct(lastCp);
  const nextNonCjkPunct = isNonCjkPunct(nextCp);
  return {
    left: !nextSpace && (!nextNonCjkPunct || lastSpace || lastNonCjkPunct || isCjk(lastCp)),
    right: !lastSpace && (!lastNonCjkPunct || nextSpace || nextNonCjkPunct || isCjk(nextCp)),
  };
}

export const cjkFriendlyEmphasis: MarkdownConfig = {
  parseInline: [
    {
      // 与内置同名 → configure 原位替换内置 Emphasis 解析器（而不是叠加在后面）。
      name: "Emphasis",
      parse(cx, next, start) {
        if (next !== UNDERSCORE && next !== ASTERISK) return -1;
        let pos = start + 1;
        while (cx.char(pos) === next) pos++;
        const lastCp = codePointBefore(cx.text, start - cx.offset);
        const nextCp = codePointFrom(cx.text, pos - cx.offset);
        const { left, right } = flanking(lastCp, nextCp);
        // 紧挨 `~` 的一侧照预览（micromark）处理：GFM 删除线把 `~` 注册成 attention marker，
        // 紧邻它的那一侧直接可开/可闭——否则 `a**~~b~~**c` 预览加粗、即时不加粗。
        const leftFlanking = left || nextCp === TILDE;
        const rightFlanking = right || lastCp === TILDE;
        // `_` 仍拒绝词内强调（该分支用全量 punctuation，规格如此）；`*` 无此限制。
        const canOpen = leftFlanking && (next === ASTERISK || !rightFlanking || isPunct(lastCp));
        const canClose = rightFlanking && (next === ASTERISK || !leftFlanking || isPunct(nextCp));
        return cx.addDelimiter(
          next === UNDERSCORE ? InlineContext.emphasisUnderscore : InlineContext.emphasisAsterisk,
          start,
          pos,
          canOpen,
          canClose,
        );
      },
    },
  ],
};

// 与 @lezer/markdown 内置 GFM 删除线同形的分隔符类型（内置那个对象没有导出）。resolveMarkers
// 按类型对象的身份配对开/闭分隔符、按 resolve/mark 的名字建节点，所以用自己的对象也得到同样的
// Strikethrough / StrikethroughMark 节点，高亮和 livePreview 的装饰都照常生效。
const StrikethroughDelim = { resolve: "Strikethrough", mark: "StrikethroughMark" };

/** CJK 友好删除线（`~~删除：~~中文`），与强调同一规格。与内置同名 → 原位替换 GFM 的
 *  Strikethrough 解析器；仍然只认恰好两个 `~`，和内置一致。 */
export const cjkFriendlyStrikethrough: MarkdownConfig = {
  parseInline: [
    {
      name: "Strikethrough",
      parse(cx, next, pos) {
        if (next !== TILDE || cx.char(pos + 1) !== TILDE || cx.char(pos + 2) === TILDE) return -1;
        const { left, right } = flanking(
          codePointBefore(cx.text, pos - cx.offset),
          codePointFrom(cx.text, pos + 2 - cx.offset),
        );
        return cx.addDelimiter(StrikethroughDelim, pos, pos + 2, left, right);
      },
      after: "Emphasis",
    },
  ],
};
