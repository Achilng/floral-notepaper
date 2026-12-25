import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";
import { beforeEach, describe, expect, test, vi } from "vitest";
import {
  checkGlobalShortcut,
  chooseCustomFont,
  chooseDataDirectory,
  getConfig,
  normalizeViewMode,
  saveConfig,
} from "./api";
import type { AppConfig } from "./types";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/plugin-dialog", () => ({
  open: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);
const mockedOpen = vi.mocked(open);

describe("settings api", () => {
  beforeEach(() => {
    mockedInvoke.mockReset();
    mockedOpen.mockReset();
  });

  test("gets config through Rust", async () => {
    const config: AppConfig = {
      locale: "zh-CN",
      dataDir: "D:\\notes",
      globalShortcut: "Ctrl+Space",
      closeToTray: true,
      autostart: false,
      defaultViewMode: "split",
      noteAutoSave: true,
      noteSurfaceAutoSave: true,
      tileColor: "#f6f3ec",
      tileColorMode: "system",
      theme: "light",
      fontSize: 14,
      surfaceFontSize: 14,
      tabIndentSize: 4,
      externalFileAutoSave: true,
      rememberSurfaceSize: true,
      tileCtrlClose: true,
      tileDoubleClickToEdit: false,
      tileSaveReturnsToPin: false,
      toggleVisibilityShortcut: "",
      tileRenderMarkdown: false,
      renderHtmlMarkdown: false,
      splitScrollSync: true,
      autoSaveOnFocusChange: false,
      trimTrailingWhitespace: true,
      insertFinalNewline: true,
      smoothScrolling: true,
      smoothCaretAnimation: true,
      smoothCursorBlinking: true,
      ctrlWheelZoom: true,
      editorFontMode: "default",
      customFontPath: "",
      explorerRootPath: "",
      openAtCursor: true,
    };
    mockedInvoke.mockResolvedValue(config);

    await expect(getConfig()).resolves.toBe(config);

    expect(invoke).toHaveBeenCalledWith("config_get");
  });

  test("saves config through Rust", async () => {
    const config: AppConfig = {
      locale: "zh-CN",
      dataDir: "D:\\notes",
      globalShortcut: "Alt+Space",
      closeToTray: false,
      autostart: true,
      defaultViewMode: "preview",
      noteAutoSave: false,
      noteSurfaceAutoSave: false,
      tileColor: "#efe8dc",
      tileColorMode: "custom",
      theme: "dark",
      fontSize: 16,
      surfaceFontSize: 16,
      tabIndentSize: 4,
      externalFileAutoSave: true,
      rememberSurfaceSize: true,
      tileCtrlClose: true,
      tileDoubleClickToEdit: true,
      tileSaveReturnsToPin: true,
      toggleVisibilityShortcut: "",
      tileRenderMarkdown: false,
      renderHtmlMarkdown: false,
      splitScrollSync: true,
      autoSaveOnFocusChange: true,
      trimTrailingWhitespace: false,
      insertFinalNewline: false,
      smoothScrolling: false,
      smoothCaretAnimation: false,
      smoothCursorBlinking: false,
      ctrlWheelZoom: false,
      editorFontMode: "custom",
      customFontPath: "D:\\fonts\\custom.ttf",
      explorerRootPath: "",
      openAtCursor: true,
    };
    mockedInvoke.mockResolvedValue(config);

    await expect(saveConfig(config)).resolves.toBe(config);

    expect(invoke).toHaveBeenCalledWith("config_save", { config });
  });

  test("checks global shortcut availability through Rust", async () => {
    const result = {
      available: false,
      conflictType: "system",
      message: "与 macOS 系统快捷键冲突",
    };
    mockedInvoke.mockResolvedValue(result);

    await expect(checkGlobalShortcut("Command+Space")).resolves.toBe(result);

    expect(invoke).toHaveBeenCalledWith("global_shortcut_check", {
      shortcut: "Command+Space",
    });
  });

  test("normalizes supported view modes and falls back to split", () => {
    expect(normalizeViewMode("edit")).toBe("edit");
    expect(normalizeViewMode("split")).toBe("split");
    expect(normalizeViewMode("preview")).toBe("preview");
    expect(normalizeViewMode("unknown")).toBe("split");
  });

  test("chooses a data directory through the folder picker", async () => {
    mockedOpen.mockResolvedValue("D:\\notes");

    await expect(chooseDataDirectory()).resolves.toBe("D:\\notes");

    expect(open).toHaveBeenCalledWith({
      directory: true,
      multiple: false,
    });
  });

  test("returns null when choosing a data directory is cancelled", async () => {
    mockedOpen.mockResolvedValue(null);

    await expect(chooseDataDirectory()).resolves.toBeNull();
  });

  test("chooses a custom font file through the file picker", async () => {
    mockedOpen.mockResolvedValue("D:\\fonts\\LXGWWenKai.ttf");

    await expect(chooseCustomFont()).resolves.toBe("D:\\fonts\\LXGWWenKai.ttf");

    expect(open).toHaveBeenCalledWith({
      directory: false,
      multiple: false,
      filters: [{ name: "Fonts", extensions: ["ttf", "otf", "woff", "woff2"] }],
    });
  });
});
