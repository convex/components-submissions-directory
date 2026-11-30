// Inline notice under a Component Name input when the name includes "Convex".
// Non admins get a blocking error with a one click fix; @convex.dev admins get
// a neutral note. The server enforces the same rule from shared/componentName.
import { Info, WarningCircle } from "@phosphor-icons/react";
import {
  CONVEX_NAME_EMPTY_HINT,
  CONVEX_NAME_RULE,
  nameContainsConvex,
  suggestNameWithoutConvex,
} from "../../shared/componentName";

export const CONVEX_NAME_NOTICE_ID = "component-name-convex-notice";

// Red border for a blocked name, added to the input's existing classes
export const BLOCKED_NAME_INPUT_CLASS =
  "border-red-400 focus:border-red-500 focus:ring-red-500/20";

type ConvexNameNoticeProps = {
  name: string;
  isAdmin: boolean | undefined;
  onApply: (next: string) => void;
  // When false (an unchanged legacy name), nothing renders
  enforce?: boolean;
};

// True when a non admin (or a still loading admin check) has "Convex" in the name
export function isConvexNameBlocked(
  name: string,
  isAdmin: boolean | undefined,
  enforce = true,
): boolean {
  return enforce && isAdmin !== true && nameContainsConvex(name);
}

export default function ConvexNameNotice({
  name,
  isAdmin,
  onApply,
  enforce = true,
}: ConvexNameNoticeProps) {
  // Hidden while the admin check loads so admins never see a flash of red
  if (!enforce || isAdmin === undefined || !nameContainsConvex(name)) return null;

  const suggestion = suggestNameWithoutConvex(name);
  const fixButton = suggestion ? (
    <button
      type="button"
      onClick={() => onApply(suggestion)}
      className="inline-flex items-center px-2.5 py-1 rounded-md text-xs font-medium bg-button text-white hover:bg-button-hover transition-colors">
      Use "{suggestion}"
    </button>
  ) : null;

  if (isAdmin) {
    return (
      <div
        id={CONVEX_NAME_NOTICE_ID}
        className="mt-2 rounded-lg border border-border bg-bg-card p-3 text-xs text-text-secondary">
        <p className="flex items-start gap-2">
          <Info size={14} weight="bold" className="mt-0.5 shrink-0" />
          Signed in with @convex.dev, so you can keep "Convex" in an official component
          name. Community submissions can't.
        </p>
        {fixButton && <div className="mt-2 pl-[22px]">{fixButton}</div>}
      </div>
    );
  }

  return (
    <div
      id={CONVEX_NAME_NOTICE_ID}
      role="alert"
      className="mt-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
      <p className="flex items-start gap-2">
        <WarningCircle size={14} weight="bold" className="mt-0.5 shrink-0" />
        {CONVEX_NAME_RULE}
      </p>
      <div className="mt-2 pl-[22px] flex flex-wrap items-center gap-2 text-text-secondary">
        {suggestion ? (
          <>
            <span>
              Your listing will show as:{" "}
              <span className="font-medium text-text-primary">{suggestion}</span>
            </span>
            {fixButton}
          </>
        ) : (
          <span>{CONVEX_NAME_EMPTY_HINT}</span>
        )}
      </div>
    </div>
  );
}
