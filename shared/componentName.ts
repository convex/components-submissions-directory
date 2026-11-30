// Shared component name rules. Used by the Convex backend and the React app,
// so the form, the API and agents all get the same check and message.
//
// As of Nov 28th, 2026, only the Convex team (@convex.dev admins) may use
// "Convex" in component names. Callers decide who is exempt.

const CONVEX_PATTERN = /convex/i;
const CONVEX_WITH_SEPARATORS = /[\s\-_.:]*convex[\s\-_.:]*/gi;
const EMPTY_BRACKETS = /\(\s*\)|\[\s*\]/g;
const DANGLING_WORD = /(?:^|\s)(?:for|with|in|on|and|&|\+)$/i;
const EDGE_SEPARATORS = /^[\s\-_.:&+]+|[\s\-_.:&+]+$/g;

export function nameContainsConvex(name: string): boolean {
  return CONVEX_PATTERN.test(name);
}

// "Convex Rate Limiter" -> "Rate Limiter", "Rate Limiter for Convex" -> "Rate Limiter"
export function suggestNameWithoutConvex(name: string): string {
  let next = name
    .replace(CONVEX_WITH_SEPARATORS, " ")
    .replace(EMPTY_BRACKETS, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Drop words left hanging at the end, repeated for "for and" style leftovers
  while (DANGLING_WORD.test(next)) {
    next = next.replace(DANGLING_WORD, "").trim();
  }
  return next.replace(EDGE_SEPARATORS, "").trim();
}

export const CONVEX_NAME_RULE =
  'As of Nov 28th, 2026, leave "Convex" out of the name. Only the Convex team uses "Convex" in official component names.';

export const CONVEX_NAME_EMPTY_HINT =
  'Name your component after what it does, like "Rate Limiter" or "Stripe".';

export function convexNameError(name: string): string {
  const suggestion = suggestNameWithoutConvex(name);
  return suggestion
    ? `${CONVEX_NAME_RULE} Try "${suggestion}" instead.`
    : `${CONVEX_NAME_RULE} ${CONVEX_NAME_EMPTY_HINT}`;
}
