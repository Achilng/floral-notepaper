import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import type { ClipboardEventHandler, DragEventHandler, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import {
  createNote,
  deleteNote,
  getErrorMessage,
  getNote,
  listCategories,
  listNotes,
  updateNote,
} from "../features/notes/api";
import { exportMarkdownNote, importMarkdownNote } from "../features/importExport/api";
import type { Note, NoteMetadata } from "../features/notes/types";
import {
  countNoteChars,
  filterNotes,
  formatShortDate,
  formatTime,
  getDisplayTitle,
  groupNotesByCategory,
  metadataFromNote,
} from "../features/notes/noteUtils";
import { MarkdownPreviewLazy as MarkdownPreview } from "../features/markdown/MarkdownPreviewLazy";
import { useImageBaseDir } from "../features/images/useImageBaseDir";
import { useImagePaste } from "../features/images/useImagePaste";
import { getConfig } from "../features/settings/api";
import { useContainerWidth } from "../features/platform/useContainerWidth";
import { replaceAllMatches, replaceMatch, useTextSearch } from "../features/search/useTextSearch";
import { showToast } from "./Toast";
import { FindBar } from "./FindBar";

type MobileView = "list" | "editor";
type EditorMode = "edit" | "preview";
type SaveState = "idle" | "dirty" | "saving" | "saved" | "error";

const AUTO_SAVE_DELAY_MS = 900;

/**
 * 移动端「单屏状态机」：便签列表 → 点便签 → 编辑/预览 → 返回。
 *
 * 不依赖桌面多窗口路由（`?view=`），也不调用任何 `#[cfg(desktop)]` 的
 * 窗口 command（open_notepad_window / toggle_tile_window / 窗口控制 /
 * start_window_drag）。列表与编辑逻辑直接复用 notes 数据层与 noteUtils
 * 纯函数，预览复用懒加载的 MarkdownPreviewLazy。
 */
export function MobileApp() {
  const { t } = useTranslation();
  const [containerRef, isWide] = useContainerWidth<HTMLDivElement>(840);

  const [view, setView] = useState<MobileView>("list");
  const [editorMode, setEditorMode] = useState<EditorMode>("edit");
  const [notes, setNotes] = useState<NoteMetadata[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [isLoading, setIsLoading] = useState(true);
  const [fontSize, setFontSize] = useState(14);
  const [renderHtmlMarkdown, setRenderHtmlMarkdown] = useState(false);
  const [noteAutoSave, setNoteAutoSave] = useState(true);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  const titleRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const imageBaseDir = useImageBaseDir();

  // 竞态守卫：每次切换/加载/返回列表都自增，异步结果回来时若 token 已过期则丢弃，
  // 避免旧的 getNote 结果覆盖新选中的便签。
  const loadEpoch = useRef(0);

  // 保存快照与守卫用 ref，保证 debounce / 异步回调里读到的始终是最新值。
  const activeNoteIdRef = useRef(activeNoteId);
  activeNoteIdRef.current = activeNoteId;
  const titleValueRef = useRef(title);
  titleValueRef.current = title;
  const contentValueRef = useRef(content);
  contentValueRef.current = content;
  const saveStateRef = useRef(saveState);
  saveStateRef.current = saveState;
  const notesRef = useRef(notes);
  notesRef.current = notes;

  const replaceNoteMetadata = useCallback((note: Note) => {
    const metadata = metadataFromNote(note);
    setNotes((current) => {
      const exists = current.some((item) => item.id === metadata.id);
      const next = exists
        ? current.map((item) => (item.id === metadata.id ? metadata : item))
        : [metadata, ...current];
      return [...next].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
    });
  }, []);

  const refreshNotes = useCallback(async () => {
    const [loadedNotes, loadedCategories] = await Promise.all([listNotes(), listCategories()]);
    setNotes(loadedNotes);
    setCategories(loadedCategories);
    return loadedNotes;
  }, []);

  // 首次挂载：读取配置与笔记列表。
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setIsLoading(true);
      try {
        const [config, loadedNotes, loadedCategories] = await Promise.all([
          getConfig(),
          listNotes(),
          listCategories(),
        ]);
        if (cancelled) return;
        setFontSize(config.fontSize ?? 14);
        setRenderHtmlMarkdown(config.renderHtmlMarkdown ?? false);
        setNoteAutoSave(config.noteAutoSave ?? true);
        setNotes(loadedNotes);
        setCategories(loadedCategories);
      } catch (error) {
        if (!cancelled) showToast(getErrorMessage(error));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 后台（创建/更新/删除笔记）触发 notes-changed 时刷新列表。
  useEffect(() => {
    const unlisten = listen("notes-changed", () => {
      void refreshNotes().catch(() => undefined);
    });
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, [refreshNotes]);

  const applyNote = useCallback((note: Note) => {
    setActiveNoteId(note.id);
    setTitle(note.title);
    setContent(note.content);
    setSaveState("saved");
    setEditorMode("edit");
  }, []);

  const openNote = useCallback(
    async (id: string) => {
      const token = ++loadEpoch.current;
      setIsLoading(true);
      try {
        const note = await getNote(id);
        if (loadEpoch.current !== token) return;
        applyNote(note);
        setView("editor");
      } catch (error) {
        if (loadEpoch.current === token) showToast(getErrorMessage(error));
      } finally {
        if (loadEpoch.current === token) setIsLoading(false);
      }
    },
    [applyNote],
  );

  const saveCurrent = useCallback(
    async (force = false): Promise<boolean> => {
      if (!force && saveStateRef.current !== "dirty") return true;
      const id = activeNoteIdRef.current;
      if (!id) return false;

      const titleSnapshot = titleValueRef.current;
      const contentSnapshot = contentValueRef.current;
      const category = notesRef.current.find((note) => note.id === id)?.category ?? "";
      const stillCurrent = () => activeNoteIdRef.current === id;

      saveStateRef.current = "saving";
      setSaveState("saving");
      try {
        const note = await updateNote(id, {
          title: titleSnapshot,
          content: contentSnapshot,
          category,
        });
        replaceNoteMetadata(note);
        const changed =
          titleValueRef.current !== titleSnapshot || contentValueRef.current !== contentSnapshot;
        const next: SaveState = changed ? "dirty" : "saved";
        if (stillCurrent()) {
          saveStateRef.current = next;
          setSaveState(next);
        }
        return true;
      } catch (error) {
        if (stillCurrent()) {
          saveStateRef.current = "error";
          setSaveState("error");
        }
        showToast(getErrorMessage(error));
        return false;
      }
    },
    [replaceNoteMetadata],
  );

  const markDirty = useCallback(() => {
    if (!activeNoteIdRef.current) return;
    saveStateRef.current = "dirty";
    setSaveState("dirty");
  }, []);

  const handleNewNote = useCallback(async () => {
    try {
      const note = await createNote({ title: "", content: "", category: "" });
      replaceNoteMetadata(note);
      applyNote(note);
      setView("editor");
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  }, [replaceNoteMetadata, applyNote]);

  const handleBack = useCallback(async () => {
    await saveCurrent();
    loadEpoch.current += 1;
    setView("list");
    setActiveNoteId(null);
    setTitle("");
    setContent("");
    setSaveState("idle");
    setDeleteConfirm(false);
    await refreshNotes().catch(() => undefined);
  }, [saveCurrent, refreshNotes]);

  const handleDelete = useCallback(async () => {
    const id = activeNoteIdRef.current;
    if (!id) return;
    try {
      await deleteNote(id);
      loadEpoch.current += 1;
      await refreshNotes();
      setView("list");
      setActiveNoteId(null);
      setTitle("");
      setContent("");
      setSaveState("idle");
      setDeleteConfirm(false);
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  }, [refreshNotes]);

  const handleImportMarkdown = useCallback(async () => {
    try {
      const note = await importMarkdownNote("");
      if (!note) return;
      replaceNoteMetadata(note);
      applyNote(note);
      setView("editor");
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  }, [replaceNoteMetadata, applyNote]);

  const handleExportMarkdown = useCallback(async () => {
    const id = activeNoteIdRef.current;
    if (!id) return;
    try {
      const saved = await saveCurrent(true);
      if (!saved) return;
      await exportMarkdownNote({ id, title: titleValueRef.current });
    } catch (error) {
      showToast(getErrorMessage(error));
    }
  }, [saveCurrent]);

  const ensureNoteSaved = useCallback(async (): Promise<string | null> => {
    if (activeNoteIdRef.current) return activeNoteIdRef.current;
    try {
      const note = await createNote({ title: "", content: "", category: "" });
      replaceNoteMetadata(note);
      activeNoteIdRef.current = note.id;
      setActiveNoteId(note.id);
      setSaveState("saved");
      return note.id;
    } catch {
      return null;
    }
  }, [replaceNoteMetadata]);

  const { handlePaste, handleDrop, handleDragOver } = useImagePaste({
    noteId: activeNoteId,
    textareaRef: contentRef,
    setContent,
    markDirty,
    onEnsureNoteSaved: ensureNoteSaved,
    onError: showToast,
    t,
  });

  // 编辑时防抖自动保存。
  useEffect(() => {
    if (view !== "editor" || !activeNoteId || saveState !== "dirty" || !noteAutoSave) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      void saveCurrent();
    }, AUTO_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [activeNoteId, content, noteAutoSave, saveCurrent, saveState, title, view]);

  // 打字时预览用延迟值，连续输入期间预览渲染让位于输入框响应。
  const deferredContent = useDeferredValue(content);

  const filteredNotes = useMemo(() => filterNotes(notes, searchQuery), [notes, searchQuery]);
  const categoryGroups = useMemo(
    () => groupNotesByCategory(filteredNotes, categories),
    [filteredNotes, categories],
  );

  const saveStateLabel: Record<SaveState, string> = useMemo(
    () => ({
      idle: t("common.untitledNote", { defaultValue: "未选择" }),
      dirty: t("common.unsaved", { defaultValue: "未保存" }),
      saving: t("common.saving", { defaultValue: "保存中…" }),
      saved: t("common.saved", { defaultValue: "已保存" }),
      error: t("common.saveFailed", { defaultValue: "保存失败" }),
    }),
    [t],
  );

  const charCount = useMemo(() => countNoteChars(deferredContent), [deferredContent]);

  const listScreen = (
    <ListScreen
      isLoading={isLoading}
      searchQuery={searchQuery}
      onSearchChange={setSearchQuery}
      categoryGroups={categoryGroups}
      noteCount={filteredNotes.length}
      onImport={() => void handleImportMarkdown()}
      onNewNote={() => void handleNewNote()}
      onOpenNote={(id) => void openNote(id)}
    />
  );

  const editorScreen = activeNoteId ? (
    <EditorScreen
      editorMode={editorMode}
      onEditorModeChange={setEditorMode}
      title={title}
      content={content}
      deferredContent={deferredContent}
      charCount={charCount}
      saveState={saveState}
      saveStateLabel={saveStateLabel[saveState]}
      deleteConfirm={deleteConfirm}
      isLoading={isLoading}
      fontSize={fontSize}
      renderHtml={renderHtmlMarkdown}
      imageBaseDir={imageBaseDir ?? undefined}
      isWide={isWide}
      onBack={() => void handleBack()}
      onSave={() => void saveCurrent(true)}
      onExport={() => void handleExportMarkdown()}
      onDelete={() => void handleDelete()}
      onTitleChange={(value) => {
        setTitle(value);
        markDirty();
      }}
      onContentChange={(value) => {
        setContent(value);
        markDirty();
      }}
      onPreviewContentChange={(value) => {
        setContent(value);
        markDirty();
      }}
      onDeleteConfirm={() => setDeleteConfirm(true)}
      onDeleteCancel={() => setDeleteConfirm(false)}
      titleRef={titleRef}
      contentRef={contentRef}
      onPaste={handlePaste}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
    />
  ) : (
    <div className="flex-1 min-w-0 h-full flex items-center justify-center text-ink-faint text-sm">
      {t("common.untitledNote", { defaultValue: "未选择" })}
    </div>
  );

  return (
    <div
      ref={containerRef}
      className="w-full h-full flex flex-col bg-paper overflow-hidden"
      style={{ containerType: "inline-size" }}
    >
      {isWide ? (
        <div className="flex flex-row w-full h-full">
          <div className="w-[300px] shrink-0 h-full border-r border-paper-deep/40 overflow-y-auto">
            {listScreen}
          </div>
          <div className="flex-1 min-w-0 h-full flex flex-col">{editorScreen}</div>
        </div>
      ) : view === "list" ? (
        listScreen
      ) : (
        editorScreen
      )}
    </div>
  );
}

interface ListScreenProps {
  isLoading: boolean;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  categoryGroups: ReturnType<typeof groupNotesByCategory>;
  noteCount: number;
  onImport: () => void;
  onNewNote: () => void;
  onOpenNote: (id: string) => void;
}

function ListScreen({
  isLoading,
  searchQuery,
  onSearchChange,
  categoryGroups,
  noteCount,
  onImport,
  onNewNote,
  onOpenNote,
}: ListScreenProps) {
  const { t } = useTranslation();

  return (
    <>
      <header
        className="flex items-center justify-between px-4 h-12 shrink-0 border-b border-paper-deep/40 bg-paper/80"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <span className="text-[17px] font-serif font-medium text-ink tracking-wide">花笺</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onImport}
            className="w-9 h-9 flex items-center justify-center rounded-full text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 active:scale-95 transition-all"
            aria-label={t("main.sidebar.importMarkdown", { defaultValue: "导入 Markdown" })}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 3v12" />
              <path d="m7 10 5 5 5-5" />
              <path d="M5 21h14" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onNewNote}
            className="w-9 h-9 flex items-center justify-center rounded-full text-cloud bg-bamboo hover:bg-bamboo-light active:scale-95 transition-all"
            aria-label={t("main.sidebar.newNote", { defaultValue: "新建笔记" })}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </button>
        </div>
      </header>

      <div className="px-3 pt-3 pb-2 shrink-0">
        <div className="flex items-center gap-2 px-2.5 h-9 rounded-lg bg-paper-warm/80 border border-paper-deep/40 focus-within:border-bamboo/40 focus-within:bg-cloud transition-all">
          <svg
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            className="text-ink-ghost shrink-0"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t("main.sidebar.searchPlaceholder", { defaultValue: "搜索笔记…" })}
            className="flex-1 text-[14px] font-body text-ink placeholder:text-ink-ghost/60 bg-transparent"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              className="text-ink-ghost hover:text-ink-faint transition-colors"
              aria-label={t("main.sidebar.clearSearch", { defaultValue: "清空搜索" })}
            >
              <svg
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
              >
                <path d="M18 6L6 18M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>
      </div>

      <div className="px-5 pb-2 shrink-0 flex items-center justify-between">
        <span className="text-[11px] text-ink-ghost font-mono tracking-wider">
          {t("common.noteCount", { count: noteCount, defaultValue: "{{count}} 篇笔记" })}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-4">
        {isLoading ? (
          <div className="px-3 py-8 text-center text-[13px] text-ink-ghost">
            {t("common.loading", { defaultValue: "加载中…" })}
          </div>
        ) : categoryGroups.length === 0 ? (
          <div className="px-3 py-10 text-center text-[13px] text-ink-ghost leading-relaxed">
            {searchQuery
              ? t("main.search.noResults", { defaultValue: "没有匹配的笔记" })
              : t("main.search.empty", { defaultValue: "还没有笔记" })}
          </div>
        ) : (
          <div className="space-y-1">
            {categoryGroups.map((group) => (
              <div key={group.category || "__uncategorized__"} className="mb-1">
                {group.category && (
                  <div className="flex items-center gap-2 px-3 pt-2 pb-1">
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="text-bamboo/50 shrink-0"
                    >
                      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
                    </svg>
                    <span className="text-[12px] text-bamboo/70 font-medium">{group.category}</span>
                    <span className="text-[10px] text-bamboo/40 font-mono">
                      {group.notes.length}
                    </span>
                  </div>
                )}
                {group.notes.map((note) => (
                  <button
                    key={note.id}
                    type="button"
                    onClick={() => onOpenNote(note.id)}
                    className="w-full text-left rounded-xl px-3 py-2.5 transition-colors active:bg-bamboo-mist/60"
                  >
                    <div className="flex items-baseline justify-between mb-0.5">
                      <span className="text-[15px] font-display font-medium text-ink-soft truncate pr-2">
                        {getDisplayTitle(note, t)}
                      </span>
                      <span className="text-[11px] text-ink-ghost font-mono tabular-nums shrink-0">
                        {formatShortDate(note.updatedAt)}
                      </span>
                    </div>
                    <p className="text-[12px] text-ink-ghost leading-relaxed line-clamp-2">
                      {note.preview || t("common.blankNote", { defaultValue: "空白笔记" })}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[10px] text-ink-ghost/60 font-mono tabular-nums">
                        {formatTime(note.updatedAt)}
                      </span>
                      <span className="text-[10px] text-ink-ghost/40">·</span>
                      <span className="text-[10px] text-ink-ghost/60 font-mono tabular-nums">
                        {t("common.wordCount", {
                          count: note.wordCount,
                          defaultValue: "{{count}} 字",
                        })}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

interface EditorScreenProps {
  editorMode: EditorMode;
  onEditorModeChange: (mode: EditorMode) => void;
  title: string;
  content: string;
  deferredContent: string;
  charCount: number;
  saveState: SaveState;
  saveStateLabel: string;
  deleteConfirm: boolean;
  isLoading: boolean;
  fontSize: number;
  renderHtml: boolean;
  imageBaseDir?: string;
  isWide: boolean;
  onBack: () => void;
  onSave: () => void;
  onExport: () => void;
  onDelete: () => void;
  onTitleChange: (value: string) => void;
  onContentChange: (value: string) => void;
  onPreviewContentChange: (value: string) => void;
  onDeleteConfirm: () => void;
  onDeleteCancel: () => void;
  titleRef: RefObject<HTMLInputElement | null>;
  contentRef: RefObject<HTMLTextAreaElement | null>;
  onPaste: ClipboardEventHandler<HTMLTextAreaElement>;
  onDrop: DragEventHandler<HTMLTextAreaElement>;
  onDragOver: DragEventHandler<HTMLTextAreaElement>;
}

function EditorScreen({
  editorMode,
  onEditorModeChange,
  title,
  content,
  deferredContent,
  charCount,
  saveState,
  saveStateLabel,
  deleteConfirm,
  isLoading,
  fontSize,
  renderHtml,
  imageBaseDir,
  isWide,
  onBack,
  onSave,
  onExport,
  onDelete,
  onTitleChange,
  onContentChange,
  onPreviewContentChange,
  onDeleteConfirm,
  onDeleteCancel,
  titleRef,
  contentRef,
  onPaste,
  onDrop,
  onDragOver,
}: EditorScreenProps) {
  const { t } = useTranslation();
  const find = useTextSearch(content, contentRef);
  const [replacement, setReplacement] = useState("");

  const handleReplace = () => {
    const match = find.matches[find.currentIndex];
    if (!match) return;
    commitEdit(replaceMatch(content, match, replacement), { forcePush: true });
  };

  const handleReplaceAll = () => {
    commitEdit(replaceAllMatches(content, find.query, replacement), { forcePush: true });
    find.close();
  };

  const pendingCursorRef = useRef<number | null>(null);
  const undoStackRef = useRef<{ content: string; cursor: number }[]>([]);
  const redoStackRef = useRef<{ content: string; cursor: number }[]>([]);
  const composingRef = useRef(false);
  const lastEditTimeRef = useRef(0);
  const lastCursorRef = useRef(0);
  const strikeGuardRef = useRef(0);
  const boldGuardRef = useRef(0);
  const italicGuardRef = useRef(0);

  // 统一编辑入口：非 undo/redo 触发时 push undo（连续打字 500ms 合并，按钮 forcePush 不合并）
  const commitEdit = (next: string, opts?: { forcePush?: boolean; cursor?: number }) => {
    const now = Date.now();
    const merged = !opts?.forcePush && now - lastEditTimeRef.current < 500;
    if (!merged) {
      undoStackRef.current.push({ content, cursor: lastCursorRef.current });
      if (undoStackRef.current.length > 100) undoStackRef.current.shift();
      redoStackRef.current = [];
    }
    lastEditTimeRef.current = now;
    lastCursorRef.current = opts?.cursor ?? next.length;
    onContentChange(next);
  };

  // textarea 输入入口：IME 组合期间不 push，避免拼音中间态进栈
  const handleContentInput = (value: string) => {
    if (composingRef.current) {
      onContentChange(value);
      return;
    }
    commitEdit(value, { cursor: contentRef.current?.selectionStart ?? value.length });
  };

  const handleUndo = () => {
    const prev = undoStackRef.current.pop();
    if (prev == null) return;
    redoStackRef.current.push({ content, cursor: lastCursorRef.current });
    lastEditTimeRef.current = Date.now();
    lastCursorRef.current = prev.cursor;
    pendingCursorRef.current = prev.cursor;
    onContentChange(prev.content);
  };

  const handleRedo = () => {
    const next = redoStackRef.current.pop();
    if (next == null) return;
    undoStackRef.current.push({ content, cursor: lastCursorRef.current });
    lastEditTimeRef.current = Date.now();
    lastCursorRef.current = next.cursor;
    pendingCursorRef.current = next.cursor;
    onContentChange(next.content);
  };

  const insertStrikethrough = () => {
    const now = Date.now();
    if (now - strikeGuardRef.current < 300) return;
    strikeGuardRef.current = now;
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;
    const selected = content.slice(start, end);
    const wrapped = `~~${selected}~~`;
    commitEdit(content.slice(0, start) + wrapped + content.slice(end), { forcePush: true });
    // 有选中文本 → 光标移到 wrapped 末尾；没选中 → 光标移到两个 ~~ 之间
    pendingCursorRef.current = selected ? start + wrapped.length : start + 2;
  };

  const insertBold = () => {
    const now = Date.now();
    if (now - boldGuardRef.current < 300) return;
    boldGuardRef.current = now;
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;
    const selected = content.slice(start, end);
    const wrapped = `**${selected}**`;
    commitEdit(content.slice(0, start) + wrapped + content.slice(end), { forcePush: true });
    // 有选中文本 → 光标移到 wrapped 末尾；没选中 → 光标移到两个 ** 之间
    pendingCursorRef.current = selected ? start + wrapped.length : start + 2;
  };

  const insertItalic = () => {
    const now = Date.now();
    if (now - italicGuardRef.current < 300) return;
    italicGuardRef.current = now;
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;
    const selected = content.slice(start, end);
    const wrapped = `*${selected}*`;
    commitEdit(content.slice(0, start) + wrapped + content.slice(end), { forcePush: true });
    // 有选中文本 → 光标移到 wrapped 末尾；没选中 → 光标移到两个 * 之间
    pendingCursorRef.current = selected ? start + wrapped.length : start + 1;
  };

  // 光标所在行的行首位置
  const lineStartOf = (pos: number) => content.lastIndexOf("\n", pos - 1) + 1;

  const insertHeading = () => {
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const ls = lineStartOf(start);
    commitEdit(content.slice(0, ls) + "# " + content.slice(ls), { forcePush: true });
    pendingCursorRef.current = start + 2;
  };

  const insertQuote = () => {
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const ls = lineStartOf(start);
    commitEdit(content.slice(0, ls) + "> " + content.slice(ls), { forcePush: true });
    pendingCursorRef.current = start + 2;
  };

  const insertDivider = () => {
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;
    const divider = "\n---\n";
    commitEdit(content.slice(0, start) + divider + content.slice(end), { forcePush: true });
    pendingCursorRef.current = start + divider.length;
  };

  const insertCode = () => {
    const ta = contentRef.current;
    if (!ta) return;
    const start = ta.selectionStart ?? 0;
    const end = ta.selectionEnd ?? start;
    const selected = content.slice(start, end);
    const wrapped = "```\n" + selected + "\n```";
    commitEdit(content.slice(0, start) + wrapped + content.slice(end), { forcePush: true });
    pendingCursorRef.current = selected ? start + wrapped.length : start + 4;
  };

  // 插入删除线后，等 content 更新（React 渲染）再把光标落到目标位置
  useEffect(() => {
    const cursor = pendingCursorRef.current;
    if (cursor == null) return;
    pendingCursorRef.current = null;
    lastCursorRef.current = cursor;
    const ta = contentRef.current;
    if (ta) {
      ta.focus();
      ta.setSelectionRange(cursor, cursor);
    }
  }, [content]);

  const saveStateColor =
    saveState === "error"
      ? "text-red-400"
      : saveState === "dirty"
        ? "text-amber-500/80"
        : "text-bamboo/70";

  return (
    <>
      <header
        className="flex items-center gap-2 px-2 h-12 shrink-0 border-b border-paper-deep/40 bg-paper/80"
        style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
      >
        <button
          type="button"
          onClick={onBack}
          className={`w-9 h-9 flex items-center justify-center rounded-lg text-ink-soft active:bg-paper-warm transition-colors ${isWide ? "hidden" : ""}`}
          aria-label={t("common.back", { defaultValue: "返回" })}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="15 18 9 12 15 6" />
          </svg>
        </button>
        <span className="flex-1 min-w-0 text-[15px] font-display font-medium text-ink truncate">
          {title.trim() || t("common.untitledNote", { defaultValue: "无标题笔记" })}
        </span>
        <span className={`text-[11px] font-mono tabular-nums shrink-0 ${saveStateColor}`}>
          {saveStateLabel}
        </span>
        <button
          type="button"
          onClick={onExport}
          className="w-9 h-9 flex items-center justify-center rounded-lg text-ink-ghost active:text-bamboo active:bg-bamboo-mist/60 transition-colors"
          aria-label={t("noteMenu.export", { defaultValue: "导出 Markdown" })}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 15V3" />
            <path d="m7 8 5-5 5 5" />
            <path d="M5 21h14" />
          </svg>
        </button>
        <button
          type="button"
          onClick={onDeleteConfirm}
          className="w-9 h-9 flex items-center justify-center rounded-lg text-ink-ghost active:text-red-400 active:bg-danger-bg transition-colors"
          aria-label={t("noteMenu.delete", { defaultValue: "删除笔记" })}
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polyline points="3,6 5,6 21,6" />
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
          </svg>
        </button>
      </header>

      {deleteConfirm && (
        <div className="flex items-center justify-between px-4 py-2 shrink-0 bg-danger-bg/60 border-b border-danger-bg">
          <span className="text-[13px] text-red-500">
            {t("main.editor.confirmDelete", { defaultValue: "确认删除？" })}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onDelete}
              className="px-3 h-7 rounded-md text-[12px] text-cloud bg-red-400 active:bg-red-500 transition-colors"
            >
              {t("common.delete", { defaultValue: "删除" })}
            </button>
            <button
              type="button"
              onClick={onDeleteCancel}
              className="px-3 h-7 rounded-md text-[12px] text-ink-faint active:bg-paper-warm transition-colors"
            >
              {t("common.cancel", { defaultValue: "取消" })}
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center gap-1 px-3 py-1.5 shrink-0 border-b border-paper-deep/30 bg-paper/40">
        <button
          type="button"
          onClick={() => onEditorModeChange("edit")}
          className={`px-4 py-1 rounded-full text-[12px] transition-all ${
            editorMode === "edit" ? "bg-bamboo text-cloud" : "text-ink-faint active:bg-paper-warm"
          }`}
        >
          {t("settings.defaultView.edit", { defaultValue: "编辑" })}
        </button>
        <button
          type="button"
          onClick={() => onEditorModeChange("preview")}
          className={`px-4 py-1 rounded-full text-[12px] transition-all ${
            editorMode === "preview"
              ? "bg-bamboo text-cloud"
              : "text-ink-faint active:bg-paper-warm"
          }`}
        >
          {t("settings.defaultView.preview", { defaultValue: "预览" })}
        </button>
        {editorMode === "edit" && (
          <>
            <button
              type="button"
              onClick={handleUndo}
              aria-label={t("main.editor.undoLabel", { defaultValue: "撤销" })}
              className="ml-auto w-7 h-7 flex items-center justify-center rounded-full text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 transition-all"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 7v6h6" />
                <path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13" />
              </svg>
            </button>
            <button
              type="button"
              onClick={handleRedo}
              aria-label={t("main.editor.redoLabel", { defaultValue: "重做" })}
              className="w-7 h-7 flex items-center justify-center rounded-full text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 transition-all"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 7v6h-6" />
                <path d="M3 17a9 9 0 0 1 9-9 9 9 0 0 1 6 2.3L21 13" />
              </svg>
            </button>
            <button
              type="button"
              onClick={insertBold}
              aria-label={t("main.toolbar.bold", { defaultValue: "粗体" })}
              className="w-7 h-7 flex items-center justify-center rounded-full text-[13px] font-bold text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 transition-all"
            >
              B
            </button>
            <button
              type="button"
              onClick={insertItalic}
              aria-label={t("main.toolbar.italic", { defaultValue: "斜体" })}
              className="w-7 h-7 flex items-center justify-center rounded-full text-[13px] italic font-serif text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 transition-all"
            >
              I
            </button>
            <button
              type="button"
              onClick={insertHeading}
              aria-label={t("main.toolbar.heading", { defaultValue: "标题" })}
              className="w-7 h-7 flex items-center justify-center rounded-full text-[13px] font-semibold text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 transition-all"
            >
              H
            </button>
            <button
              type="button"
              onClick={insertQuote}
              aria-label={t("main.toolbar.quote", { defaultValue: "引用" })}
              className="w-7 h-7 flex items-center justify-center rounded-full text-[13px] font-semibold text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 transition-all"
            >
              &gt;
            </button>
            <button
              type="button"
              onClick={insertDivider}
              aria-label={t("main.toolbar.hr", { defaultValue: "分割线" })}
              className="w-7 h-7 flex items-center justify-center rounded-full text-[13px] font-semibold text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 transition-all"
            >
              —
            </button>
            <button
              type="button"
              onClick={insertCode}
              aria-label={t("main.toolbar.code", { defaultValue: "代码" })}
              className="w-7 h-7 flex items-center justify-center rounded-full text-[11px] font-semibold text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 transition-all"
            >
              {"</>"}
            </button>
            <button
              type="button"
              onClick={insertStrikethrough}
              aria-label={t("main.toolbar.strikethrough", { defaultValue: "删除线" })}
              className="w-7 h-7 flex items-center justify-center rounded-full text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60 transition-all"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M16 4H9a3 3 0 0 0-2.83 4" />
                <path d="M14 12a4 4 0 0 1 0 8H6" />
                <line x1="4" x2="20" y1="12" y2="12" />
              </svg>
            </button>
            <button
              type="button"
              onClick={find.toggle}
              aria-label={t("find.open", { defaultValue: "查找" })}
              className={`w-7 h-7 flex items-center justify-center rounded-full transition-all ${
                find.isOpen
                  ? "text-bamboo bg-bamboo-mist/60"
                  : "text-ink-faint hover:text-bamboo hover:bg-bamboo-mist/60"
              }`}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.35-4.35" />
              </svg>
            </button>
          </>
        )}
      </div>

      {editorMode === "edit" ? (
        <div className="flex flex-col flex-1 min-h-0 bg-cloud">
          <input
            ref={titleRef}
            type="text"
            value={title}
            onChange={(event) => onTitleChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                contentRef.current?.focus();
              }
            }}
            placeholder={t("notepad.placeholder.title", { defaultValue: "标题（可选）" })}
            className="w-full px-4 pt-3 pb-2 font-display font-medium text-ink placeholder:text-ink-ghost/60 tracking-wide shrink-0"
            style={{ fontSize: `${fontSize + 2}px` }}
          />
          {find.isOpen && (
            <FindBar
              query={find.query}
              matchCount={find.matchCount}
              currentIndex={find.currentIndex}
              replacement={replacement}
              onQueryChange={find.setQuery}
              onReplacementChange={setReplacement}
              onFindPrev={find.findPrev}
              onFindNext={find.findNext}
              onReplace={handleReplace}
              onReplaceAll={handleReplaceAll}
              onClose={find.close}
            />
          )}
          <textarea
            ref={contentRef}
            data-tab-indent="true"
            value={content}
            onChange={(event) => handleContentInput(event.target.value)}
            onCompositionStart={() => {
              composingRef.current = true;
            }}
            onCompositionEnd={() => {
              composingRef.current = false;
            }}
            onPaste={onPaste}
            onDrop={onDrop}
            onDragOver={onDragOver}
            spellCheck={false}
            placeholder={t("main.editor.contentPlaceholder", { defaultValue: "开始写作……" })}
            className="w-full flex-1 min-h-0 px-4 pb-3 leading-relaxed text-ink-soft font-body placeholder:text-ink-ghost/50"
            style={{ fontSize: `${fontSize}px`, tabSize: `var(--tab-indent-size, 2)` }}
          />
          <div className="flex items-center justify-between px-4 py-2 border-t border-paper-deep/30 shrink-0 bg-paper/40">
            <span className="text-[11px] text-ink-ghost font-mono tabular-nums">
              {`${charCount} ${t("common.wordCountUnit", { defaultValue: "字" })}`}
            </span>
            <button
              type="button"
              onClick={onSave}
              disabled={isLoading || saveState === "saving"}
              className="px-5 py-1.5 text-[13px] text-cloud bg-bamboo hover:bg-bamboo-light active:bg-bamboo-light rounded-lg transition-all font-medium disabled:opacity-50"
            >
              {t("common.save", { defaultValue: "保存" })}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 pt-3 pb-6 bg-cloud">
          <MarkdownPreview
            content={deferredContent}
            onContentChange={onPreviewContentChange}
            fontSize={fontSize}
            renderHtml={renderHtml}
            imageBaseDir={imageBaseDir}
          />
        </div>
      )}
    </>
  );
}
