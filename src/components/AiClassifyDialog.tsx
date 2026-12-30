import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { classifyNotes, type ClassifySuggestion } from "../features/ai/api";
import { createCategory, getErrorMessage, moveNoteCategory } from "../features/notes/api";
import { showToast } from "./Toast";

const UNDO_KEY = "floral-notepaper.ai-classify-undo.v1";

interface UndoRecord {
  createdAt: number;
  moves: { noteId: string; title: string; from: string }[];
}

function readUndo(): UndoRecord | null {
  try {
    const raw = localStorage.getItem(UNDO_KEY);
    return raw ? (JSON.parse(raw) as UndoRecord) : null;
  } catch {
    return null;
  }
}

interface AiClassifyDialogProps {
  open: boolean;
  onClose: () => void;
  /** 应用 / 撤销后刷新笔记与分类列表 */
  onApplied: () => Promise<void>;
  onOpenAiSettings: () => void;
}

type Phase = "idle" | "running" | "review" | "applying";

export function AiClassifyDialog({
  open,
  onClose,
  onApplied,
  onOpenAiSettings,
}: AiClassifyDialogProps) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<Phase>("idle");
  const [onlyUncategorized, setOnlyUncategorized] = useState(true);
  const [suggestions, setSuggestions] = useState<ClassifySuggestion[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<UndoRecord | null>(null);

  useEffect(() => {
    if (!open) return;
    setPhase("idle");
    setSuggestions([]);
    setSelected(new Set());
    setUndo(readUndo());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && phase !== "applying") onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, onClose, phase]);

  // 按目标分类分组展示
  const groups = useMemo(() => {
    const map = new Map<string, ClassifySuggestion[]>();
    for (const s of suggestions) {
      const list = map.get(s.to) ?? [];
      list.push(s);
      map.set(s.to, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [suggestions]);

  if (!open) return null;

  const handleRun = async () => {
    setPhase("running");
    try {
      const result = await classifyNotes(onlyUncategorized);
      if (result.length === 0) {
        showToast(
          onlyUncategorized
            ? t("ai.classify.nothingUncategorized", {
                defaultValue: "没有需要整理的未分类笔记，或 AI 认为现有分类已经合适",
              })
            : t("ai.classify.nothing", { defaultValue: "AI 认为现有分类已经合适，无需调整" }),
          "info",
        );
        setPhase("idle");
        return;
      }
      setSuggestions(result);
      setSelected(new Set(result.map((s) => s.noteId)));
      setPhase("review");
    } catch (error) {
      const message = getErrorMessage(error);
      showToast(message);
      setPhase("idle");
      if (message.includes("API Key")) {
        onClose();
        onOpenAiSettings();
      }
    }
  };

  const handleApply = async () => {
    const chosen = suggestions.filter((s) => selected.has(s.noteId));
    if (chosen.length === 0) return;
    setPhase("applying");
    const created = new Set<string>();
    const moves: UndoRecord["moves"] = [];
    let failed = 0;
    for (const s of chosen) {
      try {
        if (s.isNewCategory && !created.has(s.to)) {
          try {
            await createCategory(s.to);
          } catch {
            // 分类已存在（例如同批次已创建）时忽略
          }
          created.add(s.to);
        }
        await moveNoteCategory(s.noteId, s.to);
        moves.push({ noteId: s.noteId, title: s.title, from: s.from });
      } catch {
        failed += 1;
      }
    }
    if (moves.length > 0) {
      const record: UndoRecord = { createdAt: Date.now(), moves };
      localStorage.setItem(UNDO_KEY, JSON.stringify(record));
    }
    await onApplied();
    showToast(
      failed > 0
        ? t("ai.classify.appliedPartial", {
            ok: moves.length,
            failed,
            defaultValue: "已整理 {{ok}} 篇笔记，{{failed}} 篇移动失败",
          })
        : t("ai.classify.applied", {
            count: moves.length,
            defaultValue: "已整理 {{count}} 篇笔记，可在「AI 整理分类」中撤销",
          }),
      failed > 0 ? "warning" : "info",
    );
    onClose();
  };

  const handleUndo = async () => {
    if (!undo) return;
    setPhase("applying");
    let failed = 0;
    for (const move of undo.moves) {
      try {
        await moveNoteCategory(move.noteId, move.from);
      } catch {
        failed += 1;
      }
    }
    localStorage.removeItem(UNDO_KEY);
    setUndo(null);
    await onApplied();
    showToast(
      failed > 0
        ? t("ai.classify.undoPartial", {
            failed,
            defaultValue: "已撤销上次整理，{{failed}} 篇笔记未能移回（可能已被删除）",
          })
        : t("ai.classify.undone", {
            defaultValue: "已撤销上次整理（新建的空分类保留，可手动删除）",
          }),
      failed > 0 ? "warning" : "info",
    );
    setPhase("idle");
  };

  const toggle = (noteId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      return next;
    });
  };

  const uncategorized = t("ai.classify.uncategorized", { defaultValue: "未分类" });
  const busy = phase === "running" || phase === "applying";

  return createPortal(
    <div
      className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/20 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="w-[460px] max-w-[calc(100vw-32px)] max-h-[calc(100vh-64px)] flex flex-col bg-cloud border border-paper-deep/50 rounded-xl shadow-xl animate-menu-enter font-body">
        <div className="flex items-center justify-between px-4 h-11 border-b border-paper-deep/25 shrink-0">
          <h2 className="text-[13px] font-display font-medium text-ink-soft">
            {t("ai.classify.title", { defaultValue: "AI 整理分类" })}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-ink-ghost hover:text-ink-soft hover:bg-paper-warm transition-colors cursor-pointer disabled:opacity-30"
            aria-label={t("common.close", { defaultValue: "关闭" })}
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="round"
            >
              <path d="M2 2l8 8M10 2l-8 8" />
            </svg>
          </button>
        </div>

        {phase === "review" ? (
          <>
            <div className="px-4 pt-3 pb-1 text-[11.5px] text-ink-faint shrink-0">
              {t("ai.classify.reviewHint", {
                count: suggestions.length,
                defaultValue: "AI 建议调整 {{count}} 篇笔记的分类，取消勾选可跳过：",
              })}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto px-4 py-2 space-y-3">
              {groups.map(([category, items]) => (
                <div key={category}>
                  <div className="flex items-center gap-1.5 text-[12px] font-medium text-ink-soft mb-1">
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    </svg>
                    {category}
                    {items[0]?.isNewCategory && (
                      <span className="px-1.5 py-px rounded-full text-[9.5px] text-bamboo bg-bamboo-mist/70">
                        {t("ai.classify.newCategory", { defaultValue: "新建" })}
                      </span>
                    )}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((s) => (
                      <label
                        key={s.noteId}
                        className="flex items-center gap-2 px-2 py-1 rounded-md hover:bg-paper-warm/60 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selected.has(s.noteId)}
                          onChange={() => toggle(s.noteId)}
                          className="accent-[var(--color-bamboo)] w-3.5 h-3.5 shrink-0 cursor-pointer"
                        />
                        <span className="text-[12px] text-ink-soft truncate flex-1 min-w-0">
                          {s.title || t("common.untitledNote", { defaultValue: "无标题笔记" })}
                        </span>
                        <span className="text-[10.5px] text-ink-ghost shrink-0 whitespace-nowrap">
                          {(s.from || uncategorized) + " →"}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-paper-deep/25 shrink-0">
              <button
                type="button"
                onClick={() =>
                  setSelected((prev) =>
                    prev.size === suggestions.length
                      ? new Set()
                      : new Set(suggestions.map((s) => s.noteId)),
                  )
                }
                className="text-[11px] text-ink-faint hover:text-bamboo cursor-pointer"
              >
                {selected.size === suggestions.length
                  ? t("ai.classify.selectNone", { defaultValue: "全不选" })
                  : t("ai.classify.selectAll", { defaultValue: "全选" })}
              </button>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setPhase("idle")}
                  className="px-3 h-8 rounded-lg text-[11px] text-ink-faint hover:text-ink-soft hover:bg-paper-warm transition-colors cursor-pointer"
                >
                  {t("ai.classify.back", { defaultValue: "返回" })}
                </button>
                <button
                  type="button"
                  onClick={() => void handleApply()}
                  disabled={selected.size === 0}
                  className="px-4 h-8 rounded-lg text-[11px] text-cloud bg-bamboo hover:bg-bamboo-light transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {t("ai.classify.apply", {
                    count: selected.size,
                    defaultValue: "应用 {{count}} 项",
                  })}
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="px-4 py-4 space-y-4">
            <p className="text-[12px] text-ink-faint leading-relaxed">
              {t("ai.classify.intro", {
                defaultValue:
                  "AI 会阅读每篇笔记的标题和开头内容，优先归入现有分类，必要时建议新建分类。应用前你可以逐条确认。",
              })}
            </p>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-[12px] text-ink-soft cursor-pointer">
                <input
                  type="radio"
                  name="classify-scope"
                  checked={onlyUncategorized}
                  onChange={() => setOnlyUncategorized(true)}
                  className="accent-[var(--color-bamboo)] cursor-pointer"
                />
                {t("ai.classify.scopeUncategorized", { defaultValue: "只整理未分类的笔记" })}
              </label>
              <label className="flex items-center gap-2 text-[12px] text-ink-soft cursor-pointer">
                <input
                  type="radio"
                  name="classify-scope"
                  checked={!onlyUncategorized}
                  onChange={() => setOnlyUncategorized(false)}
                  className="accent-[var(--color-bamboo)] cursor-pointer"
                />
                {t("ai.classify.scopeAll", {
                  defaultValue: "重新整理全部笔记（可能调整已分类的笔记）",
                })}
              </label>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1">
              {undo ? (
                <button
                  type="button"
                  onClick={() => void handleUndo()}
                  disabled={busy}
                  className="text-[11px] text-amber-600/80 hover:text-amber-600 cursor-pointer disabled:opacity-40"
                  title={t("ai.classify.undoTitle", {
                    count: undo.moves.length,
                    defaultValue: "把上次整理移动的 {{count}} 篇笔记移回原分类",
                  })}
                >
                  {t("ai.classify.undo", {
                    count: undo.moves.length,
                    defaultValue: "撤销上次整理（{{count}} 篇）",
                  })}
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => void handleRun()}
                disabled={busy}
                className="px-4 h-8 rounded-lg text-[11px] text-cloud bg-bamboo hover:bg-bamboo-light transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait flex items-center gap-1.5"
              >
                {phase === "running" && (
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    className="animate-spin"
                    aria-hidden="true"
                  >
                    <circle
                      cx="12"
                      cy="12"
                      r="9"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeDasharray="42 100"
                      strokeLinecap="round"
                    />
                  </svg>
                )}
                {phase === "running"
                  ? t("ai.classify.running", { defaultValue: "AI 分析中…" })
                  : phase === "applying"
                    ? t("ai.classify.applying", { defaultValue: "处理中…" })
                    : t("ai.classify.start", { defaultValue: "开始整理" })}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
