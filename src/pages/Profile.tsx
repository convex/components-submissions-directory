import { useQuery, useMutation, useAction } from "convex/react";
import { ConvexError } from "convex/values";
import { useAuth } from "../lib/auth";
import { api } from "../../convex/_generated/api";
import { Id } from "../../convex/_generated/dataModel";
import { useState, useEffect, useCallback, useRef } from "react";
import { Toaster, toast } from "sonner";
import Header from "../components/Header";
import { Markdown } from "../components/Markdown";
import {
  Package,
  CheckCircle,
  Hourglass,
  Warning,
  X,
  Eye,
  EyeSlash,
  Archive,
  ChatCircleText,
  Plus,
  Bell,
  User,
  PencilSimple,
  Trash,
  Star,
  Prohibit,
  Copy,
  Check,
  Lightning,
  SpinnerGap,
  CaretDown,
  Key,
  Terminal,
  Info,
  ArrowsClockwise,
  GithubLogo,
} from "@phosphor-icons/react";
import { navigate } from "../lib/router";
import ConvexNameNotice, {
  BLOCKED_NAME_INPUT_CLASS,
  CONVEX_NAME_NOTICE_ID,
  isConvexNameBlocked,
} from "../components/ConvexNameNotice";

// Get base path for links (always /components)
function useBasePath() {
  return "/components";
}

const THUMBNAIL_MAX_BYTES = 3 * 1024 * 1024;
const THUMBNAIL_ALLOWED_TYPES = ["image/webp", "image/png", "image/jpeg"];

// Badge snippet component for showing README badge markdown
function BadgeSnippet({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false);

  const badgeMarkdown = `[![Convex Component](https://www.convex.dev/components/badge/${slug})](https://www.convex.dev/components/${slug})`;
  const badgeImageUrl = `https://www.convex.dev/components/badge/${slug}`;
  const badgeTargetUrl = `https://www.convex.dev/components/${slug}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(badgeMarkdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  return (
    <div className="mt-3 pt-3 border-t border-border/50">
      <p className="text-xs text-text-secondary mb-2">
        Add badge to your README
      </p>
      <div className="flex items-center gap-2 rounded-md bg-[#1a1a1a] px-3 py-2 font-mono text-xs text-gray-300">
        <code className="flex-1 overflow-x-auto whitespace-nowrap">
          {badgeMarkdown}
        </code>
        <button
          onClick={handleCopy}
          title={copied ? "Copied!" : "Copy markdown"}
          className="shrink-0 p-1 rounded hover:bg-white/10 transition-colors"
        >
          {copied ? (
            <Check size={14} className="text-green-400" />
          ) : (
            <Copy size={14} className="text-gray-400" />
          )}
        </button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="text-xs text-text-secondary">Preview:</span>
        <a href={badgeTargetUrl} target="_blank" rel="noopener noreferrer">
          <img
            src={badgeImageUrl}
            alt="Convex Component badge"
            className="inline-block h-5"
          />
        </a>
      </div>
    </div>
  );
}

// Status badge component (synced with Submit.tsx and Admin.tsx)
function StatusBadge({ status }: { status?: string }) {
  const statusConfig: Record<
    string,
    { label: string; className: string; icon: React.ReactNode }
  > = {
    pending: {
      label: "Pending",
      className: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20",
      icon: <Hourglass size={14} />,
    },
    in_review: {
      label: "In Review",
      className: "bg-blue-500/10 text-blue-600 border-blue-500/20",
      icon: <Eye size={14} />,
    },
    approved: {
      label: "Approved",
      className: "bg-green-500/10 text-green-600 border-green-500/20",
      icon: <CheckCircle size={14} />,
    },
    changes_requested: {
      label: "Changes Requested",
      className: "bg-orange-500/10 text-orange-600 border-orange-500/20",
      icon: <Warning size={14} />,
    },
    rejected: {
      label: "Rejected",
      className: "bg-red-500/10 text-red-600 border-red-500/20",
      icon: <Prohibit size={14} />,
    },
  };

  const config = statusConfig[status || "pending"] || statusConfig.pending;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${config.className}`}
    >
      {config.icon}
      {config.label}
    </span>
  );
}

// Visibility badge component
function VisibilityBadge({ visibility }: { visibility?: string }) {
  if (!visibility || visibility === "visible") return null;

  const visibilityConfig: Record<
    string,
    { label: string; className: string; icon: React.ReactNode }
  > = {
    hidden: {
      label: "Hidden",
      className: "bg-gray-500/10 text-gray-600 border-gray-500/20",
      icon: <EyeSlash size={14} />,
    },
  };

  const config = visibilityConfig[visibility];
  if (!config) return null;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${config.className}`}
    >
      {config.icon}
      {config.label}
    </span>
  );
}

// Request modal for sending notes to admin
function RequestModal({
  packageId,
  packageName,
  onClose,
}: {
  packageId: Id<"packages">;
  packageName: string;
  onClose: () => void;
}) {
  const [note, setNote] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const requestRefresh = useMutation(api.packages.requestSubmissionRefresh);

  // ESC closes the request modal unless a submit is in flight.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, isSubmitting]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim()) {
      toast.error("Please enter a message");
      return;
    }

    setIsSubmitting(true);
    try {
      await requestRefresh({ packageId, note: note.trim() });
      toast.success("Request sent to the team");
      onClose();
    } catch (err) {
      toast.error("Failed to send request");
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 flex items-start justify-center pt-12 p-4 overflow-y-auto"
      style={{ zIndex: 2147483647 }}
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-md p-6 rounded-lg bg-white border border-border shadow-lg">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1 rounded-full text-text-secondary hover:bg-bg-hover transition-colors"
        >
          <X size={20} />
        </button>

        <h2 className="text-lg font-medium text-text-primary mb-2">
          Request for {packageName}
        </h2>
        <p className="text-sm text-text-secondary mb-4">
          Send a note to the Convex team about this submission. Use this to
          request a re-review, report an issue, or ask to remove your component.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-text-primary mb-1">
              Message
            </label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Please re-review my component, I've made updates..."
              rows={4}
              className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none focus:border-button focus:ring-2 focus:ring-button/20 resize-none"
              disabled={isSubmitting}
            />
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 rounded-full text-sm font-normal border border-border text-text-secondary hover:bg-bg-hover transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !note.trim()}
              className="flex-1 px-4 py-2 rounded-full text-sm font-normal bg-button text-white hover:bg-button-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? "Sending..." : "Send Request"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// Modal for viewing notes thread (user requests and admin replies)
function ViewNotesModal({
  packageId,
  packageName,
  onClose,
}: {
  packageId: Id<"packages">;
  packageName: string;
  onClose: () => void;
}) {
  const [showInactive, setShowInactive] = useState(false);
  const notes = useQuery(api.packages.getMyPackageNotes, {
    packageId,
    includeInactive: showInactive,
  });
  const markAsRead = useMutation(api.packages.markPackageNotesAsRead);
  const markOneNoteRead = useMutation(
    api.packages.markPackageCommentReadForUser,
  );
  const deleteMessage = useMutation(api.packages.deletePackageComment);
  const updateMessageStatus = useMutation(
    api.packages.updatePackageCommentStatus,
  );

  // Calculate unread count in active thread
  const unreadCount =
    notes?.filter(
      (n) =>
        n.isFromAdmin &&
        n.userHasRead === false &&
        (!n.status || n.status === "active"),
    ).length ?? 0;

  // ESC closes the messages modal.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleMarkAllAsRead = () => {
    markAsRead({ packageId });
  };

  const handleDelete = async (messageId: Id<"packageComments">) => {
    try {
      await deleteMessage({ commentId: messageId });
      toast.success("Message deleted");
    } catch {
      toast.error("Failed to delete message");
    }
  };

  const handleSetStatus = async (
    messageId: Id<"packageComments">,
    status: "hidden" | "archived" | "active",
  ) => {
    try {
      await updateMessageStatus({ commentId: messageId, status });
      if (status === "active") {
        toast.success("Message restored");
      } else {
        toast.success(
          status === "hidden" ? "Message hidden" : "Message archived",
        );
      }
    } catch {
      toast.error("Failed to update message");
    }
  };

  const handleMarkOneRead = async (messageId: Id<"packageComments">) => {
    try {
      await markOneNoteRead({ commentId: messageId });
      toast.success("Marked as read");
    } catch {
      toast.error("Failed to mark as read");
    }
  };

  const formatNoteDate = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <div
      className="fixed inset-0 flex items-start justify-center pt-12 p-4 overflow-y-auto"
      style={{ zIndex: 2147483647 }}
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-lg max-h-[80vh] flex flex-col rounded-lg bg-white border border-border shadow-lg">
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
          <div>
            <h3 className="text-lg font-medium text-text-primary">
              Messages
              {unreadCount > 0 && (
                <span className="ml-2 px-1.5 py-0.5 text-xs font-medium rounded-full bg-green-100 text-green-600">
                  {unreadCount} unread
                </span>
              )}
            </h3>
            <p className="text-xs text-text-secondary truncate max-w-xs">
              {packageName}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowInactive((prev) => !prev)}
              className="text-xs text-text-secondary hover:text-text-primary transition-colors"
            >
              {showInactive
                ? "Hide hidden or archived"
                : "Show hidden or archived"}
            </button>
            {unreadCount > 0 && (
              <button
                onClick={handleMarkAllAsRead}
                className="px-3 py-1.5 text-xs rounded-full border border-border bg-white text-text-primary hover:bg-bg-hover transition-colors"
              >
                Mark all read
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1 rounded-full text-text-secondary hover:bg-bg-hover transition-colors"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Notes list */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {notes === undefined ? (
            <div className="flex justify-center py-8">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-button"></div>
            </div>
          ) : notes.length === 0 ? (
            <p className="text-sm text-text-secondary text-center py-8">
              {showInactive
                ? "No messages yet."
                : 'No active messages yet. Use "Send Request" to contact the Convex team.'}
            </p>
          ) : (
            notes.map((note) => (
              <div
                key={note._id}
                className={`p-3 rounded-lg ${
                  note.isFromAdmin
                    ? "bg-green-50 border border-green-200 ml-4"
                    : "bg-bg-hover/50 border border-border mr-4"
                }`}
              >
                <div className="flex items-center gap-2 text-xs text-text-secondary mb-2">
                  <User size={12} />
                  <span className="font-medium">
                    {note.isFromAdmin ? "Convex Team" : "You"}
                  </span>
                  <span>{formatNoteDate(note.createdAt)}</span>
                  {note.isFromAdmin && note.userHasRead === false && (
                    <span className="px-1.5 py-0.5 rounded-full bg-green-500 text-white text-[10px] font-medium">
                      New
                    </span>
                  )}
                  {/* Mirrored here from a reply on the GitHub issue */}
                  {note.source === "github" && (
                    <a
                      href={note.githubCommentUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border border-border text-[10px] text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
                      title="You posted this as a comment on the GitHub issue"
                    >
                      <GithubLogo size={10} />
                      via GitHub
                      {note.githubAuthorLogin
                        ? ` @${note.githubAuthorLogin}`
                        : ""}
                    </a>
                  )}
                </div>
                <p className="text-sm text-text-primary whitespace-pre-wrap">
                  {note.content}
                </p>
                {note.status && note.status !== "active" && (
                  <p className="mt-2 text-xs text-text-secondary">
                    Status: {note.status === "hidden" ? "Hidden" : "Archived"}
                  </p>
                )}
                {(note.isOwnMessage ||
                  (note.isFromAdmin && note.userHasRead === false)) && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {note.isOwnMessage && (
                      <>
                        {!note.status || note.status === "active" ? (
                          <>
                            <button
                              onClick={() =>
                                handleSetStatus(note._id, "hidden")
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
                            >
                              <EyeSlash size={12} />
                              Hide
                            </button>
                            <button
                              onClick={() =>
                                handleSetStatus(note._id, "archived")
                              }
                              className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
                            >
                              <Archive size={12} />
                              Archive
                            </button>
                          </>
                        ) : (
                          <button
                            onClick={() => handleSetStatus(note._id, "active")}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
                          >
                            <Eye size={12} />
                            Restore
                          </button>
                        )}
                        <button
                          onClick={() => handleDelete(note._id)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded-full border border-red-200 text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <Trash size={12} />
                          Delete
                        </button>
                      </>
                    )}
                    {note.isFromAdmin && note.userHasRead === false && (
                      <button
                        onClick={() => handleMarkOneRead(note._id)}
                        className="inline-flex items-center px-2 py-1 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
                        title="Mark this message as read"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-border shrink-0">
          <p className="text-xs text-text-secondary text-center">
            Use "Send Request" on your submission to send a new message.
          </p>
        </div>
      </div>
    </div>
  );
}

// Edit submission modal
function EditModal({
  packageId,
  onClose,
}: {
  packageId: Id<"packages">;
  onClose: () => void;
}) {
  const submission = useQuery(api.packages.getMySubmissionForEdit, {
    packageId,
  });
  const categories = useQuery(api.packages.listCategories);
  const isAdmin = useQuery(api.auth.isAdmin);
  const updateSubmission = useMutation(api.packages.updateMySubmission);
  const generateUploadUrl = useMutation(api.packages.generateUploadUrl);
  const saveLogo = useMutation(api.packages.saveLogo);
  const clearLogo = useMutation(api.packages.clearLogo);
  const saveThumbnail = useMutation(api.packages.saveThumbnail);
  const clearThumbnail = useMutation(api.packages.clearThumbnail);
  const previewContent = useAction(api.seoContent.previewDirectoryContent);

  const [componentName, setComponentName] = useState("");
  const [shortDescription, setShortDescription] = useState("");
  const [longDescription, setLongDescription] = useState("");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState("");
  const [demoUrl, setDemoUrl] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [currentLogoUrl, setCurrentLogoUrl] = useState("");
  const [clearExistingLogo, setClearExistingLogo] = useState(false);

  // Only a renamed component is checked, so legacy "Convex" names still save
  const nameChanged =
    componentName.trim() !== (submission?.componentName ?? "").trim();
  const nameBlocked = isConvexNameBlocked(componentName, isAdmin, nameChanged);
  const [thumbnailFile, setThumbnailFile] = useState<File | null>(null);
  const [currentThumbnailUrl, setCurrentThumbnailUrl] = useState("");
  const [clearExistingThumbnail, setClearExistingThumbnail] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // V2 content state
  const [generatedDescription, setGeneratedDescription] = useState("");
  const [generatedUseCases, setGeneratedUseCases] = useState("");
  const [generatedHowItWorks, setGeneratedHowItWorks] = useState("");
  const [readmeIncludedMarkdown, setReadmeIncludedMarkdown] = useState("");
  const [readmeIncludeSource, setReadmeIncludeSource] = useState<
    "markers" | "full" | ""
  >("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [showContentSection, setShowContentSection] = useState(false);

  // Populate form when data loads
  useEffect(() => {
    if (submission) {
      setComponentName(submission.componentName || "");
      setShortDescription(submission.shortDescription || "");
      setLongDescription(submission.longDescription || "");
      setCategory(submission.category || "");
      setTags(submission.tags?.join(", ") || "");
      setDemoUrl(submission.demoUrl || "");
      setVideoUrl(submission.videoUrl || "");
      setCurrentLogoUrl(submission.logoUrl || "");
      setLogoFile(null);
      setClearExistingLogo(false);
      setCurrentThumbnailUrl(submission.thumbnailUrl || "");
      setThumbnailFile(null);
      setClearExistingThumbnail(false);
      setGeneratedDescription(submission.generatedDescription || "");
      setGeneratedUseCases(submission.generatedUseCases || "");
      setGeneratedHowItWorks(submission.generatedHowItWorks || "");
      setReadmeIncludedMarkdown(submission.readmeIncludedMarkdown || "");
      setReadmeIncludeSource(submission.readmeIncludeSource || "");
      setShowContentSection(
        !!(
          submission.generatedDescription ||
          submission.generatedUseCases ||
          submission.generatedHowItWorks ||
          submission.contentModelVersion === 2
        ),
      );
    }
  }, [submission]);

  // ESC closes the edit modal unless a submit is in flight to avoid losing work.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, isSubmitting]);

  const handleGenerateContent = useCallback(async () => {
    if (!submission) return;
    const repoUrl = submission.repositoryUrl;
    const npmUrl = submission.npmUrl;
    const name = componentName || submission.componentName || submission.name;
    const desc = shortDescription || submission.shortDescription || "";

    if (!repoUrl || !npmUrl || !name || !desc) {
      toast.error(
        "Need repo URL, npm URL, component name, and short description to generate content",
      );
      return;
    }

    setIsGenerating(true);
    try {
      const result = await previewContent({
        repositoryUrl: repoUrl,
        npmUrl,
        componentName: name,
        shortDescription: desc,
        source: "profile",
      });
      setGeneratedDescription(result.description);
      setGeneratedUseCases(result.useCases);
      setGeneratedHowItWorks(result.howItWorks);
      if (result.readmeIncludedMarkdown) {
        setReadmeIncludedMarkdown(result.readmeIncludedMarkdown);
      }
      if (result.readmeIncludeSource) {
        setReadmeIncludeSource(result.readmeIncludeSource);
      }
      setShowContentSection(true);
      toast.success("Content generated");
    } catch (err) {
      console.error(err);
      toast.error("Failed to generate content");
    } finally {
      setIsGenerating(false);
    }
  }, [submission, componentName, shortDescription, previewContent]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nameBlocked) return;
    setIsSubmitting(true);
    try {
      await updateSubmission({
        packageId,
        componentName: componentName || undefined,
        shortDescription: shortDescription || undefined,
        longDescription: longDescription || undefined,
        category: category || undefined,
        tags: tags
          ? tags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean)
          : undefined,
        demoUrl: demoUrl || undefined,
        videoUrl: videoUrl || undefined,
        generatedDescription: generatedDescription || undefined,
        generatedUseCases: generatedUseCases || undefined,
        generatedHowItWorks: generatedHowItWorks || undefined,
        readmeIncludedMarkdown: readmeIncludedMarkdown || undefined,
        readmeIncludeSource: readmeIncludeSource || undefined,
      });

      if (clearExistingThumbnail && currentThumbnailUrl && !thumbnailFile) {
        await clearThumbnail({ packageId });
      }

      if (thumbnailFile) {
        const thumbUploadUrl = await generateUploadUrl();
        const thumbRes = await fetch(thumbUploadUrl, {
          method: "POST",
          headers: { "Content-Type": thumbnailFile.type },
          body: thumbnailFile,
        });
        if (!thumbRes.ok) {
          throw new Error("Thumbnail upload failed");
        }
        const { storageId: thumbStorageId } = await thumbRes.json();
        await saveThumbnail({ packageId, storageId: thumbStorageId });
      }

      if (clearExistingLogo && currentLogoUrl && !logoFile) {
        await clearLogo({ packageId });
      }

      if (logoFile) {
        const uploadUrl = await generateUploadUrl();
        const uploadRes = await fetch(uploadUrl, {
          method: "POST",
          headers: { "Content-Type": logoFile.type },
          body: logoFile,
        });

        if (!uploadRes.ok) {
          throw new Error("Logo upload failed");
        }

        const { storageId } = await uploadRes.json();
        await saveLogo({ packageId, storageId });
      }

      toast.success("Submission updated");
      onClose();
    } catch (err) {
      toast.error("Failed to update submission");
      console.error(err);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!submission) {
    return (
      <div
        className="fixed inset-0 flex items-start justify-center pt-12 p-4 overflow-y-auto"
        style={{ zIndex: 2147483647 }}
      >
        <div
          className="fixed inset-0 bg-black/40 backdrop-blur-sm"
          onClick={onClose}
        />
        <div className="relative w-full max-w-lg p-6 rounded-lg bg-white border border-border shadow-lg">
          <div className="flex justify-center py-8">
            <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-button"></div>
          </div>
        </div>
      </div>
    );
  }

  const canGenerate = !!(
    submission.repositoryUrl &&
    submission.npmUrl &&
    (componentName || submission.componentName) &&
    (shortDescription || submission.shortDescription)
  );

  return (
    <div
      className="fixed inset-0 flex items-start justify-center pt-6 p-4 overflow-y-auto"
      style={{ zIndex: 2147483647 }}
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-2xl p-6 rounded-lg bg-white border border-border shadow-lg my-4">
        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1 rounded-full text-text-secondary hover:bg-bg-hover transition-colors"
        >
          <X size={20} />
        </button>

        <h2 className="text-lg font-medium text-text-primary mb-1">
          Edit Submission
        </h2>
        <p className="text-xs text-text-secondary mb-4">{submission.name}</p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-text-primary mb-1">
              Component Name
            </label>
            <input
              type="text"
              value={componentName}
              onChange={(e) => setComponentName(e.target.value)}
              placeholder="Component Name"
              aria-invalid={nameBlocked && isAdmin === false}
              aria-describedby={nameBlocked ? CONVEX_NAME_NOTICE_ID : undefined}
              className={`w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none focus:border-button focus:ring-2 focus:ring-button/20 ${
                nameBlocked && isAdmin === false ? BLOCKED_NAME_INPUT_CLASS : ""
              }`}
            />
            <ConvexNameNotice
              name={componentName}
              isAdmin={isAdmin}
              onApply={setComponentName}
              enforce={nameChanged}
            />
            <p className="text-xs text-text-tertiary mt-1">
              Human-readable display name
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-text-primary mb-1">
              Short Description
            </label>
            <textarea
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              placeholder="Brief description shown on cards (200 chars max)"
              rows={2}
              maxLength={200}
              className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none focus:border-button focus:ring-2 focus:ring-button/20 resize-none"
            />
          </div>

          {/* Long Description (v1, shown when no v2 content exists) */}
          {!showContentSection && (
            <div>
              <label className="block text-sm font-medium text-text-primary mb-1">
                Long Description
              </label>
              <textarea
                value={longDescription}
                onChange={(e) => setLongDescription(e.target.value)}
                placeholder="Full description (Markdown supported)"
                rows={4}
                className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none focus:border-button focus:ring-2 focus:ring-button/20 resize-none"
              />
            </div>
          )}

          {/* Generate Content Section */}
          <div className="border-t border-border pt-4">
            <div className="flex items-center justify-between mb-3">
              <label className="text-sm font-medium text-text-primary">
                Component Directory Content
              </label>
              <button
                type="button"
                onClick={handleGenerateContent}
                disabled={!canGenerate || isGenerating || isSubmitting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-full bg-button text-white hover:bg-button-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {isGenerating ? (
                  <>
                    <SpinnerGap size={14} className="animate-spin" />
                    Generating...
                  </>
                ) : showContentSection ? (
                  <>
                    <Lightning size={14} />
                    Regenerate Content
                  </>
                ) : (
                  <>
                    <Lightning size={14} />
                    Generate Content
                  </>
                )}
              </button>
            </div>

            {!canGenerate && (
              <p className="text-xs text-text-tertiary mb-2">
                Requires a repository URL, npm URL, component name, and short
                description.
              </p>
            )}

            {showContentSection && (
              <div className="space-y-4">
                {/* Description */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-text-primary mb-1">
                    <PencilSimple size={12} /> Description
                  </label>
                  <textarea
                    value={generatedDescription}
                    onChange={(e) => setGeneratedDescription(e.target.value)}
                    disabled={isSubmitting}
                    rows={3}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none transition-all disabled:opacity-50 focus:border-button focus:ring-2 focus:ring-button/20 resize-none"
                  />
                </div>

                {/* Use Cases */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-text-primary mb-1">
                    <PencilSimple size={12} /> Use Cases
                  </label>
                  <textarea
                    value={generatedUseCases}
                    onChange={(e) => setGeneratedUseCases(e.target.value)}
                    disabled={isSubmitting}
                    rows={4}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none transition-all disabled:opacity-50 focus:border-button focus:ring-2 focus:ring-button/20 resize-none"
                  />
                  {generatedUseCases && (
                    <div className="mt-1 rounded border border-border bg-bg-primary p-2">
                      <p className="text-[10px] uppercase tracking-wider text-text-tertiary mb-1">
                        Preview
                      </p>
                      <div className="markdown-body markdown-body-compact">
                        <Markdown>{generatedUseCases}</Markdown>
                      </div>
                    </div>
                  )}
                </div>

                {/* How it Works */}
                <div>
                  <label className="flex items-center gap-1.5 text-xs font-medium text-text-primary mb-1">
                    <PencilSimple size={12} /> How it Works
                  </label>
                  <textarea
                    value={generatedHowItWorks}
                    onChange={(e) => setGeneratedHowItWorks(e.target.value)}
                    disabled={isSubmitting}
                    rows={4}
                    className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none transition-all disabled:opacity-50 focus:border-button focus:ring-2 focus:ring-button/20 resize-none"
                  />
                  {generatedHowItWorks && (
                    <div className="mt-1 rounded border border-border bg-bg-primary p-2">
                      <p className="text-[10px] uppercase tracking-wider text-text-tertiary mb-1">
                        Preview
                      </p>
                      <div className="markdown-body markdown-body-compact">
                        <Markdown>{generatedHowItWorks}</Markdown>
                      </div>
                    </div>
                  )}
                </div>

                {/* README Include Preview */}
                {readmeIncludedMarkdown && (
                  <div>
                    <label className="text-xs font-medium text-text-primary mb-1 block">
                      README Preview
                    </label>
                    <p className="text-xs text-text-secondary bg-blue-50 border border-blue-100 rounded px-2 py-1 mb-2">
                      {readmeIncludeSource === "markers"
                        ? 'Content from the "<!-- START: Include on https://convex.dev/components -->" section in the README.'
                        : "No include markers found in README. Showing full README content."}
                    </p>
                    <div className="rounded-lg border border-border bg-bg-primary p-3 max-h-48 overflow-y-auto">
                      <div className="markdown-body markdown-body-compact">
                        <Markdown>{readmeIncludedMarkdown}</Markdown>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-text-primary mb-1">
              Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none focus:border-button focus:ring-2 focus:ring-button/20"
            >
              <option value="">Select a category</option>
              {categories
                ?.filter((cat) => !cat.derived)
                .map((cat) => (
                  <option key={cat.category} value={cat.category}>
                    {cat.label}
                  </option>
                ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-text-primary mb-1">
              Tags
            </label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="ai, realtime, database (comma separated)"
              className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none focus:border-button focus:ring-2 focus:ring-button/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-primary mb-1">
              Demo URL
            </label>
            <input
              type="url"
              value={demoUrl}
              onChange={(e) => setDemoUrl(e.target.value)}
              placeholder="https://demo.example.com"
              className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none focus:border-button focus:ring-2 focus:ring-button/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-primary mb-1">
              Video URL
            </label>
            <input
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="https://youtube.com/watch?v=..."
              className="w-full px-3 py-2 rounded-lg border border-border bg-bg-primary text-text-primary text-sm outline-none focus:border-button focus:ring-2 focus:ring-button/20"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-text-primary mb-1">
              Logo
            </label>
            <div className="rounded-lg border border-border bg-bg-primary p-3 space-y-3">
              {currentLogoUrl && !clearExistingLogo && !logoFile && (
                <div className="flex items-center gap-3">
                  <img
                    src={currentLogoUrl}
                    alt={`${submission.name} logo`}
                    className="h-14 w-14 rounded border border-border bg-white object-contain p-2"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setLogoFile(null);
                      setClearExistingLogo(true);
                    }}
                    disabled={isSubmitting}
                    className="px-3 py-1.5 rounded-full text-xs font-normal border border-border text-text-secondary hover:bg-bg-hover transition-colors disabled:opacity-50"
                  >
                    Remove current logo
                  </button>
                </div>
              )}

              {clearExistingLogo && !logoFile && (
                <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-white px-3 py-2">
                  <p className="text-xs text-text-secondary">
                    Current logo will be removed when you save.
                  </p>
                  <button
                    type="button"
                    onClick={() => setClearExistingLogo(false)}
                    disabled={isSubmitting}
                    className="px-3 py-1.5 rounded-full text-xs font-normal border border-border text-text-secondary hover:bg-bg-hover transition-colors disabled:opacity-50"
                  >
                    Keep logo
                  </button>
                </div>
              )}

              <input
                type="file"
                accept="image/png,image/webp,image/svg+xml"
                onChange={(e) => {
                  const nextFile = e.target.files?.[0] || null;
                  setLogoFile(nextFile);
                  if (nextFile) {
                    setClearExistingLogo(false);
                  }
                }}
                disabled={isSubmitting}
                className="w-full text-sm text-text-secondary file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-medium file:bg-bg-secondary file:text-text-primary hover:file:bg-bg-hover"
              />

              {logoFile && (
                <p className="text-xs text-text-secondary">
                  Selected logo:{" "}
                  <span className="text-text-primary">{logoFile.name}</span>
                </p>
              )}

              <p className="text-xs text-text-tertiary">
                PNG, WebP, or SVG. Auto thumbnail generation only runs when you
                have not uploaded your own thumbnail.
              </p>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-text-primary mb-1">
              Component Thumbnail
            </label>
            <div className="rounded-lg border border-border bg-bg-primary p-3 space-y-3">
              {currentThumbnailUrl &&
                !clearExistingThumbnail &&
                !thumbnailFile && (
                  <div className="flex items-center gap-3">
                    <img
                      src={currentThumbnailUrl}
                      alt={`${submission.name} thumbnail`}
                      className="h-[45px] w-20 rounded border border-border bg-white object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setThumbnailFile(null);
                        setClearExistingThumbnail(true);
                      }}
                      disabled={isSubmitting}
                      className="px-3 py-1.5 rounded-full text-xs font-normal border border-border text-text-secondary hover:bg-bg-hover transition-colors disabled:opacity-50"
                    >
                      Remove current thumbnail
                    </button>
                  </div>
                )}

              {clearExistingThumbnail && !thumbnailFile && (
                <div className="flex items-center justify-between gap-3 rounded-md border border-border bg-white px-3 py-2">
                  <p className="text-xs text-text-secondary">
                    Current thumbnail will be removed when you save.
                  </p>
                  <button
                    type="button"
                    onClick={() => setClearExistingThumbnail(false)}
                    disabled={isSubmitting}
                    className="px-3 py-1.5 rounded-full text-xs font-normal border border-border text-text-secondary hover:bg-bg-hover transition-colors disabled:opacity-50"
                  >
                    Keep thumbnail
                  </button>
                </div>
              )}

              <input
                type="file"
                accept="image/webp,image/png,image/jpeg,.webp,.png,.jpg,.jpeg"
                onChange={(e) => {
                  const nextFile = e.target.files?.[0] || null;
                  if (!nextFile) {
                    setThumbnailFile(null);
                    return;
                  }
                  if (!THUMBNAIL_ALLOWED_TYPES.includes(nextFile.type)) {
                    toast.error("Only .webp, .png, and .jpg files are allowed");
                    e.target.value = "";
                    return;
                  }
                  if (nextFile.size > THUMBNAIL_MAX_BYTES) {
                    toast.error("Thumbnail must be under 3MB");
                    e.target.value = "";
                    return;
                  }
                  setThumbnailFile(nextFile);
                  setClearExistingThumbnail(false);
                }}
                disabled={isSubmitting}
                className="w-full text-sm text-text-secondary file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-medium file:bg-bg-secondary file:text-text-primary hover:file:bg-bg-hover"
              />

              {thumbnailFile && (
                <p className="text-xs text-text-secondary">
                  Selected thumbnail:{" "}
                  <span className="text-text-primary">{thumbnailFile.name}</span>
                </p>
              )}

              <p className="text-xs text-text-tertiary">
                16:9, 1536x864 recommended. .webp, .png, or .jpg, max 3MB. Your
                upload will not be replaced by auto or manual thumbnail
                generation.
              </p>
            </div>
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 px-4 py-2 rounded-full text-sm font-normal border border-border text-text-secondary hover:bg-bg-hover transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || nameBlocked}
              className="flex-1 px-4 py-2 rounded-full text-sm font-normal bg-button text-white hover:bg-button-hover transition-colors disabled:opacity-50"
            >
              {isSubmitting ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// API Usage Guide modal
function ApiUsageModal({ onClose }: { onClose: () => void }) {
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  // ESC closes the API usage modal.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const endpoints = [
    {
      name: "Search components",
      method: "GET",
      path: "/api/components/search?q=auth",
      description:
        "Search by name, description, category, or tags. Supports pagination.",
    },
    {
      name: "Get component",
      method: "GET",
      path: "/api/components/detail?slug=agent",
      description:
        "Full component profile with install command, docs, and metadata.",
    },
    {
      name: "Install command",
      method: "GET",
      path: "/api/components/install?slug=agent",
      description: "Get the install command for any package manager.",
    },
    {
      name: "Categories",
      method: "GET",
      path: "/api/components/categories",
      description: "List all categories with component counts.",
    },
    {
      name: "Component docs",
      method: "GET",
      path: "/api/components/docs?slug=agent",
      description: "Get markdown, llms.txt, and directory page URLs.",
    },
    {
      name: "API info",
      method: "GET",
      path: "/api/components/info",
      description: "Endpoint directory with auth and rate limit details.",
    },
  ];

  const handleCopy = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 2000);
    } catch {
      /* noop */
    }
  };

  return (
    <div
      className="fixed inset-0 flex items-start justify-center pt-8 p-4 overflow-y-auto"
      style={{ zIndex: 2147483647 }}
    >
      <div
        className="fixed inset-0 bg-black/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className="relative w-full max-w-2xl rounded-lg bg-white border border-border shadow-lg my-4">
        <div className="flex items-center justify-between p-5 border-b border-border">
          <div>
            <h2 className="text-lg font-medium text-text-primary">
              Components REST API
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Programmatic access to the Convex Components Directory
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-full text-text-secondary hover:bg-bg-hover transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-5 space-y-6 max-h-[70vh] overflow-y-auto">
          {/* What it does */}
          <div>
            <h3 className="text-sm font-medium text-text-primary mb-2">
              What you can do
            </h3>
            <ul className="space-y-1.5 text-xs text-text-secondary">
              <li className="flex items-start gap-2">
                <CheckCircle
                  size={14}
                  className="text-green-600 mt-0.5 shrink-0"
                />
                Search and discover approved Convex components
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle
                  size={14}
                  className="text-green-600 mt-0.5 shrink-0"
                />
                Get install commands for any package manager
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle
                  size={14}
                  className="text-green-600 mt-0.5 shrink-0"
                />
                Fetch component metadata, docs links, and trust signals
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle
                  size={14}
                  className="text-green-600 mt-0.5 shrink-0"
                />
                Feed to coding agents, automate dependency discovery, build
                tooling
              </li>
            </ul>
          </div>

          {/* Authentication */}
          <div>
            <h3 className="text-sm font-medium text-text-primary mb-2">
              Authentication
            </h3>
            <p className="text-xs text-text-secondary mb-2">
              Pass your API key as a Bearer token. Anonymous access works at
              lower rate limits.
            </p>
            <div className="rounded-md bg-[#1a1a1a] px-3 py-2">
              <code className="text-xs text-gray-300">
                Authorization: Bearer YOUR_API_KEY
              </code>
            </div>
          </div>

          {/* Rate limits */}
          <div>
            <h3 className="text-sm font-medium text-text-primary mb-2">
              Rate limits
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs font-medium text-text-primary">
                  With API key
                </p>
                <p className="text-lg font-medium text-text-primary mt-1">
                  100{" "}
                  <span className="text-xs font-normal text-text-secondary">
                    req/min
                  </span>
                </p>
              </div>
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs font-medium text-text-primary">
                  Anonymous
                </p>
                <p className="text-lg font-medium text-text-primary mt-1">
                  10{" "}
                  <span className="text-xs font-normal text-text-secondary">
                    req/min
                  </span>
                </p>
              </div>
            </div>
          </div>

          {/* Endpoints */}
          <div>
            <h3 className="text-sm font-medium text-text-primary mb-2">
              Endpoints
            </h3>
            <div className="space-y-2">
              {endpoints.map((ep, idx) => {
                const curlCmd = `curl -H "Authorization: Bearer YOUR_KEY" "https://www.convex.dev${ep.path}"`;
                return (
                  <div
                    key={idx}
                    className="rounded-lg border border-border p-3"
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-text-primary">
                        {ep.name}
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-bg-secondary text-text-secondary">
                        {ep.method}
                      </span>
                    </div>
                    <p className="text-xs text-text-secondary mb-2">
                      {ep.description}
                    </p>
                    <div className="flex items-center gap-1.5 rounded-md bg-[#1a1a1a] px-2.5 py-1.5">
                      <code className="flex-1 text-[11px] text-gray-300 overflow-x-auto whitespace-nowrap">
                        {curlCmd}
                      </code>
                      <button
                        onClick={() => handleCopy(curlCmd, idx)}
                        className="shrink-0 p-1 rounded hover:bg-white/10 transition-colors"
                      >
                        {copiedIdx === idx ? (
                          <Check size={12} className="text-green-400" />
                        ) : (
                          <Copy size={12} className="text-gray-400" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Also available */}
          <div>
            <h3 className="text-sm font-medium text-text-primary mb-2">
              Also available
            </h3>
            <p className="text-xs text-text-secondary mb-2">
              For LLM consumption, the directory also publishes these content
              endpoints (no API key required):
            </p>
            <ul className="space-y-1 text-xs">
              <li>
                <a
                  href="https://www.convex.dev/components/llms.txt"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-button hover:underline"
                >
                  /components/llms.txt
                </a>
                <span className="text-text-secondary ml-1.5">
                  Full directory index for LLMs
                </span>
              </li>
              <li>
                <a
                  href="https://www.convex.dev/components/components.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-button hover:underline"
                >
                  /components/components.md
                </a>
                <span className="text-text-secondary ml-1.5">
                  Markdown index grouped by category
                </span>
              </li>
            </ul>
          </div>
        </div>

        <div className="p-4 border-t border-border">
          <button
            onClick={onClose}
            className="w-full px-4 py-2 rounded-full text-sm font-normal border border-border text-text-secondary hover:bg-bg-hover transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// Submission card component
function SubmissionCard({
  submission,
  onRequestRefresh,
  onViewNotes,
  onEdit,
  basePath,
}: {
  submission: {
    _id: Id<"packages">;
    name: string;
    componentName?: string;
    slug?: string;
    reviewStatus?: string;
    visibility?: string;
    submittedAt: number;
    thumbnailUrl?: string;
    shortDescription?: string;
    category?: string;
    unreadAdminReplies: number;
    submittedShortDescription?: string;
    submittedLongDescription?: string;
    hasRepositoryUrl: boolean;
  };
  onRequestRefresh: (id: Id<"packages">, name: string) => void;
  onViewNotes: (id: Id<"packages">, name: string) => void;
  onEdit: (id: Id<"packages">) => void;
  basePath: string;
}) {
  const [showOriginalText, setShowOriginalText] = useState(false);
  const [hashHighlight, setHashHighlight] = useState(false);
  const [isRefreshingReadme, setIsRefreshingReadme] = useState(false);
  const [readmeCooldown, setReadmeCooldown] = useState(false);
  const refreshMyReadme = useMutation(api.packages.refreshMyReadme);
  const cardRef = useRef<HTMLDivElement>(null);
  const displayName = submission.componentName || submission.name;
  const submittedDate = new Date(submission.submittedAt).toLocaleDateString(
    "en-US",
    {
      year: "numeric",
      month: "short",
      day: "numeric",
    },
  );
  const hasOriginalText =
    submission.submittedShortDescription || submission.submittedLongDescription;

  // Scroll into view + ring highlight when arriving via #pkg-<id> hash.
  // Confined to one-time DOM sync based on URL hash.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const targetHash = `#pkg-${submission._id}`;
    if (window.location.hash !== targetHash) return;
    const el = cardRef.current;
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    setHashHighlight(true);
    const timeout = window.setTimeout(() => setHashHighlight(false), 2000);
    return () => window.clearTimeout(timeout);
  }, [submission._id]);

  // Pull the latest README from GitHub or GitLab. Server enforces ownership and a
  // per-user rate limit; the local cooldown just prevents rapid re-clicks.
  const handleRefreshReadme = async () => {
    if (isRefreshingReadme || readmeCooldown) return;
    setIsRefreshingReadme(true);
    try {
      await refreshMyReadme({ packageId: submission._id });
      toast.success("README refresh started. It may take a moment to update.");
      setReadmeCooldown(true);
      window.setTimeout(() => setReadmeCooldown(false), 60_000);
    } catch (err) {
      toast.error(
        err instanceof ConvexError
          ? String(err.data)
          : "Failed to refresh README",
      );
    } finally {
      setIsRefreshingReadme(false);
    }
  };

  // Show View button when approved AND visible (consistent with admin dashboard)
  const canViewDetail =
    submission.slug &&
    submission.reviewStatus === "approved" &&
    (!submission.visibility || submission.visibility === "visible");

  return (
    <div
      ref={cardRef}
      id={`pkg-${submission._id}`}
      className={`border rounded-lg bg-white p-4 transition-colors ${
        hashHighlight
          ? "border-[#E05C35] ring-2 ring-[#E05C35]"
          : "border-border hover:border-border-hover"
      }`}
    >
      <div className="flex gap-4">
        {/* Thumbnail */}
        <div className="w-20 h-12 flex-shrink-0 rounded bg-bg-secondary overflow-hidden">
          {submission.thumbnailUrl ? (
            <img
              src={submission.thumbnailUrl}
              alt={displayName}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-text-tertiary">
              <Package size={20} />
            </div>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <div>
              {canViewDetail ? (
                <a
                  href={`${basePath}/${submission.slug}`}
                  className="text-sm font-medium text-text-primary hover:text-button transition-colors"
                >
                  {displayName}
                </a>
              ) : (
                <span className="text-sm font-medium text-text-primary">
                  {displayName}
                </span>
              )}
              <p className="text-xs text-text-tertiary mt-0.5">
                Submitted {submittedDate}
              </p>
            </div>

            {/* Status badges */}
            <div className="flex items-center gap-2 flex-shrink-0 flex-wrap justify-end">
              <StatusBadge status={submission.reviewStatus} />
              <VisibilityBadge visibility={submission.visibility} />
            </div>
          </div>

          {/* Description */}
          {submission.shortDescription && (
            <p className="text-xs text-text-secondary mt-2 line-clamp-2">
              {submission.shortDescription}
            </p>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <button
              onClick={() => onEdit(submission._id)}
              className="inline-flex items-center gap-1 px-3 py-1 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
            >
              <PencilSimple size={14} />
              Edit
            </button>
            {submission.hasRepositoryUrl && (
              <button
                onClick={handleRefreshReadme}
                disabled={isRefreshingReadme || readmeCooldown}
                title={
                  readmeCooldown
                    ? "README refresh requested. Wait a minute before trying again."
                    : "Fetch the latest README from the repository (limited to 3 per 10 minutes)"
                }
                className="inline-flex items-center gap-1 px-3 py-1 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <ArrowsClockwise
                  size={14}
                  className={isRefreshingReadme ? "animate-spin" : ""}
                />
                {isRefreshingReadme ? "Updating..." : "Update README"}
              </button>
            )}
            <button
              onClick={() => onRequestRefresh(submission._id, displayName)}
              className="inline-flex items-center gap-1 px-3 py-1 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
            >
              <ChatCircleText size={14} />
              Send Request
            </button>
            <button
              onClick={() => onViewNotes(submission._id, displayName)}
              className="relative inline-flex items-center gap-1 px-3 py-1 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
            >
              <Bell size={14} />
              Messages
              {submission.unreadAdminReplies > 0 && (
                <span className="absolute -top-1.5 -right-1.5 flex items-center justify-center w-4 h-4 text-[10px] font-bold rounded-full bg-green-500 text-white">
                  {submission.unreadAdminReplies > 9
                    ? "9+"
                    : submission.unreadAdminReplies}
                </span>
              )}
            </button>
            {canViewDetail && (
              <a
                href={`${basePath}/${submission.slug}`}
                className="inline-flex items-center gap-1 px-3 py-1 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
              >
                <Eye size={14} />
                View
              </a>
            )}
          </div>

          {/* Badge snippet for README - show when slug exists */}
          {submission.slug && <BadgeSnippet slug={submission.slug} />}

          {/* Original submitted text toggle */}
          {hasOriginalText && (
            <div className="mt-3 pt-3 border-t border-border/50">
              <button
                onClick={() => setShowOriginalText(!showOriginalText)}
                className="inline-flex items-center gap-1.5 text-xs text-text-secondary hover:text-text-primary transition-colors"
              >
                <CaretDown
                  size={12}
                  className={`transition-transform ${showOriginalText ? "rotate-180" : ""}`}
                />
                Original Submitted Text
              </button>
              {showOriginalText && (
                <div className="mt-2 space-y-2 p-3 rounded-lg bg-bg-secondary/50 border border-border/50">
                  {submission.submittedShortDescription && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-text-tertiary mb-0.5">
                        Short Description
                      </p>
                      <p className="text-xs text-text-secondary">
                        {submission.submittedShortDescription}
                      </p>
                    </div>
                  )}
                  {submission.submittedLongDescription && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wider text-text-tertiary mb-0.5">
                        Long Description
                      </p>
                      <p className="text-xs text-text-secondary whitespace-pre-wrap">
                        {submission.submittedLongDescription}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function Profile() {
  const basePath = useBasePath();
  const { isAuthenticated, isLoading: authLoading, signIn } = useAuth();
  const user = useQuery(api.auth.loggedInUser);
  const submissions = useQuery(
    api.packages.getMySubmissions,
    isAuthenticated ? {} : "skip",
  );
  const apiAccessStatus = useQuery(
    api.apiKeys.getMyApiAccessStatus,
    isAuthenticated ? {} : "skip",
  );
  const apiKeyInfo = useQuery(
    api.apiKeys.getMyApiKey,
    isAuthenticated ? {} : "skip",
  );
  const generateApiKeyMutation = useMutation(api.apiKeys.generateApiKey);
  const revokeApiKeyMutation = useMutation(api.apiKeys.revokeApiKey);

  // Modal state for request
  const [requestModal, setRequestModal] = useState<{
    packageId: Id<"packages">;
    packageName: string;
  } | null>(null);

  // Modal state for viewing notes
  const [notesModal, setNotesModal] = useState<{
    packageId: Id<"packages">;
    packageName: string;
  } | null>(null);

  // API key state
  const [showApiUsageModal, setShowApiUsageModal] = useState(false);
  const [showRevokeConfirm, setShowRevokeConfirm] = useState(false);
  const [newlyGeneratedKey, setNewlyGeneratedKey] = useState<string | null>(
    null,
  );
  const [apiKeyLoading, setApiKeyLoading] = useState(false);
  const [keyCopied, setKeyCopied] = useState(false);

  const handleGenerateApiKey = async () => {
    setApiKeyLoading(true);
    try {
      const key = await generateApiKeyMutation();
      setNewlyGeneratedKey(key);
      toast.success("API key generated");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to generate API key",
      );
    } finally {
      setApiKeyLoading(false);
    }
  };

  const handleRevokeApiKey = async () => {
    setApiKeyLoading(true);
    try {
      await revokeApiKeyMutation();
      setShowRevokeConfirm(false);
      setNewlyGeneratedKey(null);
      toast.success("API key revoked");
    } catch {
      toast.error("Failed to revoke API key");
    } finally {
      setApiKeyLoading(false);
    }
  };

  const handleCopyKey = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setKeyCopied(true);
      setTimeout(() => setKeyCopied(false), 2000);
    } catch {
      /* noop */
    }
  };

  // Loading state
  if (authLoading) {
    return (
      <div className="min-h-screen bg-bg-primary">
        <Header />
        <div className="flex items-center justify-center py-24">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-button"></div>
        </div>
      </div>
    );
  }

  // Not authenticated
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-bg-primary">
        <Header />
        <div className="max-w-2xl mx-auto px-4 py-12">
          <div className="text-center py-12">
            <Package size={48} className="mx-auto text-text-tertiary mb-4" />
            <h1 className="text-xl font-medium text-text-primary mb-2">
              Sign in to view your profile
            </h1>
            <p className="text-sm text-text-secondary mb-6">
              View and manage your component submissions.
            </p>
            <button
              onClick={() => {
                // Save current path to return after sign-in
                localStorage.setItem(
                  "authReturnPath",
                  window.location.pathname,
                );
                signIn();
              }}
              className="px-6 py-2.5 rounded-full text-sm font-normal bg-button text-white hover:bg-button-hover transition-colors"
            >
              Sign In
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg-primary">
      <Header />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {/* Page title with submit CTA */}
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-xl font-medium text-text-primary">
            Component Submissions
          </h1>
          <a
            href={`${basePath}/submit`}
            className="inline-flex items-center gap-1 px-4 py-2 text-sm rounded-full bg-button text-white hover:bg-button-hover transition-colors"
          >
            <Plus size={16} />
            Submit New
          </a>
        </div>

        {/* Profile info */}
        <div className="flex items-center gap-4 mb-8">
          <div className="w-12 h-12 rounded-full bg-button text-white flex items-center justify-center text-lg font-medium">
            {user?.email?.[0]?.toUpperCase() || "U"}
          </div>
          <div>
            <h1 className="text-lg font-medium text-text-primary">
              My Profile
            </h1>
            <p className="text-sm text-text-secondary">{user?.email}</p>
          </div>
        </div>

        {/* Submissions section */}
        <div>
          {/* Loading */}
          {submissions === undefined && (
            <div className="text-center py-8">
              <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-button mx-auto"></div>
            </div>
          )}

          {/* Empty state */}
          {submissions && submissions.length === 0 && (
            <div className="text-center py-12 border border-dashed border-border rounded-lg">
              <Package size={32} className="mx-auto text-text-tertiary mb-3" />
              <p className="text-sm text-text-secondary mb-4">
                You haven't submitted any components yet.
              </p>
              <a
                href={`${basePath}/submit?submit=true`}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-full text-sm font-normal bg-button text-white hover:bg-button-hover transition-colors"
              >
                Submit Your First Component
              </a>
            </div>
          )}

          {/* Submissions list */}
          {submissions && submissions.length > 0 && (
            <div className="space-y-3">
              {submissions.map((submission) => (
                <SubmissionCard
                  key={submission._id}
                  submission={submission}
                  basePath={basePath}
                  onRequestRefresh={(id, name) =>
                    setRequestModal({ packageId: id, packageName: name })
                  }
                  onViewNotes={(id, name) =>
                    setNotesModal({ packageId: id, packageName: name })
                  }
                  onEdit={(id) => {
                    navigate(`${basePath}/profile/edit/${id}`);
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* API Access Section (only visible when globally enabled AND user has been granted access) */}
        {apiAccessStatus?.globalEnabled && apiAccessStatus?.userGranted && (
          <div className="mt-12 pt-6 border-t border-border">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Key size={18} className="text-text-primary" />
                <h3 className="text-sm font-medium text-text-primary">
                  API Access
                </h3>
              </div>
              <button
                onClick={() => setShowApiUsageModal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
              >
                <Info size={14} />
                How to use the API
              </button>
            </div>

            <div className="p-4 rounded-lg border border-border bg-white">
              {/* Newly generated key (shown once) */}
              {newlyGeneratedKey && (
                <div className="mb-4 p-3 rounded-lg border border-green-200 bg-green-50">
                  <p className="text-xs font-medium text-green-800 mb-1.5">
                    Your API key has been generated. Copy it now. You will not
                    see it again.
                  </p>
                  <div className="flex items-center gap-2 rounded-md bg-[#1a1a1a] px-3 py-2">
                    <code className="flex-1 text-sm text-green-300 font-mono overflow-x-auto whitespace-nowrap">
                      {newlyGeneratedKey}
                    </code>
                    <button
                      onClick={() => handleCopyKey(newlyGeneratedKey)}
                      className="shrink-0 p-1 rounded hover:bg-white/10 transition-colors"
                    >
                      {keyCopied ? (
                        <Check size={14} className="text-green-400" />
                      ) : (
                        <Copy size={14} className="text-gray-400" />
                      )}
                    </button>
                  </div>
                  <button
                    onClick={() => setNewlyGeneratedKey(null)}
                    className="mt-2 text-xs text-green-700 hover:text-green-900 transition-colors"
                  >
                    I have copied my key
                  </button>
                </div>
              )}

              {apiKeyInfo ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-text-primary font-mono">
                        {apiKeyInfo.keyPrefix}
                      </p>
                      <p className="text-xs text-text-secondary mt-0.5">
                        Created{" "}
                        {new Date(apiKeyInfo.createdAt).toLocaleDateString(
                          "en-US",
                          { year: "numeric", month: "short", day: "numeric" },
                        )}
                        {apiKeyInfo.lastUsedAt && (
                          <>
                            {" "}
                            &middot; Last used{" "}
                            {new Date(apiKeyInfo.lastUsedAt).toLocaleDateString(
                              "en-US",
                              { month: "short", day: "numeric" },
                            )}
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border bg-green-500/10 text-green-600 border-green-500/20">
                        Active
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 text-xs text-text-secondary">
                    <span className="flex items-center gap-1">
                      <Terminal size={12} />
                      {apiKeyInfo.requestCount.toLocaleString()} requests
                    </span>
                    <span>100 req/min limit</span>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-border/50">
                    <button
                      onClick={() => setShowApiUsageModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover hover:text-text-primary transition-colors"
                    >
                      <Terminal size={14} />
                      View endpoints
                    </button>
                    {showRevokeConfirm ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-text-secondary">
                          Revoke this key?
                        </span>
                        <button
                          onClick={handleRevokeApiKey}
                          disabled={apiKeyLoading}
                          className="px-3 py-1.5 text-xs rounded-full border border-red-200 text-red-600 hover:bg-red-50 transition-colors disabled:opacity-50"
                        >
                          {apiKeyLoading ? "Revoking..." : "Yes, revoke"}
                        </button>
                        <button
                          onClick={() => setShowRevokeConfirm(false)}
                          className="px-3 py-1.5 text-xs rounded-full border border-border text-text-secondary hover:bg-bg-hover transition-colors"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setShowRevokeConfirm(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-full border border-red-200 text-red-600 hover:bg-red-50 transition-colors"
                      >
                        <ArrowsClockwise size={14} />
                        Revoke and regenerate
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="text-center py-4">
                  <Key size={28} className="mx-auto text-text-tertiary mb-2" />
                  <p className="text-sm text-text-secondary mb-1">
                    Generate an API key to access the Components REST API
                  </p>
                  <p className="text-xs text-text-tertiary mb-4">
                    Search components, get install commands, and fetch metadata
                    programmatically. Useful for coding agents, CI pipelines,
                    and custom tooling.
                  </p>
                  <button
                    onClick={handleGenerateApiKey}
                    disabled={apiKeyLoading}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm rounded-full bg-button text-white hover:bg-button-hover transition-colors disabled:opacity-50"
                  >
                    {apiKeyLoading ? (
                      <>
                        <SpinnerGap size={16} className="animate-spin" />
                        Generating...
                      </>
                    ) : (
                      <>
                        <Key size={16} />
                        Generate API Key
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Status and Visibility Guide */}
        <div className="mt-12 pt-6 border-t border-border">
          <h3 className="text-sm font-medium text-text-primary mb-3">
            Status Guide
          </h3>
          <ul className="space-y-2 text-xs mb-6">
            <li className="flex items-center gap-2">
              <StatusBadge status="pending" />
              <span className="text-text-secondary">
                Awaiting initial review
              </span>
            </li>
            <li className="flex items-center gap-2">
              <StatusBadge status="in_review" />
              <span className="text-text-secondary">
                Currently being evaluated
              </span>
            </li>
            <li className="flex items-center gap-2">
              <StatusBadge status="approved" />
              <span className="text-text-secondary">Ready to be featured</span>
            </li>
            <li className="flex items-center gap-2">
              <StatusBadge status="changes_requested" />
              <span className="text-text-secondary">
                Needs updates before approval
              </span>
            </li>
            <li className="flex items-center gap-2">
              <StatusBadge status="rejected" />
              <span className="text-text-secondary">
                Does not meet requirements
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border bg-amber-500/10 text-amber-600 border-amber-500/20">
                <Star size={14} weight="fill" />
                Featured
              </span>
              <span className="text-text-secondary">
                Highlighted on convex.dev/components
              </span>
            </li>
          </ul>

          <h3 className="text-sm font-medium text-text-primary mb-3">
            Visibility Guide
          </h3>
          <ul className="space-y-2 text-xs">
            <li className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border bg-green-500/10 text-green-600 border-green-500/20">
                <Eye size={14} />
                Visible
              </span>
              <span className="text-text-secondary">
                Shown in directory (if approved)
              </span>
            </li>
            <li className="flex items-center gap-2">
              <VisibilityBadge visibility="hidden" />
              <span className="text-text-secondary">
                Temporarily hidden from directory
              </span>
            </li>
          </ul>

          <h3 className="text-sm font-medium text-text-primary mb-3 mt-6">
            Badges
          </h3>
          <ul className="space-y-2 text-xs">
            <li className="flex items-center gap-2">
              <span
                className="inline-flex items-center gap-0.5 text-xs font-medium px-2 py-0.5 rounded-full"
                style={{
                  backgroundColor: "rgb(203, 237, 182)",
                  color: "rgb(34, 137, 9)",
                }}
              >
                Convex Verified
              </span>
              <span className="text-text-secondary">
                Reviewed and verified by the Convex team
              </span>
            </li>
            <li className="flex items-center gap-2">
              <span
                className="inline-flex items-center gap-0.5 text-xs font-medium px-2 py-0.5 rounded-full"
                style={{ backgroundColor: "#E9DDC2", color: "rgb(87, 74, 48)" }}
              >
                Community
              </span>
              <span className="text-text-secondary">
                Submitted by a community member
              </span>
            </li>
          </ul>
        </div>

        {/* Account help section */}
        <div className="mt-12 pt-6 border-t border-border">
          <h3 className="text-sm font-medium text-text-primary mb-3">
            Need help?
          </h3>
          <div className="p-4 rounded-lg border border-border bg-white">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-full bg-bg-secondary flex items-center justify-center flex-shrink-0">
                <ChatCircleText size={16} className="text-text-secondary" />
              </div>
              <div className="flex-1">
                <h4 className="text-sm font-medium text-text-primary">
                  Remove a component or close your account
                </h4>
                <p className="text-xs text-text-secondary mt-1">
                  To request removal of a component from the directory, use the
                  "Send Request" button on any of your submissions above. You
                  can also use it to request account removal or any other
                  changes. The Convex team will follow up in your Messages
                  thread. You can also reach us directly at devx at convex .
                  dev.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Toaster />

      {/* Request modal */}
      {requestModal && (
        <RequestModal
          packageId={requestModal.packageId}
          packageName={requestModal.packageName}
          onClose={() => setRequestModal(null)}
        />
      )}

      {/* View notes modal */}
      {notesModal && (
        <ViewNotesModal
          packageId={notesModal.packageId}
          packageName={notesModal.packageName}
          onClose={() => setNotesModal(null)}
        />
      )}

      {/* API usage guide modal */}
      {showApiUsageModal && (
        <ApiUsageModal onClose={() => setShowApiUsageModal(false)} />
      )}
    </div>
  );
}
