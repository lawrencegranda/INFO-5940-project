// Popup: course picker, embedded-file list (all unselected), Save button and
// one result row per item. Nothing is saved until the student clicks Save.
import type { Course } from '../library/domain.ts';
import type { Embed } from './discover.ts';
import { fetchCourses } from './library.ts';
import type { SaveMessage, SaveReply } from './messages.ts';
import { collectPage } from './page.ts';
import { describeRow, type SaveRow } from './save-flow.ts';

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
  picker.replaceChildren(option('Library inbox (leave unfiled)', ''));
  for (const course of courses) picker.add(option(course.title, course.id));
}

function renderEmbeds(embeds: Embed[]): void {
  const list = $('embeds');
  list.replaceChildren();
  $('embeds-empty').hidden = embeds.length > 0;
  list.hidden = embeds.length === 0;
  for (const embed of embeds) {
    const item = document.createElement('label');
    item.className = 'embed';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.dataset.testid = 'popup-file-checkbox';
    box.value = embed.address;
    box.checked = false;
    box.disabled = embed.kind === 'media';
    if (box.disabled) box.dataset.unsupported = 'true';
    const name = document.createElement('span');
    name.textContent = embed.label;
    item.append(box, name);
    if (embed.kind !== 'file') {
      const note = document.createElement('small');
      note.textContent = embed.kind === 'media' ? 'Audio and video are not supported in this build.' : 'On another site: the browser will not share it (blocked embed).';
      item.append(note);
    }
    list.append(item);
  }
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
  const problem = row.outcome === 'Failed' || (row.outcome === 'Not saved' && row.detail !== 'not selected');
  path.setAttribute('d', row.outcome === 'Saved' ? 'm6.5 10 2.5 2.5 4.5-5' :
    problem ? 'M10 6v4.5m0 3h.01' : 'M7 10h6');
  svg.append(circle, path);
  return svg;
}

function clearResults(): void {
  $('results').replaceChildren();
  $('results-section').hidden = true;
}

function renderRows(reply: SaveReply): void {
  clearResults();
  if (!reply.ok) {
    show(reply.error, true);
    return;
  }
  const results = $('results');
  let saved = 0;
  let failed = 0;
  for (const row of reply.rows) {
    const item = document.createElement('li');
    const skipped = row.outcome === 'Not saved' && row.detail === 'not selected';
    item.className = 'row row-' + row.outcome.toLowerCase().replace(/\s+/g, '-') + (skipped ? ' row-skipped' : '');
    if (row.outcome === 'Saved') saved += 1;
    if (row.outcome === 'Failed' || (row.outcome === 'Not saved' && !skipped)) failed += 1;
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
  $('results-section').hidden = reply.rows.length === 0;
  // The results sit below Save; bring them into view and put focus on their
  // heading, as an error summary does, so each item's outcome is read next.
  if (reply.rows.length > 0) {
    $('results-title').focus({ preventScroll: true });
    $('results-section').scrollIntoView({ block: 'start' });
  }
  if (reply.rows.length === 0) show('No save results were returned.', true);
  else if (saved > 0 && failed > 0) show('Some items could not be saved. Text extraction continues for saved items in the library.', true);
  else if (failed > 0) show('No new items were saved. See the results below.', true);
  else if (saved > 0) show('Done. Text extraction continues in the library.');
  else show('Nothing new was stored. See the results below.');
}

// Disable the entire set while its snapshot is being saved. Unsupported
// media stays disabled when the save finishes.
function setBusy(busy: boolean): void {
  $('save-controls').setAttribute('aria-busy', String(busy));
  $<HTMLSelectElement>('course').disabled = busy;
  $<HTMLButtonElement>('save').disabled = busy;
  for (const box of document.querySelectorAll<HTMLInputElement>('#embeds input')) {
    box.disabled = busy || box.dataset.unsupported === 'true';
  }
  $('save-label').textContent = busy ? 'Saving…' : 'Save to library';
}

async function main(): Promise<void> {
  const save = $<HTMLButtonElement>('save');
  let courses: Course[];
  let tabId: number;
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id === undefined) throw new Error('No page to save.');
    tabId = tab.id;
    courses = await fetchCourses();
    renderCourses(courses);
    renderEmbeds((await collectPage(tabId)).embeds);
  } catch (error) {
    $('save-controls').setAttribute('aria-busy', 'false');
    show(error instanceof Error ? error.message : String(error), true);
    return;
  }
  setBusy(false);
  show('Choose a course and any files, then click Save.');
  save.addEventListener('click', async () => {
    if (save.disabled) return;
    const chosen = $<HTMLSelectElement>('course').value;
    const message: SaveMessage = {
      type: 'course-copilot/save',
      tabId,
      course: courses.find((course) => course.id === chosen) ?? null,
      selected: [...document.querySelectorAll<HTMLInputElement>('#embeds input:checked:not(:disabled)')].map((box) => box.value),
    };
    setBusy(true);
    clearResults();
    show('Saving…');
    try {
      renderRows(await chrome.runtime.sendMessage<SaveReply>(message));
    } catch (error) {
      show(error instanceof Error ? error.message : String(error), true);
    } finally {
      setBusy(false);
    }
  });
}

void main();
