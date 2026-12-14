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
  // A same-site link that only looks like a PDF (its text says PDF, or its
  // path has a /pdf/ segment) but has no file extension. It is saved only if
  // the download really is a PDF (Step 8 arXiv finding).
  pdfOnly?: true;
};

// Links to other web pages are not files; only frames and these extensions are.
export const FILE_EXTENSION = /\.(pdf|docx?|pptx?|xlsx?|txt|csv|md|rtf|odt|odp|ods)$/i;
// LMS download routes that do not end in a file extension.
export const FILE_ROUTE = /\/files\/\d+(?:\/download)?$|\/download$|\/attachments?\/[^/]+$/i;
// A link that says PDF, or a path with a /pdf/ segment.
const PDF_TEXT = /\bpdf\b/i;
const PDF_SEGMENT = /(^|\/)pdf(\/|$)/i;

// A numbered LMS file: its preview (/files/N) and its download
// (/files/N/download) are two links to one file.
const NUMBERED_FILE = /^(.*\/files\/\d+)(\/download)?$/;
const CANVAS_COURSE_FILE = /^\/courses\/\d+\/files\/\d+$/;

// A frame the student cannot see (such as Canvas's post_message_forwarding)
// is page plumbing, not something to save. Only what the page shows decides
// this, never the item's name: a coding class's files may not look like files
// (follow-up plan Step 4). The size check needs a real layout engine, so it
// runs only where the browser offers checkVisibility().
function isHiddenElement(element: Element): boolean {
  if (element.hasAttribute('hidden')) return true;
  if (element.closest('[hidden], [aria-hidden="true"]')) return true;
  for (let cur: Element | null = element; cur; cur = cur.parentElement) {
    const style = (cur.getAttribute('style') ?? '').toLowerCase().replace(/\s+/g, '');
    if (/(^|;)display:none/.test(style) || /(^|;)visibility:hidden/.test(style)) return true;
  }
  if (element.getAttribute('width') === '0' || element.getAttribute('height') === '0') return true;
  const shown = element as Element & { checkVisibility?: () => boolean };
  if (typeof shown.checkVisibility === 'function') {
    if (!shown.checkVisibility()) return true;
    const box = element.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return true;
  }
  return false;
}

// Canvas's document viewer shows the file of the page it sits on. When that
// file already has a row (by its download link), the viewer is not listed
// again (follow-up plan Step 4).
const CANVAS_VIEWER = /\/canvadoc_session$/;

// A download link's text often starts with "Download"; the file's name does not.
function withoutDownload(label: string): string {
  return label.replace(/^download\s+/i, '').trim() || label;
}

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
  // For a numbered file, which row it has and whether that row is the download.
  const numbered = new Map<string, { key: string; download: boolean }>();
  const add = (raw: string | null, text: string | null | undefined, media: boolean, framed: boolean) => {
    const url = absolute(raw, pageAddress);
    if (!url) return;
    url.hash = '';
    const looksLikeFile = FILE_EXTENSION.test(url.pathname) || FILE_ROUTE.test(url.pathname);
    const mightBePdf = !media && !framed && !looksLikeFile && url.origin === page.origin
      && (PDF_SEGMENT.test(url.pathname) || PDF_TEXT.test(text ?? ''));
    if (!media && !framed && !looksLikeFile && !mightBePdf) return;
    const address = url.href;
    const key = cleanUrl(address);
    if (key === pageKey || found.has(key)) return;
    const kind: Embed['kind'] = media ? 'media' : url.origin === page.origin ? 'file' : 'blocked';
    const embed: Embed = { address, label: labelFor(url, text), kind, ...(mightBePdf ? { pdfOnly: true as const } : {}) };
    const match = !media && !framed && kind === 'file' ? NUMBERED_FILE.exec(url.pathname) : null;
    if (match) {
      const fileId = url.origin + match[1];
      const download = Boolean(match[2]);
      const seen = numbered.get(fileId);
      if (seen) {
        // One row per file: fetch the download (the file itself, not the HTML
        // preview) and keep the preview link's name, which is the file name.
        const row = found.get(seen.key)!;
        if (download && !seen.download) found.set(seen.key, { ...row, address });
        if (!download && seen.download) found.set(seen.key, { ...row, label: embed.label });
        numbered.set(fileId, { key: seen.key, download: seen.download || download });
        return;
      }
      numbered.set(fileId, { key, download });
      if (download) embed.label = withoutDownload(embed.label);
    }
    found.set(key, embed);
  };
  for (const link of doc.querySelectorAll('a[href]')) {
    if (isHiddenElement(link)) continue;
    add(link.getAttribute('href'), link.textContent, false, false);
  }
  // Canvas sometimes exposes only a wrapped preview as an anchor. Give
  // explicit download links priority, then resolve the remaining previews.
  for (const { key, download } of numbered.values()) {
    if (download) continue;
    const embed = found.get(key)!;
    const url = new URL(embed.address);
    if (!CANVAS_COURSE_FILE.test(url.pathname) || url.searchParams.get('wrap') !== '1') continue;
    url.pathname += '/download';
    url.searchParams.delete('wrap');
    url.searchParams.set('download_frd', '1');
    found.set(key, { ...embed, address: url.href });
  }
  const pageFile = NUMBERED_FILE.exec(page.pathname);
  const pageFileListed = pageFile !== null && numbered.has(page.origin + pageFile[1]);
  for (const frame of doc.querySelectorAll('iframe[src], embed[src]')) {
    if (isHiddenElement(frame)) continue;
    const src = absolute(frame.getAttribute('src'), pageAddress);
    if (src && pageFileListed && CANVAS_VIEWER.test(src.pathname)) continue;
    add(frame.getAttribute('src'), frame.getAttribute('title'), false, true);
  }
  for (const object of doc.querySelectorAll('object[data]')) {
    if (!isHiddenElement(object)) add(object.getAttribute('data'), object.getAttribute('title'), false, true);
  }
  for (const media of doc.querySelectorAll('video[src], audio[src], video source[src], audio source[src]')) {
    if (!isHiddenElement(media)) add(media.getAttribute('src'), media.getAttribute('title'), true, false);
  }
  return [...found.values()];
}
