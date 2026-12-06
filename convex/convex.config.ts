import { defineApp } from "convex/server";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";

const app = defineApp();

// Rate limit state for the public MCP server (convex/mcp.ts). Mounted under
// its own name so the hourly purge there only clears MCP rows.
app.use(rateLimiter, { name: "mcpRateLimiter" });

export default app;
