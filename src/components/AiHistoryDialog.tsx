import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { MarkdownPreviewLazy as MarkdownPreview } from "../features/markdown/MarkdownPreviewLazy";
import {
  deleteSnapshot,
  listSnapshots,
  markSnapshotsViewed,
  type AiSnapshot,
} from "../features/ai/snapshots";
import { countNoteChars, formatShortDate, formatTime } from "../features/notes/noteUtils";
import { SlidingButtonGroup } from "./SlidingButtonGroup";

export interface PreviewOptions {
  fontSize?: number;
  renderHtml?: boolean;
  imageBaseDir?: string;
}

interface AiHistoryDialogProps {
  open: boolean;
  noteId: string | null;
  onClose: () => void;
  getContent: () => string;
  getTitle: () => string | null;
  /** 用选中版本替换当前标题与正文；调用方负责先把当前内容存入历史 */
  onRestore: (snapshot: AiSnapshot) => void;
  /** 历史条目增删后通知外部刷新计数 */
  onChanged: () => void;
  previewOptions?: PreviewOptions;
}

type Side = "snapshot" | "current";
type Mode = "rendered" | "source";

export function AiHistoryDialog({
  open,
  noteId,
  onClose,
  getContent,
  getTitle,
  onRestore,
  onChanged,
  previewOptions,
}: AiHistoryDialogProps) {
  const { t } = useTranslation();
  const [items, setItems] = useState<AiSnapshot[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [side, setSide] = useState<Side>("snapshot");
  const [mode, setMode] = useState<Mode>("rendered");
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!open) return;
    markSnapshotsViewed(noteId);
    const list = listSnapshots(noteId);
    setItems(list);
    setActiveId(list[0]?.id ?? null);
    setSide("snapshot");
    setConfirming(false);
  }, [open, noteId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      if (confirming) setConfirming(false);
      else onClose();
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [open, confirming, onClose]);

  const active = useMemo(
    () => items.find((item) => item.id === activeId) ?? null,
    [items, activeId],
  );

  if (!open) return null;

  const currentContent = getContent();
  const currentTitle = getTitle();
  const shownContent = side === "snapshot" ? (active?.content ?? "") : currentContent;
  const shownTitle = side === "snapshot" ? active?.title : (currentTitle ?? undefined);
  const sameAsCurrent =
    active !== null &&
    active.content === currentContent &&
    (active.title === undefined || active.title === currentTitle);

  const reasonLabel = (reason: AiSnapshot["reason"]) =>
    reason === "beforeRestore"
      ? t("ai.history.beforeRestore", { defaultValue: "恢复前自动保存" })
      : t("ai.history.beforeAi", { defaultValue: "AI 优化前" });

  const handleDelete = (snapshotId: string | undefined = active?.id) => {
    if (!noteId || !snapshotId) return;
    const index = items.findIndex((item) => item.id === snapshotId);
    deleteSnapshot(noteId, snapshotId);
    const list = listSnapshots(noteId);
    setItems(list);
    // 删的是当前选中项时，选中原位置的下一条；否则保持选中不变
    if (snapshotId === activeId) {
      setActiveId(list[Math.min(index, list.length - 1)]?.id ?? null);
    }
    setConfirming(false);
    onChanged();
    if (list.length === 0) onClose();
  };

  const handleRestore = () => {
    if (!active) return;
    onRestore(active);
    onClose();
  };

  const charDelta = active ? countNoteChars(active.content) - countNoteChars(currentContent) : 0;

  return createPortal(
    <div
      className="fixed inset-0 z-[9990] flex items-center justify-center bg-black/20 backdrop-blur-[1px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-[860px] max-w-[calc(100vw-32px)] h-[600px] max-h-[calc(100vh-48px)] flex flex-col bg-cloud border border-paper-deep/50 rounded-xl shadow-xl animate-menu-enter font-body overflow-hidden">
        <div className="flex items-center justify-between px-4 h-11 border-b border-paper-deep/25 shrink-0">
          <h2 className="text-[13px] font-display font-medium text-ink-soft">
            {t("ai.history.title", { defaultValue: "AI 优化历史" })}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 flex items-center justify-center rounded-lg text-ink-ghost hover:text-ink-soft hover:bg-paper-warm transition-colors cursor-pointer"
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

        <div className="flex-1 min-h-0 flex">
          {/* 版本列表 */}
          <div className="w-[220px] shrink-0 border-r border-paper-deep/25 overflow-y-auto py-2">
            {items.map((item) => {
              const selected = item.id === activeId;
              const select = () => {
                setActiveId(item.id);
                setSide("snapshot");
                setConfirming(false);
              };
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onClick={select}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      select();
                    }
                  }}
                  className={`group relative text-left px-3 py-2 mx-1 rounded-lg transition-colors cursor-pointer outline-none ${
                    selected ? "bg-bamboo-mist/70" : "hover:bg-paper-warm/70"
                  }`}
                  style={{ width: "calc(100% - 8px)" }}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className={`text-[12px] font-medium ${selected ? "text-bamboo" : "text-ink-soft"}`}
                    >
                      {reasonLabel(item.reason)}
                    </span>
                    <span className="text-[10px] text-ink-ghost font-mono tabular-nums shrink-0">
                      {item.createdAt
                        ? `${formatShortDate(new Date(item.createdAt).toISOString())} ${formatTime(new Date(item.createdAt).toISOString())}`
                        : "--"}
                    </span>
                  </div>
                  <div className="text-[11px] text-ink-faint truncate mt-0.5 pr-6">
                    {item.title || t("common.untitledNote", { defaultValue: "无标题笔记" })}
                  </div>
                  <div className="text-[10px] text-ink-ghost/80 font-mono tabular-nums mt-0.5">
                    {t("common.wordCount", {
                      count: countNoteChars(item.content),
                      defaultValue: "{{count}} 字",
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      handleDelete(item.id);
                    }}
                    title={t("ai.history.delete", { defaultValue: "删除此记录" })}
                    aria-label={t("ai.history.delete", { defaultValue: "删除此记录" })}
                    className={`absolute right-2 bottom-2 w-6 h-6 flex items-center justify-center rounded-md text-ink-ghost hover:text-red-400 hover:bg-danger-bg transition-all cursor-pointer ${
                      selected
                        ? "opacity-100"
                        : "opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                    }`}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <polyline points="3,6 5,6 21,6" />
                      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>

          {/* 预览 */}
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-paper-deep/20 shrink-0">
              <SlidingButtonGroup<Side>
                options={[
                  {
                    value: "snapshot",
                    label: t("ai.history.thisVersion", { defaultValue: "此版本" }),
                  },
                  {
                    value: "current",
                    label: t("ai.history.currentVersion", { defaultValue: "当前版本" }),
                  },
                ]}
                value={side}
                onChange={setSide}
                className="shrink-0"
                buttonClassName="px-3 py-1 whitespace-nowrap"
              />
              <SlidingButtonGroup<Mode>
                options={[
                  { value: "rendered", label: t("ai.history.rendered", { defaultValue: "渲染" }) },
                  { value: "source", label: t("ai.history.source", { defaultValue: "源码" }) },
                ]}
                value={mode}
                onChange={setMode}
                className="shrink-0"
                buttonClassName="px-3 py-1 whitespace-nowrap"
              />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4">
              {shownTitle !== undefined && (
                <div className="text-[18px] font-display font-bold text-ink mb-3">
                  {shownTitle || t("common.untitledNote", { defaultValue: "无标题笔记" })}
                </div>
              )}
              {mode === "rendered" ? (
                <MarkdownPreview
                  content={shownContent}
                  fontSize={previewOptions?.fontSize ?? 14}
                  renderHtml={previewOptions?.renderHtml ?? false}
                  imageBaseDir={previewOptions?.imageBaseDir}
                />
              ) : (
                <pre className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed font-mono text-ink-soft">
                  {shownContent}
                </pre>
              )}
            </div>

            <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-paper-deep/25 shrink-0">
              {confirming ? (
                <>
                  <span className="text-[11.5px] text-ink-soft leading-snug">
                    {t("ai.history.confirmText", {
                      defaultValue:
                        "将用此版本替换当前的标题和正文。当前内容会先自动存入历史，之后仍可找回。",
                    })}
                  </span>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirming(false)}
                      className="px-3 h-8 rounded-lg text-[11px] text-ink-faint hover:text-ink-soft hover:bg-paper-warm transition-colors cursor-pointer"
                    >
                      {t("common.cancel", { defaultValue: "取消" })}
                    </button>
                    <button
                      type="button"
                      onClick={handleRestore}
                      className="px-4 h-8 rounded-lg text-[11px] text-cloud bg-bamboo hover:bg-bamboo-light transition-colors cursor-pointer"
                    >
                      {t("ai.history.confirmRestore", { defaultValue: "确认恢复" })}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => handleDelete()}
                      disabled={!active}
                      className="text-[11px] text-ink-ghost hover:text-red-400 transition-colors cursor-pointer disabled:opacity-30"
                    >
                      {t("ai.history.delete", { defaultValue: "删除此记录" })}
                    </button>
                    {active && !sameAsCurrent && (
                      <span className="text-[10.5px] text-ink-ghost truncate">
                        {t("ai.history.delta", {
                          delta: charDelta > 0 ? `+${charDelta}` : String(charDelta),
                          defaultValue: "与当前相比 {{delta}} 字",
                        })}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirming(true)}
                    disabled={!active || sameAsCurrent}
                    title={
                      sameAsCurrent
                        ? t("ai.history.same", { defaultValue: "此版本与当前内容相同" })
                        : undefined
                    }
                    className="px-4 h-8 shrink-0 rounded-lg text-[11px] text-bamboo border border-bamboo/40 hover:bg-bamboo-mist/60 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {sameAsCurrent
                      ? t("ai.history.same", { defaultValue: "此版本与当前内容相同" })
                      : t("ai.history.restore", { defaultValue: "恢复此版本…" })}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
