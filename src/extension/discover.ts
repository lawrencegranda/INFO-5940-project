import { cleanUrl } from './clean-url.ts';

// An embedded or linked item found on the page (US-03). Every item starts
// unselected in the popup; only items the student ticks are fetched.
export type Embed = {
  address: string;
  label: string;
  downloadAddress?: string;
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
const CANVAS_FILE = /^((?:\/courses\/\d+)?\/files\/\d+)(?:\/(download|preview))?$/;

function canvasDownload(url: URL): string {
  const request = new URL(url);
  if (!request.pathname.endsWith('/download')) {
    request.pathname = request.pathname.replace(/\/preview$/, '') + '/download';
    request.searchParams.delete('wrap');
    request.searchParams.set('download_frd', '1');
  }
  return request.href;
}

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

function declaresPdf(element: Element): boolean {
  const type = element.getAttribute('type')?.split(';', 1)[0]?.trim().toLowerCase();
  return type === 'application/pdf' || type === 'application/x-pdf' || type === 'text/pdf';
}

export function findEmbeds(doc: Document, pageAddress: string): Embed[] {
  const page = new URL(pageAddress);
  const pageKey = cleanUrl(pageAddress);
  const canvas = /(^|\.)instructure\.com$/i.test(page.hostname)
    || doc.querySelector('#global_nav_courses_link, .ic-app-header') !== null;
  const found = new Map<string, Embed>();
  // For a numbered file, which row it has and whether that row is the download.
  const numbered = new Map<string, { key: string; rank: number }>();
  const add = (raw: string | null, text: string | null | undefined, media: boolean, framed: boolean, declaredPdf = false) => {
    const url = absolute(raw, pageAddress);
    if (!url) return;
    url.hash = '';
    const looksLikeFile = FILE_EXTENSION.test(url.pathname) || FILE_ROUTE.test(url.pathname);
    const mightBePdf = !media && !framed && !looksLikeFile && url.origin === page.origin
      && (PDF_SEGMENT.test(url.pathname) || PDF_TEXT.test(text ?? ''));
    if (!media && !framed && !looksLikeFile && !mightBePdf && !(canvas && CANVAS_FILE.test(url.pathname))) return;
    const kind: Embed['kind'] = media ? 'media' : url.origin === page.origin ? 'file' : 'blocked';
    const canvasFile = canvas && kind === 'file' ? CANVAS_FILE.exec(url.pathname) : null;
    const match = canvasFile ?? (!media && !framed && kind === 'file' ? NUMBERED_FILE.exec(url.pathname) : null);
    const wrapped = canvasFile && url.searchParams.get('wrap') === '1';
    const download = match?.[2] === '/download' || match?.[2] === 'download';
    // Canvas's course/file IDs identify the source. Its download query and
    // verifier belong to the network request, never to the saved identity.
    const normalized = canvasFile && match
      ? url.origin + match[1] + '/download?download_frd=1'
      : undefined;
    const address = normalized ?? url.href;
    const request = canvasFile ? canvasDownload(url) : url.href;
    const downloadAddress = request !== address ? request : undefined;
    const key = cleanUrl(address);
    if (key === pageKey || cleanUrl(url.href) === pageKey) return;
    const duplicate = found.get(key);
    if (!normalized && duplicate) {
      if (declaredPdf && duplicate.kind === 'file') found.set(key, { ...duplicate, pdfOnly: true });
      return;
    }
    const embed: Embed = {
      address, label: labelFor(url, text), kind,
      ...(downloadAddress ? { downloadAddress } : {}),
      ...(mightBePdf || declaredPdf ? { pdfOnly: true as const } : {}),
    };
    if (match) {
      const fileId = url.origin + match[1];
      const rank = download ? 2 : wrapped ? 1 : 0;
      const seen = numbered.get(fileId);
      if (seen) {
        const row = found.get(seen.key)!;
        const chosen = rank > seen.rank ? { ...embed, label: row.label } : row;
        found.set(seen.key, {
          ...chosen,
          ...(!framed && !download && seen.rank === 2 ? { label: embed.label } : {}),
          ...(row.pdfOnly || embed.pdfOnly ? { pdfOnly: true as const } : {}),
        });
        numbered.set(fileId, { key: seen.key, rank: Math.max(seen.rank, rank) });
        return;
      }
      numbered.set(fileId, { key, rank });
      if (download) embed.label = withoutDownload(embed.label);
    }
    found.set(key, embed);
  };
  for (const link of doc.querySelectorAll('a[href]')) {
    if (isHiddenElement(link)) continue;
    add(link.getAttribute('href'), link.textContent, false, false);
  }
  const pageFile = NUMBERED_FILE.exec(page.pathname);
  const pageFileListed = pageFile !== null && numbered.has(page.origin + pageFile[1]);
  for (const frame of doc.querySelectorAll('iframe[src], embed[src]')) {
    if (isHiddenElement(frame)) continue;
    const src = absolute(frame.getAttribute('src'), pageAddress);
    if (src && CANVAS_VIEWER.test(src.pathname)) {
      if (pageFileListed) continue;
      const file = canvas && src.origin === page.origin && CANVAS_FILE.exec(page.pathname);
      if (file && file[2] !== 'download') {
        add(canvasDownload(page), frame.getAttribute('title'), false, false);
        continue;
      }
    }
    add(frame.getAttribute('src'), frame.getAttribute('title'), false, true, declaresPdf(frame));
  }
  for (const object of doc.querySelectorAll('object[data]')) {
    if (!isHiddenElement(object)) {
      add(object.getAttribute('data'), object.getAttribute('title'), false, true, declaresPdf(object));
    }
  }
  for (const media of doc.querySelectorAll('video[src], audio[src], video source[src], audio source[src]')) {
    if (!isHiddenElement(media)) add(media.getAttribute('src'), media.getAttribute('title'), true, false);
  }
  return [...found.values()];
}
