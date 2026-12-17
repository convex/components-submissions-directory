// Splits a srcset attribute the way the HTML spec does: a candidate is a URL
// (a run of non-whitespace, so commas inside it are kept), then optional
// descriptors up to the next comma. Shared by the write-time sanitizer and
// the page's <source> handler so both read candidates the same way.
// No runtime imports, so it runs in the Convex runtimes and under node --test.

export interface SrcsetCandidate {
  url: string;
  descriptor: string;
}

const isSpace = (ch: string) =>
  ch === " " || ch === "\t" || ch === "\n" || ch === "\f" || ch === "\r";

export function parseSrcset(value: string): SrcsetCandidate[] {
  const candidates: SrcsetCandidate[] = [];
  let i = 0;
  while (i < value.length) {
    while (i < value.length && (isSpace(value[i]) || value[i] === ",")) i++;
    if (i >= value.length) break;
    const start = i;
    while (i < value.length && !isSpace(value[i])) i++;
    let end = i;
    while (end > start && value[end - 1] === ",") end--;
    const url = value.slice(start, end);
    let descriptor = "";
    if (end === i) {
      // Parentheses don't nest: the first ")" ends them, as in the spec
      const descriptorStart = i;
      let inParens = false;
      while (i < value.length) {
        const ch = value[i];
        if (inParens) {
          if (ch === ")") inParens = false;
        } else if (ch === "(") {
          inParens = true;
        } else if (ch === ",") {
          break;
        }
        i++;
      }
      descriptor = value.slice(descriptorStart, i).trim();
      i++;
    }
    if (url) candidates.push({ url, descriptor });
  }
  return candidates;
}

// Browsers drop leading C0 controls and spaces, and tabs and newlines
// anywhere, before reading a URL's scheme
// eslint-disable-next-line no-control-regex
const IGNORED_URL_CHARS_RE = /[\x00-\x20]/g;

/**
 * True when anything that could start a candidate (the beginning, or just
 * after a comma, once ignorable characters are gone) has a scheme other than
 * http(s). Deliberately stricter than parseSrcset, so entity or descriptor
 * tricks that make a browser split candidates differently can't hide one.
 */
export function srcsetHasNonHttpScheme(value: string): boolean {
  const compact = value.replace(IGNORED_URL_CHARS_RE, "");
  for (const match of compact.matchAll(/(?:^|,)([a-zA-Z][a-zA-Z\d+.-]*):/g)) {
    const scheme = match[1].toLowerCase();
    if (scheme !== "http" && scheme !== "https") return true;
  }
  return false;
}

