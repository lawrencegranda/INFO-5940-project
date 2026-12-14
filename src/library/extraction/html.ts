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
  getAttribute?: (name: string) => string | null;
  hasAttribute?: (name: string) => boolean;
};

function isHidden(element: DomNode): boolean {
  if (
    element.hasAttribute?.("hidden") ||
    element.getAttribute?.("aria-hidden") === "true" ||
    element.getAttribute?.("role")?.toLowerCase() === "navigation"
  ) {
    return true;
  }
  const style = (element.getAttribute?.("style") ?? "").toLowerCase().replace(/\s+/g, "");
  return /(^|;)display:none/.test(style) || /(^|;)visibility:hidden/.test(style);
}

function collect(node: DomNode, out: string[], embeds: string[]): void {
  if (node.nodeType === TEXT_NODE) {
    out.push((node.textContent ?? "").replace(/\s+/g, " "));
    return;
  }
  if (node.nodeType !== ELEMENT_NODE) return;

  const name = node.nodeName.toUpperCase();
  if (SKIPPED.has(name) || isHidden(node)) return;

  const attribute = EMBEDS[name];
  const reference = attribute ? node.getAttribute?.(attribute) : null;
  if (reference) embeds.push(reference);

  const block = BLOCKS.has(name);
  if (block) out.push("\n");
  for (const child of Array.from(node.childNodes)) collect(child, out, embeds);
  if (name === "TD" || name === "TH" || name === "TIME") out.push(" ");
  if (block) out.push("\n");
}

function tidy(raw: string): string {
  return raw
    .split("\n")
    .map((line) => line.replace(/ {2,}/g, " ").trim())
    .filter((line) => line !== "")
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

// HTML reader. Keeps visible text in reading order, preferring <main> or
// [role="main"] when present so app navigation and sidebars are excluded.
export async function readHtml(bytes: Uint8Array): Promise<ReaderResult> {
  const { text: source } = decodeUtf8(bytes);
  const { document } = parseHTML(wrapFragment(source));
  const root = document.documentElement as unknown as DomNode | null;

  let extracted: { text: string; references: string[] } | null = null;
  for (const candidate of Array.from(document.querySelectorAll('main, [role="main"]'))) {
    const attempt = extractFrom(candidate as unknown as DomNode);
    if (attempt.text !== "") {
      extracted = attempt;
      break;
    }
  }
  if (!extracted) {
    extracted = root ? extractFrom(root) : { text: "", references: [] };
  }

  const { text, references } = extracted;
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
