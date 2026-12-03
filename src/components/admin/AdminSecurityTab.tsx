// Admin Security tab: scan provider toggles, Daily/custom-day scheduling,
// batch-aware Slack reporting, backlog runner, GitHub issue flagging with
// pre-filled draft notes, and reversible per-component security quarantine.
import { useEffect, useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import {
  ArrowClockwise,
  ArrowSquareOut,
  CheckCircle,
  Eye,
  EyeSlash,
  GithubLogo,
  MagnifyingGlass,
  PaperPlaneTilt,
  ShieldCheck,
  ShieldWarning,
  SlackLogo,
  Warning,
  X,
} from "@phosphor-icons/react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  buildSecurityFlagDraft,
  buildSocketNpmUrl,
  DEFAULT_SECURITY_HIDDEN_MESSAGE,
} from "../../../shared/securityMessages";
import { errorMessage, formatRelativeTime, useDebouncedValue, useNow } from "./adminTableParts";

type SecurityFilter = "flagged" | "hidden" | "error" | "unscanned" | "safe" | "all";

const PRESET_SCHEDULE_DAYS = [0, 1, 3, 5, 7] as const;

const STATUS_BADGE: Record<string, string> = {
  unsafe: "bg-red-100 text-red-700 border-red-200",
  warning: "bg-amber-100 text-amber-800 border-amber-200",
  safe: "bg-green-100 text-green-700 border-green-200",
  error: "bg-red-50 text-red-600 border-red-200",
  scanning: "bg-blue-100 text-blue-700 border-blue-200",
  not_scanned: "bg-gray-100 text-gray-600 border-gray-200",
};

type FlagModalTarget = {
  packageId: Id<"packages">;
  displayName: string;
  packageName: string;
  hasGithubRepo: boolean;
  scanSummary?: string;
  alreadyHidden: boolean;
};

type EditHideModalTarget = {
  packageId: Id<"packages">;
  displayName: string;
  issueUrl: string;
  message: string;
};

type ApproveModalTarget = {
  packageId: Id<"packages">;
  displayName: string;
  packageName: string;
  version: string;
  scanSummary?: string;
};

export default function AdminSecurityTab() {
  const settings = useQuery(api.packages.getAdminSettings);
  const backlogStats = useQuery(api.packages.getSecurityScanBacklogStats);
  const recentBatches = useQuery(api.securityAdmin.getRecentSecurityScanBatches);
  const skipOwners = useQuery(api.securityAdmin.listSecurityScanSkipOwners);

  const [filter, setFilter] = useState<SecurityFilter>("flagged");
  const [searchInput, setSearchInput] = useState("");
  const debouncedSearch = useDebouncedValue(searchInput, 250);

  const packages = useQuery(api.securityAdmin.listPackagesForSecurityTab, {
    filter,
    search: debouncedSearch || undefined,
  });

  const updateSetting = useMutation(api.packages.updateAdminSetting);
  const updateNumericSetting = useMutation(api.packages.updateAdminSettingNumeric);
  const runBacklog = useMutation(api.packages.runSecurityScanBacklog);
  const runSingleScan = useAction(api.securityScan.runSecurityScan);
  const fetchSocketQuota = useAction(api.securityScan.getSocketQuota);
  const setSecurityHidden = useMutation(api.securityAdmin.setSecurityHidden);
  const setSecurityApproval = useMutation(api.securityAdmin.setSecurityApproval);
  const sendSecurityFlagMessage = useMutation(api.securityAdmin.sendSecurityFlagMessage);
  const addSkipOwner = useMutation(api.securityAdmin.addSecurityScanSkipOwner);
  const removeSkipOwner = useMutation(api.securityAdmin.removeSecurityScanSkipOwner);

  const [backlogBatchSize, setBacklogBatchSize] = useState(250);
  const [isQueueing, setIsQueueing] = useState(false);
  const [customMode, setCustomMode] = useState(false);
  const [customDaysInput, setCustomDaysInput] = useState("14");
  const [savingCustomDays, setSavingCustomDays] = useState(false);
  const [skipOwnerInput, setSkipOwnerInput] = useState("");
  const [addingSkipOwner, setAddingSkipOwner] = useState(false);
  const [removingSkipOwnerId, setRemovingSkipOwnerId] = useState<string | null>(null);
  const [checkingQuota, setCheckingQuota] = useState(false);
  const [socketQuota, setSocketQuota] = useState<{
    configured: boolean;
    quota?: number;
    orgSlug?: string;
    error?: string;
  } | null>(null);
  const [togglingHideId, setTogglingHideId] = useState<string | null>(null);
  const [scanningId, setScanningId] = useState<string | null>(null);

  // Notify author modal state
  const [flagTarget, setFlagTarget] = useState<FlagModalTarget | null>(null);
  const [draftContent, setDraftContent] = useState("");
  const [alsoGithub, setAlsoGithub] = useState(true);
  const [alsoHide, setAlsoHide] = useState(true);
  const [sendingFlag, setSendingFlag] = useState(false);

  // Edit hidden notice / issue URL modal state
  const [editHideTarget, setEditHideTarget] = useState<EditHideModalTarget | null>(null);
  const [savingHideNotice, setSavingHideNotice] = useState(false);

  // Mark OK (version-scoped security override) modal state
  const [approveTarget, setApproveTarget] = useState<ApproveModalTarget | null>(null);
  const [approveNote, setApproveNote] = useState("");
  const [approveAlsoSlack, setApproveAlsoSlack] = useState(true);
  const [savingApproval, setSavingApproval] = useState(false);
  const [revokingApprovalId, setRevokingApprovalId] = useState<string | null>(null);

  const now = useNow(30_000);

  // Keep custom days input synced with persisted value when it is not a preset
  const currentScheduleDays = settings?.securityScanScheduleDays ?? 0;
  const isCustomValue = !PRESET_SCHEDULE_DAYS.includes(
    currentScheduleDays as (typeof PRESET_SCHEDULE_DAYS)[number]
  );
  useEffect(() => {
    if (isCustomValue) {
      setCustomMode(true);
      setCustomDaysInput(String(currentScheduleDays));
    }
  }, [isCustomValue, currentScheduleDays]);

  if (!settings) {
    return (
      <div className="bg-white rounded-lg border border-border p-8 text-center text-sm text-text-secondary">
        Loading security scan settings...
      </div>
    );
  }

  const anyProviderEnabled = settings.enableSocketScan;

  const handleToggle = async (
    key:
      | "enableSocketScan"
      | "autoSecurityScan"
      | "securityScanSlackEnabled"
      | "securityScanSlackIssuesOnly"
      | "securityScanSkipConvexTeam"
      | "securityScanSpreadOverHour"
      | "securityAutoRespondEnabled"
      | "securityAutoRespondIncludeWarning"
      | "securityAutoHideEnabled"
      | "securityAutoGithubIssueEnabled",
    currentValue: boolean
  ) => {
    try {
      await updateSetting({ key, value: !currentValue });
      toast.success("Setting updated");
    } catch (err) {
      toast.error(errorMessage(err, "Failed to update setting"));
    }
  };

  const handleUpdatePacingNumeric = async (
    key: "securityScanSpreadMinutes" | "securityScanMaxPerRun",
    value: number,
    successMessage: string
  ) => {
    try {
      await updateNumericSetting({ key, value });
      toast.success(successMessage);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to update pacing setting"));
    }
  };

  const handleCheckSocketQuota = async () => {
    setCheckingQuota(true);
    try {
      const res = await fetchSocketQuota({});
      setSocketQuota(res);
      if (res.error) {
        toast.error(res.error);
      } else if (typeof res.quota === "number") {
        toast.success(`Socket quota remaining: ${res.quota.toLocaleString()} units`);
      }
    } catch (err) {
      toast.error(errorMessage(err, "Failed to check Socket quota"));
    } finally {
      setCheckingQuota(false);
    }
  };

  const handleAddSkipOwner = async () => {
    const raw = skipOwnerInput.trim();
    if (!raw) return;
    setAddingSkipOwner(true);
    try {
      const res = await addSkipOwner({ owner: raw });
      setSkipOwnerInput("");
      toast.success(
        res.alreadyExists
          ? `@${res.owner} is already in the skip list`
          : `Skipping automated scans for github.com/${res.owner}`
      );
    } catch (err) {
      toast.error(errorMessage(err, "Failed to add GitHub owner"));
    } finally {
      setAddingSkipOwner(false);
    }
  };

  const handleRemoveSkipOwner = async (id: Id<"securityScanSkipOwners">, owner: string) => {
    setRemovingSkipOwnerId(id);
    try {
      await removeSkipOwner({ id });
      toast.success(`Removed @${owner} from skip list`);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to remove GitHub owner"));
    } finally {
      setRemovingSkipOwnerId(null);
    }
  };

  const handleScheduleSelect = async (raw: string) => {
    if (raw === "custom") {
      setCustomMode(true);
      if (!customDaysInput || Number(customDaysInput) < 1) {
        setCustomDaysInput(String(currentScheduleDays > 0 ? currentScheduleDays : 14));
      }
      return;
    }
    setCustomMode(false);
    const days = Number(raw);
    try {
      await updateNumericSetting({
        key: "securityScanScheduleDays",
        value: days,
      });
      toast.success(
        days === 0
          ? "Schedule set to Manual only"
          : days === 1
            ? "Schedule set to Daily"
            : `Schedule set to every ${days} days`
      );
    } catch (err) {
      toast.error(errorMessage(err, "Failed to update schedule"));
    }
  };

  const handleSaveCustomDays = async () => {
    const parsed = Number(customDaysInput);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 365) {
      toast.error("Enter a whole number of days between 1 and 365");
      return;
    }
    setSavingCustomDays(true);
    try {
      await updateNumericSetting({
        key: "securityScanScheduleDays",
        value: parsed,
      });
      toast.success(
        parsed === 1 ? "Schedule set to Daily" : `Custom schedule saved: every ${parsed} days`
      );
    } catch (err) {
      toast.error(errorMessage(err, "Failed to save custom schedule"));
    } finally {
      setSavingCustomDays(false);
    }
  };

  const handleToggleHidden = async (pkg: {
    _id: Id<"packages">;
    name: string;
    componentName?: string;
    securityHidden: boolean;
    securityHiddenIssueUrl?: string;
    latestGithubIssueUrl?: string;
  }) => {
    setTogglingHideId(pkg._id);
    const nextHidden = !pkg.securityHidden;
    try {
      await setSecurityHidden({
        packageId: pkg._id,
        hidden: nextHidden,
        issueUrl: pkg.securityHiddenIssueUrl ?? pkg.latestGithubIssueUrl,
      });
      const label = pkg.componentName ?? pkg.name;
      toast.success(
        nextHidden
          ? `${label} page hidden (URL preserved with notice)`
          : `${label} restored to normal`
      );
    } catch (err) {
      toast.error(errorMessage(err, "Failed to update quarantine state"));
    } finally {
      setTogglingHideId(null);
    }
  };

  const openFlagModal = (pkg: {
    _id: Id<"packages">;
    name: string;
    componentName?: string;
    slug?: string;
    hasGithubRepo: boolean;
    securityScanSummary?: string;
    securityHidden: boolean;
  }) => {
    const displayName = pkg.componentName ?? pkg.name;
    setFlagTarget({
      packageId: pkg._id,
      displayName,
      packageName: pkg.name,
      hasGithubRepo: pkg.hasGithubRepo,
      scanSummary: pkg.securityScanSummary,
      alreadyHidden: pkg.securityHidden,
    });
    setDraftContent(
      buildSecurityFlagDraft({
        displayName,
        packageName: pkg.name,
        slug: pkg.slug,
        scanSummary: pkg.securityScanSummary,
      })
    );
    setAlsoGithub(pkg.hasGithubRepo);
    setAlsoHide(!pkg.securityHidden);
  };

  const handleSendFlag = async () => {
    if (!flagTarget) return;
    if (!draftContent.trim()) {
      toast.error("Message cannot be empty");
      return;
    }
    setSendingFlag(true);
    try {
      await sendSecurityFlagMessage({
        packageId: flagTarget.packageId,
        content: draftContent.trim(),
        alsoCreateGithubIssue: flagTarget.hasGithubRepo && alsoGithub,
        alsoHideComponent: !flagTarget.alreadyHidden && alsoHide,
      });
      toast.success(
        flagTarget.hasGithubRepo && alsoGithub
          ? "Note sent to thread, GitHub issue queued, and Slack notified"
          : "Note sent to thread and Slack notified"
      );
      setFlagTarget(null);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to send security note"));
    } finally {
      setSendingFlag(false);
    }
  };

  const handleSaveHideNotice = async () => {
    if (!editHideTarget) return;
    setSavingHideNotice(true);
    try {
      await setSecurityHidden({
        packageId: editHideTarget.packageId,
        hidden: true,
        issueUrl: editHideTarget.issueUrl.trim() || undefined,
        message: editHideTarget.message.trim() || undefined,
      });
      toast.success("Hidden page notice updated");
      setEditHideTarget(null);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to update notice"));
    } finally {
      setSavingHideNotice(false);
    }
  };

  const handleRescan = async (packageId: Id<"packages">, label: string) => {
    setScanningId(packageId);
    try {
      await runSingleScan({ packageId });
      toast.success(`Security scan queued for ${label}`);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to queue security scan"));
    } finally {
      setScanningId(null);
    }
  };

  const openApproveModal = (pkg: {
    _id: Id<"packages">;
    name: string;
    version: string;
    componentName?: string;
    securityScanSummary?: string;
  }) => {
    setApproveTarget({
      packageId: pkg._id,
      displayName: pkg.componentName ?? pkg.name,
      packageName: pkg.name,
      version: pkg.version,
      scanSummary: pkg.securityScanSummary,
    });
    setApproveNote("");
    setApproveAlsoSlack(true);
  };

  const handleConfirmApprove = async () => {
    if (!approveTarget) return;
    setSavingApproval(true);
    try {
      await setSecurityApproval({
        packageId: approveTarget.packageId,
        approved: true,
        note: approveNote.trim() || undefined,
        alsoNotifySlack: approveAlsoSlack,
      });
      toast.success(
        `Marked ${approveTarget.displayName} v${approveTarget.version} as reviewed OK${
          approveAlsoSlack ? " and posted to Slack" : ""
        }`
      );
      setApproveTarget(null);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to save security review override"));
    } finally {
      setSavingApproval(false);
    }
  };

  const handleRevokeApproval = async (
    packageId: Id<"packages">,
    displayName: string
  ) => {
    setRevokingApprovalId(packageId);
    try {
      await setSecurityApproval({
        packageId,
        approved: false,
      });
      toast.success(`Revoked review override for ${displayName}`);
    } catch (err) {
      toast.error(errorMessage(err, "Failed to revoke security review override"));
    } finally {
      setRevokingApprovalId(null);
    }
  };

  const latestBatch = recentBatches?.[0];
  const selectValue = customMode || isCustomValue ? "custom" : String(currentScheduleDays);

  const slackPreviewText = !settings.securityScanSlackEnabled
    ? "Slack notifications are turned off for security scans."
    : settings.securityScanSlackIssuesOnly
      ? "Scheduled security scan completed: scanned 48 components and found 2 with security issues (1 unsafe, 1 warning, 46 safe).\n- Component Name (unsafe): summary...\n(Clean runs with 0 issues stay quiet in Slack.)"
      : "Scheduled security scan completed: scanned 48 components. No security issues found (48 safe).\n(Posts on every completed batch, including clean runs.)";

  const filterPills: Array<{
    value: SecurityFilter;
    label: string;
    count?: number;
  }> = [
    { value: "flagged", label: "Flagged", count: backlogStats?.flagged },
    { value: "hidden", label: "Hidden", count: backlogStats?.hidden },
    { value: "error", label: "Errors", count: backlogStats?.errorCount },
    { value: "unscanned", label: "Unscanned", count: backlogStats?.unscanned },
    { value: "safe", label: "Safe", count: backlogStats?.safe },
    { value: "all", label: "All", count: backlogStats?.total },
  ];

  return (
    <div className="space-y-6">
      {/* KPI summary row */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-lg border border-border p-3.5">
          <p className="text-xs text-text-secondary">With repo</p>
          <p className="text-2xl font-medium text-text-primary mt-1 tabular-nums">
            {backlogStats?.total ?? "—"}
          </p>
        </div>
        <div className="bg-white rounded-lg border border-border p-3.5">
          <p className="text-xs text-text-secondary">Flagged</p>
          <p
            className={`text-2xl font-medium mt-1 tabular-nums ${
              (backlogStats?.flagged ?? 0) > 0 ? "text-red-600" : "text-text-primary"
            }`}>
            {backlogStats?.flagged ?? "—"}
          </p>
        </div>
        <div className="bg-white rounded-lg border border-border p-3.5">
          <p className="text-xs text-text-secondary">Security hidden</p>
          <p className="text-2xl font-medium text-text-primary mt-1 tabular-nums">
            {backlogStats?.hidden ?? "—"}
          </p>
        </div>
        <div className="bg-white rounded-lg border border-border p-3.5">
          <p className="text-xs text-text-secondary">Safe</p>
          <p className="text-2xl font-medium text-green-700 mt-1 tabular-nums">
            {backlogStats?.safe ?? "—"}
          </p>
        </div>
        <div className="bg-white rounded-lg border border-border p-3.5">
          <p className="text-xs text-text-secondary">Unscanned</p>
          <p className="text-2xl font-medium text-text-primary mt-1 tabular-nums">
            {backlogStats?.unscanned ?? "—"}
          </p>
        </div>
        <div className="bg-white rounded-lg border border-border p-3.5">
          <p className="text-xs text-text-secondary">Errors</p>
          <p
            className={`text-2xl font-medium mt-1 tabular-nums ${
              (backlogStats?.errorCount ?? 0) > 0 ? "text-amber-700" : "text-text-primary"
            }`}>
            {backlogStats?.errorCount ?? "—"}
          </p>
        </div>
      </div>

      {/* Configuration row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Providers & Scan Schedule */}
        <section className="bg-white rounded-lg border border-border p-5 space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck size={16} weight="bold" className="text-green-600" />
              <h2 className="text-sm font-medium text-text-primary">Providers and scan schedule</h2>
            </div>
            <p className="text-xs text-text-secondary mt-1">
              Choose which security scan providers to run and how often to re-scan components with
              repository URLs.
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-text-primary">Socket.dev</p>
                <p className="text-xs text-text-secondary">
                  Supply chain scanning. Requires SOCKET_API_KEY.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.enableSocketScan}
                onClick={() => handleToggle("enableSocketScan", settings.enableSocketScan)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  settings.enableSocketScan ? "bg-blue-600" : "bg-gray-300"
                }`}>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    settings.enableSocketScan ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          </div>

          <div className="border-t border-border pt-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-text-primary">Auto scan on submission</p>
                <p className="text-xs text-text-secondary">
                  Automatically run security scan when a new package is submitted.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.autoSecurityScan}
                onClick={() => handleToggle("autoSecurityScan", settings.autoSecurityScan)}
                disabled={!anyProviderEnabled}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                  settings.autoSecurityScan ? "bg-blue-600" : "bg-gray-300"
                }`}>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    settings.autoSecurityScan ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <p className="text-sm font-medium text-text-primary">Scan schedule</p>
                <p className="text-xs text-text-secondary">
                  Daily cron at 5 AM UTC re-scans components older than this interval.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={selectValue}
                  onChange={(e) => handleScheduleSelect(e.target.value)}
                  disabled={!anyProviderEnabled}
                  className="text-xs border border-border rounded px-2.5 py-1.5 bg-white text-text-primary disabled:opacity-50">
                  <option value="0">Manual only</option>
                  <option value="1">Daily (every 1 day)</option>
                  <option value="3">Every 3 days</option>
                  <option value="5">Every 5 days</option>
                  <option value="7">Every 7 days</option>
                  <option value="custom">Custom days...</option>
                </select>
                {(customMode || isCustomValue) && (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={customDaysInput}
                      onChange={(e) => setCustomDaysInput(e.target.value)}
                      disabled={!anyProviderEnabled}
                      aria-label="Custom scan interval in days"
                      className="w-16 text-xs border border-border rounded px-2 py-1.5 bg-white text-text-primary tabular-nums"
                    />
                    <span className="text-xs text-text-secondary">days</span>
                    <button
                      type="button"
                      onClick={handleSaveCustomDays}
                      disabled={!anyProviderEnabled || savingCustomDays}
                      className="px-2.5 py-1.5 text-xs font-medium rounded bg-button text-white hover:bg-button-hover transition-colors disabled:opacity-50">
                      {savingCustomDays ? "Saving..." : "Save"}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Pacing & batch limits for Socket.dev Free-plan friendly runs */}
          <div className="border-t border-border pt-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-text-primary">
                  Spread scans over time window
                </p>
                <p className="text-xs text-text-secondary">
                  Send batched chunks of up to 250 packages evenly across the window instead of
                  bursting all at once.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.securityScanSpreadOverHour}
                disabled={!anyProviderEnabled}
                onClick={() =>
                  handleToggle("securityScanSpreadOverHour", settings.securityScanSpreadOverHour)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                  settings.securityScanSpreadOverHour ? "bg-blue-600" : "bg-gray-300"
                }`}>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    settings.securityScanSpreadOverHour ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="text-xs text-text-secondary">Window:</span>
                <select
                  value={String(settings.securityScanSpreadMinutes)}
                  disabled={!anyProviderEnabled || !settings.securityScanSpreadOverHour}
                  onChange={(e) => {
                    const mins = Number(e.target.value);
                    void handleUpdatePacingNumeric(
                      "securityScanSpreadMinutes",
                      mins,
                      `Scan pacing window set to ${mins} minutes`
                    );
                  }}
                  aria-label="Scan pacing window in minutes"
                  className="text-xs border border-border rounded px-2 py-1 bg-white text-text-primary disabled:opacity-50">
                  <option value="30">30 minutes</option>
                  <option value="60">60 minutes (1 hour)</option>
                  <option value="90">90 minutes</option>
                  <option value="120">120 minutes (2 hours)</option>
                </select>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-text-secondary">Max per scheduled run:</span>
                <select
                  value={String(settings.securityScanMaxPerRun)}
                  disabled={!anyProviderEnabled}
                  onChange={(e) => {
                    const max = Number(e.target.value);
                    void handleUpdatePacingNumeric(
                      "securityScanMaxPerRun",
                      max,
                      `Max per scheduled run set to ${max} components`
                    );
                  }}
                  aria-label="Max components per scheduled run"
                  className="text-xs border border-border rounded px-2 py-1 bg-white text-text-primary disabled:opacity-50">
                  <option value="20">20</option>
                  <option value="50">50</option>
                  <option value="100">100</option>
                  <option value="250">250</option>
                  <option value="500">500</option>
                </select>
              </div>
            </div>

            <div className="rounded-md bg-bg-primary/60 border border-border px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-text-secondary">
              <span>
                {(() => {
                  const sampleCount = Math.min(
                    settings.securityScanMaxPerRun,
                    Math.max(1, (backlogStats?.total ?? 200) - (backlogStats?.skipped ?? 0))
                  );
                  const chunks = Math.max(1, Math.ceil(sampleCount / 250));
                  if (!settings.securityScanSpreadOverHour || chunks === 1) {
                    return `${sampleCount} components = ${chunks} Socket batch request${chunks === 1 ? "" : "s"} (~${chunks * 100} quota units).`;
                  }
                  const spacing = (settings.securityScanSpreadMinutes / chunks).toFixed(1);
                  return `${sampleCount} components = ${chunks} Socket batch requests (~${chunks * 100} quota units), spaced ~${spacing} min apart over ${settings.securityScanSpreadMinutes} min.`;
                })()}
              </span>
              <button
                type="button"
                onClick={handleCheckSocketQuota}
                disabled={checkingQuota}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-white text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-50 shrink-0"
                title="Calls GET /v0/quota (uses 0 quota units)">
                <ArrowClockwise size={12} className={checkingQuota ? "animate-spin" : ""} />
                {checkingQuota ? "Checking..." : "Check Socket quota"}
              </button>
            </div>

            {socketQuota && (
              <div className="text-[11px] text-text-secondary flex flex-wrap items-center gap-x-3 gap-y-1">
                {socketQuota.error ? (
                  <span className="text-amber-700">{socketQuota.error}</span>
                ) : (
                  <>
                    <span className="text-text-primary font-medium tabular-nums">
                      Socket quota remaining:{" "}
                      {socketQuota.quota !== undefined
                        ? `${socketQuota.quota.toLocaleString()} units`
                        : "Unknown"}
                    </span>
                    <span>
                      Org slug:{" "}
                      <code className="font-mono">{socketQuota.orgSlug ?? "auto-lookup"}</code>
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Skip rules for Convex team and custom GitHub owners */}
          <div className="border-t border-border pt-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-text-primary">Skip Convex team components</p>
                <p className="text-xs text-text-secondary">
                  Exclude repositories under{" "}
                  <a
                    href="https://github.com/convex"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="underline hover:text-text-primary">
                    github.com/convex
                  </a>{" "}
                  from scheduled, backlog, and auto scans.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.securityScanSkipConvexTeam}
                onClick={() =>
                  handleToggle("securityScanSkipConvexTeam", settings.securityScanSkipConvexTeam)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  settings.securityScanSkipConvexTeam ? "bg-blue-600" : "bg-gray-300"
                }`}>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    settings.securityScanSkipConvexTeam ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-text-primary">Skip GitHub owners</p>
                  <p className="text-xs text-text-secondary">
                    Add GitHub usernames or orgs to skip in scheduled, backlog, and auto scans.
                  </p>
                </div>
                {(backlogStats?.skipped ?? 0) > 0 && (
                  <span className="text-[11px] text-text-secondary tabular-nums shrink-0">
                    {backlogStats?.skipped} skipped
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={skipOwnerInput}
                  onChange={(e) => setSkipOwnerInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleAddSkipOwner();
                    }
                  }}
                  placeholder="GitHub username or org"
                  aria-label="GitHub username or org to skip"
                  className="flex-1 text-xs border border-border rounded px-2.5 py-1.5 bg-white text-text-primary focus:outline-none focus:border-text-primary"
                />
                <button
                  type="button"
                  onClick={handleAddSkipOwner}
                  disabled={addingSkipOwner || !skipOwnerInput.trim()}
                  className="px-3 py-1.5 text-xs font-medium rounded bg-button text-white hover:bg-button-hover transition-colors disabled:opacity-50">
                  {addingSkipOwner ? "Adding..." : "Add"}
                </button>
              </div>

              {skipOwners && skipOwners.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {skipOwners.map((item) => (
                    <span
                      key={item._id}
                      className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-0.5 rounded-full text-xs bg-bg-primary/70 text-text-primary border border-border">
                      <a
                        href={`https://github.com/${item.owner}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline font-mono text-[11px]">
                        @{item.owner}
                      </a>
                      <button
                        type="button"
                        onClick={() => handleRemoveSkipOwner(item._id, item.owner)}
                        disabled={removingSkipOwnerId === item._id}
                        aria-label={`Remove ${item.owner} from skip list`}
                        className="p-0.5 rounded-full text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-50">
                        <X size={11} weight="bold" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Slack Reporting & Backlog Queue */}
        <section className="bg-white rounded-lg border border-border p-5 space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <SlackLogo size={16} weight="bold" className="text-text-primary" />
              <h2 className="text-sm font-medium text-text-primary">Slack reporting and backlog</h2>
            </div>
            <p className="text-xs text-text-secondary mt-1">
              Send one rolled-up Slack summary when a scan batch finishes, or only alert when issues
              are detected.
            </p>
          </div>

          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-text-primary">Send Slack scan reports</p>
                <p className="text-xs text-text-secondary">
                  Post completed security scan summaries to Slack.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.securityScanSlackEnabled}
                onClick={() =>
                  handleToggle("securityScanSlackEnabled", settings.securityScanSlackEnabled)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  settings.securityScanSlackEnabled ? "bg-blue-600" : "bg-gray-300"
                }`}>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    settings.securityScanSlackEnabled ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div
              className={`flex items-center justify-between gap-3 ${
                settings.securityScanSlackEnabled ? "" : "opacity-50"
              }`}>
              <div>
                <p className="text-sm font-medium text-text-primary">
                  Only notify when security issues are found
                </p>
                <p className="text-xs text-text-secondary">
                  Stay quiet on clean runs; post only when unsafe or warning components are found.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.securityScanSlackIssuesOnly}
                disabled={!settings.securityScanSlackEnabled}
                onClick={() =>
                  handleToggle("securityScanSlackIssuesOnly", settings.securityScanSlackIssuesOnly)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                  settings.securityScanSlackIssuesOnly ? "bg-blue-600" : "bg-gray-300"
                }`}>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    settings.securityScanSlackIssuesOnly ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div className="rounded-md bg-bg-primary/60 border border-border px-3 py-2 font-mono text-[11px] text-text-primary whitespace-pre-wrap">
              {slackPreviewText}
            </div>
          </div>

          {/* Backlog runner */}
          <div className="border-t border-border pt-3 space-y-2.5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="text-sm font-medium text-text-primary">Scan backlog</p>
                <p className="text-xs text-text-secondary">
                  {backlogStats
                    ? `${backlogStats.unscanned} unscanned, ${backlogStats.errorCount} errors${backlogStats.scanning > 0 ? `, ${backlogStats.scanning} scanning` : ""}`
                    : "Loading..."}
                </p>
              </div>
              {anyProviderEnabled &&
              backlogStats &&
              (backlogStats.unscanned > 0 || backlogStats.errorCount > 0) ? (
                <div className="flex items-center gap-2">
                  <select
                    value={backlogBatchSize}
                    onChange={(e) => setBacklogBatchSize(Number(e.target.value))}
                    className="text-xs border border-border rounded px-2 py-1.5 bg-white text-text-primary">
                    <option value={25}>25</option>
                    <option value={50}>50</option>
                    <option value={100}>100</option>
                    <option value={250}>250</option>
                    <option value={500}>500</option>
                  </select>
                  <button
                    type="button"
                    onClick={async () => {
                      setIsQueueing(true);
                      try {
                        const result = await runBacklog({
                          batchSize: backlogBatchSize,
                        });
                        toast.success(`Queued ${result.queued} packages for security scanning`);
                      } catch (err) {
                        toast.error(errorMessage(err, "Failed to queue security scans"));
                      } finally {
                        setIsQueueing(false);
                      }
                    }}
                    disabled={isQueueing}
                    className="px-3 py-1.5 text-xs font-medium rounded bg-blue-100 text-blue-700 hover:bg-blue-200 transition-colors disabled:opacity-50">
                    {isQueueing
                      ? "Queueing..."
                      : `Scan next ${Math.min(backlogBatchSize, backlogStats.unscanned + backlogStats.errorCount)}`}
                  </button>
                </div>
              ) : (
                <span className="text-xs text-green-700 inline-flex items-center gap-1">
                  <CheckCircle size={14} weight="bold" />
                  All eligible packages scanned
                </span>
              )}
            </div>

            {socketQuota?.quota !== undefined &&
              backlogStats &&
              backlogStats.unscanned + backlogStats.errorCount > 0 &&
              (() => {
                const queuedCount = Math.min(
                  backlogBatchSize,
                  backlogStats.unscanned + backlogStats.errorCount
                );
                const neededUnits = Math.max(1, Math.ceil(queuedCount / 250)) * 100;
                if (socketQuota.quota >= neededUnits) return null;
                return (
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
                    Needs ~{neededUnits} Socket quota units ({queuedCount} packages), currently{" "}
                    {socketQuota.quota} available. Queued chunks will automatically wait for quota
                    refill instead of failing with 429.
                  </p>
                );
              })()}

            {latestBatch && (
              <div className="text-[11px] text-text-secondary flex items-center justify-between gap-2 bg-bg-primary/40 rounded px-2.5 py-1.5">
                <span>
                  Last batch ({latestBatch.source === "scheduled" ? "scheduled" : "manual"}):{" "}
                  <strong className="text-text-primary">
                    {latestBatch.completed}/{latestBatch.total}
                  </strong>{" "}
                  ({latestBatch.safe} safe, {latestBatch.unsafe + latestBatch.warning} flagged
                  {latestBatch.errors > 0 ? `, ${latestBatch.errors} err` : ""})
                </span>
                <span>{formatRelativeTime(latestBatch.startedAt, now)}</span>
              </div>
            )}
          </div>

          {/* Automated response to flagged Socket.dev scans (opt-in, once per version) */}
          <div className="border-t border-border pt-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-text-primary">
                  Auto-respond to flagged scans
                </p>
                <p className="text-xs text-text-secondary">
                  Automatically quarantine, open a GitHub issue, and alert Slack once per flagged
                  version. Respects Mark OK and skip rules.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.securityAutoRespondEnabled}
                disabled={!anyProviderEnabled}
                onClick={() =>
                  handleToggle("securityAutoRespondEnabled", settings.securityAutoRespondEnabled)
                }
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                  settings.securityAutoRespondEnabled ? "bg-blue-600" : "bg-gray-300"
                }`}>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    settings.securityAutoRespondEnabled ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-text-primary">Trigger severity</p>
                <p className="text-[11px] text-text-secondary">
                  Defaulting to unsafe avoids quarantining minor Socket warnings.
                </p>
              </div>
              <select
                value={settings.securityAutoRespondIncludeWarning ? "unsafe_and_warning" : "unsafe"}
                disabled={!anyProviderEnabled || !settings.securityAutoRespondEnabled}
                onChange={async (e) => {
                  const includeWarning = e.target.value === "unsafe_and_warning";
                  try {
                    await updateSetting({
                      key: "securityAutoRespondIncludeWarning",
                      value: includeWarning,
                    });
                    toast.success("Auto-response severity updated");
                  } catch (err) {
                    toast.error(errorMessage(err, "Failed to update severity"));
                  }
                }}
                aria-label="Automated response trigger severity"
                className="text-xs border border-border rounded px-2 py-1 bg-white text-text-primary disabled:opacity-50">
                <option value="unsafe">Unsafe only (critical/high)</option>
                <option value="unsafe_and_warning">Unsafe + Warning</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-text-primary">Auto-hide component listing</p>
                <p className="text-[11px] text-text-secondary">
                  Reversibly hide install commands and README with the security notice.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.securityAutoHideEnabled}
                disabled={!anyProviderEnabled || !settings.securityAutoRespondEnabled}
                onClick={() =>
                  handleToggle("securityAutoHideEnabled", settings.securityAutoHideEnabled)
                }
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                  settings.securityAutoHideEnabled ? "bg-blue-600" : "bg-gray-300"
                }`}>
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    settings.securityAutoHideEnabled ? "translate-x-4.5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-text-primary">Auto-open GitHub issue</p>
                <p className="text-[11px] text-text-secondary">
                  Uses the standard security flag template on GitHub repos and syncs author replies.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.securityAutoGithubIssueEnabled}
                disabled={!anyProviderEnabled || !settings.securityAutoRespondEnabled}
                onClick={() =>
                  handleToggle(
                    "securityAutoGithubIssueEnabled",
                    settings.securityAutoGithubIssueEnabled
                  )
                }
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                  settings.securityAutoGithubIssueEnabled ? "bg-blue-600" : "bg-gray-300"
                }`}>
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    settings.securityAutoGithubIssueEnabled ? "translate-x-4.5" : "translate-x-0.5"
                  }`}
                />
              </button>
            </div>

            <div className="rounded-md bg-bg-primary/60 border border-border px-3 py-2 text-[11px] text-text-secondary">
              {!settings.securityAutoRespondEnabled
                ? "Off: flagged scans only appear in Admin > Security and Slack batch reports."
                : (() => {
                    const triggerLabel = settings.securityAutoRespondIncludeWarning
                      ? "unsafe or warning"
                      : "unsafe";
                    const steps: Array<string> = [];
                    if (settings.securityAutoHideEnabled) steps.push("hide listing");
                    if (settings.securityAutoGithubIssueEnabled) steps.push("open GitHub issue");
                    steps.push("alert Slack");
                    return `On ${triggerLabel} scan: ${steps.join(", ")} (once per version; skips Mark OK and excluded repos).`;
                  })()}
            </div>
          </div>
        </section>
      </div>

      {/* Components Security Table */}
      <section className="bg-white rounded-lg border border-border overflow-hidden">
        <div className="p-4 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {filterPills.map((pill) => (
              <button
                key={pill.value}
                type="button"
                onClick={() => setFilter(pill.value)}
                className={`px-2.5 py-1 rounded-full text-xs font-medium transition-colors ${
                  filter === pill.value
                    ? "bg-text-primary text-white"
                    : "bg-bg-primary/60 text-text-secondary hover:bg-bg-hover"
                }`}>
                {pill.label}
                {pill.count !== undefined ? ` (${pill.count})` : ""}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <MagnifyingGlass
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-secondary"
            />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search components..."
              className="w-full pl-8 pr-3 py-1.5 text-xs border border-border rounded-lg bg-white text-text-primary focus:outline-none focus:border-text-primary"
            />
          </div>
        </div>

        {packages === undefined ? (
          <div className="p-8 text-center text-xs text-text-secondary">Loading components...</div>
        ) : packages.length === 0 ? (
          <div className="p-8 text-center text-xs text-text-secondary">
            No components match this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border bg-bg-primary/30 text-[11px] uppercase tracking-wider text-text-secondary">
                  <th className="py-2.5 px-4 font-medium">Component</th>
                  <th className="py-2.5 px-4 font-medium">Scan status</th>
                  <th className="py-2.5 px-4 font-medium">GitHub issue</th>
                  <th className="py-2.5 px-4 font-medium">Hide page</th>
                  <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-xs">
                {packages.map((pkg) => {
                  const displayName = pkg.componentName ?? pkg.name;
                  const status = pkg.securityScanStatus ?? "not_scanned";
                  const badgeClass = STATUS_BADGE[status] ?? STATUS_BADGE.not_scanned;
                  const issueUrl = pkg.securityHiddenIssueUrl ?? pkg.latestGithubIssueUrl;
                  const socketUrl = buildSocketNpmUrl(pkg.name);
                  const isSafeWhileHidden = pkg.securityHidden && status === "safe";

                  return (
                    <tr key={pkg._id} className="hover:bg-bg-primary/20">
                      <td className="py-3 px-4 align-top">
                        <div className="font-medium text-text-primary flex items-center gap-1.5 flex-wrap">
                          <span>{displayName}</span>
                          {pkg.slug && (
                            <a
                              href={`/components/${pkg.slug}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-text-secondary hover:text-text-primary"
                              title="Open public component URL">
                              <ArrowSquareOut size={13} />
                            </a>
                          )}
                        </div>
                        <div className="text-[11px] text-text-secondary font-mono mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>
                            {pkg.name}@{pkg.version}
                          </span>
                          {socketUrl && (
                            <a
                              href={socketUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-sans text-blue-700 hover:underline">
                              Socket.dev
                            </a>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top max-w-sm">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border ${badgeClass}`}>
                            {status === "unsafe" || status === "warning" ? (
                              <ShieldWarning size={12} weight="bold" />
                            ) : status === "safe" ? (
                              <ShieldCheck size={12} weight="bold" />
                            ) : status === "error" ? (
                              <Warning size={12} weight="bold" />
                            ) : null}
                            {pkg.securityApproved && status === "safe"
                              ? "reviewed ok"
                              : status.replace("_", " ")}
                          </span>
                          {pkg.securityHidden && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-gray-100 text-gray-800 border border-gray-300">
                              <EyeSlash size={11} />
                              Hidden
                            </span>
                          )}
                          {pkg.securityScanSkipped && (
                            <span
                              className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-bg-primary/70 text-text-secondary border border-border"
                              title={
                                pkg.githubOwner
                                  ? `Skipped in automated scans (github.com/${pkg.githubOwner})`
                                  : "Skipped in automated scans"
                              }>
                              Skipped
                            </span>
                          )}
                          {pkg.securityScanUpdatedAt && (
                            <span className="text-[11px] text-text-secondary">
                              {formatRelativeTime(pkg.securityScanUpdatedAt, now)}
                            </span>
                          )}
                        </div>
                        {pkg.securityApproved ? (
                          <p className="text-[11px] text-green-800 mt-1 line-clamp-2">
                            Approved v{pkg.securityApprovedVersion}
                            {pkg.securityApprovedBy ? ` by ${pkg.securityApprovedBy}` : ""}
                            {pkg.securityApprovedNote ? `: ${pkg.securityApprovedNote}` : ""}
                          </p>
                        ) : (
                          pkg.securityScanSummary && (
                            <p className="text-[11px] text-text-secondary mt-1 line-clamp-2">
                              {pkg.securityScanSummary}
                            </p>
                          )
                        )}
                        {status === "error" &&
                          pkg.securityScanError &&
                          pkg.securityScanError !== pkg.securityScanSummary && (
                            <p className="text-[11px] text-amber-800 mt-1 line-clamp-2">
                              {pkg.securityScanError}
                            </p>
                          )}
                        {isSafeWhileHidden && (
                          <div className="mt-1.5 inline-flex items-center gap-2 rounded bg-green-50 border border-green-200 px-2 py-1 text-[11px] text-green-800">
                            <span>Latest scan passed — ready to unhide?</span>
                            <button
                              type="button"
                              onClick={() => handleToggleHidden(pkg)}
                              className="underline font-medium hover:text-green-950">
                              Restore
                            </button>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top whitespace-nowrap">
                        {issueUrl ? (
                          <a
                            href={issueUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-700 hover:underline">
                            <GithubLogo size={13} />
                            <span>
                              View issue
                              {pkg.latestGithubIssueState ? ` (${pkg.latestGithubIssueState})` : ""}
                            </span>
                          </a>
                        ) : (
                          <span className="text-text-secondary">None yet</span>
                        )}
                      </td>

                      <td className="py-3 px-4 align-top">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={pkg.securityHidden}
                            aria-label={`Hide page for ${displayName}`}
                            disabled={togglingHideId === pkg._id}
                            onClick={() => handleToggleHidden(pkg)}
                            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                              pkg.securityHidden ? "bg-red-600" : "bg-gray-300"
                            }`}>
                            <span
                              className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                                pkg.securityHidden ? "translate-x-4.5" : "translate-x-0.5"
                              }`}
                            />
                          </button>
                          {pkg.securityHidden && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditHideTarget({
                                  packageId: pkg._id,
                                  displayName,
                                  issueUrl:
                                    pkg.securityHiddenIssueUrl ?? pkg.latestGithubIssueUrl ?? "",
                                  message:
                                    pkg.securityHiddenMessage ?? DEFAULT_SECURITY_HIDDEN_MESSAGE,
                                })
                              }
                              className="text-[11px] text-text-secondary hover:text-text-primary underline">
                              Edit notice
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {(status === "unsafe" || status === "warning") &&
                            !pkg.securityApproved && (
                              <button
                                type="button"
                                onClick={() => openApproveModal(pkg)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-green-300 bg-green-50 text-green-800 hover:bg-green-100 transition-colors text-[11px] font-medium"
                                title="Mark this version reviewed OK and move out of Flagged">
                                <CheckCircle size={12} weight="bold" />
                                Mark OK
                              </button>
                            )}
                          {pkg.securityApproved && (
                            <button
                              type="button"
                              disabled={revokingApprovalId === pkg._id}
                              onClick={() => handleRevokeApproval(pkg._id, displayName)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-white text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors text-[11px] disabled:opacity-40"
                              title="Revoke review override and restore automated scan status">
                              Revoke OK
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openFlagModal(pkg)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-border bg-white text-text-primary hover:bg-bg-hover transition-colors text-[11px] font-medium">
                            <GithubLogo size={12} />
                            Notify author
                          </button>
                          <button
                            type="button"
                            disabled={
                              !pkg.repositoryUrl ||
                              !anyProviderEnabled ||
                              status === "scanning" ||
                              scanningId === pkg._id
                            }
                            onClick={() => handleRescan(pkg._id, displayName)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-white text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors text-[11px] disabled:opacity-40"
                            title="Run security scan now">
                            <ArrowClockwise
                              size={12}
                              className={
                                status === "scanning" || scanningId === pkg._id
                                  ? "animate-spin"
                                  : ""
                              }
                            />
                            Re-scan
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Notify Author via GitHub Issue Modal */}
      {flagTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => !sendingFlag && setFlagTarget(null)}>
          <div
            className="bg-white rounded-xl border border-border max-w-lg w-full p-5 space-y-4 shadow-lg"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-medium text-text-primary">
                  Notify author: {flagTarget.displayName}
                </h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Posts to the component&apos;s private message thread, notifies Slack, and syncs
                  any GitHub replies back to Slack.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFlagTarget(null)}
                disabled={sendingFlag}
                className="text-text-secondary hover:text-text-primary p-1"
                aria-label="Close modal">
                <X size={16} />
              </button>
            </div>

            <div>
              <label className="block text-xs font-medium text-text-primary mb-1.5">
                Draft note
              </label>
              <textarea
                rows={8}
                value={draftContent}
                onChange={(e) => setDraftContent(e.target.value)}
                className="w-full text-xs border border-border rounded-lg p-2.5 bg-white text-text-primary focus:outline-none focus:border-text-primary"
              />
            </div>

            <div className="space-y-2 text-xs text-text-primary">
              <label
                className={`flex items-center gap-2 ${
                  flagTarget.hasGithubRepo ? "" : "opacity-50"
                }`}>
                <input
                  type="checkbox"
                  checked={flagTarget.hasGithubRepo && alsoGithub}
                  disabled={!flagTarget.hasGithubRepo}
                  onChange={(e) => setAlsoGithub(e.target.checked)}
                />
                <span>
                  {flagTarget.hasGithubRepo
                    ? "Open (or comment on) a GitHub issue on the author's repo"
                    : "No GitHub repository URL on this component (sends to private thread + Slack only)"}
                </span>
              </label>

              {!flagTarget.alreadyHidden && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={alsoHide}
                    onChange={(e) => setAlsoHide(e.target.checked)}
                  />
                  <span>
                    Also hide component page contents (keeps URL live with safe notice and issue
                    link)
                  </span>
                </label>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setFlagTarget(null)}
                disabled={sendingFlag}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium border border-border text-text-primary hover:bg-bg-hover transition-colors">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSendFlag}
                disabled={sendingFlag || !draftContent.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-button text-white hover:bg-button-hover transition-colors disabled:opacity-50">
                <PaperPlaneTilt size={13} />
                {sendingFlag ? "Sending..." : "Send note"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Hidden Notice & Issue Link Modal */}
      {editHideTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => !savingHideNotice && setEditHideTarget(null)}>
          <div
            className="bg-white rounded-xl border border-border max-w-md w-full p-5 space-y-4 shadow-lg"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-medium text-text-primary">
                  Hidden page notice: {editHideTarget.displayName}
                </h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Shown to visitors at the component&apos;s URL while hidden.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditHideTarget(null)}
                disabled={savingHideNotice}
                className="text-text-secondary hover:text-text-primary p-1"
                aria-label="Close modal">
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  GitHub issue URL
                </label>
                <input
                  type="url"
                  value={editHideTarget.issueUrl}
                  onChange={(e) =>
                    setEditHideTarget({
                      ...editHideTarget,
                      issueUrl: e.target.value,
                    })
                  }
                  placeholder="https://github.com/owner/repo/issues/123"
                  className="w-full text-xs border border-border rounded-lg px-2.5 py-1.5 bg-white text-text-primary focus:outline-none focus:border-text-primary"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-text-primary mb-1">
                  Public notice message
                </label>
                <textarea
                  rows={4}
                  value={editHideTarget.message}
                  onChange={(e) =>
                    setEditHideTarget({
                      ...editHideTarget,
                      message: e.target.value,
                    })
                  }
                  className="w-full text-xs border border-border rounded-lg p-2.5 bg-white text-text-primary focus:outline-none focus:border-text-primary"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setEditHideTarget(null)}
                disabled={savingHideNotice}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium border border-border text-text-primary hover:bg-bg-hover transition-colors">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveHideNotice}
                disabled={savingHideNotice}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-button text-white hover:bg-button-hover transition-colors disabled:opacity-50">
                <Eye size={13} />
                {savingHideNotice ? "Saving..." : "Save notice"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mark OK (Version-Scoped Security Review Override) Modal */}
      {approveTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4"
          onClick={() => !savingApproval && setApproveTarget(null)}>
          <div
            className="bg-white rounded-xl border border-border max-w-lg w-full p-5 space-y-4 shadow-lg"
            onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-medium text-text-primary">
                  Mark reviewed OK: {approveTarget.displayName}
                </h3>
                <p className="text-xs text-text-secondary mt-0.5">
                  Marks <span className="font-mono">{approveTarget.packageName}@{approveTarget.version}</span> as
                  safe so it leaves Flagged and stays quiet on scheduled re-scans. Automatically
                  resets when a newer npm version is published.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                disabled={savingApproval}
                className="text-text-secondary hover:text-text-primary p-1"
                aria-label="Close modal">
                <X size={16} />
              </button>
            </div>

            {approveTarget.scanSummary && (
              <div className="rounded-lg border border-border bg-bg-primary/40 px-3 py-2 text-xs text-text-secondary flex items-center justify-between gap-2">
                <span className="truncate">{approveTarget.scanSummary}</span>
                {buildSocketNpmUrl(approveTarget.packageName) && (
                  <a
                    href={buildSocketNpmUrl(approveTarget.packageName)!}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-blue-700 hover:underline shrink-0 font-medium">
                    Open Socket.dev
                  </a>
                )}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-text-primary mb-1">
                Review note (optional, admin only)
              </label>
              <textarea
                rows={3}
                value={approveNote}
                onChange={(e) => setApproveNote(e.target.value)}
                maxLength={500}
                placeholder="e.g. Verified source code; High CVE is from a transitive peer dependency."
                className="w-full text-xs border border-border rounded-lg p-2.5 bg-white text-text-primary focus:outline-none focus:border-text-primary"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-text-primary">
              <input
                type="checkbox"
                checked={approveAlsoSlack}
                onChange={(e) => setApproveAlsoSlack(e.target.checked)}
              />
              <span>Also post this review (with note) to the team Slack channel</span>
            </label>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                disabled={savingApproval}
                className="px-3.5 py-1.5 rounded-lg text-xs font-medium border border-border text-text-primary hover:bg-bg-hover transition-colors">
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmApprove}
                disabled={savingApproval}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium bg-button text-white hover:bg-button-hover transition-colors disabled:opacity-50">
                <CheckCircle size={13} weight="bold" />
                {savingApproval ? "Saving..." : "Mark OK"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
