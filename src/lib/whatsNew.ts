// Rules for the "3 new" pill on Most Recent and the New tags on its page. Based
// on what this browser has already seen, not on a timer. Pure functions, so
// node tests can cover them; storage lives in useWhatsNew.ts.

export type RecentApproval = { name: string; approvedAt: number };

export type WhatsNewState = {
  // Newest approval this browser has seen on the Most Recent page
  seenAt: number;
  // Last page view; a gap longer than VISIT_GAP_MS starts a new visit
  activeAt: number;
  // The pill is on for the current visit
  pillOn: boolean;
  // When the pill last turned on, and the newest approval it counted
  shownAt?: number;
  shownNewest?: number;
  // New tags cover approvals after this, for the rest of the visit
  tagsSince?: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
export const QUIET_MS = 7 * DAY_MS;
export const VISIT_GAP_MS = 30 * 60 * 1000;
// A first visit counts approvals from the last 7 days
const FIRST_VISIT_MS = 7 * DAY_MS;
const MAX_COUNT = 9;

export function evaluateWhatsNew(
  previous: WhatsNewState | null,
  approvals: Array<RecentApproval>,
  now: number,
  onRecentPage: boolean,
): { state: WhatsNewState; newCount: number; newNames: Array<string> } {
  const sameVisit =
    previous !== null && now - previous.activeAt < VISIT_GAP_MS;
  const seenAt = previous?.seenAt ?? now - FIRST_VISIT_MS;
  const tagsSince = sameVisit ? previous.tagsSince : undefined;
  const newest = approvals.reduce((max, a) => Math.max(max, a.approvedAt), 0);

  if (onRecentPage) {
    // Seeing the page clears the pill. Tags keep their starting point for the
    // visit, so they survive a reload or opening a component and going back.
    const since = tagsSince ?? seenAt;
    return {
      state: {
        seenAt: Math.max(seenAt, newest),
        activeAt: now,
        pillOn: false,
        tagsSince: since,
      },
      newCount: 0,
      newNames: approvals
        .filter((a) => a.approvedAt > since)
        .map((a) => a.name),
    };
  }

  const newCount = approvals.filter((a) => a.approvedAt > seenAt).length;
  const { shownAt, shownNewest = 0 } = previous ?? {};
  const continues = sameVisit && previous.pillOn;
  const starts =
    shownAt === undefined ||
    (now - shownAt >= QUIET_MS && newest > shownNewest);
  const pillOn = newCount > 0 && (continues || starts);
  return {
    state: {
      seenAt,
      activeAt: now,
      pillOn,
      shownAt: pillOn && !continues ? now : shownAt,
      shownNewest: pillOn ? newest : previous?.shownNewest,
      tagsSince,
    },
    newCount: pillOn ? newCount : 0,
    newNames: [],
  };
}

export function formatNewCount(count: number): string {
  return count > MAX_COUNT ? `${MAX_COUNT}+ new` : `${count} new`;
}

// Stored value, or null when it is missing or not in the expected shape
export function parseWhatsNewState(raw: string | null): WhatsNewState | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<WhatsNewState> | null;
    const isValid =
      typeof value?.seenAt === "number" && typeof value.activeAt === "number";
    return isValid
      ? ({ ...value, pillOn: value.pillOn === true } as WhatsNewState)
      : null;
  } catch {
    return null;
  }
}
