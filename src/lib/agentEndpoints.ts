// Machine-readable directory endpoints shown in the footer For Agents section.
// Only endpoints live in production are returned by default so crawlers and
// developers never hit 404 or 503 links before follow-up plans ship.

export const PUBLIC_DIRECTORY_ORIGIN = "https://www.convex.dev";

export interface AgentEndpoint {
  id: string;
  path: string;
  fullUrl: string;
  description: string;
  copyable?: boolean;
}

// Live endpoints proxied by netlify/edge-functions/og-meta.ts today.
export const LIVE_AGENT_ENDPOINTS: ReadonlyArray<AgentEndpoint> = [
  {
    id: "llms-txt",
    path: "/components/llms.txt",
    fullUrl: `${PUBLIC_DIRECTORY_ORIGIN}/components/llms.txt`,
    description: "Index of categories and URL patterns",
    copyable: true,
  },
  {
    id: "components-md",
    path: "/components/components.md",
    fullUrl: `${PUBLIC_DIRECTORY_ORIGIN}/components/components.md`,
    description: "Full directory in Markdown",
  },
  {
    id: "get-convex-llms-txt",
    path: "/components/get-convex-llms.txt",
    fullUrl: `${PUBLIC_DIRECTORY_ORIGIN}/components/get-convex-llms.txt`,
    description: "Official Convex team list",
  },
  {
    id: "get-convex-md",
    path: "/components/get-convex.md",
    fullUrl: `${PUBLIC_DIRECTORY_ORIGIN}/components/get-convex.md`,
    description: "Official Convex team Markdown",
  },
];

// Agent Discovery Phase 1 (prds/agent-discovery-phase-1.md): llms-full.txt,
// components.json, and directory and category pages that carry their
// component list in the HTML, which is what an Accept: text/markdown request
// to www.convex.dev is converted from.
export const AGENT_DISCOVERY_PHASE_1_ENABLED = true;

export const PHASE_1_AGENT_ENDPOINTS: ReadonlyArray<AgentEndpoint> = [
  {
    id: "llms-full-txt",
    path: "/components/llms-full.txt",
    fullUrl: `${PUBLIC_DIRECTORY_ORIGIN}/components/llms-full.txt`,
    description: "Complete component catalog",
  },
  {
    id: "components-json",
    path: "/components/components.json",
    fullUrl: `${PUBLIC_DIRECTORY_ORIGIN}/components/components.json`,
    description: "Structured JSON catalog",
  },
];

// The Convex Components Directory MCP server. Listed only while an admin has
// it turned on (api.packages.getMcpAccess), so the link never leads to a 503.
export const MCP_SERVER_ENDPOINT: AgentEndpoint = {
  id: "mcp-server",
  path: "/components/api/mcp",
  fullUrl: `${PUBLIC_DIRECTORY_ORIGIN}/components/api/mcp`,
  description: "Read-only MCP server",
  copyable: true,
};

export function getVisibleAgentEndpoints(options?: {
  mcpEnabled?: boolean;
}): Array<AgentEndpoint> {
  const endpoints: Array<AgentEndpoint> = [...LIVE_AGENT_ENDPOINTS];

  if (AGENT_DISCOVERY_PHASE_1_ENABLED) {
    endpoints.splice(1, 0, ...PHASE_1_AGENT_ENDPOINTS);
  }

  if (options?.mcpEnabled) {
    endpoints.push(MCP_SERVER_ENDPOINT);
  }

  return endpoints;
}
