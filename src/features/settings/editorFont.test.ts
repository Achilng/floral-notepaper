import { describe, expect, test } from "vitest";
import {
  buildCustomFontFaceCss,
  CUSTOM_FONT_FAMILY,
  customFontFormat,
  editorFontFamilyValue,
  normalizeEditorFontMode,
} from "./editorFont";

describe("editor font helpers", () => {
  test("normalizes font mode values", () => {
    expect(normalizeEditorFontMode("serif")).toBe("serif");
    expect(normalizeEditorFontMode("custom")).toBe("custom");
    expect(normalizeEditorFontMode("unknown")).toBe("default");
    expect(normalizeEditorFontMode(undefined)).toBe("default");
  });

  test("maps font modes to CSS font-family values", () => {
    expect(editorFontFamilyValue({ editorFontMode: "default", customFontPath: "" })).toBe(
      "var(--font-body)",
    );
    expect(editorFontFamilyValue({ editorFontMode: "serif", customFontPath: "" })).toBe(
      "var(--font-serif)",
    );
    expect(editorFontFamilyValue({ editorFontMode: "custom", customFontPath: "" })).toBe(
      "var(--font-body)",
    );
    expect(
      editorFontFamilyValue({
        editorFontMode: "custom",
        customFontPath: "D:\\fonts\\custom.ttf",
      }),
    ).toBe(`"${CUSTOM_FONT_FAMILY}", var(--font-body)`);
  });

  test("detects font face formats from file extensions", () => {
    expect(customFontFormat("custom.ttf")).toBe("truetype");
    expect(customFontFormat("custom.OTF")).toBe("opentype");
    expect(customFontFormat("custom.woff")).toBe("woff");
    expect(customFontFormat("custom.woff2?x=1")).toBe("woff2");
    expect(customFontFormat("custom.bin")).toBe("truetype");
  });

  test("builds a @font-face rule with the converted asset url", () => {
    const css = buildCustomFontFaceCss("http://asset.localhost/fonts/custom.woff2", "custom.woff2");

    expect(css).toContain(`font-family: "${CUSTOM_FONT_FAMILY}"`);
    expect(css).toContain('url("http://asset.localhost/fonts/custom.woff2")');
    expect(css).toContain('format("woff2")');
  });
});
