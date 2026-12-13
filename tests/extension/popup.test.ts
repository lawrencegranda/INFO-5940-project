// @vitest-environment happy-dom
// US-01/03: the styled popup retains explicit capture and per-item outcomes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveReply } from '../../src/extension/messages.ts';
import type { SaveRow } from '../../src/extension/save-flow.ts';
import type { Embed } from '../../src/extension/discover.ts';

const mocks = vi.hoisted(() => ({ fetchCourses: vi.fn(), collectPage: vi.fn() }));
vi.mock('../../src/extension/library.ts', () => ({ fetchCourses: mocks.fetchCourses }));
vi.mock('../../src/extension/page.ts', () => ({ collectPage: mocks.collectPage }));

// happy-dom replaces URL, so build the path from the repository root as the
// frame test does.
const html = readFileSync(join(process.cwd(), 'src', 'extension', 'popup.html'), 'utf8');
const css = readFileSync(join(process.cwd(), 'src', 'extension', 'popup.css'), 'utf8');
const course = { id: 'info-5940', title: 'INFO 5940 Applied Generative AI' };
const file: Embed = { address: 'https://course.example/file.pdf', label: 'Lecture notes.pdf', kind: 'file' };
const media: Embed = { address: 'https://course.example/video', label: 'Lecture video', kind: 'media' };
const blocked: Embed = { address: 'https://another.example/file.pdf', label: 'Other site', kind: 'blocked' };
const sendMessage = vi.fn();
const query = vi.fn();
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const save = () => el<HTMLButtonElement>('save');
const picker = () => el<HTMLSelectElement>('course');
const boxes = () => [...document.querySelectorAll<HTMLInputElement>('#embeds input')];
const status = () => el('status').textContent;
const resultRows = () => [...document.querySelectorAll<HTMLLIElement>('#results li')];
function row(label: string, outcome: SaveRow['outcome'], detail: string | null = null): SaveRow {
  return { label, address: 'https://course.example/', outcome, detail };
}
async function open(embeds: Embed[] = []) {
  mocks.collectPage.mockResolvedValue({ address: 'https://course.example/', html: '<p>Page</p>', embeds });
  await import('../../src/extension/popup.ts');
  await vi.waitFor(() => expect(save().disabled).toBe(false));
}
async function saveWith(rows: SaveRow[]) {
  sendMessage.mockResolvedValueOnce({ ok: true, rows } satisfies SaveReply);
  save().click();
  await vi.waitFor(() => expect(save().disabled).toBe(false));
}

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  // The page's own script tag is left out; each test imports popup.ts itself.
  document.body.innerHTML = html.split('<body>')[1].split('</body>')[0].replace(/<script[^>]*><\/script>/g, '');
  query.mockResolvedValue([{ id: 12 }]);
  mocks.fetchCourses.mockResolvedValue([course]);
  vi.stubGlobal('chrome', { tabs: { query }, runtime: { sendMessage } });
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('extension popup sizing', () => {
  // Chrome opens the popup narrow and grows it to the body's preferred width.
  // A viewport-relative cap held it at a few pixels, one letter per line.
  it('gives the body a fixed width that does not depend on the viewport', () => {
    const body = /(^|\n)body\s*\{([^}]*)\}/.exec(css)?.[2] ?? '';
    expect(body).toMatch(/(^|\s)width:\s*\d+px/);
    expect(body).not.toMatch(/vw|max-width|min-width/);
    expect(body).not.toMatch(/overflow-wrap:\s*anywhere/);
  });

  it('breaks long file names inside rows, not the popup width', () => {
    expect(css).toMatch(/\.row-copy\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(css).toMatch(/\.embed > span, \.row strong\s*\{\s*overflow-wrap:\s*anywhere/);
  });

  it('lets only the file list scroll inside the popup', () => {
    expect(css).not.toMatch(/#results\s*[,{][^}]*max-height/);
  });
});

describe('extension popup presentation and save controls', () => {
  it('starts unchecked, shows unsupported and blocked items, and never saves until clicked', async () => {
    await open([file, media, blocked]);
    expect(picker().value).toBe('');
    expect([...picker().options].map(option => option.value)).toEqual(['', course.id]);
    expect(boxes().map(box => box.checked)).toEqual([false, false, false]);
    expect(boxes().map(box => box.disabled)).toEqual([false, true, false]);
    expect(el('embeds').textContent).toContain('blocked embed');
    expect(sendMessage).not.toHaveBeenCalled();
    expect(el('results-section').hidden).toBe(true);
    picker().value = course.id;
    boxes()[0].click();
    await saveWith([row('This page', 'Saved')]);
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'course-copilot/save', tabId: 12, course, selected: [file.address],
    });
  });

  it('allows a page-only unfiled save with zero courses or embeds', async () => {
    mocks.fetchCourses.mockResolvedValue([]);
    await open();
    expect(picker().options).toHaveLength(1);
    expect(el('embeds-empty').hidden).toBe(false);
    expect(el('embeds').hidden).toBe(true);
    await saveWith([row('This page', 'Saved')]);
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'course-copilot/save', tabId: 12, course: null, selected: [],
    });
    expect(status()).toContain('Text extraction continues');
  });

  it('renders many and unbroken or markup-like file names as plain text', async () => {
    const name = '<img src=x onerror=alert(1)>' + 'LongName'.repeat(60) + '.pdf';
    const many = Array.from({ length: 60 }, (_, i): Embed => ({ ...file, label: i === 0 ? name : 'File ' + i, address: file.address + '?i=' + i }));
    await open(many);
    expect(boxes()).toHaveLength(60);
    expect(el('embeds').textContent).toContain(name);
    expect(el('embeds').querySelector('img')).toBeNull();
    await saveWith([row(name, 'Saved')]);
    expect(resultRows()[0].textContent).toContain(name);
    expect(resultRows()[0].querySelector('img')).toBeNull();
  });

  it('disables controls while saving, ignores a second click, and restores supported controls only', async () => {
    await open([file, media, blocked]);
    boxes()[0].click();
    let finish!: (reply: SaveReply) => void;
    sendMessage.mockReturnValueOnce(new Promise<SaveReply>(resolve => { finish = resolve; }));
    save().click();
    expect(save().disabled).toBe(true);
    expect(picker().disabled).toBe(true);
    expect(boxes().every(box => box.disabled)).toBe(true);
    expect(el('save-controls').getAttribute('aria-busy')).toBe('true');
    save().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(sendMessage).toHaveBeenCalledTimes(1);
    finish({ ok: true, rows: [row('This page', 'Saved')] });
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect(picker().disabled).toBe(false);
    expect(boxes().map(box => box.disabled)).toEqual([false, true, false]);
    expect(boxes()[0].checked).toBe(true);
  });

  it('keeps independent partial failures and neutral skipped rows', async () => {
    await open([file, media, blocked]);
    await saveWith([
      row('This page', 'Saved'),
      row(file.label, 'Not saved', "couldn't download the file"),
      row(blocked.label, 'Not saved', 'not selected'),
      row(media.label, 'Not supported', 'Audio and video are not supported in this build.'),
      row('Duplicate', 'Nothing stored'),
    ]);
    expect(status()).toContain('Some items could not be saved');
    expect(el('status').classList.contains('error')).toBe(true);
    expect(el('results-section').hidden).toBe(false);
    expect(document.activeElement).toBe(el('results-title'));
    expect(resultRows()).toHaveLength(5);
    expect(resultRows()[1].textContent).toContain("Not saved: Couldn't download the file.");
    expect(resultRows()[2].classList.contains('row-skipped')).toBe(true);
    expect(resultRows()[2].textContent).toContain('Not selected.');
    expect(resultRows()[3].textContent).toContain('Not supported');
    expect(resultRows()[4].textContent).toContain('Nothing stored');
  });

  it.each([
    { rows: [row('This page', 'Failed', 'Library disconnected')], message: 'No new items were saved', error: true },
    { rows: [row('This page', 'Nothing stored'), row(file.label, 'Not saved', 'not selected')], message: 'Nothing new was stored', error: false },
    { rows: [], message: 'No save results were returned', error: true },
  ])('does not falsely report extraction for $message', async ({ rows, message, error }) => {
    await open([file]);
    await saveWith(rows);
    expect(status()).toContain(message);
    expect(status()).not.toContain('Text extraction');
    expect(el('status').classList.contains('error')).toBe(error);
    expect(el('results-section').hidden).toBe(rows.length === 0);
  });

  it('clears stale results on retry, reports transport errors and allows saving again', async () => {
    await open([file]);
    await saveWith([row('This page', 'Saved')]);
    sendMessage.mockRejectedValueOnce(new Error('Connection lost'));
    save().click();
    expect(el('results-section').hidden).toBe(true);
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect(status()).toBe('Connection lost');
    expect(el('status').classList.contains('error')).toBe(true);
    expect(resultRows()).toHaveLength(0);
    sendMessage.mockResolvedValueOnce({ ok: false, error: 'Page closed' });
    save().click();
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect(status()).toBe('Page closed');
    await saveWith([row('This page', 'Saved')]);
    expect(resultRows()).toHaveLength(1);
    expect(el('status').classList.contains('error')).toBe(false);
  });

  it.each(['library', 'no tab', 'restricted page', 'tab query'] as const)('leaves capture disabled for %s startup failure', async failure => {
    if (failure === 'library') mocks.fetchCourses.mockRejectedValueOnce(new Error('Library not running'));
    if (failure === 'no tab') query.mockResolvedValueOnce([]);
    if (failure === 'tab query') query.mockRejectedValueOnce(new Error('Tab unavailable'));
    mocks.collectPage.mockRejectedValueOnce(new Error('Page restricted'));
    await import('../../src/extension/popup.ts');
    await vi.waitFor(() => expect(el('status').classList.contains('error')).toBe(true));
    expect(save().disabled).toBe(true);
    expect(picker().disabled).toBe(true);
    expect(el('save-controls').getAttribute('aria-busy')).toBe('false');
    save().click();
    expect(sendMessage).not.toHaveBeenCalled();
  });
});
