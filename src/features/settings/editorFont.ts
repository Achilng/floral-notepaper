import { convertFileSrc } from "@tauri-apps/api/core";
import type { AppConfig, EditorFontMode } from "./types";

export const CUSTOM_FONT_FAMILY = "Floral Custom Font";
export const CUSTOM_FONT_FACE_STYLE_ID = "floral-custom-font-face";

export type EditorFontConfig = Pick<AppConfig, "editorFontMode" | "customFontPath">;

export function normalizeEditorFontMode(value: string | undefined | null): EditorFontMode {
  if (value === "serif" || value === "custom") return value;
  return "default";
}

export function editorFontFamilyValue(config: EditorFontConfig): string {
  switch (normalizeEditorFontMode(config.editorFontMode)) {
    case "serif":
      return "var(--font-serif)";
    case "custom":
      return config.customFontPath
        ? `"${CUSTOM_FONT_FAMILY}", var(--font-body)`
        : "var(--font-body)";
    default:
      return "var(--font-body)";
  }
}

export function customFontFormat(path: string): string {
  const extension = path.split(/[?#]/)[0].split(".").pop()?.toLowerCase();
  switch (extension) {
    case "otf":
      return "opentype";
    case "woff":
      return "woff";
    case "woff2":
      return "woff2";
    default:
      return "truetype";
  }
}

export function buildCustomFontFaceCss(url: string, path: string): string {
  return `@font-face { font-family: "${CUSTOM_FONT_FAMILY}"; src: url(${JSON.stringify(url)}) format("${customFontFormat(path)}"); font-display: swap; }`;
}

export function applyEditorFont(
  config: EditorFontConfig,
  convertFileUrl: (path: string) => string = convertFileSrc,
  targetDocument: Document = document,
) {
  const mode = normalizeEditorFontMode(config.editorFontMode);
  let style = targetDocument.getElementById(CUSTOM_FONT_FACE_STYLE_ID) as HTMLStyleElement | null;

  if (mode === "custom" && config.customFontPath) {
    if (!style) {
      style = targetDocument.createElement("style");
      style.id = CUSTOM_FONT_FACE_STYLE_ID;
      targetDocument.head.appendChild(style);
    }
    style.textContent = buildCustomFontFaceCss(
      convertFileUrl(config.customFontPath),
      config.customFontPath,
    );
  } else if (style) {
    style.remove();
  }

  targetDocument.documentElement.style.setProperty(
    "--editor-font-family",
    editorFontFamilyValue(config),
  );
}
