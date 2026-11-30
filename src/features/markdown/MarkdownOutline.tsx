import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { OutlineHeading } from "./outline";

const MIN_WIDTH = 140;
const MAX_WIDTH = 400;
const DEFAULT_WIDTH = 180;
const WIDTH_PREFERENCE = "markdown-outline-width";
const NO_FOLDS = new Set<string>();

interface OutlineRow extends OutlineHeading {
  key: string;
  hasChildren: boolean;
}

function createRows(headings: OutlineHeading[]) {
  const stack: OutlineRow[] = [];
  const counts = new Map<string, number>();
  return headings.map((heading) => {
    while (stack.length && stack[stack.length - 1].level >= heading.level) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.hasChildren = true;
    const name = `${heading.level}:${heading.label}`;
    const occurrence = counts.get(name) ?? 0;
    counts.set(name, occurrence + 1);
    const row = { ...heading, key: `${name}:${occurrence}`, hasChildren: false };
    stack.push(row);
    return row;
  });
}

function limitWidth(width: number) {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, width));
}

export const MarkdownOutline = memo(function MarkdownOutline({
  id,
  label,
  open,
  noteId,
  headings,
  activeOffset,
  onJump,
}: {
  id: string;
  label: string;
  open: boolean;
  noteId: string | null;
  headings: OutlineHeading[];
  activeOffset: number | null;
  onJump: (offset: number) => void;
}) {
  const { t } = useTranslation();
  const visible = open && headings.length > 0;
  const rows = useMemo(() => createRows(headings), [headings]);
  const baseLevel = headings.reduce((level, heading) => Math.min(level, heading.level), 6);
  const [foldState, setFoldState] = useState<{ noteId: string | null; keys: Set<string> }>({
    noteId,
    keys: NO_FOLDS,
  });
  const folded = foldState.noteId === noteId ? foldState.keys : NO_FOLDS;
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(WIDTH_PREFERENCE));
      return saved ? limitWidth(saved) : DEFAULT_WIDTH;
    } catch {
      return DEFAULT_WIDTH;
    }
  });
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ x: number; width: number } | null>(null);
  const desiredWidth = useRef(width);
  const panelRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const shownRows: OutlineRow[] = [];
  let collapsedParent: OutlineRow | undefined;
  let currentOffset = activeOffset;
  for (const row of rows) {
    if (collapsedParent && row.level <= collapsedParent.level) collapsedParent = undefined;
    if (collapsedParent) {
      if (row.offset === activeOffset) currentOffset = collapsedParent.offset;
      continue;
    }
    shownRows.push(row);
    if (folded.has(row.key)) collapsedParent = row;
  }

  useEffect(() => {
    const nav = navRef.current;
    const active = activeRef.current;
    if (!visible || !nav || !active) return;
    const bounds = nav.getBoundingClientRect();
    const row = active.getBoundingClientRect();
    if (row.top < bounds.top) nav.scrollTop += row.top - bounds.top;
    else if (row.bottom > bounds.bottom) nav.scrollTop += row.bottom - bounds.bottom;
  }, [currentOffset, visible]);

  function toggleFold(key: string) {
    const keys = new Set(folded);
    if (keys.has(key)) keys.delete(key);
    else keys.add(key);
    setFoldState({ noteId, keys });
  }

  function resize(next: number) {
    const available = (panelRef.current?.parentElement?.clientWidth ?? 680) - 280;
    desiredWidth.current = limitWidth(Math.min(next, available));
    setWidth(desiredWidth.current);
  }

  function saveWidth() {
    try {
      localStorage.setItem(WIDTH_PREFERENCE, String(desiredWidth.current));
    } catch {
      // The width still applies to this window.
    }
  }

  return (
    <aside
      ref={panelRef}
      data-open={visible}
      inert={!visible}
      style={{ width }}
      className="markdown-outline relative shrink-0 select-none bg-paper-warm/35 border-paper-deep/40"
    >
      <nav
        ref={navRef}
        id={id}
        aria-label={label}
        className="h-full overflow-y-auto overscroll-contain"
      >
        <ul className="space-y-0.5 px-2 py-1.5">
          {shownRows.map((row) => {
            const current = row.offset === currentOffset;
            const expanded = !folded.has(row.key);
            return (
              <li
                key={row.key}
                className={`flex min-w-0 items-center rounded-md ${current ? "bg-bamboo-mist" : ""}`}
                style={{ paddingInlineStart: (row.level - baseLevel) * 7 }}
              >
                {row.hasChildren ? (
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-label={t(
                      expanded
                        ? "markdown.collapseOutlineHeading"
                        : "markdown.expandOutlineHeading",
                      { heading: row.label },
                    )}
                    onClick={() => toggleFold(row.key)}
                    className="grid size-5 shrink-0 place-items-center rounded text-ink-faint hover:bg-bamboo-glow hover:text-bamboo focus-visible:outline-bamboo cursor-pointer"
                  >
                    <svg
                      aria-hidden="true"
                      width="12"
                      height="12"
                      viewBox="0 0 12 12"
                      fill="none"
                      className={
                        expanded
                          ? "rotate-90 motion-safe:transition-transform duration-150"
                          : "motion-safe:transition-transform duration-150"
                      }
                    >
                      <path
                        d="m4 2.5 3.5 3.5L4 9.5"
                        stroke="currentColor"
                        strokeWidth="1.4"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                ) : (
                  <span aria-hidden="true" className="w-5 shrink-0" />
                )}
                <button
                  ref={current ? activeRef : undefined}
                  type="button"
                  title={row.label}
                  aria-current={current ? "location" : undefined}
                  onClick={() => onJump(row.offset)}
                  className={`block min-w-0 flex-1 truncate rounded-md py-1 pe-2 text-start text-[12px] hover:bg-bamboo-mist hover:text-bamboo focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-bamboo transition-colors duration-150 motion-reduce:transition-none cursor-pointer ${current ? "font-medium text-bamboo" : "text-ink-soft"}`}
                >
                  {row.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
      <div
        role="separator"
        aria-label={t("markdown.resizeOutline")}
        aria-orientation="vertical"
        aria-valuemin={MIN_WIDTH}
        aria-valuemax={MAX_WIDTH}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          const actualWidth = panelRef.current?.getBoundingClientRect().width ?? width;
          drag.current = { x: event.clientX, width: actualWidth };
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
        }}
        onPointerMove={(event) => {
          if (drag.current) resize(drag.current.width + event.clientX - drag.current.x);
        }}
        onLostPointerCapture={() => {
          if (!drag.current) return;
          drag.current = null;
          setDragging(false);
          saveWidth();
        }}
        onKeyDown={(event) => {
          const sizes: Record<string, number | undefined> = {
            ArrowLeft: width - 12,
            ArrowRight: width + 12,
            Home: MIN_WIDTH,
            End: MAX_WIDTH,
          };
          const next = sizes[event.key];
          if (next === undefined) return;
          event.preventDefault();
          resize(next);
          saveWidth();
        }}
        className={`absolute inset-y-0 -end-[1px] z-10 w-1.5 cursor-col-resize touch-none hover:bg-bamboo/25 focus-visible:bg-bamboo/25 focus-visible:outline-none ${dragging ? "bg-bamboo/35" : ""}`}
      />
    </aside>
  );
});
