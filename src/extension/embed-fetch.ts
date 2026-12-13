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
export type SiteReason = 'file not found' | 'access denied' | `couldn't download the file (HTTP ${number})` | "couldn't download the file";

export type FailureReason = MissingReason | SiteReason;

export type EmbedRead = { bytesBase64: string } | { failureReason: FailureReason };

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

export type ReadOptions = { pdfOnly?: boolean };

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
  const askedForPage = /\.html?$/i.test(url.pathname);
  const type = (response.headers.get('content-type') ?? '').toLowerCase();
  const isHtml = type.includes('text/html');
  // A redirect to an HTML page (here or on another site) when the link was not
  // to a page is a sign-in page rather than the file.
  if (response.redirected && isHtml && !askedForPage) return { failureReason: 'login wall' };
  // Landing on another site is accepted only when the site handed a same-site
  // download to its file host and the browser shared a typed, non-HTML file
  // (Canvas does this). Anything else there is treated as a sign-in page.
  if (landed.origin !== pageOrigin && (isHtml || type === '')) return { failureReason: 'login wall' };
  // A file link that answers with an HTML page (Canvas's preview page) is not
  // the file, so nothing is saved in its place (Step 8 finding).
  const fileLink = (FILE_EXTENSION.test(url.pathname) || FILE_ROUTE.test(url.pathname)) && !askedForPage;
  if (fileLink && isHtml) return { failureReason: "couldn't download the file" };
  // A link that only looked like a PDF counts as a file only if it is one.
  if (options.pdfOnly && !type.startsWith('application/pdf')) return { failureReason: "couldn't download the file" };
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength === 0) return { failureReason: 'empty file' };
  const contentType = response.headers.get('content-type') ?? '';
  return { bytesBase64: toBase64(isHtml ? scrubbedFile(bytes, contentType) : bytes) };
}

// Follow-up plan Step 6: a saved web page (an HTML file) loses its login
// tokens the same way the page itself does. Only UTF-8 pages are rewritten, so
// no text changes encoding; DOMParser exists in the page, where this runs.
export function scrubbedFile(bytes: Uint8Array, contentType: string): Uint8Array {
  const charset = /charset=([^;]+)/i.exec(contentType)?.[1]?.trim().replace(/"/g, '').toLowerCase();
  if ((charset && charset !== 'utf-8' && charset !== 'utf8') || typeof DOMParser === 'undefined') return bytes;
  const text = new TextDecoder('utf-8').decode(bytes);
  const parsed = new DOMParser().parseFromString(text, 'text/html');
  scrubTree(parsed.documentElement);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(text)?.[0].trim();
  return new TextEncoder().encode((doctype ? doctype + '\n' : '') + parsed.documentElement.outerHTML);
}
