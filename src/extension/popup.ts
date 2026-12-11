// Popup: course picker, embedded-file list (all unselected), Save button and
// one result row per item. Nothing is saved until the student clicks Save.
import type { Course } from '../library/domain.ts';
import type { Embed } from './discover.ts';
import { fetchCourses } from './library.ts';
import type { SaveMessage, SaveReply } from './messages.ts';
import { collectPage } from './page.ts';
import { describeRow } from './save-flow.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function show(message: string, isError = false): void {
  const status = $('status');
  status.textContent = message;
  status.className = isError ? 'error' : '';
}

function renderCourses(courses: Course[]): void {
  const picker = $<HTMLSelectElement>('course');
  picker.replaceChildren(new Option('Leave unfiled (goes to the library inbox)', ''));
  for (const course of courses) picker.add(new Option(course.title, course.id));
}

function renderEmbeds(embeds: Embed[]): void {
  const list = $('embeds');
  list.replaceChildren();
  $('embeds-empty').hidden = embeds.length > 0;
  for (const embed of embeds) {
    const item = document.createElement('label');
    item.className = 'embed';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = embed.address;
    box.checked = false;
    box.disabled = embed.kind === 'media';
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

function renderRows(reply: SaveReply): void {
  const results = $('results');
  results.replaceChildren();
  if (!reply.ok) {
    show(reply.error, true);
    return;
  }
  for (const row of reply.rows) {
    const item = document.createElement('li');
    item.className = 'row row-' + row.outcome.toLowerCase().replace(/\s+/g, '-');
    const name = document.createElement('strong');
    name.textContent = row.label;
    const result = document.createElement('span');
    result.textContent = describeRow(row);
    item.append(name, result);
    results.append(item);
  }
  show('Done. Text extraction continues in the library.');
}

async function main(): Promise<void> {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const save = $<HTMLButtonElement>('save');
  if (tab?.id === undefined) {
    show('No page to save.', true);
    return;
  }
  const tabId = tab.id;
  let courses: Course[];
  try {
    courses = await fetchCourses();
  } catch (error) {
    show((error as Error).message, true);
    return;
  }
  renderCourses(courses);
  try {
    renderEmbeds((await collectPage(tabId)).embeds);
  } catch (error) {
    show((error as Error).message, true);
    return;
  }
  save.disabled = false;
  show('Choose a course and any files, then click Save.');
  save.addEventListener('click', async () => {
    save.disabled = true;
    show('Saving…');
    const chosen = $<HTMLSelectElement>('course').value;
    const message: SaveMessage = {
      type: 'course-copilot/save',
      tabId,
      course: courses.find((course) => course.id === chosen) ?? null,
      selected: [...document.querySelectorAll<HTMLInputElement>('#embeds input:checked')].map((box) => box.value),
    };
    try {
      renderRows(await chrome.runtime.sendMessage<SaveReply>(message));
    } catch (error) {
      show((error as Error).message, true);
    } finally {
      save.disabled = false;
    }
  });
}

void main();
