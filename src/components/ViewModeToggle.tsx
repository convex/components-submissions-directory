// Renders the grid/list/agents switch for the directory and category pages.
// All options stay visible so visitors can tell it's a view control and see
// which view is active.
import { ListBullets, Robot, SquaresFour } from "@phosphor-icons/react";
import type { DirectoryViewMode } from "../lib/viewMode";

const OPTIONS = [
  { mode: "grid", label: "Grid", Icon: SquaresFour },
  { mode: "list", label: "List", Icon: ListBullets },
  { mode: "agents", label: "Agents", Icon: Robot },
] as const;

interface ViewModeToggleProps {
  value: DirectoryViewMode;
  onChange: (mode: DirectoryViewMode) => void;
  className?: string;
}

export function ViewModeToggle({
  value,
  onChange,
  className = "",
}: ViewModeToggleProps) {
  return (
    <div
      role="group"
      aria-label="Layout"
      className={`inline-flex shrink-0 gap-0.5 rounded-full border border-border bg-white p-0.5 ${className}`}
    >
      {OPTIONS.map(({ mode, label, Icon }) => (
        <button
          key={mode}
          type="button"
          aria-pressed={value === mode}
          onClick={() => onChange(mode)}
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-button ${
            value === mode
              ? "bg-text-primary text-white"
              : "text-text-secondary hover:text-text-primary"
          }`}
        >
          <Icon size={16} aria-hidden="true" />
          {/* Phones show only the icon so the switch fits beside the sort menu */}
          <span className="sr-only sm:not-sr-only">{label}</span>
        </button>
      ))}
    </div>
  );
}
