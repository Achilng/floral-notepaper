import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import { getConfig } from "../features/settings/api";
import type { AppConfig } from "../features/settings/types";
import { requestSurfaceAction } from "../features/windows/surfaceActions";
import { getTileContextMenuItems } from "../features/windows/tileContextMenu";
// Pure, CM6-free helper (safe in the eager bundle — does NOT pull the lazy editor chunk): the same
// empty-table skeleton the live editor inserts, so edit mode and live mode stay identical.
import { emptyTableSource } from "../features/markdown/liveEditor/tableModel";
import { POPUP_VIEWPORT_MARGIN, useViewportPopupPosition } from "./popupPosition";

interface MenuState {
  x: number;
  y: number;
  hasSelection: boolean;
  type: "edit" | "tile";
  /** Right-click landed inside an editable live-mode table cell → show the table menu. */
  inTable?: boolean;
  /** Right-click landed in the live editor (not a table) → offer "insert table". */
  inLiveEditor?: boolean;
  /** Right-click landed in the main markdown <textarea> (edit mode / notepad) → offer "insert table". */
  inMarkdownTextarea?: boolean;
}

const textareaSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

const TABLE_CELL_SELECTOR =
  '.cm-md-table-wrap th[contenteditable="true"], .cm-md-table-wrap td[contenteditable="true"]';

/**
 * Pure-DOM detection of an editable table cell (no CodeMirror import — the ContextMenu is in the
 * eager bundle and must not pull in the lazy editor chunk). The actual table edit is run by the
 * LiveEditor via a CustomEvent; here we only need the cell + its coordinates for menu state.
 */
type CellAlign = "left" | "center" | "right" | null;

/** A flyout-submenu entry (e.g. the table alignment group). */
interface MenuChild {
  label: string;
  action: () => void | Promise<void>;
  checked?: boolean;
}

function findTableCell(target: HTMLElement): {
  cell: HTMLElement;
  bodyRow: number;
  col: number;
  cols: number;
  /** The clicked column's current alignment (the widget mirrors it as inline text-align). */
  align: CellAlign;
} | null {
  const cell = target.closest<HTMLElement>(TABLE_CELL_SELECTOR);
  const row = cell?.parentElement;
  if (!cell || !row) return null;
  const col = Array.from(row.children).indexOf(cell);
  const isHeader = cell.tagName === "TH";
  const bodyRow = isHeader ? -1 : Array.from(row.parentElement?.children ?? []).indexOf(row);
  const cols = cell.closest(".cm-md-table-wrap")?.querySelectorAll("thead th").length ?? 0;
  const ta = cell.style.textAlign;
  const align: CellAlign = ta === "left" || ta === "center" || ta === "right" ? ta : null;
  return { cell, bodyRow, col, cols, align };
}

export function ContextMenuProvider({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [menuClosing, setMenuClosing] = useState(false);
  const { popupRef: menuRef, popupPosition: menuPosition } = useViewportPopupPosition(
    menu,
    menu?.type,
  );
  /** Open flyout submenu (e.g. the table "对齐" group): keyed by the parent item's label, anchored
   *  to the parent row's rect. Rendered as a SIBLING fixed panel — the main menu container has
   *  overflow-hidden (rounded corners), a nested flyout would be clipped. */
  const [subMenu, setSubMenu] = useState<{
    key: string;
    anchorLeft: number;
    x: number;
    y: number;
  } | null>(null);
  const subMenuRef = useRef<HTMLDivElement>(null);
  const editableTargetRef = useRef<HTMLInputElement | HTMLTextAreaElement | HTMLElement | null>(
    null,
  );
  // Table right-click context (resolved purely via DOM; commands run via CustomEvent → LiveEditor).
  const tableCellRef = useRef<HTMLElement | null>(null);
  const tableInfoRef = useRef<{
    bodyRow: number;
    col: number;
    cols: number;
    align: CellAlign;
  } | null>(null);
  const liveTargetRef = useRef<HTMLElement | null>(null);
  const clickPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const tileCtrlCloseRef = useRef(true);
  const tileContextMenuItems = useMemo(() => getTileContextMenuItems(t), [t]);

  useEffect(() => {
    getConfig()
      .then((c) => {
        tileCtrlCloseRef.current = c.tileCtrlClose ?? true;
      })
      .catch(() => {});
    const unlisten = listen<AppConfig>("config-changed", (event) => {
      tileCtrlCloseRef.current = event.payload.tileCtrlClose ?? true;
    });
    return () => {
      void unlisten.then((fn) => fn());
    };
  }, []);

  useEffect(() => {
    function handleContextMenu(event: MouseEvent) {
      const target = event.target as HTMLElement;
      const isEditable =
        target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable;
      const tileTarget = target.closest<HTMLElement>('[data-context-menu="tile"]');

      if (!isEditable && !tileTarget) {
        event.preventDefault();
        return;
      }

      event.preventDefault();

      if (tileTarget && event.ctrlKey && tileCtrlCloseRef.current) {
        requestSurfaceAction("close");
        return;
      }
      let selection = window.getSelection()?.toString() || "";
      if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
        selection = target.value.slice(target.selectionStart ?? 0, target.selectionEnd ?? 0);
      }

      const tableCell = isEditable ? findTableCell(target) : null;
      const liveEditor = isEditable ? target.closest<HTMLElement>(".cm-editor") : null;
      // The main markdown editors (edit mode + notepad) tag their <textarea> with data-tab-indent;
      // that distinguishes them from search / title / settings inputs, where "insert table" is noise.
      const markdownTextarea =
        target instanceof HTMLTextAreaElement && target.dataset.tabIndent === "true";

      if (tileTarget) {
        editableTargetRef.current = null;
        setMenuClosing(false);
        setMenu({
          x: event.clientX,
          y: event.clientY,
          hasSelection: false,
          type: "tile",
        });
        return;
      }

      editableTargetRef.current = target;
      tableCellRef.current = tableCell?.cell ?? null;
      tableInfoRef.current = tableCell
        ? {
            bodyRow: tableCell.bodyRow,
            col: tableCell.col,
            cols: tableCell.cols,
            align: tableCell.align,
          }
        : null;
      liveTargetRef.current = liveEditor ? target : null;
      clickPosRef.current = { x: event.clientX, y: event.clientY };
      setMenuClosing(false);
      setMenu({
        x: event.clientX,
        y: event.clientY,
        hasSelection: selection.length > 0,
        type: "edit",
        inTable: !!tableCell,
        inLiveEditor: !!liveEditor && !tableCell,
        inMarkdownTextarea: markdownTextarea,
      });
    }

    function handleClick() {
      setMenuClosing(true);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuClosing(true);
    }

    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("mousedown", handleClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("mousedown", handleClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // The flyout lives and dies with the menu; hide it the instant the menu starts closing.
  useEffect(() => {
    if (!menu || menuClosing) setSubMenu(null);
  }, [menu, menuClosing]);

  // Measured clamp for the flyout: overflowing right → flip to the parent's left; then clamp
  // vertically. Same layout-effect pattern as the main menu (no flicker, idempotent).
  useLayoutEffect(() => {
    if (!subMenu) return;
    const el = subMenuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const margin = 4;
    let { x, y } = subMenu;
    if (rect.width > 0 && x + rect.width > window.innerWidth - margin) {
      x = Math.max(margin, subMenu.anchorLeft - rect.width - 2);
    }
    if (rect.height > 0) {
      if (y + rect.height > window.innerHeight - margin)
        y = window.innerHeight - rect.height - margin;
      if (y < margin) y = margin;
    }
    if (x !== subMenu.x || y !== subMenu.y) {
      setSubMenu((prev) => (prev ? { ...prev, x, y } : prev));
    }
  }, [subMenu]);

  useEffect(() => {
    if (!menuClosing || !menu) return;
    const timer = window.setTimeout(() => {
      setMenu(null);
      setMenuClosing(false);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [menuClosing, menu]);

  const dismissMenu = useCallback(() => {
    setMenuClosing(true);
  }, []);

  const runCommand = async (command: string) => {
    const target = editableTargetRef.current;

    if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
      const start = target.selectionStart ?? 0;
      const end = target.selectionEnd ?? 0;
      const value = target.value;
      const selected = value.slice(start, end);
      const before = value.slice(0, start);
      const after = value.slice(end);

      target.focus();

      const nativeSetter = target instanceof HTMLTextAreaElement ? textareaSetter : inputSetter;
      const setValue = (newValue: string, cursorPos: number) => {
        nativeSetter?.call(target, newValue);
        target.selectionStart = target.selectionEnd = cursorPos;
        target.dispatchEvent(new Event("input", { bubbles: true }));
      };

      switch (command) {
        case "copy":
          if (selected) await writeText(selected);
          break;
        case "cut":
          if (selected) {
            await writeText(selected);
            setValue(before + after, start);
          }
          break;
        case "paste": {
          const text = await readText();
          setValue(before + text + after, start + text.length);
          break;
        }
        case "selectAll":
          target.select();
          break;
      }
    } else {
      target?.focus();
      if (command === "paste") {
        // execCommand("paste") is blocked in WKWebView (security) → silently no-ops. Read the
        // clipboard ourselves and insert as text (works in a contenteditable, e.g. a table cell).
        const text = await readText();
        if (text) document.execCommand("insertText", false, text);
      } else {
        document.execCommand(command);
      }
    }

    dismissMenu();
  };

  const runSurfaceAction = (action: (typeof tileContextMenuItems)[number]["action"]) => {
    requestSurfaceAction(action);
    dismissMenu();
  };

  const fireTableCommand = (command: string) => {
    tableCellRef.current?.dispatchEvent(
      new CustomEvent("live-table-command", { detail: { command }, bubbles: true }),
    );
    dismissMenu();
  };
  const fireInsertTable = () => {
    liveTargetRef.current?.dispatchEvent(
      new CustomEvent("live-insert-table", { detail: clickPosRef.current, bubbles: true }),
    );
    dismissMenu();
  };
  // Edit mode / notepad have no CM6 — insert the same empty-table skeleton straight into the
  // <textarea> at the caret. Uses the native value setter + a bubbling input event so React's
  // onChange (setContent + markDirty) fires, mirroring the paste path above.
  const insertTableIntoTextarea = () => {
    const target = editableTargetRef.current;
    if (!(target instanceof HTMLTextAreaElement)) return;
    const value = target.value;
    const start = target.selectionStart ?? value.length;
    const end = target.selectionEnd ?? start;
    const before = value.slice(0, start);
    // The table must start on its own line; add a leading newline unless we're already at line start.
    const lead = before.length > 0 && !before.endsWith("\n") ? "\n" : "";
    const table = emptyTableSource();
    // Blank separator after the table when non-blank content follows: GFM would otherwise absorb the
    // next line as a table row once the source is rendered in live/preview (same fix as the live
    // insert / exitTableBelow paths).
    const rest = value.slice(end);
    const trail = rest.length > 0 && !rest.startsWith("\n") ? "\n\n" : "\n";
    const inserted = lead + table + trail;
    target.focus();
    textareaSetter?.call(target, before + inserted + value.slice(end));
    // Drop the caret inside the first (empty) header cell, just past its "| " prefix.
    const caret = start + lead.length + 2;
    target.selectionStart = target.selectionEnd = caret;
    target.dispatchEvent(new Event("input", { bubbles: true }));
    dismissMenu();
  };

  const items = useMemo(() => {
    if (!menu) return [];
    if (menu.type === "tile") {
      return tileContextMenuItems.map((item) => ({
        label: item.label,
        shortcut: "",
        action: () => runSurfaceAction(item.action),
        disabled: false,
      }));
    }
    const cut = {
      label: t("contextMenu.edit.cut", { defaultValue: "剪切" }),
      shortcut: "Ctrl+X",
      action: () => runCommand("cut"),
      disabled: !menu.hasSelection,
    };
    const copy = {
      label: t("contextMenu.edit.copy", { defaultValue: "复制" }),
      shortcut: "Ctrl+C",
      action: () => runCommand("copy"),
      disabled: !menu.hasSelection,
    };
    const paste = {
      label: t("contextMenu.edit.paste", { defaultValue: "粘贴" }),
      shortcut: "Ctrl+V",
      action: () => runCommand("paste"),
      disabled: false,
    };
    const selectAll = {
      label: t("contextMenu.edit.selectAll", { defaultValue: "全选" }),
      shortcut: "Ctrl+A",
      action: () => runCommand("selectAll"),
      disabled: false,
    };
    const sep = { separator: true as const };

    if (menu.inTable) {
      const info = tableInfoRef.current;
      const ti = (label: string, command: string, disabled = false, danger = false) => ({
        label,
        shortcut: "",
        action: () => fireTableCommand(command),
        disabled,
        ...(danger ? { tone: "danger" as const } : {}),
      });
      return [
        copy,
        paste,
        sep,
        ti(
          t("contextMenu.table.insertRowAbove", { defaultValue: "在上方插入行" }),
          "insertRowAbove",
        ),
        ti(
          t("contextMenu.table.insertRowBelow", { defaultValue: "在下方插入行" }),
          "insertRowBelow",
        ),
        ti(t("contextMenu.table.insertColLeft", { defaultValue: "在左侧插入列" }), "insertColLeft"),
        ti(
          t("contextMenu.table.insertColRight", { defaultValue: "在右侧插入列" }),
          "insertColRight",
        ),
        sep,
        ti(
          t("contextMenu.table.deleteRow", { defaultValue: "删除本行" }),
          "deleteRow",
          (info?.bodyRow ?? -1) < 0,
        ),
        ti(
          t("contextMenu.table.deleteCol", { defaultValue: "删除本列" }),
          "deleteColumn",
          (info?.cols ?? 0) <= 1,
        ),
        sep,
        {
          label: t("contextMenu.table.align", { defaultValue: "对齐" }),
          shortcut: "",
          action: () => {},
          disabled: false,
          children: [
            {
              label: t("contextMenu.table.alignLeft", { defaultValue: "左对齐" }),
              action: () => fireTableCommand("alignLeft"),
              checked: info?.align === "left",
            },
            {
              label: t("contextMenu.table.alignCenter", { defaultValue: "居中" }),
              action: () => fireTableCommand("alignCenter"),
              checked: info?.align === "center",
            },
            {
              label: t("contextMenu.table.alignRight", { defaultValue: "右对齐" }),
              action: () => fireTableCommand("alignRight"),
              checked: info?.align === "right",
            },
          ],
        },
        ti(t("contextMenu.table.editSource", { defaultValue: "编辑源码" }), "editSource"),
        sep,
        ti(
          t("contextMenu.table.deleteTable", { defaultValue: "删除表格" }),
          "deleteTable",
          false,
          true,
        ),
      ];
    }

    const base: Array<
      | { separator: true }
      | { label: string; shortcut: string; action: () => void | Promise<void>; disabled: boolean }
    > = [cut, copy, paste, sep, selectAll];
    if (menu.inLiveEditor || menu.inMarkdownTextarea) {
      base.push(sep, {
        label: t("contextMenu.edit.insertTable", { defaultValue: "插入表格" }),
        shortcut: "",
        action: menu.inLiveEditor ? fireInsertTable : insertTableIntoTextarea,
        disabled: false,
      });
    }
    return base;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, runCommand, dismissMenu, t, tileContextMenuItems]);

  return (
    <>
      {children}
      {menu && (
        <div
          ref={menuRef}
          className={`fixed z-[9999] min-w-[152px] py-1.5 bg-cloud/95 backdrop-blur-sm border border-paper-deep/50 rounded-lg overflow-x-hidden overflow-y-auto select-none ${menuClosing ? "animate-menu-exit" : "animate-menu-enter"}`}
          style={{
            left: menuPosition?.x ?? menu.x,
            top: menuPosition?.y ?? menu.y,
            maxWidth: `calc(100vw - ${POPUP_VIEWPORT_MARGIN * 2}px)`,
            maxHeight: `calc(100vh - ${POPUP_VIEWPORT_MARGIN * 2}px)`,
          }}
          onMouseDown={(event) => {
            // preventDefault keeps focus (and thus the selection) on the underlying contenteditable
            // cell / field, so copy/cut act on the real selection instead of a collapsed one after
            // focus jumps to the menu button (WebKit clears the selection on contenteditable blur).
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          {items.map((item, index) => {
            if ("separator" in item) {
              return <div key={index} className="mx-2 my-1 h-px bg-paper-deep/40" />;
            }
            const children = "children" in item ? item.children : undefined;
            const openSub = (el: HTMLElement) => {
              const rect = el.getBoundingClientRect();
              setSubMenu({
                key: item.label,
                anchorLeft: rect.left,
                x: rect.right + 2,
                y: rect.top - 6,
              });
            };
            return (
              <button
                key={item.label}
                onClick={(event) => {
                  if (children) openSub(event.currentTarget);
                  else void item.action();
                }}
                onMouseEnter={(event) => {
                  // Hover opens a group's flyout; hovering any plain item closes it.
                  if (children) openSub(event.currentTarget);
                  else setSubMenu(null);
                }}
                disabled={item.disabled}
                className={`w-full flex items-center justify-between px-3 py-1.5 text-[12px] font-body transition-colors cursor-pointer disabled:text-ink-ghost/40 disabled:cursor-default disabled:hover:bg-transparent ${
                  "tone" in item && item.tone === "danger"
                    ? "text-red-400 hover:bg-danger-bg hover:text-red-500"
                    : "text-ink-soft hover:bg-bamboo-mist/60 hover:text-bamboo"
                }`}
              >
                <span>{item.label}</span>
                {children ? (
                  <span className="text-[10px] text-ink-ghost/60 ml-6">▸</span>
                ) : (
                  item.shortcut && (
                    <span className="text-[10px] text-ink-ghost/60 font-mono ml-6">
                      {item.shortcut}
                    </span>
                  )
                )}
              </button>
            );
          })}
        </div>
      )}
      {menu &&
        subMenu &&
        (() => {
          const parent = items.find(
            (i) => !("separator" in i) && "children" in i && i.label === subMenu.key,
          );
          const children =
            parent && !("separator" in parent) && "children" in parent
              ? (parent.children as MenuChild[] | undefined)
              : undefined;
          if (!children) return null;
          return (
            <div
              ref={subMenuRef}
              className={`fixed z-[9999] min-w-[120px] py-1.5 bg-cloud/95 backdrop-blur-sm border border-paper-deep/50 rounded-lg overflow-hidden select-none animate-menu-enter`}
              style={{ left: subMenu.x, top: subMenu.y }}
              onMouseDown={(event) => {
                // Same as the main menu: keep focus (and the selection) on the underlying cell.
                event.preventDefault();
                event.stopPropagation();
              }}
            >
              {children.map((child) => (
                <button
                  key={child.label}
                  onClick={() => void child.action()}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-[12px] font-body transition-colors cursor-pointer text-ink-soft hover:bg-bamboo-mist/60 hover:text-bamboo"
                >
                  <span>{child.label}</span>
                  {child.checked && <span className="text-[10px] text-bamboo ml-6">✓</span>}
                </button>
              ))}
            </div>
          );
        })()}
    </>
  );
}
