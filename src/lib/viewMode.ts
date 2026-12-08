// Shared card/list directory view mode persisted in localStorage across
// the main directory and category pages.

export type DirectoryViewMode = "grid" | "list";

const VIEW_MODE_STORAGE_KEY = "directoryViewMode";

// Read the last chosen card/list view (card grid is the default)
export function getStoredViewMode(): DirectoryViewMode {
  if (typeof window === "undefined") return "grid";
  try {
    return localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "list"
      ? "list"
      : "grid";
  } catch {
    return "grid";
  }
}

// Persist card/list choice so it stays in sync across directory and category pages
export function storeViewMode(mode: DirectoryViewMode): void {
  try {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Storage unavailable (private mode); keep in-memory state only
  }
}
