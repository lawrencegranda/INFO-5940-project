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

// Follow-up plan Step 4: a frame, embed or object the student cannot see on
// the page is machinery (a message relay, a blank frame), not a file, so it is
// not listed. Only what the page shows decides this, never the item's name: a
// coding class's files may not look like files. The size check needs a real
// layout engine, so it runs only where the browser offers checkVisibility().
function seenOnPage(element: Element): boolean {
  if (element.closest('[aria-hidden="true"]')) return false;
  if (element.getAttribute('width') === '0' || element.getAttribute('height') === '0') return false;
  const shown = element as Element & { checkVisibility?: () => boolean };
  if (typeof shown.checkVisibility === 'function') {
    if (!shown.checkVisibility()) return false;
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return false;
  }
  return true;
}

// Canvas shows one file at three addresses: its preview page `/files/<id>`,
// the file itself `/files/<id>/download`, and the viewer frame on the preview
// page. They are one row, with the download address (finding 2: the preview
// address saved Canvas's HTML page instead of the PDF).
const CANVAS_FILE = /\/files\/(\d+)(\/download)?$/;
const CANVAS_VIEWER = /\/canvadoc_session$/;

function canvasFile(url: URL): { id: string; download: boolean } | null {
  const match = CANVAS_FILE.exec(url.pathname);
  return match ? { id: `${url.origin}:${match[1]}`, download: match[2] !== undefined } : null;
}

function withoutDownload(label: string): string {
  return label.replace(/^download\s+/i, '').trim() || label;
}

export function findEmbeds(doc: Document, pageAddress: string): Embed[] {
  const page = new URL(pageAddress);
  const pageKey = cleanUrl(pageAddress);
  const pageFile = canvasFile(page);
  const found = new Map<string, Embed>();
  const add = (raw: string | null, text: string | null | undefined, media: boolean, framed: boolean) => {
    if (raw?.trim().toLowerCase() === 'about:blank') return;
    const url = absolute(raw, pageAddress);
    if (!url) return;
    url.hash = '';
    const looksLikeFile = FILE_EXTENSION.test(url.pathname) || FILE_ROUTE.test(url.pathname);
    if (!media && !framed && !looksLikeFile) return;
    const address = url.href;
    const key = cleanUrl(address);
    if (key === pageKey) return;
    const kind: Embed['kind'] = media ? 'media' : url.origin === page.origin ? 'file' : 'blocked';
    const file = media ? null : canvasFile(url);
    if (!file) {
      if (!found.has(key)) found.set(key, { address, label: labelFor(url, text), kind });
      return;
    }
    const fileKey = `canvas-file:${file.id}`;
    const label = withoutDownload(labelFor(url, text));
    const earlier = found.get(fileKey);
    if (!earlier) {
      // The page's own file is only listed by its download address.
      if (!file.download && pageFile?.id === file.id) return;
      found.set(fileKey, { address, label, kind });
      return;
    }
    // Keep the first row's place in the list; take the download address.
    if (file.download && !CANVAS_FILE.exec(new URL(earlier.address).pathname)?.[2]) {
      found.set(fileKey, { address, label: earlier.label || label, kind });
    }
  };
  for (const link of doc.querySelectorAll('a[href]')) add(link.getAttribute('href'), link.textContent, false, false);
  const frames = [
    ...[...doc.querySelectorAll('iframe[src], embed[src]')].map((frame) => ({ frame, src: frame.getAttribute('src') })),
    ...[...doc.querySelectorAll('object[data]')].map((frame) => ({ frame, src: frame.getAttribute('data') })),
  ];
  for (const { frame, src } of frames) {
    if (!seenOnPage(frame)) continue;
    // Canvas's document viewer shows the page's own file, which is listed by
    // its download address already.
    const url = absolute(src, pageAddress);
    if (url && CANVAS_VIEWER.test(url.pathname) && pageFile && found.has(`canvas-file:${pageFile.id}`)) continue;
    add(src, frame.getAttribute('title'), false, true);
  }
  for (const media of doc.querySelectorAll('video[src], audio[src], video source[src], audio source[src]')) {
    add(media.getAttribute('src'), media.getAttribute('title'), true, false);
  }
  return [...found.values()];
}
