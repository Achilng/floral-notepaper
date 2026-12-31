export const TILE_DRAG_REGION_ATTR = "data-tile-drag-region";
export const TILE_SELECTABLE_ATTR = "data-tile-selectable";

const TILE_CONTROL_SELECTOR =
  'button,input,textarea,select,a,[draggable="true"],[data-surface-resize-handle="true"]';

const TILE_NON_DRAG_SELECTOR = `${TILE_CONTROL_SELECTOR},[${TILE_SELECTABLE_ATTR}="true"]`;

interface ClosestCapable {
  closest: (selector: string) => unknown;
}

function isClosestCapable(value: unknown): value is ClosestCapable {
  return (
    typeof value === "object" &&
    value !== null &&
    "closest" in value &&
    typeof (value as ClosestCapable).closest === "function"
  );
}

function resolveClosestTarget(target: EventTarget | null): ClosestCapable | null {
  if (isClosestCapable(target)) return target;
  if (typeof target === "object" && target !== null && "parentElement" in target) {
    const parent = (target as { parentElement?: unknown }).parentElement;
    if (isClosestCapable(parent)) return parent;
  }
  return null;
}

export function isTileControlTarget(target: EventTarget | null): boolean {
  const element = resolveClosestTarget(target);
  return Boolean(element?.closest(TILE_CONTROL_SELECTOR));
}

export function shouldStartTileWindowDrag(target: EventTarget | null, button: number): boolean {
  if (button !== 0) return false;
  const element = resolveClosestTarget(target);
  if (!element) return true;
  if (element.closest(TILE_NON_DRAG_SELECTOR)) return false;
  return true;
}

export function resolveTileCopyText(fullContent: string, selectedText?: string | null): string {
  return selectedText && selectedText.length > 0 ? selectedText : fullContent;
}
