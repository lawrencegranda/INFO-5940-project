import { hasPdfMagic, isPdfMime } from '../pdf-type.ts';
import { MAX_CAPTURE_BYTES, TOO_LARGE_REASON } from '../capture-size.ts';
import { FILE_EXTENSION, FILE_ROUTE } from './discover.ts';

// Reads one selected embed inside the page (content script), so the request
// is same-origin and the student's own LMS session applies. The bytes go back
// to the extension worker; this code never contacts the library.
import { scrubTree } from './scrub.ts';

// Business rule 2: the reasons a browser records for an embed with no bytes.
export type MissingReason = 'blocked embed' | 'login wall' | 'empty file' | 'cancelled capture' | 'not selected';

// A same-site file the site itself refused is not a blocked embed: the
// student sees what the site answered. Lawrence's 2026-12-11 decision on
// issue #14 adds these to rule 2. "blocked embed" stays for embeds the capture
// policy skips (a file on another site).
export type SiteReason = 'file not found' | 'access denied' | `couldn't download the file (HTTP ${number})` | "couldn't download the file" | typeof TOO_LARGE_REASON;

export type FailureReason = MissingReason | SiteReason;

export type EmbedRead = { bytesBase64: string } | { failureReason: FailureReason };

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export type ReadOptions = { pdfOnly?: boolean | 'declared'; fileOnly?: boolean };

// Require actual HTML document/fragment structure at the start (after optional
// XML declaration or leading comments) so Markdown/text notes containing literal
// HTML examples or `List<T>` generics are not misclassified as HTML.
const LEADING_HTML_DOCUMENT = /^<(?:!doctype\s+html\b|\/?(?:html|head|body)\b(?=[\s/>]))/i;
const LEADING_HTML_ELEMENT =
  /^<(?:!doctype\s+html\b|\/?(?:html|head|body|title|meta|link|script|style|form|input|textarea|select|button|iframe|frame|frameset|object|embed|svg|img|a|div|span|p|br|hr|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|section|article|header|footer|nav|main|template|video|audio|source|canvas|base)\b(?=[\s/>]))/i;
const LEADING_TAG_WITH_ATTR = /^<[a-z][a-z0-9:_-]*\s+[a-z][a-z0-9:_-]*\s*=/i;

function stripLeadingMarkupPrologue(text: string): string {
  let rest = text.replace(/^\uFEFF/, '').trimStart();
  while (true) {
    if (rest.startsWith('<?')) {
      const end = rest.indexOf('?>');
      if (end === -1) break;
      rest = rest.slice(end + 2).trimStart();
      continue;
    }
    if (rest.startsWith('<!--')) {
      const end = rest.indexOf('-->');
      if (end === -1) break;
      rest = rest.slice(end + 3).trimStart();
      continue;
    }
    break;
  }
  return rest;
}

function looksLikeHtmlMarkup(text: string, baseType: string, path: string): boolean {
  const leading = stripLeadingMarkupPrologue(text);
  if (LEADING_HTML_DOCUMENT.test(leading)) return true;
  if (baseType === 'text/markdown' || baseType === 'text/x-markdown' || /\.(?:md|markdown)$/i.test(path)) {
    return false;
  }
  if (baseType === 'text/plain' || /\.txt$/i.test(path)) {
    return LEADING_HTML_ELEMENT.test(leading) || LEADING_TAG_WITH_ATTR.test(leading);
  }
  return (
    LEADING_HTML_ELEMENT.test(leading) ||
    LEADING_TAG_WITH_ATTR.test(leading) ||
    /<(?:!doctype\s+html\b|html\b[\s>]|body\b[\s>])/i.test(leading.slice(0, 2048))
  );
}

function declaredCharset(contentType: string): string | null {
  return /charset=([^;]+)/i.exec(contentType)?.[1]?.trim().replace(/["']/g, '').toLowerCase() ?? null;
}

function bomCharset(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | 'utf-8' | null {
  if (bytes.length >= 2) {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
    if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  return null;
}

function looksLikeUtf16WithoutBom(bytes: Uint8Array): 'utf-16le' | 'utf-16be' | null {
  if (bytes.length < 4 || bytes.length % 2 !== 0) return null;
  if (bytes[0] !== 0 && bytes[1] === 0 && bytes[2] !== 0 && bytes[3] === 0) return 'utf-16le';
  if (bytes[0] === 0 && bytes[1] !== 0 && bytes[2] === 0 && bytes[3] !== 0) return 'utf-16be';
  return null;
}

function hasKnownBinaryMagic(bytes: Uint8Array): boolean {
  const b = bytes;
  const startsWith = (...sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);
  if (hasPdfMagic(b)) return true; // %PDF
  if (startsWith(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return true; // OLE2 CFBF (.doc, .xls, .ppt)
  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return true; // PNG
  if (startsWith(0xff, 0xd8, 0xff)) return true; // JPEG
  if (startsWith(0x47, 0x49, 0x46, 0x38)) return true; // GIF8
  if (startsWith(0x50, 0x4b, 0x03, 0x04) || startsWith(0x50, 0x4b, 0x05, 0x06)) return true; // ZIP/OOXML
  if (startsWith(0x52, 0x49, 0x46, 0x46)) return true; // RIFF
  if (startsWith(0x1f, 0x8b)) return true; // GZIP
  return false;
}

function expectsMagicBinary(type: string): boolean {
  return (
    type === 'application/pdf' ||
    type.startsWith('application/msword') ||
    type.startsWith('application/vnd.') ||
    type.startsWith('application/zip') ||
    type.startsWith('application/gzip') ||
    (type.startsWith('image/') && !type.includes('svg')) ||
    type.startsWith('video/') ||
    type.startsWith('audio/')
  );
}

type Payload =
  | { kind: 'html'; text: string }
  | { kind: 'safe-non-html' }
  | { kind: 'unsafe' };

function decodeText(bytes: Uint8Array, contentType: string): string | null {
  const charset = bomCharset(bytes) ?? declaredCharset(contentType) ?? looksLikeUtf16WithoutBom(bytes) ?? 'utf-8';
  try {
    return new TextDecoder(charset, { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function classifyPayload(
  bytes: Uint8Array,
  contentType: string,
  expectsHtml: boolean,
  baseType: string,
  path: string,
): Payload {
  if (!expectsHtml && (baseType === 'application/pdf' ? hasPdfMagic(bytes) : hasKnownBinaryMagic(bytes))) {
    return { kind: 'safe-non-html' };
  }
  const decoded = decodeText(bytes, contentType);
  if (decoded === null) return { kind: 'unsafe' };
  if (expectsHtml || looksLikeHtmlMarkup(decoded, baseType, path)) {
    return { kind: 'html', text: decoded };
  }
  if (expectsMagicBinary(baseType) || decoded.includes('\0')) return { kind: 'unsafe' };
  return { kind: 'safe-non-html' };
}

export async function readEmbed(address: string, pageOrigin: string, send: typeof fetch = fetch, options: ReadOptions = {}): Promise<EmbedRead> {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return { failureReason: 'blocked embed' };
  }
  // Only same-site files (infrastructure design, capture boundary).
  if (url.origin !== pageOrigin) return { failureReason: 'blocked embed' };
  let response: Response;
  try {
    response = await send(url.href, { credentials: 'same-origin', redirect: 'follow' });
  } catch (error) {
    // Same-origin, so this is not a CORS block: the browser gave no usable
    // response.
    return { failureReason: (error as Error)?.name === 'AbortError' ? 'cancelled capture' : "couldn't download the file" };
  }
  if (response.status === 401) return { failureReason: 'login wall' };
  if (response.status === 403) return { failureReason: 'access denied' };
  if (response.status === 404) return { failureReason: 'file not found' };
  if (!response.ok) return { failureReason: `couldn't download the file (HTTP ${response.status})` };
  const landed = response.url ? new URL(response.url) : url;
  const askedForPage = /\.x?html?$/i.test(url.pathname);
  const type = (response.headers.get('content-type') ?? '').toLowerCase();
  const baseType = type.split(';', 1)[0].trim();
  const isHtmlType = type.includes('text/html') || type.includes('application/xhtml+xml');
  // A redirect to an HTML page (here or on another site) when the link was not
  // to a page is a sign-in page rather than the file.
  if (response.redirected && isHtmlType && !askedForPage) return { failureReason: 'login wall' };
  // Landing on another site is accepted only when the site handed a same-site
  // download to its file host and the browser shared a typed, non-HTML file
  // (Canvas does this). Anything else there is treated as a sign-in page.
  if (landed.origin !== pageOrigin && (isHtmlType || type === '')) return { failureReason: 'login wall' };
  // The save travels to the library as base64 JSON, so a file past the shared
  // budget is refused here, before it is buffered and sent.
  const declaredLength = Number(response.headers.get('content-length') ?? '');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_CAPTURE_BYTES) {
    return { failureReason: TOO_LARGE_REASON };
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > MAX_CAPTURE_BYTES) return { failureReason: TOO_LARGE_REASON };
  if (bytes.byteLength === 0) return { failureReason: 'empty file' };
  const contentType = response.headers.get('content-type') ?? '';
  const textPathHint =
    (baseType === '' || baseType === 'application/octet-stream' || baseType === 'text/plain') &&
    (askedForPage || /\.x?html?$/i.test(landed.pathname));
  const isXhtml = baseType === 'application/xhtml+xml' || /\.xhtml$/i.test(landed.pathname);
  const classified = classifyPayload(bytes, contentType, isHtmlType || textPathHint, baseType, landed.pathname);
  if (classified.kind === 'unsafe') return { failureReason: "couldn't download the file" };
  if (classified.kind === 'html' && landed.origin !== pageOrigin) return { failureReason: 'login wall' };
  if (classified.kind === 'html' && response.redirected && !askedForPage) return { failureReason: 'login wall' };
  // A file link that answers with an HTML page (Canvas's preview page) is not
  // the file, so nothing is saved in its place (Step 8 finding).
  const fileLink = options.fileOnly || ((FILE_EXTENSION.test(url.pathname) || FILE_ROUTE.test(url.pathname)) && !askedForPage);
  if (fileLink && classified.kind === 'html') return { failureReason: "couldn't download the file" };
  // A link that only looked like a PDF counts as a file only if it is one.
  const declaredBinary = options.pdfOnly === 'declared' && (baseType === 'application/octet-stream' || baseType === '');
  const pdfMime = isPdfMime(baseType) || declaredBinary;
  if (options.pdfOnly && (!pdfMime || !hasPdfMagic(bytes))) {
    return { failureReason: "couldn't download the file" };
  }
  if (classified.kind !== 'html') return { bytesBase64: toBase64(bytes) };
  const scrubbed = scrubDecodedHtml(classified.text, isXhtml);
  if (!scrubbed) return { failureReason: "couldn't download the file" };
  return { bytesBase64: toBase64(scrubbed) };
}

function scrubDecodedHtml(text: string, isXhtml = false): Uint8Array | null {
  if (typeof DOMParser === 'undefined') return null;
  const parsed = new DOMParser().parseFromString(text, isXhtml ? 'application/xhtml+xml' : 'text/html');
  if (isXhtml && (!parsed.documentElement || parsed.querySelector('parsererror'))) {
    return null;
  }
  scrubTree(parsed.documentElement);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(text)?.[0].trim();
  const serialized =
    isXhtml && typeof XMLSerializer !== 'undefined'
      ? new XMLSerializer().serializeToString(parsed.documentElement)
      : parsed.documentElement.outerHTML;
  return new TextEncoder().encode((doctype ? doctype + '\n' : '') + serialized);
}
