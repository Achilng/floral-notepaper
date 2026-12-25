import { describe, expect, test } from "vitest";
import {
  normalizeContentForSave,
  normalizeContentForSaveWithSelection,
  type ContentSaveOptions,
} from "./contentNormalization";

const enabled: ContentSaveOptions = {
  trimTrailingWhitespace: true,
  insertFinalNewline: true,
};

const disabled: ContentSaveOptions = {
  trimTrailingWhitespace: false,
  insertFinalNewline: false,
};

describe("content normalization", () => {
  test("trims trailing spaces and tabs on every line", () => {
    expect(normalizeContentForSave("first  \nsecond\t\t\nthird \n", enabled)).toBe(
      "first\nsecond\nthird\n",
    );
  });

  test("preserves CRLF line endings while trimming", () => {
    expect(normalizeContentForSave("first  \r\nsecond\t\r\n", enabled)).toBe("first\r\nsecond\r\n");
  });

  test("inserts a single final newline for non-empty content", () => {
    expect(normalizeContentForSave("hello", enabled)).toBe("hello\n");
    expect(normalizeContentForSave("hello\n", enabled)).toBe("hello\n");
    expect(normalizeContentForSave("hello\n\n", enabled)).toBe("hello\n\n");
  });

  test("does not add a newline to empty content and keeps blank lines", () => {
    expect(normalizeContentForSave("", enabled)).toBe("");
    expect(normalizeContentForSave("   \n  ", enabled)).toBe("\n");
  });

  test("keeps content untouched when both options are disabled", () => {
    const original = "line  \n\tline";
    expect(normalizeContentForSave(original, disabled)).toBe(original);
  });

  test("maps a caret inside trimmed trailing whitespace to the trimmed line end", () => {
    const result = normalizeContentForSaveWithSelection("abc   \ndef", 5, 5, enabled);

    expect(result.content).toBe("abc\ndef\n");
    expect(result.selectionStart).toBe(3);
    expect(result.selectionEnd).toBe(3);
    expect(result.changed).toBe(true);
  });

  test("keeps a caret at the end before an inserted final newline", () => {
    const result = normalizeContentForSaveWithSelection("hello", 5, 5, enabled);

    expect(result.content).toBe("hello\n");
    expect(result.selectionStart).toBe(5);
    expect(result.selectionEnd).toBe(5);
  });

  test("maps an outer selection to the normalized range", () => {
    const result = normalizeContentForSaveWithSelection("one  \ntwo  ", 2, 10, enabled);

    expect(result.content).toBe("one\ntwo\n");
    expect(result.selectionStart).toBe(2);
    expect(result.selectionEnd).toBe(7);
  });

  test("clamps out-of-range selections", () => {
    const result = normalizeContentForSaveWithSelection("abc", -5, 99, enabled);

    expect(result.content).toBe("abc\n");
    expect(result.selectionStart).toBe(0);
    expect(result.selectionEnd).toBe(3);
  });

  test("reports no change for already-normalized content", () => {
    const result = normalizeContentForSaveWithSelection("abc\n", 4, 4, enabled);

    expect(result.content).toBe("abc\n");
    expect(result.changed).toBe(false);
    expect(result.selectionStart).toBe(4);
  });
});
