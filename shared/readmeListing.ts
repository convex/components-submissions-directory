// Cleanup for a README shown on its component listing when the README has no
// include markers (the whole README is shown). It removes HTML comments and
// lines that hold nothing but badges, and keeps every other image: demo GIFs,
// screenshots, diagrams and linked video thumbnails are content.
//
// This only decides what to keep. Script-capable HTML is removed separately
// (stripUnsafeHtml at write time, rehype-sanitize when the page renders).
// No runtime imports, so it runs in the Convex runtimes and under node --test.

// Hosts that only serve badges
const BADGE_HOSTS = new Set([
  "img.shields.io",
  "shields.io",
  "badge.fury.io",
  "badgen.net",
  "flat.badgen.net",
  "packagephobia.com",
  "nodei.co",
]);

// ".../badge.svg" (GitHub Actions, codecov, DeepWiki), "/badge/..." and
// "/badges/..." paths (shields-style services, Netlify, the Convex badge)
const BADGE_PATH_RE = /(?:^|\/)badges?(?:[/.?]|$)/i;

function isBadgeUrl(src: string): boolean {
  try {
    const url = new URL(src);
    return BADGE_HOSTS.has(url.hostname.toLowerCase()) || BADGE_PATH_RE.test(url.pathname);
  } catch {
    // Relative paths are images in the repo, not badges
    return false;
  }
}

const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const HTML_IMAGE_SRC_RE = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

// Wrappers a badge row can sit in, ignored when checking whether a line holds
// anything besides images
const LINK_WRAPPER_RE = /\[\s*\]\([^)]*\)/g;
const WRAPPER_TAG_RE = /<\/?(?:a|p|div|span|br|picture|source)\b[^>]*>/gi;

/** True when the line is only badges (with their links and wrappers). */
function isBadgeOnlyLine(line: string): boolean {
  const sources: string[] = [];
  for (const match of line.matchAll(MARKDOWN_IMAGE_RE)) sources.push(match[1]);
  for (const match of line.matchAll(HTML_IMAGE_SRC_RE)) {
    sources.push(match[1] ?? match[2] ?? match[3]);
  }
  if (sources.length === 0 || !sources.every(isBadgeUrl)) return false;

  const rest = line
    .replace(MARKDOWN_IMAGE_RE, "")
    .replace(/<img\b[^>]*>/gi, "")
    .replace(LINK_WRAPPER_RE, "")
    .replace(WRAPPER_TAG_RE, "");
  return rest.trim() === "";
}

export function cleanReadmeForListing(readme: string): string {
  return readme
    .replace(/\r/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .filter((line) => !isBadgeOnlyLine(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
