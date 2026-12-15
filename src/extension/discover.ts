import { canvasAttachment, canvasSource, hasAlternateBody, isKnownCanvas } from '../canvas-file.ts';
import { isPdfMime } from '../pdf-type.ts';
import { cleanUrl } from './clean-url.ts';

// An embedded or linked item found on the page (US-03). Every item starts
// unselected in the popup; only items the student ticks are fetched.
export type Embed = {
  address: string;
  label: string;
  downloadAddress?: string;
  // Other routes for the same file, in order of preference.
  downloadAddresses?: string[];
  canvasAttachment?: true;
  // 'file': can be fetched and saved. 'media': audio or video, listed but not
  // supported in this build. 'blocked': on another site, so the browser will
  // not hand the bytes to this page; listed with its reason.
  kind: 'file' | 'media' | 'blocked';
  // A same-site link that only looks like a PDF (its text says PDF, or its
  // path has a /pdf/ segment) but has no file extension. It is saved only if
  // the download really is a PDF (Step 8 arXiv finding).
  pdfOnly?: true | 'declared';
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
function canvasDownload(url: URL): string {
  const request = new URL(url);
  if (!request.pathname.endsWith('/download')) {
    request.pathname = request.pathname.replace(/\/(?:file_)?preview$/, '') + '/download';
    request.searchParams.delete('wrap');
    request.searchParams.delete('annotate');
    request.searchParams.set('download_frd', '1');
  }
  return request.href;
}

// A frame the student cannot see (such as Canvas's post_message_forwarding)
// is page plumbing, not something to save. Only what the page shows decides
// this, never the item's name: a coding class's files may not look like files
// (follow-up plan Step 4). The size check needs a real layout engine, so it
// runs only where the browser offers checkVisibility().
function isMarkedHidden(element: Element): boolean {
  if (element.hasAttribute('hidden')) return true;
  if (element.closest('[hidden], [aria-hidden="true"]')) return true;
  for (let cur: Element | null = element; cur; cur = cur.parentElement) {
    const style = (cur.getAttribute('style') ?? '').toLowerCase().replace(/\s+/g, '');
    if (/(^|;)display:none/.test(style) || /(^|;)visibility:hidden/.test(style)) return true;
  }
  return element.getAttribute('width') === '0' || element.getAttribute('height') === '0';
}

function isHiddenElement(element: Element): boolean {
  if (isMarkedHidden(element)) return true;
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

// Link text that names the action, not the file ("Download", "View PDF").
// A row shows the file's name, so such text is replaced by a better source.
const ACTION_LABEL = /^(?:click here|here|this|link here|this link|download(?: (?:all|file|document|pdf))?|open(?: (?:file|document|pdf))?|preview(?: (?:file|document|pdf))?|view(?: (?:file|pdf|document))?|show(?: (?:file|pdf|document))?|file|document|pdf|link)$/i;

function cleanLabel(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

const FORMAT_TOKEN = /^(?:pdf|docx?|pptx?|xlsx?|txt|csv|md|rtf|odt|odp|ods|png|jpe?g)$/i;
const SIZE_TOKEN = /^[\d.]+\s*(?:kb|mb|gb|b)$/i;

function isFormatOrSizeRemnant(name: string): boolean {
  const trimmed = name.trim();
  const inner = trimmed.replace(/^\((.*)\)$/u, "$1").trim();
  if (FORMAT_TOKEN.test(trimmed) || SIZE_TOKEN.test(trimmed)) return true;
  if (trimmed.startsWith("(") && trimmed.endsWith(")") && (FORMAT_TOKEN.test(inner) || SIZE_TOKEN.test(inner))) {
    return true;
  }
  return /^pdf\s*\(\s*[\d.]+\s*(?:kb|mb|gb|b)\s*\)$/i.test(trimmed);
}

// A usable name: not empty, not an action word, not only a format or size,
// and without a leading "Download " when the link pairs that word with the name.
export function fileNameCandidate(raw: string | null | undefined): string | null {
  const cleaned = cleanLabel(raw);
  if (!cleaned) return null;
  const name = withoutDownload(cleaned);
  if (isFormatOrSizeRemnant(name)) return null;
  return ACTION_LABEL.test(name) ? null : name.slice(0, 120);
}

// A nearby element whose whole text is a file name, such as the heading in
// Canvas's file preview or the name beside a download icon.
const FULL_FILENAME = /^[^/\\\n]{1,96}\.(?:pdf|docx?|pptx?|xlsx?|txt|csv|md|rtf|odt|odp|ods)$/i;

// The link's own row, so a sibling row's name is never borrowed.
const OWN_ROW = 'tr, li, .ig-row, [role="row"], .file-preview-header';
const SHOW_ELEMENT = 1;
const NEARBY_LIMIT = 300;

// A name inside this container, stopping as soon as one is found.
function nameWithin(link: Element, container: Element): string | null {
  const walker = link.ownerDocument!.createTreeWalker(container, SHOW_ELEMENT);
  let seen = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const element = node as Element;
    if (element === link || link.contains(element) || element.contains(link)) continue;
    if (isMarkedHidden(element)) continue;
    if ((seen += 1) > NEARBY_LIMIT) return null;
    if (element.children.length > 0) continue;
    const name = fileNameCandidate(element.textContent);
    if (name && FULL_FILENAME.test(name)) return name;
  }
  return null;
}

function nearbyFileName(link: Element): string | null {
  const row = link.closest(OWN_ROW);
  if (row) return nameWithin(link, row);
  // A page without rows: a name in the link's own wrapper only, so a
  // neighbour's file name cannot be borrowed.
  const container = link.parentElement;
  return container && container !== link.ownerDocument?.body ? nameWithin(link, container) : null;
}

// The name is often not the link's own text. Canvas's download icon says only
// "Download" while the file's name sits in the link's title, its accessible
// name, a browser download name, an image's alt text, nearby text, or the URL.
function linkLabel(link: Element, url: URL, text: string | null | undefined): string {
  const named = fileNameCandidate(text);
  if (named) return named;
  for (const attribute of ['title', 'aria-label', 'download']) {
    const value = fileNameCandidate(link.getAttribute(attribute));
    if (value) return value;
  }
  for (const image of link.querySelectorAll('img[alt]')) {
    const value = fileNameCandidate(image.getAttribute('alt'));
    if (value) return value;
  }
  // A URL names the file only when its last segment has a file extension;
  // /files/42/download has none, and "download" is not a name.
  const last = url.pathname.split('/').filter(Boolean).pop() ?? '';
  const fromUrl = FILE_EXTENSION.test(last) ? fileNameCandidate(labelFor(url, '')) : null;
  if (fromUrl) return fromUrl;
  const nearby = nearbyFileName(link);
  if (nearby) return nearby;
  return labelFor(url, text);
}

// How well a label names a file. A URL segment such as "42" is barely a name,
// a bare action word is not one, and a real file name is the best there is.
function labelScore(label: string): number {
  const name = fileNameCandidate(label);
  if (name === null) return 0;
  if (/^\d+$/.test(name)) return 1;
  return FULL_FILENAME.test(name) ? 3 : 2;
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
  const canvas = isKnownCanvas(page)
    || doc.querySelector('#global_nav_courses_link, .ic-app-header') !== null;
  const found = new Map<string, Embed>();
  // For a numbered file, which row it has and whether that row is the download.
  const numbered = new Map<string, { key: string; rank: number; routes: Map<string, number> }>();
  const add = (raw: string | null, text: string | null | undefined, media: boolean, framed: boolean, declaredPdf = false, source?: Element) => {
    const url = absolute(raw, pageAddress);
    if (!url) return;
    url.hash = '';
    const looksLikeFile = FILE_EXTENSION.test(url.pathname) || FILE_ROUTE.test(url.pathname);
    const mightBePdf = !media && !framed && !looksLikeFile && url.origin === page.origin
      && (PDF_SEGMENT.test(url.pathname) || PDF_TEXT.test(text ?? ''));
    const kind: Embed['kind'] = media ? 'media' : url.origin === page.origin ? 'file' : 'blocked';
    const canvasFile = canvas && kind === 'file' ? canvasAttachment(url) : null;
    if (!media && !framed && !looksLikeFile && !mightBePdf && !canvasFile) return;
    // A format export is a different file from the original, so it keeps its
    // own row instead of sharing the numbered file's checkbox.
    const match = !canvasFile && !hasAlternateBody(url) && kind === 'file' && !framed
      ? NUMBERED_FILE.exec(url.pathname) : null;
    const wrapped = canvasFile && (url.searchParams.get('wrap') === '1' || canvasFile.route?.endsWith('preview'));
    const download = match?.[2] === '/download' || canvasFile?.route === 'download';
    // Canvas uses the same file ID in its course-scoped viewer and global
    // download links. Keep the actual link for authentication on retrieval.
    const normalized = canvasFile ? canvasSource(url, canvasFile.id) : undefined;
    const address = normalized ?? url.href;
    const request = canvasFile ? canvasDownload(url) : url.href;
    const downloadAddress = request !== address ? request : undefined;
    const key = cleanUrl(address);
    if (key === pageKey || cleanUrl(url.href) === pageKey) return;
    const duplicate = found.get(key);
    if (!normalized && duplicate) {
      if (declaredPdf && duplicate.kind === 'file') found.set(key, { ...duplicate, pdfOnly: 'declared' });
      return;
    }
    const embed: Embed = {
      address, label: source ? linkLabel(source, url, text) : labelFor(url, text), kind,
      ...(downloadAddress ? { downloadAddress } : {}),
      ...(canvasFile ? { canvasAttachment: true as const } : {}),
      ...(declaredPdf ? { pdfOnly: 'declared' as const } : mightBePdf ? { pdfOnly: true as const } : {}),
    };
    const fileId = normalized ?? (match ? url.origin + match[1] : null);
    if (fileId) {
      const rank = download ? 2 : wrapped ? 1 : 0;
      const seen = numbered.get(fileId);
      const routes = seen?.routes ?? new Map<string, number>();
      if (canvasFile) {
        routes.set(request, Math.max(rank, routes.get(request) ?? -1));
        if (!routes.has(url.href)) routes.set(url.href, rank - 3);
      }
      if (seen) {
        const row = found.get(seen.key)!;
        const chosen = rank > seen.rank ? { ...embed, label: row.label } : row;
        const other = rank > seen.rank ? row : embed;
        // One of the two links may name the file while the other says only
        // "Download", "Preview", or a bare URL segment such as "42". The best
        // name wins whichever link carried it, in either order.
        const embedScore = labelScore(embed.label);
        const rowScore = labelScore(row.label);
        const better = embedScore > rowScore ? embed.label
          : rowScore > embedScore ? row.label
          : null;
        let merged: Embed = {
          ...chosen,
          ...(better && better !== chosen.label ? { label: better } : {}),
          ...(row.pdfOnly === 'declared' || embed.pdfOnly === 'declared'
            ? { pdfOnly: 'declared' as const }
            : row.pdfOnly || embed.pdfOnly ? { pdfOnly: true as const } : {}),
        };
        // Two download links for one file. Keep the row, and keep the other
        // link for when the first one is denied.
        if (!canvasFile && rank === 2 && seen.rank === 2) {
          const extra = other.downloadAddress ?? other.address;
          const primary = merged.downloadAddress ?? merged.address;
          const already = merged.downloadAddresses ?? [];
          if (extra !== primary && !already.includes(extra)) {
            merged = { ...merged, downloadAddresses: [...already, extra] };
          }
        }
        found.set(seen.key, merged);
        numbered.set(fileId, { key: seen.key, rank: Math.max(seen.rank, rank), routes });
        return;
      }
      numbered.set(fileId, { key, rank, routes });
      if (download) embed.label = withoutDownload(embed.label);
    }
    found.set(key, embed);
  };
  for (const link of doc.querySelectorAll('a[href]')) {
    if (isHiddenElement(link)) continue;
    add(link.getAttribute('href'), link.textContent, false, false, false, link);
  }
  const canvasPageFile = canvas ? canvasAttachment(page) : null;
  const pageFile = NUMBERED_FILE.exec(page.pathname);
  const pageFileKey = canvasPageFile ? canvasSource(page, canvasPageFile.id)
    : pageFile ? page.origin + pageFile[1] : null;
  const pageFileListed = pageFileKey !== null && numbered.has(pageFileKey);
  for (const frame of doc.querySelectorAll('iframe[src], embed[src]')) {
    if (isHiddenElement(frame)) continue;
    const src = absolute(frame.getAttribute('src'), pageAddress);
    if (src && CANVAS_VIEWER.test(src.pathname)) {
      if (pageFileListed) continue;
      const file = canvas && src.origin === page.origin && canvasAttachment(page);
      if (file && file.route !== 'download') {
        add(canvasDownload(page), frame.getAttribute('title'), false, false);
        continue;
      }
    }
    add(frame.getAttribute('src'), frame.getAttribute('title'), false, true, isPdfMime(frame.getAttribute('type') ?? ''));
  }
  for (const object of doc.querySelectorAll('object[data]')) {
    if (!isHiddenElement(object)) {
      add(object.getAttribute('data'), object.getAttribute('title'), false, true, isPdfMime(object.getAttribute('type') ?? ''));
    }
  }
  for (const media of doc.querySelectorAll('video[src], audio[src], video source[src], audio source[src]')) {
    if (!isHiddenElement(media)) add(media.getAttribute('src'), media.getAttribute('title'), true, false);
  }
  for (const { key, routes } of numbered.values()) {
    if (routes.size < 2) continue;
    const row = found.get(key)!;
    const primary = row.downloadAddress ?? row.address;
    row.downloadAddresses = [...routes]
      .sort((a, b) => b[1] - a[1])
      .map(([address]) => address)
      .filter((address) => address !== primary);
  }
  return [...found.values()];
}
