import { parseHTML } from "linkedom";
import { splitPassages } from "./passages.ts";
import { decodeUtf8 } from "./text.ts";
import type { Omission, ReaderResult } from "./types.ts";

// Elements whose content is not visible page text: scripts, styles, the
// document head, and forms (rule 24 keeps only what the source shows).
const SKIPPED = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "HEAD",
  "TITLE",
  "META",
  "LINK",
  "SVG",
  "NAV",
  "FORM",
  "INPUT",
  "SELECT",
  "TEXTAREA",
  "BUTTON",
]);

// Elements that start a new line in the read.
const BLOCKS = new Set([
  "ADDRESS", "ARTICLE", "ASIDE", "BLOCKQUOTE", "BR", "CAPTION", "DD", "DIV", "DL", "DT",
  "FIELDSET", "FIGCAPTION", "FIGURE", "FOOTER", "H1", "H2", "H3", "H4", "H5", "H6",
  "HEADER", "HR", "LI", "MAIN", "NAV", "OL", "P", "PRE", "SECTION", "TABLE", "TBODY",
  "TD", "TFOOT", "TH", "THEAD", "TR", "UL",
]);

// Embedded files are reported as omissions. They are never fetched.
const EMBEDS: Record<string, string> = {
  IFRAME: "src",
  EMBED: "src",
  OBJECT: "data",
  IMG: "src",
  VIDEO: "src",
  AUDIO: "src",
  SOURCE: "src",
};

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

type DomNode = {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<DomNode>;
  parentElement?: DomNode | null;
  nextSibling?: DomNode | null;
  getAttribute?: (name: string) => string | null;
  hasAttribute?: (name: string) => boolean;
};

function isHidden(element: DomNode): boolean {
  const role = element.getAttribute?.("role")?.toLowerCase();
  if (
    element.hasAttribute?.("hidden") ||
    element.nodeName.toUpperCase() === "DIALOG" ||
    element.getAttribute?.("aria-modal") === "true" ||
    element.getAttribute?.("aria-hidden") === "true" ||
    role === "dialog" ||
    role === "navigation"
  ) {
    return true;
  }
  const style = (element.getAttribute?.("style") ?? "").toLowerCase().replace(/\s+/g, "");
  let displayNone = false;
  let visibilityHidden = false;
  for (const decl of style.split(";")) {
    if (decl.startsWith("display:")) displayNone = decl.slice(8) === "none";
    else if (decl.startsWith("visibility:")) visibilityHidden = decl.slice(11) === "hidden";
  }
  return displayNone || visibilityHidden;
}

function isInsideTableHeader(element: DomNode): boolean {
  for (let cur = element.parentElement; cur; cur = cur.parentElement) {
    const tag = cur.nodeName.toUpperCase();
    if (tag === "TH") return true;
    if (tag === "TR" || tag === "TABLE" || tag === "BODY") return false;
  }
  return false;
}

function hasSkippedAncestor(element: DomNode): boolean {
  for (let cur = element.parentElement; cur; cur = cur.parentElement) {
    if (SKIPPED.has(cur.nodeName.toUpperCase()) || isHidden(cur)) return true;
  }
  return false;
}

function needsSpaceAfterTime(node: DomNode): boolean {
  const next = node.nextSibling;
  if (!next) return false;
  if (next.nodeType === ELEMENT_NODE) return true;
  if (next.nodeType === TEXT_NODE) {
    const first = (next.textContent ?? "")[0];
    return Boolean(first && !/[\s.,;:!?)\]]/.test(first));
  }
  return false;
}

function collect(node: DomNode, out: string[], embeds: string[]): void {
  if (node.nodeType === TEXT_NODE) {
    out.push((node.textContent ?? "").replace(/\s+/g, " "));
    return;
  }
  if (node.nodeType !== ELEMENT_NODE) return;

  const name = node.nodeName.toUpperCase();
  const inTableHeaderButton = name === "BUTTON" && isInsideTableHeader(node);
  if ((!inTableHeaderButton && SKIPPED.has(name)) || isHidden(node)) return;

  const attribute = EMBEDS[name];
  const reference = attribute ? node.getAttribute?.(attribute) : null;
  if (reference) embeds.push(reference);

  const block = BLOCKS.has(name);
  if (block) out.push("\n");
  for (const child of Array.from(node.childNodes)) collect(child, out, embeds);
  if (name === "TD" || name === "TH" || (name === "TIME" && needsSpaceAfterTime(node))) {
    out.push(" ");
  }
  if (block) out.push("\n");
}

// Ed and Canvas put this link first. It is an ordinary anchor, so it is not
// navigation and it is not marked hidden. It is not part of the page.
const SKIP_LINE =
  /^(?:skip to (?:the )?(?:main )?content)\s*[:\s-]*[.!?]?\s*$/i;

function tidy(raw: string): string {
  return raw
    .split("\n")
    .map((line) => line.replace(/ {2,}/g, " ").trim())
    .filter((line) => line !== "" && !SKIP_LINE.test(line))
    .join("\n");
}

function wrapFragment(html: string): string {
  return /<html[\s>]/i.test(html) ? html : `<!doctype html><html><body>${html}</body></html>`;
}

function extractFrom(node: DomNode): { text: string; references: string[] } {
  const pieces: string[] = [];
  const references: string[] = [];
  collect(node, pieces, references);
  return { text: tidy(pieces.join("")), references };
}

// HTML reader. Keeps visible text in reading order, preferring visible <main>
// or [role="main"] when present so app navigation and sidebars are excluded,
// while preserving page-wide embedded-file omissions.
export async function readHtml(bytes: Uint8Array): Promise<ReaderResult> {
  const { text: source } = decodeUtf8(bytes);
  const { document } = parseHTML(wrapFragment(source));
  const root = document.documentElement as unknown as DomNode | null;
  const full = root ? extractFrom(root) : { text: "", references: [] };

  let text = "";
  for (const candidate of Array.from(document.querySelectorAll('main, [role="main"]'))) {
    const node = candidate as unknown as DomNode;
    if (isHidden(node) || hasSkippedAncestor(node)) continue;
    const attempt = extractFrom(node);
    if (attempt.text !== "") {
      text = attempt.text;
      break;
    }
  }
  if (text === "") text = full.text;
  const references = full.references;
  const omissions: Omission[] = [...new Set(references)].map((reference) => ({
    kind: "embedded-file",
    reference,
  }));

  if (text === "") {
    return {
      status: "failed",
      passages: [],
      omissions,
      reason: "The page has no visible text.",
    };
  }

  return {
    status: "success",
    passages: splitPassages(text),
    omissions,
    reason: null,
  };
}
