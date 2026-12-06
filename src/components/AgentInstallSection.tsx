/**
 * AgentInstallSection.tsx
 * "Use with agents and CLI" block for ComponentDetail page.
 * Provides a single copy prompt optimized for AI agents.
 * Shows the MCP server URL and a per component MCP prompt while the
 * directory MCP server is turned on in Admin > API.
 */

import { useState, useMemo } from "react";
import { useQuery } from "convex/react";
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "@radix-ui/react-icons";
import { api } from "../../convex/_generated/api";
import {
  generateClaudePrompt,
  generateMcpPrompt,
  generateSkillInstallPrompt,
} from "../lib/promptComposer";
import { buildComponentClientUrls } from "../../shared/componentUrls";
import CodeBlock from "./CodeBlockLazy";
import { getMcpProtocolEndpoint } from "../lib/mcpProfile";
import { AGENT_INSTALL_SECTION_ENABLED } from "../lib/featureFlags";

interface ComponentData {
  _id: string;
  name: string;
  componentName?: string;
  description: string;
  shortDescription?: string;
  longDescription?: string;
  installCommand: string;
  repositoryUrl?: string;
  npmUrl: string;
  demoUrl?: string;
  videoUrl?: string;
  version: string;
  weeklyDownloads: number;
  lastPublish?: string;
  category?: string;
  tags?: string[];
  slug?: string;
  authorUsername?: string;
  convexVerified?: boolean;
  skillMd?: string;
  hideSeoAndSkillContentOnDetailPage?: boolean;
  seoValueProp?: string;
  seoBenefits?: string[];
  seoUseCases?: { query: string; answer: string }[];
  seoFaq?: { question: string; answer: string }[];
  seoGenerationStatus?: string;
}

interface AgentInstallSectionProps {
  component: ComponentData;
}

export function AgentInstallSection({ component }: AgentInstallSectionProps) {
  const [mcpUrlCopied, setMcpUrlCopied] = useState(false);
  const [skillCopied, setSkillCopied] = useState(false);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const convexUrl = import.meta.env.VITE_CONVEX_URL as string | undefined;

  // Skill availability and URLs
  const skillAvailable = Boolean(
    component.skillMd &&
      component.slug &&
      component.hideSeoAndSkillContentOnDetailPage !== true,
  );
  const skillUrl = useMemo(() => {
    if (!component.slug) return "";
    return buildComponentClientUrls(component.slug, origin, convexUrl).skillUrl;
  }, [component.slug, origin, convexUrl]);
  const skillInstallPrompt = useMemo(
    () => generateSkillInstallPrompt(component, origin, convexUrl),
    [component, origin, convexUrl],
  );

  // Copy raw SKILL.md contents
  const handleCopySkill = async () => {
    if (!component.skillMd) return;
    try {
      await navigator.clipboard.writeText(component.skillMd);
      setSkillCopied(true);
      setTimeout(() => setSkillCopied(false), 2000);
    } catch {
      // Silent fail
    }
  };

  // Generate single agent prompt (Claude style is best for agents)
  const agentPrompt = useMemo(
    () => generateClaudePrompt(component, origin, convexUrl),
    [component, origin, convexUrl]
  );

  // MCP block: only while the server is on (Admin > API) and the page has a slug
  const mcpAccess = useQuery(api.packages.getMcpAccess);
  const mcpUrl = getMcpProtocolEndpoint();
  const mcpPrompt = generateMcpPrompt(component);
  const showMcp = mcpAccess?.enabled === true && mcpPrompt !== "";
  const displayName = component.componentName || component.name;

  const handleCopyMcpUrl = async () => {
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setMcpUrlCopied(true);
      setTimeout(() => setMcpUrlCopied(false), 2000);
    } catch {
      // Silent fail
    }
  };

  // Feature flag check (after all hooks)
  if (!AGENT_INSTALL_SECTION_ENABLED) {
    return null;
  }

  return (
    <div className="border border-border rounded-lg bg-bg-secondary/50 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-text-primary">Use with agents and CLI</span>
        </div>
      </div>

      {/* Content always visible */}
      <div className="px-4 pb-4 pt-4 space-y-4">
        {/* MCP: add the server once, then a prompt for this component */}
        {showMcp && (
          <div>
            <span className="text-xs font-medium text-text-secondary tracking-wider">
              MCP
            </span>
            <ol className="mt-2.5 grid grid-cols-[22px_minmax(0,1fr)] gap-x-3">
              <li className="contents">
                <span
                  aria-hidden="true"
                  className="grid h-[22px] w-[22px] place-items-center rounded-full border border-border bg-bg-card text-[11px] font-medium text-text-primary">
                  1
                </span>
                <p className="text-[13px] font-medium leading-[22px] text-text-primary">
                  Add the server{" "}
                  <span className="font-normal text-text-secondary">
                    once, works for every component
                  </span>
                </p>
                <span aria-hidden="true" className="w-px justify-self-center bg-border" />
                <div className="pb-4 pt-1.5">
                  <div className="flex items-center gap-2 rounded-lg border border-border bg-bg-card/60 py-1.5 pl-3 pr-1.5">
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-text-primary">
                      {mcpUrl}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopyMcpUrl()}
                      className="flex shrink-0 items-center gap-1.5 rounded px-2 py-1 text-xs transition-colors hover:bg-bg-hover"
                      aria-label="Copy MCP server URL">
                      {mcpUrlCopied ? (
                        <>
                          <CheckIcon className="h-3.5 w-3.5 text-green-600" />
                          <span className="text-green-600">Copied</span>
                        </>
                      ) : (
                        <>
                          <CopyIcon className="h-3.5 w-3.5 text-text-secondary" />
                          <span className="text-text-secondary">Copy URL</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-text-secondary">
                    Works with any MCP client. Add it as a remote HTTP server. Read
                    only, no sign in or API key.
                  </p>
                </div>
              </li>
              <li className="contents">
                <span
                  aria-hidden="true"
                  className="grid h-[22px] w-[22px] place-items-center rounded-full border border-border bg-bg-card text-[11px] font-medium text-text-primary">
                  2
                </span>
                <p className="text-[13px] font-medium leading-[22px] text-text-primary">
                  Ask your agent about {displayName}
                </p>
                <span aria-hidden="true" />
                <div className="-mt-1">
                  <CodeBlock code={mcpPrompt} language="markdown" filename="mcp-prompt.md" />
                </div>
              </li>
            </ol>
          </div>
        )}

        {/* Copy prompt section */}
        <div>
          <span className="text-xs font-medium text-text-secondary capitalize tracking-wider">
            Copy prompt
          </span>
          <CodeBlock code={agentPrompt} language="markdown" filename="agent-prompt.md" />
        </div>

        {/* Skill install section */}
        {skillAvailable && (
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-text-secondary capitalize tracking-wider">
                Skill
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopySkill}
                  className="flex items-center gap-1.5 px-2 py-1 rounded text-xs hover:bg-bg-hover transition-colors"
                  title={skillCopied ? "Copied" : "Copy raw SKILL.md"}>
                  {skillCopied ? (
                    <>
                      <CheckIcon className="w-3.5 h-3.5 text-green-600" />
                      <span className="text-green-600">Copied</span>
                    </>
                  ) : (
                    <>
                      <CopyIcon className="w-3.5 h-3.5 text-text-secondary" />
                      <span className="text-text-secondary">Copy skill</span>
                    </>
                  )}
                </button>
                <a
                  href={skillUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-2 py-1 rounded text-xs hover:bg-bg-hover transition-colors text-text-secondary"
                  title="Open raw SKILL.md">
                  <ExternalLinkIcon className="w-3.5 h-3.5" />
                  <span>View SKILL.md</span>
                </a>
              </div>
            </div>

            <div>
              <span className="text-xs font-medium text-text-secondary capitalize tracking-wider">
                Paste this prompt into any agent
              </span>
              <CodeBlock
                code={skillInstallPrompt}
                language="markdown"
                filename="install-skill-prompt.md"
              />
            </div>
          </div>
        )}

        {/* Agent friendly summary */}
        <div className="rounded-lg bg-bg-secondary border border-border p-3">
          <span className="text-xs font-medium text-text-primary block mb-2">
            Agent friendly summary
          </span>
          <div className="space-y-2 text-xs text-text-secondary">
            <p>
              <strong>Package:</strong> {component.name}
            </p>
            <p>
              <strong>Install:</strong>{" "}
              <code className="px-1 py-0.5 bg-bg-primary rounded">{component.installCommand}</code>
            </p>
            {component.category && (
              <p>
                <strong>Category:</strong> {component.category}
              </p>
            )}
            <div>
              <strong>Setup steps:</strong>
              <ol className="list-decimal list-inside mt-1 space-y-0.5">
                <li>Run the install command</li>
                <li>Follow component documentation</li>
                <li>Configure environment variables if needed</li>
                <li>Import and use in your Convex functions</li>
              </ol>
            </div>
            <div>
              <strong>Verification:</strong>
              <ul className="list-disc list-inside mt-1 space-y-0.5">
                <li>Package appears in node_modules</li>
                <li>TypeScript types resolve correctly</li>
                <li>
                  No errors in{" "}
                  <code className="px-1 py-0.5 bg-bg-primary rounded">npx convex dev</code>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
