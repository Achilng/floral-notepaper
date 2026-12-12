/**
 * Bounded LRU cache of rendered image margin-box heights, persisted across sessions in localStorage.
 * Keeps off-screen image lines accurately estimated immediately on cold launch instead of falling
 * back to 1 text line height until scrolled into view.
 *
 * Concept inspired by SilverBullet `client/widget_cache.ts` (MIT) and `live-editor-v2.md` P6;
 * written independently.
 */

export const IMAGE_HEIGHT_CACHE_STORAGE_KEY = "floral.live.imageHeightCache.v1";
export const MAX_IMAGE_HEIGHT_CACHE_ENTRIES = 200;
export const IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS = 150;

const DATA_URI_PERSIST_LIMIT = 256;

const cache = new Map<string, number>();
let hydrated = false;
let dirty = false;
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let flushListenersBound = false;

export function imageHeightKey(resolvedSrc: string, widthPx: number | null): string {
  return `${resolvedSrc}|${widthPx ?? "auto"}`;
}

function safeStorage(): Storage | null {
  try {
    if (typeof window !== "undefined" && window.localStorage) return window.localStorage;
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function shouldPersistKey(key: string): boolean {
  return !(key.startsWith("data:") && key.length > DATA_URI_PERSIST_LIMIT);
}

function hydrate(): void {
  if (hydrated) return;
  hydrated = true;
  const storage = safeStorage();
  if (!storage) return;
  try {
    const raw = storage.getItem(IMAGE_HEIGHT_CACHE_STORAGE_KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    for (const item of parsed) {
      if (!Array.isArray(item) || item.length !== 2) continue;
      const [key, height] = item;
      if (
        typeof key === "string" &&
        key.length > 0 &&
        typeof height === "number" &&
        Number.isFinite(height) &&
        height > 0
      ) {
        cache.delete(key);
        cache.set(key, Math.round(height));
      }
    }
    while (cache.size > MAX_IMAGE_HEIGHT_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  } catch {
    // Corrupted or unavailable storage — degrade silently to empty session cache.
  }
}

function persist(): void {
  const storage = safeStorage();
  if (!storage) return;
  try {
    const entries: Array<[string, number]> = [];
    for (const [k, v] of cache.entries()) {
      if (shouldPersistKey(k)) entries.push([k, v]);
    }
    storage.setItem(IMAGE_HEIGHT_CACHE_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Quota exceeded or storage disabled — keep in-memory cache working.
  }
}

export function flushImageHeightCache(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  if (!dirty) return;
  dirty = false;
  persist();
}

function ensureFlushListeners(): void {
  if (flushListenersBound) return;
  flushListenersBound = true;
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", flushImageHeightCache);
  }
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushImageHeightCache();
    });
  }
}

function schedulePersist(): void {
  dirty = true;
  ensureFlushListeners();
  if (persistTimer !== null) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    flushImageHeightCache();
  }, IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS);
}

export function getImageHeight(key: string): number | undefined {
  hydrate();
  const val = cache.get(key);
  if (val === undefined) return undefined;
  // Refresh LRU recency.
  cache.delete(key);
  cache.set(key, val);
  return val;
}

export function setImageHeight(key: string, heightPx: number): void {
  hydrate();
  if (!key || !Number.isFinite(heightPx) || heightPx <= 0) return;
  const rounded = Math.round(heightPx);
  if (rounded <= 0) return;
  const prev = cache.get(key);
  if (prev === rounded) {
    // Refresh LRU order in memory without hitting storage on unchanged heights.
    cache.delete(key);
    cache.set(key, rounded);
    return;
  }
  cache.delete(key);
  cache.set(key, rounded);
  while (cache.size > MAX_IMAGE_HEIGHT_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  if (shouldPersistKey(key)) schedulePersist();
}

export function resetImageHeightCacheForTest(): void {
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  dirty = false;
  cache.clear();
  hydrated = false;
}
