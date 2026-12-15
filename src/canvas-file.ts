// Canvas uses one attachment ID across the site, including course previews.
const CANVAS_FILE = /^(?:\/courses\/\d+)?\/files\/(\d+)(?:\/(download|preview|file_preview))?$/;
// These choose a different body for the same file id, such as a CSV export.
// Any other query, including a new tracking parameter, still names that file.
const ALTERNATE_BODY = new Set(['format']);

// Canvas's own hosts, including a school domain such as canvas.cornell.edu.
// A PDF tab has no page header, so the host is the check that a lookalike
// path on another site is not treated as Canvas.
export function isCanvasHost(url: URL): boolean {
  return /(^|\.)instructure\.com$/i.test(url.hostname) || /^canvas\./i.test(url.hostname);
}

// A school can put Canvas on its own host, such as learn.example.edu.
// A PDF tab has no page header, so that host counts only after a real Canvas
// page on it has already been saved.
const verifiedCanvasOrigins = new Set<string>();

export function rememberCanvasOrigin(origin: string): void {
  verifiedCanvasOrigins.add(origin);
}

export function isKnownCanvas(url: URL): boolean {
  return isCanvasHost(url) || verifiedCanvasOrigins.has(url.origin);
}

export function pageShowsCanvas(html: string): boolean {
  return /id=["']global_nav_courses_link["']|class=["'][^"']*\bic-app-header\b/.test(html);
}

export function hasAlternateBody(url: URL): boolean {
  return [...url.searchParams.keys()].some((key) => ALTERNATE_BODY.has(key.toLowerCase()));
}

export function canvasAttachment(url: URL): { id: string; route?: string } | null {
  const match = CANVAS_FILE.exec(url.pathname);
  if (!match || hasAlternateBody(url)) return null;
  return { id: match[1], route: match[2] };
}

// The address a Canvas PDF tab is saved under. Other pages keep their own URL.
export function canvasPageAddress(address: string): string {
  const url = URL.parse(address);
  const file = url && isKnownCanvas(url) ? canvasAttachment(url) : null;
  if (!url || !file) return address;
  return canvasSource(url, file.id);
}

export function canvasSource(url: URL, fileId: string): string {
  return `${url.origin}/files/${fileId}/download?download_frd=1`;
}
