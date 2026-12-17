// Resolves links and image sources inside rendered README markdown against the
// source repository (GitHub or GitLab). Handles plain repo URLs as well as
// monorepo subdirectory URLs (e.g. ".../tree/main/packages/convex" or
// ".../-/tree/main/packages/convex"), so relative links like
// "../../examples/foo" climb from the README's actual location instead of
// resolving against the app origin (which 404s).

import { parseRepoUrl, repoBlobUrl, repoRawUrl } from "../../shared/repoUrl";

/**
 * Resolve a relative/root-relative target to a repo-relative path (incl. any
 * query/hash), anchored at the README's directory. Uses a dummy origin so URL
 * semantics handle "./", "../", and leading "/" the same way the hosts do.
 */
function resolveWithinRepo(target: string, dir: string): string {
  const base = `https://example.invalid/${dir ? `${dir}/` : ""}`;
  const url = new URL(target.replace(/^\.\//, ""), base);
  const path = url.pathname.replace(/^\/+/, "");
  return `${path}${url.search}${url.hash}`;
}

/** Hrefs that are already meaningful as-is and must never be rewritten. */
function isAbsoluteOrAnchor(value: string): boolean {
  return (
    value.startsWith("#") ||
    value.startsWith("//") ||
    /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value)
  );
}

export function resolveRepositoryMarkdownHref(
  href?: string,
  repositoryUrl?: string,
): string | undefined {
  if (!href) return href;
  if (isAbsoluteOrAnchor(href)) return href;

  const repo = parseRepoUrl(repositoryUrl);
  if (!repo) return href;

  try {
    // Split query/hash off so path segments alone get URL-encoded.
    const resolved = resolveWithinRepo(href, repo.dir);
    const suffixIndex = resolved.search(/[?#]/);
    const path = suffixIndex === -1 ? resolved : resolved.slice(0, suffixIndex);
    const suffix = suffixIndex === -1 ? "" : resolved.slice(suffixIndex);
    return `${repoBlobUrl(repo, path)}${suffix}`;
  } catch {
    return href;
  }
}

export function resolveRepositoryImageSrc(
  src?: string,
  repositoryUrl?: string,
): string | undefined {
  if (!src) return src;
  if (isAbsoluteOrAnchor(src)) return src;

  const repo = parseRepoUrl(repositoryUrl);
  if (!repo) return src;

  try {
    const resolved = resolveWithinRepo(src, repo.dir);
    const suffixIndex = resolved.search(/[?#]/);
    const path = suffixIndex === -1 ? resolved : resolved.slice(0, suffixIndex);
    const suffix = suffixIndex === -1 ? "" : resolved.slice(suffixIndex);
    return `${repoRawUrl(repo, path)}${suffix}`;
  } catch {
    return src;
  }
}

/**
 * Resolve a <source srcset> the way <img src> is resolved. rehype-sanitize
 * checks one protocol per attribute, so a later "javascript:" or "data:"
 * candidate would pass it: any candidate that isn't http(s) or repo-relative
 * drops the whole srcset (a data: URL's own comma would otherwise split it
 * into pieces that look relative).
 */
export function resolveRepositorySrcSet(
  srcSet?: string,
  repositoryUrl?: string,
): string | undefined {
  if (!srcSet) return undefined;
  const candidates = srcSet
    .split(",")
    .map((candidate) => candidate.trim())
    .filter(Boolean);
  const resolved: string[] = [];
  for (const candidate of candidates) {
    const [url, ...descriptors] = candidate.split(/\s+/);
    const hasScheme = /^[a-zA-Z][a-zA-Z\d+.-]*:/.test(url);
    if (hasScheme && !/^https?:\/\//i.test(url)) return undefined;
    const src = resolveRepositoryImageSrc(url, repositoryUrl);
    if (src) resolved.push([src, ...descriptors].join(" "));
  }
  return resolved.length > 0 ? resolved.join(", ") : undefined;
}
