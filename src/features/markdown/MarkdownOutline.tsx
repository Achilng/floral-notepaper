import { memo, useEffect, useRef } from "react";
import type { OutlineHeading } from "./outline";

interface MarkdownOutlineProps {
  id: string;
  label: string;
  open: boolean;
  headings: OutlineHeading[];
  activeOffset: number | null;
  onJump: (offset: number) => void;
}

export const MarkdownOutline = memo(function MarkdownOutline({
  id,
  label,
  open,
  headings,
  activeOffset,
  onJump,
}: MarkdownOutlineProps) {
  const visible = open && headings.length > 0;
  const baseLevel = headings.reduce((level, heading) => Math.min(level, heading.level), 6);
  const navRef = useRef<HTMLElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const nav = navRef.current;
    const active = activeRef.current;
    if (!visible || !nav || !active) return;
    const bounds = nav.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < bounds.top) nav.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) nav.scrollTop += row.bottom - bounds.bottom;
  }, [activeOffset, visible]);
  return (
    <nav
      ref={navRef}
      id={id}
      aria-label={label}
      data-open={visible}
      inert={!visible}
      className="markdown-outline overflow-y-auto overscroll-contain shrink-0 select-none bg-paper-warm/35 border-paper-deep/40"
    >
      <ul className="space-y-0.5 px-2 py-1.5">
        {headings.map(({ offset, label, level }) => {
          const current = offset === activeOffset;
          return (
            <li key={offset}>
              <button
                ref={current ? activeRef : undefined}
                type="button"
                title={label}
                aria-current={current ? "location" : undefined}
                onClick={() => onJump(offset)}
                style={{ paddingInlineStart: 8 + (level - baseLevel) * 7 }}
                className={`block w-full truncate rounded-md py-1 pe-2 text-start text-[12px] hover:bg-bamboo-mist hover:text-bamboo focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-bamboo transition-colors duration-150 motion-reduce:transition-none cursor-pointer ${
                  current ? "bg-bamboo-mist font-medium text-bamboo" : "text-ink-soft"
                }`}
              >
                {label}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
});
