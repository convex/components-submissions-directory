// Checks the srcset parsing in shared/srcset.ts.
// Run with: node --test tests/*.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSrcset, srcsetHasNonHttpScheme } from "../shared/srcset.ts";

test("splits candidates the way browsers do", () => {
  assert.deepEqual(parseSrcset("a.png 1x, b.png 2x"), [
    { url: "a.png", descriptor: "1x" },
    { url: "b.png", descriptor: "2x" },
  ]);
  // Commas inside a URL belong to it (Cloudinary-style transforms)
  assert.deepEqual(parseSrcset("https://res.cloudinary.com/x/w_400,h_300/banner.png 1x"), [
    { url: "https://res.cloudinary.com/x/w_400,h_300/banner.png", descriptor: "1x" },
  ]);
  assert.deepEqual(parseSrcset("data:image/png;base64,AAA 1x,javascript:alert(1)"), [
    { url: "data:image/png;base64,AAA", descriptor: "1x" },
    { url: "javascript:alert(1)", descriptor: "" },
  ]);
  assert.deepEqual(parseSrcset("a.png,b.png"), [{ url: "a.png,b.png", descriptor: "" }]);
  assert.deepEqual(parseSrcset("a.png, b.png"), [
    { url: "a.png", descriptor: "" },
    { url: "b.png", descriptor: "" },
  ]);
});

test("parentheses in descriptors don't nest", () => {
  assert.deepEqual(parseSrcset("https://a.example/x.png ((x), data:image/svg+xml,<svg/>").map((c) => c.url), [
    "https://a.example/x.png",
    "data:image/svg+xml,<svg/>",
  ]);
});

test("flags any candidate start with a non-http scheme", () => {
  const unsafe = [
    "https://a.example/x.png ((x), javascript:alert(1)",
    "https://a.example/x.png,\tjavascript:alert(1)",
    "https://a.example/x.png\n1x,javascript:alert(1)",
    "https://a.example/x.png (), javascript:alert(1)",
    "https://a/x.png 1x, \x01javascript:alert(1) 2x",
    "data:image/png;base64,AAA",
    "banner.png 1x, JAVASCRIPT:alert(1) 2x",
  ];
  for (const value of unsafe) assert.equal(srcsetHasNonHttpScheme(value), true, value);
  const safe = [
    "banner.png 1x, https://cdn.example/banner@2x.png 2x",
    "https://res.cloudinary.com/demo/w_400,h_300/banner.png 1x",
    "./docs/dark.png",
    "//cdn/x.png 2x",
  ];
  for (const value of safe) assert.equal(srcsetHasNonHttpScheme(value), false, value);
});

test("stays fast on long comma runs", () => {
  const start = performance.now();
  parseSrcset(`a${",".repeat(200_000)}x,`);
  assert.ok(performance.now() - start < 500);
});
