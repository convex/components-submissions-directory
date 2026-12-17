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
    let url = value.slice(start, i);
    let descriptor = "";
    if (url.endsWith(",")) {
      url = url.replace(/,+$/, "");
    } else {
      const descriptorStart = i;
      let depth = 0;
      while (i < value.length) {
        const ch = value[i];
        if (ch === "(") depth++;
        else if (ch === ")") depth--;
        else if (ch === "," && depth <= 0) break;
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

/** The URL's scheme as a browser would read it ("" for relative URLs). */
export function urlScheme(url: string): string {
  const match = /^([a-zA-Z][a-zA-Z\d+.-]*):/.exec(url.replace(IGNORED_URL_CHARS_RE, ""));
  return match ? match[1].toLowerCase() : "";
}
