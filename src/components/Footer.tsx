import { useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "@radix-ui/react-icons";
import { useDirectoryCategories } from "../lib/categories";
import {
  AGENT_DISCOVERY_PHASE_1_ENABLED,
  getVisibleAgentEndpoints,
} from "../lib/agentEndpoints";

type FooterLink = {
  label: string;
  href: string;
  icon?: string;
  isExternal?: boolean;
  isInternal?: boolean;
};

type FooterCategory = {
  name: string;
  links: FooterLink[];
};

// Corporate columns synced 1:1 with live https://www.convex.dev/
const categoriesWithLinks: FooterCategory[] = [
  {
    name: "Product",
    links: [
      { label: "Sync", href: "https://www.convex.dev/sync" },
      { label: "Realtime", href: "https://www.convex.dev/realtime" },
      { label: "Auth", href: "https://www.convex.dev/auth" },
      { label: "Open source", href: "https://www.convex.dev/open-source" },
      { label: "AI coding", href: "https://www.convex.dev/ai" },
      { label: "AI Gateway", href: "https://www.convex.dev/ai-gateway" },
      { label: "FAQ", href: "https://www.convex.dev/faq" },
      { label: "Merch", href: "https://store.convex.dev/", isExternal: true },
      { label: "Enterprise", href: "https://www.convex.dev/enterprise" },
      { label: "Pricing", href: "https://www.convex.dev/pricing" },
    ],
  },
  {
    name: "Developers",
    links: [
      { label: "Docs", href: "https://docs.convex.dev", isExternal: true },
      { label: "Blog", href: "https://stack.convex.dev", isExternal: true },
      { label: "Components", href: "/components", isInternal: true },
      { label: "Examples", href: "https://www.convex.dev/examples" },
      { label: "Customers", href: "https://www.convex.dev/customers" },
      {
        label: "Convex for Startups",
        href: "https://www.convex.dev/startups",
      },
      {
        label: "Convex for Open Source",
        href: "https://www.convex.dev/open-source-program",
      },
      { label: "Champions", href: "https://www.convex.dev/champions" },
      { label: "Podcasts", href: "https://www.convex.dev/podcasts" },
      {
        label: "LLMs.txt",
        href: "https://docs.convex.dev/llms.txt",
        isExternal: true,
      },
    ],
  },
  {
    name: "Company",
    links: [
      { label: "About us", href: "https://www.convex.dev/about-us" },
      { label: "Brand", href: "https://www.convex.dev/brand" },
      { label: "Investors", href: "https://www.convex.dev/investors" },
      {
        label: "Become a partner",
        href: "https://www.convex.dev/partners/apply",
      },
      { label: "Jobs", href: "https://www.convex.dev/jobs" },
      { label: "News", href: "https://news.convex.dev", isExternal: true },
      { label: "Events", href: "https://www.convex.dev/events" },
      { label: "Security", href: "https://www.convex.dev/security" },
      { label: "Legal", href: "https://www.convex.dev/legal" },
    ],
  },
  {
    name: "Social",
    links: [
      {
        label: "X (Twitter)",
        href: "https://x.com/convex",
        icon: "/components/twitter.svg",
        isExternal: true,
      },
      {
        label: "Discord",
        href: "https://www.convex.dev/community",
        icon: "/components/discord.svg",
        isExternal: true,
      },
      {
        label: "YouTube",
        href: "https://www.youtube.com/@convex-dev",
        icon: "/components/youtube.svg",
        isExternal: true,
      },
      {
        label: "Luma",
        href: "https://lu.ma/convex",
        icon: "/components/luma.svg",
        isExternal: true,
      },
      {
        label: "LinkedIn",
        href: "https://www.linkedin.com/company/convex-dev",
        icon: "/components/linkedin.svg",
        isExternal: true,
      },
      {
        label: "GitHub",
        href: "https://github.com/convex",
        icon: "/components/github.svg",
        isExternal: true,
      },
    ],
  },
];

const trustItems = [
  { title: "SOC 2", subtitle: "Type 2 Compliant" },
  { title: "HIPAA", subtitle: "Compliant" },
  { title: "GDPR", subtitle: "Verified" },
];

const currentYear = new Date().getUTCFullYear();

export default function Footer() {
  const directoryCategories = useDirectoryCategories();
  // The MCP server URL is listed only while an admin has the server on.
  // Hidden while loading, so it never flashes in and out.
  const mcpAccess = useQuery(api.packages.getMcpAccess);
  const agentEndpoints = getVisibleAgentEndpoints({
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

  return (
    <footer className="bg-[#141414] pb-8 pt-12 text-white">
      <div className="max-w-[1400px] mx-auto px-6 sm:px-8 lg:px-12 xl:px-16">
        {/* Tier 1: Components Directory & For Agents band */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-y-10 lg:gap-x-12 pb-10 border-b border-white/[0.08]">
          {/* Category discovery for humans and search crawlers */}
          <nav
            aria-label="Component categories"
            className="lg:col-span-7 flex flex-col">
            <span className="text-sm leading-tight tracking-wide text-[#767983]">
              Components Directory
            </span>
            <p className="mt-1.5 mb-4 text-base font-medium text-white">
              Explore open source building blocks by category
            </p>
            <div className="flex flex-wrap gap-2 mb-5">
              {directoryCategories.map((cat) => (
                <a
                  key={cat.id}
                  href={`/components/categories/${cat.id}`}
                  className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-white/[0.04] border border-white/[0.08] text-sm text-white hover:bg-white/[0.09] hover:border-white/[0.18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] transition-colors">
                  {cat.label}
                </a>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
              <a
                href="/components"
                className="text-[#d4d6de] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] rounded transition-colors">
                All components
              </a>
              <a
                href="/components/submit"
                className="text-[#F3B01C] font-medium hover:text-[#f7c44f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] rounded transition-colors">
                Submit a component
              </a>
              <a
                href="/components/submit/check"
                className="text-[#d4d6de] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] rounded transition-colors">
                Test a component
              </a>
            </div>
          </nav>

          {/* Machine-readable endpoints for AI agents and developer tooling */}
          <nav
            aria-label="Machine readable agent endpoints"
            className="lg:col-span-5 flex flex-col">
            <span className="text-sm leading-tight tracking-wide text-[#767983]">
              For Agents
            </span>
            <p className="mt-1.5 mb-4 text-base font-medium text-white">
              Machine readable directory endpoints
            </p>
            <div className="flex flex-col gap-2">
              {agentEndpoints.map((endpoint) => {
                const isCopied = copiedId === endpoint.id;
                return (
                  <div
                    key={endpoint.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2 rounded-lg bg-[#1B1B1B] border border-white/[0.08] hover:border-white/[0.18] transition-colors">
                    <a
                      href={endpoint.path}
                      className="min-w-0 flex-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] rounded">
                      <code className="font-mono text-[0.8125rem] text-white truncate">
                        {endpoint.path}
                      </code>
                      <span className="text-xs text-[#9799a4]">
                        {endpoint.description}
                      </span>
                    </a>
                    {endpoint.copyable && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyUrl(endpoint.id, endpoint.fullUrl)
                        }
                        aria-label={`Copy ${endpoint.fullUrl}`}
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/[0.12] text-xs font-medium text-[#d4d6de] hover:bg-white/[0.14] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] transition-colors">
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
                    )}
                  </div>
                );
              })}
            </div>
            <span className="sr-only" aria-live="polite">
              {copiedId ? "Endpoint URL copied to clipboard" : ""}
            </span>
            <p className="mt-2.5 text-xs text-[#767983]">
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
          </nav>
        </div>

        {/* Tier 2: Corporate Convex footer */}
        <div className="pt-10 grid grid-cols-2 gap-y-12 gap-x-6 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 text-white">
          {/* Logo */}
          <a
            href="https://www.convex.dev"
            target="_blank"
            rel="noopener noreferrer"
            className="col-span-2 md:col-span-4 lg:col-span-5 xl:col-span-1 xl:row-span-2 hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] rounded transition-opacity">
            <img
              src="/components/logo.svg"
              alt="Convex"
              width={128}
              height={24}
              className="w-[7rem] xl:min-w-[128px]"
            />
          </a>

          {/* Link columns */}
          {categoriesWithLinks.map((category) => (
            <div
              key={category.name}
              className={`col-span-1 flex flex-col gap-5 ${
                category.name === "Social"
                  ? "lg:col-start-5 xl:col-span-2 xl:col-start-6"
                  : "xl:row-span-2"
              }`}>
              <span className="text-sm leading-tight tracking-wide text-[#767983]">
                {category.name}
              </span>
              <div className="flex flex-col gap-4">
                {category.links.map((link) => (
                  <a
                    key={link.href}
                    href={link.href}
                    target={link.isInternal ? undefined : "_blank"}
                    rel={link.isInternal ? undefined : "noopener noreferrer"}
                    className="flex items-center text-[0.9375rem] leading-tight transition-colors hover:text-[#9799a4] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F3B01C] rounded">
                    {link.icon && (
                      <img
                        src={link.icon}
                        width={18}
                        height={18}
                        className="mr-2"
                        alt=""
                        aria-hidden="true"
                      />
                    )}
                    {link.label}
                    {link.isExternal && (
                      <ExternalLinkIcon
                        className="relative -top-0.5 left-1 h-3 w-3 text-[#767983]"
                        aria-label="Opens in a new tab"
                      />
                    )}
                  </a>
                ))}
              </div>
            </div>
          ))}

          {/* Trust section */}
          <div className="col-span-2 md:col-span-4 lg:col-span-1 lg:col-start-5 xl:col-span-2 xl:col-start-6 flex flex-col gap-4">
            <span className="text-sm leading-tight tracking-wide text-[#767983]">
              A Trusted Solution
            </span>
            <ul className="flex flex-col gap-4">
              {trustItems.map((item) => (
                <li key={item.title} className="flex items-center gap-2">
                  <img
                    src="/components/trustCheck.svg"
                    width={20}
                    height={20}
                    alt=""
                    aria-hidden="true"
                  />
                  <span>
                    <strong>{item.title}</strong> {item.subtitle}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          {/* Copyright */}
          <div className="col-span-2 md:col-span-4 lg:col-span-5 xl:col-span-6 pt-4">
            &copy;{currentYear} Convex, Inc.
          </div>
        </div>
      </div>
    </footer>
  );
}
