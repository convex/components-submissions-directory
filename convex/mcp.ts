// Access gate for the public MCP server: the admin on/off toggle and the
// rate limits. The HTTP routes are in convex/http.ts and the protocol is in
// shared/mcpServer.ts.
//
// Nothing about a request is stored except rate limit counters, keyed by a
// salted daily hash of the caller's IP and deleted within about an hour.

import { HOUR, MINUTE, RateLimiter } from "@convex-dev/rate-limiter";
import { v } from "convex/values";
import { components } from "./_generated/api";
import { internalMutation, internalQuery } from "./_generated/server";
import {
  MCP_ENABLED_SETTING_KEY,
  MCP_RATE_LIMITS,
} from "../shared/mcpServer";

const rateLimiter = new RateLimiter(components.mcpRateLimiter, {
  // One caller
  mcpClient: {
    kind: "token bucket",
    rate: MCP_RATE_LIMITS.perClientPerMinute,
    period: MINUTE,
  },
  // Every caller combined. Bounds total load when callers rotate IPs.
  mcpGlobal: {
    kind: "token bucket",
    rate: MCP_RATE_LIMITS.globalPerMinute,
    period: MINUTE,
    shards: 10,
  },
});

// Whether an admin has turned the server on (for GET, which is not gated)
export const _isEnabled = internalQuery({
  args: {},
  returns: v.boolean(),
  handler: async (ctx) => {
    const setting = await ctx.db
      .query("adminSettings")
      .withIndex("by_key", (q) => q.eq("key", MCP_ENABLED_SETTING_KEY))
      .first();
    return setting?.value === true;
  },
});

// Runs before every MCP POST. One transaction: toggle, then limits.
export const _gate = internalMutation({
  args: { clientKey: v.string() },
  returns: v.union(
    v.object({ status: v.literal("ok") }),
    v.object({ status: v.literal("disabled") }),
    v.object({ status: v.literal("limited"), retryAfterMs: v.number() }),
  ),
  handler: async (ctx, args) => {
    const setting = await ctx.db
      .query("adminSettings")
      .withIndex("by_key", (q) => q.eq("key", MCP_ENABLED_SETTING_KEY))
      .first();
    // Off: no rate limit rows are written at all
    if (setting?.value !== true) return { status: "disabled" as const };

    // A caller already over its own limit stops here, without spending
    // from the global bucket
    const clientCheck = await rateLimiter.check(ctx, "mcpClient", {
      key: args.clientKey,
    });
    if (!clientCheck.ok) {
      return { status: "limited" as const, retryAfterMs: clientCheck.retryAfter };
    }

    // Global before client: once the global bucket is empty, new callers
    // create no rows
    const global = await rateLimiter.limit(ctx, "mcpGlobal");
    if (!global.ok) {
      return { status: "limited" as const, retryAfterMs: global.retryAfter };
    }

    const client = await rateLimiter.limit(ctx, "mcpClient", {
      key: args.clientKey,
    });
    if (!client.ok) {
      return { status: "limited" as const, retryAfterMs: client.retryAfter };
    }

    return { status: "ok" as const };
  },
});

// Hourly cron: the rate limiter never deletes its own rows, so drop the
// ones created more than an hour ago. An active caller's bucket starts
// full again afterwards.
export const _purgeRateLimits = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    await ctx.runMutation(components.mcpRateLimiter.lib.clearAll, {
      before: Date.now() - HOUR,
    });
    return null;
  },
});
