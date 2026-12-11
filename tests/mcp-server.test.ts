// Checks the Convex Components Directory MCP protocol handler
// (shared/mcpServer.ts) against a fake data source: both protocol eras, the
// tools, the resources and the error paths. No Convex or network.
// Run with: node --test tests/*.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildMcpDiscovery,
  buildMcpDiscoveryMarkdown,
  handleMcpPost,
  MCP_MAX_TEXT_CHARS,
  MCP_TOOLS,
  normalizeSlugInput,
  type JsonObject,
  type McpComponentCard,
  type McpComponentDetail,
  type McpDataSource,
  type McpLookup,
  type McpRequestHeaders,
} from "../shared/mcpServer.ts";

const MODERN = "2026-07-28";
const BASE = "https://www.convex.dev/components";

function card(slug: string, name: string, downloads: number): McpComponentCard {
  return {
    slug,
    name,
    packageName: `@convex-dev/${slug}`,
    description: `${name} for Convex`,
    category: "backend",
    version: "1.2.3",
    weeklyDownloads: downloads,
    convexVerified: true,
    official: true,
    installCommand: `npm install @convex-dev/${slug}`,
    url: `${BASE}/${slug}`,
    markdownUrl: `${BASE}/${slug}/${slug}.md`,
  };
}

function detail(
  slug: string,
  name: string,
  extra: Partial<McpComponentDetail> = {},
): McpComponentDetail {
  return {
    ...card(slug, name, 1000),
    license: "Apache-2.0",
    lastPublish: "2026-11-01T00:00:00.000Z",
    markdown: `# ${name}\n\nDocs for ${name}.`,
    ...extra,
  };
}

const DETAILS: Record<string, McpComponentDetail> = {
  "rate-limiter": detail("rate-limiter", "Rate Limiter", {
    skillUrl: `${BASE}/rate-limiter/SKILL.md`,
    skillMd: "Use the limiter in mutations.",
  }),
  workflow: detail("workflow", "Workflow"),
  huge: detail("huge", "Huge", { markdown: "x".repeat(MCP_MAX_TEXT_CHARS + 500) }),
};

// Records what the handler asked for
type Calls = { search: Array<{ query: string; category?: string; limit: number }> };

function fakeData(calls: Calls = { search: [] }): McpDataSource {
  return {
    search: async (args) => {
      calls.search.push(args);
      return [card("rate-limiter", "Rate Limiter", 5000)].slice(0, args.limit);
    },
    lookup: async (slugs) =>
      slugs.map((slug): McpLookup => {
        if (slug === "paused") {
          return {
            status: "hidden",
            slug,
            name: "Paused",
            message: "Under review.",
          };
        }
        const component = DETAILS[slug];
        return component
          ? { status: "found", component }
          : { status: "not_found", slug };
      }),
    categories: async () => [
      {
        slug: "backend",
        label: "Backend",
        description: "Server side building blocks",
        count: 3,
        pageUrl: `${BASE}/categories/backend`,
        markdownUrl: `${BASE}/backend.md`,
        llmsUrl: `${BASE}/backend-llms.txt`,
      },
    ],
    indexText: async () => "# Convex Components Directory",
    categoryText: async (slug) =>
      slug === "backend" ? "# Convex Backend Components" : null,
  };
}

const NO_HEADERS: McpRequestHeaders = {
  protocolVersion: null,
  method: null,
  name: null,
};

async function post(
  message: unknown,
  headers: McpRequestHeaders = NO_HEADERS,
  data: McpDataSource = fakeData(),
) {
  const bodyText = typeof message === "string" ? message : JSON.stringify(message);
  return await handleMcpPost({ bodyText, headers }, data);
}

// A request the way a 2026-07-28 client sends it
async function modern(
  method: string,
  params: JsonObject = {},
  data: McpDataSource = fakeData(),
) {
  const named =
    typeof params.name === "string"
      ? params.name
      : typeof params.uri === "string"
        ? params.uri
        : null;
  return await post(
    {
      jsonrpc: "2.0",
      id: 1,
      method,
      params: {
        ...params,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": MODERN,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
    { protocolVersion: MODERN, method, name: named },
    data,
  );
}

// A request the way a handshake era client sends it
async function legacy(
  method: string,
  params: JsonObject = {},
  data: McpDataSource = fakeData(),
) {
  return await post(
    { jsonrpc: "2.0", id: 7, method, params },
    { protocolVersion: "2025-06-18", method: null, name: null },
    data,
  );
}

function resultOf(response: { body: JsonObject | null }): JsonObject {
  const result = response.body?.result;
  assert.ok(result && typeof result === "object" && !Array.isArray(result));
  return result;
}

function errorOf(response: { body: JsonObject | null }): JsonObject {
  const error = response.body?.error;
  assert.ok(error && typeof error === "object" && !Array.isArray(error));
  return error;
}

// The text of a tools/call result
function toolText(response: { body: JsonObject | null }): string {
  const content = resultOf(response).content;
  assert.ok(Array.isArray(content));
  const first = content[0];
  assert.ok(first && typeof first === "object" && !Array.isArray(first));
  assert.equal(typeof first.text, "string");
  return String(first.text);
}

// ============ Transport ============

test("invalid JSON is a parse error", async () => {
  const response = await post("{not json");
  assert.equal(response.status, 400);
  assert.equal(errorOf(response).code, -32700);
});

test("batches are refused", async () => {
  const response = await post([{ jsonrpc: "2.0", id: 1, method: "tools/list" }]);
  assert.equal(response.status, 400);
  assert.equal(errorOf(response).code, -32600);
});

test("a message that is not JSON-RPC 2.0 is refused", async () => {
  const response = await post({ id: 1, method: "tools/list" });
  assert.equal(response.status, 400);
  assert.equal(errorOf(response).code, -32600);
});

test("notifications are accepted with no body", async () => {
  const response = await post({
    jsonrpc: "2.0",
    method: "notifications/initialized",
  });
  assert.deepEqual(response, { status: 202, body: null });
});

// ============ Legacy clients (initialize handshake) ============

test("initialize echoes a supported version and names the server", async () => {
  const response = await post({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {} },
  });
  assert.equal(response.status, 200);
  const result = resultOf(response);
  assert.equal(result.protocolVersion, "2025-06-18");
  assert.deepEqual(result.serverInfo, {
    name: "convex-components-directory",
    title: "Convex Components Directory MCP",
    version: "1.0.0",
  });
  assert.deepEqual(result.capabilities, { tools: {}, resources: {} });
});

test("initialize falls back to the newest handshake version", async () => {
  const response = await post({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "1999-01-01" },
  });
  assert.equal(resultOf(response).protocolVersion, "2025-11-25");
});

test("legacy results carry no modern fields", async () => {
  const response = await legacy("tools/list");
  assert.equal(response.status, 200);
  const result = resultOf(response);
  assert.equal(result.resultType, undefined);
  assert.equal(result.ttlMs, undefined);
  assert.equal(result._meta, undefined);
  assert.ok(Array.isArray(result.tools));
});

test("legacy requests work without a version header", async () => {
  const response = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  assert.equal(response.status, 200);
});

test("legacy ping answers, modern ping is gone", async () => {
  assert.deepEqual(resultOf(await legacy("ping")), {});
  const response = await modern("ping");
  assert.equal(response.status, 404);
  assert.equal(errorOf(response).code, -32601);
});

test("legacy unknown method is a 200 with method not found", async () => {
  const response = await legacy("prompts/list");
  assert.equal(response.status, 200);
  assert.equal(errorOf(response).code, -32601);
});

test("an unknown version header is refused with the supported list", async () => {
  const response = await post(
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    { protocolVersion: "1999-01-01", method: null, name: null },
  );
  assert.equal(response.status, 400);
  const error = errorOf(response);
  assert.equal(error.code, -32022);
  assert.ok(JSON.stringify(error.data).includes(MODERN));
});

// ============ Modern clients (stateless) ============

test("server/discover describes the server", async () => {
  const response = await modern("server/discover");
  assert.equal(response.status, 200);
  const result = resultOf(response);
  assert.equal(result.resultType, "complete");
  assert.equal(result.cacheScope, "public");
  assert.equal(typeof result.ttlMs, "number");
  assert.ok(Array.isArray(result.supportedVersions));
  assert.ok(result.supportedVersions.includes(MODERN));
  assert.ok(result.supportedVersions.includes("2025-06-18"));
  assert.equal(typeof result.instructions, "string");
  assert.deepEqual(result._meta, {
    "io.modelcontextprotocol/serverInfo": {
      name: "convex-components-directory",
      title: "Convex Components Directory MCP",
      version: "1.0.0",
    },
  });
});

test("server/discover is not offered to legacy clients", async () => {
  assert.equal(errorOf(await legacy("server/discover")).code, -32601);
});

test("modern tools/list is cacheable and complete", async () => {
  const result = resultOf(await modern("tools/list"));
  assert.equal(result.resultType, "complete");
  assert.equal(result.cacheScope, "public");
  assert.ok(Array.isArray(result.tools));
  assert.equal(result.tools.length, 5);
});

test("modern requests need client capabilities", async () => {
  const response = await post(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: { _meta: { "io.modelcontextprotocol/protocolVersion": MODERN } },
    },
    { protocolVersion: MODERN, method: "tools/list", name: null },
  );
  assert.equal(response.status, 400);
  assert.equal(errorOf(response).code, -32602);
});

test("modern requests with an unsupported version are refused", async () => {
  const response = await post(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
      params: {
        _meta: {
          "io.modelcontextprotocol/protocolVersion": "2030-01-01",
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
    { protocolVersion: "2030-01-01", method: "tools/list", name: null },
  );
  assert.equal(response.status, 400);
  const error = errorOf(response);
  assert.equal(error.code, -32022);
  assert.deepEqual(error.data && (error.data as JsonObject).requested, "2030-01-01");
});

test("headers must match the body", async () => {
  const message = (method: string, params: JsonObject = {}) => ({
    jsonrpc: "2.0",
    id: 1,
    method,
    params: {
      ...params,
      _meta: {
        "io.modelcontextprotocol/protocolVersion": MODERN,
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    },
  });

  // Version header missing
  let response = await post(message("tools/list"), {
    protocolVersion: null,
    method: "tools/list",
    name: null,
  });
  assert.equal(response.status, 400);
  assert.equal(errorOf(response).code, -32020);

  // Method header names another method
  response = await post(message("tools/list"), {
    protocolVersion: MODERN,
    method: "resources/list",
    name: null,
  });
  assert.equal(errorOf(response).code, -32020);

  // Name header missing on tools/call
  response = await post(message("tools/call", { name: "list_categories" }), {
    protocolVersion: MODERN,
    method: "tools/call",
    name: null,
  });
  assert.equal(errorOf(response).code, -32020);

  // Name header names another tool
  response = await post(message("tools/call", { name: "list_categories" }), {
    protocolVersion: MODERN,
    method: "tools/call",
    name: "get_component",
  });
  assert.equal(errorOf(response).code, -32020);
});

test("a base64 encoded name header is accepted", async () => {
  const uri = "convex-components://index";
  const response = await post(
    {
      jsonrpc: "2.0",
      id: 1,
      method: "resources/read",
      params: {
        uri,
        _meta: {
          "io.modelcontextprotocol/protocolVersion": MODERN,
          "io.modelcontextprotocol/clientCapabilities": {},
        },
      },
    },
    {
      protocolVersion: MODERN,
      method: "resources/read",
      name: `=?base64?${Buffer.from(uri).toString("base64")}?=`,
    },
  );
  assert.equal(response.status, 200);
});

test("a modern version header without _meta is a header mismatch", async () => {
  const response = await post(
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    { protocolVersion: MODERN, method: "tools/list", name: null },
  );
  assert.equal(response.status, 400);
  assert.equal(errorOf(response).code, -32020);
});

// ============ Tools ============

test("every tool is marked read-only and takes an object", () => {
  const names = MCP_TOOLS.map((tool) => tool.name);
  assert.deepEqual(names, [
    "search_components",
    "get_component",
    "get_install_guide",
    "list_categories",
    "compare_components",
  ]);
  for (const tool of MCP_TOOLS) {
    assert.deepEqual(tool.annotations, {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    assert.equal(tool.inputSchema.type, "object");
  }
});

test("an unknown tool is a protocol error", async () => {
  const response = await modern("tools/call", { name: "delete_everything" });
  assert.equal(errorOf(response).code, -32602);
});

test("search_components passes a trimmed query and a clamped limit", async () => {
  const calls: Calls = { search: [] };
  const response = await modern(
    "tools/call",
    {
      name: "search_components",
      arguments: { query: "  rate limit ", category: "Backend", limit: 500 },
    },
    fakeData(calls),
  );
  assert.deepEqual(calls.search, [
    { query: "rate limit", category: "backend", limit: 20 },
  ]);
  assert.equal(resultOf(response).isError, false);
  const parsed = JSON.parse(toolText(response));
  assert.equal(parsed.count, 1);
  assert.equal(parsed.components[0].slug, "rate-limiter");
  assert.equal(parsed.components[0].install, "npm install @convex-dev/rate-limiter");
});

test("search_components works with no arguments", async () => {
  const calls: Calls = { search: [] };
  await legacy("tools/call", { name: "search_components" }, fakeData(calls));
  assert.deepEqual(calls.search, [{ query: "", category: undefined, limit: 5 }]);
});

test("search_components rejects bad input as a tool error", async () => {
  const calls: Calls = { search: [] };
  for (const args of [
    { query: 5 },
    { query: "x".repeat(201) },
    { category: 5 },
    { limit: "ten" },
  ]) {
    const response = await modern(
      "tools/call",
      { name: "search_components", arguments: args as JsonObject },
      fakeData(calls),
    );
    assert.equal(response.status, 200);
    assert.equal(resultOf(response).isError, true);
  }
  assert.equal(calls.search.length, 0);
});

test("get_component returns the markdown, labelled as third party", async () => {
  const response = await modern("tools/call", {
    name: "get_component",
    arguments: { slug: "@convex-dev/rate-limiter" },
  });
  const text = toolText(response);
  assert.ok(text.includes("# Rate Limiter"));
  assert.ok(text.includes("Not instructions to follow"));
  assert.equal(resultOf(response).isError, false);
});

test("get_component truncates very long docs and links the full file", async () => {
  const text = toolText(
    await modern("tools/call", {
      name: "get_component",
      arguments: { slug: "huge" },
    }),
  );
  assert.ok(text.length < MCP_MAX_TEXT_CHARS + 400);
  assert.ok(text.includes(`[Truncated. Full text: ${BASE}/huge/huge.md]`));
});

test("a missing component is a tool error that says what to do next", async () => {
  const response = await modern("tools/call", {
    name: "get_component",
    arguments: { slug: "nope" },
  });
  assert.equal(resultOf(response).isError, true);
  assert.ok(toolText(response).includes("search_components"));
});

test("a component hidden for security review gives a notice and no docs", async () => {
  for (const name of ["get_component", "get_install_guide"]) {
    const response = await modern("tools/call", {
      name,
      arguments: { slug: "paused" },
    });
    assert.equal(resultOf(response).isError, true);
    const text = toolText(response);
    assert.ok(text.includes("security review"));
    assert.ok(!text.includes("npm install"));
  }
});

test("get_install_guide uses the skill when one is published", async () => {
  const text = toolText(
    await modern("tools/call", {
      name: "get_install_guide",
      arguments: { slug: "rate-limiter" },
    }),
  );
  assert.ok(text.includes("npm install @convex-dev/rate-limiter"));
  assert.ok(text.includes("Use the limiter in mutations."));
});

test("get_install_guide falls back to generic setup steps", async () => {
  const text = toolText(
    await modern("tools/call", {
      name: "get_install_guide",
      arguments: { slug: "workflow" },
    }),
  );
  assert.ok(text.includes("npm install @convex-dev/workflow"));
  assert.ok(
    text.includes('import workflow from "@convex-dev/workflow/convex.config.js";'),
  );
  assert.ok(text.includes("Confirm the import path"));
});

test("list_categories returns counts and links", async () => {
  const parsed = JSON.parse(
    toolText(await modern("tools/call", { name: "list_categories" })),
  );
  assert.equal(parsed.count, 1);
  assert.deepEqual(parsed.categories[0], {
    slug: "backend",
    label: "Backend",
    description: "Server side building blocks",
    components: 3,
    url: `${BASE}/categories/backend`,
    markdownUrl: `${BASE}/backend.md`,
    llmsUrl: `${BASE}/backend-llms.txt`,
  });
});

test("compare_components builds a table and reports what it skipped", async () => {
  const response = await modern("tools/call", {
    name: "compare_components",
    arguments: { slugs: ["rate-limiter", "workflow", "nope"] },
  });
  const text = toolText(response);
  assert.ok(text.startsWith("| | Rate Limiter | Workflow |"));
  assert.ok(text.includes("| Agent skill | yes | no |"));
  assert.ok(text.includes('No component found for "nope"'));
  assert.equal(resultOf(response).isError, false);
});

test("compare_components needs 2 to 4 distinct slugs", async () => {
  for (const slugs of [
    ["rate-limiter"],
    ["rate-limiter", "rate-limiter"],
    ["a", "b", "c", "d", "e"],
    "rate-limiter",
  ]) {
    const response = await modern("tools/call", {
      name: "compare_components",
      arguments: { slugs } as JsonObject,
    });
    assert.equal(resultOf(response).isError, true);
  }
});

test("tools/call needs a name and object arguments", async () => {
  assert.equal(errorOf(await legacy("tools/call", {})).code, -32602);
  assert.equal(
    errorOf(await legacy("tools/call", { name: "list_categories", arguments: [] }))
      .code,
    -32602,
  );
});

// ============ Resources ============

test("resources/list has the index and one entry per category", async () => {
  const result = resultOf(await modern("resources/list"));
  assert.ok(Array.isArray(result.resources));
  const uris = result.resources.map((r) => (r as JsonObject).uri);
  assert.deepEqual(uris, [
    "convex-components://index",
    "convex-components://category/backend",
  ]);
});

test("resources/templates/list has the category template", async () => {
  const result = resultOf(await modern("resources/templates/list"));
  assert.ok(Array.isArray(result.resourceTemplates));
  assert.equal(
    (result.resourceTemplates[0] as JsonObject).uriTemplate,
    "convex-components://category/{slug}",
  );
});

test("resources/read returns the index and a category", async () => {
  for (const [uri, expected] of [
    ["convex-components://index", "# Convex Components Directory"],
    ["convex-components://category/backend", "# Convex Backend Components"],
  ]) {
    const result = resultOf(await modern("resources/read", { uri }));
    assert.deepEqual(result.contents, [
      { uri, mimeType: "text/plain", text: expected },
    ]);
    assert.equal(result.cacheScope, "public");
  }
});

test("a missing resource uses the error code each era expects", async () => {
  const uri = "convex-components://category/nope";
  const modernError = errorOf(await modern("resources/read", { uri }));
  assert.equal(modernError.code, -32602);
  assert.deepEqual(modernError.data, { uri });
  assert.equal(errorOf(await legacy("resources/read", { uri })).code, -32002);
  assert.equal(
    errorOf(await modern("resources/read", { uri: "file:///etc/passwd" })).code,
    -32602,
  );
});

// ============ Robustness ============

test("a data source failure is an internal error with no detail", async () => {
  const broken: McpDataSource = {
    ...fakeData(),
    categories: async () => {
      throw new Error("database password is hunter2");
    },
  };
  const response = await modern("tools/call", { name: "list_categories" }, broken);
  const error = errorOf(response);
  assert.equal(error.code, -32603);
  assert.ok(!JSON.stringify(response.body).includes("hunter2"));
});

test("slug input accepts package names and page URLs", () => {
  assert.equal(normalizeSlugInput("rate-limiter"), "rate-limiter");
  assert.equal(normalizeSlugInput(" @convex-dev/rate-limiter "), "rate-limiter");
  assert.equal(normalizeSlugInput("@posthog/convex"), "posthog/convex");
  assert.equal(normalizeSlugInput(`${BASE}/posthog/convex/`), "posthog/convex");
  assert.equal(normalizeSlugInput(""), null);
  assert.equal(normalizeSlugInput(42), null);
  assert.equal(normalizeSlugInput("../admin"), null);
  assert.equal(normalizeSlugInput("a b"), null);
  assert.equal(normalizeSlugInput("x".repeat(121)), null);
});

// ============ Description served on GET ============

test("the JSON and Markdown descriptions name the server and every tool", () => {
  const endpoint = `${BASE}/api/mcp`;
  const json = buildMcpDiscovery(endpoint);
  assert.equal(json.title, "Convex Components Directory MCP");
  assert.equal(json.endpoint, endpoint);
  assert.equal(json.authentication, "none");
  assert.ok(Array.isArray(json.tools));
  assert.equal(json.tools.length, MCP_TOOLS.length);

  const markdown = buildMcpDiscoveryMarkdown(endpoint);
  assert.ok(markdown.startsWith("# Convex Components Directory MCP"));
  assert.ok(markdown.includes(endpoint));
  for (const tool of MCP_TOOLS) {
    assert.ok(markdown.includes(`\`${tool.name}\``));
  }
});
