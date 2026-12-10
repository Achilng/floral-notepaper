import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AI_HISTORY_CHANGED_EVENT,
  clearAllSnapshots,
  getHistoryStats,
  loadCleanupSettings,
  pruneIdleSnapshots,
  saveCleanupSettings,
  type CleanupSettings,
  type HistoryStats,
} from "../features/ai/snapshots";
import { showToast } from "./Toast";

const INTERVAL_OPTIONS = [1, 3, 7, 14, 30];
const IDLE_OPTIONS = [7, 14, 30, 60, 90, 180];

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/** 设置页中的「AI 优化历史」：自动清理规则与手动清理 */
export function AiHistorySection() {
  const { t } = useTranslation();
  const [stats, setStats] = useState<HistoryStats>(getHistoryStats);
  const [cleanup, setCleanup] = useState<CleanupSettings>(loadCleanupSettings);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  useEffect(() => {
    const refresh = () => {
      setStats(getHistoryStats());
      setCleanup(loadCleanupSettings());
    };
    window.addEventListener(AI_HISTORY_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(AI_HISTORY_CHANGED_EVENT, refresh);
  }, []);

  const update = (patch: Partial<CleanupSettings>) => {
    const next = { ...cleanup, ...patch };
    saveCleanupSettings(next);
    setCleanup(next);
  };

  const handlePruneNow = () => {
    const removed = pruneIdleSnapshots(cleanup.idleDays);
    update({ lastRunAt: Date.now() });
    setStats(getHistoryStats());
    showToast(
      removed > 0
        ? t("ai.historyCleanup.pruned", {
            defaultValue: "已清理 {{count}} 条旧记录",
            count: removed,
          })
        : t("ai.historyCleanup.nothingToPrune", {
            defaultValue: "没有超过 {{days}} 天未查看的记录",
            days: cleanup.idleDays,
          }),
      "info",
    );
  };

  const handleClearAll = () => {
    const removed = clearAllSnapshots();
    setConfirmClearAll(false);
    setStats(getHistoryStats());
    showToast(
      t("ai.historyCleanup.cleared", {
        defaultValue: "已清除全部 {{count}} 条历史记录",
        count: removed,
      }),
      "info",
    );
  };

  const selectCls =
    "h-7 px-1.5 rounded-md bg-paper-warm/70 border border-paper-deep/40 text-[11.5px] text-ink-soft outline-none focus:border-bamboo/40 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
  const btnCls =
    "h-8 px-3 shrink-0 whitespace-nowrap rounded-lg border border-paper-deep/45 text-[11px] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed";

  return (
    <section className="space-y-2.5">
      <div className="flex items-center justify-between">
        <label className="block text-[11px] font-body text-ink-faint">
          {t("ai.historyCleanup.title", { defaultValue: "AI 优化历史" })}
        </label>
        <span className="text-[10.5px] text-ink-ghost">
          {stats.records > 0
            ? t("ai.historyCleanup.stats", {
                defaultValue: "{{records}} 条记录 · {{notes}} 篇笔记 · 约 {{size}}",
                records: stats.records,
                notes: stats.notes,
                size: formatBytes(stats.bytes),
              })
            : t("ai.historyCleanup.empty", { defaultValue: "暂无记录" })}
        </span>
      </div>

      <div className="rounded-lg px-2.5 py-2 bg-paper-warm/45 border border-paper-deep/25 space-y-2">
        <label className="flex items-center justify-between cursor-pointer">
          <span className="text-[12px] text-ink-soft">
            {t("ai.historyCleanup.auto", { defaultValue: "自动清理旧记录" })}
          </span>
          <input
            type="checkbox"
            checked={cleanup.enabled}
            onChange={(event) => update({ enabled: event.target.checked })}
            className="sr-only"
          />
          <div
            className={`relative w-8 h-[18px] rounded-full transition-colors duration-250 ${
              cleanup.enabled ? "bg-bamboo" : "bg-paper-deep/50"
            }`}
          >
            <div
              className={`absolute top-[2px] left-[2px] w-[14px] h-[14px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.15)] transition-transform duration-250 ${
                cleanup.enabled ? "translate-x-[14px]" : "translate-x-0"
              }`}
            />
          </div>
        </label>

        <div
          className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] text-ink-soft ${
            cleanup.enabled ? "" : "opacity-50"
          }`}
        >
          <span>{t("ai.historyCleanup.every", { defaultValue: "每" })}</span>
          <select
            value={cleanup.intervalDays}
            disabled={!cleanup.enabled}
            onChange={(event) => update({ intervalDays: Number(event.target.value) })}
            className={selectCls}
          >
            {INTERVAL_OPTIONS.map((days) => (
              <option key={days} value={days}>
                {days}
              </option>
            ))}
          </select>
          <span>
            {t("ai.historyCleanup.everySuffix", {
              defaultValue: "天检查一次，删除超过",
            })}
          </span>
          <select
            value={cleanup.idleDays}
            onChange={(event) => update({ idleDays: Number(event.target.value) })}
            className={selectCls}
          >
            {IDLE_OPTIONS.map((days) => (
              <option key={days} value={days}>
                {days}
              </option>
            ))}
          </select>
          <span>{t("ai.historyCleanup.idleSuffix", { defaultValue: "天没查看过的记录" })}</span>
        </div>

        <p className="text-[10px] text-ink-ghost leading-relaxed">
          {t("ai.historyCleanup.hint", {
            defaultValue:
              "「没查看过」从记录产生或最近一次打开该笔记的历史窗口算起。只删除历史版本，不会影响笔记本身。",
          })}
          {cleanup.lastRunAt !== null &&
            t("ai.historyCleanup.lastRun", {
              defaultValue: " 上次清理：{{time}}",
              time: new Date(cleanup.lastRunAt).toLocaleString(),
            })}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {confirmClearAll ? (
          <>
            <span className="mr-auto text-[11px] text-red-400">
              {t("ai.historyCleanup.confirmClearAll", {
                defaultValue: "确定清除全部 {{count}} 条历史？清除后无法再回退到这些版本。",
                count: stats.records,
              })}
            </span>
            <button
              type="button"
              onClick={() => setConfirmClearAll(false)}
              className={`${btnCls} text-ink-soft hover:bg-paper-warm`}
            >
              {t("common.cancel", { defaultValue: "取消" })}
            </button>
            <button
              type="button"
              onClick={handleClearAll}
              className={`${btnCls} border-red-300/60 text-red-400 hover:bg-danger-bg`}
            >
              {t("ai.historyCleanup.confirmClear", { defaultValue: "确认清除" })}
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={handlePruneNow}
              disabled={stats.records === 0}
              className={`${btnCls} text-ink-soft hover:text-bamboo hover:border-bamboo/40`}
            >
              {t("ai.historyCleanup.pruneNow", {
                defaultValue: "立即清理超过 {{days}} 天的",
                days: cleanup.idleDays,
              })}
            </button>
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              disabled={stats.records === 0}
              className={`${btnCls} text-ink-faint hover:text-red-400 hover:bg-danger-bg`}
            >
              {t("ai.historyCleanup.clearAll", { defaultValue: "清除全部历史" })}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
