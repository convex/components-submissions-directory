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

// ".../badge.svg" or ".../badge" (GitHub Actions, codecov, DeepWiki)
const BADGE_FILE_RE = /\/badge(?:\.svg)?$/i;
// "/badge/..." and "/badges/..." paths (Netlify, the Convex badge), unless
// the file is a picture or video, which is content (a repo named "badges")
const BADGE_DIR_RE = /\/badges?\//i;
const MEDIA_FILE_RE = /\.(?:png|jpe?g|gif|webp|avif|mp4|webm|mov)$/i;

function isBadgeUrl(src: string): boolean {
  try {
    const url = new URL(src);
    const path = url.pathname;
    return (
      BADGE_HOSTS.has(url.hostname.toLowerCase()) ||
      BADGE_FILE_RE.test(path) ||
      (BADGE_DIR_RE.test(path) && !MEDIA_FILE_RE.test(path))
    );
  } catch {
    // Relative paths are images in the repo, not badges
    return false;
  }
}

const MARKDOWN_IMAGE_RE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g;
const HTML_IMAGE_SRC_RE = /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;

// Wrappers a badge row can sit in, ignored when checking whether a line holds
// anything besides images. Each must open and close on the line, so dropping
// it never leaves half an element behind.
const LINK_WRAPPER_RE = /\[\s*\]\([^)]*\)/g;
const WRAPPER_TAGS = ["a", "p", "div", "span"];
const WRAPPER_TAG_RE = /<\/?(?:a|p|div|span)\b[^>]*>|<br\s*\/?>/gi;

// Badge rows are short. Longer lines are kept as they are, which also keeps
// the regexes below from going quadratic on hostile input.
const MAX_BADGE_LINE = 2000;

function hasBalancedWrappers(line: string): boolean {
  return WRAPPER_TAGS.every((tag) => {
    const opening = line.match(new RegExp(`<${tag}\\b`, "gi"))?.length ?? 0;
    const closing = line.match(new RegExp(`</${tag}\\s*>`, "gi"))?.length ?? 0;
    return opening === closing;
  });
}

/** True when the line is only badges (with their links and wrappers). */
function isBadgeOnlyLine(line: string): boolean {
  if (line.length > MAX_BADGE_LINE) return false;
  // <picture>/<source>/<video> can carry a real image beside a badge fallback
  if (/<(?:picture|source|video)\b/i.test(line)) return false;
  if (!hasBalancedWrappers(line)) return false;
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

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

export function cleanReadmeForListing(readme: string): string {
  // Lines inside fenced code blocks are examples, so they are kept as written
  let fence: string | undefined;
  return readme
    .replace(/\r/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .filter((line) => {
      const marker = FENCE_RE.exec(line)?.[1];
      if (fence) {
        if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
        return true;
      }
      if (marker) {
        fence = marker;
        return true;
      }
      return !isBadgeOnlyLine(line);
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
