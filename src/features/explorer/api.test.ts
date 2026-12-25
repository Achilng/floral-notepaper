import { beforeEach, describe, expect, test, vi } from "vitest";

const { invoke, open } = vi.hoisted(() => ({
  invoke: vi.fn(),
  open: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open }));

import {
  chooseExplorerDirectory,
  createExplorerDir,
  createExplorerFile,
  deleteExplorerEntry,
  listExplorerDir,
  moveExplorerEntry,
  openExplorerPath,
  renameExplorerEntry,
} from "./api";

describe("explorer api", () => {
  beforeEach(() => {
    invoke.mockReset();
    open.mockReset();
  });

  test("lists directories and passes optional path", async () => {
    invoke.mockResolvedValue([]);
    await listExplorerDir();
    expect(invoke).toHaveBeenLastCalledWith("explorer_list_dir", { path: null });
    await listExplorerDir("D:/notes");
    expect(invoke).toHaveBeenLastCalledWith("explorer_list_dir", { path: "D:/notes" });
  });

  test("wraps file operations", async () => {
    invoke.mockResolvedValue({ name: "a.md", path: "D:/notes/a.md", isDir: false });
    await createExplorerFile("D:/notes", "a.md");
    expect(invoke).toHaveBeenLastCalledWith("explorer_create_file", {
      parent: "D:/notes",
      name: "a.md",
    });
    await createExplorerDir("D:/notes", "sub");
    expect(invoke).toHaveBeenLastCalledWith("explorer_create_dir", {
      parent: "D:/notes",
      name: "sub",
    });
    await renameExplorerEntry("D:/notes/a.md", "b.md");
    expect(invoke).toHaveBeenLastCalledWith("explorer_rename", {
      path: "D:/notes/a.md",
      newName: "b.md",
    });
    await moveExplorerEntry("D:/notes/a.md", "D:/notes/sub");
    expect(invoke).toHaveBeenLastCalledWith("explorer_move", {
      source: "D:/notes/a.md",
      targetDir: "D:/notes/sub",
    });
    await deleteExplorerEntry("D:/notes/a.md");
    expect(invoke).toHaveBeenLastCalledWith("explorer_delete", { path: "D:/notes/a.md" });
    await openExplorerPath("D:/notes/a.pdf");
    expect(invoke).toHaveBeenLastCalledWith("explorer_open_path", { path: "D:/notes/a.pdf" });
  });

  test("chooses directory through dialog and ignores cancel", async () => {
    open.mockResolvedValue("D:/notes");
    await expect(chooseExplorerDirectory()).resolves.toBe("D:/notes");
    expect(open).toHaveBeenCalledWith({ directory: true, multiple: false });

    open.mockResolvedValue(null);
    await expect(chooseExplorerDirectory()).resolves.toBeNull();
  });
});
