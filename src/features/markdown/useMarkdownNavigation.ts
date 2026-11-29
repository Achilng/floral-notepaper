import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { ViewMode } from "../settings/types";
import { findPreviewLocation, type OutlineDocument, type PreviewStructure } from "./outline";
import { measureTextareaLine } from "./scrollSync";

const OUTLINE_PREFERENCE = "markdown-outline-open";
const EMPTY_OUTLINE: OutlineDocument = { source: "", headings: [] };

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
  const structureRef = useRef<PreviewStructure | null>(null);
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

  const scheduleCaretSync = useCallback(() => {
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
  }, [caretEnabled, editorRef, previewRef, suppressScrollSync]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(caretFrame.current);
      caretFrame.current = 0;
      requestedCaret.current = false;
    };
  }, [noteId, caretEnabled]);

  const receivePreviewStructure = useCallback(
    (structure: PreviewStructure) => {
      structureRef.current = structure;
      setOutline(structure);
      if (requestedCaret.current) scheduleCaretSync();
    },
    [scheduleCaretSync],
  );

  const jumpToHeading = useCallback(
    (offset: number) => {
      const editor = editorRef.current;
      const preview = previewRef.current;
      const structure = structureRef.current;
      if (editor && outline.source !== editor.value) return;

      if (editor) {
        suppressScrollSync();
        editor.focus({ preventScroll: true });
        editor.setSelectionRange(offset, offset);
        editor.scrollTop = Math.max(0, measureTextareaLine(editor, offset) - 12);
      }
      if (!preview || structure?.source !== outline.source) return;
      const target = structure.locations.find(
        ({ element, offset: position }) =>
          position === offset && element.hasAttribute("data-markdown-heading"),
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
    toggleOutline,
    receiveEditorOutline: setOutline,
    receivePreviewStructure,
    jumpToHeading,
    scheduleCaretSync,
  };
}
