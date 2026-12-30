// Admin Growth tab: the monthly downloads chart and its sync controls. Numbers
// come only from npmMonthlyDownloads, which convex/npmDownloads.ts fills.
import {
  query,
  mutation,
  internalAction,
  internalQuery,
  internalMutation,
} from "./_generated/server";
import { v, ConvexError } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireAdminIdentity, getAdminIdentity } from "./auth";
import {
  DELAY_SETTING_KEY,
  PRIORITY,
  enqueueDownloadSyncs,
  getMonthRows,
  getSync,
  markBackfillStarted,
  readDelayMs,
  readGrowthPackages,
  scheduleSeriesRebuild,
} from "./npmDownloads";
import {
  buildSeries,
  clampDelayMs,
  type SeriesPackage,
} from "../shared/npmDownloads";

// Packages read per query while rebuilding, to stay far under read limits
const REBUILD_BATCH_SIZE = 50;
const MANUAL_MIN_AGE_MS = 60 * 60_000;
const REBUILD_MIN_AGE_MS = 60_000;

const monthPointValidator = v.object({
  month: v.string(),
  downloads: v.number(),
  cumulative: v.number(),
  missing: v.optional(v.number()),
});

const snapshotFields = {
  generatedAt: v.number(),
  startMonth: v.string(),
  endMonth: v.string(),
  months: v.array(monthPointValidator),
  packagesIncluded: v.number(),
  totalDownloads: v.number(),
  storedTotal: v.optional(v.number()),
  publishedThrough: v.optional(v.string()),
};

// Latest chart snapshot, or null for non-admins and before any history exists
export const getGrowthSeries = query({
  args: {},
  returns: v.union(v.object(snapshotFields), v.null()),
  handler: async (ctx) => {
    const admin = await getAdminIdentity(ctx);
    if (!admin) return null;
    const snapshot = await ctx.db
      .query("downloadGrowthSeries")
      .order("desc")
      .first();
    if (snapshot?.source !== "monthlyRows" || snapshot.months.length === 0) {
      return null;
    }
    return {
      generatedAt: snapshot.generatedAt,
      startMonth: snapshot.startMonth,
      endMonth: snapshot.endMonth,
      months: snapshot.months,
      packagesIncluded: snapshot.packagesIncluded,
      totalDownloads: snapshot.totalDownloads,
      storedTotal: snapshot.storedTotal,
      publishedThrough: snapshot.publishedThrough,
    };
  },
});

// Backfill progress and queue state. Reads small sync rows and never the
// packages table, since it re-runs after every npm request while the tab is open.
export const getDownloadSyncStatus = query({
  args: {},
  returns: v.union(
    v.object({
      totalPackages: v.number(),
      loadedPackages: v.number(),
      queuedPackages: v.number(),
      failed: v.array(v.object({ name: v.string(), error: v.string() })),
      lastSyncedAt: v.union(v.number(), v.null()),
      currentPackage: v.union(v.string(), v.null()),
      isRunning: v.boolean(),
      pausedUntil: v.union(v.number(), v.null()),
      delayMs: v.number(),
    }),
    v.null(),
  ),
  handler: async (ctx) => {
    const admin = await getAdminIdentity(ctx);
    if (!admin) return null;

    const snapshot = await ctx.db
      .query("downloadGrowthSeries")
      .order("desc")
      .first();
    const approved = new Set(snapshot?.packageNames ?? []);
    const syncs = await ctx.db.query("npmDownloadSyncs").take(4000);
    const queue = await ctx.db.query("npmDownloadQueue").first();
    const current = queue?.currentSyncId
      ? await ctx.db.get("npmDownloadSyncs", queue.currentSyncId)
      : null;

    let loadedPackages = 0;
    let queuedPackages = 0;
    let lastSyncedAt: number | null = null;
    const failed: Array<{ name: string; error: string }> = [];
    for (const sync of syncs) {
      if (sync.status === "queued") queuedPackages++;
      if (!approved.has(sync.packageName)) continue;
      if (sync.backfillComplete) loadedPackages++;
      if (sync.status === "failed") {
        failed.push({
          name: sync.packageName,
          error: sync.lastError ?? "Unknown error",
        });
      }
      if (sync.lastSyncedAt && sync.lastSyncedAt > (lastSyncedAt ?? 0)) {
        lastSyncedAt = sync.lastSyncedAt;
      }
    }

    return {
      totalPackages: approved.size,
      loadedPackages,
      queuedPackages,
      failed,
      lastSyncedAt,
      currentPackage: current?.packageName ?? null,
      isRunning: queue !== null && queue.status !== "idle",
      pausedUntil: queue?.pausedUntil ?? null,
      delayMs: await readDelayMs(ctx),
    };
  },
});

// Queue every approved package: full history where it is missing or failed, the
// current and previous month otherwise. fullRebuild fetches all history again.
export const startDownloadSync = mutation({
  args: { fullRebuild: v.optional(v.boolean()) },
  returns: v.object({ queued: v.number() }),
  handler: async (ctx, args) => {
    await requireAdminIdentity(ctx);
    const packages = await readGrowthPackages(ctx);
    await markBackfillStarted(ctx);
    const queued = await enqueueDownloadSyncs(ctx, packages, {
      priority: PRIORITY.backfill,
      backfill: true,
      restart: args.fullRebuild,
      minAgeMs: MANUAL_MIN_AGE_MS,
    });
    return { queued };
  },
});

// Rebuild the chart from stored rows, so approvals, removals and renames show
// up. Makes no npm requests. The tab calls this when it opens.
export const refreshGrowthSeries = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await requireAdminIdentity(ctx);
    const queue = await ctx.db.query("npmDownloadQueue").first();
    const age = Date.now() - (queue?.lastSeriesRebuildAt ?? 0);
    if (age > REBUILD_MIN_AGE_MS) await scheduleSeriesRebuild(ctx);
    return null;
  },
});

export const setDownloadRequestDelay = mutation({
  args: { delayMs: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdminIdentity(ctx);
    if (clampDelayMs(args.delayMs) !== args.delayMs) {
      throw new ConvexError("Delay must be between 5 and 60 seconds");
    }
    const existing = await ctx.db
      .query("adminSettingsNumeric")
      .withIndex("by_key", (q) => q.eq("key", DELAY_SETTING_KEY))
      .first();
    if (existing) {
      await ctx.db.patch("adminSettingsNumeric", existing._id, {
        value: args.delayMs,
      });
    } else {
      await ctx.db.insert("adminSettingsNumeric", {
        key: DELAY_SETTING_KEY,
        value: args.delayMs,
      });
    }
    return null;
  },
});

// ============ Snapshot rebuild ============

export const _getGrowthPackages = internalQuery({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("packages"),
      name: v.string(),
      allTimeDownloads: v.number(),
    }),
  ),
  handler: async (ctx) => {
    const packages = await readGrowthPackages(ctx);
    return packages.map((pkg) => ({
      _id: pkg._id,
      name: pkg.name,
      allTimeDownloads: pkg.allTimeDownloads ?? 0,
    }));
  },
});

export const _getSeriesPackages = internalQuery({
  args: {
    packages: v.array(v.object({ _id: v.id("packages"), name: v.string() })),
  },
  returns: v.array(
    v.object({
      name: v.string(),
      createdDate: v.optional(v.string()),
      through: v.optional(v.string()),
      notOnNpm: v.optional(v.boolean()),
      backfillComplete: v.boolean(),
      rows: v.array(
        v.object({
          month: v.string(),
          downloads: v.number(),
          through: v.string(),
        }),
      ),
    }),
  ),
  handler: async (ctx, args) =>
    await Promise.all(
      args.packages.map(async ({ _id, name }) => {
        const sync = await getSync(ctx, _id);
        // Rows from before a rename belong to the old npm name
        const isCurrent = sync !== null && sync.packageName === name;
        const rows = isCurrent ? await getMonthRows(ctx, _id) : [];
        return {
          name,
          createdDate: isCurrent ? sync.createdDate : undefined,
          through: isCurrent ? sync.through : undefined,
          notOnNpm: isCurrent ? sync.notOnNpm : undefined,
          backfillComplete: isCurrent && sync.backfillComplete,
          rows: rows.map(({ month, downloads, through }) => ({
            month,
            downloads,
            through,
          })),
        };
      }),
    ),
});

export const _rebuildSeries = internalAction({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const packages: Array<{
      _id: Id<"packages">;
      name: string;
      allTimeDownloads: number;
    }> = await ctx.runQuery(internal.downloadsGrowth._getGrowthPackages, {});

    const loaded: Array<SeriesPackage & { backfillComplete: boolean }> = [];
    for (let i = 0; i < packages.length; i += REBUILD_BATCH_SIZE) {
      const batch = packages.slice(i, i + REBUILD_BATCH_SIZE);
      const rows: typeof loaded = await ctx.runQuery(
        internal.downloadsGrowth._getSeriesPackages,
        { packages: batch.map(({ _id, name }) => ({ _id, name })) },
      );
      loaded.push(...rows);
    }

    const { months, publishedThrough } = buildSeries(loaded);
    await ctx.runMutation(internal.downloadsGrowth._saveGrowthSeries, {
      generatedAt: Date.now(),
      startMonth: months[0]?.month ?? "",
      endMonth: months[months.length - 1]?.month ?? "",
      months,
      packagesIncluded: loaded.filter((p) => p.backfillComplete).length,
      packagesFailed: [],
      totalDownloads: months[months.length - 1]?.cumulative ?? 0,
      packageNames: packages.map((p) => p.name),
      storedTotal: packages.reduce((sum, p) => sum + p.allTimeDownloads, 0),
      publishedThrough: publishedThrough ?? undefined,
    });
    return null;
  },
});

// Replace the stored snapshot; only the latest is kept
export const _saveGrowthSeries = internalMutation({
  args: {
    ...snapshotFields,
    packagesFailed: v.array(v.string()),
    packageNames: v.array(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("downloadGrowthSeries").take(10);
    await Promise.all(
      existing.map((doc) => ctx.db.delete("downloadGrowthSeries", doc._id)),
    );
    await ctx.db.insert("downloadGrowthSeries", {
      ...args,
      source: "monthlyRows",
    });
    return null;
  },
});
