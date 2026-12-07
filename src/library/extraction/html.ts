import { parseHTML } from "linkedom";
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
  return Boolean(
    element.hasAttribute?.("hidden") || element.getAttribute?.("aria-hidden") === "true",
  );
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
  if (name === "TD" || name === "TH") out.push(" ");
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

// HTML reader. Keeps visible text in reading order. The whole read is one
// range passage here; Step 4 splits text into smaller passages.
export async function readHtml(bytes: Uint8Array): Promise<ReaderResult> {
  const { text: source } = decodeUtf8(bytes);
  const { document } = parseHTML(wrapFragment(source));
  const root = document.documentElement as unknown as DomNode | null;

  const pieces: string[] = [];
  const references: string[] = [];
  if (root) collect(root, pieces, references);

  const text = tidy(pieces.join(""));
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
    passages: [{ text, location: { kind: "range", start: 0, end: text.length } }],
    omissions,
    reason: null,
  };
}
