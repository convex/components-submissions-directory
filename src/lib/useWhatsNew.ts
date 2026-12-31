// Browser side of the "3 new" pill: reads and saves its state in localStorage.
// Nothing is sent to Convex.
import { useEffect, useMemo } from "react";
import { RECENT_CATEGORY_SLUG } from "../../shared/recentCategory";
import {
  evaluateWhatsNew,
  parseWhatsNewState,
  type RecentApproval,
} from "./whatsNew";

const STORAGE_KEY = "directoryWhatsNew";

type CategoryWithApprovals = {
  category: string;
  recentApprovals?: Array<RecentApproval>;
};

export function useWhatsNew(
  categories: Array<CategoryWithApprovals> | undefined,
  onRecentPage: boolean,
): { newCount: number; newNames: Set<string> } {
  // Missing while loading, and in catalogs cached before this shipped
  const approvals = categories?.find(
    (c) => c.category === RECENT_CATEGORY_SLUG,
  )?.recentApprovals;

  const result = useMemo(() => {
    if (!approvals) return null;
    let raw: string | null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch {
      // No storage means no memory of what was seen, so show nothing rather
      // than the same pill on every page
      return null;
    }
    return evaluateWhatsNew(
      parseWhatsNewState(raw),
      approvals,
      Date.now(),
      onRecentPage,
    );
  }, [approvals, onRecentPage]);

  useEffect(() => {
    if (!result) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(result.state));
    } catch {
      // Storage full or unavailable: the pill may show again next time
    }
  }, [result]);

  return useMemo(
    () => ({
      newCount: result?.newCount ?? 0,
      newNames: new Set(result?.newNames),
    }),
    [result],
  );
}
