import { cleanUrl } from './clean-url.ts';

// An embedded or linked item found on the page (US-03). Every item starts
// unselected in the popup; only items the student ticks are fetched.
export type Embed = {
  address: string;
  label: string;
  // 'file': can be fetched and saved. 'media': audio or video, listed but not
  // supported in this build. 'blocked': on another site, so the browser will
  // not hand the bytes to this page; listed with its reason.
  kind: 'file' | 'media' | 'blocked';
};

// Links to other web pages are not files; only frames and these extensions are.
const FILE_EXTENSION = /\.(pdf|docx?|pptx?|xlsx?|txt|csv|md|rtf|odt|odp|ods)$/i;
// LMS download routes that do not end in a file extension.
const FILE_ROUTE = /\/files\/\d+(?:\/download)?$|\/download$|\/attachments?\/[^/]+$/i;

function absolute(raw: string | null, base: string): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

function labelFor(url: URL, text: string | null | undefined): string {
  const trimmed = (text ?? '').replace(/\s+/g, ' ').trim();
  if (trimmed) return trimmed.slice(0, 120);
  const last = url.pathname.split('/').filter(Boolean).pop();
  try {
    return last ? decodeURIComponent(last) : url.host;
  } catch {
    return last ?? url.host;
  }
}

export function findEmbeds(doc: Document, pageAddress: string): Embed[] {
  const page = new URL(pageAddress);
  const pageKey = cleanUrl(pageAddress);
  const found = new Map<string, Embed>();
  const add = (raw: string | null, text: string | null | undefined, media: boolean, framed: boolean) => {
    const url = absolute(raw, pageAddress);
    if (!url) return;
    url.hash = '';
    const looksLikeFile = FILE_EXTENSION.test(url.pathname) || FILE_ROUTE.test(url.pathname);
    if (!media && !framed && !looksLikeFile) return;
    const address = url.href;
    const key = cleanUrl(address);
    if (key === pageKey || found.has(key)) return;
    const kind: Embed['kind'] = media ? 'media' : url.origin === page.origin ? 'file' : 'blocked';
    found.set(key, { address, label: labelFor(url, text), kind });
  };
  for (const link of doc.querySelectorAll('a[href]')) add(link.getAttribute('href'), link.textContent, false, false);
  for (const frame of doc.querySelectorAll('iframe[src], embed[src]')) add(frame.getAttribute('src'), frame.getAttribute('title'), false, true);
  for (const object of doc.querySelectorAll('object[data]')) add(object.getAttribute('data'), object.getAttribute('title'), false, true);
  for (const media of doc.querySelectorAll('video[src], audio[src], video source[src], audio source[src]')) {
    add(media.getAttribute('src'), media.getAttribute('title'), true, false);
  }
  return [...found.values()];
}
