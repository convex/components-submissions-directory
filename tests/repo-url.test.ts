// Checks the renamed GitHub org rewrite in shared/repoUrl.ts.
// Run with: node --test tests/*.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { rewriteRenamedGithubOrgs } from "../shared/repoUrl.ts";

test("rewrites old org links and keeps the rest of the URL", () => {
  const cases: Array<[string, string]> = [
    ["https://github.com/get-convex/agent", "https://github.com/convex/agent"],
    ["https://github.com/get-convex/agent#readme", "https://github.com/convex/agent#readme"],
    [
      "https://github.com/get-convex/mcp/tree/main/example?x=1",
      "https://github.com/convex/mcp/tree/main/example?x=1",
    ],
    ["https://github.com/get-convex", "https://github.com/convex"],
    ["https://github.com/get-convex.png?size=64", "https://github.com/convex.png?size=64"],
    ["https://GitHub.com/Get-Convex/agent", "https://GitHub.com/convex/agent"],
    ["https://www.github.com/get-convex/agent", "https://www.github.com/convex/agent"],
    [
      "https://github.com/orgs/get-convex/projects/1/views/1",
      "https://github.com/orgs/convex/projects/1/views/1",
    ],
    [
      "https://raw.githubusercontent.com/get-convex/agent/main/a.png",
      "https://raw.githubusercontent.com/convex/agent/main/a.png",
    ],
    [
      "https://api.github.com/repos/get-convex/agent",
      "https://api.github.com/repos/convex/agent",
    ],
    ["git clone https://github.com/get-convex/agent.git", "git clone https://github.com/convex/agent.git"],
    ["git@github.com:get-convex/agent.git", "git@github.com:convex/agent.git"],
    [
      "[a](https://github.com/get-convex/a) and [b](https://github.com/get-convex/b)",
      "[a](https://github.com/convex/a) and [b](https://github.com/convex/b)",
    ],
  ];
  for (const [input, expected] of cases) {
    assert.equal(rewriteRenamedGithubOrgs(input), expected);
  }
});

test("leaves everything else alone", () => {
  const untouched = [
    "https://github.com/get-convex-fans/agent",
    "https://github.com/get-convexx/agent",
    "https://github.com/someone/get-convex",
    "https://notgithub.com/get-convex/agent",
    "https://www.convex.dev/components/get-convex.md",
    "https://www.convex.dev/components/categories/get-convex",
    "https://www.convex.dev/components/get-convex-llms.txt",
    "https://github.com/convex/agent",
    "https://github.com/convex-dev/agent",
    "npm install @convex-dev/agent",
    "https://get-convex.github.io/docs",
    "get-convex",
    "",
  ];
  for (const input of untouched) {
    assert.equal(rewriteRenamedGithubOrgs(input), input);
  }
});

test("running it twice changes nothing more", () => {
  const once = rewriteRenamedGithubOrgs("see https://github.com/get-convex/agent#readme");
  assert.equal(rewriteRenamedGithubOrgs(once), once);
});