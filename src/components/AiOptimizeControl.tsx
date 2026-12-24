import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  AI_SETTINGS_CHANGED_EVENT,
  getAiSettings,
  optimizeNote,
  saveAiSettings,
  type AiSettings,
} from "../features/ai/api";
import {
  addSnapshot,
  AI_HISTORY_CHANGED_EVENT,
  countSnapshots,
  type AiSnapshot,
} from "../features/ai/snapshots";
import { getErrorMessage } from "../features/notes/api";
import { AiHistoryDialog, type PreviewOptions } from "./AiHistoryDialog";
import { showToast } from "./Toast";

interface AiOptimizeControlProps {
  /** 当前编辑对象的唯一标识（笔记 id 或外部文件 id） */
  noteId: string | null;
  disabled?: boolean;
  getContent: () => string;
  applyContent: (next: string) => void;
  /** 返回 null 表示当前对象没有可优化的标题（如外部文件） */
  getTitle: () => string | null;
  applyTitle: (next: string) => void;
  /** 未配置 API Key 时打开「设置 → AI 配置」 */
  onOpenAiSettings: () => void;
  /** 工具栏变窄时隐藏按钮文字的 class（容器查询） */
  compactLabelClass?: string;
  /** 历史预览的 Markdown 渲染参数，与编辑器预览保持一致 */
  previewOptions?: PreviewOptions;
}

// prompt 是发给 AI 的指令，保持中文即可；label 走 i18n
const STYLE_PRESETS: { id: string; label: string; prompt: string }[] = [
  {
    id: "clean",
    label: "简洁清爽",
    prompt: "整体简洁清爽：用二、三级标题划分板块，要点用无序列表，避免冗长段落，不要使用表格。",
  },
  {
    id: "study",
    label: "学习笔记",
    prompt:
      "整理成学习笔记：按知识点分级标题，关键概念加粗，定义和结论用引用块突出，示例和命令放进代码块。",
  },
  {
    id: "techDoc",
    label: "技术文档",
    prompt:
      "整理成技术文档风格：开头一级标题，按「概述 / 配置 / 步骤 / 注意事项」等结构组织，所有命令、配置、路径放入带语言标注的代码块，参数可用表格列出。",
  },
  {
    id: "infoCard",
    label: "信息卡片",
    prompt:
      "适合存放账号、服务器、密钥等信息：按对象分组，每组用标题，字段用「字段 | 值」表格或列表对齐呈现，敏感信息原样保留。",
  },
];

function SparkIcon({ spinning }: { spinning: boolean }) {
  if (spinning) {
    return (
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        className="animate-spin shrink-0"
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
    );
  }
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
      aria-hidden="true"
    >
      <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </svg>
  );
}

export function AiOptimizeControl({
  noteId,
  disabled = false,
  getContent,
  applyContent,
  getTitle,
  applyTitle,
  onOpenAiSettings,
  compactLabelClass = "",
  previewOptions,
}: AiOptimizeControlProps) {
  const { t } = useTranslation();
  const [running, setRunning] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [styleDraft, setStyleDraft] = useState("");
  const [optimizeTitleDraft, setOptimizeTitleDraft] = useState(true);
  const [snapshotCount, setSnapshotCount] = useState(0);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const anchorRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;

  const syncDrafts = useCallback((next: AiSettings) => {
    setSettings(next);
    setStyleDraft(next.stylePrompt);
    setOptimizeTitleDraft(next.optimizeTitle);
  }, []);

  useEffect(() => {
    getAiSettings()
      .then(syncDrafts)
      .catch(() => {});
    // 设置页修改 Key / 模型后同步状态
    const onChanged = (event: Event) => {
      const detail = (event as CustomEvent<AiSettings>).detail;
      if (detail) setSettings(detail);
    };
    window.addEventListener(AI_SETTINGS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(AI_SETTINGS_CHANGED_EVENT, onChanged);
  }, [syncDrafts]);

  useEffect(() => {
    setSnapshotCount(countSnapshots(noteId));
    const refresh = () => setSnapshotCount(countSnapshots(noteId));
    window.addEventListener(AI_HISTORY_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(AI_HISTORY_CHANGED_EVENT, refresh);
  }, [noteId]);

  // 面板定位：挂到 body 上用 fixed 定位，避免被工具栏的 overflow / transform 裁切
  useLayoutEffect(() => {
    if (!panelOpen) return;
    const update = () => {
      const anchor = anchorRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const width = 340;
      const left = Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8));
      setPanelPos({ top: anchor.bottom + 6, left });
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [panelOpen]);

  useEffect(() => {
    if (!panelOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      setPanelOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPanelOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [panelOpen]);

  const persistDrafts = useCallback(async (): Promise<AiSettings | null> => {
    try {
      const saved = await saveAiSettings({
        stylePrompt: styleDraft,
        optimizeTitle: optimizeTitleDraft,
      });
      syncDrafts(saved);
      return saved;
    } catch (error) {
      showToast(getErrorMessage(error));
      return null;
    }
  }, [optimizeTitleDraft, styleDraft, syncDrafts]);

  const runOptimize = useCallback(
    async (styleOverride?: string, current?: AiSettings | null) => {
      const targetId = noteIdRef.current;
      if (!targetId || running) return;
      const effective = current ?? settings;
      if (effective && !effective.hasApiKey) {
        setPanelOpen(false);
        showToast(
          t("ai.needKey", { defaultValue: "请先在「设置 → AI 配置」中填写 DeepSeek API Key" }),
          "warning",
        );
        onOpenAiSettings();
        return;
      }
      const original = getContent();
      if (!original.trim()) {
        showToast(t("ai.empty", { defaultValue: "笔记内容为空，无需优化" }), "info");
        return;
      }
      const originalTitle = getTitle();

      setRunning(true);
      try {
        const result = await optimizeNote(original, originalTitle, styleOverride);
        if (noteIdRef.current !== targetId) {
          showToast(
            t("ai.switched", { defaultValue: "已切换到其他笔记，本次优化结果已丢弃" }),
            "warning",
          );
          return;
        }
        if (getContent() !== original || getTitle() !== originalTitle) {
          showToast(
            t("ai.changed", { defaultValue: "优化期间笔记内容被修改，已放弃本次结果，请重试" }),
            "warning",
          );
          return;
        }
        const titleChanged =
          originalTitle !== null && result.title !== null && result.title !== originalTitle;
        const contentChanged = result.content !== original;
        if (!titleChanged && !contentChanged) {
          showToast(t("ai.noChange", { defaultValue: "AI 认为当前排版无需调整" }), "info");
          return;
        }
        addSnapshot(targetId, {
          content: original,
          title: originalTitle ?? undefined,
          reason: "beforeAi",
        });
        setSnapshotCount(countSnapshots(targetId));
        if (titleChanged && result.title !== null) applyTitle(result.title);
        if (contentChanged) applyContent(result.content);
        showToast(
          t("ai.done", { defaultValue: "AI 优化完成，原文已存入「历史」，可随时查看或恢复" }),
          "info",
        );
      } catch (error) {
        showToast(getErrorMessage(error));
      } finally {
        setRunning(false);
      }
    },
    [applyContent, applyTitle, getContent, getTitle, onOpenAiSettings, running, settings, t],
  );

  // 恢复历史版本：先把当前内容存入历史（可撤回），再替换
  const handleRestore = useCallback(
    (snapshot: AiSnapshot) => {
      const targetId = noteIdRef.current;
      if (!targetId) return;
      const currentTitle = getTitle();
      addSnapshot(targetId, {
        content: getContent(),
        title: currentTitle ?? undefined,
        reason: "beforeRestore",
      });
      if (snapshot.title !== undefined && currentTitle !== null) applyTitle(snapshot.title);
      if (snapshot.content !== getContent()) applyContent(snapshot.content);
      setSnapshotCount(countSnapshots(targetId));
      showToast(
        t("ai.history.restored", {
          defaultValue: "已恢复所选版本，恢复前的内容已存入历史",
        }),
        "info",
      );
    },
    [applyContent, applyTitle, getContent, getTitle, t],
  );

  const handleSaveAndRun = async () => {
    const saved = await persistDrafts();
    if (!saved) return;
    setPanelOpen(false);
    void runOptimize(saved.stylePrompt, saved);
  };

  const handleSaveOnly = async () => {
    const saved = await persistDrafts();
    if (saved) {
      setPanelOpen(false);
      showToast(t("ai.saved", { defaultValue: "优化风格已保存" }), "info");
    }
  };

  const baseBtn =
    "h-7 shrink-0 whitespace-nowrap flex items-center justify-center gap-1 rounded-lg text-[11px] transition-all cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed";
  const inputCls =
    "w-full rounded-md border border-paper-deep/60 bg-paper/60 px-2 py-1.5 text-[12px] text-ink-soft placeholder:text-ink-ghost/60 focus:border-bamboo/50 outline-none";

  return (
    <>
      <div ref={anchorRef} className="flex items-center shrink-0">
        <button
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => void runOptimize()}
          disabled={disabled || !noteId || running}
          className={`${baseBtn} pl-2 pr-1.5 rounded-r-none ${
            running
              ? "text-bamboo bg-bamboo-mist/50"
              : "text-bamboo/80 hover:text-bamboo hover:bg-bamboo-mist/50"
          }`}
          title={t("ai.optimizeTitle", { defaultValue: "AI 一键优化排版" })}
          aria-label={t("ai.optimize", { defaultValue: "AI 优化" })}
        >
          <SparkIcon spinning={running} />
          <span className={compactLabelClass}>
            {running
              ? t("ai.running", { defaultValue: "优化中…" })
              : t("ai.optimize", { defaultValue: "AI 优化" })}
          </span>
        </button>
        <button
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setPanelOpen((open) => !open)}
          disabled={running}
          className={`${baseBtn} w-5 rounded-l-none ${
            panelOpen
              ? "text-bamboo bg-bamboo-mist/50"
              : "text-ink-ghost hover:text-bamboo hover:bg-bamboo-mist/50"
          }`}
          title={t("ai.styleTitle", { defaultValue: "优化风格" })}
          aria-label={t("ai.styleTitle", { defaultValue: "优化风格" })}
        >
          <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M5 8l7 8 7-8z" />
          </svg>
        </button>
        {snapshotCount > 0 && (
          // 低调的历史入口：与撤销 / 重做同样的灰色图标，不再用醒目颜色诱导误点
          <button
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setHistoryOpen(true)}
            disabled={disabled || running}
            className={`${baseBtn} w-7 ml-0.5 text-ink-ghost hover:text-ink-faint hover:bg-paper-warm`}
            title={t("ai.history.buttonTitle", {
              count: snapshotCount,
              defaultValue: "AI 优化历史（{{count}} 个版本），可预览和恢复",
            })}
            aria-label={t("ai.history.title", { defaultValue: "AI 优化历史" })}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="shrink-0"
              aria-hidden="true"
            >
              <path d="M3 12a9 9 0 1 0 3-6.7" />
              <path d="M3 4v5h5" />
              <path d="M12 8v4l3 2" />
            </svg>
          </button>
        )}
      </div>

      <AiHistoryDialog
        open={historyOpen}
        noteId={noteId}
        onClose={() => setHistoryOpen(false)}
        getContent={getContent}
        getTitle={getTitle}
        onRestore={handleRestore}
        onChanged={() => setSnapshotCount(countSnapshots(noteIdRef.current))}
        previewOptions={previewOptions}
      />

      {panelOpen &&
        createPortal(
          <div
            ref={panelRef}
            className="fixed z-[9998] w-[340px] p-3.5 bg-cloud/95 backdrop-blur-sm border border-paper-deep/50 rounded-xl shadow-lg animate-menu-enter font-body"
            style={{ top: panelPos.top, left: panelPos.left }}
          >
            <div className="text-[12px] font-bold text-ink-soft mb-1.5">
              {t("ai.styleLabel", { defaultValue: "优化风格" })}
            </div>
            <textarea
              value={styleDraft}
              onChange={(event) => setStyleDraft(event.target.value)}
              rows={4}
              placeholder={t("ai.stylePlaceholder", {
                defaultValue:
                  "例如：标题简短一些，多用列表，命令都放进代码块，不要用表格……\n留空则使用默认的规范排版。",
              })}
              className={`${inputCls} resize-none leading-relaxed`}
            />
            <div className="flex flex-wrap gap-1 mt-1.5">
              {STYLE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  onClick={() => setStyleDraft(preset.prompt)}
                  className="px-2 py-0.5 rounded-full text-[10.5px] text-ink-faint border border-paper-deep/60 hover:text-bamboo hover:border-bamboo/40 hover:bg-bamboo-mist/40 transition-colors cursor-pointer"
                >
                  {t(`ai.preset.${preset.id}`, { defaultValue: preset.label })}
                </button>
              ))}
              {styleDraft && (
                <button
                  onClick={() => setStyleDraft("")}
                  className="px-2 py-0.5 rounded-full text-[10.5px] text-ink-ghost hover:text-red-400 transition-colors cursor-pointer"
                >
                  {t("ai.clearStyle", { defaultValue: "清空" })}
                </button>
              )}
            </div>

            <label className="mt-3 flex items-center gap-2 text-[11.5px] text-ink-soft cursor-pointer select-none">
              <input
                type="checkbox"
                checked={optimizeTitleDraft}
                onChange={(event) => setOptimizeTitleDraft(event.target.checked)}
                className="accent-[var(--color-bamboo)] w-3.5 h-3.5 cursor-pointer"
              />
              {t("ai.optimizeTitleToggle", { defaultValue: "同时优化标题" })}
            </label>

            <div className="flex justify-end gap-1.5 mt-3">
              <button
                onClick={() => void handleSaveOnly()}
                className="px-3 h-7 rounded-lg text-[11px] text-ink-faint hover:text-ink-soft hover:bg-paper-warm transition-colors cursor-pointer"
              >
                {t("ai.saveOnly", { defaultValue: "仅保存" })}
              </button>
              <button
                onClick={() => void handleSaveAndRun()}
                disabled={!noteId || disabled}
                className="px-3 h-7 rounded-lg text-[11px] text-cloud bg-bamboo hover:bg-bamboo-light transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {t("ai.saveAndRun", { defaultValue: "保存并优化当前笔记" })}
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
