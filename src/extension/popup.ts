// Popup: course picker, the page's files that can be saved (all unselected),
// Save, and one result row per item the student chose. Nothing is saved until
// the student clicks Save. Presentation only: what is read from the page, how
// it is saved and what the library is sent are the worker's and capture's.
import { canvasPageAddress, loadCanvasOrigins } from '../canvas-file.ts';
import type { Course, SavedPlace } from '../library/domain.ts';
import { dayLabel, todayDay } from '../ui/view.ts';
import { cleanUrl } from './clean-url.ts';
import type { Embed } from './discover.ts';
import { fetchCourses, fetchSavedBefore, LIBRARY_ORIGIN } from './library.ts';
import type { SaveMessage, SaveReply } from './messages.ts';
import { collectPage } from './page.ts';
import { describeRow, type SaveRow } from './save-flow.ts';
import { FILE_ACCESS_MESSAGE, localPdf } from './local-pdf.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function show(message: string, isError = false): void {
  const status = $('status');
  status.textContent = message;
  status.className = isError ? 'error' : '';
}

function option(text: string, value: string): HTMLOptionElement {
  const item = document.createElement('option');
  item.textContent = text;
  item.value = value;
  return item;
}

function renderCourses(courses: Course[]): void {
  const picker = $<HTMLSelectElement>('course');
  picker.replaceChildren(option('Inbox (choose a course later)', ''));
  for (const course of courses) picker.add(option(course.title, course.id));
}

// The page's own title, so the student sees what is about to be saved.
export function pageTitle(html: string, address: string): string {
  const raw = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  const text = new DOMParser().parseFromString(`<p>${raw}</p>`, 'text/html').body.textContent ?? '';
  const title = text.replace(/\s+/g, ' ').trim();
  if (title) return title;
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
}

// The line under the page title when this page is already in the library
// (follow-up plan Step 3).
export function savedBeforeText(place: SavedPlace, courses: Course[], today = new Date()): string {
  const day = dayLabel(place.lastConfirmed, todayDay(today));
  const when = day !== 'Unknown' ? ` on ${day}` : ' before';
  const course = courses.find((item) => item.id === place.courseId);
  const where = place.courseId === null ? 'in the Inbox' : course ? `in ${course.title}` : 'in a course';
  return `You saved this page${when} (${where})`;
}

// A short type for a file, from its name or address: PDF, Word, Slides…
const TYPES: [RegExp, string][] = [
  [/\.pdf$/i, 'PDF'],
  [/\.docx?$/i, 'Word'],
  [/\.pptx?$/i, 'Slides'],
  [/\.xlsx?$|\.csv$/i, 'Sheet'],
  [/\.(png|jpe?g|gif|webp|svg)$/i, 'Image'],
  [/\.zip$/i, 'Zip'],
  [/\.(txt|md|html?)$/i, 'Text'],
];

// Follow-up plan Step 5: the type comes from the address, because that is
// what is saved. The link text's extension counts only on a download route
// (`.../download`), whose address has none; otherwise the tag is "File". A
// preview page named "Notes.pdf" is not a PDF (finding 2).
export function fileType(embed: Embed): string {
  let path = '';
  try {
    path = new URL(embed.address).pathname;
  } catch {
    return 'File';
  }
  // A "View PDF" link is saved only if it really is a PDF (capture Step 8).
  if (embed.pdfOnly) return 'PDF';
  const named = /\/download$/i.test(path) ? embed.label : '';
  for (const [pattern, type] of TYPES) {
    if (pattern.test(path)) return type;
  }
  for (const [pattern, type] of TYPES) {
    if (named && pattern.test(named)) return type;
  }
  return 'File';
}

function host(address: string): string {
  try {
    return new URL(address).host.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Why something on the page cannot be saved, in the student's words.
function unsaveableReason(embed: Embed): string {
  if (embed.kind === 'media') return 'Video or audio';
  const site = host(embed.address);
  return site ? `On another site (${site})` : 'On another site';
}

function renderEmbeds(embeds: Embed[]): void {
  // Only files the browser can download are offered. Media and other-site
  // items are never downloaded, so they are listed once, folded away.
  const files = embeds.filter((embed) => embed.kind === 'file');
  const others = embeds.filter((embed) => embed.kind !== 'file');
  const list = $('embeds');
  list.replaceChildren();
  $('files-section').hidden = files.length === 0;
  for (const embed of files) {
    const item = document.createElement('label');
    item.className = 'embed';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.testid = 'popup-file-checkbox';
    box.value = embed.address;
    box.checked = false;
    box.addEventListener('change', updateSaveLabel);
    const name = document.createElement('span');
    name.className = 'embed-name';
    name.textContent = embed.label;
    const type = document.createElement('small');
    type.className = 'embed-type';
    type.textContent = fileType(embed);
    item.append(box, name, type);
    list.append(item);
  }
  const folded = $('unsaveable');
  folded.hidden = others.length === 0;
  $('unsaveable-summary').textContent = others.length === 1
    ? "1 item on this page can't be saved"
    : `${others.length} items on this page can't be saved`;
  const reasons = $('unsaveable-list');
  reasons.replaceChildren();
  for (const embed of others) {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.textContent = embed.label;
    const why = document.createElement('small');
    why.textContent = unsaveableReason(embed);
    item.append(name, why);
    reasons.append(item);
  }
}

function chosenFiles(): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>('#embeds input:checked')];
}

function pageChosen(): boolean {
  return $<HTMLInputElement>('save-page').checked;
}

// The label says what will be saved. With the page unticked, files alone are
// saved, and with nothing ticked there is nothing to save at all.
function updateSaveLabel(): void {
  const count = chosenFiles().length;
  const page = pageChosen();
  const files = `${count} ${count === 1 ? 'file' : 'files'}`;
  $<HTMLButtonElement>('save').disabled = !page && count === 0;
  if (!page && count === 0) $('save-label').textContent = 'Nothing to save';
  else if (!page) $('save-label').textContent = `Save ${files}`;
  else $('save-label').textContent = count === 0 ? 'Save page' : `Save page and ${files}`;
}

// Text remains the source of truth; these icons are only visual cues.
function rowIcon(row: SaveRow): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('row-icon');
  const circle = document.createElementNS(ns, 'circle');
  circle.setAttribute('cx', '10');
  circle.setAttribute('cy', '10');
  circle.setAttribute('r', '7');
  const path = document.createElementNS(ns, 'path');
  const problem = row.outcome === 'Failed' || row.outcome === 'Not saved';
  path.setAttribute('d', row.outcome === 'Saved' || row.outcome === 'Saved a new copy' ? 'm6.5 10 2.5 2.5 4.5-5' :
    problem ? 'M10 6v4.5m0 3h.01' : 'M7 10h6');
  svg.append(circle, path);
  return svg;
}

// Rows for items the student did not choose (not selected, or media that is
// never saved) say nothing new; they were listed before Save.
function chosenRow(row: SaveRow): boolean {
  return !(row.outcome === 'Not saved' && row.detail === 'not selected') && row.outcome !== 'Not supported';
}

function clearResults(): void {
  $('results').replaceChildren();
  $('results-section').hidden = true;
  $('open-library').hidden = true;
}

function renderRows(reply: SaveReply, course: Course | null): void {
  clearResults();
  if (!reply.ok) {
    show(reply.error, true);
    return;
  }
  const rows = reply.rows.filter(chosenRow);
  const results = $('results');
  let saved = 0;
  let unchanged = 0;
  let failed = 0;
  for (const row of rows) {
    const item = document.createElement('li');
    item.className = 'row row-' + row.outcome.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '');
    if (row.outcome === 'Saved' || row.outcome === 'Saved a new copy') saved += 1;
    if (row.outcome === 'Already saved, nothing changed') unchanged += 1;
    if (row.outcome === 'Failed' || row.outcome === 'Not saved') failed += 1;
    const copy = document.createElement('div');
    copy.className = 'row-copy';
    const name = document.createElement('strong');
    name.textContent = row.label;
    const result = document.createElement('span');
    result.textContent = describeRow(row);
    copy.append(name, result);
    item.append(rowIcon(row), copy);
    results.append(item);
  }
  $('results-section').hidden = rows.length === 0;
  const link = $<HTMLAnchorElement>('open-library');
  link.href = LIBRARY_ORIGIN + '/#/' + (course ? 'courses/' + encodeURIComponent(course.id) : 'inbox');
  link.textContent = course ? `Open ${course.title} in the library` : 'Open the inbox in the library';
  link.hidden = saved === 0 && unchanged === 0;
  // The results sit below Save; bring them into view and put focus on their
  // heading, as an error summary does, so each item's outcome is read next.
  if (rows.length > 0) {
    $('results-title').focus({ preventScroll: true });
    $('results-section').scrollIntoView({ block: 'start' });
  }
  if (rows.length === 0) show('Nothing came back from the library. Try again.', true);
  else if (saved > 0 && failed > 0) show("Saved, but some files weren't. See below.", true);
  else if (failed > 0) show('Nothing was saved. See below.', true);
  else if (saved > 0) show('Saved. The library is reading it now.');
  else if (unchanged > 0) show('Already saved. Nothing changed since your last save.');
  else show('Nothing new: this is already in your library.');
}

let savedLookupId = 0;

function dismissSavedBefore(): void {
  savedLookupId += 1;
  const line = $('saved-before');
  line.textContent = '';
  line.hidden = true;
}

async function showSavedBefore(address: string, courses: Course[]): Promise<void> {
  const lookupId = ++savedLookupId;
  const line = $('saved-before');
  let cleaned: string;
  try {
    cleaned = cleanUrl(address);
  } catch {
    return; // Not a web page: nothing to look up.
  }
  const place = await fetchSavedBefore(cleaned);
  if (lookupId !== savedLookupId) return;
  if (!place) {
    line.textContent = '';
    line.hidden = true;
    return;
  }
  line.textContent = savedBeforeText(place, courses);
  line.hidden = false;
}

// Disable the entire set while its snapshot is being saved.
function setBusy(busy: boolean): void {
  $('save-controls').setAttribute('aria-busy', String(busy));
  $<HTMLSelectElement>('course').disabled = busy;
  $<HTMLButtonElement>('save').disabled = busy;
  $<HTMLInputElement>('save-page').disabled = busy;
  for (const box of document.querySelectorAll<HTMLInputElement>('#embeds input')) box.disabled = busy;
  if (busy) $('save-label').textContent = 'Saving…';
  else updateSaveLabel();
}

async function main(): Promise<void> {
  const save = $<HTMLButtonElement>('save');
  let courses: Course[];
  let pageIsPdf = false;
  let tabId: number;
  let pageAddress = '';
  let pageToken: string | undefined;
  let documentId: string | undefined;
  const loadPage = async () => {
    const tab = await chrome.tabs.get(tabId);
    if (tab.url?.startsWith('file://')) {
      if (!await chrome.extension.isAllowedFileSchemeAccess()) throw new Error(FILE_ACCESS_MESSAGE);
      const file = localPdf(tab.url);
      if (!file) throw new Error('Open a local PDF to save it, or use Import files in Course Copilot.');
      pageAddress = file.address;
      pageToken = undefined;
      documentId = undefined;
      const title = $('page-title');
      title.textContent = file.name;
      title.title = file.name;
      title.hidden = false;
      dismissSavedBefore();
      // The local PDF is the page here; there is nothing else to untick.
      $('page-toggle').hidden = true;
      $<HTMLInputElement>('save-page').checked = true;
      updateSaveLabel();
      renderEmbeds([]);
      return;
    }
    const page = await collectPage(tabId).catch(async (error: unknown) => {
      if (!tab.url && !await chrome.extension.isAllowedFileSchemeAccess()) {
        throw new Error('Chrome could not read this tab. ' + FILE_ACCESS_MESSAGE);
      }
      throw error;
    });
    pageAddress = page.address;
    pageIsPdf = page.isPdf === true;
    pageToken = (page as { pageToken?: string }).pageToken;
    documentId = (page as { documentId?: string }).documentId;
    const title = $('page-title');
    title.textContent = pageTitle(page.html, page.address);
    title.title = page.address;
    title.hidden = false;
    $('page-toggle').hidden = false;
    $<HTMLInputElement>('save-page').checked = true;
    renderEmbeds(page.embeds);
    updateSaveLabel();
    await loadCanvasOrigins();
    void showSavedBefore(pageIsPdf ? canvasPageAddress(page.address) : page.address, courses);
  };
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('No page to save.');
    tabId = tab.id;
    courses = await fetchCourses();
    renderCourses(courses);
    await loadPage();
  } catch (error) {
    $('save-controls').setAttribute('aria-busy', 'false');
    show(error instanceof Error ? error.message : String(error), true);
    return;
  }
  setBusy(false);
  show('');
  $('save-page').addEventListener('change', updateSaveLabel);
  save.addEventListener('click', async () => {
    if (save.disabled) return;
    const chosen = $<HTMLSelectElement>('course').value;
    const course = courses.find((item) => item.id === chosen) ?? null;
    const message: SaveMessage = {
      type: 'course-copilot/save',
      tabId,
      pageAddress,
      ...(pageToken ? { pageToken } : {}),
      ...(documentId ? { documentId } : {}),
      course,
      savePage: pageChosen(),
      selected: chosenFiles().map((box) => box.value),
    };
    setBusy(true);
    clearResults();
    show('Saving…');
    try {
      const reply = await chrome.runtime.sendMessage<SaveReply>(message);
      if (!reply.ok && reply.pageChanged) await loadPage();
      renderRows(reply, course);
      if (reply.ok && reply.rows.some((row) => chosenRow(row) && (row.outcome === 'Saved' || row.outcome === 'Saved a new copy' || row.outcome === 'Already saved, nothing changed'))) {
        await loadCanvasOrigins();
        void showSavedBefore(pageIsPdf ? canvasPageAddress(pageAddress) : pageAddress, courses);
      }
    } catch (error) {
      show(error instanceof Error ? error.message : String(error), true);
    } finally {
      setBusy(false);
    }
  });
}

void main();
