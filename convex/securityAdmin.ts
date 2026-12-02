// Admin Security tab queries and mutations:
// - Filterable package security listing with latest GitHub issue links
// - Recent batch scan summaries
// - Reversible per-component security quarantine (securityHidden)
// - GitHub issue flag notification (reuses packageMessaging + githubReplySync + Slack)

import { v, ConvexError } from "convex/values";
import { mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { getAdminIdentity, requireAdminIdentity } from "./auth";
import { parseGitHubRepo } from "./githubIssues";
import { insertPackageComment, MAX_MESSAGE_LENGTH } from "./packageMessaging";
import { recountCategoryStats } from "./packages";
import {
  getPackageGithubOwner,
  isPackageSkippedFromSecurityScan,
  isSecurityApprovedForCurrentVersion,
  loadSecurityScanSkipConfig,
  normalizeGithubOwnerInput,
} from "./securitySkip";
import { logUserActivity } from "./userAccess";

const MAX_SECURITY_PACKAGES = 2000;

const securityFilterValidator = v.union(
  v.literal("flagged"),
  v.literal("hidden"),
  v.literal("error"),
  v.literal("unscanned"),
  v.literal("safe"),
  v.literal("all"),
);

const securityPackageRowValidator = v.object({
  _id: v.id("packages"),
  name: v.string(),
  version: v.string(),
  componentName: v.optional(v.string()),
  slug: v.optional(v.string()),
  repositoryUrl: v.optional(v.string()),
  hasGithubRepo: v.boolean(),
  reviewStatus: v.optional(v.string()),
  visibility: v.optional(v.string()),
  securityScanStatus: v.optional(v.string()),
  securityScanSummary: v.optional(v.string()),
  securityScanUpdatedAt: v.optional(v.number()),
  securityScanError: v.optional(v.string()),
  socketScanStatus: v.optional(v.string()),
  snykScanStatus: v.optional(v.string()),
  securityApproved: v.boolean(),
  securityApprovedVersion: v.optional(v.string()),
  securityApprovedAt: v.optional(v.number()),
  securityApprovedBy: v.optional(v.string()),
  securityApprovedNote: v.optional(v.string()),
  securityHidden: v.boolean(),
  securityHiddenAt: v.optional(v.number()),
  securityHiddenBy: v.optional(v.string()),
  securityHiddenIssueUrl: v.optional(v.string()),
  securityHiddenMessage: v.optional(v.string()),
  latestGithubIssueUrl: v.optional(v.string()),
  latestGithubIssueState: v.optional(v.string()),
  securityScanSkipped: v.boolean(),
  githubOwner: v.optional(v.string()),
});

export const listPackagesForSecurityTab = query({
  args: {
    filter: securityFilterValidator,
    search: v.optional(v.string()),
  },
  returns: v.array(securityPackageRowValidator),
  handler: async (ctx, args) => {
    const admin = await getAdminIdentity(ctx);
    if (!admin) return [];

    const [allPackages, skipConfig] = await Promise.all([
      ctx.db.query("packages").take(MAX_SECURITY_PACKAGES),
      loadSecurityScanSkipConfig(ctx),
    ]);

    const q = (args.search ?? "").trim().toLowerCase();

    const filtered = allPackages.filter((pkg) => {
      if (pkg.visibility === "archived" || pkg.markedForDeletion) return false;
      const status = pkg.securityScanStatus;
      switch (args.filter) {
        case "flagged":
          if (status !== "unsafe" && status !== "warning") return false;
          break;
        case "hidden":
          if (!pkg.securityHidden) return false;
          break;
        case "error":
          if (status !== "error") return false;
          break;
        case "unscanned":
          if (!pkg.repositoryUrl || (status && status !== "not_scanned")) {
            return false;
          }
          break;
        case "safe":
          if (status !== "safe") return false;
          break;
        case "all":
          break;
      }
      if (q) {
        const hay = `${pkg.componentName ?? ""} ${pkg.name} ${pkg.slug ?? ""} ${pkg.securityScanSummary ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Sort: unsafe first, then warning, then securityHidden, then error, then newest scan
    const priority = (pkg: (typeof filtered)[number]) => {
      if (pkg.securityScanStatus === "unsafe") return 0;
      if (pkg.securityScanStatus === "warning") return 1;
      if (pkg.securityHidden) return 2;
      if (pkg.securityScanStatus === "error") return 3;
      if (pkg.securityScanStatus === "scanning") return 4;
      if (!pkg.securityScanStatus || pkg.securityScanStatus === "not_scanned") {
        return 5;
      }
      return 6;
    };
    filtered.sort((a, b) => {
      const diff = priority(a) - priority(b);
      if (diff !== 0) return diff;
      return (b.securityScanUpdatedAt ?? b.submittedAt) - (a.securityScanUpdatedAt ?? a.submittedAt);
    });

    const limited = filtered.slice(0, 150);

    // Hydrate latest GitHub issue link per visible row
    const rows = await Promise.all(
      limited.map(async (pkg) => {
        const comments = await ctx.db
          .query("packageComments")
          .withIndex("by_package_and_created", (qIdx) =>
            qIdx.eq("packageId", pkg._id),
          )
          .order("desc")
          .take(25);
        const issueComment = comments.find(
          (c) => c.githubIssueStatus === "created" && c.githubIssueUrl,
        );
        return {
          _id: pkg._id,
          name: pkg.name,
          version: pkg.version,
          componentName: pkg.componentName,
          slug: pkg.slug,
          repositoryUrl: pkg.repositoryUrl,
          hasGithubRepo: parseGitHubRepo(pkg.repositoryUrl) !== null,
          reviewStatus: pkg.reviewStatus,
          visibility: pkg.visibility,
          securityScanStatus: pkg.securityScanStatus,
          securityScanSummary: pkg.securityScanSummary,
          securityScanUpdatedAt: pkg.securityScanUpdatedAt,
          securityScanError: pkg.securityScanError,
          socketScanStatus: pkg.socketScanStatus,
          snykScanStatus: pkg.snykScanStatus,
          securityApproved: isSecurityApprovedForCurrentVersion(pkg),
          securityApprovedVersion: pkg.securityApprovedVersion,
          securityApprovedAt: pkg.securityApprovedAt,
          securityApprovedBy: pkg.securityApprovedBy,
          securityApprovedNote: pkg.securityApprovedNote,
          securityHidden: pkg.securityHidden === true,
          securityHiddenAt: pkg.securityHiddenAt,
          securityHiddenBy: pkg.securityHiddenBy,
          securityHiddenIssueUrl: pkg.securityHiddenIssueUrl,
          securityHiddenMessage: pkg.securityHiddenMessage,
          latestGithubIssueUrl: issueComment?.githubIssueUrl?.split("#")[0],
          latestGithubIssueState: issueComment?.githubIssueState,
          securityScanSkipped: isPackageSkippedFromSecurityScan(pkg, skipConfig),
          githubOwner: getPackageGithubOwner(pkg.repositoryUrl) ?? undefined,
        };
      }),
    );

    return rows;
  },
});

export const getRecentSecurityScanBatches = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("securityScanBatches"),
      source: v.union(v.literal("scheduled"), v.literal("manual_backlog")),
      status: v.union(v.literal("running"), v.literal("completed")),
      total: v.number(),
      completed: v.number(),
      safe: v.number(),
      warning: v.number(),
      unsafe: v.number(),
      errors: v.number(),
      startedAt: v.number(),
      completedAt: v.optional(v.number()),
      slackNotified: v.optional(v.boolean()),
    }),
  ),
  handler: async (ctx) => {
    const admin = await getAdminIdentity(ctx);
    if (!admin) return [];
    const batches = await ctx.db
      .query("securityScanBatches")
      .withIndex("by_startedAt")
      .order("desc")
      .take(10);
    return batches.map((b) => ({
      _id: b._id,
      source: b.source,
      status: b.status,
      total: b.total,
      completed: b.completed,
      safe: b.safe,
      warning: b.warning,
      unsafe: b.unsafe,
      errors: b.errors,
      startedAt: b.startedAt,
      completedAt: b.completedAt,
      slackNotified: b.slackNotified,
    }));
  },
});

function normalizeSafeIssueUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new ConvexError("Issue URL must start with https:// or http://");
    }
    return parsed.toString();
  } catch (err) {
    if (err instanceof ConvexError) throw err;
    throw new ConvexError("Enter a valid issue URL");
  }
}

// Reversible quarantine toggle: keeps the component URL live with a safe
// notice while hiding listing contents, or restores everything when turned off.
export const setSecurityHidden = mutation({
  args: {
    packageId: v.id("packages"),
    hidden: v.boolean(),
    issueUrl: v.optional(v.string()),
    message: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireAdminIdentity(ctx);
    const pkg = await ctx.db.get("packages", args.packageId);
    if (!pkg) {
      throw new ConvexError("Package not found");
    }

    const normalizedIssueUrl = normalizeSafeIssueUrl(args.issueUrl);
    const trimmedMessage = args.message?.trim() || undefined;
    if (trimmedMessage && trimmedMessage.length > 1000) {
      throw new ConvexError("Notice message must be 1000 characters or fewer");
    }

    if (args.hidden) {
      // Fall back to the most recent GitHub issue on this package if none passed
      let issueUrl = normalizedIssueUrl ?? pkg.securityHiddenIssueUrl;
      if (!issueUrl) {
        const comments = await ctx.db
          .query("packageComments")
          .withIndex("by_package_and_created", (q) =>
            q.eq("packageId", args.packageId),
          )
          .order("desc")
          .take(25);
        const existingIssue = comments.find(
          (c) => c.githubIssueStatus === "created" && c.githubIssueUrl,
        );
        if (existingIssue?.githubIssueUrl) {
          issueUrl = existingIssue.githubIssueUrl.split("#")[0];
        }
      }

      await ctx.db.patch("packages", args.packageId, {
        securityHidden: true,
        securityHiddenAt: Date.now(),
        securityHiddenBy: admin.email,
        securityHiddenIssueUrl: issueUrl,
        securityHiddenMessage: trimmedMessage ?? pkg.securityHiddenMessage,
      });

      await logUserActivity(ctx, {
        actorEmail: admin.email,
        actorName: admin.identity.name,
        actorRole: "admin",
        type: "security_hidden_changed",
        pkg,
        summary: `Temporarily hid component page contents for security review${issueUrl ? ` (${issueUrl})` : ""}`,
      });
    } else {
      // Restore component to normal without altering visibility, reviewStatus, or slug
      await ctx.db.patch("packages", args.packageId, {
        securityHidden: false,
        securityHiddenAt: undefined,
        securityHiddenBy: undefined,
      });

      await logUserActivity(ctx, {
        actorEmail: admin.email,
        actorName: admin.identity.name,
        actorRole: "admin",
        type: "security_hidden_changed",
        pkg,
        summary: "Restored component page contents after security review",
      });
    }

    await recountCategoryStats(ctx);
    return null;
  },
});

// Send a security flag note to the component author via the existing GitHub
// issue + private thread + Slack pipeline, optionally hiding the page in one step.
export const sendSecurityFlagMessage = mutation({
  args: {
    packageId: v.id("packages"),
    content: v.string(),
    alsoCreateGithubIssue: v.boolean(),
    alsoHideComponent: v.optional(v.boolean()),
  },
  returns: v.object({ commentId: v.id("packageComments") }),
  handler: async (ctx, args) => {
    const admin = await requireAdminIdentity(ctx);
    const pkg = await ctx.db.get("packages", args.packageId);
    if (!pkg) {
      throw new ConvexError("Package not found");
    }

    const trimmed = args.content.trim();
    if (!trimmed) {
      throw new ConvexError("Message content cannot be empty");
    }
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      throw new ConvexError(
        `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer`,
      );
    }

    if (args.alsoHideComponent && !pkg.securityHidden) {
      await ctx.db.patch("packages", args.packageId, {
        securityHidden: true,
        securityHiddenAt: Date.now(),
        securityHiddenBy: admin.email,
      });
      await logUserActivity(ctx, {
        actorEmail: admin.email,
        actorName: admin.identity.name,
        actorRole: "admin",
        type: "security_hidden_changed",
        pkg,
        summary: "Temporarily hid component page contents while flagging author",
      });
      await recountCategoryStats(ctx);
    }

    const commentId = await insertPackageComment(ctx, {
      pkg,
      content: trimmed,
      authorEmail: admin.email,
      authorName: admin.identity.name,
      isAdmin: true,
      alsoCreateGithubIssue: args.alsoCreateGithubIssue,
    });

    return { commentId };
  },
});

// List manually excluded GitHub owners/orgs for automated security scans
export const listSecurityScanSkipOwners = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("securityScanSkipOwners"),
      owner: v.string(),
      addedAt: v.number(),
      addedBy: v.optional(v.string()),
    }),
  ),
  handler: async (ctx) => {
    const admin = await getAdminIdentity(ctx);
    if (!admin) return [];
    const rows = await ctx.db.query("securityScanSkipOwners").take(500);
    rows.sort((a, b) => a.owner.localeCompare(b.owner));
    return rows.map((row) => ({
      _id: row._id,
      owner: row.owner,
      addedAt: row.addedAt,
      addedBy: row.addedBy,
    }));
  },
});

// Add a GitHub username or org to the security scan skip list
export const addSecurityScanSkipOwner = mutation({
  args: {
    owner: v.string(),
  },
  returns: v.object({
    owner: v.string(),
    alreadyExists: v.boolean(),
  }),
  handler: async (ctx, args) => {
    const admin = await requireAdminIdentity(ctx);
    const normalized = normalizeGithubOwnerInput(args.owner);
    if (!normalized) {
      throw new ConvexError(
        "Enter a valid GitHub username or org (e.g. waynesutton or https://github.com/waynesutton).",
      );
    }

    const existing = await ctx.db
      .query("securityScanSkipOwners")
      .withIndex("by_owner", (q) => q.eq("owner", normalized))
      .first();

    if (existing) {
      return { owner: normalized, alreadyExists: true };
    }

    await ctx.db.insert("securityScanSkipOwners", {
      owner: normalized,
      addedAt: Date.now(),
      addedBy: admin.email,
    });

    return { owner: normalized, alreadyExists: false };
  },
});

// Remove a manually added GitHub username or org from the security scan skip list
export const removeSecurityScanSkipOwner = mutation({
  args: {
    id: v.id("securityScanSkipOwners"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdminIdentity(ctx);
    const existing = await ctx.db.get("securityScanSkipOwners", args.id);
    if (!existing) return null;
    await ctx.db.delete("securityScanSkipOwners", args.id);
    return null;
  },
});

// Version-scoped admin security review override ("Mark OK"). Clears false
// positive alerts for the current npm version while keeping full scan history,
// and automatically expires when a newer version is published.
export const setSecurityApproval = mutation({
  args: {
    packageId: v.id("packages"),
    approved: v.boolean(),
    note: v.optional(v.string()),
    alsoNotifySlack: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireAdminIdentity(ctx);
    const pkg = await ctx.db.get("packages", args.packageId);
    if (!pkg) {
      throw new ConvexError("Package not found");
    }

    const trimmedNote = args.note?.trim() || undefined;
    if (trimmedNote && trimmedNote.length > 500) {
      throw new ConvexError("Review note must be 500 characters or fewer");
    }

    if (args.approved) {
      await ctx.db.patch("packages", args.packageId, {
        securityApprovedVersion: pkg.version,
        securityApprovedAt: Date.now(),
        securityApprovedBy: admin.email,
        securityApprovedNote: trimmedNote,
        securityScanStatus: "safe" as const,
      });

      await logUserActivity(ctx, {
        actorEmail: admin.email,
        actorName: admin.identity.name,
        actorRole: "admin",
        type: "security_override_changed",
        pkg,
        summary: `Marked v${pkg.version} reviewed OK${trimmedNote ? `: ${trimmedNote}` : ""}`,
      });

      if (args.alsoNotifySlack) {
        const displayName = pkg.componentName ?? pkg.name;
        const lines = [
          "Security review: marked OK",
          `${displayName} (${pkg.name}@${pkg.version})`,
          `Reviewed by: ${admin.identity.name ?? admin.email}`,
        ];
        if (trimmedNote) lines.push(`Note: ${trimmedNote}`);
        if (pkg.slug) lines.push(`https://www.convex.dev/components/${pkg.slug}`);
        await ctx.scheduler.runAfter(0, internal.slack.sendMessage, {
          text: lines.join("\n"),
        });
      }
    } else {
      const latestRun = await ctx.db
        .query("securityScanRuns")
        .withIndex("by_package_and_created", (q) =>
          q.eq("packageId", args.packageId),
        )
        .order("desc")
        .first();

      await ctx.db.patch("packages", args.packageId, {
        securityApprovedVersion: undefined,
        securityApprovedAt: undefined,
        securityApprovedBy: undefined,
        securityApprovedNote: undefined,
        securityScanStatus: latestRun?.status ?? ("not_scanned" as const),
        securityScanSummary: latestRun?.summary,
      });

      await logUserActivity(ctx, {
        actorEmail: admin.email,
        actorName: admin.identity.name,
        actorRole: "admin",
        type: "security_override_changed",
        pkg,
        summary: `Revoked security review override for v${pkg.version}`,
      });
    }

    return null;
  },
});
