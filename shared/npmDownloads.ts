// Pure rules for monthly npm download history: date windows, month buckets,
// queue backoff and the growth series. No Convex imports, so node tests can
// cover them. Dates are UTC "YYYY-MM-DD" and months are "YYYY-MM".

const DAY_MS = 24 * 60 * 60 * 1000;

// npm clamps wider ranges to about 18 months
export const NPM_MAX_WINDOW_DAYS = 540;
// npm has no download data before this date
export const NPM_DOWNLOADS_EPOCH = "2015-01-10";

export const MIN_REQUEST_DELAY_MS = 5_000;
export const MAX_REQUEST_DELAY_MS = 60_000;
export const MAX_ATTEMPTS = 5;
const MIN_PAUSE_MS = 60_000;
const MAX_PAUSE_MS = 30 * 60_000;

export type DayCount = { day: string; downloads: number };
export type MonthRow = { month: string; downloads: number; through: string };

export function toDateString(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  return toDateString(Date.parse(date) + days * DAY_MS);
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
  const [year, monthNum] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNum - 1 + by, 1))
    .toISOString()
    .slice(0, 7);
}

export function monthEnd(month: string): string {
  return addDays(`${shiftMonth(month, 1)}-01`, -1);
}

const earlier = (a: string, b: string) => (a < b ? a : b);
const later = (a: string, b: string) => (a > b ? a : b);

// Next range to request. Windows end on a month boundary (or on the last
// published day) so each request covers whole months and upserts can replace
// a month safely. Returns null when there is nothing left to fetch.
export function nextWindow(
  cursor: string,
  through: string,
): { start: string; end: string } | null {
  if (cursor > through) return null;
  const limit = addDays(cursor, NPM_MAX_WINDOW_DAYS - 1);
  if (through <= limit) return { start: cursor, end: through };
  const limitMonth = monthOf(limit);
  const end =
    monthEnd(limitMonth) === limit
      ? limit
      : monthEnd(shiftMonth(limitMonth, -1));
  return { start: cursor, end };
}

// First day of a package's history
export function historyStart(createdDate: string): string {
  return later(createdDate, NPM_DOWNLOADS_EPOCH);
}

// First day a routine refresh asks for: the previous month, or the last synced
// month when the package has not synced for longer than that.
export function refreshStart(
  createdDate: string,
  syncedThrough: string,
  target: string,
): string {
  const month = earlier(shiftMonth(monthOf(target), -1), monthOf(syncedThrough));
  return later(`${month}-01`, historyStart(createdDate));
}

// Sum days into one row per month of the window, zero months included
export function bucketByMonth(
  days: Array<DayCount>,
  start: string,
  end: string,
): Array<MonthRow> {
  const totals = new Map<string, number>();
  for (const { day, downloads } of days) {
    if (day < start || day > end) continue;
    const month = monthOf(day);
    totals.set(month, (totals.get(month) ?? 0) + downloads);
  }
  const rows: Array<MonthRow> = [];
  for (let m = monthOf(start); m <= monthOf(end); m = shiftMonth(m, 1)) {
    rows.push({
      month: m,
      downloads: totals.get(m) ?? 0,
      through: earlier(monthEnd(m), end),
    });
  }
  return rows;
}

// Retry-After is either seconds or an HTTP date
export function parseRetryAfter(
  header: string | null,
  nowMs: number,
): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds)
    ? seconds * 1000
    : Date.parse(header) - nowMs;
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

// Pause for the longer of npm's Retry-After and a doubling backoff
export function rateLimitPauseMs(
  consecutiveHits: number,
  retryAfterMs?: number,
): number {
  const backoff = Math.min(
    MIN_PAUSE_MS * 2 ** Math.max(consecutiveHits - 1, 0),
    MAX_PAUSE_MS,
  );
  return Math.max(backoff, retryAfterMs ?? 0);
}

export function clampDelayMs(ms: number | undefined): number {
  if (ms === undefined || !Number.isFinite(ms)) return MIN_REQUEST_DELAY_MS;
  return Math.min(Math.max(ms, MIN_REQUEST_DELAY_MS), MAX_REQUEST_DELAY_MS);
}

export type FetchFailure =
  | { kind: "rateLimited"; retryAfterMs?: number }
  | { kind: "notFound" }
  | { kind: "error" };

// What a failed request does to the job and the queue. The cursor is never
// part of this: a failure of any kind resumes from the same place.
export function planFailure(
  failure: FetchFailure,
  attempts: number,
  consecutiveHits: number,
): { status: "queued" | "failed"; attempts: number; pauseMs: number } {
  if (failure.kind === "rateLimited") {
    return {
      status: "queued",
      attempts,
      pauseMs: rateLimitPauseMs(consecutiveHits + 1, failure.retryAfterMs),
    };
  }
  const next = attempts + 1;
  const giveUp = failure.kind === "notFound" || next >= MAX_ATTEMPTS;
  return { status: giveUp ? "failed" : "queued", attempts: next, pauseMs: 0 };
}

export type SeriesPackage = {
  name: string;
  // Undefined until the first successful request for the package
  createdDate?: string;
  // Last day the package is synced through
  through?: string;
  // npm has no such package, so there is no history to be missing
  notOnNpm?: boolean;
  rows: Array<MonthRow>;
};

export type SeriesMonth = {
  month: string;
  downloads: number;
  cumulative: number;
  // Packages whose data for this month is absent or partial
  missing: number;
};

// Add up monthly rows across packages. Totals are only ever what the rows say:
// a gap is counted in `missing`, never moved to another month. Starts one empty
// month before the first downloads so the chart has a baseline.
export function buildSeries(packages: Array<SeriesPackage>): {
  months: Array<SeriesMonth>;
  publishedThrough: string | null;
} {
  let first: string | null = null;
  let publishedThrough: string | null = null;
  const totals = new Map<string, number>();
  for (const pkg of packages) {
    for (const row of pkg.rows) {
      totals.set(row.month, (totals.get(row.month) ?? 0) + row.downloads);
      if (row.downloads > 0 && (first === null || row.month < first)) {
        first = row.month;
      }
      if (publishedThrough === null || row.through > publishedThrough) {
        publishedThrough = row.through;
      }
    }
  }
  if (first === null || publishedThrough === null) {
    return { months: [], publishedThrough };
  }

  const lastMonth = monthOf(publishedThrough);
  const rowsByPackage = packages.map(
    (pkg) => new Map(pkg.rows.map((row) => [row.month, row])),
  );
  const isMissing = (index: number, month: string): boolean => {
    const pkg = packages[index];
    if (pkg.notOnNpm) return false;
    // Nothing known about this package yet, so no month can be trusted
    if (pkg.createdDate === undefined) return true;
    const row = rowsByPackage[index].get(month);
    if (month === lastMonth) {
      // In progress: being a day behind is normal, having no row is not
      return !row && pkg.createdDate <= (pkg.through ?? publishedThrough);
    }
    const end = monthEnd(month);
    return pkg.createdDate <= end && (!row || row.through < end);
  };

  const months: Array<SeriesMonth> = [];
  let cumulative = 0;
  for (let m = shiftMonth(first, -1); m <= lastMonth; m = shiftMonth(m, 1)) {
    const downloads = totals.get(m) ?? 0;
    cumulative += downloads;
    let missing = 0;
    for (let i = 0; i < packages.length; i++) if (isMissing(i, m)) missing++;
    months.push({ month: m, downloads, cumulative, missing });
  }
  return { months, publishedThrough };
}
