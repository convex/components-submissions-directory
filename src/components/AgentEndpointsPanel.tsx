// Inline "For Agents" panel rendered in <main> when the Agents layout mode is
// selected on the directory or category pages. Shares the same endpoint list
// and MCP visibility check as Footer.tsx so links never drift.
import { useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "@radix-ui/react-icons";
import { api } from "../../convex/_generated/api";
import {
  AGENT_DISCOVERY_PHASE_1_ENABLED,
  PUBLIC_DIRECTORY_ORIGIN,
  getVisibleAgentEndpoints,
  type AgentEndpoint,
} from "../lib/agentEndpoints";

export interface CategoryAgentScope {
  slug: string;
  label: string;
  llmsUrl: string;
  markdownUrl: string;
}

interface AgentEndpointsPanelProps {
  category?: CategoryAgentScope | null;
}

export function AgentEndpointsPanel({ category }: AgentEndpointsPanelProps) {
  // Listed only while an admin has the MCP server enabled; hidden while loading
  const mcpAccess = useQuery(api.packages.getMcpAccess);
  const directoryEndpoints = getVisibleAgentEndpoints({
    mcpEnabled: mcpAccess?.enabled ?? false,
  });

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyUrl = async (id: string, fullUrl: string) => {
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedId(id);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId(null);
      }, 1800);
    } catch {
      // Clipboard API unavailable in restricted contexts; link remains clickable.
    }
  };

  const categoryEndpoints: Array<AgentEndpoint> = category
    ? [
        {
          id: `category-${category.slug}-llms`,
          path: `/components/${category.slug}-llms.txt`,
          fullUrl: `${PUBLIC_DIRECTORY_ORIGIN}/components/${category.slug}-llms.txt`,
          description: `${category.label} component index`,
          copyable: true,
        },
        {
          id: `category-${category.slug}-md`,
          path: `/components/${category.slug}.md`,
          fullUrl: `${PUBLIC_DIRECTORY_ORIGIN}/components/${category.slug}.md`,
          description: `${category.label} components in Markdown`,
          copyable: true,
        },
      ]
    : [];

  const renderEndpointRow = (endpoint: AgentEndpoint, href?: string) => {
    const isCopied = copiedId === endpoint.id;
    const linkHref = href ?? endpoint.path;
    return (
      <div
        key={endpoint.id}
        className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#1B1B1B] border border-white/[0.08] hover:border-white/[0.18] transition-colors"
      >
        <a
          href={linkHref}
          target="_blank"
          rel="noopener noreferrer"
          className="min-w-0 flex-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] rounded"
        >
          <span className="inline-flex items-center gap-1.5 min-w-0">
            <code className="font-mono text-[0.8125rem] text-white truncate">
              {endpoint.path}
            </code>
            <ExternalLinkIcon
              className="h-3 w-3 shrink-0 text-[#767983]"
              aria-hidden="true"
            />
          </span>
          <span className="text-xs text-[#9799a4]">{endpoint.description}</span>
        </a>
        <button
          type="button"
          onClick={() => void handleCopyUrl(endpoint.id, endpoint.fullUrl)}
          aria-label={`Copy ${endpoint.fullUrl}`}
          className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/[0.12] text-xs font-medium text-[#d4d6de] hover:bg-white/[0.14] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] transition-colors"
        >
          {isCopied ? (
            <>
              <CheckIcon className="h-3 w-3 text-[#6ee7b7]" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <CopyIcon className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
    );
  };

  return (
    <section
      aria-label="Machine readable agent endpoints"
      className="mb-10 rounded-xl bg-[#141414] border border-white/[0.08] p-5 sm:p-6 text-white"
    >
      <span className="text-sm leading-tight tracking-wide text-[#767983]">
        For Agents
      </span>
      <h2 className="mt-1.5 text-lg font-semibold text-white">
        Machine readable directory endpoints
      </h2>
      <p className="mt-1 mb-5 text-sm text-[#9799a4]">
        Structured feeds for AI coding assistants, crawlers, and MCP clients.
      </p>

      {category && categoryEndpoints.length > 0 && (
        <div className="mb-5">
          <h3 className="text-xs font-medium uppercase tracking-wider text-[#767983] mb-2">
            {category.label} category
          </h3>
          <div className="flex flex-col gap-2">
            {renderEndpointRow(categoryEndpoints[0], category.llmsUrl)}
            {renderEndpointRow(categoryEndpoints[1], category.markdownUrl)}
          </div>
        </div>
      )}

      <div>
        {category && (
          <h3 className="text-xs font-medium uppercase tracking-wider text-[#767983] mb-2">
            Full directory
          </h3>
        )}
        <div className="flex flex-col gap-2">
          {directoryEndpoints.map((endpoint) => renderEndpointRow(endpoint))}
        </div>
      </div>

      <span className="sr-only" aria-live="polite">
        {copiedId ? "Endpoint URL copied to clipboard" : ""}
      </span>

      <p className="mt-4 text-xs text-[#9799a4]">
        Auto-updates as components are approved.
        {AGENT_DISCOVERY_PHASE_1_ENABLED && (
          <>
            {" "}
            Send{" "}
            <code className="font-mono text-[#d4d6de]">
              Accept: text/markdown
            </code>{" "}
            on any component or category URL.
          </>
        )}
      </p>
    </section>
  );
}
