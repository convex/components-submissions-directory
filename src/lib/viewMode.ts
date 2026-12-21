// Shared card/list/agents directory view mode. Only grid and list are persisted
// in localStorage so reloads and crawlers always open on the component catalog.

export type PersistedDirectoryViewMode = "grid" | "list";
export type DirectoryViewMode = PersistedDirectoryViewMode | "agents";

const VIEW_MODE_STORAGE_KEY = "directoryViewMode";

// Read the last chosen card/list view (card grid is the default)
export function getStoredViewMode(): PersistedDirectoryViewMode {
  if (typeof window === "undefined") return "grid";
  try {
    return localStorage.getItem(VIEW_MODE_STORAGE_KEY) === "list"
      ? "list"
      : "grid";
  } catch {
    return "grid";
  }
}

// Persist card/list choice so it stays in sync across directory and category pages.
// "agents" is intentionally transient and never saved as the default load state.
export function storeViewMode(mode: DirectoryViewMode): void {
  if (mode === "agents") return;
  try {
    localStorage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Storage unavailable (private mode); keep in-memory state only
  }
}
