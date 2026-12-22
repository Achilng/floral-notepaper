import { useTranslation } from "react-i18next";

interface FindBarProps {
  query: string;
  matchCount: number;
  currentIndex: number;
  replacement: string;
  onQueryChange: (value: string) => void;
  onReplacementChange: (value: string) => void;
  onFindPrev: () => void;
  onFindNext: () => void;
  onReplace: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

/**
 * 文本内查找 + 替换条。
 * 查找行：查询输入 + 匹配计数 + 上一个/下一个 + 关闭（Enter 下一个 / Shift+Enter 上一个 / Esc 关闭）。
 * 替换行：替换输入 + 替换（当前）+ 全部替换。
 */
export function FindBar({
  query,
  matchCount,
  currentIndex,
  replacement,
  onQueryChange,
  onReplacementChange,
  onFindPrev,
  onFindNext,
  onReplace,
  onReplaceAll,
  onClose,
}: FindBarProps) {
  const { t } = useTranslation();
  const hasMatches = matchCount > 0;

  return (
    <div className="px-3 py-1.5 shrink-0 border-b border-paper-deep/30 bg-paper/60 space-y-1.5">
      <div className="flex items-center gap-1">
        <input
          type="text"
          autoFocus
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              if (event.shiftKey) onFindPrev();
              else onFindNext();
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
          placeholder={t("find.placeholder", { defaultValue: "查找…" })}
          className="flex-1 min-w-0 h-8 px-2.5 text-[13px] font-body text-ink placeholder:text-ink-ghost/60 bg-cloud rounded-md border border-paper-deep/40 focus:border-bamboo/50 outline-none"
        />

        <span className="text-[11px] text-ink-ghost font-mono tabular-nums shrink-0 min-w-[48px] text-center">
          {!hasMatches
            ? t("find.noMatch", { defaultValue: "无匹配" })
            : currentIndex < 0
              ? String(matchCount)
              : `${currentIndex + 1}/${matchCount}`}
        </span>

        <button
          type="button"
          onClick={onFindPrev}
          disabled={!hasMatches}
          aria-label={t("find.prev", { defaultValue: "上一个" })}
          className="w-8 h-8 flex items-center justify-center rounded-md text-ink-soft hover:text-ink hover:bg-paper-warm disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m18 15-6-6-6 6" />
          </svg>
        </button>

        <button
          type="button"
          onClick={onFindNext}
          disabled={!hasMatches}
          aria-label={t("find.next", { defaultValue: "下一个" })}
          className="w-8 h-8 flex items-center justify-center rounded-md text-ink-soft hover:text-ink hover:bg-paper-warm disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label={t("find.close", { defaultValue: "关闭查找" })}
          className="w-8 h-8 flex items-center justify-center rounded-md text-ink-ghost hover:text-ink hover:bg-paper-warm transition-colors"
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          >
            <path d="M18 6L6 18M6 6l12 12" />
          </svg>
        </button>
      </div>

      <div className="flex items-center gap-1">
        <input
          type="text"
          value={replacement}
          onChange={(event) => onReplacementChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              onReplace();
            } else if (event.key === "Escape") {
              event.preventDefault();
              onClose();
            }
          }}
          placeholder={t("find.replacePlaceholder", { defaultValue: "替换为…" })}
          className="flex-1 min-w-0 h-8 px-2.5 text-[13px] font-body text-ink placeholder:text-ink-ghost/60 bg-cloud rounded-md border border-paper-deep/40 focus:border-bamboo/50 outline-none"
        />

        <button
          type="button"
          onClick={onReplace}
          disabled={!hasMatches || currentIndex < 0}
          className="h-8 px-3 rounded-md text-[12px] text-cloud bg-bamboo hover:bg-bamboo-light disabled:opacity-35 disabled:pointer-events-none transition-colors font-medium"
        >
          {t("find.replace", { defaultValue: "替换" })}
        </button>

        <button
          type="button"
          onClick={onReplaceAll}
          disabled={!hasMatches}
          className="h-8 px-3 rounded-md text-[12px] text-ink-soft bg-paper-warm hover:bg-paper-deep/50 disabled:opacity-35 disabled:pointer-events-none transition-colors font-medium"
        >
          {t("find.replaceAll", { defaultValue: "全部替换" })}
        </button>
      </div>
    </div>
  );
}
