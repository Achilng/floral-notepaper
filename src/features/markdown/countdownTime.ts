export interface CountdownDisplay {
  overdue: boolean;
  totalMinutes: number;
  hours: number;
  minutes: number;
}

const LEGACY_COUNTDOWN_TARGET_RE = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/;
const COMPACT_COUNTDOWN_TARGET_RE = /^(\d{4})(\d{2})(\d{2}) (\d{2})(\d{2})$/;

/**
 * Strictly parses either countdown target syntax `YYYY-MM-DD HH:mm` or `YYYYMMDD HHmm`.
 * The value is interpreted in the device local timezone, like a wall-clock date.
 * Returns null instead of letting Date normalize invalid dates such as February 30.
 */
export function parseCountdownTarget(value: string): number | null {
  const match = LEGACY_COUNTDOWN_TARGET_RE.exec(value) ?? COMPACT_COUNTDOWN_TARGET_RE.exec(value);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;

  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(hour, minute, 0, 0);

  // Round-trip all fields to reject dates outside a month, and local times skipped by DST.
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day ||
    date.getHours() !== hour ||
    date.getMinutes() !== minute ||
    date.getSeconds() !== 0 ||
    date.getMilliseconds() !== 0
  ) {
    return null;
  }
  return date.getTime();
}

/**
 * Computes the visible countdown value relative to an absolute `nowMs` snapshot.
 * Future values round up to the next minute; overdue values round down.
 * Reaching the target exactly is already shown as overdue with zero elapsed time.
 */
export function getCountdownDisplay(targetMs: number, nowMs: number): CountdownDisplay {
  const difference = targetMs - nowMs;
  const overdue = difference <= 0;
  const totalMinutes = overdue
    ? Math.floor(Math.max(0, -difference) / 60_000)
    : Math.ceil(difference / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return { overdue, totalMinutes, hours, minutes };
}

/**
 * Formats a duration as total hours (at least two digits) and two-digit minutes.
 * Overdue durations use a leading minus sign, while zero stays unsigned as `0h 00m`.
 */
export function formatCountdownDuration(display: CountdownDisplay): string {
  if (display.totalMinutes === 0) return "0h 00m";

  const duration = `${String(display.hours).padStart(2, "0")}h ${String(display.minutes).padStart(2, "0")}m`;
  return display.overdue ? `-${duration}` : duration;
}
