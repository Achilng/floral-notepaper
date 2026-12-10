// AI 优化历史：每次 AI 改写前、以及每次恢复历史版本前，自动保存一份当时的标题和正文。
// 持久化在 localStorage，关闭应用后仍可查看和恢复。恢复不会删除历史，因此任何一步都可撤回。

const STORAGE_KEY = "floral-notepaper.ai-snapshots.v1";
const MAX_PER_NOTE = 10;

export type SnapshotReason = "beforeAi" | "beforeRestore";

export interface AiSnapshot {
  id: string;
  content: string;
  /** 当时的标题；外部文件或旧版快照可能没有 */
  title?: string;
  createdAt: number;
  /** 最近一次在「AI 优化历史」中被查看的时间；自动清理按「多久没看过」计算 */
  lastViewedAt?: number;
  reason: SnapshotReason;
}

/** 历史记录变动（清理、清空）时广播，让工具栏上的历史按钮刷新 */
export const AI_HISTORY_CHANGED_EVENT = "floral-ai-history-changed";

type SnapshotMap = Record<string, AiSnapshot[]>;

function normalize(raw: unknown): AiSnapshot[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (item): item is Partial<AiSnapshot> & { content: string } =>
        !!item && typeof item === "object" && typeof (item as AiSnapshot).content === "string",
    )
    .map((item, index) => {
      const createdAt = typeof item.createdAt === "number" ? item.createdAt : 0;
      return {
        // 兼容旧版（无 id / reason）的快照
        id: typeof item.id === "string" ? item.id : `${createdAt}-${index}`,
        content: item.content,
        title: typeof item.title === "string" ? item.title : undefined,
        createdAt,
        lastViewedAt: typeof item.lastViewedAt === "number" ? item.lastViewedAt : undefined,
        reason: item.reason === "beforeRestore" ? "beforeRestore" : "beforeAi",
      };
    });
}

function readAll(): SnapshotMap {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const map: SnapshotMap = {};
    for (const [noteId, list] of Object.entries(parsed as Record<string, unknown>)) {
      const items = normalize(list);
      if (items.length > 0) map[noteId] = items;
    }
    return map;
  } catch {
    return {};
  }
}

function writeAll(map: SnapshotMap) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // 配额溢出时每篇只保留最近 3 份后重试一次
    const trimmed: SnapshotMap = {};
    for (const [id, list] of Object.entries(map)) trimmed[id] = list.slice(-3);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      /* 仍失败则放弃持久化 */
    }
  }
}

/** 保存一份快照；与最近一份完全相同时跳过，避免重复 */
export function addSnapshot(
  noteId: string,
  snapshot: { content: string; title?: string; reason: SnapshotReason },
) {
  const map = readAll();
  const list = map[noteId] ?? [];
  const last = list[list.length - 1];
  if (last && last.content === snapshot.content && last.title === snapshot.title) return;
  const createdAt = Date.now();
  list.push({
    id: `${createdAt}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt,
    ...snapshot,
  });
  map[noteId] = list.slice(-MAX_PER_NOTE);
  writeAll(map);
  notifyChanged();
}

/** 最新的在前 */
export function listSnapshots(noteId: string | null): AiSnapshot[] {
  if (!noteId) return [];
  return [...(readAll()[noteId] ?? [])].reverse();
}

export function deleteSnapshot(noteId: string, snapshotId: string) {
  const map = readAll();
  const list = (map[noteId] ?? []).filter((item) => item.id !== snapshotId);
  if (list.length === 0) delete map[noteId];
  else map[noteId] = list;
  writeAll(map);
  notifyChanged();
}

export function countSnapshots(noteId: string | null): number {
  if (!noteId) return 0;
  return readAll()[noteId]?.length ?? 0;
}

function notifyChanged() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(AI_HISTORY_CHANGED_EVENT));
}

// ───────────────────────────── 清理 ─────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;

/** 打开某篇笔记的历史窗口时调用：该篇所有记录视为「刚看过」 */
export function markSnapshotsViewed(noteId: string | null, now = Date.now()) {
  if (!noteId) return;
  const map = readAll();
  const list = map[noteId];
  if (!list) return;
  map[noteId] = list.map((item) => ({ ...item, lastViewedAt: now }));
  writeAll(map);
}

export interface HistoryStats {
  notes: number;
  records: number;
  /** 占用的存储空间（字节，近似） */
  bytes: number;
}

export function getHistoryStats(): HistoryStats {
  const raw = localStorage.getItem(STORAGE_KEY) ?? "";
  const map = readAll();
  const lists = Object.values(map);
  return {
    notes: lists.length,
    records: lists.reduce((sum, list) => sum + list.length, 0),
    bytes: new TextEncoder().encode(raw).length,
  };
}

/** 删除超过 idleDays 天没有被查看过（也不是最近创建）的记录，返回删除条数 */
export function pruneIdleSnapshots(idleDays: number, now = Date.now()): number {
  const cutoff = now - idleDays * DAY_MS;
  const map = readAll();
  let removed = 0;
  for (const [noteId, list] of Object.entries(map)) {
    const kept = list.filter((item) => Math.max(item.createdAt, item.lastViewedAt ?? 0) >= cutoff);
    removed += list.length - kept.length;
    if (kept.length === 0) delete map[noteId];
    else map[noteId] = kept;
  }
  if (removed > 0) {
    writeAll(map);
    notifyChanged();
  }
  return removed;
}

/** 清空全部 AI 优化历史，返回删除条数 */
export function clearAllSnapshots(): number {
  const { records } = getHistoryStats();
  localStorage.removeItem(STORAGE_KEY);
  notifyChanged();
  return records;
}

// ─────────────────────────── 自动清理设置 ───────────────────────────

const CLEANUP_KEY = "floral-notepaper.ai-history-cleanup.v1";

export interface CleanupSettings {
  enabled: boolean;
  /** 每隔多少天执行一次 */
  intervalDays: number;
  /** 清理多少天没看过的记录 */
  idleDays: number;
  lastRunAt: number | null;
}

export const DEFAULT_CLEANUP: CleanupSettings = {
  enabled: true,
  intervalDays: 7,
  idleDays: 30,
  lastRunAt: null,
};

export function loadCleanupSettings(): CleanupSettings {
  try {
    const raw = localStorage.getItem(CLEANUP_KEY);
    if (!raw) return { ...DEFAULT_CLEANUP };
    const parsed = JSON.parse(raw) as Partial<CleanupSettings>;
    const positive = (value: unknown, fallback: number) =>
      typeof value === "number" && value > 0 ? value : fallback;
    return {
      enabled: typeof parsed.enabled === "boolean" ? parsed.enabled : DEFAULT_CLEANUP.enabled,
      intervalDays: positive(parsed.intervalDays, DEFAULT_CLEANUP.intervalDays),
      idleDays: positive(parsed.idleDays, DEFAULT_CLEANUP.idleDays),
      lastRunAt: typeof parsed.lastRunAt === "number" ? parsed.lastRunAt : null,
    };
  } catch {
    return { ...DEFAULT_CLEANUP };
  }
}

export function saveCleanupSettings(settings: CleanupSettings) {
  try {
    localStorage.setItem(CLEANUP_KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
}

/**
 * 到期则按设置清理一次。首次运行只记录时间、不清理，
 * 避免刚升级就把旧记录删掉。返回删除条数（未到期返回 0）。
 */
export function runAutoCleanupIfDue(now = Date.now()): number {
  const settings = loadCleanupSettings();
  if (!settings.enabled) return 0;
  if (settings.lastRunAt === null) {
    saveCleanupSettings({ ...settings, lastRunAt: now });
    return 0;
  }
  if (now - settings.lastRunAt < settings.intervalDays * DAY_MS) return 0;
  const removed = pruneIdleSnapshots(settings.idleDays, now);
  saveCleanupSettings({ ...settings, lastRunAt: now });
  return removed;
}
