// Canvas uses one attachment ID across the site, including course previews.
const CANVAS_FILE = /^(?:\/courses\/\d+)?\/files\/(\d+)(?:\/(download|preview|file_preview))?$/;
const PRESENTATION = new Set(['wrap', 'annotate', 'location', 'download_frd', 'verifier', 'module_item_id', 'inline', 'download']);

export function canvasAttachment(url: URL): { id: string; route?: string } | null {
  const match = CANVAS_FILE.exec(url.pathname);
  if (!match || [...url.searchParams.keys()].some(key => !PRESENTATION.has(key))) return null;
  return { id: match[1], route: match[2] };
}

export function canvasSource(url: URL, fileId: string): string {
  return `${url.origin}/files/${fileId}/download?download_frd=1`;
}
