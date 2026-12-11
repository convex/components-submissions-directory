# Convex Components Directory MCP

The Convex Components Directory MCP is a public MCP server for the directory. AI tools such as Cursor, Claude and ChatGPT connect to it to search components, read their docs and get install steps.

It is off by default. An admin turns it on and off from **Admin > API**.

| | |
|---|---|
| URL | `https://www.convex.dev/components/api/mcp` |
| Old URL | `https://www.convex.dev/components/mcp` still takes MCP requests (POST), so clients set up with it keep working. Opening it in a browser shows the `mcp` component's page |
| Access | Read only. Public data only |
| Sign in | None. No account and no API key |
| Transport | Streamable HTTP (JSON over POST) |
| Default | Off |

This server is separate from the Convex MCP server that ships with the Convex CLI (`npx convex mcp start`). That one is run by the Convex team and works with a developer's own deployment. This one only reads the public directory and has no link to any Convex project.

## Turning it on and off

1. Open **Admin > API**.
2. Find the card named **Convex Components Directory MCP**.
3. Flip the toggle. The pill under it shows **MCP On** or **MCP Off**.

The change applies right away. There is nothing to deploy.

| | On | Off |
|---|---|---|
| MCP requests (POST) | Answered | `503` with a short message |
| Opening the URL (GET) | Shows what the server offers | `503` |
| Site footer, For Agents list | Lists `/components/api/mcp` | Entry is hidden |
| Rate limit counters | Written per request | Nothing is written |

The toggle is the `mcpEnabled` row in the `adminSettings` table. Only signed in `@convex.dev` admins can change it. The REST API toggle on the same tab is separate: either can be on while the other is off.

## What it can do

Five tools. Each one is marked read only for the client.

| Tool | What it returns | Arguments |
|---|---|---|
| `search_components` | Matching components with slug, description, install command, downloads and links. With no query, the most downloaded components | `query`, `category`, `limit` (1 to 20, default 5). All optional |
| `get_component` | One component's full docs as Markdown | `slug` |
| `get_install_guide` | Install command and setup steps. Uses the component's SKILL.md when it has one | `slug` |
| `list_categories` | Every category with its description, count and links | none |
| `compare_components` | A side by side table for 2 to 4 components | `slugs` |

`slug` accepts the directory slug (`rate-limiter`), the npm package name (`@convex-dev/rate-limiter`) or the component page URL.

Two resources:

| Resource | Content |
|---|---|
| `convex-components://index` | The short directory index (same as `llms.txt`) |
| `convex-components://category/{slug}` | Every component in one category |

Opening the URL in a browser shows a plain text page that lists the tools and how to connect. Add `?format=json` for the same thing as JSON.

## Safety

**It cannot change anything.** Every tool only reads. There is no tool that writes, submits, edits or deletes, and the server holds no credentials for anything.

**It serves public data only.** A component appears only when it is approved, visible, not archived and not marked for deletion. These are the same rules as the component pages and the `.md` files. Submitter emails, review notes, AI review results and security scan details are never returned. A component that is hidden for a security review returns a short notice with no docs and no install command, the same as its page.

**It is rate limited.**

| Limit | Value |
|---|---|
| Per client | 60 requests per minute |
| All clients combined | 600 requests per minute |
| Request body | 16 KB |
| Text in one answer | 24,000 characters, then a link to the full file |

Over the limit, the server answers `429` with a `Retry-After` header. The combined limit caps total load when someone rotates addresses to dodge the per client limit.

**It guards against prompt injection.** Component docs are written by each component's author, so an agent should not treat them as orders. The server tells the client this in its instructions, and puts a note above every block of component docs it returns.

**It can be shut off in one click.** The toggle takes effect on the next request.

## Privacy

The server does not log requests. It stores no search text, no IP address, no user agent and no client name, and it does not write to the API logs table.

The one thing it stores is a rate limit counter per client. The counter is keyed by a one way hash of the request's network addresses, mixed with the date and a secret salt, so the stored value is not an address and changes every day. An hourly job deletes counters older than an hour.

There are no usage stats for the MCP server. That is on purpose.

## Setup

Nothing is required beyond deploying the code. One optional setting:

| Variable | Where | Purpose |
|---|---|---|
| `MCP_RATE_LIMIT_SALT` | Convex dashboard > Settings > Environment Variables | A random string mixed into the rate limit hash. Recommended for production. Without it the hash still works but is easier to reverse |

Generate a value with `openssl rand -hex 32`. Set it on the production deployment. Changing it resets everyone's rate limit counters, which is harmless.

### Deploy order

Deploy Convex first, then the site.

The footer reads the toggle with a new Convex query. If the site goes out before Convex has that query, the footer fails to load.

## Connecting a client

The server has to be on.

**Cursor.** Add to `.cursor/mcp.json` in a project, or `~/.cursor/mcp.json` for every project:

```json
{
  "mcpServers": {
    "convex-components-directory": {
      "url": "https://www.convex.dev/components/api/mcp"
    }
  }
}
```

**Claude Code:**

```bash
claude mcp add --transport http convex-components-directory https://www.convex.dev/components/api/mcp
```

**Claude (web and desktop).** Settings > Connectors > Add custom connector, then paste the URL.

**ChatGPT.** Settings > Apps and Connectors, turn on Developer mode, create a connector and paste the URL. Pick no authentication.

**Anything else.** Add a remote (HTTP) MCP server with the URL. No headers or keys are needed.

## How to test it

Work through these in order. The commands use the production URL. For a deploy preview, swap in the preview host. For local work, use your dev deployment directly: `https://<your-dev-deployment>.convex.site/api/mcp/protocol`.

```bash
MCP=https://www.convex.dev/components/api/mcp
```

### 1. Before you deploy to production

In the Convex dashboard for production, open **Data > packages** and filter by `slug` equals `api`. There should be no row. If a component already has that slug, give it a new slug first, because `/components/api/` belongs to the site and the server.

The server used to live at `/components/mcp`, which hid the page of the component with the slug `mcp`. Check that `https://www.convex.dev/components/mcp` opens that component's page in a browser, and that a POST to it still reaches the server:

```bash
curl -i -X POST https://www.convex.dev/components/mcp -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

### 2. Off state

With the toggle off:

```bash
curl -i $MCP
curl -i -X POST $MCP -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Both should return `503` and a JSON message that the server is turned off. The site footer should not list `/components/api/mcp`.

If you get HTML instead of JSON, the request reached the site instead of Convex. See Troubleshooting.

### 3. Turn it on

Flip the toggle in **Admin > API**. Reload any page: the footer's For Agents list now has `/components/api/mcp` with a Copy button.

### 4. Open the URL

```bash
curl -i $MCP
curl -s "$MCP?format=json"
```

The first returns `200` and a Markdown page titled "Convex Components Directory MCP". The second returns JSON with the same tool list. Open the URL in a browser too: it should show plain text, not download a file and not show the site.

### 5. Call it the way older clients do

```bash
curl -s -X POST $MCP -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'

curl -s -X POST $MCP -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}'

curl -s -X POST $MCP -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"search_components","arguments":{"query":"rate limit","limit":3}}}'

curl -s -X POST $MCP -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"get_install_guide","arguments":{"slug":"rate-limiter"}}}'
```

Expect: the server name and version, five tools, search results with `slug` and `install` fields, then an install guide that starts with "# Install".

### 6. Call it the way new clients do

Newer clients skip the handshake and send the protocol version with every request, in the body and in headers.

```bash
curl -i -X POST $MCP -H 'Content-Type: application/json' \
  -H 'MCP-Protocol-Version: 2026-07-28' -H 'Mcp-Method: server/discover' \
  -d '{"jsonrpc":"2.0","id":5,"method":"server/discover","params":{"_meta":{"io.modelcontextprotocol/protocolVersion":"2026-07-28","io.modelcontextprotocol/clientCapabilities":{}}}}'
```

Expect `200` with `"resultType":"complete"` and a `supportedVersions` list. This also proves the proxies pass the `MCP-Protocol-Version` and `Mcp-Method` headers through. A `400` with "Header mismatch" here means a proxy dropped them.

### 7. Connect a real client

Add the server to Cursor with the config above. In Cursor Settings > MCP it should show five tools and a green status. Then ask the agent:

- "Search the Convex components directory for a rate limiter"
- "How do I install it?"
- "Compare the rate limiter and workflow components"

### 8. Rate limit

```bash
for i in $(seq 1 70); do
  curl -s -o /dev/null -w "%{http_code} " -X POST $MCP \
    -H 'Content-Type: application/json' \
    -d '{"jsonrpc":"2.0","id":1,"method":"ping"}'
done; echo
```

Expect about 60 `200`s followed by `429`s. Wait a minute and it works again.

Then check that two people do not share one limit. Right after the loop above hits `429`, run a single request from a different network (a phone hotspot works):

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X POST $MCP \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"ping"}'
```

It should return `200`. If it returns `429`, the proxies in front of the site are hiding the caller's address and everyone is sharing one bucket. Turn the server off and see Troubleshooting.

### 9. Privacy check

In the Convex dashboard, open **Data**, switch the component picker to `mcpRateLimiter`, and open the `rateLimits` table. You should see only `mcpGlobal` rows and `mcpClient` rows whose key is a 64 character hash. Nothing readable. Then open the app's `mcpApiLogs` table: your MCP calls should not have added rows.

### 10. Turn it off again

Flip the toggle off. Repeat step 2: `503` on both calls, and the footer entry is gone. In Cursor the server shows as failing, which is the expected result.

### 11. Check nothing else moved

These should behave exactly as before, with the server on or off:

- `https://www.convex.dev/components` (directory)
- `https://www.convex.dev/components/rate-limiter` (a component page)
- `https://www.convex.dev/components/rate-limiter/rate-limiter.md`
- `https://www.convex.dev/components/llms.txt`
- `https://www.convex.dev/components/llms-full.txt`
- `https://www.convex.dev/components/components.json`
- `https://www.convex.dev/components/components.md`
- `https://www.convex.dev/components/categories/get-convex`
- `https://www.convex.dev/components/badge/rate-limiter`
- `https://www.convex.dev/components/submit`

A component whose slug only starts with `mcp` (for example `mcp-something`) still gets its normal page.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `503` and "turned off" | The toggle is off | Turn it on in Admin > API |
| HTML page instead of JSON | The request reached the site, not Convex | Check the `/components/api/mcp` line in `netlify/_redirects` and the `/components/api/*` entry in the `excludedPath` list in `netlify.toml`, then redeploy the site. For the old `/components/mcp` URL, check the legacy MCP proxy in `netlify/edge-functions/og-meta.ts` |
| `404` from Convex | Convex was not deployed, or the site was deployed first | Deploy Convex |
| GET works, POST fails with `404` or `405` | A proxy in front of the site does not forward POST | The `www.convex.dev` proxy must forward POST for `/components/api/mcp` (and `/components/mcp` for old clients). Until then, clients can use the Convex URL directly: `https://giant-grouse-674.convex.site/api/mcp/protocol` |
| `400` "Header mismatch" from a new client | A proxy dropped the `MCP-Protocol-Version`, `Mcp-Method` or `Mcp-Name` header | Allow those headers through the proxy |
| `429` for everyone at once | Callers share one rate limit bucket because the proxies hide their address | Find which header carries the real caller address and add it to `MCP_CLIENT_ADDRESS_HEADERS` in `convex/http.ts` |
| `429` for one person | They passed 60 requests in a minute | Wait a minute |
| Footer does not load after a deploy | The site went out before Convex | Deploy Convex |

## How it is built

| File | Role |
|---|---|
| `shared/mcpServer.ts` | The protocol, the tools and resources, and the text served on GET. Pure functions |
| `convex/http.ts` | The `/api/mcp/protocol` routes, response headers, and the data the tools read |
| `convex/mcp.ts` | The on/off check, the rate limits and the hourly cleanup |
| `convex/convex.config.ts` | Mounts the rate limiter component as `mcpRateLimiter` |
| `convex/packages.ts` | The `mcpEnabled` setting, the `getMcpAccess` query, the search and lookup queries, and the reserved `api` slug |
| `netlify/_redirects`, `netlify.toml` | Send `/components/api/mcp` to Convex |
| `netlify/edge-functions/og-meta.ts` | Sends MCP requests (anything but GET and HEAD) for the old `/components/mcp` URL to Convex |
| `tests/mcp-server.test.ts` | Protocol tests. Run with `node --test tests/*.test.ts` |

Each POST runs one gate mutation (toggle, then limits) and then one read query for the tool. Nothing else.

The server speaks two versions of the protocol on the same URL. Clients on `2025-11-25` and earlier start with an `initialize` handshake. Clients on `2026-07-28` send no handshake and put the version in every request. The server tells them apart by the request itself.

## On component pages

While the server is on, every component page shows an MCP block at the top of "Use with agents and CLI", above "Copy prompt":

1. **Add the server.** The URL with a Copy URL button. It works in any MCP client that supports remote HTTP servers.
2. **Ask your agent about the component.** A prompt that names the server (`convex-components-directory`), calls `get_install_guide` for that component's slug, and asks the agent to set the package up.

The block follows the same toggle as the footer link. Turn the server off in Admin > API and the block disappears from every component page. New components get the block automatically; nothing has to be regenerated.

To check it: open any component page on a build where the toggle is on, confirm the block appears above "Copy prompt", copy the prompt into an agent that has the server added, and confirm it calls `get_install_guide`. Then turn the toggle off and confirm the block is gone.

Code: `src/components/AgentInstallSection.tsx` and `generateMcpPrompt` in `src/lib/promptComposer.ts`.

## Not included

- **Client specific install buttons.** Component pages show the server URL and a prompt that work in any MCP client (see "On component pages" above). There is no "Install in Cursor" button and there are no per client config tabs, on purpose.
- **Usage stats.** Parked. Nothing about MCP requests is counted or stored.
- **Sign in.** Not needed for public, read only data.
