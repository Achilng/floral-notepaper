import { beforeEach, describe, expect, it } from "vitest";
import {
  addSnapshot,
  clearAllSnapshots,
  countSnapshots,
  deleteSnapshot,
  getHistoryStats,
  listSnapshots,
  loadCleanupSettings,
  markSnapshotsViewed,
  pruneIdleSnapshots,
  runAutoCleanupIfDue,
  saveCleanupSettings,
} from "./snapshots";

const KEY = "floral-notepaper.ai-snapshots.v1";

class MemoryStorage {
  private data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
  clear() {
    this.data.clear();
  }
}

beforeEach(() => {
  Object.defineProperty(globalThis, "localStorage", {
    value: new MemoryStorage(),
    configurable: true,
  });
});

describe("AI snapshots", () => {
  it("lists newest first and skips identical consecutive snapshots", () => {
    addSnapshot("n1", { content: "a", title: "A", reason: "beforeAi" });
    addSnapshot("n1", { content: "a", title: "A", reason: "beforeAi" });
    addSnapshot("n1", { content: "b", title: "B", reason: "beforeRestore" });
    const list = listSnapshots("n1");
    expect(list.map((s) => s.content)).toEqual(["b", "a"]);
    expect(list[0].reason).toBe("beforeRestore");
    expect(countSnapshots("n1")).toBe(2);
  });

  it("keeps at most 10 per note", () => {
    for (let i = 0; i < 13; i++) addSnapshot("n1", { content: `v${i}`, reason: "beforeAi" });
    const list = listSnapshots("n1");
    expect(list).toHaveLength(10);
    expect(list[0].content).toBe("v12");
    expect(list[9].content).toBe("v3");
  });

  it("deletes a single snapshot", () => {
    addSnapshot("n1", { content: "a", reason: "beforeAi" });
    addSnapshot("n1", { content: "b", reason: "beforeAi" });
    const [newest] = listSnapshots("n1");
    deleteSnapshot("n1", newest.id);
    expect(listSnapshots("n1").map((s) => s.content)).toEqual(["a"]);
  });

  it("prunes records idle longer than the limit, counting views", () => {
    const day = 24 * 60 * 60 * 1000;
    const now = 100 * day;
    localStorage.setItem(
      KEY,
      JSON.stringify({
        n1: [
          { id: "old", content: "old", createdAt: now - 40 * day },
          { id: "viewed", content: "v", createdAt: now - 40 * day, lastViewedAt: now - 5 * day },
          { id: "fresh", content: "f", createdAt: now - 2 * day },
        ],
        n2: [{ id: "gone", content: "g", createdAt: now - 60 * day }],
      }),
    );
    expect(pruneIdleSnapshots(30, now)).toBe(2);
    expect(listSnapshots("n1").map((s) => s.id)).toEqual(["fresh", "viewed"]);
    expect(countSnapshots("n2")).toBe(0);
    expect(getHistoryStats()).toMatchObject({ notes: 1, records: 2 });
  });

  it("marking viewed protects records from pruning", () => {
    const day = 24 * 60 * 60 * 1000;
    localStorage.setItem(KEY, JSON.stringify({ n1: [{ id: "a", content: "a", createdAt: 0 }] }));
    markSnapshotsViewed("n1", 50 * day);
    expect(pruneIdleSnapshots(30, 60 * day)).toBe(0);
    expect(pruneIdleSnapshots(30, 90 * day)).toBe(1);
  });

  it("auto cleanup waits for the interval and skips the very first run", () => {
    const day = 24 * 60 * 60 * 1000;
    localStorage.setItem(KEY, JSON.stringify({ n1: [{ id: "a", content: "a", createdAt: 0 }] }));
    expect(runAutoCleanupIfDue(100 * day)).toBe(0); // 首次只记录时间
    expect(runAutoCleanupIfDue(103 * day)).toBe(0); // 未满 7 天
    expect(runAutoCleanupIfDue(107 * day)).toBe(1);
    expect(loadCleanupSettings().lastRunAt).toBe(107 * day);
  });

  it("does nothing when auto cleanup is disabled", () => {
    saveCleanupSettings({ enabled: false, intervalDays: 1, idleDays: 1, lastRunAt: 0 });
    localStorage.setItem(KEY, JSON.stringify({ n1: [{ id: "a", content: "a", createdAt: 0 }] }));
    expect(runAutoCleanupIfDue(1000 * 24 * 60 * 60 * 1000)).toBe(0);
    expect(countSnapshots("n1")).toBe(1);
  });

  it("clears everything", () => {
    addSnapshot("n1", { content: "a", reason: "beforeAi" });
    addSnapshot("n2", { content: "b", reason: "beforeAi" });
    expect(clearAllSnapshots()).toBe(2);
    expect(getHistoryStats().records).toBe(0);
  });

  it("reads legacy snapshots without id or reason", () => {
    localStorage.setItem(KEY, JSON.stringify({ n1: [{ content: "old", createdAt: 5 }] }));
    const [legacy] = listSnapshots("n1");
    expect(legacy.content).toBe("old");
    expect(legacy.reason).toBe("beforeAi");
    expect(legacy.id).toBeTruthy();
  });
});
