// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Countdown } from "./Countdown";
import { MarkdownPreview } from "./MarkdownPreview";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
}));

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root | undefined;

function renderCountdown(target: string) {
  return act(async () => {
    root?.render(<Countdown target={target} />);
  });
}

function renderMarkdown(content: string) {
  return act(async () => {
    root?.render(<MarkdownPreview content={content} />);
  });
}

function tick(milliseconds: number) {
  return act(async () => {
    vi.advanceTimersByTime(milliseconds);
  });
}

function timerTexts(): string[] {
  return Array.from(container.querySelectorAll('[role="timer"]')).map(
    (element) => element.textContent ?? "",
  );
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 20, 23, 58, 0));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
    root = undefined;
  }
  container.remove();
  vi.useRealTimers();
});

describe("Countdown", () => {
  test("updates from Date.now every second and switches to overdue at the deadline", async () => {
    await renderCountdown("2026-12-20 23:59");

    const timer = container.querySelector('[role="timer"]');
    expect(timer?.textContent).toBe("00h 01m");
    expect(timer?.getAttribute("data-countdown-state")).toBe("remaining");
    expect(timer?.className).toContain("markdown-countdown");
    expect(timer?.className).not.toContain("markdown-countdown-overdue");

    await tick(59_000);
    expect(container.querySelector('[role="timer"]')?.textContent).toBe("00h 01m");
    expect(container.querySelector('[role="timer"]')?.getAttribute("data-countdown-state")).toBe(
      "remaining",
    );

    await tick(1000);
    const overdue = container.querySelector('[role="timer"]');
    expect(overdue?.textContent).toBe("已逾期 00h 00m");
    expect(overdue?.getAttribute("data-countdown-state")).toBe("overdue");
    expect(overdue?.className).toContain("markdown-countdown-overdue");

    await tick(60_000);
    expect(container.querySelector('[role="timer"]')?.textContent).toBe("已逾期 00h 01m");
  });

  test("supports compact deadline syntax in direct and Markdown rendering", async () => {
    await renderCountdown("20261220 2359");
    expect(timerTexts()).toEqual(["00h 01m"]);

    await renderMarkdown("截止：{{countdown:20261220 2359}}");
    expect(timerTexts()).toEqual(["00h 01m"]);
    expect(container.textContent).not.toContain("{{countdown:");
  });

  test("recomputes from Date.now after a visibility change instead of trusting elapsed timer ticks", async () => {
    await renderCountdown("2026-12-20 23:59");
    expect(timerTexts()).toEqual(["00h 01m"]);

    // Simulate waking from sleep: the clock jumped, but no interval callback ran.
    vi.setSystemTime(new Date(2026, 11, 21, 1, 14, 0));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(timerTexts()).toEqual(["已逾期 01h 15m"]);
  });

  test("re-renders with the new target when Markdown content changes", async () => {
    await renderMarkdown("截止：{{countdown:2026-12-20 23:59}}");
    expect(timerTexts()).toEqual(["00h 01m"]);

    await renderMarkdown("截止：{{countdown:2026-12-21 01:00}}");
    expect(timerTexts()).toEqual(["01h 02m"]);
    expect(container.textContent).not.toContain("{{countdown:");
    expect(vi.getTimerCount()).toBe(1);

    await renderMarkdown("已删除倒计时");
    expect(vi.getTimerCount()).toBe(0);
  });

  test("keeps multiple countdowns independent in one Markdown preview", async () => {
    await renderMarkdown(
      "作业 A：{{countdown:2026-12-20 23:59}}\n\n作业 B：{{countdown:2026-12-21 01:00}}",
    );
    expect(timerTexts()).toEqual(["00h 01m", "01h 02m"]);
    expect(container.querySelectorAll('[role="timer"]').length).toBe(2);
    expect(vi.getTimerCount()).toBe(2);

    await tick(60_000);
    expect(timerTexts()).toEqual(["已逾期 00h 00m", "01h 01m"]);
    expect(
      container.querySelectorAll('[role="timer"][data-countdown-state="overdue"]').length,
    ).toBe(1);
    expect(
      container.querySelectorAll('[role="timer"][data-countdown-state="remaining"]').length,
    ).toBe(1);
  });

  test("clears its interval and listeners when unmounted", async () => {
    await renderCountdown("2026-12-20 23:59");
    expect(vi.getTimerCount()).toBe(1);

    act(() => root?.unmount());
    root = undefined;

    expect(vi.getTimerCount()).toBe(0);
  });
});
