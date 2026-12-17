// Checks the README cleanup for component listings in shared/readmeListing.ts.
// Run with: node --test tests/*.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanReadmeForListing } from "../shared/readmeListing.ts";

// The opening of three real READMEs that lost their images on the listing
const STATE_MACHINES = `# State machines for Convex

[Docs](https://grandiose-aardvark-778.convex.site) · [Playground](https://grandiose-aardvark-778.convex.site/playground)

[![Made-up tea orders moving between their states](https://raw.githubusercontent.com/convex/state-machines/main/docs/orders.gif)](https://grandiose-aardvark-778.convex.site)

Write your app's lifecycles as state machines.`;

const PRESENCE = `# Presence Convex Component

[![npm version](https://badge.fury.io/js/@convex-dev%2Fpresence.svg)](https://badge.fury.io/js/@convex-dev%2Fpresence)

A Convex component for managing presence functionality.

![Demo of presence component](https://raw.githubusercontent.com/get-convex/presence/main/presence.gif)

[![The Presence Component Video](https://img.youtube.com/vi/ZZTm_NtWJrs/0.jpg)](https://www.youtube.com/watch?v=ZZTm_NtWJrs)

## Installation

[![Convex Component](https://www.convex.dev/components/badge/presence)](https://www.convex.dev/components/presence)`;

const OTHER_HOST = `# Geospatial

[![npm version](https://badge.fury.io/js/@convex-dev%2Fgeospatial.svg)](https://badge.fury.io/js/@convex-dev%2Fgeospatial)

![image](https://frugal-mandrill-176.convex.cloud/api/storage/8fb21c7f-441c-4ce9-9abb-925c31e9faab)

Efficiently query points on a map.`;

test("keeps a linked image (state machines GIF)", () => {
  const out = cleanReadmeForListing(STATE_MACHINES);
  assert.match(
    out,
    /\[!\[Made-up tea orders[^\]]*\]\(https:\/\/raw\.githubusercontent\.com\/convex\/state-machines\/main\/docs\/orders\.gif\)\]\(https:\/\/grandiose-aardvark-778\.convex\.site\)/,
  );
  assert.match(out, /\[Docs\]/);
  assert.match(out, /Write your app's lifecycles/);
});

test("keeps a plain image and a linked video thumbnail (presence)", () => {
  const out = cleanReadmeForListing(PRESENCE);
  assert.match(out, /!\[Demo of presence component\]\(https:\/\/raw\.githubusercontent\.com\/get-convex\/presence\/main\/presence\.gif\)/);
  assert.match(out, /\[!\[The Presence Component Video\]\(https:\/\/img\.youtube\.com\/vi\/ZZTm_NtWJrs\/0\.jpg\)\]\(https:\/\/www\.youtube\.com\/watch\?v=ZZTm_NtWJrs\)/);
});

test("keeps an image hosted somewhere else (Convex file storage)", () => {
  const out = cleanReadmeForListing(OTHER_HOST);
  assert.match(out, /!\[image\]\(https:\/\/frugal-mandrill-176\.convex\.cloud\/api\/storage\/8fb21c7f-441c-4ce9-9abb-925c31e9faab\)/);
});

test("still removes badge rows", () => {
  const out = cleanReadmeForListing(
    [
      PRESENCE,
      "[![CI](https://github.com/convex/presence/actions/workflows/ci.yml/badge.svg)](https://github.com/convex/presence/actions)",
      "[![npm](https://img.shields.io/npm/v/@convex-dev/presence)](https://npmjs.com) [![Ask DeepWiki](https://deepwiki.com/badge.svg)](https://deepwiki.com/convex/presence)",
      "![license](https://badgen.net/badge/license/MIT/blue)",
      '<p align="center"><a href="https://npmjs.com"><img src="https://img.shields.io/npm/dm/x.svg"></a> <img alt="CI" src="https://github.com/a/b/actions/workflows/t.yml/badge.svg"></p>',
    ].join("\n\n"),
  );
  assert.doesNotMatch(out, /badge\.fury\.io|shields\.io|badge\.svg|badgen\.net|components\/badge/);
  assert.match(out, /presence\.gif/);
});

test("keeps raw HTML images that aren't badges", () => {
  const out = cleanReadmeForListing(
    '# Title\n\n<img src="docs/diagram.png" alt="Diagram" width="600">\n\n<p align="center"><img src="https://example.com/logo.png"></p>',
  );
  assert.match(out, /<img src="docs\/diagram\.png"/);
  assert.match(out, /example\.com\/logo\.png/);
});

test("keeps a badge that shares its line with text, and removes HTML comments", () => {
  const out = cleanReadmeForListing(
    "Built with ![Convex](https://img.shields.io/badge/convex-1.0-orange) today.\n\n<!-- hidden -->\nVisible",
  );
  assert.match(out, /Built with !\[Convex\]/);
  assert.doesNotMatch(out, /hidden/);
});

test("keeps badge examples inside fenced code blocks", () => {
  const badge =
    "[![Convex Component](https://www.convex.dev/components/badge/presence)](https://www.convex.dev/components/presence)";
  const out = cleanReadmeForListing(`Add the badge:\n\n\`\`\`md\n${badge}\n\`\`\`\n\n${badge}`);
  assert.equal(out, `Add the badge:\n\n\`\`\`md\n${badge}\n\`\`\``);
});

test("keeps media whose path only looks like a badge", () => {
  const out = cleanReadmeForListing(
    "![Demo](https://raw.githubusercontent.com/org/badges/main/demo.gif)\n\n![UI](https://example.com/docs/badge.png)\n\n![deploy](https://api.netlify.com/api/v1/badges/abc/deploy-status)",
  );
  assert.match(out, /badges\/main\/demo\.gif/);
  assert.match(out, /docs\/badge\.png/);
  assert.doesNotMatch(out, /deploy-status/);
});

test("never drops a line that would leave half an element behind", () => {
  const unclosed = '<div align="center">\n  <h1>Title</h1>\n  <img src="https://img.shields.io/npm/v/x"></div>\n\nAfter';
  assert.match(cleanReadmeForListing(unclosed), /<\/div>/);
  const link = '<a href="https://example.com"><img src="https://img.shields.io/npm/v/x">\n  Docs\n</a>';
  assert.match(cleanReadmeForListing(link), /<a href="https:\/\/example\.com">/);
  const picture =
    '<picture><source srcset="https://example.com/demo.gif"><img src="https://img.shields.io/badge/a"></picture>';
  assert.match(cleanReadmeForListing(picture), /demo\.gif/);
});

test("stays fast on long hostile lines", () => {
  for (const unit of ["![", "<img ", "<a ", "[]("]) {
    const start = performance.now();
    cleanReadmeForListing(`![x](https://img.shields.io/a) ${unit.repeat(100_000)}`);
    assert.ok(performance.now() - start < 500, `${unit} took too long`);
  }
});

test("round 2: wrapper order, picture fallbacks, unread images, svg diagrams", () => {
  const swapped = '<img src="https://img.shields.io/a"></div><div align="left"><img src="https://img.shields.io/b">';
  assert.match(cleanReadmeForListing(swapped), /<div align="left">/);
  const picture = '<picture>\n  <source srcset="./banner.webp">\n  <img src="https://img.shields.io/badge/a">\n</picture>';
  assert.match(cleanReadmeForListing(picture), /img\.shields\.io/);
  const srcsetOnly = '<img src="https://img.shields.io/npm/v/x"> <img srcset="./demo.png 1x, ./demo@2x.png 2x">';
  assert.match(cleanReadmeForListing(srcsetOnly), /demo\.png/);
  const noSpace = '<img src="https://img.shields.io/npm/v/x"><img alt="demo"src="./demo.gif">';
  assert.match(cleanReadmeForListing(noSpace), /demo\.gif/);
  assert.match(
    cleanReadmeForListing("![Architecture](https://raw.githubusercontent.com/acme/badges/main/architecture.svg)"),
    /architecture\.svg/,
  );
});

test("round 2: fences follow CommonMark", () => {
  const badge = "![b](https://img.shields.io/a)";
  // "```text" inside a fence is code, not a closing fence
  const out = cleanReadmeForListing(`\`\`\`md\n\`\`\`not a close\n${badge}\n\`\`\``);
  assert.match(out, /img\.shields\.io/);
  // An inline code span at column 0 doesn't open a fence
  const inline = cleanReadmeForListing(`\`\`\`npm i foo\`\`\` installs it.\n\n${badge}`);
  assert.doesNotMatch(inline, /img\.shields\.io/);
});
