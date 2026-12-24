// 用户拖动排好的分类顺序，持久化在 localStorage。

const STORAGE_KEY = "floral-notepaper.category-order.v1";

export function loadCategoryOrder(): string[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]") as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

export function saveCategoryOrder(order: string[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(order));
  } catch {
    /* 存储失败时仅本次会话生效 */
  }
}

/**
 * 把 `dragged` 移到 `target` 的前面或后面，返回新的完整顺序。
 * `visible` 为当前界面上的分类顺序（不含未分类）。
 */
export function moveCategory(
  visible: string[],
  dragged: string,
  target: string,
  position: "before" | "after",
): string[] {
  if (dragged === target) return visible;
  const without = visible.filter((name) => name !== dragged);
  const targetIndex = without.indexOf(target);
  if (targetIndex === -1) return visible;
  const insertAt = position === "before" ? targetIndex : targetIndex + 1;
  return [...without.slice(0, insertAt), dragged, ...without.slice(insertAt)];
}

/** 分类重命名后，在顺序中把旧名替换为新名，保持位置不变 */
export function renameInOrder(order: string[], oldName: string, newName: string): string[] {
  return order.map((name) => (name === oldName ? newName : name));
}
