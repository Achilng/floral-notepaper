import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { getErrorMessage } from "../features/notes/api";
import {
  createExplorerDir,
  createExplorerFile,
  deleteExplorerEntry,
  listExplorerDir,
  moveExplorerEntry,
  openExplorerPath,
  renameExplorerEntry,
  type ExplorerEntry,
} from "../features/explorer/api";
import { showToast } from "./Toast";

interface ExplorerPanelProps {
  rootPath: string;
  selectedPath: string | null;
  onChooseRoot: () => void;
  onClearRoot: () => void;
  onOpenTextFile: (path: string) => void;
  onEntryMoved: (oldPath: string, newPath: string) => void;
  onEntryDeleted: (path: string) => void;
}

type EditKind = "new-file" | "new-dir" | "rename";

interface EditState {
  kind: EditKind;
  parentPath: string;
  target?: ExplorerEntry;
  value: string;
}

interface MenuState {
  x: number;
  y: number;
  entry: ExplorerEntry | null;
  parentPath: string;
}

interface DragState {
  source: ExplorerEntry;
  x: number;
  y: number;
  overDir: string | null;
}

const SEP_RE = /[\\/]/;
const EDITABLE_TEXT_RE = /\.(md|markdown|txt)$/i;
const AUTO_REFRESH_MS = 2500;

function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, "");
  return trimmed.split(SEP_RE).pop() || path;
}

function normalizePath(path: string): string {
  return path.replace(/\\/g, "/");
}

function isSameOrInside(path: string, base: string): boolean {
  const normalizedPath = normalizePath(path);
  const normalizedBase = normalizePath(base);
  return normalizedPath === normalizedBase || normalizedPath.startsWith(`${normalizedBase}/`);
}

function sameEntries(left: ExplorerEntry[] | undefined, right: ExplorerEntry[]): boolean {
  return (
    left !== undefined &&
    left.length === right.length &&
    left.every(
      (entry, index) =>
        entry.path === right[index].path &&
        entry.name === right[index].name &&
        entry.isDir === right[index].isDir,
    )
  );
}

function FolderIcon({ open }: { open?: boolean }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 opacity-70"
      aria-hidden="true"
    >
      {open ? (
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H5.5a2 2 0 0 0-1.9 1.4L3 15V7Zm1.5 5h16l-1.7 6.2A2 2 0 0 1 16.9 20H5a2 2 0 0 1-2-2v-4.6a1.6 1.6 0 0 1 1.5-1.4Z" />
      ) : (
        <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
      )}
    </svg>
  );
}

function FileIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 opacity-60"
      aria-hidden="true"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="9"
      height="9"
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
      aria-hidden="true"
    >
      <path d="m4 2.5 3.5 3.5L4 9.5" />
    </svg>
  );
}

function ToolbarIconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="w-5 h-5 flex items-center justify-center rounded text-ink-ghost hover:text-bamboo hover:bg-bamboo-mist/60 transition-colors cursor-pointer"
    >
      {children}
    </button>
  );
}

export function ExplorerPanel({
  rootPath,
  selectedPath,
  onChooseRoot,
  onClearRoot,
  onOpenTextFile,
  onEntryMoved,
  onEntryDeleted,
}: ExplorerPanelProps) {
  const { t } = useTranslation();
  const [entriesByDir, setEntriesByDir] = useState<Record<string, ExplorerEntry[]>>({});
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(() => new Set());
  const [rootOpen, setRootOpen] = useState(true);
  const [loadingPaths, setLoadingPaths] = useState<Set<string>>(() => new Set());
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);

  const rootPathRef = useRef(rootPath);
  rootPathRef.current = rootPath;
  const entriesByDirRef = useRef(entriesByDir);
  entriesByDirRef.current = entriesByDir;
  const expandedDirsRef = useRef(expandedDirs);
  expandedDirsRef.current = expandedDirs;
  const menuRef = useRef<HTMLDivElement>(null);
  const dragInfoRef = useRef<{
    source: ExplorerEntry;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  const draggedRef = useRef(false);

  const loadDir = useCallback(async (dirPath: string | null) => {
    const currentRoot = rootPathRef.current;
    if (!currentRoot) return;
    const key = dirPath ?? currentRoot;
    setLoadingPaths((previous) => new Set(previous).add(key));
    try {
      const entries = await listExplorerDir(dirPath ?? undefined);
      if (rootPathRef.current !== currentRoot) return;
      setEntriesByDir((previous) =>
        sameEntries(previous[key], entries) ? previous : { ...previous, [key]: entries },
      );
      if (dirPath === null) setError(null);
    } catch (loadError) {
      if (dirPath === null && rootPathRef.current === currentRoot) {
        setError(getErrorMessage(loadError));
      }
    } finally {
      if (rootPathRef.current === currentRoot) {
        setLoadingPaths((previous) => {
          if (!previous.has(key)) return previous;
          const next = new Set(previous);
          next.delete(key);
          return next;
        });
      }
    }
  }, []);

  const refreshAll = useCallback(async () => {
    const currentRoot = rootPathRef.current;
    if (!currentRoot) return;
    try {
      const rootEntries = await listExplorerDir();
      if (rootPathRef.current !== currentRoot) return;
      setError(null);
      setEntriesByDir((previous) =>
        sameEntries(previous[currentRoot], rootEntries)
          ? previous
          : { ...previous, [currentRoot]: rootEntries },
      );
      for (const dirPath of expandedDirsRef.current) {
        try {
          const entries = await listExplorerDir(dirPath);
          if (rootPathRef.current !== currentRoot) return;
          setEntriesByDir((previous) =>
            sameEntries(previous[dirPath], entries)
              ? previous
              : { ...previous, [dirPath]: entries },
          );
        } catch {
          // 目录可能已被重命名或删除，收起并清理缓存
          setExpandedDirs((previous) => {
            if (!previous.has(dirPath)) return previous;
            const next = new Set(previous);
            next.delete(dirPath);
            return next;
          });
          setEntriesByDir((previous) => {
            if (!(dirPath in previous)) return previous;
            const next = { ...previous };
            delete next[dirPath];
            return next;
          });
        }
      }
    } catch (refreshError) {
      if (rootPathRef.current !== currentRoot) return;
      setError(getErrorMessage(refreshError));
      setEntriesByDir({});
    }
  }, []);

  useEffect(() => {
    setEntriesByDir({});
    setExpandedDirs(new Set());
    setLoadingPaths(new Set());
    setEditing(null);
    setMenu(null);
    setDrag(null);
    setError(null);
    if (!rootPath) return undefined;

    void refreshAll();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshAll();
    }, AUTO_REFRESH_MS);
    const handleFocus = () => void refreshAll();
    window.addEventListener("focus", handleFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", handleFocus);
    };
  }, [refreshAll, rootPath]);

  useEffect(() => {
    if (!menu) return undefined;
    const handlePointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenu(null);
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    const closeMenu = () => setMenu(null);
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleKey);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("blur", closeMenu);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKey);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("blur", closeMenu);
    };
  }, [menu]);

  const toggleDir = useCallback(
    (dirPath: string) => {
      const willExpand = !expandedDirsRef.current.has(dirPath);
      setExpandedDirs((previous) => {
        const next = new Set(previous);
        if (next.has(dirPath)) next.delete(dirPath);
        else next.add(dirPath);
        return next;
      });
      if (willExpand && !entriesByDirRef.current[dirPath]) void loadDir(dirPath);
    },
    [loadDir],
  );

  const openEntry = useCallback(
    async (entry: ExplorerEntry) => {
      if (entry.isDir) {
        toggleDir(entry.path);
        return;
      }
      if (EDITABLE_TEXT_RE.test(entry.name)) {
        onOpenTextFile(entry.path);
        return;
      }
      try {
        await openExplorerPath(entry.path);
      } catch (openError) {
        showToast(getErrorMessage(openError));
      }
    },
    [onOpenTextFile, toggleDir],
  );

  const startNew = useCallback(
    (parentPath: string, kind: "new-file" | "new-dir") => {
      setMenu(null);
      if (normalizePath(parentPath) === normalizePath(rootPathRef.current)) {
        setRootOpen(true);
      } else {
        setExpandedDirs((previous) => new Set(previous).add(parentPath));
        if (!entriesByDirRef.current[parentPath]) void loadDir(parentPath);
      }
      setEditing({ kind, parentPath, value: "" });
    },
    [loadDir],
  );

  const commitEdit = useCallback(async () => {
    const current = editing;
    if (!current) return;
    const name = current.value.trim();
    if (!name) {
      setEditing(null);
      return;
    }
    try {
      if (current.kind === "rename" && current.target) {
        if (name === current.target.name) {
          setEditing(null);
          return;
        }
        const renamed = await renameExplorerEntry(current.target.path, name);
        onEntryMoved(current.target.path, renamed.path);
        setEditing(null);
        await refreshAll();
        return;
      }
      if (current.kind === "new-file") {
        const created = await createExplorerFile(current.parentPath, name);
        setEditing(null);
        await loadDir(
          normalizePath(current.parentPath) === normalizePath(rootPathRef.current)
            ? null
            : current.parentPath,
        );
        if (EDITABLE_TEXT_RE.test(created.name)) onOpenTextFile(created.path);
        return;
      }
      await createExplorerDir(current.parentPath, name);
      setEditing(null);
      await loadDir(
        normalizePath(current.parentPath) === normalizePath(rootPathRef.current)
          ? null
          : current.parentPath,
      );
    } catch (editError) {
      showToast(getErrorMessage(editError));
    }
  }, [editing, loadDir, onEntryMoved, onOpenTextFile, refreshAll]);

  const deleteEntry = useCallback(
    async (entry: ExplorerEntry) => {
      setMenu(null);
      const confirmed = window.confirm(
        t("explorer.confirmDelete", {
          name: entry.name,
          defaultValue: "确认删除「{{name}}」？文件会移入回收站。",
        }),
      );
      if (!confirmed) return;
      try {
        await deleteExplorerEntry(entry.path);
        onEntryDeleted(entry.path);
        await refreshAll();
      } catch (deleteError) {
        showToast(getErrorMessage(deleteError));
      }
    },
    [onEntryDeleted, refreshAll, t],
  );

  const copyPath = useCallback(
    async (path: string) => {
      try {
        await navigator.clipboard.writeText(path);
        showToast(t("explorer.copiedPath", { defaultValue: "已复制路径" }), "info");
      } catch (copyError) {
        showToast(getErrorMessage(copyError));
      }
    },
    [t],
  );

  const revealEntry = useCallback(async (path: string) => {
    try {
      await revealItemInDir(path);
    } catch (revealError) {
      showToast(getErrorMessage(revealError));
    }
  }, []);

  const performMove = useCallback(
    async (source: ExplorerEntry, targetDir: string) => {
      if (normalizePath(source.path) === normalizePath(targetDir)) return;
      if (source.isDir && isSameOrInside(targetDir, source.path)) return;
      try {
        const moved = await moveExplorerEntry(source.path, targetDir);
        onEntryMoved(source.path, moved.path);
        if (normalizePath(targetDir) !== normalizePath(rootPathRef.current)) {
          setExpandedDirs((previous) => new Set(previous).add(targetDir));
        }
        await refreshAll();
      } catch (moveError) {
        showToast(getErrorMessage(moveError));
      }
    },
    [onEntryMoved, refreshAll],
  );

  const beginPointerDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, entry: ExplorerEntry) => {
      if (event.button !== 0) return;
      if ((event.target as HTMLElement).closest("button,input")) return;
      const startX = event.clientX;
      const startY = event.clientY;
      dragInfoRef.current = { source: entry, startX, startY, active: false };

      const cleanup = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
      };
      const onMove = (moveEvent: PointerEvent) => {
        const info = dragInfoRef.current;
        if (!info) return;
        if (!info.active) {
          if (Math.hypot(moveEvent.clientX - info.startX, moveEvent.clientY - info.startY) < 5) {
            return;
          }
          info.active = true;
          draggedRef.current = true;
        }
        const target = document
          .elementFromPoint(moveEvent.clientX, moveEvent.clientY)
          ?.closest<HTMLElement>("[data-explorer-drop-dir]");
        setDrag({
          source: info.source,
          x: moveEvent.clientX,
          y: moveEvent.clientY,
          overDir: target?.dataset.explorerDropDir ?? null,
        });
      };
      const onUp = (upEvent: PointerEvent) => {
        cleanup();
        const info = dragInfoRef.current;
        dragInfoRef.current = null;
        setDrag(null);
        if (!info?.active) return;
        const target = document
          .elementFromPoint(upEvent.clientX, upEvent.clientY)
          ?.closest<HTMLElement>("[data-explorer-drop-dir]");
        const targetDir = target?.dataset.explorerDropDir;
        if (targetDir) void performMove(info.source, targetDir);
        window.setTimeout(() => {
          draggedRef.current = false;
        }, 0);
      };
      const onCancel = () => {
        cleanup();
        dragInfoRef.current = null;
        draggedRef.current = false;
        setDrag(null);
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
    },
    [performMove],
  );

  const openMenu = useCallback(
    (event: React.MouseEvent, entry: ExplorerEntry | null, parentPath: string) => {
      event.preventDefault();
      event.stopPropagation();
      setMenu({
        x: Math.min(event.clientX, window.innerWidth - 190),
        y: Math.min(event.clientY, window.innerHeight - 230),
        entry,
        parentPath,
      });
    },
    [],
  );

  const renderInlineEditor = (depth: number) => {
    if (!editing) return null;
    const handleKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void commitEdit();
      } else if (event.key === "Escape") {
        event.preventDefault();
        setEditing(null);
      }
    };
    return (
      <div style={{ paddingLeft: 8 + depth * 14 }} className="px-1 py-0.5">
        <input
          type="text"
          autoFocus
          value={editing.value}
          onChange={(event) => setEditing({ ...editing, value: event.target.value })}
          onKeyDown={handleKeyDown}
          onBlur={() => setEditing(null)}
          placeholder={t("explorer.namePlaceholder", { defaultValue: "输入名称…" })}
          className="w-full h-6 px-2 rounded-md text-[12px] font-body text-ink bg-cloud border border-bamboo/40 outline-none placeholder:text-ink-ghost/60"
        />
      </div>
    );
  };

  const renderEntries = (parentPath: string, entries: ExplorerEntry[], depth: number) =>
    entries.map((entry) => {
      const isExpanded = entry.isDir && expandedDirs.has(entry.path);
      const isSelected = selectedPath === entry.path;
      const isDropTarget = drag?.overDir === entry.path && drag.source.path !== entry.path;
      const childEntries = entriesByDir[entry.path];
      const isRenaming = editing?.kind === "rename" && editing.target?.path === entry.path;

      return (
        <div key={entry.path}>
          {isRenaming ? (
            renderInlineEditor(depth)
          ) : (
            <div
              role="button"
              tabIndex={0}
              data-explorer-drop-dir={entry.isDir ? entry.path : parentPath}
              onPointerDown={(event) => beginPointerDrag(event, entry)}
              onClick={() => {
                if (draggedRef.current) {
                  draggedRef.current = false;
                  return;
                }
                void openEntry(entry);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  void openEntry(entry);
                }
              }}
              onContextMenu={(event) => openMenu(event, entry, parentPath)}
              className={`flex items-center gap-1.5 py-1 pr-2 rounded-lg cursor-pointer select-none transition-colors ${
                isSelected
                  ? "bg-bamboo-mist/70 text-bamboo"
                  : isDropTarget
                    ? "bg-bamboo/15 ring-1 ring-bamboo/30 text-bamboo"
                    : "text-ink-soft hover:bg-paper-warm/70"
              }`}
              style={{ paddingLeft: 8 + depth * 14 }}
              title={entry.name}
            >
              {entry.isDir ? (
                <>
                  <ChevronIcon open={isExpanded} />
                  <FolderIcon open={isExpanded} />
                </>
              ) : (
                <>
                  <span className="w-[9px] shrink-0" aria-hidden="true" />
                  <FileIcon />
                </>
              )}
              <span className="min-w-0 flex-1 truncate text-[12px] font-body">{entry.name}</span>
            </div>
          )}
          {entry.isDir && isExpanded && (
            <div>
              {childEntries ? (
                renderEntries(entry.path, childEntries, depth + 1)
              ) : loadingPaths.has(entry.path) ? (
                <div
                  style={{ paddingLeft: 8 + (depth + 1) * 14 }}
                  className="px-2 py-1 text-[11px] text-ink-ghost"
                >
                  {t("explorer.loading", { defaultValue: "加载中…" })}
                </div>
              ) : null}
              {editing && editing.kind !== "rename" && editing.parentPath === entry.path
                ? renderInlineEditor(depth + 1)
                : null}
            </div>
          )}
        </div>
      );
    });

  const renderMenuButton = (label: string, action: () => void, tone?: "danger") => (
    <button
      key={label}
      type="button"
      onClick={() => {
        setMenu(null);
        action();
      }}
      className={`w-full text-left px-3 py-1.5 text-[11.5px] transition-colors cursor-pointer ${
        tone === "danger"
          ? "text-red-400 hover:bg-danger-bg"
          : "text-ink-soft hover:text-bamboo hover:bg-bamboo-mist/50"
      }`}
    >
      {label}
    </button>
  );

  if (!rootPath) {
    return (
      <div className="mx-1 mb-2 rounded-xl border border-dashed border-paper-deep/60 bg-paper-warm/30 px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[11px] font-body text-ink-faint">
            <FolderIcon />
            {t("explorer.title", { defaultValue: "资源管理器" })}
          </span>
          <button
            type="button"
            onClick={onChooseRoot}
            className="h-6 px-2 rounded-md border border-paper-deep/45 text-[10.5px] text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/50 transition-colors cursor-pointer whitespace-nowrap"
          >
            {t("explorer.chooseRoot", { defaultValue: "选择目录" })}
          </button>
        </div>
        <p className="mt-1.5 text-[10.5px] leading-relaxed text-ink-ghost">
          {t("explorer.emptyHint", { defaultValue: "选择文件夹后可在此浏览和管理文件" })}
        </p>
      </div>
    );
  }

  const rootEntries = entriesByDir[rootPath];
  const rootIsDropTarget =
    drag?.overDir === rootPath && normalizePath(drag.source.path) !== normalizePath(rootPath);
  const rootBaseName = baseName(rootPath);

  return (
    <div data-explorer-drop-dir={rootPath} className="mb-1">
      <div
        className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg group/explorer transition-colors ${
          rootIsDropTarget
            ? "bg-bamboo/15 border border-bamboo/40 ring-1 ring-bamboo/20"
            : "bg-bamboo/8 border border-bamboo/15"
        } ${rootOpen ? "rounded-b-none" : ""}`}
        onClick={() => setRootOpen((open) => !open)}
        onContextMenu={(event) => openMenu(event, null, rootPath)}
      >
        <ChevronIcon open={rootOpen} />
        <FolderIcon open={rootOpen} />
        <span
          className="min-w-0 flex-1 truncate text-[12px] font-medium text-ink-soft"
          title={rootPath}
        >
          {rootBaseName}
        </span>
        <div className="flex items-center gap-0.5 shrink-0">
          <ToolbarIconButton
            label={t("explorer.newFile", { defaultValue: "新建文件" })}
            onClick={() => startNew(rootPath, "new-file")}
          >
            <svg
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M12 12v6M9 15h6" />
            </svg>
          </ToolbarIconButton>
          <ToolbarIconButton
            label={t("explorer.newFolder", { defaultValue: "新建文件夹" })}
            onClick={() => startNew(rootPath, "new-dir")}
          >
            <svg
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
              <path d="M12 11v5M9.5 13.5h5" />
            </svg>
          </ToolbarIconButton>
          <ToolbarIconButton
            label={t("explorer.refresh", { defaultValue: "刷新" })}
            onClick={() => void refreshAll()}
          >
            <svg
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </ToolbarIconButton>
          <ToolbarIconButton
            label={t("explorer.changeRoot", { defaultValue: "更换目录" })}
            onClick={onChooseRoot}
          >
            <svg
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
              <path d="m9 14 3-3 3 3M12 11v5" />
            </svg>
          </ToolbarIconButton>
          <ToolbarIconButton
            label={t("explorer.clearRoot", { defaultValue: "清除目录" })}
            onClick={onClearRoot}
          >
            <svg
              width="11"
              height="11"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </ToolbarIconButton>
        </div>
      </div>

      {rootOpen && (
        <div className="mt-0.5 space-y-0.5">
          {error ? (
            <div className="mx-1 rounded-lg border border-paper-deep/40 bg-paper-warm/40 px-2.5 py-2 text-[11px] text-ink-faint space-y-1.5">
              <p className="break-words">{error}</p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => void refreshAll()}
                  className="h-6 px-2 rounded-md border border-paper-deep/45 text-[10.5px] hover:text-bamboo hover:bg-bamboo-mist/50 cursor-pointer"
                >
                  {t("explorer.refresh", { defaultValue: "刷新" })}
                </button>
                <button
                  type="button"
                  onClick={onChooseRoot}
                  className="h-6 px-2 rounded-md border border-paper-deep/45 text-[10.5px] hover:text-bamboo hover:bg-bamboo-mist/50 cursor-pointer"
                >
                  {t("explorer.changeRoot", { defaultValue: "更换目录" })}
                </button>
              </div>
            </div>
          ) : rootEntries ? (
            <>
              {rootEntries.length === 0 &&
              !(editing && editing.kind !== "rename" && editing.parentPath === rootPath) ? (
                <div className="px-3 py-1.5 text-[11px] text-ink-ghost">
                  {t("explorer.emptyFolder", { defaultValue: "空文件夹" })}
                </div>
              ) : (
                renderEntries(rootPath, rootEntries, 0)
              )}
              {editing && editing.kind !== "rename" && editing.parentPath === rootPath
                ? renderInlineEditor(0)
                : null}
            </>
          ) : (
            <div className="px-3 py-1.5 text-[11px] text-ink-ghost">
              {t("explorer.loading", { defaultValue: "加载中…" })}
            </div>
          )}
        </div>
      )}

      {menu &&
        createPortal(
          <div
            ref={menuRef}
            style={{ left: menu.x, top: menu.y }}
            className="fixed z-[9999] min-w-[168px] py-1.5 bg-cloud/95 backdrop-blur-sm border border-paper-deep/50 rounded-lg shadow-lg select-none"
          >
            {menu.entry?.isDir &&
              renderMenuButton(t("explorer.newFile", { defaultValue: "新建文件" }), () =>
                startNew(menu.entry!.path, "new-file"),
              )}
            {menu.entry?.isDir &&
              renderMenuButton(t("explorer.newFolder", { defaultValue: "新建文件夹" }), () =>
                startNew(menu.entry!.path, "new-dir"),
              )}
            {!menu.entry && (
              <>
                {renderMenuButton(t("explorer.newFile", { defaultValue: "新建文件" }), () =>
                  startNew(rootPath, "new-file"),
                )}
                {renderMenuButton(t("explorer.newFolder", { defaultValue: "新建文件夹" }), () =>
                  startNew(rootPath, "new-dir"),
                )}
              </>
            )}
            {menu.entry && (
              <>
                {renderMenuButton(t("explorer.rename", { defaultValue: "重命名" }), () =>
                  setEditing({
                    kind: "rename",
                    parentPath: menu.parentPath,
                    target: menu.entry ?? undefined,
                    value: menu.entry?.name ?? "",
                  }),
                )}
                {renderMenuButton(
                  t("explorer.delete", { defaultValue: "删除" }),
                  () => void deleteEntry(menu.entry!),
                  "danger",
                )}
                {renderMenuButton(
                  t("explorer.copyPath", { defaultValue: "复制路径" }),
                  () => void copyPath(menu.entry!.path),
                )}
                {renderMenuButton(
                  t("explorer.reveal", { defaultValue: "在资源管理器中显示" }),
                  () => void revealEntry(menu.entry!.path),
                )}
              </>
            )}
            {!menu.entry && (
              <>
                {renderMenuButton(
                  t("explorer.refresh", { defaultValue: "刷新" }),
                  () => void refreshAll(),
                )}
                {renderMenuButton(
                  t("explorer.changeRoot", { defaultValue: "更换目录" }),
                  onChooseRoot,
                )}
                {renderMenuButton(
                  t("explorer.clearRoot", { defaultValue: "清除目录" }),
                  onClearRoot,
                )}
              </>
            )}
          </div>,
          document.body,
        )}

      {drag &&
        createPortal(
          <div
            style={{ left: drag.x + 12, top: drag.y + 10 }}
            className="fixed z-[9999] pointer-events-none max-w-[220px] px-2.5 py-1 rounded-md bg-cloud/95 border border-bamboo/40 shadow-md text-[12px] text-ink-soft truncate"
          >
            {drag.source.name}
          </div>,
          document.body,
        )}
    </div>
  );
}
