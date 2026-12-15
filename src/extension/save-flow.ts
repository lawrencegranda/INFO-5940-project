import { canvasAttachment, canvasPageAddress, isKnownCanvas, loadCanvasOrigins, pageShowsCanvas, rememberCanvasOrigin } from '../canvas-file.ts';
import { MAX_CAPTURE_BYTES, TOO_LARGE_REASON } from '../capture-size.ts';
import type { Course } from '../library/domain.ts';
import { FILE_EXTENSION, fileNameCandidate, type Embed } from './discover.ts';
import { toBase64, type EmbedRead, type FailureReason, type ReadOptions } from './embed-fetch.ts';
import { transfer, type TransferOutcome } from './transfer.ts';

// What the content script hands the worker at the moment of the click.
export type PageCapture = {
  address: string;
  html: string;
  embeds: Embed[];
  isPdf?: boolean;
  // Set from the live page, before cleaning removes the Canvas header.
  canvasPage?: boolean;
};

// `savePage` false leaves the page itself unsaved and saves only the ticked
// files. Absent or true keeps the page, as every earlier request did.
export type SaveRequest = { course: Course | null; savePage?: boolean; selected: string[] };

// One row per item (business rule 2): the wrapper page, then each embed.
export type SaveRow = {
  label: string;
  address: string;
  outcome: TransferOutcome | 'Not saved' | 'Failed' | 'Not supported';
  detail: string | null;
};

type Options = { send?: typeof fetch; timeoutMs?: number };

async function sendSave(
  address: string,
  course: Course | null,
  content: { bytesBase64: string } | { failureReason: FailureReason },
  { send, timeoutMs }: Options,
  canvasAttachment?: true,
  name?: string,
): Promise<TransferOutcome> {
  const place = { kind: 'web' as const, address, ...(name ? { displayName: name } : {}) };
  return transfer({ canvasAttachment, place, course, ...content }, send, timeoutMs);
}

function failed(error: unknown): string {
  return error instanceof Error ? error.message : 'The save did not reach the library.';
}

// The file name a row shows, when the label really is a name. A page-style
// label ("Canvas · week 3") is not sent: the library names a page from its
// address already. An action label ("View PDF", "Download") is not a name
// either. A title with no extension ("Assignment 2") is a name: the Canvas
// download address has none, so dropping it leaves every file as
// "Canvas · download".
const PAGE_LABEL = /^[\p{L}\p{N}.+-]+ · /u;

function sentName(label: string): string | undefined {
  const name = fileNameCandidate(label);
  if (!name) return undefined;
  if (PAGE_LABEL.test(name) && !FILE_EXTENSION.test(name)) return undefined;
  return name.slice(0, 200);
}
// The bytes are still fetched from the open address, which may carry the
// verifier. The saved place is the one file address every other link uses.
function savedCanvasPage(address: string): { address: string; canvasAttachment?: true } {
  const url = URL.parse(address);
  const file = url && isKnownCanvas(url) ? canvasAttachment(url) : null;
  if (!url || !file) return { address };
  return { address: canvasPageAddress(address), canvasAttachment: true };
}

async function rememberCanvasPage(page: PageCapture): Promise<void> {
  const pageUrl = URL.parse(page.address);
  if (pageUrl && (page.canvasPage === true || pageShowsCanvas(page.html))) {
    await rememberCanvasOrigin(pageUrl.origin);
  }
  for (const embed of page.embeds) {
    if (!embed.canvasAttachment) continue;
    const embedUrl = URL.parse(embed.address);
    if (embedUrl) await rememberCanvasOrigin(embedUrl.origin);
  }
}

// Runs in the background worker after the student clicks Save (US-01, US-03).
// `readEmbed` runs in the page; the worker alone talks to the library.
export async function saveSelection(
  page: PageCapture,
  request: SaveRequest,
  readEmbed: (address: string, options?: ReadOptions) => Promise<EmbedRead>,
  options: Options = {},
): Promise<SaveRow[]> {
  await loadCanvasOrigins();
  await rememberCanvasPage(page);
  const rows: SaveRow[] = [];
  // The popup's "This page" tick. Off means the page is neither read nor
  // sent; only the ticked files are saved below.
  if (request.savePage !== false) {
    if (page.isPdf) {
      const saved = savedCanvasPage(page.address);
      try {
        const read = await readEmbed(page.address, { pdfOnly: true });
        if ('failureReason' in read) {
          try {
            await sendSave(saved.address, request.course, read, options, saved.canvasAttachment);
          } catch {
            // The row already shows why there are no bytes.
          }
          rows.push({ label: 'This page', address: saved.address, outcome: 'Not saved', detail: read.failureReason });
        } else {
          rows.push({
            label: 'This page',
            address: saved.address,
            outcome: await sendSave(saved.address, request.course, read, options, saved.canvasAttachment),
            detail: null,
          });
        }
      } catch (error) {
        rows.push({ label: 'This page', address: saved.address, outcome: 'Failed', detail: failed(error) });
      }
    } else {
      // The page is sent as base64 JSON like a file, so the same budget
      // applies. A page past it is refused here instead of failing later as an
      // opaque HTTP 413 with no reason the student can read.
      const text = new TextEncoder().encode(page.html);
      if (text.byteLength > MAX_CAPTURE_BYTES) {
        rows.push({ label: 'This page', address: page.address, outcome: 'Not saved', detail: TOO_LARGE_REASON });
      } else {
        const html = toBase64(text);
        try {
          rows.push({ label: 'This page', address: page.address, outcome: await sendSave(page.address, request.course, { bytesBase64: html }, options), detail: null });
        } catch (error) {
          rows.push({ label: 'This page', address: page.address, outcome: 'Failed', detail: failed(error) });
        }
      }
    }
  }
  const selected = new Set(request.selected);
  for (const embed of page.embeds) {
    const base = { label: embed.label, address: embed.address };
    if (embed.kind === 'media') {
      rows.push({ ...base, outcome: 'Not supported', detail: 'Audio and video are not supported in this build.' });
      continue;
    }
    if (!selected.has(embed.address)) {
      rows.push({ ...base, outcome: 'Not saved', detail: 'not selected' });
      continue;
    }
    let read: EmbedRead;
    if (embed.kind === 'blocked') {
      read = { failureReason: 'blocked embed' };
    } else {
      try {
        const candidates = [embed.downloadAddress ?? embed.address, ...(embed.downloadAddresses ?? [])];
        const readOptions = embed.canvasAttachment
          ? { fileOnly: true, ...(embed.pdfOnly ? { pdfOnly: embed.pdfOnly } : {}) }
          : embed.pdfOnly ? { pdfOnly: embed.pdfOnly } : undefined;
        let firstFailure: EmbedRead | undefined;
        read = { failureReason: 'cancelled capture' };
        for (const address of candidates) {
          const attempt = readOptions ? await readEmbed(address, readOptions) : await readEmbed(address);
          if (!('failureReason' in attempt) || attempt.failureReason === 'cancelled capture' ||
            attempt.failureReason === 'blocked embed') {
            read = attempt;
            break;
          }
          firstFailure ??= attempt;
          read = firstFailure;
          if (!embed.canvasAttachment && attempt.failureReason !== 'access denied') {
            read = attempt;
            break;
          }
        }
      } catch {
        read = { failureReason: 'cancelled capture' };
      }
    }
    if ('failureReason' in read) {
      // No bytes: nothing is stored (rule 3). The library still logs the reason.
      try {
        await sendSave(embed.address, request.course, read, options);
      } catch {
        // The row already shows why there are no bytes.
      }
      rows.push({ ...base, outcome: 'Not saved', detail: read.failureReason });
      continue;
    }
    try {
      // The saved identity is the canonical file address. The download link
      // above is only how the bytes are fetched. A prefix check must not move
      // a Canvas file onto a second address.
      rows.push({
        ...base,
        outcome: await sendSave(embed.address, request.course, read, options,
          embed.canvasAttachment ? true : undefined,
          sentName(embed.label)),
        detail: null,
      });
    } catch (error) {
      rows.push({ ...base, outcome: 'Failed', detail: failed(error) });
    }
  }
  return rows;
}

// What the student reads for each reason (rule 2, Lawrence's wording on issue
// #14). The library log keeps the short reason itself.
const SHOWN: Record<string, string> = {
  'file not found': 'File not found.',
  'login wall': 'Sign in to the site, then save again.',
  'access denied': 'Access denied.',
  "couldn't download the file": "Couldn't download the file.",
  'blocked embed': 'Blocked embed (a file on another site is not downloaded).',
  'empty file': 'The file is empty.',
  "The download stopped before the file arrived.": "The download stopped before the file arrived. Try again.",
  "Too large to save (over 11 MB).": "Too large to save (over 11 MB).",
  'cancelled capture': 'The capture was cancelled.',
  'not selected': 'Not selected.',
};

export function showReason(detail: string): string {
  const status = /^couldn't download the file \(HTTP (\d+)\)$/.exec(detail);
  if (status) return `Couldn't download the file (HTTP ${status[1]}).`;
  return SHOWN[detail] ?? detail;
}

export function describeRow(row: SaveRow): string {
  return row.detail ? `${row.outcome}: ${showReason(row.detail)}` : row.outcome;
}
