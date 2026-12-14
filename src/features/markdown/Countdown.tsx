import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  formatCountdownDuration,
  getCountdownDisplay,
  parseCountdownTarget,
} from "./countdownTime";

const REFRESH_INTERVAL_MS = 1000;

export interface CountdownProps {
  target: string;
  fallback?: ReactNode;
}

/**
 * Inline live countdown for Markdown previews. It stores a Date.now() snapshot rather than
 * a decremented counter, so timer jitter and suspension always converge to the correct value.
 */
export function Countdown({ target, fallback }: CountdownProps) {
  const { t } = useTranslation();
  const targetMs = parseCountdownTarget(target);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (targetMs === null) return;
    const syncNow = () => setNowMs(Date.now());
    syncNow();
    const interval = window.setInterval(syncNow, REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", syncNow);
    window.addEventListener("focus", syncNow);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", syncNow);
      window.removeEventListener("focus", syncNow);
    };
  }, [targetMs]);

  if (targetMs === null) {
    return <>{fallback ?? `{{countdown:${target}}}`}</>;
  }

  const display = getCountdownDisplay(targetMs, nowMs);
  const duration = formatCountdownDuration(display);
  const text = display.overdue ? t("markdown.countdown.overdue", { duration }) : duration;

  return (
    <span
      className={
        display.overdue ? "markdown-countdown markdown-countdown-overdue" : "markdown-countdown"
      }
      role="timer"
      aria-live="off"
      data-countdown-state={display.overdue ? "overdue" : "remaining"}
    >
      {text}
    </span>
  );
}
