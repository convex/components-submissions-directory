// Write-time cleanup of raw HTML in submitter-controlled markdown (README
// blocks, long descriptions, use cases, how it works).
//
// The detail page sanitizes again when it renders (rehype-sanitize with the
// allowlist in src/lib/markdownSanitize.ts), and that is what keeps
// www.convex.dev safe. This is defense in depth: it keeps script-capable HTML
// out of the stored copy that the REST API, llms.txt, SKILL.md and the
// markdown exports hand to other consumers.
//
// Only raw HTML is touched. The markdown parser finds the HTML nodes, so code
// blocks and inline code that show <script> or <iframe> examples are kept.
// Markdown parsers disagree about what counts as HTML (GFM footnotes, and the
// normalizeMarkdown pass the page runs first), so every view the page or a
// plain CommonMark reader could take is checked.
// Used by the Convex backend (default and Node runtimes), so no DOM APIs.
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { normalizeMarkdown } from "./normalizeMarkdown";
import { srcsetHasNonHttpScheme } from "./srcset";

// Removed together with everything up to their closing tag
const ELEMENTS_WITH_CONTENT = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "applet",
  "form",
  "template",
  "noscript",
  "noembed",
  "noframes",
  "frameset",
  "textarea",
  "title",
  "xmp",
  "svg",
  "math",
]);

// Removed wherever a tag for them appears (opening, closing or void).
// Inline HTML reaches us one tag at a time, so SVG children that can run
// script are listed too, for when their <svg> wrapper is a separate tag.
const BLOCKED_TAGS = new Set([
  ...ELEMENTS_WITH_CONTENT,
  "embed",
  "frame",
  "base",
  "meta",
  "link",
  "param",
  "plaintext",
  "animate",
  "animatemotion",
  "animatetransform",
  "set",
  "use",
  "foreignobject",
]);

// Unquoted values stop at a quote, so a match inside a quoted value never
// eats that value's closing quote (removeUnsafeAttributes reads real
// unquoted values exactly).
// Event handlers, srcdoc and formaction. Browsers also accept "/" or a closing
// quote between attributes, so those count as separators too. Applied to one
// tag at a time, and deliberately also matches inside quoted values.
const SCRIPT_ATTR_RE =
  /([\s"'/])(?:on[a-z0-9_-]+|srcdoc|formaction)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']*)/gi;
const URL_ATTR_RE =
  /([\s"'/])(?:href|src|action|poster|data|background|xlink:href|lowsrc|dynsrc|codebase|longdesc)\s*=\s*("[^"]*"|'[^']*'|[^\s>"']*)/gi;
// Comma-separated lists of URLs, each followed by an optional descriptor.
// The separator is a lookbehind so a value's closing quote can also separate
// the next attribute (imagesrcset="a"srcset="...").
const URL_LIST_ATTR_RE =
  /(?<=[\s"'/])(?:srcset|imagesrcset)\s*=\s*("[^"]*"|'[^']*'|[^\s>"']*)/gi;
const UNSAFE_URL_RE = /^(?:javascript|vbscript|data):/i;

// Out-of-range references decode to U+FFFD, as browsers do, rather than
// throwing and failing the whole README update
function fromCodePointSafe(code: number): string {
  return Number.isInteger(code) && code >= 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : "\uFFFD";
}

// Enough entity decoding to see through "&#106;avascript:" style tricks
function decodeUrlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) =>
      fromCodePointSafe(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);?/g, (_, dec: string) =>
      fromCodePointSafe(parseInt(dec, 10)),
    )
    .replace(/&colon;/gi, ":")
    .replace(/&comma;/gi, ",")
    .replace(/&(?:tab|newline);/gi, "");
}

function isUnsafeUrl(rawValue: string): boolean {
  const unquoted = rawValue.replace(/^["']|["']$/g, "");
  // Browsers skip whitespace and control characters inside a URL scheme
  // eslint-disable-next-line no-control-regex
  const compact = decodeUrlEntities(unquoted).replace(/[\x00-\x20]/g, "");
  return UNSAFE_URL_RE.test(compact);
}

// Unsafe when anything that could be a candidate has a non-http(s) scheme.
// A named entity left after decoding (&period;, &plus;, ...) could be part of
// a scheme, so those count as unsafe too.
function isUnsafeUrlList(rawValue: string): boolean {
  const unquoted = rawValue.replace(/^["']|["']$/g, "");
  const decoded = decodeUrlEntities(unquoted);
  return /&[a-z][a-z\d]*;?/i.test(decoded) || srcsetHasNonHttpScheme(decoded);
}

const SCRIPT_ATTR_NAME_RE = /^(?:on[a-z0-9_-]+|srcdoc|formaction)$/;
const URL_ATTR_NAME_RE =
  /^(?:href|src|action|poster|data|background|xlink:href|lowsrc|dynsrc|codebase|longdesc)$/;
const URL_LIST_ATTR_NAME_RE = /^(?:srcset|imagesrcset)$/;

function isUnsafeAttribute(name: string, value: string): boolean {
  if (SCRIPT_ATTR_NAME_RE.test(name)) return true;
  if (URL_ATTR_NAME_RE.test(name)) return isUnsafeUrl(value);
  if (URL_LIST_ATTR_NAME_RE.test(name)) return isUnsafeUrlList(value);
  return false;
}

// Reads attributes with the same rules as readTag, so a quote or "srcset="
// inside another attribute's value can't make a check skip the real one.
// Each unsafe attribute is replaced with a space.
function removeUnsafeAttributes(tag: string): string {
  const length = tag.length;
  let i = 1;
  while (i < length && !isHtmlSpace(tag[i]) && tag[i] !== "/" && tag[i] !== ">") i++;
  let out = tag.slice(0, i);
  while (i < length) {
    const ch = tag[i];
    if (ch === ">" || isHtmlSpace(ch) || ch === "/") {
      out += ch;
      i++;
      continue;
    }
    const start = i;
    i++;
    while (
      i < length &&
      !isHtmlSpace(tag[i]) &&
      tag[i] !== "/" &&
      tag[i] !== ">" &&
      tag[i] !== "="
    ) {
      i++;
    }
    const name = tag.slice(start, i).toLowerCase();
    let value = "";
    let j = i;
    while (isHtmlSpace(tag[j])) j++;
    if (tag[j] === "=") {
      j++;
      while (isHtmlSpace(tag[j])) j++;
      const quote = tag[j];
      if (quote === '"' || quote === "'") {
        const close = tag.indexOf(quote, j + 1);
        const end = close === -1 ? length : close;
        value = tag.slice(j + 1, end);
        j = close === -1 ? length : close + 1;
      } else {
        const valueStart = j;
        while (j < length && !isHtmlSpace(tag[j]) && tag[j] !== ">") j++;
        value = tag.slice(valueStart, j);
      }
      i = j;
    }
    out += isUnsafeAttribute(name, value) ? " " : tag.slice(start, i);
  }
  return out;
}

function cleanTag(tag: string): string {
  // The regexes below then also look inside quoted values, deliberately
  return removeUnsafeAttributes(tag)
    .replace(SCRIPT_ATTR_RE, "$1")
    .replace(URL_LIST_ATTR_RE, (attr: string, value: string) =>
      isUnsafeUrlList(value) ? "" : attr,
    )
    .replace(URL_ATTR_RE, (attr: string, separator: string, value: string) =>
      isUnsafeUrl(value) ? separator : attr,
    );
}

// The tokenizer below follows the HTML spec's tokenizer for the parts that
// decide where a tag or comment ends, so a tag is seen exactly where a
// browser sees one. It never backtracks: each character is visited a bounded
// number of times, so cleaning stays linear on hostile input.

function isHtmlSpace(ch: string | undefined): boolean {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\f" || ch === "\r";
}

function isAsciiAlpha(ch: string | undefined): boolean {
  return ch !== undefined && /^[a-zA-Z]$/.test(ch);
}

interface Tag {
  name: string;
  closing: boolean;
  // Index just past the tag's ">", or the end of the input
  end: number;
  // False when the input ended first (no ">", or inside a quoted value)
  complete: boolean;
}

// Reads the tag starting at html[start] ("<" then a letter, or "</" then a
// letter). Quotes only open a value right after "=", and a quoted value can
// hold ">" and "<". A tag that never ends runs to the end of the input.
function readTag(html: string, start: number): Tag {
  const length = html.length;
  const closing = html[start + 1] === "/";
  let i = start + (closing ? 2 : 1);
  const nameStart = i;
  while (i < length && !isHtmlSpace(html[i]) && html[i] !== "/" && html[i] !== ">") {
    i++;
  }
  const name = html.slice(nameStart, i).toLowerCase();

  while (i < length) {
    const ch = html[i];
    if (ch === ">") return { name, closing, end: i + 1, complete: true };
    if (isHtmlSpace(ch) || ch === "/") {
      i++;
      continue;
    }
    // Attribute name. Its first character is taken as is, even "=".
    i++;
    while (
      i < length &&
      !isHtmlSpace(html[i]) &&
      html[i] !== "/" &&
      html[i] !== ">" &&
      html[i] !== "="
    ) {
      i++;
    }
    while (isHtmlSpace(html[i])) i++;
    if (html[i] !== "=") continue;
    i++;
    while (isHtmlSpace(html[i])) i++;
    const quote = html[i];
    if (quote === '"' || quote === "'") {
      const close = html.indexOf(quote, i + 1);
      if (close === -1) return { name, closing, end: length, complete: false };
      i = close + 1;
    } else {
      while (i < length && !isHtmlSpace(html[i]) && html[i] !== ">") i++;
    }
  }
  return { name, closing, end: length, complete: false };
}

// Where a "<!" declaration ends. Comments end at the first "-->" or "--!>"
// ("<!-->" and "<!--->" are empty comments); doctypes and CDATA outside SVG
// end at the next ">". Returns -1 when the input ends first.
function declarationEnd(html: string, start: number): number {
  if (html.startsWith("<!--", start)) {
    const body = start + 4;
    if (html[body] === ">") return body + 1;
    if (html.startsWith("->", body)) return body + 2;
    let dashes = html.indexOf("--", body);
    while (dashes !== -1) {
      if (html[dashes + 2] === ">") return dashes + 3;
      if (html[dashes + 2] === "!" && html[dashes + 3] === ">") return dashes + 4;
      dashes = html.indexOf("--", dashes + 1);
    }
    return -1;
  }
  return bogusCommentEnd(html, start + 2);
}

function bogusCommentEnd(html: string, from: number): number {
  const close = html.indexOf(">", from);
  return close === -1 ? -1 : close + 1;
}

const VALID_TAG_NAME_RE = /^[a-z][a-z0-9-]*$/;

const sameNameTagRes = new Map<string, RegExp>();

// End of an element whose tag was removed along with its content: through
// the next tag with the same name if that is a closing tag. Returns undefined
// when the element isn't closed before another one opens, so only the opening
// tag goes and whatever follows is still scanned.
function elementEnd(html: string, tag: Tag): number | undefined {
  let re = sameNameTagRes.get(tag.name);
  if (!re) {
    re = new RegExp(`<(/?)${tag.name}(?=[\\t\\n\\f\\r />]|$)`, "gi");
    sameNameTagRes.set(tag.name, re);
  }
  re.lastIndex = tag.end;
  const next = re.exec(html);
  if (!next || next[1] !== "/") return undefined;
  return readTag(html, next.index).end;
}

function cleanHtmlOnce(html: string, keepOddNames = false): string {
  let out = "";
  let i = 0;
  while (i < html.length) {
    const open = html.indexOf("<", i);
    if (open === -1) {
      out += html.slice(i);
      break;
    }
    out += html.slice(i, open);
    const next = html[open + 1];
    const afterSlash = html[open + 2];

    // Comments, doctypes and other declarations are inert. Keep them whole
    // so nothing inside them is mistaken for a tag.
    let end: number | undefined;
    if (next === "!") end = declarationEnd(html, open);
    else if (next === "?") end = bogusCommentEnd(html, open + 2);
    else if (next === "/" && !isAsciiAlpha(afterSlash)) {
      // "</" at the very end becomes a bogus comment once the next block's
      // text follows it in a browser
      end = afterSlash === undefined ? -1 : bogusCommentEnd(html, open + 2);
    }
    // One left open at the end of this HTML node would carry on into the
    // next block in a browser and hide its markup from this scan, so the
    // rest of the node goes
    if (end === -1) break;
    if (end !== undefined) {
      out += html.slice(open, end);
      i = end;
      continue;
    }

    // Not a tag: a literal "<". One at the very end is escaped, since the
    // next block's text follows it directly when micromark drops a line
    // ending (tight lists), and could open a tag there.
    if (!isAsciiAlpha(next) && !(next === "/" && isAsciiAlpha(afterSlash))) {
      out += next === undefined ? "&lt;" : "<";
      i = open + 1;
      continue;
    }

    const tag = readTag(html, open);
    // Names like "scr<script" are real tags to a browser, but never real
    // content, and React refuses to render them. A tag still open at the end
    // of this HTML node would take attributes from the text after it (the
    // next block), which is never checked as a tag, so it goes too.
    if (!tag.complete || (!keepOddNames && !VALID_TAG_NAME_RE.test(tag.name))) {
      i = tag.end;
      continue;
    }
    if (!VALID_TAG_NAME_RE.test(tag.name)) {
      out += cleanTag(html.slice(open, tag.end));
      i = tag.end;
      continue;
    }
    if (BLOCKED_TAGS.has(tag.name)) {
      const withContent = !tag.closing && ELEMENTS_WITH_CONTENT.has(tag.name);
      i = (withContent ? elementEnd(html, tag) : undefined) ?? tag.end;
      continue;
    }
    const text = html.slice(open, tag.end);
    out += tag.closing ? text : cleanTag(text);
    i = tag.end;
  }
  return out;
}

// keepOddNames keeps tags with names like "imgsrc=x" (a browser treats them
// as unknown elements), still without unsafe attributes, for checks that
// only ask whether HTML is safe
function cleanHtml(html: string, keepOddNames = false): string {
  let current = html;
  // Removing one construct can expose another (e.g. "<scr<script>ipt>"), so
  // repeat until nothing changes. Each pass only removes text.
  for (let pass = 0; pass < 10; pass++) {
    const next = cleanHtmlOnce(current, keepOddNames);
    if (next === current) return next;
    current = next;
  }
  // Still changing after 10 passes: deliberately obfuscated, keep nothing
  return "";
}

type ParseOptions = NonNullable<Parameters<typeof fromMarkdown>[1]>;

// What the page's remark-gfm sees, and what a plain CommonMark reader sees
const GFM_PARSE: ParseOptions = {
  extensions: [gfm()],
  mdastExtensions: [gfmFromMarkdown()],
};
const COMMONMARK_PARSE: ParseOptions = {};

interface MarkdownNode {
  type: string;
  position?: { start: { offset?: number }; end: { offset?: number } };
  children?: MarkdownNode[];
  value?: string;
  url?: string;
}

interface Replacement {
  start: number;
  end: number;
  // What the range becomes, given its current source text
  clean: (source: string) => string;
}

// An image's label is flattened into its alt text, so HTML in it (even
// inside a nested link or image, or CDATA) never shows up as an html node,
// yet renderers that allow HTML write it into alt="" unescaped, where a quote
// ends the attribute. So every "<" in an image's source is escaped, except
// the one opening its own angle-bracket destination: the "](<url>" at the
// end whose url is the one the parser read (a "](<" inside the label can't
// pass for it).
const ANGLE_DESTINATION_RE =
  /^\]\(\s*<([^<>\n]*)>(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)$/;

function escapeImageHtml(node: MarkdownNode) {
  return (source: string) => {
    if (node.type === "image") {
      for (let at = source.lastIndexOf("]("); at > 0; at = source.lastIndexOf("](", at - 1)) {
        const destination = ANGLE_DESTINATION_RE.exec(source.slice(at));
        if (destination && destination[1] === node.url) {
          const opener = source.indexOf("<", at);
          return (
            source.slice(0, opener).replace(/</g, "&lt;") +
            "<" +
            source.slice(opener + 1).replace(/</g, "&lt;")
          );
        }
      }
    }
    return source.replace(/</g, "&lt;");
  };
}

// Inside a blockquote the source of a multi-line node still has the "> "
// markers, which the parser hides from the HTML it outputs (node.value), so
// tags and URLs split differently in the source. And micromark's HTML output
// can drop the line endings inside HTML entirely (after a definition, or in
// a tight list, for blocks and inline HTML alike), joining "<scr" and "ipt>".
// So a multi-line node is checked as rendered, both ways, and shown as text
// if either isn't clean.
function cleanMultilineHtml(value: string, quoted: boolean) {
  return (source: string) => {
    const joined = value.replace(/\n/g, "");
    if (cleanHtml(joined, true) !== joined) {
      // Strip what can be stripped and let the next pass check again; only
      // when that changes nothing is the node shown as text
      const cleaned = quoted ? source : cleanHtml(source);
      return cleaned !== source ? cleaned : source.replace(/</g, "&lt;");
    }
    if (quoted) return cleanHtml(value) === value ? source : source.replace(/</g, "&lt;");
    return cleanHtml(source);
  };
}

function collectReplacements(
  node: MarkdownNode,
  out: Replacement[],
  quoted = false,
) {
  const inQuote = quoted || node.type === "blockquote";
  for (const child of node.children ?? []) {
    if (child.type === "image" || child.type === "imageReference") {
      const start = child.position?.start.offset;
      const end = child.position?.end.offset;
      if (start !== undefined && end !== undefined) out.push({ start, end, clean: escapeImageHtml(child) });
      continue;
    }
    if (child.type !== "html") {
      collectReplacements(child, out, inQuote);
      continue;
    }
    const start = child.position?.start.offset;
    const end = child.position?.end.offset;
    if (start === undefined || end === undefined) continue;
    const value = child.value ?? "";
    const clean = value.includes("\n")
      ? cleanMultilineHtml(value, inQuote)
      : (html: string) => cleanHtml(html);
    out.push({ start, end, clean });
  }
}

function cleanHtmlNodes(markdown: string, parse: ParseOptions): string {
  const ranges: Replacement[] = [];
  collectReplacements(fromMarkdown(markdown, parse) as MarkdownNode, ranges);

  // Splice from the end so earlier offsets stay valid
  ranges.sort((a, b) => b.start - a.start);
  let result = markdown;
  for (const { start, end, clean } of ranges) {
    const html = result.slice(start, end);
    const cleaned = clean(html);
    if (cleaned !== html) {
      result = result.slice(0, start) + cleaned + result.slice(end);
    }
  }
  return result;
}

/** Remove script-capable HTML from the raw HTML parts of a markdown string. */
export function stripUnsafeHtml(markdown: string): string {
  // Markdown and browsers treat a lone "\r" as a line ending too, and the
  // checks below look for "\n", so line endings are made consistent first
  let current = markdown && markdown.replace(/\r\n?/g, "\n");
  // Removing a tag can turn the text around it into a new HTML node
  // (e.g. "<a href=x<script></script>>"), so parse again until stable
  for (let pass = 0; pass < 6; pass++) {
    if (!current || !current.includes("<")) return current;
    const afterGfm = cleanHtmlNodes(current, GFM_PARSE);
    let next = cleanHtmlNodes(afterGfm, COMMONMARK_PARSE);
    // Stable only when each parse leaves the text alone on its own, not just
    // when the second happens to undo the first
    if (next === current && afterGfm !== current) next = afterGfm;
    if (next === current) {
      // The page runs normalizeMarkdown before parsing, which can turn text
      // into HTML (inline code split into list items at " • ", say). Only
      // then is the normalized text kept, so other markdown is stored as
      // written.
      const normalized = normalizeMarkdown(current);
      if (
        normalized === current ||
        (cleanHtmlNodes(normalized, GFM_PARSE) === normalized &&
          cleanHtmlNodes(normalized, COMMONMARK_PARSE) === normalized)
      ) {
        return current;
      }
      next = normalized;
    }
    current = next;
  }
  // Still changing: deliberately obfuscated. With every "<" escaped there is
  // no raw HTML left for any reader to run.
  return current.replace(/</g, "&lt;");
}
