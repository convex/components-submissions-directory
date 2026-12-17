import React, { useMemo, type ComponentPropsWithoutRef } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { remarkAlert } from "remark-github-blockquote-alert";
import "remark-github-blockquote-alert/alert.css";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import CodeBlock from "./CodeBlockLazy";
import {
  resolveRepositoryImageSrc,
  resolveRepositoryMarkdownHref,
  resolveRepositorySrcSet,
} from "../lib/markdownLinks";
import {
  markdownSanitizeSchema,
  toUserContentHash,
} from "../lib/markdownSanitize";
import { normalizeMarkdown } from "../../shared/normalizeMarkdown";

const VIDEO_EXT_RE = /\.(mp4|webm|mov)(\?.*)?$/i;

// Ids get the sanitizer's "user-content-" prefix exactly once (see
// toUserContentHash), so remark-rehype must not add its own to footnotes
const remarkRehypeOptions = { clobberPrefix: "" };

function buildComponents(repositoryUrl?: string) {
  return {
    code({ className, children, ...rest }: ComponentPropsWithoutRef<"code">) {
      const match = /language-(\w+)/.exec(className || "");
      const code = String(children).replace(/\n$/, "");
      if (match || code.includes("\n")) {
        return <CodeBlock code={code} language={match?.[1]} />;
      }
      return (
        <code className={className} {...rest}>
          {children}
        </code>
      );
    },
    pre({ children }: { children?: React.ReactNode }) {
      return <>{children}</>;
    },
    img({ src, alt }: { src?: string; alt?: string }) {
      const resolved = resolveRepositoryImageSrc(src, repositoryUrl);
      if (resolved && VIDEO_EXT_RE.test(resolved)) {
        return (
          <video
            src={resolved}
            controls
            playsInline
            className="w-full rounded-lg my-4"
            title={alt || "Video"}
          >
            Your browser does not support the video tag.
          </video>
        );
      }
      return (
        <img
          src={resolved}
          alt={alt || ""}
          className="max-w-full rounded-lg"
          loading="lazy"
        />
      );
    },
    // <picture> light/dark banners: relative srcset resolves against the repo
    // and <video><source src> children resolve the same way (a <video src>
    // or poster attribute isn't rewritten)
    source({
      srcSet,
      src,
      type,
      media,
      width,
      height,
    }: ComponentPropsWithoutRef<"source">) {
      return (
        <source
          srcSet={resolveRepositorySrcSet(srcSet, repositoryUrl)}
          src={resolveRepositoryImageSrc(src, repositoryUrl)}
          type={type}
          media={media}
          width={width}
          height={height}
        />
      );
    },
    a({ href, children }: { href?: string; children?: React.ReactNode }) {
      if (href && VIDEO_EXT_RE.test(href)) {
        return (
          <video
            src={href}
            controls
            playsInline
            className="w-full rounded-lg my-4"
            title={typeof children === "string" ? children : "Video"}
          >
            Your browser does not support the video tag.
          </video>
        );
      }
      const resolved = resolveRepositoryMarkdownHref(
        href && toUserContentHash(href),
        repositoryUrl,
      );
      const isExternal = Boolean(resolved?.startsWith("http"));
      return (
        <a
          href={resolved}
          className="text-[#8D2676] hover:underline"
          target={isExternal ? "_blank" : undefined}
          rel={isExternal ? "noopener noreferrer" : undefined}
        >
          {children}
        </a>
      );
    },
    table({ children }: { children?: React.ReactNode }) {
      return (
        <div className="overflow-x-auto my-4">
          <table className="w-full border-collapse text-sm">{children}</table>
        </div>
      );
    },
    thead({ children }: { children?: React.ReactNode }) {
      return <thead className="bg-bg-secondary">{children}</thead>;
    },
    th({ children }: { children?: React.ReactNode }) {
      return (
        <th className="border border-border px-3 py-2 text-left text-xs font-semibold text-text-primary">
          {children}
        </th>
      );
    },
    td({ children }: { children?: React.ReactNode }) {
      return (
        <td className="border border-border px-3 py-2 text-xs text-text-secondary">
          {children}
        </td>
      );
    },
    tr({ children }: { children?: React.ReactNode }) {
      return <tr className="even:bg-bg-secondary/50">{children}</tr>;
    },
  };
}

export interface MarkdownProps {
  children: string;
  /** GitHub repo URL. When set, relative image src / link href resolve against it. */
  repositoryUrl?: string;
}

export default function MarkdownRenderer({
  children,
  repositoryUrl,
}: MarkdownProps) {
  const components = useMemo(
    () => buildComponents(repositoryUrl),
    [repositoryUrl],
  );
  const normalized = useMemo(() => normalizeMarkdown(children), [children]);
  // Sanitize after rehype-raw: submitters write this markdown, and raw HTML
  // like <iframe srcdoc> would otherwise run on www.convex.dev
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkAlert]}
      remarkRehypeOptions={remarkRehypeOptions}
      rehypePlugins={[rehypeRaw, [rehypeSanitize, markdownSanitizeSchema]]}
      components={components as never}
    >
      {normalized}
    </ReactMarkdown>
  );
}
