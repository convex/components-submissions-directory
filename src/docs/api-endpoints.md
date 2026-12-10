# Public API Endpoints

The Components Directory exposes several public API endpoints for machine-readable access. These are used by AI agents, documentation tools, external integrations, and developer tooling.

## REST API

Authenticated REST API for programmatic access to the Components Directory.

### Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/components/search` | Search components. Params: `q`, `category`, `limit` (max 50), `offset` |
| GET | `/api/components/detail` | Full component profile. Params: `slug` |
| GET | `/api/components/install` | Install command. Params: `slug` |
| GET | `/api/components/docs` | Documentation URLs. Params: `slug` |
| GET | `/api/components/categories` | List all categories |
| GET | `/api/components/info` | Server info |

### Authentication

Pass your API key in the `Authorization` header:

```bash
curl -H "Authorization: Bearer cdk_your_key_here" \
  https://www.convex.dev/api/components/search?q=auth
```

### Rate limits

| Tier | Limit |
|------|-------|
| Authenticated (API key) | 100 requests per minute |
| Anonymous (no key) | 10 requests per minute |

### Getting an API key

1. Sign in to your profile at `/components/profile`
2. The admin must enable the REST API globally and grant your account access
3. Click "Generate API Key" in the API Access section
4. Copy your key (shown once, stored as SHA-256 hash)
5. One active key per user; revoke and regenerate as needed

Keys use the `cdk_` prefix for identification.

### Access control

The REST API is gated behind:

1. **Global toggle** - Admins enable/disable the API from the API tab (defaults to off, returns 503 when disabled)
2. **Per-user grants** - Admins grant individual users API access by email

## llms.txt endpoints

The `llms.txt` format provides structured, machine-readable component information designed for large language models and AI agents.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/llms.txt` | Short index: one link per category, the full files, and the URL patterns |
| GET | `/components/llms.txt` | Alias for the above (edge function) |
| GET | `/api/llms-full.txt` | Every component in one file |
| GET | `/components/llms-full.txt` | Alias for the above (edge function) |

`llms.txt` used to hold every component. It is now an index small enough for one agent fetch. Read `llms-full.txt` for the whole list, or a category list for part of it.

## JSON catalog

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/components.json` | Every public component as JSON |
| GET | `/components/components.json` | Alias for the above (edge function) |

The response has `generatedAt`, `count`, `categories` and `components`. Each component has `slug`, `name`, `packageName`, `description`, `category`, `categoryLabel`, `version`, `weeklyDownloads`, `installCommand`, `npmUrl`, `repositoryUrl`, `url`, `markdownUrl`, `llmsUrl`, `skillUrl` (null when the component has no public skill) and `updatedAt`. Components are ordered by weekly downloads. No API key is needed.

### Component-level llms.txt

Each approved component has its own llms.txt file:

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/component-llms?slug=X` | Component-specific llms.txt |
| GET | `/components/:slug/llms.txt` | Alias via Netlify redirect |

The llms.txt file for a component includes package name, description, install command, category, and documentation links formatted for LLM consumption.

### Category-level llms.txt and markdown

Every enabled category has its own llms.txt and markdown file, linked from the For Agents section at the bottom of its category page. They are built on each request, so new approvals, curated list edits and renames show up without a rebuild. Disabled or unknown categories return 404. The root `llms.txt` header and `components.md` list every category's files.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/category-llms?slug=X` | Category llms.txt |
| GET | `/api/category-markdown?slug=X` | Category markdown |
| GET | `/components/:category-llms.txt` | Alias via edge function (for example `/components/ai-llms.txt`) |
| GET | `/components/:category.md` | Alias via edge function (for example `/components/ai.md`) |

`/components/get-convex-llms.txt` and `/components/get-convex.md` follow the same scheme for official components. The GitHub org is now `convex` (formerly `get-convex`); these URLs and the `/components/categories/get-convex` page keep the old slug and are not changing.

## Markdown endpoints

Markdown endpoints return component content as plain markdown, useful for AI context windows and documentation pipelines.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/markdown?slug=X` | Full markdown content for a specific component |
| GET | `/api/markdown-index` | Markdown index of all approved components |
| GET | `/components/:slug/*.md` | Component markdown via Netlify edge function |
| GET | `/components/components.md` | Directory-level markdown index alias |
| GET | `/components/:slug.md` | 301 redirect to `/components/:slug/:name.md` when the slug is a component and not a category |

### Markdown content includes

Component markdown starts with YAML frontmatter (`name`, `package`, `slug`, `description`, `category`, `category_label`, `version`, `weekly_downloads`, `install`, `npm`, `repository`, `canonical_url`, `markdown_url`, `llms_url`, `skill_url`, `updated`). Empty fields are left out. Every markdown, skill and llms.txt response also sends a `Link` header with `rel="canonical"` naming the page it describes.

For individual components, the markdown output contains:

- Component name and description
- Install command
- Category and tags
- Long description (full markdown)
- "From the README.md" section with imported README content
- v2 content sections (Description, Use cases, How it works) when available
- SKILL.md content (if available)
- Links to npm, the repository (GitHub or GitLab), demo

## Badge endpoint

Dynamic SVG badges that component authors can embed in their GitHub READMEs.

| Method | Path | Description |
|--------|------|-------------|
| GET | `/components/badge/your-slug` | SVG badge image for a component |

### Badge format

The badge matches the badge.fury.io npm version badge (20px tall, DejaVu Sans 11px text drawn as outlines with a crisp shadow, `#555` left box) with status-specific colors. Approved uses the same `#4c1` green as the npm badge; see [README Badges](badges.md) for the full palette. It is returned as an SVG image with appropriate cache headers via a Netlify edge function proxy.

### Adding a badge to your README

```markdown
[![Convex Component](https://www.convex.dev/components/badge/your-component)](https://www.convex.dev/components/your-component)
```

### Badge analytics

Each badge fetch is tracked in the `badgeFetches` table. This lets admins see which components have active README badges and how often they are loaded.

## Preflight check endpoint

The preflight checker API validates a GitHub or GitLab repository against review criteria. `repoUrl` must point at `github.com` or `gitlab.com`; other hosts return 400.

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/preflight` | Run preflight check (auth token optional) |

Accepts `repoUrl` and optional `npmUrl`. Returns status, summary, criteria results, `cached`, `remaining`, and `reviewedPath` / `reviewedRef` (the folder and branch that were reviewed; `root` means the repo root). When the component's package lives in a folder the URL didn't point at (for example a monorepo root URL), the response also has `suggestedRepoUrl`, the package folder URL to submit instead. Branch and folder URLs (`/tree/<branch>/<folder>`, `/-/tree/<branch>/<folder>`) are honored. Results are cached for 30 minutes by repo URL plus branch and folder, and cached hits do not count against limits. Only one check runs at a time per IP.

When the URL doesn't point at exactly one component, the check stops before the AI review and returns 422:

```json
{
  "error": "This repository has 2 Convex components. Pick the one you want checked.",
  "code": "multiple_components",
  "suggestions": [{ "label": "rate-limiter (packages/rate-limiter)", "url": "https://github.com/owner/repo/tree/main/packages/rate-limiter" }],
  "status": "error"
}
```

| `code` | Meaning |
|--------|---------|
| `repo_not_found` | Repo is missing or private |
| `branch_not_found` | Branch in the URL doesn't exist; suggestions point at the default branch |
| `dir_has_no_component` | Folder in the URL is missing or has no component |
| `multiple_components` | Repo has several components; pass `npmUrl` or pick a suggestion |

A 422 does not count against the signed in limit. It does count for guests.

| Caller | Limit | Notes |
|--------|-------|-------|
| Signed in (`Authorization: Bearer <token>`) | 10 per hour per IP | Admins have no limit and skip the cache |
| Guest (no token) | 3 per hour per IP, 30 per hour site wide | Browser origin must be the directory site. Responses include `guest: true` |

Guest requests are rejected when the admin toggle is off, when the `Origin` is not the directory, or when the hidden `website` honeypot field is filled. Rejections that a sign in would fix include `requiresSignIn: true`. Limit responses return 429 with `retryAfterSeconds` and a `Retry-After` header. The client IP comes from Convex request metadata, so forwarded headers cannot be spoofed to reset limits.

## MCP endpoints

The Convex Components Directory MCP is a public, read only MCP server at `https://www.convex.dev/components/api/mcp` (Convex route `/api/mcp/protocol`). It is off until an admin turns it on in Admin > API, and returns 503 while off. It needs no API key, is limited to 60 requests per minute per client and 600 per minute overall, and does not log requests. See the [MCP documentation](/components/documentation/mcp) for the tools, safety notes and test steps.

## Netlify aliases and edge functions

| Clean URL | Proxied to |
|-----------|-------------|
| `/components/llms.txt` | `/api/llms.txt` |
| `/components/llms-full.txt` | `/api/llms-full.txt` |
| `/components/components.json` | `/api/components.json` |
| `/components/components.md` | `/api/markdown-index` |
| `/components/:slug/llms.txt` | `/api/component-llms?slug=:slug` |
| `/components/:slug/*.md` | `/api/markdown?slug=:slug` (edge function) |
| `/components/:category-llms.txt` | `/api/category-llms?slug=:category` (edge function) |
| `/components/:category.md` | `/api/category-markdown?slug=:category` (edge function) |
| `/components/badge/:slug` | `/api/badge?slug=:slug` (edge function) |
| `/components/:slug` | OG meta injection edge function |
| `/api/components/*` | REST API proxy to Convex |
| `/components/api/mcp` | `/api/mcp/protocol` (MCP server, GET and POST) |
| `/components/mcp` | `/api/mcp/protocol` for POST, OPTIONS and DELETE only (old MCP URL, kept for existing clients). GET is the `mcp` component's page |

## CORS

All API endpoints include CORS headers allowing cross-origin requests. OPTIONS preflight requests are handled automatically.

## Rate limits

Content endpoints are subject to Convex function rate limits. The REST API has its own two-tier rate limiting. For high-volume integrations, use an API key. The MCP server has its own limits (60 requests per minute per client, 600 per minute overall) and answers 429 with a `Retry-After` header when they are passed.
