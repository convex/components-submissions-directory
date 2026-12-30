// Every call to npm's downloads API goes through the queue in this file, one
// request at a time. A tick (mutation) claims a request, an action makes it, and
// a mutation saves the result and schedules the next tick. Progress is saved
// after every request, so a pause, error or deploy resumes where it stopped.
import {
  internalAction,
  internalMutation,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { v, type Infer } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  addDays,
  bucketByMonth,
  clampDelayMs,
  historyStart,
  nextWindow,
  parseRetryAfter,
  planFailure,
  refreshStart,
  toDateString,
  type FetchFailure,
} from "../shared/npmDownloads";

// npm asks API consumers to identify themselves; also lowers block risk
const NPM_USER_AGENT =
  "convex-components-directory (+https://www.convex.dev/components)";
const FETCH_TIMEOUT_MS = 30_000;
// Longer than one action can take (two fetches), so it only fires if one died
const WATCHDOG_MS = 2 * 60_000;
const SERIES_REBUILD_INTERVAL_MS = 5 * 60_000;
const DAILY_MIN_AGE_MS = 12 * 60 * 60_000;
// Marks package errors this queue wrote, so it only clears its own
const ERROR_PREFIX = "npm downloads: ";

export const DELAY_SETTING_KEY = "npmDownloadsDelayMs";

// Lower runs first
export const PRIORITY = { user: 0, routine: 1, backfill: 2 } as const;

// ============ Shared reads ============

// Packages that count toward the all time total: approved, not archived, not
// marked for deletion.
export async function readGrowthPackages(
  ctx: QueryCtx,
): Promise<Array<Doc<"packages">>> {
  const approved = await ctx.db
    .query("packages")
    .withIndex("by_reviewStatus_and_visibility_and_markedForDeletion", (q) =>
      q.eq("reviewStatus", "approved"),
    )
    .take(4000);
  return approved.filter(
    (pkg) => pkg.visibility !== "archived" && pkg.markedForDeletion !== true,
  );
}

export async function getSync(
  ctx: QueryCtx,
  packageId: Id<"packages">,
): Promise<Doc<"npmDownloadSyncs"> | null> {
  return await ctx.db
    .query("npmDownloadSyncs")
    .withIndex("by_packageId", (q) => q.eq("packageId", packageId))
    .unique();
}

// A package has one row per month since 2015 at most, so this is bounded
export async function getMonthRows(
  ctx: QueryCtx,
  packageId: Id<"packages">,
): Promise<Array<Doc<"npmMonthlyDownloads">>> {
  return await ctx.db
    .query("npmMonthlyDownloads")
    .withIndex("by_packageId_and_month", (q) => q.eq("packageId", packageId))
    .take(1000);
}

export async function readDelayMs(ctx: QueryCtx): Promise<number> {
  const setting = await ctx.db
    .query("adminSettingsNumeric")
    .withIndex("by_key", (q) => q.eq("key", DELAY_SETTING_KEY))
    .first();
  return clampDelayMs(setting?.value);
}

async function getQueue(ctx: MutationCtx): Promise<Doc<"npmDownloadQueue">> {
  const existing = await ctx.db.query("npmDownloadQueue").first();
  if (existing) return existing;
  const id = await ctx.db.insert("npmDownloadQueue", {
    status: "idle",
    generation: 0,
    nextAllowedAt: 0,
    rateLimitHits: 0,
  });
  return (await ctx.db.get("npmDownloadQueue", id))!;
}

// ============ Adding work ============

async function deleteMonthRows(ctx: MutationCtx, packageId: Id<"packages">) {
  const rows = await getMonthRows(ctx, packageId);
  await Promise.all(
    rows.map((row) => ctx.db.delete("npmMonthlyDownloads", row._id)),
  );
}

// Call when a package is deleted. Other packages are unaffected.
export async function removeDownloadHistory(
  ctx: MutationCtx,
  packageId: Id<"packages">,
): Promise<void> {
  await deleteMonthRows(ctx, packageId);
  const sync = await getSync(ctx, packageId);
  if (sync) await ctx.db.delete("npmDownloadSyncs", sync._id);
}

async function scheduleTick(
  ctx: MutationCtx,
  queue: Doc<"npmDownloadQueue">,
  runAt: number,
): Promise<void> {
  const generation = queue.generation + 1;
  await ctx.db.patch("npmDownloadQueue", queue._id, {
    status: "waiting",
    generation,
    nextAllowedAt: runAt,
    currentSyncId: undefined,
  });
  await ctx.scheduler.runAt(runAt, internal.npmDownloads._tick, { generation });
}

async function wakeQueue(ctx: MutationCtx): Promise<void> {
  const queue = await getQueue(ctx);
  if (queue.status !== "idle") return;
  await scheduleTick(ctx, queue, Math.max(Date.now(), queue.nextAllowedAt));
}

type EnqueueOptions = {
  priority: number;
  // Load the full history if it is missing. Without this, a package that has
  // no history yet only gets its weekly count updated.
  backfill: boolean;
  // Fetch the full history again even if it is complete
  restart?: boolean;
  // Skip packages synced more recently than this
  minAgeMs?: number;
};

// Add packages to the queue, or raise their priority if they are in it already
export async function enqueueDownloadSyncs(
  ctx: MutationCtx,
  packages: Array<{ _id: Id<"packages">; name: string }>,
  options: EnqueueOptions,
): Promise<number> {
  const now = Date.now();
  let queued = 0;
  for (const pkg of packages) {
    let sync = await getSync(ctx, pkg._id);
    if (sync && sync.packageName !== pkg.name) {
      // Renamed on npm: the old name's history does not apply
      await removeDownloadHistory(ctx, pkg._id);
      sync = null;
    }
    if (!sync) {
      await ctx.db.insert("npmDownloadSyncs", {
        packageId: pkg._id,
        packageName: pkg.name,
        status: "queued",
        priority: options.priority,
        queuedAt: now,
        wantBackfill: options.backfill,
        backfillComplete: false,
        stage: "weekly",
        attempts: 0,
      });
      queued++;
      continue;
    }

    const needsHistory = options.backfill && !sync.backfillComplete;
    const isFresh =
      options.minAgeMs !== undefined &&
      sync.status === "synced" &&
      now - (sync.lastSyncedAt ?? 0) < options.minAgeMs;
    if (isFresh && !needsHistory && !options.restart) continue;

    const inQueue = sync.status === "queued";
    await ctx.db.patch("npmDownloadSyncs", sync._id, {
      status: "queued",
      priority: inQueue
        ? Math.min(sync.priority, options.priority)
        : options.priority,
      queuedAt: inQueue ? sync.queuedAt : now,
      attempts: inQueue ? sync.attempts : 0,
      wantBackfill: sync.wantBackfill || options.backfill,
      ...(options.restart && sync.createdDate
        ? { stage: "weekly" as const, cursor: historyStart(sync.createdDate) }
        : {}),
    });
    queued++;
  }
  if (queued > 0) await wakeQueue(ctx);
  return queued;
}

// Daily cron. Completed packages refetch the current and previous month. New
// and failed ones are picked up only once an admin has started the backfill, so
// a deploy never starts one by itself.
export const _enqueueDailyRefresh = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const packages = await readGrowthPackages(ctx);
    const queue = await ctx.db.query("npmDownloadQueue").first();
    const syncs = await Promise.all(packages.map((p) => getSync(ctx, p._id)));
    const complete = packages.filter((_, i) => syncs[i]?.backfillComplete);
    const incomplete = packages.filter((_, i) => !syncs[i]?.backfillComplete);

    await enqueueDownloadSyncs(ctx, complete, {
      priority: PRIORITY.routine,
      backfill: true,
      minAgeMs: DAILY_MIN_AGE_MS,
    });
    if (queue?.backfillStartedAt !== undefined) {
      await enqueueDownloadSyncs(ctx, incomplete, {
        priority: PRIORITY.backfill,
        backfill: true,
      });
    }
    return null;
  },
});

// Load specific packages by npm name, in any review status. For testing:
// npx convex run npmDownloads:_enqueueByName '{"names":["@convex-dev/workpool"]}'
export const _enqueueByName = internalMutation({
  args: { names: v.array(v.string()), restart: v.optional(v.boolean()) },
  returns: v.number(),
  handler: async (ctx, args) => {
    const packages: Array<Doc<"packages">> = [];
    for (const name of args.names) {
      const pkg = await ctx.db
        .query("packages")
        .withIndex("by_name", (q) => q.eq("name", name))
        .first();
      if (pkg) packages.push(pkg);
    }
    return await enqueueDownloadSyncs(ctx, packages, {
      priority: PRIORITY.user,
      backfill: true,
      restart: args.restart,
    });
  },
});

// ============ Running the queue ============

async function failJob(
  ctx: MutationCtx,
  sync: Doc<"npmDownloadSyncs">,
  failure: FetchFailure,
  message: string,
  rateLimitHits: number,
): Promise<number> {
  const plan = planFailure(failure, sync.attempts, rateLimitHits);
  await ctx.db.patch("npmDownloadSyncs", sync._id, {
    status: plan.status,
    attempts: plan.attempts,
    lastError: message,
    // A 429 is not this package's fault, so it keeps its place in line
    ...(failure.kind === "rateLimited" ? {} : { queuedAt: Date.now() }),
    // Start the next run by asking npm for the last published day again
    ...(plan.status === "failed" ? { stage: "weekly" as const } : {}),
    notOnNpm: failure.kind === "notFound" && sync.createdDate === undefined,
  });
  if (plan.status === "failed") {
    const pkg = await ctx.db.get("packages", sync.packageId);
    if (pkg) {
      await ctx.db.patch("packages", pkg._id, {
        refreshError: `${ERROR_PREFIX}${message}`,
      });
    }
  }
  return plan.pauseMs;
}

// Claims the next request. No-op unless it is the newest scheduled tick.
export const _tick = internalMutation({
  args: { generation: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const queue = await getQueue(ctx);
    if (queue.generation !== args.generation) return null;

    // Still fetching when the watchdog fires: the action died
    if (queue.status === "fetching" && queue.currentSyncId) {
      const stuck = await ctx.db.get("npmDownloadSyncs", queue.currentSyncId);
      if (stuck?.status === "queued") {
        await failJob(ctx, stuck, { kind: "error" }, "Request timed out", 0);
      }
    }

    const sync = await ctx.db
      .query("npmDownloadSyncs")
      .withIndex("by_status_and_priority_and_queuedAt", (q) =>
        q.eq("status", "queued"),
      )
      .first();
    if (!sync) {
      await ctx.db.patch("npmDownloadQueue", queue._id, {
        status: "idle",
        generation: queue.generation + 1,
        currentSyncId: undefined,
        pausedUntil: undefined,
      });
      await scheduleSeriesRebuild(ctx, queue);
      return null;
    }

    const window =
      sync.stage === "range" && sync.cursor && sync.target
        ? nextWindow(sync.cursor, sync.target)
        : null;
    const generation = queue.generation + 1;
    await ctx.db.patch("npmDownloadQueue", queue._id, {
      status: "fetching",
      generation,
      currentSyncId: sync._id,
      pausedUntil: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.npmDownloads._fetch, {
      generation,
      packageName: sync.packageName,
      window: window ?? undefined,
      needsCreatedDate: sync.createdDate === undefined,
    });
    await ctx.scheduler.runAfter(WATCHDOG_MS, internal.npmDownloads._tick, {
      generation,
    });
    return null;
  },
});

const fetchResultValidator = v.union(
  v.object({
    kind: v.literal("weekly"),
    downloads: v.number(),
    end: v.string(),
    createdDate: v.optional(v.string()),
  }),
  v.object({
    kind: v.literal("range"),
    start: v.string(),
    end: v.string(),
    months: v.array(
      v.object({
        month: v.string(),
        downloads: v.number(),
        through: v.string(),
      }),
    ),
  }),
  v.object({
    kind: v.literal("failure"),
    reason: v.union(
      v.literal("rateLimited"),
      v.literal("notFound"),
      v.literal("error"),
    ),
    message: v.string(),
    retryAfterMs: v.optional(v.number()),
  }),
);
type FetchResult = Infer<typeof fetchResultValidator>;

async function fetchJson(
  url: string,
): Promise<{ data: any } | { failure: FetchResult }> {
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": NPM_USER_AGENT },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (response.ok) return { data: await response.json() };
    return {
      failure: {
        kind: "failure",
        reason:
          response.status === 429
            ? "rateLimited"
            : response.status === 404
              ? "notFound"
              : "error",
        message:
          response.status === 404
            ? "Not found on npm"
            : `npm returned HTTP ${response.status}`,
        retryAfterMs: parseRetryAfter(
          response.headers.get("retry-after"),
          Date.now(),
        ),
      },
    };
  } catch (error) {
    return { failure: unexpected(`Could not reach npm: ${String(error)}`) };
  }
}

const unexpected = (message: string): FetchResult => ({
  kind: "failure",
  reason: "error",
  message,
});

// Last week's count (the number npmjs.com shows) plus the last day npm has
// published. Later days come back from npm as 0, so nothing asks for them.
async function fetchWeekly(
  encodedName: string,
  needsCreatedDate: boolean,
): Promise<FetchResult> {
  let createdDate: string | undefined;
  if (needsCreatedDate) {
    const registry = await fetchJson(
      `https://registry.npmjs.org/${encodedName}`,
    );
    if ("failure" in registry) return registry.failure;
    const createdMs = Date.parse(registry.data.time?.created);
    if (!Number.isFinite(createdMs)) {
      return unexpected("npm has no created date for this package");
    }
    createdDate = toDateString(createdMs);
  }
  const weekly = await fetchJson(
    `https://api.npmjs.org/downloads/point/last-week/${encodedName}`,
  );
  if ("failure" in weekly) return weekly.failure;
  const { downloads, end } = weekly.data;
  if (typeof downloads !== "number" || typeof end !== "string") {
    return unexpected("Unexpected weekly downloads response from npm");
  }
  return { kind: "weekly", downloads, end, createdDate };
}

async function fetchRange(
  encodedName: string,
  { start, end }: { start: string; end: string },
): Promise<FetchResult> {
  const range = await fetchJson(
    `https://api.npmjs.org/downloads/range/${start}:${end}/${encodedName}`,
  );
  if ("failure" in range) return range.failure;
  const { data } = range;
  // A shifted date means npm shortened the range and the sum would be low
  if (
    !Array.isArray(data.downloads) ||
    data.start !== start ||
    data.end !== end
  ) {
    return unexpected("npm returned a different date range than requested");
  }
  return {
    kind: "range",
    start,
    end,
    months: bucketByMonth(data.downloads, start, end),
  };
}

// Makes one npm downloads request
export const _fetch = internalAction({
  args: {
    generation: v.number(),
    packageName: v.string(),
    window: v.optional(v.object({ start: v.string(), end: v.string() })),
    needsCreatedDate: v.boolean(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const encodedName = encodeURIComponent(args.packageName);
    const result = args.window
      ? await fetchRange(encodedName, args.window)
      : await fetchWeekly(encodedName, args.needsCreatedDate);
    await ctx.runMutation(internal.npmDownloads._saveResult, {
      generation: args.generation,
      packageName: args.packageName,
      result,
    });
    return null;
  },
});

async function upsertMonths(
  ctx: MutationCtx,
  packageId: Id<"packages">,
  months: Array<{ month: string; downloads: number; through: string }>,
) {
  for (const row of months) {
    const existing = await ctx.db
      .query("npmMonthlyDownloads")
      .withIndex("by_packageId_and_month", (q) =>
        q.eq("packageId", packageId).eq("month", row.month),
      )
      .unique();
    if (existing) {
      await ctx.db.patch("npmMonthlyDownloads", existing._id, row);
    } else {
      await ctx.db.insert("npmMonthlyDownloads", { packageId, ...row });
    }
  }
}

// Close a run and publish its numbers. The all time total is the sum of the
// monthly rows, and only changes once the full history is in.
async function finishJob(
  ctx: MutationCtx,
  sync: Doc<"npmDownloadSyncs">,
  weeklyDownloads: number | undefined,
  syncedThrough: string | undefined,
) {
  const pkg = await ctx.db.get("packages", sync.packageId);
  if (pkg) {
    const patch: Partial<Doc<"packages">> = {};
    if (
      weeklyDownloads !== undefined &&
      weeklyDownloads !== pkg.weeklyDownloads
    ) {
      patch.weeklyDownloads = weeklyDownloads;
    }
    if (syncedThrough !== undefined) {
      const rows = await getMonthRows(ctx, sync.packageId);
      const total = rows.reduce((sum, row) => sum + row.downloads, 0);
      if (total !== pkg.allTimeDownloads) patch.allTimeDownloads = total;
    }
    if (pkg.refreshError?.startsWith(ERROR_PREFIX)) {
      patch.refreshError = undefined;
    }
    if (Object.keys(patch).length > 0) {
      await ctx.db.patch("packages", pkg._id, patch);
    }
  }
  await ctx.db.patch("npmDownloadSyncs", sync._id, {
    status: "synced",
    stage: "weekly",
    attempts: 0,
    lastError: undefined,
    notOnNpm: undefined,
    target: undefined,
    weeklyDownloads: undefined,
    lastSyncedAt: Date.now(),
    ...(syncedThrough !== undefined
      ? { backfillComplete: true, cursor: undefined, through: syncedThrough }
      : {}),
  });
}

// Save one successful response and move the job forward
async function advanceJob(
  ctx: MutationCtx,
  sync: Doc<"npmDownloadSyncs">,
  result: Exclude<FetchResult, { kind: "failure" }>,
) {
  if (result.kind === "weekly") {
    const createdDate = sync.createdDate ?? result.createdDate;
    if (!createdDate) return;
    if (!sync.backfillComplete && !sync.wantBackfill) {
      await ctx.db.patch("npmDownloadSyncs", sync._id, { createdDate });
      await finishJob(ctx, sync, result.downloads, undefined);
      return;
    }
    // Never move backwards if npm reports an older day than last time
    const target =
      sync.through && sync.through > result.end ? sync.through : result.end;
    const cursor =
      sync.cursor ??
      (sync.backfillComplete && sync.through
        ? refreshStart(createdDate, sync.through, target)
        : historyStart(createdDate));
    await ctx.db.patch("npmDownloadSyncs", sync._id, {
      createdDate,
      cursor,
      target,
      stage: "range",
      attempts: 0,
      weeklyDownloads: result.downloads,
    });
    // Published after npm's last reported day: nothing to fetch yet
    if (cursor > target) await finishJob(ctx, sync, result.downloads, target);
    return;
  }

  // The cursor moved while this was in flight (an admin restarted the package)
  if (sync.stage !== "range" || sync.cursor !== result.start) return;
  await upsertMonths(ctx, sync.packageId, result.months);
  const cursor = addDays(result.end, 1);
  if (sync.target && cursor > sync.target) {
    await finishJob(ctx, sync, sync.weeklyDownloads, sync.target);
  } else {
    await ctx.db.patch("npmDownloadSyncs", sync._id, { cursor, attempts: 0 });
  }
}

export const _saveResult = internalMutation({
  args: {
    generation: v.number(),
    packageName: v.string(),
    result: fetchResultValidator,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const queue = await getQueue(ctx);
    // Late result: the watchdog already moved on
    if (queue.generation !== args.generation) return null;

    const now = Date.now();
    const { result } = args;
    const rateLimited =
      result.kind === "failure" && result.reason === "rateLimited";
    let pauseMs = 0;

    // Gone or renamed while the request was in flight: drop the result
    const sync = queue.currentSyncId
      ? await ctx.db.get("npmDownloadSyncs", queue.currentSyncId)
      : null;
    if (sync && sync.packageName === args.packageName) {
      if (result.kind === "failure") {
        pauseMs = await failJob(
          ctx,
          sync,
          { kind: result.reason, retryAfterMs: result.retryAfterMs },
          result.message,
          queue.rateLimitHits,
        );
      } else {
        await advanceJob(ctx, sync, result);
      }
    } else if (rateLimited) {
      pauseMs = planFailure(
        { kind: "rateLimited", retryAfterMs: result.retryAfterMs },
        0,
        queue.rateLimitHits,
      ).pauseMs;
    }

    const runAt = now + Math.max(await readDelayMs(ctx), pauseMs);
    await scheduleTick(ctx, queue, runAt);
    await ctx.db.patch("npmDownloadQueue", queue._id, {
      rateLimitHits: rateLimited ? queue.rateLimitHits + 1 : 0,
      pausedUntil: rateLimited ? runAt : undefined,
    });
    if (now - (queue.lastSeriesRebuildAt ?? 0) > SERIES_REBUILD_INTERVAL_MS) {
      await scheduleSeriesRebuild(ctx, queue);
    }
    return null;
  },
});

export async function scheduleSeriesRebuild(
  ctx: MutationCtx,
  queue?: Doc<"npmDownloadQueue">,
): Promise<void> {
  const row = queue ?? (await getQueue(ctx));
  await ctx.db.patch("npmDownloadQueue", row._id, {
    lastSeriesRebuildAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.downloadsGrowth._rebuildSeries, {});
}

export async function markBackfillStarted(ctx: MutationCtx): Promise<void> {
  const queue = await getQueue(ctx);
  if (queue.backfillStartedAt !== undefined) return;
  await ctx.db.patch("npmDownloadQueue", queue._id, {
    backfillStartedAt: Date.now(),
  });
}
