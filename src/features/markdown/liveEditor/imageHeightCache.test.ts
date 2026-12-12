// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  getImageHeight,
  IMAGE_HEIGHT_CACHE_STORAGE_KEY,
  IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS,
  imageHeightKey,
  MAX_IMAGE_HEIGHT_CACHE_ENTRIES,
  resetImageHeightCacheForTest,
  setImageHeight,
} from "./imageHeightCache";
import { livePreview } from "./livePreview";

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("imageHeightCache (bounded LRU + localStorage persistence)", () => {
  let memStorage: Storage;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.restoreAllMocks();
    memStorage = createMemoryStorage();
    vi.stubGlobal("localStorage", memStorage);
    Object.defineProperty(window, "localStorage", {
      value: memStorage,
      configurable: true,
      writable: true,
    });
    resetImageHeightCacheForTest();
  });

  afterEach(() => {
    resetImageHeightCacheForTest();
    vi.useRealTimers();
  });

  it("persists rounded heights across simulated restarts after debounce", () => {
    const key = imageHeightKey("asset://img-1.png", null);
    setImageHeight(key, 412.6);
    expect(getImageHeight(key)).toBe(413);
    expect(memStorage.getItem(IMAGE_HEIGHT_CACHE_STORAGE_KEY)).toBeNull();

    vi.advanceTimersByTime(IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS);
    expect(memStorage.getItem(IMAGE_HEIGHT_CACHE_STORAGE_KEY)).not.toBeNull();

    // Simulate cold restart: wipe in-memory state, keep localStorage intact.
    resetImageHeightCacheForTest();
    expect(getImageHeight(key)).toBe(413);
  });

  it("evicts least-recently-used entries beyond the 200-entry cap while keeping recently read items", () => {
    const firstKey = imageHeightKey("img-0", null);
    setImageHeight(firstKey, 100);
    for (let i = 1; i < MAX_IMAGE_HEIGHT_CACHE_ENTRIES; i++) {
      setImageHeight(imageHeightKey(`img-${i}`, null), 100 + i);
    }
    // Touch img-0 so img-1 becomes the oldest entry.
    expect(getImageHeight(firstKey)).toBe(100);

    setImageHeight(imageHeightKey("img-overflow", null), 500);
    expect(getImageHeight(firstKey)).toBe(100);
    expect(getImageHeight(imageHeightKey("img-1", null))).toBeUndefined();
    expect(getImageHeight(imageHeightKey("img-overflow", null))).toBe(500);

    vi.advanceTimersByTime(IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS);
    resetImageHeightCacheForTest();
    expect(getImageHeight(firstKey)).toBe(100);
    expect(getImageHeight(imageHeightKey("img-1", null))).toBeUndefined();
  });

  it("handles corrupted storage JSON and filters invalid heights without throwing", () => {
    memStorage.setItem(IMAGE_HEIGHT_CACHE_STORAGE_KEY, "{not-valid-json");
    expect(getImageHeight("anything|auto")).toBeUndefined();

    resetImageHeightCacheForTest();
    memStorage.setItem(
      IMAGE_HEIGHT_CACHE_STORAGE_KEY,
      JSON.stringify([
        ["bad-neg|auto", -10],
        ["bad-zero|auto", 0],
        ["bad-nan|auto", null],
        ["valid|360", 240.4],
      ]),
    );
    expect(getImageHeight("bad-neg|auto")).toBeUndefined();
    expect(getImageHeight("bad-zero|auto")).toBeUndefined();
    expect(getImageHeight("bad-nan|auto")).toBeUndefined();
    expect(getImageHeight("valid|360")).toBe(240);
  });

  it("keeps oversized data: URI heights in memory only without persisting them to localStorage", () => {
    const bigDataUri = "data:image/png;base64," + "A".repeat(400);
    const key = imageHeightKey(bigDataUri, null);
    setImageHeight(key, 320);
    vi.advanceTimersByTime(IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS);
    expect(getImageHeight(key)).toBe(320);
    expect(memStorage.getItem(IMAGE_HEIGHT_CACHE_STORAGE_KEY)).toBeNull();
  });

  it("coalesces burst updates into a single debounced write and skips unchanged rounded heights", () => {
    const spy = vi.spyOn(memStorage, "setItem");
    for (let i = 0; i < 25; i++) {
      setImageHeight(imageHeightKey(`burst-${i}`, null), 200 + i);
    }
    expect(spy).toHaveBeenCalledTimes(0);

    vi.advanceTimersByTime(IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS);
    expect(spy).toHaveBeenCalledTimes(1);

    const key = imageHeightKey("img-same", null);
    setImageHeight(key, 300.2);
    vi.advanceTimersByTime(IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS);
    expect(spy).toHaveBeenCalledTimes(2);

    setImageHeight(key, 300.4); // both round to 300
    vi.advanceTimersByTime(IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("does not cache or persist broken image height when img fires error", () => {
    const parent = document.createElement("div");
    document.body.appendChild(parent);
    const doc = "Intro paragraph.\n\n![broken](https://example.com/missing.png)";
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        extensions: [
          markdown({ base: markdownLanguage }),
          livePreview({ resolveImageSrc: (src) => src }),
        ],
      }),
    });

    const wrap = view.dom.querySelector(".cm-md-image-wrap") as HTMLElement | null;
    const img = view.dom.querySelector(".cm-md-image") as HTMLImageElement | null;
    expect(wrap).not.toBeNull();
    expect(img).not.toBeNull();

    wrap!.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 24,
        left: 0,
        right: 24,
        width: 24,
        height: 24,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;

    img!.dispatchEvent(new Event("error"));
    vi.advanceTimersByTime(IMAGE_HEIGHT_PERSIST_DEBOUNCE_MS);

    expect(getImageHeight(imageHeightKey("https://example.com/missing.png", null))).toBeUndefined();
    expect(memStorage.getItem(IMAGE_HEIGHT_CACHE_STORAGE_KEY)).toBeNull();

    view.destroy();
    parent.remove();
  });
});
