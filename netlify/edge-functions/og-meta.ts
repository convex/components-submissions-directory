const defaultConvexCloudUrl = "https://giant-grouse-674.convex.cloud";

const SITE_NAME = "Convex Components";
const SITE_ORIGIN = "https://www.convex.dev";

function getOgImageUrl(title: string): string {
  return `https://www.convex.dev/api/og?title=${encodeURIComponent(title)}`;
}

type ReviewStatus =
  | "pending"
  | "in_review"
  | "approved"
  | "changes_requested"
  | "rejected";

function extractSlug(pathname: string): string | null {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  const match = normalized.match(/^\/components\/([^/.]+(?:\/[^/.]+)*)$/);
  if (!match) return null;
  const slug = match[1];
  const reserved = [
    "submit",
    "admin",
    "login",
    "callback",
    "profile",
    "submissions",
    "documentation",
    "dashboard",
    "badge",
    "categories",
    "_img",
    "_src",
  ];
  if (
    reserved.includes(slug) ||
    slug.startsWith("submit/") ||
    slug.startsWith("submissions/") ||
    slug.startsWith("badge/") ||
    slug.startsWith("_img/") ||
    slug.startsWith("_src/") ||
    slug.startsWith("callback/") ||
    slug.startsWith("categories/") ||
    slug.startsWith("dashboard/") ||
    slug.startsWith("documentation/") ||
    slug.startsWith("profile/")
  ) {
    return null;
  }
  return slug;
}

// Routes that must never be indexed. Netlify [[headers]] rules do not apply
// to URLs handled by an edge function, so the X-Robots-Tag header has to be
// set here. Exact matches only: /components/submit IS indexed and must never
// match. /components/submissions is admin only (client redirects non-admins
// to /components), so crawlers get noindex to drop the previously live URL.
function isNoindexPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "");
  return (
    path === "/components/submissions" ||
    path === "/components/submissions/admin" ||
    path.startsWith("/components/submissions/admin/") ||
    path === "/components/callback" ||
    path === "/components/dashboard" ||
    path === "/components/profile" ||
    path.startsWith("/components/profile/") ||
    path === "/components/documentation" ||
    path.startsWith("/components/documentation/")
  );
}

function escapeAttr(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Escape text destined for HTML body content.
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// Convert plain text with blank-line paragraphs into <p> blocks.
function paragraphs(text: string): string {
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br/>")}</p>`)
    .join("");
}

// Hidden from users to avoid a flash of unstyled content before React mounts
// (the page stays blank during load, then the real app renders). The block is
// still present in the first-pass HTML, so crawlers that do not execute JS read
// it; createRoot() removes it on mount.
const SEO_WRAP_STYLE = "display:none;";

// Build the crawlable body for a component detail page.
function renderComponentSeoBody(c: ComponentData): string {
  const title = escapeHtml(c.componentName || c.name);
  const intro = c.seoValueProp || c.shortDescription || c.description || "";
  const about = c.longDescription || c.generatedDescription || "";

  const parts: string[] = [];
  parts.push(
    `<nav><a href="/components">Convex Components</a></nav>`
  );
  parts.push(`<h1>${title}</h1>`);
  if (intro) parts.push(`<p>${escapeHtml(intro)}</p>`);

  if (c.installCommand) {
    parts.push(
      `<h2>Installation</h2><pre><code>${escapeHtml(c.installCommand)}</code></pre>`
    );
  }

  if (about && about !== intro) {
    parts.push(`<h2>About ${title}</h2>${paragraphs(about)}`);
  }

  if (c.seoBenefits && c.seoBenefits.length > 0) {
    const items = c.seoBenefits
      .map((b) => `<li>${escapeHtml(b)}</li>`)
      .join("");
    parts.push(`<h2>Benefits</h2><ul>${items}</ul>`);
  }

  if (c.seoUseCases && c.seoUseCases.length > 0) {
    const items = c.seoUseCases
      .map(
        (u) =>
          `<h3>${escapeHtml(u.query)}</h3>${paragraphs(u.answer)}`
      )
      .join("");
    parts.push(`<h2>Use cases</h2>${items}`);
  }

  if (c.seoFaq && c.seoFaq.length > 0) {
    const items = c.seoFaq
      .map(
        (f) =>
          `<h3>${escapeHtml(f.question)}</h3>${paragraphs(f.answer)}`
      )
      .join("");
    parts.push(`<h2>Frequently asked questions</h2>${items}`);
  }

  const links: string[] = [];
  if (c.npmUrl)
    links.push(`<li><a href="${escapeAttr(c.npmUrl)}">npm package</a></li>`);
  if (c.repositoryUrl)
    links.push(
      `<li><a href="${escapeAttr(c.repositoryUrl)}">Source repository</a></li>`
    );
  if (c.homepageUrl)
    links.push(
      `<li><a href="${escapeAttr(c.homepageUrl)}">Homepage</a></li>`
    );
  if (c.demoUrl)
    links.push(`<li><a href="${escapeAttr(c.demoUrl)}">Live demo</a></li>`);
  if (links.length > 0) {
    parts.push(`<h2>Links</h2><ul>${links.join("")}</ul>`);
  }

  // Same files the <link rel="alternate"> tags point at, as links a reader
  // of the page text (or its markdown conversion) can follow
  const alternates = componentAlternates(c);
  if (alternates.length > 0) {
    parts.push(
      `<h2>Machine-readable versions</h2>${renderLinkList(alternates)}`
    );
  }

  return `<div data-seo-prerender style="${SEO_WRAP_STYLE}">${parts.join("")}</div>`;
}

// ============ AGENT FILE LINKS ============

export type AlternateLink = { type: string; href: string; title: string };

function renderLinkList(links: AlternateLink[]): string {
  const items = links
    .map(
      (link) =>
        `<li><a href="${escapeAttr(link.href)}">${escapeHtml(link.title)}</a></li>`
    )
    .join("");
  return `<ul>${items}</ul>`;
}

// Paths of a component's page and files. Same scheme as
// shared/componentUrls.ts, repeated here because edge functions are bundled
// on their own. Slugs can contain "/" (posthog/convex), so each segment is
// encoded separately.
export function componentFilePaths(slug: string): {
  page: string;
  markdown: string;
  llms: string;
  skill: string;
} {
  const segments = slug.split("/").filter((part) => part.length > 0);
  const page = `/components/${segments.map(encodeURIComponent).join("/")}`;
  const leaf = encodeURIComponent(segments[segments.length - 1] ?? slug);
  return {
    page,
    markdown: `${page}/${leaf}.md`,
    llms: `${page}/llms.txt`,
    skill: `${page}/SKILL.md`,
  };
}

// The machine-readable versions of a component page. None for a component
// hidden for security review (its files only hold a notice) or one without
// a slug.
function componentAlternates(c: ComponentData): AlternateLink[] {
  if (!c.slug || c.securityHidden) return [];
  const paths = componentFilePaths(c.slug);
  const name = c.componentName || c.name;
  const links: AlternateLink[] = [
    {
      type: "text/markdown",
      href: `${SITE_ORIGIN}${paths.markdown}`,
      title: `${name} (Markdown)`,
    },
    {
      type: "text/plain",
      href: `${SITE_ORIGIN}${paths.llms}`,
      title: `${name} (llms.txt)`,
    },
  ];
  // Same rule as /api/skill: only link a skill that is public
  if (c.skillMd && c.hideSeoAndSkillContentOnDetailPage !== true) {
    links.push({
      type: "text/markdown",
      href: `${SITE_ORIGIN}${paths.skill}`,
      title: `${name} agent skill (SKILL.md)`,
    });
  }
  return links;
}

// Built-in category of every component, newest first. Same slug as
// shared/recentCategory.ts.
const RECENT_CATEGORY_SLUG = "most-recent";

function categoryAlternates(slug: string, label: string): AlternateLink[] {
  // Most Recent has no files of its own: llms.txt lists every component
  if (slug === RECENT_CATEGORY_SLUG) return [];
  const base = `${SITE_ORIGIN}/components/${encodeURIComponent(slug)}`;
  return [
    { type: "text/markdown", href: `${base}.md`, title: `${label} (Markdown)` },
    {
      type: "text/plain",
      href: `${base}-llms.txt`,
      title: `${label} (llms.txt)`,
    },
  ];
}

const COMPONENTS_JSON_FILE: AlternateLink = {
  type: "application/json",
  href: `${SITE_ORIGIN}/components/components.json`,
  title: "components.json (every component as JSON)",
};

// Files for the whole directory. index.html carries llms.txt, components.md
// and components.json as its default <link rel="alternate"> tags.
const DIRECTORY_FILES: AlternateLink[] = [
  {
    type: "text/plain",
    href: `${SITE_ORIGIN}/components/llms.txt`,
    title: "llms.txt (index of categories and URL patterns)",
  },
  {
    type: "text/plain",
    href: `${SITE_ORIGIN}/components/llms-full.txt`,
    title: "llms-full.txt (every component)",
  },
  COMPONENTS_JSON_FILE,
  {
    type: "text/markdown",
    href: `${SITE_ORIGIN}/components/components.md`,
    title: "components.md (every component in Markdown)",
  },
];

// index.html marks its default alternate links with data-agent-alt so a page
// with its own files can swap them out
const AGENT_ALT_TAG = /[ \t]*<link\b[^>]*\bdata-agent-alt\b[^>]*>\r?\n?/g;

// Replace the directory-level <link rel="alternate"> tags with this page's
export function injectAlternateLinks(
  html: string,
  links: AlternateLink[]
): string {
  if (links.length === 0 || !html.includes("</head>")) return html;
  const tags = links
    .map(
      (link) =>
        `    <link rel="alternate" type="${escapeAttr(link.type)}" href="${escapeAttr(link.href)}" title="${escapeAttr(link.title)}" data-agent-alt />`
    )
    .join("\n");
  return html
    .replace(AGENT_ALT_TAG, "")
    .replace("</head>", () => `${tags}\n  </head>`);
}

// ============ DIRECTORY AND CATEGORY LIST ============
// The directory and category pages are drawn by JavaScript, so without this
// a plain fetch of /components sees no components at all. The list below is
// built from the same catalog the page itself loads.

type ListComponent = { slug: string; name: string; description: string };
type ListCategory = { slug: string; label: string; count: number };

export type DirectoryList = {
  // Set on a category page, null on the directory
  category: (ListCategory & { description: string }) | null;
  categories: ListCategory[];
  components: ListComponent[];
};

const LIST_DESCRIPTION_MAX = 200;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function clip(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1).trimEnd()}…` : value;
}

// Reads the /api/directory-page response. Null when it isn't a catalog, has
// no components, or (on a category page) doesn't confirm the category.
export function parseDirectoryCatalog(
  data: unknown,
  categorySlug?: string
): DirectoryList | null {
  if (!isRecord(data) || !Array.isArray(data.components)) return null;

  const components: ListComponent[] = [];
  for (const item of data.components) {
    if (!isRecord(item)) continue;
    const slug = text(item.slug);
    const name = text(item.componentName) || text(item.name);
    if (!slug || !name) continue;
    components.push({
      slug,
      name,
      description: clip(
        text(item.shortDescription) || text(item.description),
        LIST_DESCRIPTION_MAX
      ),
    });
  }
  if (components.length === 0) return null;

  const categories: ListCategory[] = [];
  if (Array.isArray(data.categories)) {
    for (const item of data.categories) {
      if (!isRecord(item)) continue;
      const slug = text(item.category);
      const label = text(item.label);
      if (slug && label) {
        categories.push({ slug, label, count: count(item.count) });
      }
    }
  }

  let category: DirectoryList["category"] = null;
  if (categorySlug !== undefined) {
    const info = data.categoryData;
    if (!isRecord(info) || text(info.slug) !== categorySlug) return null;
    category = {
      slug: categorySlug,
      label: text(info.label) || categorySlug,
      description: text(info.description),
      count: components.length,
    };
  }

  return { category, categories, components };
}

// The crawlable copy of a directory or category page: every component with
// its link and description, the categories, and the machine-readable files
export function renderDirectoryList(list: DirectoryList): string {
  const parts: string[] = [];
  const total = list.components.length;
  const noun = total === 1 ? "component" : "components";

  if (list.category) {
    parts.push(
      `<nav><a href="${SITE_ORIGIN}/components">Convex Components</a></nav>`
    );
    parts.push(`<h1>${escapeHtml(list.category.label)}</h1>`);
    if (list.category.description) {
      parts.push(`<p>${escapeHtml(list.category.description)}</p>`);
    }
    parts.push(`<p>${total} ${noun} in this category.</p>`);
  } else {
    parts.push(`<h1>Convex Components</h1>`);
    parts.push(
      `<p>${total} open-source ${noun} for the Convex backend platform.</p>`
    );
  }

  const items = list.components
    .map((c) => {
      const href = `${SITE_ORIGIN}${componentFilePaths(c.slug).page}`;
      const description = c.description ? `: ${escapeHtml(c.description)}` : "";
      return `<li><a href="${escapeAttr(href)}">${escapeHtml(c.name)}</a>${description}</li>`;
    })
    .join("");
  parts.push(`<h2>Components</h2><ul>${items}</ul>`);

  if (list.categories.length > 0) {
    const categoryItems = list.categories
      .map((cat) => {
        const href = `${SITE_ORIGIN}/components/categories/${encodeURIComponent(cat.slug)}`;
        return `<li><a href="${escapeAttr(href)}">${escapeHtml(cat.label)}</a> (${cat.count})</li>`;
      })
      .join("");
    parts.push(`<h2>Categories</h2><ul>${categoryItems}</ul>`);
  }

  const files = list.category
    ? [
        ...categoryAlternates(list.category.slug, list.category.label),
        ...DIRECTORY_FILES,
      ]
    : DIRECTORY_FILES;
  parts.push(`<h2>Machine-readable versions</h2>${renderLinkList(files)}`);

  return `<div data-seo-prerender style="${SEO_WRAP_STYLE}">${parts.join("")}</div>`;
}

// index.html has this comment at the end of #root, after the visible shell,
// so the list never sits between the browser and the first paint
const DIRECTORY_LIST_MARKER = "<!--directory-list-->";

export function injectDirectoryList(html: string, block: string): string {
  return html.includes(DIRECTORY_LIST_MARKER)
    ? html.replace(DIRECTORY_LIST_MARKER, () => block)
    : injectRootContent(html, block);
}

// Which list a path gets: the whole directory, one category, or none.
// Category slugs are stored trimmed and lowercased (upsertCategory).
export function directoryListTarget(
  pathname: string
): { category?: string } | null {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/components") return {};
  const match = path.match(
    /^\/components\/categories\/([a-z0-9][a-z0-9_-]{0,79})$/
  );
  return match ? { category: match[1] } : null;
}

// A visitor waits on this when the edge has no cached copy of the page, so
// it gets a short limit. Past it the page is served without the list.
const CATALOG_TIMEOUT_MS = 1500;

async function fetchDirectoryList(
  siteUrl: string,
  category: string | undefined
): Promise<DirectoryList | null> {
  // Same default order as the page: most downloaded first, or newest first on
  // Most Recent. The slug is already plain (directoryListTarget), so no
  // encoding is needed.
  const sortBy = category === RECENT_CATEGORY_SLUG ? "newest" : "downloads";
  let apiUrl = `${siteUrl}/api/directory-page?sortBy=${sortBy}`;
  if (category) apiUrl += `&category=${category}`;
  try {
    const res = await fetch(apiUrl, {
      signal: AbortSignal.timeout(CATALOG_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return parseDirectoryCatalog(await res.json(), category);
  } catch {
    return null;
  }
}

// How long each Netlify edge node keeps a page with a list. An hour, like
// component pages: the cache is per node, so a short lifetime would send
// most first visits through the catalog fetch above. Only the hidden list
// can be that old. The cards a visitor sees come from the client's own
// catalog request. Deploys purge these copies.
const LIST_CDN_MAX_AGE_SECONDS = 3600;

// Netlify keys cached edge function responses on the whole query string by
// default, so every ?q= search or utm-tagged link would miss the cache and
// wait on the catalog. This HTML is the same whatever the query says (the
// app reads it in the browser), so key on one parameter nothing sends: all
// requests then share a single copy. Same idea as directory-page.ts.
const LIST_CACHE_VARY = "query=_list";

// The static index.html's ETag doesn't describe a page with a list in it: a
// crawler revalidating with that tag would be told its copy is current for
// as long as the deploy lives, however many components were added. Adding
// the UTC date makes a stored copy good for the rest of the day at most,
// and repeat visits still get a 304 without a catalog fetch.
export function listEtagToken(
  staticEtag: string | null,
  now: Date
): string | null {
  if (!staticEtag) return null;
  const core = staticEtag.replace(/^W\//, "").replace(/"/g, "");
  return core ? `${core}-list-${now.toISOString().slice(0, 10)}` : null;
}

// Inject server-rendered content at the start of #root so crawlers see real
// content. #root already holds the static header shell from index.html, which
// stays visible while this copy is hidden. createRoot() replaces both on
// client mount. A replacer function, so "$&" or "$'" in component text is not
// read as a replacement pattern. The loose match and the warning are there so
// a reformatted index.html can't silently drop the SEO copy.
const ROOT_OPEN_TAG = /<div\s+id=(["'])root\1[^>]*>/;

function injectRootContent(html: string, innerHtml: string): string {
  if (!ROOT_OPEN_TAG.test(html)) {
    console.warn("og-meta: no #root in index.html, SEO body not injected");
    return html;
  }
  return html.replace(ROOT_OPEN_TAG, (root) => root + innerHtml);
}

// Serialize a value for a <script type="application/json"> block. JSON.parse
// reads the unicode escapes back as the same characters, but the HTML parser
// never sees a literal "<", so component text like "</script>" or "<!--"
// can't close the tag or open a comment. U+2028/U+2029 are escaped too so
// the text stays safe if it ever ends up in a JS context.
export function serializeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// Hand the component the edge already fetched to the client, so the first
// render doesn't wait on a second (CORS-preflighted) request to Convex.
// src/lib/convexHttp.ts reads it once for this slug, then fetches and
// subscribes to live data as usual. Goes before </body>, not in #root, which
// createRoot() clears and which may hold a static skeleton.
export function injectComponentData(
  html: string,
  slug: string,
  value: unknown
): string {
  const block = `<script type="application/json" id="component-data">${serializeJsonForScript({ slug, value })}</script>`;
  // A replacer function, not a string: in a replacement string "$'", "$`",
  // "$&" and "$$" are patterns, and component text (bash snippets, prices)
  // can contain them
  return html.includes("</body>")
    ? html.replace("</body>", () => `${block}\n</body>`)
    : html;
}

interface ComponentData {
  componentName?: string;
  name: string;
  shortDescription?: string;
  description: string;
  longDescription?: string;
  generatedDescription?: string;
  seoValueProp?: string;
  seoBenefits?: string[];
  seoUseCases?: Array<{ query: string; answer: string }>;
  seoFaq?: Array<{ question: string; answer: string }>;
  installCommand?: string;
  npmUrl?: string;
  repositoryUrl?: string;
  homepageUrl?: string;
  demoUrl?: string;
  category?: string;
  thumbnailUrl?: string;
  slug?: string;
  reviewStatus?: ReviewStatus;
  skillMd?: string;
  hideSeoAndSkillContentOnDetailPage?: boolean;
  securityHidden?: boolean;
}

function getRobotsContent(reviewStatus?: ReviewStatus): string {
  return reviewStatus === "approved" ? "index, follow" : "noindex, nofollow";
}

// format "json" and the client's "convex_encoded_json" encode this query's
// result the same way: it only holds strings, finite numbers, booleans,
// arrays and objects (no int64 or bytes). The client still runs jsonToConvex
// on the embedded copy, like ConvexHttpClient does.
async function fetchComponent(
  slug: string
): Promise<ComponentData | null | undefined> {
  const convexCloudUrl =
    Deno.env.get("VITE_CONVEX_URL") || defaultConvexCloudUrl;
  const apiUrl = `${convexCloudUrl}/api/query`;

  try {
    const res = await fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: "packages:getComponentBySlug",
        args: { slug },
        format: "json",
      }),
    });
    if (!res.ok) return undefined;
    const json = await res.json();
    if (json.status !== "success") return undefined;
    return json.value ? (json.value as ComponentData) : null;
  } catch {
    return undefined;
  }
}

// Replace meta tags in HTML with component-specific values.
// Works by finding all <meta ...> tags (including multiline) and replacing
// the ones that match known OG/Twitter attributes.
function injectCanonical(html: string, canonicalUrl: string): string {
  const escaped = escapeAttr(canonicalUrl);
  if (html.includes('rel="canonical"')) {
    html = html.replace(
      /<link\b[^>]*rel="canonical"[^>]*\/?>/,
      `<link rel="canonical" href="${escaped}" />`
    );
  } else {
    html = html.replace(
      "</head>",
      `  <link rel="canonical" href="${escaped}" />\n</head>`
    );
  }
  return html;
}

function injectMetaTags(html: string, component: ComponentData): string {
  const title = escapeAttr(component.componentName || component.name);
  const fullTitle = `${title} | ${SITE_NAME}`;
  const description = escapeAttr(
    component.seoValueProp ||
      component.shortDescription ||
      component.description ||
      ""
  );
  const url = escapeAttr(`${SITE_ORIGIN}/components/${component.slug || ""}`);
  const componentName = component.componentName || component.name;
  const image = escapeAttr(
    component.thumbnailUrl || getOgImageUrl(componentName)
  );
  const robots = escapeAttr(getRobotsContent(component.reviewStatus));

  // Replacement pairs: attribute identifier -> new full tag
  // Ordered with more specific identifiers first to avoid partial matches
  // (e.g. twitter:image:alt must come before twitter:image)
  const replacements: Array<[string, string]> = [
    ['name="title"', `<meta name="title" content="${fullTitle}" />`],
    [
      'name="description"',
      `<meta name="description" content="${description}" />`,
    ],
    ['name="robots"', `<meta name="robots" content="${robots}" />`],
    ['property="og:url"', `<meta property="og:url" content="${url}" />`],
    ['property="og:title"', `<meta property="og:title" content="${title}" />`],
    [
      'property="og:description"',
      `<meta property="og:description" content="${description}" />`,
    ],
    ['property="og:image"', `<meta property="og:image" content="${image}" />`],
    [
      'name="twitter:title"',
      `<meta name="twitter:title" content="${title}" />`,
    ],
    [
      'name="twitter:description"',
      `<meta name="twitter:description" content="${description}" />`,
    ],
    [
      'name="twitter:image:alt"',
      `<meta name="twitter:image:alt" content="${title}" />`,
    ],
    [
      'name="twitter:image"',
      `<meta name="twitter:image" content="${image}" />`,
    ],
  ];

  // Match all meta tags including multiline ones.
  // This regex finds <meta followed by content up to the next /> or >
  // Using a global replace to process each tag individually.
  // Matches <meta ...> or <meta .../> including newlines between attributes
  const metaTagPattern = /<meta\b[\s\S]*?(?:\/>|>)/g;

  html = html.replace(metaTagPattern, (match) => {
    for (const [identifier, replacement] of replacements) {
      if (match.includes(identifier)) {
        return replacement;
      }
    }
    return match;
  });

  // Replace <title>
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${fullTitle}</title>`);

  if (!html.includes('name="robots"')) {
    html = html.replace(
      "</head>",
      `  <meta name="robots" content="${robots}" />\n</head>`
    );
  }

  // Canonical for component detail pages uses the clean slug URL
  html = injectCanonical(
    html,
    `${SITE_ORIGIN}/components/${component.slug || ""}`
  );

  // Point agents at this component's own files instead of the directory's
  html = injectAlternateLinks(html, componentAlternates(component));

  return html;
}

function getConvexSiteUrl(): string {
  return (
    Deno.env.get("VITE_CONVEX_URL")?.replace(".convex.cloud", ".convex.site") ||
    defaultConvexCloudUrl.replace(".convex.cloud", ".convex.site")
  );
}

const MARKDOWN_TYPE = "text/markdown; charset=utf-8";
const PLAIN_TYPE = "text/plain; charset=utf-8";
const JSON_TYPE = "application/json; charset=utf-8";

// Serve a machine-readable file from its Convex HTTP action (redirect
// proxies don't fire after an edge function). The headers are built here,
// keeping the upstream Link header: it names the page the file describes
// (rel="canonical"). Any site may read these files.
async function proxyAgentFile(
  upstreamUrl: string,
  contentType: string
): Promise<Response> {
  const res = await fetch(
    upstreamUrl,
    contentType === MARKDOWN_TYPE
      ? { headers: { accept: "text/markdown, text/plain;q=0.9, */*;q=0.8" } }
      : undefined
  );
  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Cache-Control": "public, max-age=300, s-maxage=600",
    "Access-Control-Allow-Origin": "*",
  };
  const link = res.headers.get("link");
  if (link) {
    headers.Link = link;
    headers["Access-Control-Expose-Headers"] = "Link";
  }
  return new Response(res.body, { status: res.status, headers });
}

const MAX_SLUG_LENGTH = 200;

// /components/<slug>.md is the URL people guess for a component's markdown.
// When the slug is an approved component, send them to the real file at
// /components/<slug>/<leaf>.md. Null otherwise. The target is a relative
// path built from a slug Convex confirmed, never from the request alone.
// Cached briefly, not forever: a category could take the same name later,
// and category files own this URL shape.
async function componentMarkdownRedirect(
  rawSlug: string
): Promise<Response | null> {
  let slug = rawSlug;
  try {
    slug = decodeURIComponent(rawSlug);
  } catch {
    // Malformed escape: look the slug up as written
  }
  if (!slug || slug.length > MAX_SLUG_LENGTH) return null;
  const component = await fetchComponent(slug);
  if (!component || component.reviewStatus !== "approved") return null;
  return new Response(null, {
    status: 301,
    headers: {
      Location: componentFilePaths(component.slug || slug).markdown,
      "Cache-Control": "public, max-age=300",
    },
  });
}

// Matches MCP_MAX_BODY_BYTES in shared/mcpServer.ts so oversized legacy POSTs
// fail fast at the edge instead of buffering unbounded payloads in memory.
const LEGACY_MCP_MAX_BODY_BYTES = 16 * 1024;

function legacyMcpPayloadTooLargeResponse(): Response {
  return new Response(
    JSON.stringify({
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32603,
        message: `Request body too large. The limit is ${LEGACY_MCP_MAX_BODY_BYTES} bytes.`,
      },
    }),
    {
      status: 413,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        Vary: "Accept",
        "X-Content-Type-Options": "nosniff",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers":
          "Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id, Last-Event-ID",
        "Access-Control-Max-Age": "86400",
      },
    }
  );
}

// Read a request body up to maxBytes without buffering unbounded input.
// Returns null if the body exceeds maxBytes.
async function readBoundedBody(
  request: Request,
  maxBytes: number
): Promise<Uint8Array | null> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return null;
  }
  if (!request.body) {
    return new Uint8Array(0);
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

// Forward a request for the old MCP URL to the Convex MCP endpoint as is.
// The headers go along unchanged: the server reads the MCP protocol headers,
// Origin, and the forwarding headers it keys rate limits on (see
// MCP_CLIENT_ADDRESS_HEADERS in convex/http.ts).
async function proxyLegacyMcpRequest(
  request: Request,
  siteUrl: string
): Promise<Response> {
  let body: Uint8Array | undefined;
  if (request.method === "POST") {
    const buffered = await readBoundedBody(request, LEGACY_MCP_MAX_BODY_BYTES);
    if (buffered === null) {
      return legacyMcpPayloadTooLargeResponse();
    }
    body = buffered;
  }
  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.delete("transfer-encoding");
  const res = await fetch(`${siteUrl}/api/mcp/protocol`, {
    method: request.method,
    headers,
    body,
  });
  // fetch has already decompressed the body
  const responseHeaders = new Headers(res.headers);
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");
  return new Response(res.body, {
    status: res.status,
    headers: responseHeaders,
  });
}

export default async (
  request: Request,
  context: { next: () => Promise<Response> }
) => {
  const url = new URL(request.url);
  const siteUrl = getConvexSiteUrl();

  // The MCP server moved from /components/mcp to /components/api/mcp, so a
  // GET of /components/mcp is the "mcp" component's page again. MCP clients
  // set up with the old URL send POST (plus OPTIONS for CORS preflight and
  // DELETE to end a session), which no page answers, so those still go to
  // the server.
  if (
    (url.pathname === "/components/mcp" ||
      url.pathname === "/components/mcp/") &&
    request.method !== "GET" &&
    request.method !== "HEAD"
  ) {
    return proxyLegacyMcpRequest(request, siteUrl);
  }

  // Proxy sitemap.xml directly to Convex (redirects don't fire after edge fns)
  if (url.pathname === "/components/sitemap.xml") {
    const res = await fetch(`${siteUrl}/api/sitemap.xml`);
    return new Response(res.body, {
      status: res.status,
      headers: {
        "Content-Type": "application/xml; charset=utf-8",
        "Cache-Control": "public, max-age=3600, s-maxage=3600",
      },
    });
  }

  // Directory-wide files
  if (url.pathname === "/components/llms.txt") {
    return proxyAgentFile(`${siteUrl}/api/llms.txt`, PLAIN_TYPE);
  }
  if (url.pathname === "/components/llms-full.txt") {
    return proxyAgentFile(`${siteUrl}/api/llms-full.txt`, PLAIN_TYPE);
  }
  if (url.pathname === "/components/components.json") {
    return proxyAgentFile(`${siteUrl}/api/components.json`, JSON_TYPE);
  }
  if (url.pathname === "/components/components.md") {
    return proxyAgentFile(`${siteUrl}/api/markdown-index`, MARKDOWN_TYPE);
  }

  // Official components by the Convex team
  if (url.pathname === "/components/get-convex-llms.txt") {
    return proxyAgentFile(`${siteUrl}/api/get-convex-llms.txt`, PLAIN_TYPE);
  }
  if (url.pathname === "/components/get-convex.md") {
    return proxyAgentFile(`${siteUrl}/api/get-convex-markdown`, MARKDOWN_TYPE);
  }

  // Per-category agent files: /components/<category>-llms.txt and
  // /components/<category>.md. One path segment only, so component files
  // (/components/<slug>/llms.txt, /components/<slug>/<leaf>.md) never match.
  // The exact official and directory paths above are handled first.
  const categoryFileMatch = url.pathname.match(
    /^\/components\/([^/]+?)(-llms\.txt|\.md)$/
  );
  if (categoryFileMatch) {
    const isLlms = categoryFileMatch[2] === "-llms.txt";
    let categorySlug = categoryFileMatch[1];
    try {
      categorySlug = decodeURIComponent(categorySlug);
    } catch {
      // Malformed escape: look the slug up as written
    }
    const apiPath = isLlms ? "/api/category-llms" : "/api/category-markdown";
    const res = await proxyAgentFile(
      `${siteUrl}${apiPath}?slug=${encodeURIComponent(categorySlug)}`,
      isLlms ? PLAIN_TYPE : MARKDOWN_TYPE
    );
    // Categories come first (auth is both a category and a component). Only
    // a name that isn't a category is tried as a component.
    if (res.status === 404 && !isLlms) {
      const redirect = await componentMarkdownRedirect(categoryFileMatch[1]);
      if (redirect) {
        await res.body?.cancel();
        return redirect;
      }
    }
    return res;
  }

  const llmsMatch = url.pathname.match(/^\/components\/(.+)\/llms\.txt$/);
  if (llmsMatch) {
    return proxyAgentFile(
      `${siteUrl}/api/component-llms?slug=${encodeURIComponent(llmsMatch[1])}`,
      PLAIN_TYPE
    );
  }

  // /components/<scope>/<name>.md for a slug with a slash. The
  // component-markdown function runs first and takes the real file paths
  // (<slug>/<leaf>.md and <slug>/SKILL.md), so anything here is a guess.
  const nestedMarkdownMatch = url.pathname.match(
    /^\/components\/(.+\/[^/]+)\.md$/
  );
  if (nestedMarkdownMatch) {
    const redirect = await componentMarkdownRedirect(nestedMarkdownMatch[1]);
    if (redirect) return redirect;
  }

  // Inject noindex for admin-only documentation routes
  if (
    url.pathname === "/components/documentation" ||
    url.pathname.startsWith("/components/documentation/")
  ) {
    const response = await context.next();
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("text/html")) {
      let html = await response.text();
      if (html.includes('name="robots"')) {
        html = html.replace(
          /<meta\b[^>]*name="robots"[^>]*\/?>/,
          '<meta name="robots" content="noindex, nofollow" />'
        );
      } else {
        html = html.replace(
          "</head>",
          '  <meta name="robots" content="noindex, nofollow" />\n</head>'
        );
      }
      const canonicalUrl = `${SITE_ORIGIN}${url.pathname.replace(/\/+$/, "")}`;
      html = injectCanonical(html, canonicalUrl);
      const headers = new Headers(response.headers);
      headers.set("content-type", "text/html; charset=utf-8");
      headers.set("x-robots-tag", "noindex, nofollow");
      return new Response(html, { status: response.status, headers });
    }
    return response;
  }

  const slug = extractSlug(url.pathname);

  if (!slug) {
    // Non-component routes still need canonical tags to prevent
    // query-string duplicates (e.g. /submit vs /submit?submit=true)
    //
    // The directory and category pages also get their component list. A
    // request revalidating a stored copy (If-None-Match) only fetches the
    // catalog if that copy turns out to be stale.
    const listTarget =
      request.method === "GET" ? directoryListTarget(url.pathname) : null;
    const ifNoneMatch = request.headers.get("if-none-match");
    const pendingList =
      listTarget && !ifNoneMatch
        ? fetchDirectoryList(siteUrl, listTarget.category)
        : null;

    const response = await context.next();
    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("text/html")) {
      const canonicalUrl = `${SITE_ORIGIN}${url.pathname.replace(/\/+$/, "") || "/components"}`;
      const headers = new Headers(response.headers);
      headers.set("content-type", "text/html; charset=utf-8");

      if (listTarget && response.status === 200) {
        const etagToken = listEtagToken(headers.get("etag"), new Date());
        if (etagToken && ifNoneMatch?.includes(etagToken)) {
          await response.body?.cancel();
          const notModified = new Headers({ etag: `W/"${etagToken}"` });
          const cacheControl = headers.get("cache-control");
          if (cacheControl) notModified.set("cache-control", cacheControl);
          return new Response(null, { status: 304, headers: notModified });
        }

        const list = await (pendingList ??
          fetchDirectoryList(siteUrl, listTarget.category));
        const plainHtml = injectCanonical(await response.text(), canonicalUrl);
        headers.delete("content-length");
        // The list is an extra. If it can't be built, the page still loads.
        let html: string | null = null;
        if (list) {
          try {
            html = list.category
              ? injectAlternateLinks(plainHtml, [
                  ...categoryAlternates(list.category.slug, list.category.label),
                  COMPONENTS_JSON_FILE,
                ])
              : plainHtml;
            html = injectDirectoryList(html, renderDirectoryList(list));
          } catch (error) {
            console.error("og-meta: directory list not added", error);
            html = null;
          }
        }
        if (html === null) {
          // Catalog unavailable or unknown category: the page as it was
          // before lists, without a tag that could keep it in a cache
          headers.delete("etag");
          return new Response(plainHtml, { status: response.status, headers });
        }
        if (etagToken) headers.set("etag", `W/"${etagToken}"`);
        else headers.delete("etag");
        headers.set(
          "netlify-cdn-cache-control",
          `public, s-maxage=${LIST_CDN_MAX_AGE_SECONDS}`
        );
        headers.set("netlify-vary", LIST_CACHE_VARY);
        return new Response(html, { status: response.status, headers });
      }

      let html = await response.text();
      html = injectCanonical(html, canonicalUrl);
      // Admin, auth, and internal routes get a noindex header here because
      // netlify.toml [[headers]] rules never fire for edge-function responses
      if (isNoindexPath(url.pathname)) {
        headers.set("x-robots-tag", "noindex, nofollow");
      }
      return new Response(html, { status: response.status, headers });
    }
    return response;
  }

  // Fetch component data and SPA response in parallel
  const [component, response] = await Promise.all([
    fetchComponent(slug),
    context.next(),
  ]);

  // Keep serving the SPA if Convex could not confirm whether the slug exists.
  if (component === undefined) {
    return response;
  }

  if (component === null) {
    return new Response(response.body, {
      status: 404,
      headers: response.headers,
    });
  }

  const contentType = response.headers.get("content-type") || "";
  if (!contentType.includes("text/html")) {
    return response;
  }

  const originalHtml = await response.text();
  let modifiedHtml = injectMetaTags(originalHtml, component);
  // Inject crawlable body content; createRoot() replaces it on client mount.
  modifiedHtml = injectRootContent(
    modifiedHtml,
    renderComponentSeoBody(component)
  );
  modifiedHtml = injectComponentData(modifiedHtml, slug, component);

  // Preserve original headers but update content-type and caching
  const headers = new Headers(response.headers);
  headers.set("content-type", "text/html; charset=utf-8");
  // The static index.html's ETag and length don't describe this page: every
  // component page would share one ETag for the whole deploy, so a browser
  // revalidating after max-age could be told its older copy is current
  headers.delete("etag");
  headers.delete("content-length");
  headers.set(
    "cache-control",
    "public, max-age=60, s-maxage=300, stale-while-revalidate=600"
  );
  // With s-maxage=300 most cold visits missed Netlify's edge cache and waited
  // ~1s on the Convex lookup: the cache is per edge node, a region has several
  // nodes, and with ~180 components a node rarely has a page from the last
  // five minutes. Keep approved pages for an hour instead. Netlify uses this
  // header over Cache-Control and doesn't pass it on, so browsers still get the
  // short max-age above. (durable and stale-while-revalidate would be nicer,
  // but Netlify ignores both for edge function responses: an expired copy is
  // refetched while the visitor waits.)
  //
  // The trade-off: the OG/SEO tags, the hidden prerender copy and the embedded
  // component data can lag an edit by up to an hour. The client fetches and
  // subscribes to live data straight after the first render, so visitors only
  // see an old copy for a moment, and deploys purge the cache. Only approved
  // components get here as a 200 (the lookup is signed out), and 404s and
  // Convex errors above keep their uncached headers.
  if (component.reviewStatus === "approved") {
    headers.set("netlify-cdn-cache-control", "public, s-maxage=3600");
  }

  return new Response(modifiedHtml, {
    status: response.status,
    headers,
  });
};
