"use node";

import { v } from "convex/values";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { Id } from "./_generated/dataModel";
import { requireAdminIdentity } from "./auth";

// Normalized finding shape shared across all providers
type SecurityFinding = {
  provider: "socket" | "snyk" | "devin";
  severity: "critical" | "high" | "medium" | "low" | "info";
  title: string;
  description: string;
  recommendation: string;
};

type ProviderResult = {
  status: string;
  findings: SecurityFinding[];
  recommendations: string[];
  metadata: Record<string, unknown>;
};

function parseSocketNdjsonResponse(body: string): Array<Record<string, unknown>> {
  const trimmed = body.trim();
  if (!trimmed) {
    return [];
  }

  return trimmed
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

function getProviderRawSummary(metadata: Record<string, unknown>): string | undefined {
  return (metadata.rawSummary as string | undefined) ?? (metadata.error as string | undefined);
}

// ============ SOCKET.DEV PROVIDER ============

const SOCKET_PURL_QUERY = "alerts=true&compact=true&purlErrors=true&fixable=true";

function buildNpmPurl(packageName: string, packageVersion?: string): string {
  const version = packageVersion?.trim() || "latest";
  const trimmed = packageName.trim();
  return trimmed.startsWith("@")
    ? `pkg:npm/${encodeURIComponent(trimmed)}@${version}`
    : `pkg:npm/${trimmed}@${version}`;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Fetch from Socket API with Retry-After support on 429 and exponential backoff.
async function fetchWithSocketRetry(
  url: string,
  init: RequestInit,
  maxRetries = 3,
): Promise<Response> {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const response = await fetch(url, init);
    if (response.status !== 429 && response.status !== 502 && response.status !== 503 && response.status !== 504) {
      return response;
    }
    if (attempt === maxRetries) {
      return response;
    }
    const retryAfterHeader = response.headers.get("retry-after");
    const retryAfterSec = retryAfterHeader ? Number(retryAfterHeader) : NaN;
    const baseDelayMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0
      ? Math.min(retryAfterSec * 1000, 20_000)
      : Math.min(1500 * Math.pow(2, attempt), 15_000);
    const jitterMs = Math.floor(Math.random() * 500);
    await sleepMs(baseDelayMs + jitterMs);
  }
  return await fetch(url, init);
}

// Resolve Socket organization slug from env or fall back to GET /v0/organizations.
async function resolveSocketOrgSlug(apiKey: string): Promise<string | null> {
  const envSlug = process.env.SOCKET_ORG_SLUG?.trim();
  if (envSlug) return envSlug;

  try {
    const res = await fetchWithSocketRetry(
      "https://api.socket.dev/v0/organizations",
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
      },
      1,
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      organizations?:
        | Record<string, { slug?: string }>
        | Array<{ slug?: string }>;
    };
    const orgs = json?.organizations;
    if (Array.isArray(orgs)) {
      return orgs.find((o) => typeof o?.slug === "string")?.slug ?? null;
    }
    if (orgs && typeof orgs === "object") {
      const first = Object.values(orgs).find((o) => typeof o?.slug === "string");
      return first?.slug ?? null;
    }
    return null;
  } catch {
    return null;
  }
}

// Normalize a single Socket NDJSON package object into our common ProviderResult shape.
function parseSocketPackageData(
  pkgData: Record<string, unknown>,
  packageName: string,
): ProviderResult {
  const findings: SecurityFinding[] = [];
  const recommendations: string[] = [];

  // Surface explicit PURL errors (unindexed / invalid package) instead of marking safe
  const purlError =
    typeof pkgData.error === "string"
      ? pkgData.error
      : typeof pkgData.purlError === "string"
        ? pkgData.purlError
        : typeof pkgData.error === "object" && pkgData.error !== null
          ? String((pkgData.error as Record<string, unknown>).message ?? "Socket PURL lookup error")
          : undefined;

  if (purlError) {
    return {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: {
        error: `Socket PURL error: ${purlError}`,
        rawSummary: `Socket PURL error: ${purlError}`,
      },
    };
  }

  const scoreData =
    typeof pkgData.score === "object" && pkgData.score !== null
      ? (pkgData.score as Record<string, unknown>)
      : undefined;

  // Map score categories from the response
  const scoreCategories = [
    { key: "supplyChainRisk", label: "supply chain" },
    { key: "quality", label: "quality" },
    { key: "maintenance", label: "maintenance" },
    { key: "vulnerability", label: "vulnerability" },
    { key: "license", label: "license" },
  ];

  for (const { key, label } of scoreCategories) {
    const category = pkgData[key] || scoreData?.[key];
    const categoryRecord =
      typeof category === "object" && category !== null
        ? (category as Record<string, unknown>)
        : undefined;
    const score =
      typeof category === "number"
        ? category
        : typeof categoryRecord?.score === "number"
          ? categoryRecord.score
          : undefined;
    if (typeof score === "number" && score < 0.5) {
      const severity = score < 0.2 ? "high" : "medium";
      findings.push({
        provider: "socket" as const,
        severity,
        title: `Low ${label} score: ${(score * 100).toFixed(0)}%`,
        description: `Socket.dev rates the ${label} dimension at ${(score * 100).toFixed(0)}% for ${packageName}.`,
        recommendation: `Review the package's ${label} risks before using in production.`,
      });
      recommendations.push(
        `Address ${label} concerns flagged by Socket.dev (score: ${(score * 100).toFixed(0)}%).`,
      );
    }
  }

  // Map alerts if present, including fixable upgrade hints when available
  const alerts = pkgData?.alerts || pkgData?.issues || [];
  if (Array.isArray(alerts)) {
    for (const rawAlert of alerts.slice(0, 20)) {
      const alert = rawAlert as Record<string, unknown>;
      const props =
        typeof alert.props === "object" && alert.props !== null
          ? (alert.props as Record<string, unknown>)
          : undefined;
      const rawSeverity = String(alert.severity || alert.type || "medium").toLowerCase();
      const severity =
        rawSeverity === "critical"
          ? "critical"
          : rawSeverity === "high"
            ? "high"
            : rawSeverity === "medium" || rawSeverity === "mid"
              ? "medium"
              : "low";

      const fixedVersion =
        typeof props?.fixedIn === "string"
          ? props.fixedIn
          : typeof props?.firstPatchedVersionIdentifier === "string"
            ? props.firstPatchedVersionIdentifier
            : undefined;
      const fixableHint = fixedVersion
        ? ` Upgrade to ${fixedVersion} to resolve.`
        : alert.fixable === true || props?.fixable === true
          ? " A patched version is available."
          : "";

      const baseRecommendation =
        typeof alert.suggestion === "string"
          ? alert.suggestion
          : typeof props?.suggestion === "string"
            ? props.suggestion
            : "Review this issue in the Socket.dev dashboard.";

      findings.push({
        provider: "socket" as const,
        severity: severity as SecurityFinding["severity"],
        title: String(alert.type || alert.key || "Socket alert"),
        description: String(alert.description || alert.value || alert.type || "No description"),
        recommendation: `${baseRecommendation}${fixableHint}`,
      });

      if (fixedVersion) {
        recommendations.push(`Upgrade ${packageName} to ${fixedVersion} to fix ${String(alert.type || "vulnerability")}.`);
      }
    }
  }

  const overallScore =
    typeof pkgData?.depscore === "number"
      ? pkgData.depscore
      : typeof pkgData?.score === "number"
        ? pkgData.score
        : undefined;

  return {
    status: findings.some((f) => f.severity === "critical" || f.severity === "high")
      ? "unsafe"
      : findings.length > 0
        ? "warning"
        : "safe",
    findings,
    recommendations,
    metadata: {
      score: overallScore,
      issueCount: findings.length,
      rawSummary:
        overallScore !== undefined
          ? `Socket score: ${(overallScore * 100).toFixed(0)}%`
          : findings.length === 0
            ? "No issues found"
            : `${findings.length} issues found`,
    },
  };
}

// Extract normalized npm package name from a Socket NDJSON record for batch matching.
function extractSocketRecordPackageName(record: Record<string, unknown>): string | null {
  const name = typeof record.name === "string" ? record.name.trim() : "";
  const namespace = typeof record.namespace === "string" ? record.namespace.trim() : "";
  if (name) {
    if (namespace) {
      const prefixed = namespace.startsWith("@") ? namespace : `@${namespace}`;
      return `${prefixed}/${name}`.toLowerCase();
    }
    return name.toLowerCase();
  }
  const purlRaw =
    typeof record.inputPurl === "string"
      ? record.inputPurl
      : typeof record.purl === "string"
        ? record.purl
        : "";
  if (purlRaw.startsWith("pkg:npm/")) {
    const rest = purlRaw.slice("pkg:npm/".length);
    const atIndex = rest.lastIndexOf("@");
    const namePart = atIndex > 0 ? rest.slice(0, atIndex) : rest;
    try {
      return decodeURIComponent(namePart).toLowerCase();
    } catch {
      return namePart.toLowerCase();
    }
  }
  return null;
}

// Query Socket.dev for 1..N npm packages in a single batched POST request.
async function runSocketBatchQuery(
  items: Array<{ key: string; packageName: string; packageVersion?: string }>,
): Promise<Map<string, ProviderResult>> {
  const results = new Map<string, ProviderResult>();
  if (items.length === 0) return results;

  const apiKey = process.env.SOCKET_API_KEY;
  if (!apiKey) {
    const missingKey: ProviderResult = {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: { error: "SOCKET_API_KEY not configured" },
    };
    for (const item of items) results.set(item.key, missingKey);
    return results;
  }

  try {
    const orgSlug = await resolveSocketOrgSlug(apiKey);
    const endpoint = orgSlug
      ? `https://api.socket.dev/v0/orgs/${encodeURIComponent(orgSlug)}/purl?${SOCKET_PURL_QUERY}`
      : `https://api.socket.dev/v0/purl?${SOCKET_PURL_QUERY}`;

    const response = await fetchWithSocketRetry(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/x-ndjson, application/json",
      },
      body: JSON.stringify({
        components: items.map((item) => ({
          purl: buildNpmPurl(item.packageName, item.packageVersion),
        })),
      }),
    });

    if (!response.ok) {
      const errorText = await response.text();
      const errResult: ProviderResult = {
        status: "error",
        findings: [],
        recommendations: [],
        metadata: { error: `Socket API ${response.status}: ${errorText}` },
      };
      for (const item of items) results.set(item.key, errResult);
      return results;
    }

    const records = parseSocketNdjsonResponse(await response.text());
    const byName = new Map<string, Record<string, unknown>>();
    for (const rec of records) {
      const recName = extractSocketRecordPackageName(rec);
      if (recName) {
        byName.set(recName, rec);
      }
    }

    for (const item of items) {
      const lookupName = item.packageName.trim().toLowerCase();
      const matched =
        byName.get(lookupName) ??
        (items.length === 1 && records.length === 1 ? records[0] : undefined);

      if (!matched) {
        results.set(item.key, {
          status: "safe",
          findings: [],
          recommendations: [],
          metadata: {
            issueCount: 0,
            rawSummary: "No Socket alerts returned for this package version.",
          },
        });
      } else {
        results.set(item.key, parseSocketPackageData(matched, item.packageName));
      }
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    const errResult: ProviderResult = {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: { error: `Socket scan failed: ${message}` },
    };
    for (const item of items) results.set(item.key, errResult);
  }

  return results;
}

async function runSocketScan(
  _repoUrl: string,
  packageName: string,
  packageVersion?: string,
): Promise<ProviderResult> {
  const map = await runSocketBatchQuery([
    { key: "single", packageName, packageVersion },
  ]);
  return (
    map.get("single") ?? {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: { error: "No Socket scan result returned" },
    }
  );
}

// ============ SNYK PROVIDER ============

async function runSnykScan(repoUrl: string): Promise<ProviderResult> {
  const token = process.env.SNYK_TOKEN;
  const orgId = process.env.SNYK_ORG_ID;
  if (!token || !orgId) {
    return {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: { error: "SNYK_TOKEN or SNYK_ORG_ID not configured" },
    };
  }

  try {
    // Parse owner/repo from GitHub URL. Snyk imports GitHub targets only, so
    // GitLab repos fail soft here and rely on the Socket and Devin scanners.
    const match = repoUrl.match(
      /github\.com\/([^/]+)\/([^/]+)/,
    );
    if (!match) {
      return {
        status: "error",
        findings: [],
        recommendations: [],
        metadata: { error: "Snyk scanning requires a GitHub repository URL" },
      };
    }
    const [, owner, repo] = match;
    const repoName = repo.replace(/\.git$/, "");

    // Test existing projects for this repo in the org
    const listUrl = `https://api.snyk.io/rest/orgs/${orgId}/projects?version=2024-06-21&target_id=${encodeURIComponent(`${owner}/${repoName}`)}`;
    const listResp = await fetch(listUrl, {
      headers: {
        Authorization: `token ${token}`,
        "Content-Type": "application/vnd.api+json",
      },
    });

    // If we can't list projects, try the v1 test endpoint as fallback
    const testUrl = `https://api.snyk.io/v1/test/npm`;
    const testResp = await fetch(testUrl, {
      method: "POST",
      headers: {
        Authorization: `token ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        encoding: "plain",
        files: {
          target: { contents: JSON.stringify({ name: repoName, version: "0.0.0" }) },
        },
      }),
    });

    const findings: SecurityFinding[] = [];
    const recommendations: string[] = [];
    let vulnCount = 0;
    let criticalCount = 0;
    let highCount = 0;

    if (testResp.ok) {
      const testData = await testResp.json();
      if (testData.issues?.vulnerabilities) {
        for (const vuln of testData.issues.vulnerabilities.slice(0, 30)) {
          const severity = (vuln.severity || "medium").toLowerCase();
          if (severity === "critical") criticalCount++;
          if (severity === "high") highCount++;
          vulnCount++;
          findings.push({
            provider: "snyk" as const,
            severity: (
              ["critical", "high", "medium", "low"].includes(severity)
                ? severity
                : "medium"
            ) as SecurityFinding["severity"],
            title: vuln.title || vuln.id || "Snyk vulnerability",
            description:
              vuln.description ||
              `${vuln.packageName}@${vuln.version}: ${vuln.title || "vulnerability found"}`,
            recommendation:
              vuln.fixedIn?.length > 0
                ? `Upgrade ${vuln.packageName} to ${vuln.fixedIn[0]}`
                : "Review this vulnerability in the Snyk dashboard.",
          });
        }
      }
    } else if (listResp.ok) {
      const listData = await listResp.json();
      if (listData.data?.length > 0) {
        recommendations.push(
          "Snyk project exists for this repo. Check the Snyk dashboard for detailed results.",
        );
      }
    }

    if (vulnCount > 0) {
      recommendations.push(
        `Snyk found ${vulnCount} vulnerabilities (${criticalCount} critical, ${highCount} high). Review and patch affected dependencies.`,
      );
    }

    return {
      status:
        criticalCount > 0 || highCount > 0
          ? "unsafe"
          : vulnCount > 0
            ? "warning"
            : "safe",
      findings,
      recommendations,
      metadata: {
        vulnerabilityCount: vulnCount,
        criticalCount,
        highCount,
        rawSummary:
          vulnCount > 0
            ? `${vulnCount} vulnerabilities found (${criticalCount} critical, ${highCount} high)`
            : "No known vulnerabilities",
      },
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: { error: `Snyk scan failed: ${message}` },
    };
  }
}

// ============ DEVIN AI PROVIDER ============

async function runDevinScan(
  repoUrl: string,
  packageName: string,
): Promise<ProviderResult> {
  const apiKey = process.env.DEVIN_API_KEY;
  const orgId = process.env.DEVIN_ORG_ID;
  if (!apiKey || !orgId) {
    return {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: { error: "DEVIN_API_KEY or DEVIN_ORG_ID not configured" },
    };
  }

  if (apiKey.startsWith("apk_")) {
    return {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: {
        error:
          "Legacy Devin API key detected. Use a Devin v3 service user key for DEVIN_API_KEY.",
      },
    };
  }

  try {
    // Parse owner/repo for the repos parameter. Devin's repos option targets
    // GitHub; GitLab repos still get analyzed from the URL in the prompt.
    const match = repoUrl.match(/github\.com\/([^/]+\/[^/]+)/);
    const repoSlug = match ? match[1].replace(/\.git$/, "") : null;

    // Structured output schema for normalized findings
    const structuredSchema = {
      type: "object",
      properties: {
        status: {
          type: "string",
          enum: ["safe", "unsafe", "warning"],
        },
        summary: { type: "string" },
        findings: {
          type: "array",
          items: {
            type: "object",
            properties: {
              severity: {
                type: "string",
                enum: ["critical", "high", "medium", "low", "info"],
              },
              title: { type: "string" },
              description: { type: "string" },
              recommendation: { type: "string" },
            },
            required: ["severity", "title", "description", "recommendation"],
          },
        },
        recommendations: {
          type: "array",
          items: { type: "string" },
        },
      },
      required: ["status", "summary", "findings", "recommendations"],
    };

    // Create Devin session with security analysis prompt
    const createResp = await fetch(
      `https://api.devin.ai/v3/organizations/${orgId}/sessions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          prompt: `Perform a security analysis of the npm package "${packageName}" at ${repoUrl}. Analyze the repository for:
1. Known vulnerabilities in dependencies
2. Supply chain risks (malicious or suspicious code patterns)
3. Security best practices (input validation, secrets exposure, unsafe eval usage)
4. License compliance issues
5. Dependency freshness and maintenance status

Return your analysis as structured output following the provided schema. Be specific about each finding with actionable recommendations. If the repository looks safe, say so clearly.`,
          ...(repoSlug ? { repos: [repoSlug] } : {}),
          structured_output_schema: structuredSchema,
          max_acu_limit: 5,
          title: `Security scan: ${packageName}`,
          tags: ["security-scan", "automated"],
        }),
      },
    );

    if (!createResp.ok) {
      const errorText = await createResp.text();
      return {
        status: "error",
        findings: [],
        recommendations: [],
        metadata: { error: `Devin session creation failed: ${createResp.status} ${errorText}` },
      };
    }

    const session = await createResp.json();
    const sessionId = session.session_id;
    const sessionUrl = session.url;

    // Poll for session completion (max 5 minutes, 15s intervals)
    const maxWait = 5 * 60 * 1000;
    const pollInterval = 15_000;
    const start = Date.now();

    while (Date.now() - start < maxWait) {
      await new Promise((r) => setTimeout(r, pollInterval));

      const statusResp = await fetch(
        `https://api.devin.ai/v3/organizations/${orgId}/sessions/${sessionId}`,
        {
          headers: { Authorization: `Bearer ${apiKey}` },
        },
      );

      if (!statusResp.ok) continue;

      const statusData = await statusResp.json();

      if (
        statusData.status === "running" &&
        statusData.status_detail === "finished"
      ) {
        // Session completed, extract structured output
        const output = statusData.structured_output;
        if (output) {
          const findings: SecurityFinding[] = (output.findings || []).map(
            (f: { severity: string; title: string; description: string; recommendation: string }) => ({
              provider: "devin" as const,
              severity: (
                ["critical", "high", "medium", "low", "info"].includes(
                  f.severity,
                )
                  ? f.severity
                  : "info"
              ) as SecurityFinding["severity"],
              title: f.title,
              description: f.description,
              recommendation: f.recommendation,
            }),
          );

          return {
            status: output.status || "safe",
            findings,
            recommendations: output.recommendations || [],
            metadata: {
              sessionId,
              sessionUrl,
              findingCount: findings.length,
              rawSummary: output.summary || "Analysis complete",
            },
          };
        }
        break;
      }

      if (
        statusData.status === "exit" ||
        statusData.status === "error" ||
        statusData.status === "suspended"
      ) {
        return {
          status: "error",
          findings: [],
          recommendations: [],
          metadata: {
            sessionId,
            sessionUrl,
            error: `Devin session ended with status: ${statusData.status} (${statusData.status_detail || "unknown"})`,
          },
        };
      }
    }

    return {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: {
        sessionId,
        sessionUrl,
        error: "Devin session timed out after 5 minutes",
      },
    };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: "error",
      findings: [],
      recommendations: [],
      metadata: { error: `Devin scan failed: ${message}` },
    };
  }
}

// ============ ORCHESTRATOR ============

// Merge provider results into a combined report
function mergeResults(
  results: Array<{ provider: string; result: ProviderResult }>,
) {
  const allFindings: SecurityFinding[] = [];
  const allRecommendations: string[] = [];
  let hasError = true;
  let hasCriticalOrHigh = false;
  let hasMedium = false;

  for (const { result } of results) {
    if (result.status !== "error") hasError = false;
    allFindings.push(...result.findings);
    allRecommendations.push(...result.recommendations);
    for (const f of result.findings) {
      if (f.severity === "critical" || f.severity === "high")
        hasCriticalOrHigh = true;
      if (f.severity === "medium") hasMedium = true;
    }
  }

  // Determine overall status
  let status: "safe" | "unsafe" | "warning" | "error";
  if (hasError && allFindings.length === 0 && results.every((r) => r.result.status === "error")) {
    status = "error";
  } else if (hasCriticalOrHigh) {
    status = "unsafe";
  } else if (hasMedium) {
    status = "warning";
  } else {
    status = "safe";
  }

  // Deduplicate recommendations
  const uniqueRecs = [...new Set(allRecommendations)];

  // Build summary
  const providerNames = results
    .filter((r) => r.result.status !== "error")
    .map((r) => r.provider);
  const errorNames = results
    .filter((r) => r.result.status === "error")
    .map((r) => r.provider);

  let summary = "";
  if (status === "safe") {
    summary = `No security issues found across ${providerNames.length} provider${providerNames.length !== 1 ? "s" : ""}.`;
  } else if (status === "unsafe") {
    summary = `${allFindings.filter((f) => f.severity === "critical" || f.severity === "high").length} critical/high severity issues found.`;
  } else if (status === "warning") {
    summary = `${allFindings.length} issue${allFindings.length !== 1 ? "s" : ""} found (no critical/high severity).`;
  } else {
    summary = "All security providers encountered errors.";
  }
  if (errorNames.length > 0 && status !== "error") {
    summary += ` (${errorNames.join(", ")} errored)`;
  }

  return { status, summary, findings: allFindings, recommendations: uniqueRecs };
}

// Build the list of enabled provider tasks for the given package + settings.
function buildProviderTasks(
  pkg: { repositoryUrl?: string | null; name: string; version: string },
  settings: { enableSocketScan?: boolean; enableSnykScan?: boolean },
): Array<{ provider: string; run: () => Promise<ProviderResult> }> {
  const tasks: Array<{
    provider: string;
    run: () => Promise<ProviderResult>;
  }> = [];

  if (settings.enableSocketScan) {
    tasks.push({
      provider: "socket",
      run: () => runSocketScan(pkg.repositoryUrl!, pkg.name, pkg.version),
    });
  }
  if (settings.enableSnykScan) {
    tasks.push({
      provider: "snyk",
      run: () => runSnykScan(pkg.repositoryUrl!),
    });
  }

  return tasks;
}

// Run all provider tasks in parallel and return only the fulfilled results.
async function runProviderTasks(
  tasks: Array<{ provider: string; run: () => Promise<ProviderResult> }>,
): Promise<Array<{ provider: string; result: ProviderResult }>> {
  const settled = await Promise.allSettled(
    tasks.map(async (t) => ({
      provider: t.provider,
      result: await t.run(),
    })),
  );

  const providerResults: Array<{ provider: string; result: ProviderResult }> = [];
  for (const entry of settled) {
    if (entry.status === "fulfilled") {
      providerResults.push(entry.value);
    }
  }
  return providerResults;
}

// Shape provider-specific metadata for persistence on the scan run.
function buildProviderResultsForStorage(
  providerResults: Array<{ provider: string; result: ProviderResult }>,
) {
  const socketResult = providerResults.find((r) => r.provider === "socket");
  const snykResult = providerResults.find((r) => r.provider === "snyk");

  return {
    socketResult,
    snykResult,
    providerResults: {
      socket: socketResult
        ? {
            status: socketResult.result.status,
            score: socketResult.result.metadata.score as number | undefined,
            issueCount: socketResult.result.metadata.issueCount as
              | number
              | undefined,
            rawSummary: getProviderRawSummary(socketResult.result.metadata),
          }
        : undefined,
      snyk: snykResult
        ? {
            status: snykResult.result.status,
            vulnerabilityCount: snykResult.result.metadata
              .vulnerabilityCount as number | undefined,
            criticalCount: snykResult.result.metadata.criticalCount as
              | number
              | undefined,
            highCount: snykResult.result.metadata.highCount as
              | number
              | undefined,
            rawSummary: getProviderRawSummary(snykResult.result.metadata),
          }
        : undefined,
    },
  };
}

// Persist a terminal error state for a scan. Keeps error payloads consistent
// between the "no repo", "no providers", and catch-all failure paths.
async function saveScanError(
  ctx: any,
  params: {
    packageId: Id<"packages">;
    summary: string;
    error: string;
    createdAt: number;
    batchId?: Id<"securityScanBatches">;
  },
) {
  await ctx.runMutation(internal.packages._saveSecurityScanResultAndRun, {
    packageId: params.packageId,
    status: "error",
    summary: params.summary,
    findings: [],
    recommendations: [],
    providerResults: {},
    error: params.error,
    createdAt: params.createdAt,
    triggeredBy: params.batchId ? "batch" : "admin",
    batchId: params.batchId,
  });
}

// Run provider scans and persist the merged result for this run.
async function executeScanAndSaveResult(
  ctx: any,
  args: {
    packageId: Id<"packages">;
    pkg: any;
    settings: any;
    scanCreatedAt: number;
    batchId?: Id<"securityScanBatches">;
  },
): Promise<boolean> {
  const tasks = buildProviderTasks(args.pkg, args.settings);
  if (tasks.length === 0) {
    await saveScanError(ctx, {
      packageId: args.packageId,
      summary: "No security scan providers are enabled.",
      error: "No providers enabled",
      createdAt: args.scanCreatedAt,
      batchId: args.batchId,
    });
    return false;
  }

  const providerResults = await runProviderTasks(tasks);
  const merged = mergeResults(providerResults);
  const { socketResult, snykResult, providerResults: storedProviderResults } =
    buildProviderResultsForStorage(providerResults);

  await ctx.runMutation(internal.packages._saveSecurityScanResultAndRun, {
    packageId: args.packageId,
    status: merged.status,
    summary: merged.summary,
    findings: merged.findings,
    recommendations: merged.recommendations,
    providerResults: storedProviderResults,
    error: merged.status === "error" ? merged.summary : undefined,
    createdAt: args.scanCreatedAt,
    triggeredBy: args.batchId ? "batch" : "admin",
    socketScanStatus: socketResult?.result.status,
    snykScanStatus: snykResult?.result.status,
    batchId: args.batchId,
  });
  return true;
}

// Internal action: run security scan across enabled providers
export const _runSecurityScan = internalAction({
  args: {
    packageId: v.id("packages"),
    batchId: v.optional(v.id("securityScanBatches")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const scanCreatedAt = Date.now();

    await ctx.runMutation(internal.packages._updateSecurityScanStatus, {
      packageId: args.packageId,
      status: "scanning",
    });

    try {
      const [pkg, settings] = await Promise.all([
        ctx.runQuery(internal.packages._getPackage, {
          packageId: args.packageId,
        }),
        ctx.runQuery(internal.packages._getAdminSettings),
      ]);

      if (!pkg || !pkg.repositoryUrl) {
        await saveScanError(ctx, {
          packageId: args.packageId,
          summary: "No repository URL available for scanning.",
          error: "No repository URL",
          createdAt: scanCreatedAt,
          batchId: args.batchId,
        });
        return null;
      }

      await executeScanAndSaveResult(ctx, {
        packageId: args.packageId,
        pkg,
        settings,
        scanCreatedAt,
        batchId: args.batchId,
      });
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      await saveScanError(ctx, {
        packageId: args.packageId,
        summary: `Security scan failed: ${message}`,
        error: message,
        createdAt: scanCreatedAt,
        batchId: args.batchId,
      });
    }

    return null;
  },
});

// Public action: admin-only entry point for manual scans. Each scan spends
// Socket.dev and Snyk quota and posts to the team Slack channel.
export const runSecurityScan = action({
  args: {
    packageId: v.id("packages"),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdminIdentity(ctx);

    const pkg = await ctx.runQuery(internal.packages._getPackage, {
      packageId: args.packageId,
    });
    if (!pkg || !pkg.repositoryUrl) {
      return null;
    }
    if (pkg.securityScanStatus === "scanning") {
      return null;
    }

    await ctx.runMutation(internal.packages._updateSecurityScanStatus, {
      packageId: args.packageId,
      status: "scanning",
    });

    await ctx.scheduler.runAfter(0, internal.securityScan._runSecurityScan, {
      packageId: args.packageId,
    });
    return null;
  },
});

// Internal action: run a batched Socket.dev scan for a chunk of packages in one
// org-scoped POST /v0/orgs/{org_slug}/purl call (paired with Snyk if enabled).
export const _runSocketBatchScan = internalAction({
  args: {
    packageIds: v.array(v.id("packages")),
    batchId: v.optional(v.id("securityScanBatches")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    if (args.packageIds.length === 0) return null;
    const scanCreatedAt = Date.now();

    const [pkgMap, settings] = await Promise.all([
      ctx.runQuery(internal.packages._getPackagesByIds, {
        packageIds: args.packageIds,
      }),
      ctx.runQuery(internal.packages._getAdminSettings),
    ]);

    const enableSocket = Boolean(settings.enableSocketScan);
    const enableSnyk = Boolean(settings.enableSnykScan);

    // Filter packages that have a repo URL; save errors immediately for any missing ones
    const validPackages: Array<{
      _id: Id<"packages">;
      name: string;
      version?: string;
      repositoryUrl: string;
    }> = [];

    for (const packageId of args.packageIds) {
      const pkg = pkgMap[packageId];
      if (!pkg || !pkg.repositoryUrl) {
        await saveScanError(ctx, {
          packageId,
          summary: "No repository URL available for scanning.",
          error: "No repository URL",
          createdAt: scanCreatedAt,
          batchId: args.batchId,
        });
        continue;
      }
      if (!enableSocket && !enableSnyk) {
        await saveScanError(ctx, {
          packageId,
          summary: "No security scan providers are enabled.",
          error: "No providers enabled",
          createdAt: scanCreatedAt,
          batchId: args.batchId,
        });
        continue;
      }
      validPackages.push({
        _id: pkg._id,
        name: pkg.name,
        version: pkg.version,
        repositoryUrl: pkg.repositoryUrl,
      });
    }

    if (validPackages.length === 0) return null;

    // One batched Socket.dev POST covers the entire chunk (100 quota units total)
    const socketResults = enableSocket
      ? await runSocketBatchQuery(
          validPackages.map((pkg) => ({
            key: String(pkg._id),
            packageName: pkg.name,
            packageVersion: pkg.version,
          })),
        )
      : new Map<string, ProviderResult>();

    for (const pkg of validPackages) {
      try {
        const providerResults: Array<{ provider: string; result: ProviderResult }> =
          [];
        if (enableSocket) {
          const socketRes = socketResults.get(String(pkg._id));
          if (socketRes) {
            providerResults.push({ provider: "socket", result: socketRes });
          }
        }
        if (enableSnyk) {
          const snykRes = await runSnykScan(pkg.repositoryUrl);
          providerResults.push({ provider: "snyk", result: snykRes });
        }

        const merged = mergeResults(providerResults);
        const {
          socketResult,
          snykResult,
          providerResults: storedProviderResults,
        } = buildProviderResultsForStorage(providerResults);

        await ctx.runMutation(internal.packages._saveSecurityScanResultAndRun, {
          packageId: pkg._id,
          status: merged.status,
          summary: merged.summary,
          findings: merged.findings,
          recommendations: merged.recommendations,
          providerResults: storedProviderResults,
          error: merged.status === "error" ? merged.summary : undefined,
          createdAt: scanCreatedAt,
          triggeredBy: args.batchId ? "batch" : "admin",
          socketScanStatus: socketResult?.result.status,
          snykScanStatus: snykResult?.result.status,
          batchId: args.batchId,
        });
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        await saveScanError(ctx, {
          packageId: pkg._id,
          summary: `Security scan failed: ${message}`,
          error: message,
          createdAt: scanCreatedAt,
          batchId: args.batchId,
        });
      }
    }

    return null;
  },
});

// Public admin-only action: inspect live Socket.dev API quota (0 quota units).
export const getSocketQuota = action({
  args: {},
  returns: v.object({
    configured: v.boolean(),
    quota: v.optional(v.number()),
    orgSlug: v.optional(v.string()),
    error: v.optional(v.string()),
  }),
  handler: async (ctx) => {
    await requireAdminIdentity(ctx);
    const apiKey = process.env.SOCKET_API_KEY;
    const envOrgSlug = process.env.SOCKET_ORG_SLUG?.trim() || undefined;
    if (!apiKey) {
      return {
        configured: false,
        orgSlug: envOrgSlug,
        error: "SOCKET_API_KEY is not configured in Convex environment variables.",
      };
    }

    try {
      const response = await fetchWithSocketRetry(
        "https://api.socket.dev/v0/quota",
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
          },
        },
        1,
      );
      if (!response.ok) {
        const text = await response.text();
        return {
          configured: true,
          orgSlug: envOrgSlug,
          error: `Socket API ${response.status}: ${text.slice(0, 200)}`,
        };
      }
      const data = (await response.json()) as { quota?: number };
      return {
        configured: true,
        quota: typeof data.quota === "number" ? data.quota : undefined,
        orgSlug: envOrgSlug,
      };
    } catch (error: unknown) {
      return {
        configured: true,
        orgSlug: envOrgSlug,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  },
});
