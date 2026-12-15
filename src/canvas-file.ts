// Canvas uses one attachment ID across the site, including course previews.
const CANVAS_FILE = /^(?:\/courses\/\d+)?\/files\/(\d+)(?:\/(download|preview|file_preview))?$/;
// These choose a different body for the same file id, such as a CSV export.
// Any other query, including a new tracking parameter, still names that file.
const ALTERNATE_BODY = new Set(['format']);

// Instructure's own hosts, plus Cornell's Canvas address. A PDF tab has no
// page header, so a host that only starts with "canvas." is not enough: two
// different files there would be saved as one. Any other school address
// counts after a Canvas page on it has been saved.
export function isCanvasHost(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return /(^|\.)instructure\.com$/i.test(host) || host === "canvas.cornell.edu";
}

// A school can put Canvas on its own host, such as learn.example.edu.
// A PDF tab has no page header, so that host counts only after a real Canvas
// page on it has already been saved.
const verifiedCanvasOrigins = new Set<string>();
const ORIGIN_KEY = "courseCopilotCanvasOrigins";

type OriginStore = {
  get: (key: string) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
};

function originStore(): OriginStore | null {
  const chrome = (globalThis as { chrome?: { storage?: { local?: OriginStore } } }).chrome;
  const area = chrome?.storage?.local;
  if (!area || typeof area.get !== "function" || typeof area.set !== "function") return null;
  return area;
}

export async function loadCanvasOrigins(): Promise<void> {
  const area = originStore();
  if (!area) return;
  const stored = await area.get(ORIGIN_KEY);
  const list = stored[ORIGIN_KEY];
  if (!Array.isArray(list)) return;
  for (const origin of list) if (typeof origin === "string") verifiedCanvasOrigins.add(origin);
}

export async function rememberCanvasOrigin(origin: string): Promise<void> {
  verifiedCanvasOrigins.add(origin);
  const area = originStore();
  if (area) await area.set({ [ORIGIN_KEY]: [...verifiedCanvasOrigins] });
}

export function clearCanvasOriginMemory(): void {
  verifiedCanvasOrigins.clear();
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
