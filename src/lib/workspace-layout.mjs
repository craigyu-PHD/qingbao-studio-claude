export const DEFAULT_LAYOUT = {
  columns: [46, 20, 34], // 寬螢幕以對話為主：對話欄最寬
  panelHeights: { chat: 100, outline: 100, editor: 100 },
};
export function normalizeLayout(value) {
  if (
    !Array.isArray(value?.columns) ||
    value.columns.length !== 3 ||
    value.columns.some((x) => !Number.isFinite(x) || x < 12) ||
    Math.abs(value.columns.reduce((a, b) => a + b, 0) - 100) > 0.01
  )
    return DEFAULT_LAYOUT;
  return {
    columns: value.columns,
    panelHeights: Object.fromEntries(
      ["chat", "outline", "editor"].map((id) => [
        id,
        Math.max(30, Math.min(100, Number(value.panelHeights?.[id]) || 100)),
      ]),
    ),
  };
}
export function resizeColumns(columns, boundary, delta, width) {
  if (!(width > 0) || ![0, 1].includes(boundary)) return columns;
  const next = [...columns],
    pair = next[boundary] + next[boundary + 1];
  const minimum = Math.max(12, Math.min(18, (140 / width) * 100));
  next[boundary] = Math.max(
    minimum,
    Math.min(pair - minimum, next[boundary] + (delta / width) * 100),
  );
  next[boundary + 1] = pair - next[boundary];
  return next;
}

export function resizePanelHeight(height, delta, base) {
  if (!(base > 0)) return height;
  const minimum = Math.min(100, Math.max(30, (150 / base) * 100));
  return Math.max(minimum, Math.min(100, height + (delta / base) * 100));
}
