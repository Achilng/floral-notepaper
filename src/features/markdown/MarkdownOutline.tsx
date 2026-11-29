import { memo } from "react";
import type { OutlineHeading } from "./outline";

interface MarkdownOutlineProps {
  id: string;
  label: string;
  open: boolean;
  headings: OutlineHeading[];
  onJump: (offset: number) => void;
}

export const MarkdownOutline = memo(function MarkdownOutline({
  id,
  label,
  open,
  headings,
  onJump,
}: MarkdownOutlineProps) {
  const visible = open && headings.length > 0;
  const baseLevel = headings.reduce((level, heading) => Math.min(level, heading.level), 6);
  return (
    <nav
      id={id}
      aria-label={label}
      data-open={visible}
      inert={!visible}
      className="markdown-outline overflow-y-auto overscroll-contain shrink-0 select-none bg-paper-warm/35 border-paper-deep/40"
    >
      <ul className="space-y-0.5 px-2 py-1.5">
        {headings.map(({ offset, label, level }) => (
          <li key={offset}>
            <button
              type="button"
              title={label}
              onClick={() => onJump(offset)}
              style={{ paddingInlineStart: 8 + (level - baseLevel) * 7 }}
              className="block w-full truncate rounded-md py-1 pe-2 text-start text-[12px] text-ink-soft hover:bg-bamboo-mist hover:text-bamboo focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-bamboo transition-colors duration-150 motion-reduce:transition-none cursor-pointer"
            >
              {label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
});
