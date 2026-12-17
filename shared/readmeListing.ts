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
const MEDIA_FILE_RE = /\.(?:png|jpe?g|gif|webp|avif|svg|mp4|webm|mov)$/i;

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
const WRAPPER_TAG_RE = /<\/?(?:a|p|div|span)\b[^>]*>|<br\s*\/?>/gi;

// Badge rows are short. Longer lines are kept as they are, which also keeps
// the regexes below from going quadratic on hostile input.
const MAX_BADGE_LINE = 2000;

// Every wrapper closes after it opens, and all are closed by the end
function hasBalancedWrappers(line: string): boolean {
  const depth = new Map<string, number>();
  for (const match of line.matchAll(/<(\/?)(a|p|div|span)\b[^>]*>/gi)) {
    const tag = match[2].toLowerCase();
    const next = (depth.get(tag) ?? 0) + (match[1] ? -1 : 1);
    if (next < 0) return false;
    depth.set(tag, next);
  }
  return [...depth.values()].every((count) => count === 0);
}

/** True when the line is only badges (with their links and wrappers). */
function isBadgeOnlyLine(line: string): boolean {
  if (line.length > MAX_BADGE_LINE) return false;
  // <picture>/<source>/<video> can carry a real image beside a badge fallback
  if (/<(?:picture|source|video)\b/i.test(line)) return false;
  if (!hasBalancedWrappers(line)) return false;
  const markdownSources = [...line.matchAll(MARKDOWN_IMAGE_RE)].map((m) => m[1]);
  const htmlSources = [...line.matchAll(HTML_IMAGE_SRC_RE)].map((m) => m[1] ?? m[2] ?? m[3]);
  // An <img> whose src wasn't read (srcset only, odd spacing) may be content
  if ((line.match(/<img\b/gi)?.length ?? 0) !== htmlSources.length) return false;
  const sources = [...markdownSources, ...htmlSources];
  if (sources.length === 0 || !sources.every(isBadgeUrl)) return false;

  const rest = line
    .replace(MARKDOWN_IMAGE_RE, "")
    .replace(/<img\b[^>]*>/gi, "")
    .replace(LINK_WRAPPER_RE, "")
    .replace(WRAPPER_TAG_RE, "");
  return rest.trim() === "";
}

// CommonMark fences: an opening backtick fence's info string has no
// backticks, and a closing fence is only fence characters
const FENCE_OPEN_RE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;

export function cleanReadmeForListing(readme: string): string {
  // Lines inside fenced code blocks are examples, so they are kept as written
  let fence: string | undefined;
  // Inside a <picture>, the <img> is the fallback every <source> needs
  let pictureDepth = 0;
  return readme
    .replace(/\r/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .split("\n")
    .filter((line) => {
      if (fence) {
        const close = FENCE_CLOSE_RE.exec(line)?.[1];
        if (close && close[0] === fence[0] && close.length >= fence.length) fence = undefined;
        return true;
      }
      const open = FENCE_OPEN_RE.exec(line)?.[1];
      if (open) {
        fence = open;
        return true;
      }
      const insidePicture = pictureDepth > 0;
      pictureDepth = Math.max(
        0,
        pictureDepth +
          (line.match(/<picture\b/gi)?.length ?? 0) -
          (line.match(/<\/picture\s*>/gi)?.length ?? 0),
      );
      return insidePicture || !isBadgeOnlyLine(line);
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
