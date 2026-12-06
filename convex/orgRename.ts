// One-off data fix for the GitHub org rename (get-convex to convex).
// GitHub still redirects old repo URLs, but the old org page and avatar 404.
//
// Run a dry run first, then the real run. Running it again changes nothing.
//   npx convex run orgRename:migrateConvexOrgRename '{"dryRun":true}'
//   npx convex run orgRename:migrateConvexOrgRename '{"dryRun":false}'
// Add --prod to target production.
//
// Second pass, for old org links inside stored content (homepage, demo,
// resource links, SKILL.md, README and any other text). Same dry run rule:
//   npx convex run orgRename:migrateConvexOrgContent '{"dryRun":true}'
//   npx convex run orgRename:migrateConvexOrgContent '{"dryRun":false}'
import { v } from "convex/values";
import { internalAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { OFFICIAL_CATEGORY_SLUG } from "../shared/officialComponents";
import { rewriteRenamedGithubOrgs } from "../shared/repoUrl";

const OLD_OWNER = "get-convex";
const NEW_OWNER = "convex";
const OLD_REPO_PREFIX = /github\.com\/get-convex\//i;
const OLD_AVATAR = /^https:\/\/github\.com\/get-convex\.png(\?.*)?$/i;
const NEW_AVATAR = `https://github.com/${NEW_OWNER}.png`;
const OLD_ORG_PHRASE = "get-convex GitHub org";
const NEW_ORG_PHRASE = "convex GitHub org";

// The packages table is ~5 MB at 190 rows, well inside one transaction.
const MAX_PACKAGES = 1000;

export const migrateConvexOrgRename = internalMutation({
  args: { dryRun: v.boolean() },
  returns: v.object({
    dryRun: v.boolean(),
    scanned: v.number(),
    truncated: v.boolean(),
    repositoryUrlUpdates: v.number(),
    authorUsernameUpdates: v.number(),
    authorAvatarUpdates: v.number(),
    categoryDescriptionUpdated: v.boolean(),
    packageNames: v.array(v.string()),
  }),
  handler: async (ctx, args) => {
    const packages = await ctx.db.query("packages").take(MAX_PACKAGES);

    let repositoryUrlUpdates = 0;
    let authorUsernameUpdates = 0;
    let authorAvatarUpdates = 0;
    const packageNames: Array<string> = [];
    const writes: Array<Promise<void>> = [];

    // Build a minimal patch per package, skipping rows already migrated
    for (const pkg of packages) {
      const patch: {
        repositoryUrl?: string;
        authorUsername?: string;
        authorAvatar?: string;
      } = {};

      if (pkg.repositoryUrl && OLD_REPO_PREFIX.test(pkg.repositoryUrl)) {
        patch.repositoryUrl = pkg.repositoryUrl.replace(
          OLD_REPO_PREFIX,
          `github.com/${NEW_OWNER}/`,
        );
        repositoryUrlUpdates++;
      }
      if (pkg.authorUsername?.toLowerCase() === OLD_OWNER) {
        patch.authorUsername = NEW_OWNER;
        authorUsernameUpdates++;
      }
      if (pkg.authorAvatar && OLD_AVATAR.test(pkg.authorAvatar)) {
        patch.authorAvatar = NEW_AVATAR;
        authorAvatarUpdates++;
      }

      if (Object.keys(patch).length === 0) continue;
      packageNames.push(pkg.name);
      if (!args.dryRun) writes.push(ctx.db.patch("packages", pkg._id, patch));
    }

    // The official category keeps its get-convex slug; only the copy changes
    const category = await ctx.db
      .query("categories")
      .withIndex("by_slug", (q) => q.eq("slug", OFFICIAL_CATEGORY_SLUG))
      .unique();
    const categoryDescriptionUpdated =
      !!category?.description && category.description.includes(OLD_ORG_PHRASE);
    if (category && categoryDescriptionUpdated && !args.dryRun) {
      writes.push(
        ctx.db.patch("categories", category._id, {
          description: category.description!.replace(OLD_ORG_PHRASE, NEW_ORG_PHRASE),
        }),
      );
    }

    await Promise.all(writes);

    return {
      dryRun: args.dryRun,
      scanned: packages.length,
      truncated: packages.length === MAX_PACKAGES,
      repositoryUrlUpdates,
      authorUsernameUpdates,
      authorAvatarUpdates,
      categoryDescriptionUpdated,
      packageNames,
    };
  },
});

// ============ Second pass: old org links inside stored content ============

// Rows with a README can be a few hundred KB, so each transaction reads few.
const CONTENT_BATCH_SIZE = 10;

// Rewrites every string inside a stored value. Returns the same reference
// when nothing changed, so callers can tell with ===.
function rewriteDeep(value: unknown): unknown {
  if (typeof value === "string") return rewriteRenamedGithubOrgs(value);
  if (Array.isArray(value)) {
    const next = value.map(rewriteDeep);
    return next.some((item, index) => item !== value[index]) ? next : value;
  }
  if (value && typeof value === "object" && !(value instanceof ArrayBuffer)) {
    const source = value as Record<string, unknown>;
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(source)) {
      next[key] = rewriteDeep(inner);
      if (next[key] !== inner) changed = true;
    }
    return changed ? next : value;
  }
  return value;
}

const contentBatchResult = v.object({
  scanned: v.number(),
  changedPackages: v.array(v.string()),
  fieldCounts: v.record(v.string(), v.number()),
  continueCursor: v.string(),
  isDone: v.boolean(),
});

// One page of packages. Patches only the top level fields that changed, so a
// second run finds nothing. Slugs and names hold no GitHub URL and never match.
export const _migrateConvexOrgContentBatch = internalMutation({
  args: { dryRun: v.boolean(), cursor: v.union(v.string(), v.null()) },
  returns: contentBatchResult,
  handler: async (ctx, args) => {
    const result = await ctx.db
      .query("packages")
      .paginate({ numItems: CONTENT_BATCH_SIZE, cursor: args.cursor });

    const changedPackages: Array<string> = [];
    const fieldCounts: Record<string, number> = {};
    const writes: Array<Promise<void>> = [];

    for (const pkg of result.page) {
      const patch: Record<string, unknown> = {};
      for (const [field, value] of Object.entries(pkg)) {
        if (field.startsWith("_")) continue;
        const next = rewriteDeep(value);
        if (next === value) continue;
        patch[field] = next;
        fieldCounts[field] = (fieldCounts[field] ?? 0) + 1;
      }
      if (Object.keys(patch).length === 0) continue;
      changedPackages.push(pkg.name);
      if (!args.dryRun) {
        writes.push(
          ctx.db.patch("packages", pkg._id, patch as Partial<Doc<"packages">>),
        );
      }
    }
    await Promise.all(writes);

    return {
      scanned: result.page.length,
      changedPackages,
      fieldCounts,
      continueCursor: result.continueCursor,
      isDone: result.isDone,
    };
  },
});

// Driver: runs the batches in order and adds up the counts. The loop over
// ctx.runMutation is on purpose; each page needs the cursor from the last one.
export const migrateConvexOrgContent = internalAction({
  args: { dryRun: v.boolean() },
  returns: v.object({
    dryRun: v.boolean(),
    scanned: v.number(),
    changedCount: v.number(),
    changedPackages: v.array(v.string()),
    fieldCounts: v.record(v.string(), v.number()),
  }),
  handler: async (ctx, args) => {
    let cursor: string | null = null;
    let scanned = 0;
    const changedPackages: Array<string> = [];
    const fieldCounts: Record<string, number> = {};

    for (;;) {
      const batch: {
        scanned: number;
        changedPackages: Array<string>;
        fieldCounts: Record<string, number>;
        continueCursor: string;
        isDone: boolean;
      } = await ctx.runMutation(internal.orgRename._migrateConvexOrgContentBatch, {
        dryRun: args.dryRun,
        cursor,
      });
      scanned += batch.scanned;
      changedPackages.push(...batch.changedPackages);
      for (const [field, count] of Object.entries(batch.fieldCounts)) {
        fieldCounts[field] = (fieldCounts[field] ?? 0) + count;
      }
      if (batch.isDone) break;
      cursor = batch.continueCursor;
    }

    return {
      dryRun: args.dryRun,
      scanned,
      changedCount: changedPackages.length,
      changedPackages,
      fieldCounts,
    };
  },
});
