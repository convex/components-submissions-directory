import test from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  bucketByMonth,
  buildSeries,
  clampDelayMs,
  monthEnd,
  nextWindow,
  NPM_MAX_WINDOW_DAYS,
  parseRetryAfter,
  planFailure,
  refreshStart,
  shiftMonth,
  type DayCount,
  type MonthRow,
  type SeriesPackage,
} from "../shared/npmDownloads.ts";

// One download per day
function daily(start: string, end: string): Array<DayCount> {
  const days: Array<DayCount> = [];
  for (let d = start; d <= end; d = addDays(d, 1)) {
    days.push({ day: d, downloads: 1 });
  }
  return days;
}

test("buckets days into months and records how far each month is covered", () => {
  const rows = bucketByMonth(
    daily("2025-12-30", "2026-02-10"),
    "2025-12-30",
    "2026-02-10",
  );
  assert.deepEqual(rows, [
    { month: "2025-12", downloads: 2, through: "2025-12-31" },
    { month: "2026-01", downloads: 31, through: "2026-01-31" },
    { month: "2026-02", downloads: 10, through: "2026-02-10" },
  ]);
});

test("months without downloads still get a row", () => {
  const rows = bucketByMonth([], "2026-01-01", "2026-02-28");
  assert.deepEqual(
    rows.map((r) => [r.month, r.downloads]),
    [
      ["2026-01", 0],
      ["2026-02", 0],
    ],
  );
});

test("month helpers handle year ends and leap years", () => {
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
  assert.equal(shiftMonth("2025-12", 1), "2026-01");
  assert.equal(monthEnd("2028-02"), "2028-02-29");
});

test("windows stay under the npm limit and never split a month", () => {
  const through = "2026-12-28";
  let cursor = "2021-03-17";
  const seen = new Map<string, number>();
  let total = 0;
  for (;;) {
    const window = nextWindow(cursor, through);
    if (!window) break;
    const days = daily(window.start, window.end);
    assert.ok(days.length <= NPM_MAX_WINDOW_DAYS);
    for (const row of bucketByMonth(days, window.start, window.end)) {
      seen.set(row.month, (seen.get(row.month) ?? 0) + 1);
      total += row.downloads;
    }
    cursor = addDays(window.end, 1);
  }
  assert.ok([...seen.values()].every((count) => count === 1));
  assert.equal(total, daily("2021-03-17", through).length);
});

test("refresh covers the previous month, or further back after an outage", () => {
  assert.equal(
    refreshStart("2024-10-17", "2026-12-27", "2026-12-28"),
    "2026-11-01",
  );
  assert.equal(
    refreshStart("2024-10-17", "2026-08-12", "2026-12-28"),
    "2026-08-01",
  );
  assert.equal(
    refreshStart("2026-12-05", "2026-12-27", "2026-12-28"),
    "2026-12-05",
  );
});

// Runs a backfill against a fake npm the way convex/npmDownloads.ts does:
// failures go through planFailure, successes save rows and move the cursor.
function runBackfill(failures: Map<number, "rateLimited" | "error">) {
  const through = "2026-12-28";
  const rows = new Map<string, MonthRow>();
  const requested: Array<string> = [];
  let cursor = "2023-05-09";
  let attempts = 0;
  let hits = 0;
  let paused = 0;
  for (let request = 0; ; request++) {
    const window = nextWindow(cursor, through);
    if (!window) break;
    requested.push(window.start);
    const kind = failures.get(request);
    if (kind) {
      const plan = planFailure({ kind }, attempts, hits);
      assert.equal(plan.status, "queued");
      attempts = plan.attempts;
      if (kind === "rateLimited") hits++;
      paused += plan.pauseMs;
      continue;
    }
    hits = 0;
    attempts = 0;
    const days = daily(window.start, window.end);
    for (const row of bucketByMonth(days, window.start, window.end)) {
      rows.set(row.month, row);
    }
    cursor = addDays(window.end, 1);
  }
  return { rows: [...rows.values()], requested, paused };
}

test("a 429 pauses and resumes from the same window with the same result", () => {
  const clean = runBackfill(new Map());
  const limited = runBackfill(
    new Map([
      [1, "rateLimited"],
      [2, "rateLimited"],
    ]),
  );
  assert.deepEqual(limited.rows, clean.rows);
  assert.equal(limited.requested[1], limited.requested[2]);
  assert.equal(limited.requested[2], limited.requested[3]);
  assert.equal(limited.requested[0], clean.requested[0]);
  assert.equal(limited.requested.length, clean.requested.length + 2);
  assert.equal(limited.paused, 60_000 + 120_000);
});

test("429s never fail a package, other errors do after five tries", () => {
  assert.deepEqual(planFailure({ kind: "rateLimited" }, 4, 50), {
    status: "queued",
    attempts: 4,
    pauseMs: 30 * 60_000,
  });
  assert.equal(planFailure({ kind: "error" }, 3, 0).status, "queued");
  assert.equal(planFailure({ kind: "error" }, 4, 0).status, "failed");
  assert.equal(planFailure({ kind: "notFound" }, 0, 0).status, "failed");
});

test("Retry-After is honored as seconds or a date", () => {
  const now = Date.parse("2026-12-30T00:00:00Z");
  assert.equal(parseRetryAfter("120", now), 120_000);
  assert.equal(parseRetryAfter("Wed, 30 Dec 2026 00:05:00 GMT", now), 300_000);
  assert.equal(parseRetryAfter(null, now), undefined);
  assert.equal(parseRetryAfter("soon", now), undefined);
  const plan = planFailure(
    { kind: "rateLimited", retryAfterMs: 3_600_000 },
    0,
    0,
  );
  assert.equal(plan.pauseMs, 3_600_000);
});

test("the delay can't go under five seconds", () => {
  assert.equal(clampDelayMs(undefined), 5_000);
  assert.equal(clampDelayMs(100), 5_000);
  assert.equal(clampDelayMs(12_000), 12_000);
});

const pkg = (
  name: string,
  createdDate: string,
  rows: Array<[string, number, string?]>,
): SeriesPackage => ({
  name,
  createdDate,
  through: "2026-12-28",
  rows: rows.map(([month, downloads, through]) => ({
    month,
    downloads,
    through:
      through ?? (month === "2026-12" ? "2026-12-28" : monthEnd(month)),
  })),
});

const a = pkg("a", "2026-10-05", [
  ["2026-10", 10],
  ["2026-11", 20],
  ["2026-12", 30],
]);
const b = pkg("b", "2026-11-10", [
  ["2026-11", 5],
  ["2026-12", 7],
]);

test("removing a package only subtracts its own rows", () => {
  const both = buildSeries([a, b]).months;
  const without = buildSeries([a]).months;
  assert.deepEqual(
    both.map((m) => [m.month, m.downloads, m.cumulative, m.missing]),
    [
      ["2026-09", 0, 0, 0],
      ["2026-10", 10, 10, 0],
      ["2026-11", 25, 35, 0],
      ["2026-12", 37, 72, 0],
    ],
  );
  assert.deepEqual(
    without.map((m) => m.downloads),
    [0, 10, 20, 30],
  );
});

test("a gap is flagged on its own month and never added to the last one", () => {
  const gap = pkg("gap", "2026-10-01", [
    ["2026-10", 100],
    ["2026-12", 1],
  ]);
  const { months } = buildSeries([a, gap]);
  assert.deepEqual(
    months.map((m) => [m.month, m.downloads, m.missing]),
    [
      ["2026-09", 0, 0],
      ["2026-10", 110, 0],
      ["2026-11", 20, 1],
      ["2026-12", 31, 0],
    ],
  );
});

test("a past month cut short is incomplete, the current month is not", () => {
  const short = pkg("short", "2026-11-01", [
    ["2026-11", 5, "2026-11-20"],
    ["2026-12", 5, "2026-12-27"],
  ]);
  const { months } = buildSeries([a, short]);
  assert.equal(months.find((m) => m.month === "2026-11")?.missing, 1);
  assert.equal(months.find((m) => m.month === "2026-12")?.missing, 0);
});

test("a package that never loaded marks every month incomplete", () => {
  const { months } = buildSeries([a, { name: "new", rows: [] }]);
  assert.ok(months.every((m) => m.missing === 1));
  assert.deepEqual(buildSeries([{ name: "new", rows: [] }]).months, []);
  const gone = buildSeries([a, { name: "gone", notOnNpm: true, rows: [] }]);
  assert.ok(gone.months.every((m) => m.missing === 0));
});
