import { t, type TFunction } from "i18next";

export type NoteContextMenuAction = "export" | "exportPdf" | "move" | "delete";

export interface NoteContextMenuItem {
  action: NoteContextMenuAction;
  label: string;
  tone?: "danger";
}

export function getNoteContextMenuItems(
  translate: TFunction = t,
  canExportPdf = false,
): NoteContextMenuItem[] {
  const items: NoteContextMenuItem[] = [
    {
      action: "export",
      label: translate("noteMenu.export", { defaultValue: "导出 Markdown" }),
    },
    {
      action: "move",
      label: translate("noteMenu.moveToCategory", { defaultValue: "移动到分类…" }),
    },
    {
      action: "delete",
      label: translate("noteMenu.delete", { defaultValue: "删除笔记" }),
      tone: "danger",
    },
  ];
  if (canExportPdf) {
    items.splice(1, 0, {
      action: "exportPdf",
      label: translate("noteMenu.exportPdf", { defaultValue: "导出 PDF" }),
    });
  }
  return items;
}
