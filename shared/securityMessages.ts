// Shared safe copy and draft helpers for component security review notices.

import { buildComponentUrls } from "./componentUrls";

const DIRECTORY_ORIGIN = "https://www.convex.dev";

export const DEFAULT_SECURITY_HIDDEN_MESSAGE =
  "This component's listing has been temporarily hidden while a security review is in progress.";

// Build the public Socket.dev npm package URL (preserving @scope/name path format).
export function buildSocketNpmUrl(packageName: string): string | null {
  const trimmed = packageName.trim();
  if (!trimmed) return null;
  const encodedPath = trimmed
    .split("/")
    .map((segment) => encodeURIComponent(segment).replace(/^%40/, "@"))
    .join("/");
  return `https://socket.dev/npm/package/${encodedPath}`;
}

// Build the canonical public Convex Components Directory URL for a component slug.
export function buildComponentDirectoryUrl(slug?: string): string | null {
  const trimmed = slug?.trim();
  if (!trimmed) return null;
  return buildComponentUrls(trimmed, DIRECTORY_ORIGIN).detailUrl;
}

export function buildSecurityFlagDraft(args: {
  displayName: string;
  packageName: string;
  slug?: string;
  componentUrl?: string;
  scanSummary?: string;
}): string {
  const socketUrl = buildSocketNpmUrl(args.packageName);
  const socketLink = socketUrl
    ? `[Socket.dev](${socketUrl})`
    : "Socket.dev";

  const resolvedComponentUrl =
    args.componentUrl?.trim() || buildComponentDirectoryUrl(args.slug);
  const componentLabel = resolvedComponentUrl
    ? `[**${args.displayName}**](${resolvedComponentUrl})`
    : `**${args.displayName}**`;

  return (
    `Hi there,\n\n` +
    `Our automated security scan flagged ${componentLabel} (\`${args.packageName}\`) for review.\n\n` +
    `We may temporarily pause the listing contents on the Convex Components Directory while this is reviewed. ` +
    `Please reply here once you have reviewed or addressed the findings on ${socketLink} so we can re-scan and restore the listing.\n\n` +
    `Thanks,\nConvex Team`
  );
}
