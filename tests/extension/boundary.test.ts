import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { fetchCourses, LIBRARY_NOT_RUNNING } from '../../src/extension/library.ts';
import { isSaveMessage } from '../../src/extension/messages.ts';

const source = (name: string) => readFileSync(new URL('../../src/extension/' + name, import.meta.url), 'utf8');

it('the manifest asks only for activeTab, scripting and the local library', () => {
  const manifest = JSON.parse(source('manifest.json'));
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.permissions).toEqual(['activeTab', 'scripting']);
  expect(manifest.host_permissions).toEqual(['http://127.0.0.1:4310/*']);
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
  const good = { type: 'course-copilot/save', tabId: 3, course: { id: 'c1', title: 'C' }, selected: ['https://a.example/x.pdf'] };
  expect(isSaveMessage(good)).toBe(true);
  expect(isSaveMessage({ ...good, course: null })).toBe(true);
  for (const bad of [null, {}, { ...good, type: 'other' }, { ...good, tabId: '3' }, { ...good, selected: [1] }, { ...good, course: { id: 1 } }]) {
    expect(isSaveMessage(bad)).toBe(false);
  }
});
