import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

export interface ExplorerEntry {
  name: string;
  path: string;
  isDir: boolean;
}

export function listExplorerDir(path?: string): Promise<ExplorerEntry[]> {
  return invoke("explorer_list_dir", { path: path ?? null });
}

export function createExplorerFile(parent: string, name: string): Promise<ExplorerEntry> {
  return invoke("explorer_create_file", { parent, name });
}

export function createExplorerDir(parent: string, name: string): Promise<ExplorerEntry> {
  return invoke("explorer_create_dir", { parent, name });
}

export function renameExplorerEntry(path: string, newName: string): Promise<ExplorerEntry> {
  return invoke("explorer_rename", { path, newName });
}

export function deleteExplorerEntry(path: string): Promise<void> {
  return invoke("explorer_delete", { path });
}

export function moveExplorerEntry(source: string, targetDir: string): Promise<ExplorerEntry> {
  return invoke("explorer_move", { source, targetDir });
}

export function openExplorerPath(path: string): Promise<void> {
  return invoke("explorer_open_path", { path });
}

export async function chooseExplorerDirectory(): Promise<string | null> {
  const selected = await open({
    directory: true,
    multiple: false,
  });
  return typeof selected === "string" ? selected : null;
}
