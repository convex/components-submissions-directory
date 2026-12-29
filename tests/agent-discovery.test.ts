// Checks the machine-readable directory files (shared/agentFiles.ts) and the
// og-meta edge function's lists, alternate links, redirects and proxies,
// without Netlify, Convex or network. Upstream fetch and Deno.env are stubbed.
// Run with: node --test tests/*.test.ts
import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { parse } from "parse5";
import {
  buildComponentCatalog,
  buildComponentFrontmatter,
  buildFrontmatter,
  buildLlmsIndex,
  type AgentCategorySummary,
  type AgentPackage,
  type AgentUrlBuilders,
} from "../shared/agentFiles.ts";
import { buildCategoryUrls } from "../shared/categoryUrls.ts";
import { buildComponentUrls } from "../shared/componentUrls.ts";
import handler, {
  componentFilePaths,
  directoryListTarget,
  injectAlternateLinks,
  injectDirectoryList,
  listEtagToken,
  parseDirectoryCatalog,
  renderDirectoryList,
} from "../netlify/edge-functions/og-meta.ts";

const ORIGIN = "https://www.convex.dev";
const urls: AgentUrlBuilders = {
  component: buildComponentUrls,
  category: buildCategoryUrls,
};
const CONVEX_SITE = "https://giant-grouse-674.convex.site";
const CONVEX_CLOUD = "https://giant-grouse-674.convex.cloud";

const nasty = [
  '"><script>alert(1)</script>',
  "</div></div><h1>owned</h1>",
  "line one\nkey: injected\n---\n# heading",
  "a\u2028b\u2029c\u0085d",
  "Tom & Jerry's $& $' price: $5",
  "colon: hash # dash - [bracket] {brace} 'single'",
];

const categories: AgentCategorySummary[] = [
  { slug: "ai", label: "AI Agents", description: "Agent building blocks", count: 2 },
  { slug: "auth", label: "Auth", description: "", count: 1 },
];

const packages: AgentPackage[] = [
  {
    name: "@convex-dev/workpool",
    componentName: "Workpool",
    slug: "workpool",
    shortDescription: "Run work in\nparallel pools",
    category: "ai",
    version: "1.2.3",
    weeklyDownloads: 5000,
    npmUrl: "https://www.npmjs.com/package/@convex-dev/workpool",
    repositoryUrl: "https://github.com/convex/workpool",
    installCommand: "npm install @convex-dev/workpool",
    lastPublish: "2026-11-30T00:00:00.000Z",
    skillMd: "# skill",
  },
  {
    name: "@posthog/convex",
    slug: "posthog/convex",
    description: "Analytics",
    category: "retired-category",
    weeklyDownloads: 9000,
    skillMd: "# hidden skill",
    hideSeoAndSkillContentOnDetailPage: true,
  },
  { name: "no-slug-package" },
];

// ============ shared/agentFiles.ts ============

// A small reader for the frontmatter this repo writes: "key: value" lines
// between "---" fences, where a quoted value is a JSON string
function readFrontmatter(block: string): Record<string, string | number> {
  const lines = block.split("\n");
  assert.equal(lines[0], "---");
  assert.equal(lines[lines.length - 1], "---");
  const out: Record<string, string | number> = {};
  for (const line of lines.slice(1, -1)) {
    const match = /^([a-z_]+): (.*)$/.exec(line);
    assert.ok(match, `not a key: value line: ${JSON.stringify(line)}`);
    out[match[1]] = JSON.parse(match[2]) as string | number;
  }
  return out;
}

test("frontmatter keeps hostile text inside its own value", () => {
  for (const value of nasty) {
    const block = buildFrontmatter([
      ["name", value],
      ["after", "ok"],
    ]);
    // One line per key, whatever the value holds
    assert.equal(block.split("\n").length, 4);
    assert.equal(block.split(/\r|\u2028|\u2029|\u0085/).length, 1);
    assert.deepEqual(readFrontmatter(block), { name: value, after: "ok" });
  }
});

test("frontmatter leaves out empty values and writes numbers bare", () => {
  const block = buildFrontmatter([
    ["a", ""],
    ["b", undefined],
    ["c", null],
    ["d", 0],
    ["e", Number.NaN],
  ]);
  assert.equal(block, "---\nd: 0\n---");
});

test("component frontmatter links the page and files, and only a public skill", () => {
  const withSkill = readFrontmatter(
    buildComponentFrontmatter(packages[0], ORIGIN, urls, "AI Agents"),
  );
  assert.deepEqual(withSkill, {
    name: "Workpool",
    package: "@convex-dev/workpool",
    slug: "workpool",
    description: "Run work in parallel pools",
    category: "ai",
    category_label: "AI Agents",
    version: "1.2.3",
    weekly_downloads: 5000,
    install: "npm install @convex-dev/workpool",
    npm: "https://www.npmjs.com/package/@convex-dev/workpool",
    repository: "https://github.com/convex/workpool",
    canonical_url: `${ORIGIN}/components/workpool`,
    markdown_url: `${ORIGIN}/components/workpool/workpool.md`,
    llms_url: `${ORIGIN}/components/workpool/llms.txt`,
    skill_url: `${ORIGIN}/components/workpool/SKILL.md`,
    updated: "2026-11-30T00:00:00.000Z",
  });

  const hiddenSkill = readFrontmatter(
    buildComponentFrontmatter(packages[1], ORIGIN, urls),
  );
  assert.equal(hiddenSkill.skill_url, undefined);
  assert.equal(
    hiddenSkill.markdown_url,
    `${ORIGIN}/components/posthog/convex/convex.md`,
  );
});

test("llms.txt index links every category and stays short", () => {
  const body = buildLlmsIndex({
    origin: ORIGIN,
    urls,
    componentCount: 208,
    categories,
    agentInstruction: "Agents: read the skill.",
    updated: "2026-12-06",
  });
  assert.ok(body.startsWith("# Convex Components Directory\n\n> "));
  assert.ok(body.includes("208 components in 2 categories. Updated 2026-12-06."));
  assert.ok(
    body.includes(
      `- [AI Agents](${ORIGIN}/components/ai-llms.txt): 2 components. Agent building blocks.`,
    ),
  );
  // No description: no stray space or double period. One component: singular.
  assert.ok(body.includes(`- [Auth](${ORIGIN}/components/auth-llms.txt): 1 component.\n`));
  for (const file of ["llms-full.txt", "components.json", "components.md"]) {
    assert.ok(body.includes(`${ORIGIN}/components/${file}`), file);
  }
  assert.ok(body.includes(`${ORIGIN}/components/<slug>/<name>.md`));
  // The official list is linked when it isn't already a category above
  assert.ok(body.includes(`${ORIGIN}/components/get-convex-llms.txt`));

  // 14 categories with long descriptions still fit in one agent fetch
  const many = Array.from({ length: 14 }, (_, i) => ({
    slug: `category-${i}`,
    label: `Category ${i}`,
    description: "d".repeat(200),
    count: i,
  }));
  const big = buildLlmsIndex({
    origin: ORIGIN,
    urls,
    componentCount: 208,
    categories: many,
    agentInstruction: "Agents: read the skill.",
    updated: "2026-12-06",
  });
  assert.ok(big.length < 10_000, `index is ${big.length} characters`);
});

test("JSON catalog lists public fields only, most downloaded first", () => {
  const leaky = {
    ...packages[0],
    submitterEmail: "private",
    aiReviewSummary: "private",
  };
  const catalog = buildComponentCatalog({
    origin: ORIGIN,
    urls,
    packages: [leaky, packages[1], packages[2]],
    categories,
    generatedAt: "2026-12-06T00:00:00.000Z",
  });

  // The package without a slug has no page, so it isn't listed
  assert.equal(catalog.count, 2);
  assert.deepEqual(
    catalog.components.map((c) => c.slug),
    ["posthog/convex", "workpool"],
  );
  assert.deepEqual(catalog.components[1], {
    slug: "workpool",
    name: "Workpool",
    packageName: "@convex-dev/workpool",
    description: "Run work in parallel pools",
    category: "ai",
    categoryLabel: "AI Agents",
    version: "1.2.3",
    weeklyDownloads: 5000,
    installCommand: "npm install @convex-dev/workpool",
    npmUrl: "https://www.npmjs.com/package/@convex-dev/workpool",
    repositoryUrl: "https://github.com/convex/workpool",
    url: `${ORIGIN}/components/workpool`,
    markdownUrl: `${ORIGIN}/components/workpool/workpool.md`,
    llmsUrl: `${ORIGIN}/components/workpool/llms.txt`,
    skillUrl: `${ORIGIN}/components/workpool/SKILL.md`,
    updatedAt: "2026-11-30T00:00:00.000Z",
  });
  assert.ok(!JSON.stringify(catalog).includes("private"));

  const posthog = catalog.components[0];
  assert.equal(posthog.skillUrl, null);
  assert.equal(posthog.categoryLabel, null);
  assert.equal(posthog.installCommand, "npm install @posthog/convex");
  assert.equal(catalog.categories[0].llmsUrl, `${ORIGIN}/components/ai-llms.txt`);
  assert.equal(catalog.categories[0].url, `${ORIGIN}/components/categories/ai`);
});

// ============ og-meta.ts helpers ============

type Node = {
  nodeName: string;
  attrs?: Array<{ name: string; value: string }>;
  childNodes?: Node[];
  value?: string;
};

function findAll(node: Node, match: (n: Node) => boolean, out: Node[] = []): Node[] {
  if (match(node)) out.push(node);
  for (const child of node.childNodes ?? []) findAll(child, match, out);
  return out;
}

const attr = (node: Node, name: string) =>
  node.attrs?.find((a) => a.name === name)?.value;

function textOf(node: Node): string {
  if (node.nodeName === "#text") return node.value ?? "";
  return (node.childNodes ?? []).map(textOf).join("");
}

const PAGE = `<!doctype html>
<html>
  <head>
    <title>convex components</title>
    <link rel="canonical" href="https://www.convex.dev/components" />
    <link rel="alternate" type="text/plain" href="https://www.convex.dev/components/llms.txt" title="llms.txt" data-agent-alt />
    <link rel="alternate" type="application/json" href="https://www.convex.dev/components/components.json" title="components.json" data-agent-alt />
    <link rel="alternate" hreflang="fr" href="https://example.com/fr" />
    <meta name="robots" content="index, follow" />
  </head>
  <body>
    <div id="root"><div class="shell">shell</div><!--directory-list--></div>
  </body>
</html>`;

function catalogJson(category?: string) {
  return {
    components: [
      {
        slug: "workpool",
        name: "@convex-dev/workpool",
        componentName: "Workpool",
        shortDescription: "Pools",
        category: "ai",
      },
      {
        slug: "posthog/convex",
        name: "@posthog/convex",
        description: "x".repeat(500),
        category: "ai",
      },
      { name: "no slug" },
      "junk",
    ],
    categories: [
      { category: "ai", label: "AI Agents", count: 17 },
      { category: "auth", label: "Auth", count: 20 },
      { label: "no slug" },
    ],
    categoryData: category
      ? { slug: category, label: "AI Agents", description: "Agent parts" }
      : null,
  };
}

test("catalog parsing drops malformed rows and requires a confirmed category", () => {
  const list = parseDirectoryCatalog(catalogJson());
  assert.ok(list);
  assert.equal(list.category, null);
  assert.deepEqual(
    list.components.map((c) => c.slug),
    ["workpool", "posthog/convex"],
  );
  assert.equal(list.components[0].name, "Workpool");
  assert.equal(list.components[1].description.length, 200);
  assert.deepEqual(list.categories, [
    { slug: "ai", label: "AI Agents", count: 17 },
    { slug: "auth", label: "Auth", count: 20 },
  ]);

  assert.equal(parseDirectoryCatalog(catalogJson("ai"), "ai")?.category?.label, "AI Agents");
  // The backend answers an unknown category with null categoryData
  assert.equal(parseDirectoryCatalog(catalogJson(), "bogus"), null);
  assert.equal(parseDirectoryCatalog(catalogJson("ai"), "auth"), null);
  for (const bad of [null, "text", [], {}, { components: [] }, { components: "x" }]) {
    assert.equal(parseDirectoryCatalog(bad), null);
  }
});

test("directory list survives hostile component text", () => {
  for (const value of nasty) {
    const list = parseDirectoryCatalog({
      components: [{ slug: "safe", name: value, shortDescription: value }],
      categories: [{ category: "ai", label: value, count: 1 }],
      categoryData: { slug: "ai", label: value, description: value },
    }, "ai");
    assert.ok(list);
    const html = injectDirectoryList(PAGE, renderDirectoryList(list));
    const doc = parse(html) as unknown as Node;

    // Still one #root, with the shell first and the hidden list last
    const root = findAll(doc, (n) => attr(n, "id") === "root");
    assert.equal(root.length, 1);
    const children = root[0].childNodes ?? [];
    assert.equal(children.length, 2);
    assert.equal(attr(children[0], "class"), "shell");
    assert.equal(attr(children[1], "data-seo-prerender"), "");
    assert.equal(attr(children[1], "style"), "display:none;");

    // No element the list didn't mean to create
    assert.equal(findAll(doc, (n) => n.nodeName === "script").length, 0);
    assert.equal(findAll(doc, (n) => n.nodeName === "h1").length, 1);
    const clean = value.replace(/\s+/g, " ").trim();
    assert.equal(textOf(findAll(doc, (n) => n.nodeName === "h1")[0]), clean);
  }
});

test("directory list links every component, category and file", () => {
  const list = parseDirectoryCatalog(catalogJson("ai"), "ai");
  assert.ok(list);
  const doc = parse(injectDirectoryList(PAGE, renderDirectoryList(list))) as unknown as Node;
  const hrefs = findAll(doc, (n) => n.nodeName === "a").map((a) => attr(a, "href"));
  for (const href of [
    `${ORIGIN}/components`,
    `${ORIGIN}/components/workpool`,
    `${ORIGIN}/components/posthog/convex`,
    `${ORIGIN}/components/categories/auth`,
    `${ORIGIN}/components/ai.md`,
    `${ORIGIN}/components/ai-llms.txt`,
    `${ORIGIN}/components/llms.txt`,
    `${ORIGIN}/components/llms-full.txt`,
    `${ORIGIN}/components/components.json`,
  ]) {
    assert.ok(hrefs.includes(href), href);
  }
});

test("list falls back to the start of #root without the marker", () => {
  const html = injectDirectoryList(
    PAGE.replace("<!--directory-list-->", ""),
    "<div data-seo-prerender></div>",
  );
  assert.ok(html.includes('<div id="root"><div data-seo-prerender></div><div class="shell">'));
});

test("alternate links replace the defaults and nothing else", () => {
  const html = injectAlternateLinks(PAGE, [
    { type: "text/markdown", href: `${ORIGIN}/components/a.md`, title: 'A "quoted" <title>' },
  ]);
  const doc = parse(html) as unknown as Node;
  const alternates = findAll(
    doc,
    (n) => n.nodeName === "link" && attr(n, "rel") === "alternate",
  );
  assert.deepEqual(
    alternates.map((n) => [attr(n, "href"), attr(n, "title")]),
    [
      ["https://example.com/fr", undefined],
      [`${ORIGIN}/components/a.md`, 'A "quoted" <title>'],
    ],
  );
  assert.equal(findAll(doc, (n) => attr(n, "rel") === "canonical").length, 1);
  // No links for this page: the defaults stay
  assert.equal(injectAlternateLinks(PAGE, []), PAGE);
});

test("component file paths encode each slug segment", () => {
  assert.deepEqual(componentFilePaths("posthog/convex"), {
    page: "/components/posthog/convex",
    markdown: "/components/posthog/convex/convex.md",
    llms: "/components/posthog/convex/llms.txt",
    skill: "/components/posthog/convex/SKILL.md",
  });
  assert.equal(componentFilePaths("a b/c?d").markdown, "/components/a%20b/c%3Fd/c%3Fd.md");
  // A slug can't turn the path into another host
  assert.ok(componentFilePaths("//evil.example").markdown.startsWith("/components/evil.example/"));
});

test("only the directory and category pages get a list", () => {
  assert.deepEqual(directoryListTarget("/components"), {});
  assert.deepEqual(directoryListTarget("/components/"), {});
  assert.deepEqual(directoryListTarget("/components/categories/durable-functions"), {
    category: "durable-functions",
  });
  for (const path of [
    "/components/submit",
    "/components/categories",
    "/components/categories/AI",
    "/components/categories/ai/extra",
    "/components/categories/a&sortBy=newest",
    "/components/workpool",
  ]) {
    assert.equal(directoryListTarget(path), null, path);
  }
});

test("list ETag changes with the deploy and the day", () => {
  const day = new Date("2026-12-06T23:59:59Z");
  assert.equal(listEtagToken('"abc"', day), "abc-list-2026-12-06");
  assert.equal(listEtagToken('W/"abc"', day), "abc-list-2026-12-06");
  assert.notEqual(
    listEtagToken('"abc"', day),
    listEtagToken('"abc"', new Date("2026-12-07T00:00:00Z")),
  );
  assert.equal(listEtagToken(null, day), null);
  assert.equal(listEtagToken('""', day), null);
});

// ============ og-meta.ts handler ============

type Upstream = (url: string, init?: RequestInit) => Response | Promise<Response>;

const realFetch = globalThis.fetch;
const globals = globalThis as unknown as { Deno?: unknown };
globals.Deno = { env: { get: () => undefined } };

afterEach(() => {
  globalThis.fetch = realFetch;
});

// Routes upstream requests by URL and records them
function stubFetch(upstream: Upstream): string[] {
  const calls: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push(url);
    return upstream(url, init);
  }) as typeof fetch;
  return calls;
}

const staticPage = (init?: { status?: number }) => ({
  next: async () =>
    new Response(init?.status === 304 ? null : PAGE, {
      status: init?.status ?? 200,
      headers:
        init?.status === 304
          ? { etag: '"static"' }
          : {
              "content-type": "text/html; charset=UTF-8",
              "cache-control": "public,max-age=0,must-revalidate",
              "content-length": String(PAGE.length),
              etag: '"static"',
            },
    }),
});

const noNext = {
  next: async (): Promise<Response> => {
    throw new Error("should not fall through to the static site");
  },
};

// Convex query API answer for packages:getComponentBySlug
function componentAnswer(found: Record<string, unknown>) {
  return (url: string, init?: RequestInit) => {
    assert.equal(url, `${CONVEX_CLOUD}/api/query`);
    const { args } = JSON.parse(String(init?.body)) as { args: { slug: string } };
    return Response.json({ status: "success", value: found[args.slug] ?? null });
  };
}

const get = (path: string, headers?: Record<string, string>) =>
  new Request(`https://www.convex.dev${path}`, { headers });

test("new files are proxied with their type, canonical Link and CORS", async () => {
  const cases: Array<[string, string, string]> = [
    ["/components/llms.txt", "/api/llms.txt", "text/plain; charset=utf-8"],
    ["/components/llms-full.txt", "/api/llms-full.txt", "text/plain; charset=utf-8"],
    ["/components/components.json", "/api/components.json", "application/json; charset=utf-8"],
    ["/components/components.md", "/api/markdown-index", "text/markdown; charset=utf-8"],
    ["/components/get-convex.md", "/api/get-convex-markdown", "text/markdown; charset=utf-8"],
    ["/components/ai-llms.txt", "/api/category-llms?slug=ai", "text/plain; charset=utf-8"],
    ["/components/posthog/convex/llms.txt", "/api/component-llms?slug=posthog%2Fconvex", "text/plain; charset=utf-8"],
  ];
  for (const [path, upstreamPath, type] of cases) {
    const calls = stubFetch(
      () =>
        new Response("body", {
          headers: {
            link: '<https://www.convex.dev/components>; rel="canonical"',
            "set-cookie": "upstream=1",
          },
        }),
    );
    const res = await handler(get(path), noNext);
    assert.deepEqual(calls, [`${CONVEX_SITE}${upstreamPath}`], path);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-type"), type);
    assert.equal(res.headers.get("link"), '<https://www.convex.dev/components>; rel="canonical"');
    assert.equal(res.headers.get("access-control-allow-origin"), "*");
    assert.equal(res.headers.get("cache-control"), "public, max-age=300, s-maxage=600");
    // Only the headers named in the function reach the visitor
    assert.equal(res.headers.get("set-cookie"), null);
    assert.equal(await res.text(), "body");
  }
});

test("a category keeps /components/<name>.md even when a component shares the name", async () => {
  const calls = stubFetch((url) => {
    assert.equal(url, `${CONVEX_SITE}/api/category-markdown?slug=auth`);
    return new Response("# Auth category");
  });
  const res = await handler(get("/components/auth.md"), noNext);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "# Auth category");
  assert.equal(calls.length, 1);
});

test("/components/<slug>.md redirects to an approved component's markdown", async () => {
  const lookup = componentAnswer({
    workpool: { name: "w", description: "", slug: "workpool", reviewStatus: "approved" },
    "posthog/convex": { name: "p", description: "", slug: "posthog/convex", reviewStatus: "approved" },
    pending: { name: "x", description: "", slug: "pending", reviewStatus: "pending" },
  });
  const upstream: Upstream = (url, init) =>
    url.startsWith(`${CONVEX_SITE}/api/category-markdown`)
      ? new Response("# Not Found", { status: 404 })
      : lookup(url, init);

  for (const [path, location] of [
    ["/components/workpool.md", "/components/workpool/workpool.md"],
    ["/components/posthog/convex.md", "/components/posthog/convex/convex.md"],
    ["/components/posthog%2Fconvex.md", "/components/posthog/convex/convex.md"],
  ]) {
    stubFetch(upstream);
    const res = await handler(get(path), staticPage());
    assert.equal(res.status, 301, path);
    assert.equal(res.headers.get("location"), location);
    assert.equal(res.headers.get("cache-control"), "public, max-age=300");
  }

  // Not a category and not an approved component: what was served before
  stubFetch(upstream);
  const missing = await handler(get("/components/nope.md"), noNext);
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), "# Not Found");

  stubFetch(upstream);
  const pending = await handler(get("/components/pending.md"), noNext);
  assert.equal(pending.status, 404);

  stubFetch(upstream);
  const nested = await handler(get("/components/no/such.md"), staticPage());
  assert.equal(nested.status, 200);
  assert.ok((await nested.text()).includes('<div id="root">'));

  // A category's llms.txt name is never tried as a component
  const calls = stubFetch(() => new Response("# Not Found", { status: 404 }));
  const llms = await handler(get("/components/workpool-llms.txt"), noNext);
  assert.equal(llms.status, 404);
  assert.equal(calls.length, 1);
});

test("the directory page carries its component list and is cached at the edge", async () => {
  const calls = stubFetch((url) => {
    assert.equal(url, `${CONVEX_SITE}/api/directory-page?sortBy=downloads`);
    return Response.json(catalogJson());
  });
  const res = await handler(get("/components?utm_source=x"), staticPage());
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(res.headers.get("netlify-cdn-cache-control"), "public, s-maxage=3600");
  // One cached copy whatever the query string (?q=, utm tags)
  assert.equal(res.headers.get("netlify-vary"), "query=_list");
  assert.equal(res.headers.get("cache-control"), "public,max-age=0,must-revalidate");
  assert.equal(res.headers.get("content-length"), null);
  assert.match(res.headers.get("etag") ?? "", /^W\/"static-list-\d{4}-\d\d-\d\d"$/);

  const html = await res.text();
  const doc = parse(html) as unknown as Node;
  const links = findAll(doc, (n) => n.nodeName === "a").map((a) => attr(a, "href"));
  assert.ok(links.includes(`${ORIGIN}/components/workpool`));
  assert.ok(links.includes(`${ORIGIN}/components/posthog/convex`));
  assert.equal(attr(findAll(doc, (n) => attr(n, "rel") === "canonical")[0], "href"), `${ORIGIN}/components`);
  // Directory keeps the default alternate links from index.html
  assert.equal(findAll(doc, (n) => attr(n, "data-agent-alt") !== undefined).length, 2);
});

test("a category page lists its components and links its own files", async () => {
  stubFetch((url) => {
    assert.equal(url, `${CONVEX_SITE}/api/directory-page?sortBy=downloads&category=ai`);
    return Response.json(catalogJson("ai"));
  });
  const res = await handler(get("/components/categories/ai/"), staticPage());
  const doc = parse(await res.text()) as unknown as Node;
  assert.equal(textOf(findAll(doc, (n) => n.nodeName === "h1")[0]), "AI Agents");
  assert.deepEqual(
    findAll(doc, (n) => attr(n, "data-agent-alt") !== undefined).map((n) => attr(n, "href")),
    [
      `${ORIGIN}/components/ai.md`,
      `${ORIGIN}/components/ai-llms.txt`,
      `${ORIGIN}/components/components.json`,
    ],
  );
  assert.equal(
    attr(findAll(doc, (n) => attr(n, "rel") === "canonical")[0], "href"),
    `${ORIGIN}/components/categories/ai`,
  );
});

test("the Most Recent page lists newest first and links no category files", async () => {
  stubFetch((url) => {
    assert.equal(url, `${CONVEX_SITE}/api/directory-page?sortBy=newest&category=most-recent`);
    return Response.json(catalogJson("most-recent"));
  });
  const res = await handler(get("/components/categories/most-recent"), staticPage());
  const html = await res.text();
  assert.ok(html.includes("data-seo-prerender"));
  assert.ok(!html.includes("most-recent.md"));
  assert.ok(!html.includes("most-recent-llms.txt"));
});

test("when the catalog is unavailable the page is served as before, uncached", async () => {
  const failures: Upstream[] = [
    () => new Response("down", { status: 503 }),
    () => new Response("<html>not json</html>"),
    () => Response.json({ components: [] }),
    () => {
      throw new Error("network");
    },
  ];
  for (const failure of failures) {
    stubFetch(failure);
    const res = await handler(get("/components"), staticPage());
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("netlify-cdn-cache-control"), null);
    assert.equal(res.headers.get("etag"), null);
    const html = await res.text();
    assert.ok(!html.includes("data-seo-prerender"));
    assert.ok(html.includes('<div class="shell">shell</div>'));
  }

  // Unknown category: no list, nothing cached
  stubFetch(() => Response.json(catalogJson()));
  const bogus = await handler(get("/components/categories/bogus"), staticPage());
  assert.equal(bogus.headers.get("netlify-cdn-cache-control"), null);
  assert.ok(!(await bogus.text()).includes("data-seo-prerender"));
});

test("revalidating a current copy gets a 304 without a catalog fetch", async () => {
  let calls = stubFetch(() => Response.json(catalogJson()));
  const first = await handler(get("/components"), staticPage());
  const etag = first.headers.get("etag");
  assert.ok(etag);

  calls = stubFetch(() => Response.json(catalogJson()));
  const current = await handler(get("/components", { "if-none-match": etag }), staticPage());
  assert.equal(current.status, 304);
  assert.equal(current.headers.get("etag"), etag);
  assert.equal(calls.length, 0);

  // A copy from another day or deploy is rebuilt with a fresh list
  calls = stubFetch(() => Response.json(catalogJson()));
  const stale = await handler(
    get("/components", { "if-none-match": 'W/"static-list-2020-01-01"' }),
    staticPage(),
  );
  assert.equal(stale.status, 200);
  assert.equal(calls.length, 1);
  assert.ok((await stale.text()).includes("data-seo-prerender"));

  // The static site's own 304 passes through untouched
  calls = stubFetch(() => Response.json(catalogJson()));
  const passthrough = await handler(
    get("/components", { "if-none-match": '"static"' }),
    staticPage({ status: 304 }),
  );
  assert.equal(passthrough.status, 304);
  assert.equal(calls.length, 0);
});

test("other pages are untouched by the list", async () => {
  const calls = stubFetch(() => Response.json(catalogJson()));
  const res = await handler(get("/components/submit"), staticPage());
  assert.equal(calls.length, 0);
  assert.equal(res.headers.get("netlify-cdn-cache-control"), null);
  assert.equal(res.headers.get("netlify-vary"), null);
  assert.equal(res.headers.get("etag"), '"static"');
  const html = await res.text();
  assert.ok(!html.includes("data-seo-prerender"));
  assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}/components/submit" />`));

  // HEAD never builds or caches a list
  const head = await handler(
    new Request("https://www.convex.dev/components", { method: "HEAD" }),
    staticPage(),
  );
  assert.equal(calls.length, 0);
  assert.equal(head.headers.get("netlify-cdn-cache-control"), null);
});

test("a component page links its own files in the head and the prerendered copy", async () => {
  stubFetch(
    componentAnswer({
      workpool: {
        name: "@convex-dev/workpool",
        componentName: "Workpool",
        description: "Pools",
        slug: "workpool",
        reviewStatus: "approved",
        skillMd: "# skill",
      },
      quiet: {
        name: "quiet",
        description: "No public skill",
        slug: "quiet",
        reviewStatus: "approved",
        skillMd: "# skill",
        hideSeoAndSkillContentOnDetailPage: true,
      },
      held: {
        name: "held",
        description: "",
        slug: "held",
        reviewStatus: "approved",
        securityHidden: true,
      },
    }),
  );

  const alternates = async (path: string) => {
    const res = await handler(get(path), staticPage());
    const doc = parse(await res.text()) as unknown as Node;
    return {
      head: findAll(doc, (n) => attr(n, "data-agent-alt") !== undefined).map((n) => attr(n, "href")),
      body: findAll(doc, (n) => n.nodeName === "a").map((a) => attr(a, "href")),
    };
  };

  const workpool = await alternates("/components/workpool");
  const files = [
    `${ORIGIN}/components/workpool/workpool.md`,
    `${ORIGIN}/components/workpool/llms.txt`,
    `${ORIGIN}/components/workpool/SKILL.md`,
  ];
  assert.deepEqual(workpool.head, files);
  for (const file of files) assert.ok(workpool.body.includes(file), file);

  const quiet = await alternates("/components/quiet");
  assert.deepEqual(quiet.head, [
    `${ORIGIN}/components/quiet/quiet.md`,
    `${ORIGIN}/components/quiet/llms.txt`,
  ]);
  assert.ok(!quiet.body.some((href) => href?.endsWith("SKILL.md")));

  // Hidden for security review: the directory's default links stay
  const held = await alternates("/components/held");
  assert.deepEqual(held.head, [
    `${ORIGIN}/components/llms.txt`,
    `${ORIGIN}/components/components.json`,
  ]);
});
