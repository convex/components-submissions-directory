// Checks the srcset parsing in shared/srcset.ts.
// Run with: node --test tests/*.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSrcset, urlScheme } from "../shared/srcset.ts";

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

test("reads schemes through the characters browsers ignore", () => {
  assert.equal(urlScheme("\x01javascript:alert(1)"), "javascript");
  assert.equal(urlScheme("java\tscript:alert(1)"), "javascript");
  assert.equal(urlScheme("HTTPS://x"), "https");
  assert.equal(urlScheme("./docs/a.png"), "");
  assert.equal(urlScheme("//cdn/x.png"), "");
});
