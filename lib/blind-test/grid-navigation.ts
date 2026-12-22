export function moveGridFocus(
  currentIndex: number | null,
  key: string,
  columns: number,
  total: number,
): number | null {
  if (total <= 0) return null;
  const safeColumns = Math.max(1, Math.min(Math.trunc(columns) || 1, total));
  if (currentIndex === null || currentIndex < 0 || currentIndex >= total) {
    return 0;
  }

  switch (key) {
    case "ArrowLeft":
      return currentIndex % safeColumns === 0
        ? currentIndex
        : currentIndex - 1;
    case "ArrowRight":
      return currentIndex % safeColumns === safeColumns - 1 ||
        currentIndex === total - 1
        ? currentIndex
        : currentIndex + 1;
    case "ArrowUp":
      return currentIndex - safeColumns >= 0
        ? currentIndex - safeColumns
        : currentIndex;
    case "ArrowDown":
      return currentIndex + safeColumns < total
        ? currentIndex + safeColumns
        : currentIndex;
    default:
      return null;
  }
}

export function resolveGridColumnCount(
  gridTemplateColumns: string,
  fallback = 2,
): number {
  const tokens = gridTemplateColumns.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0 || tokens[0] === "none") return fallback;
  return tokens.length;
}
