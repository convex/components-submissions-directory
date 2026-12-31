import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluateWhatsNew,
  formatNewCount,
  parseWhatsNewState,
  QUIET_MS,
  VISIT_GAP_MS,
  type RecentApproval,
  type WhatsNewState,
} from "../src/lib/whatsNew.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 30);
const approved = (name: string, daysAgo: number): RecentApproval => ({
  name,
  approvedAt: NOW - daysAgo * DAY,
});
const list = [approved("a", 1), approved("b", 3), approved("old", 20)];

// One browser over time
function browser() {
  let state: WhatsNewState | null = null;
  return (at: number, approvals: Array<RecentApproval>, onRecent = false) => {
    const result = evaluateWhatsNew(state, approvals, at, onRecent);
    // Same round trip as localStorage
    state = parseWhatsNewState(JSON.stringify(result.state));
    return result;
  };
}

test("a first visit counts the last 7 days, and nothing when none are new", () => {
  assert.equal(browser()(NOW, list).newCount, 2);
  assert.equal(browser()(NOW, [approved("old", 20)]).newCount, 0);
  assert.equal(browser()(NOW, []).newCount, 0);
});

test("opening Most Recent clears the pill until something newer is approved", () => {
  const view = browser();
  view(NOW, list);
  assert.deepEqual(view(NOW + 1000, list, true).newNames, ["a", "b"]);
  assert.equal(view(NOW + 2000, list).newCount, 0);
  assert.equal(view(NOW + 30 * DAY, list).newCount, 0);

  // Newer approval: counted alone, with no quiet period after a clear
  const later = [approved("c", -2), ...list];
  assert.equal(view(NOW + 31 * DAY, later).newCount, 1);
});

test("an ignored pill lasts the visit, then stays quiet for 7 days", () => {
  const view = browser();
  const step = VISIT_GAP_MS - 1000;
  assert.equal(view(NOW, list).newCount, 2);
  assert.equal(view(NOW + step, list).newCount, 2);
  assert.equal(view(NOW + 2 * step, list).newCount, 2);

  // Quiet on later visits, including their second page, even with news
  const later = [approved("c", -2), ...list];
  assert.equal(view(NOW + 3 * DAY, later).newCount, 0);
  assert.equal(view(NOW + 3 * DAY + 1000, later).newCount, 0);
  assert.equal(view(NOW + QUIET_MS, later).newCount, 3);
});

test("after the quiet period it stays off unless something newer came in", () => {
  const view = browser();
  view(NOW, list);
  assert.equal(view(NOW + QUIET_MS + DAY, list).newCount, 0);
  assert.equal(view(NOW + 60 * DAY, list).newCount, 0);
});

test("New tags survive leaving and coming back, then end with the visit", () => {
  const view = browser();
  assert.deepEqual(view(NOW, list, true).newNames, ["a", "b"]);
  assert.deepEqual(view(NOW + 1000, list, true).newNames, ["a", "b"]);
  view(NOW + 2000, list);
  assert.deepEqual(view(NOW + 3000, list, true).newNames, ["a", "b"]);
  assert.deepEqual(view(NOW + DAY, list, true).newNames, []);
});

test("the count is capped and bad stored data is ignored", () => {
  assert.equal(formatNewCount(3), "3 new");
  assert.equal(formatNewCount(9), "9 new");
  assert.equal(formatNewCount(10), "9+ new");
  for (const raw of [null, "", "nope", "null", "{}", '{"seenAt":"x"}']) {
    assert.equal(parseWhatsNewState(raw), null);
  }
});
