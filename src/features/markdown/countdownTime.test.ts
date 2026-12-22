import { describe, expect, test } from "vitest";
import {
  formatCountdownDuration,
  getCountdownDisplay,
  parseCountdownTarget,
} from "./countdownTime";

const MINUTE = 60_000;
const NOW = new Date(2026, 11, 20, 12, 0).getTime();

describe("parseCountdownTarget", () => {
  test("parses YYYY-MM-DD HH:mm in the local timezone", () => {
    expect(parseCountdownTarget("2026-12-20 23:59")).toBe(new Date(2026, 11, 20, 23, 59).getTime());
    expect(parseCountdownTarget("2028-02-29 08:05")).toBe(new Date(2028, 1, 29, 8, 5).getTime());
    expect(parseCountdownTarget("9999-12-31 23:59")).toBe(new Date(9999, 11, 31, 23, 59).getTime());
  });

  test("parses compact YYYYMMDD HHmm in the local timezone", () => {
    expect(parseCountdownTarget("20261220 2359")).toBe(new Date(2026, 11, 20, 23, 59).getTime());
    expect(parseCountdownTarget("20261220 2359")).toBe(parseCountdownTarget("2026-12-20 23:59"));
    expect(parseCountdownTarget("20280229 0805")).toBe(new Date(2028, 1, 29, 8, 5).getTime());
    expect(parseCountdownTarget("99991231 2359")).toBe(new Date(9999, 11, 31, 23, 59).getTime());
  });

  test.each([
    "",
    "2026-12-20",
    "23:59",
    "2026-12-20T23:59",
    "2026-12-20 23:59:00",
    "2026-12-20 09:5",
    "2026-1-01 09:05",
    "2026-12-20 9:05",
    "2026-12-20  09:05",
    " 2026-12-20 09:05",
    "2026-12-20 09:05 ",
    "{{countdown:2026-12-20 23:59}}",
    "20261220",
    "2359",
    "20261220T2359",
    "20261220 2359:00",
    "20261220 23:59",
    "2026-12-20 2359",
    "20261220 959",
    "20261220  0959",
    " 20261220 0959",
    "20261220 0959 ",
    "{{countdown:20261220 2359}}",
  ])("rejects malformed value %j", (value) => {
    expect(parseCountdownTarget(value)).toBeNull();
  });

  test.each([
    "2026-02-30 23:59",
    "2025-02-29 23:59",
    "2026-04-31 12:00",
    "2026-00-01 12:00",
    "2026-13-01 12:00",
    "2026-12-00 12:00",
    "2026-12-32 12:00",
    "2026-12-20 24:00",
    "2026-12-20 23:60",
    "2026-12-20 25:70",
    "2026-12-20 -1:00",
    "20260230 2359",
    "20250229 2359",
    "20260431 1200",
    "20260001 1200",
    "20261301 1200",
    "20261200 1200",
    "20261232 1200",
    "20261220 2400",
    "20261220 2360",
    "20261220 2570",
  ])("rejects impossible date/time %j without normalization", (value) => {
    expect(parseCountdownTarget(value)).toBeNull();
  });
});

describe("getCountdownDisplay", () => {
  test.each([
    [330, "05h 30m"],
    [59, "00h 59m"],
    [26 * 60, "26h 00m"],
    [126 * 60, "126h 00m"],
    [126 * 60 + 42, "126h 42m"],
    [100 * 60 + 7, "100h 07m"],
    [1, "00h 01m"],
  ])("formats %i remaining minutes as %s", (minutes, expected) => {
    const display = getCountdownDisplay(NOW + minutes * MINUTE, NOW);

    expect(display.overdue).toBe(false);
    expect(formatCountdownDuration(display)).toBe(expected);
  });

  test("rounds future durations up to the next minute", () => {
    expect(getCountdownDisplay(NOW + 1, NOW).totalMinutes).toBe(1);
    expect(getCountdownDisplay(NOW + 59_999, NOW).totalMinutes).toBe(1);
    expect(getCountdownDisplay(NOW + 60_000, NOW).totalMinutes).toBe(1);
    expect(getCountdownDisplay(NOW + 60_001, NOW).totalMinutes).toBe(2);
    expect(formatCountdownDuration(getCountdownDisplay(NOW + 1, NOW))).toBe("00h 01m");
  });

  test("switches to overdue exactly at the target and rounds elapsed time down", () => {
    const atTarget = getCountdownDisplay(NOW, NOW);
    expect(atTarget).toEqual({ overdue: true, totalMinutes: 0, hours: 0, minutes: 0 });
    expect(formatCountdownDuration(atTarget)).toBe("0h 00m");

    const overdue = getCountdownDisplay(NOW - (2 * 60 + 15) * MINUTE, NOW);
    expect(overdue).toEqual({ overdue: true, totalMinutes: 135, hours: 2, minutes: 15 });
    expect(formatCountdownDuration(overdue)).toBe("-02h 15m");

    expect(getCountdownDisplay(NOW - (2 * 60 + 15) * MINUTE - 59_999, NOW).totalMinutes).toBe(135);
    expect(getCountdownDisplay(NOW - (2 * 60 + 15) * MINUTE - 60_000, NOW).totalMinutes).toBe(136);
    expect(getCountdownDisplay(NOW - 1, NOW).totalMinutes).toBe(0);
    expect(getCountdownDisplay(NOW - 60_000, NOW).totalMinutes).toBe(1);
    expect(formatCountdownDuration(getCountdownDisplay(NOW - 1, NOW))).toBe("0h 00m");
    expect(formatCountdownDuration(getCountdownDisplay(NOW - 59_999, NOW))).toBe("0h 00m");
    expect(formatCountdownDuration(getCountdownDisplay(NOW - 60_000, NOW))).toBe("-00h 01m");
  });

  test("handles a target far in the future without overflowing hour formatting", () => {
    const target = parseCountdownTarget("9999-12-31 23:59");
    expect(target).not.toBeNull();

    const display = getCountdownDisplay(target as number, NOW);
    expect(display.overdue).toBe(false);
    expect(display.hours).toBeGreaterThan(99);
    expect(display.minutes).toBeGreaterThanOrEqual(0);
    expect(display.minutes).toBeLessThan(60);
    expect(formatCountdownDuration(display)).toMatch(/^\d{5,}h \d{2}m$/);
  });
});
