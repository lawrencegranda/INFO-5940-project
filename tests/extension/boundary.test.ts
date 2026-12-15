import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { fetchCourses, LIBRARY_NOT_RUNNING } from '../../src/extension/library.ts';
import { isSaveMessage } from '../../src/extension/messages.ts';
import { MAX_CAPTURE_BYTES, SAVE_BODY_MAX_BYTES } from '../../src/capture-size.ts';

const source = (name: string) => readFileSync(new URL('../../src/extension/' + name, import.meta.url), 'utf8');

it('the manifest limits web access to activeTab and the local library, plus Chrome-controlled file access', () => {
  const manifest = JSON.parse(source('manifest.json'));
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.permissions).toEqual(['activeTab', 'scripting', 'storage']);
  expect(manifest.host_permissions).toEqual(['http://127.0.0.1:4310/*', 'file:///*']);
  expect(manifest).not.toHaveProperty('content_scripts');
  expect(manifest).not.toHaveProperty('optional_permissions');
});

it('code that runs in the page never addresses the library or reads cookies', () => {
  for (const name of ['capture.ts', 'discover.ts', 'embed-fetch.ts']) {
    const code = source(name);
    expect(code, name).not.toMatch(/127\.0\.0\.1|4310|LIBRARY_ORIGIN|transfer|library\.ts/);
    expect(code, name).not.toMatch(/document\.cookie|chrome\.cookies|Authorization/);
  }
  for (const name of ['popup.ts', 'background.ts', 'page.ts', 'save-flow.ts', 'transfer.ts', 'library.ts']) {
    expect(source(name), name).not.toMatch(/document\.cookie|chrome\.cookies/);
  }
});

it('lists courses from the library and says plainly when it is not running', async () => {
  const courses = [{ id: 'c1', title: 'Synthetic Course' }];
  const send = vi.fn().mockResolvedValue(Response.json(courses));
  expect(await fetchCourses(send)).toEqual(courses);
  expect(send.mock.calls[0][0]).toBe('http://127.0.0.1:4310/courses');
  expect(send.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'omit' });
  await expect(fetchCourses(vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))).rejects.toThrow(LIBRARY_NOT_RUNNING);
  await expect(fetchCourses(vi.fn().mockResolvedValue(Response.json({ found: false }, { status: 404 })))).rejects.toThrow('HTTP 404');
  await expect(fetchCourses(vi.fn().mockResolvedValue(Response.json([{ id: '' }])))).rejects.toThrow('Invalid course list');
});

it('the worker accepts only a well-formed save request', () => {
  const good = { type: 'course-copilot/save', tabId: 3, pageAddress: 'https://a.example/page', course: { id: 'c1', title: 'C' }, savePage: true, selected: ['https://a.example/x.pdf'] };
  expect(isSaveMessage(good)).toBe(true);
  expect(isSaveMessage({ ...good, course: null })).toBe(true);
  // An earlier popup sends no savePage field; absent means the page is kept.
  expect(isSaveMessage({ ...good, savePage: undefined })).toBe(true);
  for (const bad of [null, {}, { ...good, type: 'other' }, { ...good, tabId: '3' }, { ...good, pageAddress: '' }, { ...good, pageAddress: undefined }, { ...good, selected: [1] }, { ...good, course: { id: 1 } }, { ...good, savePage: 'yes' }]) {
    expect(isSaveMessage(bad)).toBe(false);
  }
});

it('rejects a save when the active tab navigated after the popup opened', async () => {
  vi.resetModules();
  let listener: ((message: unknown, sender: unknown, sendResponse: (reply: unknown) => void) => boolean) | undefined;
  vi.stubGlobal('chrome', {
    runtime: {
      onMessage: {
        addListener: (fn: typeof listener) => { listener = fn; },
      },
    },
  });
  vi.doMock('../../src/extension/page.ts', () => ({
    collectPage: vi.fn().mockResolvedValue({ address: 'https://a.example/next-page', html: '<p>New</p>', embeds: [] }),
    fetchEmbedInPage: vi.fn(),
  }));
  vi.doMock('../../src/extension/save-flow.ts', () => ({
    saveSelection: vi.fn(),
  }));
  try {
    await import('../../src/extension/background.ts');
    expect(listener).toBeTypeOf('function');
    const reply = await new Promise((resolve) => {
      const handled = listener!(
        { type: 'course-copilot/save', tabId: 3, pageAddress: 'https://a.example/old-page', course: null, savePage: true, selected: [] },
        {},
        resolve,
      );
      expect(handled).toBe(true);
    });
    expect(reply).toEqual({
      ok: false,
      pageChanged: true,
      error: 'The page changed. Review the current page before saving.',
    });
  } finally {
    vi.doUnmock('../../src/extension/page.ts');
    vi.doUnmock('../../src/extension/save-flow.ts');
    vi.unstubAllGlobals();
  }
});

it('rejects a save after a same-URL reload when pageToken changed', async () => {
  vi.resetModules();
  let listener: ((message: unknown, sender: unknown, sendResponse: (reply: unknown) => void) => boolean) | undefined;
  vi.stubGlobal('chrome', {
    runtime: {
      onMessage: {
        addListener: (fn: typeof listener) => { listener = fn; },
      },
    },
  });
  vi.doMock('../../src/extension/page.ts', () => ({
    collectPage: vi.fn().mockResolvedValue({ address: 'https://a.example/same', html: '<p>Reloaded</p>', embeds: [], pageToken: 'new-doc-token' }),
    fetchEmbedInPage: vi.fn(),
  }));
  vi.doMock('../../src/extension/save-flow.ts', () => ({
    saveSelection: vi.fn(),
  }));
  try {
    await import('../../src/extension/background.ts');
    const reply = await new Promise((resolve) => {
      listener!(
        { type: 'course-copilot/save', tabId: 3, pageAddress: 'https://a.example/same', pageToken: 'old-doc-token', course: null, savePage: true, selected: [] },
        {},
        resolve,
      );
    });
    expect(reply).toEqual({
      ok: false,
      pageChanged: true,
      error: 'The page changed. Review the current page before saving.',
    });
  } finally {
    vi.doUnmock('../../src/extension/page.ts');
    vi.doUnmock('../../src/extension/save-flow.ts');
    vi.unstubAllGlobals();
  }
});

it('runs collectPage, background save, and fetchEmbedInPage together across reinjection on an unchanged page', async () => {
  vi.resetModules();
  const { DOMParser: LinkedomParser } = await import('linkedom');
  const pageUrl = 'https://canvas.example.edu/courses/1/pages/week-1';
  const fileUrl = 'https://canvas.example.edu/courses/1/files/42/download';
  const doc = new LinkedomParser().parseFromString(
    `<!doctype html><html><head><title>Week 1</title></head><body><a href="/courses/1/files/42/download">Handout.pdf</a></body></html>`,
    'text/html',
  );
  const fetchMock = vi.fn().mockImplementation(async (href: string) => {
    if (href === fileUrl) {
      const res = new Response(new Uint8Array([37, 80, 68, 70, 45]), {
        status: 200,
        headers: { 'content-type': 'application/pdf' },
      });
      Object.defineProperty(res, 'url', { value: fileUrl });
      return res;
    }
    if (href.startsWith('http://127.0.0.1:4310/saves')) {
      return Response.json({
        stored: true,
        documentId: 'doc-1',
        versionId: 'ver-1',
        firstSaved: '2026-12-13',
        lastConfirmed: '2026-12-13',
        jobId: 'job-1',
        copy: 'new',
      }, { status: 201 });
    }
    throw new Error(`Unexpected fetch: ${href}`);
  });
  let listener: ((message: unknown, sender: unknown, sendResponse: (reply: unknown) => void) => boolean) | undefined;
  vi.stubGlobal('DOMParser', LinkedomParser);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('location', { href: pageUrl, origin: 'https://canvas.example.edu' });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('chrome', {
    runtime: {
      onMessage: {
        addListener: (fn: typeof listener) => { listener = fn; },
      },
    },
    scripting: {
      executeScript: vi.fn(async (details: { files?: string[]; func?: (...args: unknown[]) => unknown; args?: unknown[]; target: { tabId: number; documentIds?: string[] } }) => {
        if (details.files?.includes('capture.js')) {
          vi.resetModules();
          await import('../../src/extension/capture.ts');
          return [];
        }
        expect(details.target.documentIds === undefined || details.target.documentIds[0] === 'chrome-doc-1').toBe(true);
        const result = await details.func!(...(details.args ?? []));
        return [{ result, documentId: 'chrome-doc-1' }];
      }),
    },
  });
  try {
    const { collectPage } = await import('../../src/extension/page.ts');
    await import('../../src/extension/background.ts');
    const collected = await collectPage(7);
    expect(collected.documentId).toBe('chrome-doc-1');
    expect(collected.pageToken).not.toBe('chrome-doc-1');

    const reply = await new Promise((resolve) => {
      const handled = listener!(
        {
          type: 'course-copilot/save',
          tabId: 7,
          pageAddress: collected.address,
          pageToken: collected.pageToken,
          documentId: collected.documentId,
          course: { id: 'info-5940', title: 'INFO 5940' },
          savePage: true,
          selected: [fileUrl],
        },
        {},
        resolve,
      );
      expect(handled).toBe(true);
    }) as { ok: boolean; rows?: Array<{ label: string; outcome: string }> };
    expect(reply.ok).toBe(true);
    expect(reply.rows?.map((r) => [r.label, r.outcome])).toEqual([
      ['This page', 'Saved'],
      ['Handout.pdf', 'Saved'],
    ]);
  } finally {
    delete (globalThis as { courseCopilotCapture?: unknown }).courseCopilotCapture;
    vi.unstubAllGlobals();
  }
});

it('keeps the capture budget inside the library save body limit', () => {
  // A save travels as base64 JSON, so the file's base64 form plus the small
  // envelope must fit the library's request body, or a capture is buffered in
  // the popup and then refused with no useful reason.
  const encoded = Math.ceil(MAX_CAPTURE_BYTES / 3) * 4;
  expect(encoded + 2000).toBeLessThan(SAVE_BODY_MAX_BYTES);
  // The cap is close enough to the transport that it is not just decoration:
  // the largest file the body could carry is within one doubling.
  const largestFitting = Math.floor((SAVE_BODY_MAX_BYTES - 2000) / 4) * 3;
  expect(MAX_CAPTURE_BYTES).toBeGreaterThan(largestFitting / 1.5);
});
