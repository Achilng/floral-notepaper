export type PlatformKind = "mobile" | "desktop";

// 平台判定结果在进程生命周期内不变，缓存后避免每次渲染重复探测。
let cached: PlatformKind | null = null;

/**
 * 判定当前运行环境是「移动单屏」还是「桌面多窗口」。
 *
 * 判据优先级：
 * 1. User-Agent —— Tauri 移动端 WebView 的 UA 一定带 "Android"（安卓）或
 *    "iPhone"/"iPad"（iOS），这是真机上最可靠的信号。
 * 2. 兜底 —— 桌面多窗口路由依赖 `?view=` 参数；窄视口且没有 `?view=` 时
 *    视为移动单屏（移动端只加载 index.html，不带 view 参数）。
 */
export function detectPlatform(): PlatformKind {
  if (cached) return cached;

  const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (/Android|iPhone|iPad|iPod/i.test(userAgent)) {
    cached = "mobile";
    return cached;
  }

  if (typeof window !== "undefined") {
    const hasViewParam = new URLSearchParams(window.location.search).has("view");
    if (!hasViewParam && window.innerWidth < 900) {
      cached = "mobile";
      return cached;
    }
  }

  cached = "desktop";
  return cached;
}

export function isMobilePlatform(): boolean {
  return detectPlatform() === "mobile";
}
