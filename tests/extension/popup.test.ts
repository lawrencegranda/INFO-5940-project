// @vitest-environment happy-dom
// US-01/03: the styled popup retains explicit capture and per-item outcomes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SaveReply } from '../../src/extension/messages.ts';
import type { SaveRow } from '../../src/extension/save-flow.ts';
import type { Embed } from '../../src/extension/discover.ts';

const mocks = vi.hoisted(() => ({ fetchCourses: vi.fn(), fetchSavedBefore: vi.fn(), collectPage: vi.fn() }));
vi.mock('../../src/extension/library.ts', () => ({ fetchCourses: mocks.fetchCourses, fetchSavedBefore: mocks.fetchSavedBefore, LIBRARY_ORIGIN: 'http://127.0.0.1:4310' }));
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
const get = vi.fn();
const fileAccess = vi.fn();
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const save = () => el<HTMLButtonElement>('save');
const picker = () => el<HTMLSelectElement>('course');
const boxes = () => [...document.querySelectorAll<HTMLInputElement>('#embeds input')];
const status = () => el('status').textContent;
const resultRows = () => [...document.querySelectorAll<HTMLLIElement>('#results li')];
function row(label: string, outcome: SaveRow['outcome'], detail: string | null = null): SaveRow {
  return { label, address: 'https://course.example/', outcome, detail };
}
async function open(embeds: Embed[] = [], html = '<title>Week 14 &amp; final reminders</title><p>Page</p>') {
  mocks.collectPage.mockResolvedValue({ address: 'https://course.example/', html, embeds });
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
  get.mockResolvedValue({ id: 12, url: 'https://course.example/' });
  fileAccess.mockResolvedValue(true);
  mocks.fetchCourses.mockResolvedValue([course]);
  mocks.fetchSavedBefore.mockResolvedValue(null);
  vi.stubGlobal('chrome', { tabs: { query, get }, extension: { isAllowedFileSchemeAccess: fileAccess }, runtime: { sendMessage } });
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
    expect(css).toMatch(/\.embed-name, \.row strong\s*\{\s*overflow-wrap:\s*anywhere/);
  });

  it('lets only the file list scroll inside the popup', () => {
    expect(css).not.toMatch(/#results\s*[,{][^}]*max-height/);
  });
});

describe('extension popup presentation and save controls', () => {
  it('names the page, offers only downloadable files, folds the rest away, and never saves until clicked', async () => {
    const helper: Embed = { address: 'https://cdn.other.example/post_message_forwarding', label: 'post_message_forwarding', kind: 'blocked' };
    await open([file, media, blocked, helper]);
    expect(el('page-title').textContent).toBe('Week 14 & final reminders');
    expect(picker().value).toBe('');
    expect([...picker().options].map(option => option.value)).toEqual(['', course.id]);
    expect(picker().options[0].textContent).toBe('Inbox (choose a course later)');
    // Only the same-site file is a checkbox, with its type.
    expect(boxes()).toHaveLength(1);
    expect(boxes()[0].checked).toBe(false);
    expect(el('embeds').textContent).toContain('PDF');
    expect(el('embeds').textContent).not.toContain('post_message_forwarding');
    // Media and other-site items are one closed line, with plain reasons inside.
    const folded = el<HTMLDetailsElement>('unsaveable');
    expect(folded.hidden).toBe(false);
    expect(folded.open).toBe(false);
    expect(el('unsaveable-summary').textContent).toBe("3 items on this page can't be saved");
    expect(el('unsaveable-list').textContent).toContain('Video or audio');
    expect(el('unsaveable-list').textContent).toContain('On another site (another.example)');
    expect(document.body.textContent).not.toMatch(/blocked embed|embedded|Files on this page/i);
    expect(sendMessage).not.toHaveBeenCalled();
    expect(el('results-section').hidden).toBe(true);
    expect(el('save-label').textContent).toBe('Save page');
    picker().value = course.id;
    boxes()[0].click();
    expect(el('save-label').textContent).toBe('Save page and 1 file');
    await saveWith([row('This page', 'Saved'), row(file.label, 'Saved'), row(blocked.label, 'Not saved', 'not selected'), row(media.label, 'Not supported', 'Audio and video are not supported in this build.')]);
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'course-copilot/save', tabId: 12, pageAddress: 'https://course.example/', course, savePage: true, selected: [file.address],
    });
    // Only what the student chose is reported, and the library link opens the course.
    expect(resultRows().map(item => item.textContent)).toEqual(['This pageSaved', 'Lecture notes.pdfSaved']);
    expect(el<HTMLAnchorElement>('open-library').hidden).toBe(false);
    expect(el<HTMLAnchorElement>('open-library').href).toBe('http://127.0.0.1:4310/#/courses/info-5940');
  });

  it('ticks This page by default, and turning it off leaves nothing to save', async () => {
    await open([]);
    const pageBox = el<HTMLInputElement>('save-page');
    expect(pageBox.checked).toBe(true);
    expect(el('page-toggle').textContent).toContain('This page');
    expect(el('save-label').textContent).toBe('Save page');
    pageBox.click();
    expect(pageBox.checked).toBe(false);
    expect(save().disabled).toBe(true);
    expect(el('save-label').textContent).toBe('Nothing to save');
    save().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(sendMessage).not.toHaveBeenCalled();
    pageBox.click();
    expect(save().disabled).toBe(false);
    expect(el('save-label').textContent).toBe('Save page');
  });

  it('saves only the ticked files when This page is turned off', async () => {
    await open([file, media]);
    picker().value = course.id;
    boxes()[0].click();
    el<HTMLInputElement>('save-page').click();
    expect(el('save-label').textContent).toBe('Save 1 file');
    await saveWith([row(file.label, 'Saved')]);
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'course-copilot/save', tabId: 12, pageAddress: 'https://course.example/', course, savePage: false, selected: [file.address],
    });
    expect(resultRows().map(item => item.textContent)).toEqual(['Lecture notes.pdfSaved']);
  });

  it('allows a page-only unfiled save with zero courses or files, and shows no empty file section', async () => {
    mocks.fetchCourses.mockResolvedValue([]);
    await open([], '<p>No title</p>');
    expect(el('page-title').textContent).toBe('course.example');
    expect(picker().options).toHaveLength(1);
    expect(el('files-section').hidden).toBe(true);
    expect(el('unsaveable').hidden).toBe(true);
    expect(status()).toBe('');
    await saveWith([row('This page', 'Saved')]);
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith({
      type: 'course-copilot/save', tabId: 12, pageAddress: 'https://course.example/', course: null, savePage: true, selected: [],
    });
    expect(status()).toBe('Saved. The library is reading it now.');
    expect(el<HTMLAnchorElement>('open-library').href).toBe('http://127.0.0.1:4310/#/inbox');
  });

  it('gives each file a plain type', async () => {
    const { fileType } = await import('../../src/extension/popup.ts');
    const as = (address: string, label = 'x'): Embed => ({ address, label, kind: 'file' });
    expect(fileType(as('https://c.example/a/Syllabus.PDF'))).toBe('PDF');
    expect(fileType(as('https://c.example/files/12/download', 'Rubric.docx'))).toBe('Word');
    expect(fileType(as('https://c.example/w14.pptx'))).toBe('Slides');
    expect(fileType(as('https://c.example/files/12/download', 'Week 3 notes'))).toBe('File');
    // Follow-up Step 5: a preview page named like a PDF is not a PDF.
    expect(fileType(as('https://canvas.example.edu/courses/1/files/16272113', '9_22 Feedback.pdf'))).toBe('File');
    expect(fileType(as('https://canvas.example.edu/courses/1/files/16272113/download?download_frd=1', '9_22 Feedback.pdf'))).toBe('PDF');
    expect(fileType(as('https://c.example/handout.docx', 'Handout.pdf'))).toBe('Word');
    expect(fileType(as('https://c.example/lab/main', 'main.pdf'))).toBe('File');
    expect(fileType(as('not an address', 'x.pdf'))).toBe('File');
  });

  it('renders many and unbroken or markup-like file names as plain text', async () => {
    const name = '<img src=x onerror=alert(1)>' + 'LongName'.repeat(60) + '.pdf';
    const many = Array.from({ length: 60 }, (_, i): Embed => ({ ...file, label: i === 0 ? name : 'File ' + i, address: file.address + '?i=' + i }));
    await open(many, '<title><img src=x onerror=alert(1)></title>');
    expect(boxes()).toHaveLength(60);
    expect(el('embeds').textContent).toContain(name);
    expect(document.querySelector('img')).toBeNull();
    await saveWith([row(name, 'Saved')]);
    expect(resultRows()[0].textContent).toContain(name);
    expect(resultRows()[0].querySelector('img')).toBeNull();
  });

  it('disables controls while saving, ignores a second click, and restores them', async () => {
    await open([file, media, blocked]);
    boxes()[0].click();
    let finish!: (reply: SaveReply) => void;
    sendMessage.mockReturnValueOnce(new Promise<SaveReply>(resolve => { finish = resolve; }));
    save().click();
    expect(save().disabled).toBe(true);
    expect(picker().disabled).toBe(true);
    expect(boxes().every(box => box.disabled)).toBe(true);
    expect(el('save-label').textContent).toBe('Saving…');
    expect(el('save-controls').getAttribute('aria-busy')).toBe('true');
    save().dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(sendMessage).toHaveBeenCalledTimes(1);
    finish({ ok: true, rows: [row('This page', 'Saved')] });
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect(picker().disabled).toBe(false);
    expect(boxes().map(box => box.disabled)).toEqual([false]);
    expect(boxes()[0].checked).toBe(true);
    expect(el('save-label').textContent).toBe('Save page and 1 file');
  });

  it('keeps independent partial failures, in plain words, and moves focus to the results', async () => {
    await open([file, media, blocked]);
    boxes()[0].click();
    await saveWith([
      row('This page', 'Saved'),
      row(file.label, 'Not saved', "couldn't download the file"),
      row(blocked.label, 'Not saved', 'not selected'),
      row(media.label, 'Not supported', 'Audio and video are not supported in this build.'),
      row('Duplicate', 'Nothing stored'),
    ]);
    expect(status()).toBe("Saved, but some files weren't. See below.");
    expect(el('status').classList.contains('error')).toBe(true);
    expect(el('results-section').hidden).toBe(false);
    expect(document.activeElement).toBe(el('results-title'));
    expect(resultRows()).toHaveLength(3);
    expect(resultRows()[1].textContent).toContain("Not saved: Couldn't download the file.");
    expect(resultRows()[2].textContent).toContain('Nothing stored');
  });

  it.each([
    { rows: [row('This page', 'Failed', 'Library disconnected')], message: 'Nothing was saved. See below.', error: true, shown: 1 },
    { rows: [row('This page', 'Nothing stored'), row(file.label, 'Not saved', 'not selected')], message: 'Nothing new: this is already in your library.', error: false, shown: 1 },
    { rows: [], message: 'Nothing came back from the library. Try again.', error: true, shown: 0 },
  ])('does not claim reading for "$message"', async ({ rows, message, error, shown }) => {
    await open([file]);
    await saveWith(rows);
    expect(status()).toBe(message);
    expect(status()).not.toContain('reading');
    expect(el('status').classList.contains('error')).toBe(error);
    expect(el('results-section').hidden).toBe(shown === 0);
    expect(el('open-library').hidden).toBe(true);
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

  it('says when this page was saved before, under its title, and asks with the cleaned address', async () => {
    mocks.fetchSavedBefore.mockResolvedValue({ documentId: 'd1', courseId: course.id, lastConfirmed: '2026-12-13', copies: 2 });
    mocks.collectPage.mockResolvedValue({ address: 'https://course.example/page?session_id=abc#top', html: '<title>Week 14</title>', embeds: [] });
    await import('../../src/extension/popup.ts');
    await vi.waitFor(() => expect(el('saved-before').hidden).toBe(false));
    expect(mocks.fetchSavedBefore).toHaveBeenCalledWith('https://course.example/page');
    expect(el('saved-before').textContent).toMatch(/^You saved this page on Dec 13(, 2026)? \(in INFO 5940 Applied Generative AI\)$/);
  });

  it('looks up an opened Canvas PDF by the same address it is saved under', async () => {
    mocks.fetchSavedBefore.mockResolvedValue({ documentId: 'd1', courseId: course.id, lastConfirmed: '2026-12-13', copies: 1 });
    mocks.collectPage.mockResolvedValue({
      address: 'https://canvas.cornell.edu/courses/1/files/88/file_preview',
      html: '',
      embeds: [],
      isPdf: true,
    });
    await import('../../src/extension/popup.ts');
    await vi.waitFor(() => expect(mocks.fetchSavedBefore).toHaveBeenCalledWith(
      'https://canvas.cornell.edu/files/88/download?download_frd=1',
    ));
  });

  it('does not keep the previous page on a local PDF when that lookup is slow', async () => {
    let resolveFirst!: (value: { documentId: string; courseId: string; lastConfirmed: string; copies: number }) => void;
    mocks.fetchSavedBefore.mockImplementationOnce(
      () => new Promise((resolve) => { resolveFirst = resolve; }),
    );
    await open([]);
    get.mockResolvedValue({ id: 12, url: 'file:///fixtures/Notes.pdf' });
    sendMessage.mockResolvedValueOnce({
      ok: false,
      pageChanged: true,
      error: 'The page changed. Review the current page before saving.',
    } satisfies SaveReply);
    save().click();
    await vi.waitFor(() => expect(el('page-title').textContent).toBe('Notes.pdf'));
    resolveFirst({ documentId: 'd1', courseId: course.id, lastConfirmed: '2026-12-13', copies: 1 });
    await Promise.resolve();
    await Promise.resolve();
    expect(el('saved-before').hidden).toBe(true);
    expect(el('saved-before').textContent).toBe('');
  });

  it('says nothing about earlier saves when the page is new or the library cannot tell', async () => {
    await open([file]);
    expect(mocks.fetchSavedBefore).toHaveBeenCalledTimes(1);
    expect(el('saved-before').hidden).toBe(true);
  });

  it('words an earlier save in the inbox, another year, or an unknown course', async () => {
    const { savedBeforeText } = await import('../../src/extension/popup.ts');
    const today = new Date(2026, 11, 13);
    const place = { documentId: 'd', copies: 1 };
    expect(savedBeforeText({ ...place, courseId: null, lastConfirmed: '2026-12-01' }, [course], today)).toBe('You saved this page on Dec 1 (in the Inbox)');
    expect(savedBeforeText({ ...place, courseId: course.id, lastConfirmed: '2025-09-02' }, [course], today)).toBe('You saved this page on Sep 2, 2025 (in INFO 5940 Applied Generative AI)');
    expect(savedBeforeText({ ...place, courseId: 'gone', lastConfirmed: null }, [course], today)).toBe('You saved this page before (in a course)');
    expect(savedBeforeText({ ...place, courseId: course.id, lastConfirmed: '2026-02-31' }, [course], today)).toBe('You saved this page before (in INFO 5940 Applied Generative AI)');
  });

  it('tells a new copy from the same copy saved again', async () => {
    await open([file]);
    boxes()[0].click();
    await saveWith([row('This page', 'Already saved, nothing changed'), row(file.label, 'Saved a new copy')]);
    expect(resultRows().map(item => item.textContent)).toEqual(['This pageAlready saved, nothing changed', 'Lecture notes.pdfSaved a new copy']);
    expect(resultRows()[1].className).toBe('row row-saved-a-new-copy');
    expect(resultRows()[0].className).toBe('row row-already-saved-nothing-changed');
    expect(status()).toBe('Saved. The library is reading it now.');
    expect(el('open-library').hidden).toBe(false);
  });

  it('says so when nothing changed since the last save', async () => {
    await open([file]);
    await saveWith([row('This page', 'Already saved, nothing changed')]);
    expect(status()).toBe('Already saved. Nothing changed since your last save.');
    expect(el('status').classList.contains('error')).toBe(false);
    expect(el('open-library').hidden).toBe(false);
  });

  it('refreshes saved-before after saving and discards stale lookup replies', async () => {
    let resolveFirst!: (value: null) => void;
    mocks.fetchSavedBefore
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve; }))
      .mockResolvedValueOnce({ documentId: 'd2', courseId: course.id, lastConfirmed: '2026-12-13', copies: 1 });
    await open([file]);
    expect(el('saved-before').hidden).toBe(true);
    picker().value = course.id;
    await saveWith([row('This page', 'Saved')]);
    await vi.waitFor(() => expect(el('saved-before').hidden).toBe(false));
    resolveFirst(null);
    await Promise.resolve();
    expect(el('saved-before').hidden).toBe(false);
    expect(el('saved-before').textContent).toContain('INFO 5940 Applied Generative AI');
  });

  it('refreshes the displayed page when the worker reports the tab navigated before saving', async () => {
    await open([file]);
    mocks.collectPage.mockResolvedValueOnce({
      address: 'https://course.example/next-page',
      html: '<title>Week 15 review</title><p>Next</p>',
      embeds: [],
    });
    sendMessage.mockResolvedValueOnce({
      ok: false,
      pageChanged: true,
      error: 'The page changed. Review the current page before saving.',
    } satisfies SaveReply);
    save().click();
    await vi.waitFor(() => expect(save().disabled).toBe(false));
    expect(status()).toBe('The page changed. Review the current page before saving.');
    expect(el('page-title').textContent).toBe('Week 15 review');
    await saveWith([row('This page', 'Saved')]);
    expect(sendMessage).toHaveBeenLastCalledWith({
      type: 'course-copilot/save',
      tabId: 12,
      pageAddress: 'https://course.example/next-page',
      course: null,
      savePage: true,
      selected: [],
    });
  });
});

it('keeps Save available when a web tab becomes a local PDF after This page was unticked', async () => {
  await open([file]);
  boxes()[0].click();
  el<HTMLInputElement>('save-page').click();
  expect(save().disabled).toBe(false);
  get.mockResolvedValue({ id: 12, url: 'file:///fixtures/Notes.pdf' });
  sendMessage.mockResolvedValueOnce({
    ok: false,
    pageChanged: true,
    error: 'The page changed. Review the current page before saving.',
  } satisfies SaveReply);
  save().click();
  await vi.waitFor(() => expect(el('page-title').textContent).toBe('Notes.pdf'));
  expect(el('page-toggle').hidden).toBe(true);
  expect(el<HTMLInputElement>('save-page').checked).toBe(true);
  expect(save().disabled).toBe(false);
});

it('shows the page tick again when a local PDF tab becomes a web page', async () => {
  get.mockResolvedValueOnce({ id: 12, url: 'file:///fixtures/Notes.pdf' });
  await import('../../src/extension/popup.ts');
  await vi.waitFor(() => expect(save().disabled).toBe(false));
  expect(el('page-toggle').hidden).toBe(true);
  el<HTMLInputElement>('save-page').checked = false;
  get.mockResolvedValue({ id: 12, url: 'https://course.example/week' });
  mocks.collectPage.mockResolvedValue({
    address: 'https://course.example/week',
    html: '<title>Week</title>',
    embeds: [],
  });
  sendMessage.mockResolvedValueOnce({
    ok: false,
    pageChanged: true,
    error: 'The page changed. Review the current page before saving.',
  } satisfies SaveReply);
  save().click();
  await vi.waitFor(() => expect(el('page-toggle').hidden).toBe(false));
  expect(el<HTMLInputElement>('save-page').checked).toBe(true);
});

it('shows only the filename and saves a local PDF viewer tab without injecting a script', async () => {
  get.mockResolvedValue({ id: 12, url: 'file:///fixtures/private/Week%201.pdf#page=2' });
  await import('../../src/extension/popup.ts');
  await vi.waitFor(() => expect(save().disabled).toBe(false));
  expect(mocks.collectPage).not.toHaveBeenCalled();
  expect(el('page-title').textContent).toBe('Week 1.pdf');
  await saveWith([]);
  expect(sendMessage).toHaveBeenCalledWith(expect.objectContaining({
    pageAddress: 'file:///fixtures/private/Week%201.pdf', selected: [],
  }));
});

it('explains how to enable file access when Chrome blocks it', async () => {
  get.mockResolvedValue({ id: 12, url: 'file:///fixtures/Notes.pdf' });
  fileAccess.mockResolvedValue(false);
  await import('../../src/extension/popup.ts');
  await vi.waitFor(() => expect(status()).toContain('Allow access to file URLs'));
  expect(save().disabled).toBe(true);
  expect(mocks.collectPage).not.toHaveBeenCalled();
});

it('offers local import guidance if Chrome withholds the tab URL and denies injection', async () => {
  get.mockResolvedValue({ id: 12 });
  fileAccess.mockResolvedValue(false);
  mocks.collectPage.mockRejectedValue(new Error('Cannot access this tab.'));
  await import('../../src/extension/popup.ts');
  await vi.waitFor(() => expect(status()).toContain('Allow access to file URLs'));
  expect(save().disabled).toBe(true);
});
