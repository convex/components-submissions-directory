import { QueryCtx } from "./_generated/server";
import { canonicalGithubOwner, parseRepoUrl } from "../shared/repoUrl";
import { isOfficialComponent } from "../shared/officialComponents";

const GITHUB_OWNER_RE = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/;

// Normalize a GitHub username, @handle, or github.com URL into a lowercase owner slug.
export function normalizeGithubOwnerInput(raw: string): string | null {
  let value = raw.trim();
  if (!value) return null;

  // Strip full GitHub URL prefixes if an admin pastes a profile or repo link
  value = value.replace(/^https?:\/\/(?:www\.)?github\.com\//i, "");
  value = value.replace(/^(?:www\.)?github\.com\//i, "");
  value = value.replace(/^@+/, "");
  value = value.split("/")[0]?.trim() ?? "";

  const normalized = canonicalGithubOwner(value.toLowerCase());
  if (!GITHUB_OWNER_RE.test(normalized)) {
    return null;
  }
  return normalized;
}

// Extract the canonical lowercase GitHub owner from a package's repositoryUrl.
export function getPackageGithubOwner(
  repositoryUrl?: string | null,
): string | null {
  if (!repositoryUrl) return null;
  const parsed = parseRepoUrl(repositoryUrl);
  if (!parsed || parsed.provider !== "github") return null;
  return parsed.owner.toLowerCase();
}

export type SecurityScanSkipConfig = {
  skipConvexTeam: boolean;
  skipOwners: Set<string>;
};

// Load the Convex-team skip toggle and custom GitHub owner skip list.
export async function loadSecurityScanSkipConfig(
  ctx: QueryCtx,
): Promise<SecurityScanSkipConfig> {
  const [skipConvexSetting, ownerRows] = await Promise.all([
    ctx.db
      .query("adminSettings")
      .withIndex("by_key", (q) => q.eq("key", "securityScanSkipConvexTeam"))
      .first(),
    ctx.db.query("securityScanSkipOwners").take(500),
  ]);

  const skipOwners = new Set<string>();
  for (const row of ownerRows) {
    const normalized = normalizeGithubOwnerInput(row.owner);
    if (normalized) skipOwners.add(normalized);
  }

  return {
    skipConvexTeam: skipConvexSetting?.value ?? false,
    skipOwners,
  };
}

// Check whether automated/backlog security scans should skip a given package.
export function isPackageSkippedFromSecurityScan(
  pkg: { repositoryUrl?: string | null; name?: string | null },
  config: SecurityScanSkipConfig,
): boolean {
  if (config.skipConvexTeam && isOfficialComponent(pkg)) {
    return true;
  }
  const owner = getPackageGithubOwner(pkg.repositoryUrl);
  if (owner && config.skipOwners.has(owner)) {
    return true;
  }
  return false;
}

// Check whether an admin has explicitly reviewed and cleared the package's
// current npm version. Automatically expires when a newer version is synced.
export function isSecurityApprovedForCurrentVersion(pkg: {
  version?: string;
  securityApprovedVersion?: string;
}): boolean {
  return Boolean(
    pkg.securityApprovedVersion &&
      pkg.version &&
      pkg.securityApprovedVersion === pkg.version,
  );
}

export type SecurityAutoRespondSettings = {
  securityAutoRespondEnabled: boolean;
  securityAutoRespondIncludeWarning: boolean;
  securityAutoHideEnabled: boolean;
  securityAutoGithubIssueEnabled: boolean;
};

// Decide whether a completed security scan should trigger automated response
// (quarantine, GitHub issue, and Slack alert). Guards against false positives,
// skipped repos, reviewed versions, and repeat alerts for the same npm version.
export function shouldAutoRespondToSecurityScan(
  pkg: {
    version?: string;
    securityApprovedVersion?: string;
    securityAutoActionedVersion?: string;
  },
  effectiveStatus: "safe" | "unsafe" | "warning" | "error",
  settings: SecurityAutoRespondSettings,
  isSkipped: boolean,
): boolean {
  if (!settings.securityAutoRespondEnabled || isSkipped) {
    return false;
  }
  const severityMatches =
    effectiveStatus === "unsafe" ||
    (settings.securityAutoRespondIncludeWarning &&
      effectiveStatus === "warning");
  if (!severityMatches) {
    return false;
  }
  if (isSecurityApprovedForCurrentVersion(pkg)) {
    return false;
  }
  if (pkg.version && pkg.securityAutoActionedVersion === pkg.version) {
    return false;
  }
  return true;
}
