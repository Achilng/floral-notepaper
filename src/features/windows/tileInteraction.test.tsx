import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test, vi } from "vitest";
import { Tile } from "../../components/Tile";
import {
  TILE_DRAG_REGION_ATTR,
  TILE_SELECTABLE_ATTR,
  isTileControlTarget,
  resolveTileCopyText,
  shouldStartTileWindowDrag,
} from "./tileInteraction";

vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(),
}));

function mockElement(matchedSelectors: string[]): EventTarget {
  return {
    closest(selector: string) {
      return matchedSelectors.some((token) => selector.includes(token)) ? {} : null;
    },
  } as unknown as EventTarget;
}

describe("tileInteraction", () => {
  test("allows left-click window drag on drag header and blank tile areas", () => {
    const dragHeader = mockElement([TILE_DRAG_REGION_ATTR]);
    const blankArea = mockElement([]);

    expect(shouldStartTileWindowDrag(dragHeader, 0)).toBe(true);
    expect(shouldStartTileWindowDrag(blankArea, 0)).toBe(true);
    expect(shouldStartTileWindowDrag(dragHeader, 2)).toBe(false);
  });

  test("blocks window drag inside selectable text, controls, and draggable items", () => {
    const textNode = {
      parentElement: mockElement([`${TILE_SELECTABLE_ATTR}="true"`]),
    } as unknown as EventTarget;

    expect(shouldStartTileWindowDrag(mockElement([`${TILE_SELECTABLE_ATTR}="true"`]), 0)).toBe(
      false,
    );
    expect(shouldStartTileWindowDrag(textNode, 0)).toBe(false);
    expect(shouldStartTileWindowDrag(mockElement(["button"]), 0)).toBe(false);
    expect(shouldStartTileWindowDrag(mockElement(['[draggable="true"]']), 0)).toBe(false);
    expect(shouldStartTileWindowDrag(mockElement(['[data-surface-resize-handle="true"]']), 0)).toBe(
      false,
    );
  });

  test("identifies interactive controls separately from selectable text", () => {
    expect(isTileControlTarget(mockElement(["input"]))).toBe(true);
    expect(isTileControlTarget(mockElement(['[draggable="true"]']))).toBe(true);
    expect(isTileControlTarget(mockElement([`${TILE_SELECTABLE_ATTR}="true"`]))).toBe(false);
  });

  test("copies selected text when present and falls back to full content", () => {
    expect(resolveTileCopyText("整篇笔记正文", "选中片段")).toBe("选中片段");
    expect(resolveTileCopyText("整篇笔记正文", "")).toBe("整篇笔记正文");
    expect(resolveTileCopyText("整篇笔记正文", null)).toBe("整篇笔记正文");
  });

  test("renders dedicated drag header and selectable content in Tile", () => {
    const plainMarkup = renderToStaticMarkup(<Tile title="今日想法" content="可以选中这段文字" />);
    const untitledMdMarkup = renderToStaticMarkup(
      <Tile content={"- [ ] 测试任务"} renderMarkdown />,
    );

    expect(plainMarkup).toContain(`${TILE_DRAG_REGION_ATTR}="true"`);
    expect(plainMarkup).toContain(`${TILE_SELECTABLE_ATTR}="true"`);
    expect(plainMarkup).toContain("select-text");
    expect(untitledMdMarkup).toContain(`${TILE_DRAG_REGION_ATTR}="true"`);
    expect(untitledMdMarkup).toContain(`${TILE_SELECTABLE_ATTR}="true"`);
  });
});
