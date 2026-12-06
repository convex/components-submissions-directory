// Builders for the machine-readable directory files: the short llms.txt
// index, the JSON catalog and the YAML frontmatter on component markdown.
// Pure functions (the caller passes dates in) so they can be tested without
// Convex. Served by convex/http.ts.

import type { buildCategoryUrls } from "./categoryUrls";
import type { buildComponentUrls } from "./componentUrls";

// The URL schemes for component and category files, passed in by the caller.
// Type-only imports above keep this file free of runtime imports, so the
// node tests can load it directly.
export type AgentUrlBuilders = {
  component: typeof buildComponentUrls;
  category: typeof buildCategoryUrls;
};

// The package fields these files read. A subset of the packages table, so a
// stored document can be passed straight in.
export type AgentPackage = {
  name: string;
  componentName?: string;
  slug?: string;
  description?: string;
  shortDescription?: string;
  category?: string;
  version?: string;
  weeklyDownloads?: number;
  npmUrl?: string;
  repositoryUrl?: string;
  installCommand?: string;
  lastPublish?: string;
  skillMd?: string;
  hideSeoAndSkillContentOnDetailPage?: boolean;
};

// An enabled category as the site sidebar shows it
export type AgentCategorySummary = {
  slug: string;
  label: string;
  description: string;
  count: number;
};

// True when a package's SKILL.md may be linked publicly (same rule as /api/skill)
export function hasPublicSkill(pkg: {
  skillMd?: string;
  hideSeoAndSkillContentOnDetailPage?: boolean;
}): boolean {
  return (
    Boolean(pkg.skillMd) && pkg.hideSeoAndSkillContentOnDetailPage !== true
  );
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function withPeriod(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

// ============ YAML FRONTMATTER ============

type FrontmatterValue = string | number | undefined | null;

// A JSON string is a valid YAML double-quoted scalar, so JSON.stringify does
// the quoting: component text can't end the block or add a key. The three
// line-break characters JSON leaves raw are escaped too.
function yamlString(value: string): string {
  return JSON.stringify(value)
    .replace(/\u0085/g, "\\u0085")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// Renders a frontmatter block. Empty values are left out.
export function buildFrontmatter(
  fields: Array<[key: string, value: FrontmatterValue]>,
): string {
  const lines = ["---"];
  for (const [key, value] of fields) {
    if (value === undefined || value === null || value === "") continue;
    if (typeof value === "number") {
      if (Number.isFinite(value)) lines.push(`${key}: ${value}`);
      continue;
    }
    lines.push(`${key}: ${yamlString(value)}`);
  }
  lines.push("---");
  return lines.join("\n");
}

// Frontmatter for a component's markdown file, so tools can read its
// metadata without scraping the body
export function buildComponentFrontmatter(
  pkg: AgentPackage,
  origin: string,
  urls: AgentUrlBuilders,
  categoryLabel?: string,
): string {
  const links = pkg.slug ? urls.component(pkg.slug, origin) : null;
  return buildFrontmatter([
    ["name", pkg.componentName || pkg.name],
    ["package", pkg.name],
    ["slug", pkg.slug],
    ["description", oneLine(pkg.shortDescription || pkg.description || "")],
    ["category", pkg.category],
    ["category_label", categoryLabel],
    ["version", pkg.version],
    ["weekly_downloads", pkg.weeklyDownloads],
    ["install", pkg.installCommand],
    ["npm", pkg.npmUrl],
    ["repository", pkg.repositoryUrl],
    ["canonical_url", links?.detailUrl],
    ["markdown_url", links?.markdownUrl],
    ["llms_url", links?.llmsUrl],
    ["skill_url", links && hasPublicSkill(pkg) ? links.skillUrl : undefined],
    ["updated", pkg.lastPublish],
  ]);
}

// ============ LLMS.TXT INDEX ============

// The short root llms.txt (llmstxt.org format): one link per category instead
// of every component, so it fits in a single agent fetch. The full list is at
// llms-full.txt.
export function buildLlmsIndex(opts: {
  origin: string;
  urls: AgentUrlBuilders;
  componentCount: number;
  categories: AgentCategorySummary[];
  agentInstruction: string;
  updated: string;
}): string {
  const { origin, categories } = opts;
  const base = `${origin}/components`;
  const lines: string[] = [];

  lines.push("# Convex Components Directory");
  lines.push("");
  lines.push(
    `> A curated index of open-source components for the Convex backend platform. ${opts.componentCount} components in ${categories.length} categories. Updated ${opts.updated}.`,
  );
  lines.push("");
  lines.push(opts.agentInstruction);
  lines.push("");
  lines.push(
    "This file is a short index. Open one category list below, or the full list when you need every component.",
  );
  lines.push("");

  if (categories.length > 0) {
    lines.push("## Categories");
    lines.push("");
    for (const cat of categories) {
      const links = opts.urls.category(cat.slug, origin);
      const noun = cat.count === 1 ? "component" : "components";
      const description = oneLine(cat.description);
      lines.push(
        `- [${cat.label}](${links.llmsUrl}): ${cat.count} ${noun}.${description ? ` ${withPeriod(description)}` : ""}`,
      );
    }
    lines.push("");
  }

  lines.push("## Full directory");
  lines.push("");
  lines.push(
    `- [llms-full.txt](${base}/llms-full.txt): every component in one file, with the same fields as the category lists`,
  );
  lines.push(
    `- [components.json](${base}/components.json): every component as JSON`,
  );
  lines.push(
    `- [components.md](${base}/components.md): every component in markdown, grouped by category`,
  );
  if (!categories.some((cat) => cat.slug === "get-convex")) {
    lines.push(
      `- [get-convex-llms.txt](${base}/get-convex-llms.txt): only components built by the Convex team`,
    );
  }
  lines.push("");

  lines.push("## URL patterns");
  lines.push("");
  lines.push(
    "Replace <slug> with a component slug from any list. A slug can contain a slash, for example posthog/convex. <name> is the last segment of the slug. <category> is a category slug from the links above.",
  );
  lines.push("");
  lines.push(`- Component page: ${base}/<slug>`);
  lines.push(`- Component markdown: ${base}/<slug>/<name>.md`);
  lines.push(
    `- Component skill: ${base}/<slug>/SKILL.md (only for components that list a Skill link)`,
  );
  lines.push(`- Component llms.txt: ${base}/<slug>/llms.txt`);
  lines.push(`- Category page: ${base}/categories/<category>`);
  lines.push(`- Category list: ${base}/<category>-llms.txt`);
  lines.push(`- Category markdown: ${base}/<category>.md`);
  lines.push("");

  return lines.join("\n");
}

// ============ JSON CATALOG ============

export type CatalogComponent = {
  slug: string;
  name: string;
  packageName: string;
  description: string;
  category: string | null;
  categoryLabel: string | null;
  version: string;
  weeklyDownloads: number;
  installCommand: string;
  npmUrl: string | null;
  repositoryUrl: string | null;
  url: string;
  markdownUrl: string;
  llmsUrl: string;
  skillUrl: string | null;
  updatedAt: string | null;
};

export type CatalogCategory = AgentCategorySummary & {
  url: string;
  llmsUrl: string;
  markdownUrl: string;
};

export type ComponentCatalog = {
  name: string;
  url: string;
  generatedAt: string;
  count: number;
  categories: CatalogCategory[];
  components: CatalogComponent[];
};

// One record per public component, most downloaded first. Only the fields
// listed here are copied, so nothing private on a package can leak.
export function buildComponentCatalog(opts: {
  origin: string;
  urls: AgentUrlBuilders;
  packages: AgentPackage[];
  categories: AgentCategorySummary[];
  generatedAt: string;
}): ComponentCatalog {
  const { origin } = opts;
  const labelBySlug = new Map(
    opts.categories.map((cat) => [cat.slug, cat.label]),
  );

  const components: CatalogComponent[] = [];
  for (const pkg of opts.packages) {
    // A component without a slug has no page or files to link
    if (!pkg.slug) continue;
    const links = opts.urls.component(pkg.slug, origin);
    components.push({
      slug: pkg.slug,
      name: pkg.componentName || pkg.name,
      packageName: pkg.name,
      description: oneLine(pkg.shortDescription || pkg.description || ""),
      category: pkg.category ?? null,
      categoryLabel: pkg.category
        ? (labelBySlug.get(pkg.category) ?? null)
        : null,
      version: pkg.version || "0.0.0",
      weeklyDownloads: pkg.weeklyDownloads || 0,
      installCommand: pkg.installCommand || `npm install ${pkg.name}`,
      npmUrl: pkg.npmUrl || null,
      repositoryUrl: pkg.repositoryUrl || null,
      url: links.detailUrl,
      markdownUrl: links.markdownUrl,
      llmsUrl: links.llmsUrl,
      skillUrl: hasPublicSkill(pkg) ? links.skillUrl : null,
      updatedAt: pkg.lastPublish || null,
    });
  }
  components.sort(
    (a, b) =>
      b.weeklyDownloads - a.weeklyDownloads || a.name.localeCompare(b.name),
  );

  return {
    name: "Convex Components Directory",
    url: `${origin}/components`,
    generatedAt: opts.generatedAt,
    count: components.length,
    categories: opts.categories.map((cat) => {
      const links = opts.urls.category(cat.slug, origin);
      return {
        ...cat,
        url: links.pageUrl,
        llmsUrl: links.llmsUrl,
        markdownUrl: links.markdownUrl,
      };
    }),
    components,
  };
}
