import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { ViewMode } from "../settings/types";
import {
  findHeadingAtOffset,
  findHeadingInPreview,
  findPreviewLocation,
  readPreviewPosition,
  type OutlineDocument,
  type PreviewStructure,
} from "./outline";
import { measureTextareaLine, readEditorPosition, restoreEditorPosition } from "./scrollSync";

const OUTLINE_PREFERENCE = "markdown-outline-open";
const EMPTY_OUTLINE: OutlineDocument = { source: "", headings: [] };
type OutlinePositionSource = "editor" | "preview";
interface ViewPosition {
  noteId: string;
  offset: number;
  selection?: [start: number, end: number, direction: "forward" | "backward" | "none"];
  previewPending: boolean;
}

function previewTop(preview: HTMLElement, target: HTMLElement) {
  const top =
    preview.scrollTop +
    target.getBoundingClientRect().top -
    preview.getBoundingClientRect().top -
    preview.clientTop -
    12;
  return Math.min(Math.max(0, top), Math.max(0, preview.scrollHeight - preview.clientHeight));
}

export function useMarkdownNavigation({
  viewMode,
  noteId,
  followCaret,
  editorRef,
  previewRef,
  suppressScrollSync,
}: {
  viewMode: ViewMode;
  noteId: string | null;
  followCaret: boolean;
  editorRef: RefObject<HTMLTextAreaElement | null>;
  previewRef: RefObject<HTMLDivElement | null>;
  suppressScrollSync: () => void;
}) {
  const [outlineOpen, setOutlineOpen] = useState(() => {
    try {
      return localStorage.getItem(OUTLINE_PREFERENCE) !== "false";
    } catch {
      return true;
    }
  });
  const [outline, setOutline] = useState(EMPTY_OUTLINE);
  const [activeHeadingOffset, setActiveHeadingOffset] = useState<number | null>(null);
  const outlineRef = useRef(EMPTY_OUTLINE);
  const structureRef = useRef<PreviewStructure | null>(null);
  const outlineOpenRef = useRef(outlineOpen);
  outlineOpenRef.current = outlineOpen;
  const highlightSource = useRef<OutlinePositionSource>(viewMode === "edit" ? "editor" : "preview");
  const highlightFrame = useRef(0);
  const browsingSurface = useRef<OutlinePositionSource>(viewMode === "edit" ? "editor" : "preview");
  const pendingPosition = useRef<ViewPosition | null>(null);
  const requestedCaret = useRef(false);
  const caretFrame = useRef(0);
  const caretEnabled = viewMode === "split" && followCaret;

  function toggleOutline() {
    const next = !outlineOpen;
    setOutlineOpen(next);
    try {
      localStorage.setItem(OUTLINE_PREFERENCE, String(next));
    } catch {
      // The preference still applies to the open window.
    }
  }

  const scheduleHighlight = useCallback(
    (source: OutlinePositionSource) => {
      highlightSource.current = source;
      if (!outlineOpenRef.current || highlightFrame.current) return;
      highlightFrame.current = requestAnimationFrame(() => {
        highlightFrame.current = 0;
        if (!outlineOpenRef.current) return;
        if (highlightSource.current === "editor") {
          const editor = editorRef.current;
          const { source, headings } = outlineRef.current;
          if (!editor || editor.value !== source) return;
          const caret =
            editor.selectionDirection === "backward" ? editor.selectionStart : editor.selectionEnd;
          setActiveHeadingOffset(findHeadingAtOffset(headings, caret));
        } else {
          const preview = previewRef.current;
          const structure = structureRef.current;
          if (!preview || !structure) return;
          setActiveHeadingOffset(findHeadingInPreview(preview, structure.headingLocations));
        }
      });
    },
    [editorRef, previewRef],
  );

  const trackEditorScroll = useCallback(() => {
    browsingSurface.current = "editor";
  }, []);

  const trackPreviewScroll = useCallback(() => {
    browsingSurface.current = "preview";
    scheduleHighlight("preview");
  }, [scheduleHighlight]);

  const rememberViewPosition = useCallback(
    (nextMode: ViewMode) => {
      if (!noteId) return;
      const preview = previewRef.current;
      const structure = structureRef.current;
      const editor = editorRef.current;
      // A lazy preview can still be mounting after a quick mode change.
      const previous = pendingPosition.current?.noteId === noteId ? pendingPosition.current : null;
      const fromPreview =
        viewMode === "preview" || (viewMode === "split" && browsingSurface.current === "preview");
      const previewReady =
        preview &&
        structure &&
        (structure.locations.length === 0
          ? Boolean(preview.firstElementChild)
          : preview.contains(structure.locations[0].element));
      const offset =
        fromPreview && previewReady
          ? readPreviewPosition(preview, structure.locations)
          : previous?.previewPending && fromPreview
            ? previous.offset
            : editor
              ? readEditorPosition(editor)
              : 0;
      pendingPosition.current = {
        noteId,
        offset,
        selection:
          !fromPreview && editor
            ? [editor.selectionStart, editor.selectionEnd, editor.selectionDirection]
            : undefined,
        previewPending: nextMode !== "edit",
      };
    },
    [editorRef, noteId, previewRef, viewMode],
  );

  useLayoutEffect(() => {
    const position = pendingPosition.current;
    if (!position || position.noteId !== noteId) {
      pendingPosition.current = null;
      return;
    }
    const editor = editorRef.current;
    if (editor) {
      suppressScrollSync();
      editor.setSelectionRange(
        ...(position.selection ?? ([position.offset, position.offset, "none"] as const)),
      );
      restoreEditorPosition(editor, position.offset);
    }
    if (viewMode === "edit") pendingPosition.current = null;
  }, [editorRef, noteId, suppressScrollSync, viewMode]);

  const scheduleCaretSync = useCallback(() => {
    browsingSurface.current = "editor";
    scheduleHighlight("editor");
    if (!caretEnabled) return;
    requestedCaret.current = true;
    if (caretFrame.current) return;
    caretFrame.current = requestAnimationFrame(() => {
      caretFrame.current = 0;
      const editor = editorRef.current;
      const preview = previewRef.current;
      const structure = structureRef.current;
      if (
        !editor ||
        document.activeElement !== editor ||
        editor.selectionStart !== editor.selectionEnd
      ) {
        requestedCaret.current = false;
        return;
      }
      if (!preview || !structure || structure.source !== editor.value) return;
      requestedCaret.current = false;
      const target = findPreviewLocation(structure.locations, editor.selectionStart);
      if (!target || !preview.contains(target)) return;
      const top = previewTop(preview, target);
      if (Math.abs(preview.scrollTop - top) < 1) return;
      suppressScrollSync();
      preview.scrollTop = top;
    });
  }, [caretEnabled, editorRef, previewRef, scheduleHighlight, suppressScrollSync]);

  useEffect(() => {
    setActiveHeadingOffset(null);
    scheduleHighlight(viewMode === "edit" ? "editor" : "preview");
    return () => {
      cancelAnimationFrame(highlightFrame.current);
      highlightFrame.current = 0;
    };
  }, [noteId, viewMode, scheduleHighlight]);

  useEffect(() => {
    if (outlineOpen) scheduleHighlight(highlightSource.current);
  }, [outlineOpen, scheduleHighlight]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(caretFrame.current);
      caretFrame.current = 0;
      requestedCaret.current = false;
    };
  }, [noteId, caretEnabled]);

  const receiveEditorOutline = useCallback(
    (document: OutlineDocument) => {
      outlineRef.current = document;
      setOutline(document);
      scheduleHighlight("editor");
    },
    [scheduleHighlight],
  );

  const receivePreviewStructure = useCallback(
    (structure: PreviewStructure) => {
      outlineRef.current = structure;
      structureRef.current = structure;
      setOutline(structure);
      const position = pendingPosition.current;
      const preview = previewRef.current;
      if (position?.previewPending && position.noteId === noteId && preview) {
        const target = findPreviewLocation(structure.locations, position.offset);
        suppressScrollSync();
        preview.scrollTop = position.offset && target ? previewTop(preview, target) : 0;
        pendingPosition.current = null;
      }
      scheduleHighlight(highlightSource.current);
      if (requestedCaret.current) scheduleCaretSync();
    },
    [noteId, previewRef, scheduleCaretSync, scheduleHighlight, suppressScrollSync],
  );

  const jumpToHeading = useCallback(
    (offset: number) => {
      const editor = editorRef.current;
      const preview = previewRef.current;
      const structure = structureRef.current;
      if (editor && outline.source !== editor.value) return;
      setActiveHeadingOffset(offset);

      if (editor) {
        suppressScrollSync();
        editor.focus({ preventScroll: true });
        editor.setSelectionRange(offset, offset);
        editor.scrollTop = Math.max(0, measureTextareaLine(editor, offset) - 12);
      }
      if (!preview || structure?.source !== outline.source) return;
      const target = structure.headingLocations.find(
        (location) => location.offset === offset,
      )?.element;
      if (!target || !preview.contains(target)) return;
      const animate = !editor && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      preview.scrollTo({ top: previewTop(preview, target), behavior: animate ? "smooth" : "auto" });
    },
    [editorRef, outline.source, previewRef, suppressScrollSync],
  );

  return {
    outlineOpen,
    outline,
    activeHeadingOffset,
    toggleOutline,
    receiveEditorOutline,
    receivePreviewStructure,
    jumpToHeading,
    scheduleCaretSync,
    trackPreviewScroll,
    trackEditorScroll,
    rememberViewPosition,
  };
}
