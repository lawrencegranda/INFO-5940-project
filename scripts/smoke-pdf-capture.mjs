import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { openStore } from '../src/library/store.ts';
import { createCourseGate } from '../src/library/course-gate.ts';
import { startLibraryServer } from '../src/library/server.ts';
import { createJobRunner } from '../src/library/jobs.ts';
import { textExtractor } from '../src/library/extraction/extractor.ts';

const dir = await mkdtemp(join(tmpdir(), 'copilot-pdf-browser-'));
const pdf = await readFile(resolve('tests/library/extraction/fixtures/syllabus.pdf'));
const withMarker = (label) => Buffer.concat([pdf, Buffer.from(`\n% ${label}\n`)]);
const originals = {
  canvas: withMarker('canvas'),
  canvasEmbed: withMarker('canvas embed'),
  canvasFallback: withMarker('canvas preview fallback'),
  gradescope: withMarker('gradescope'),
  embed: withMarker('embed'),
  online: withMarker('online'),
  local: withMarker('local'),
};
const local = join(dir, 'Local notes.pdf');
await writeFile(local, originals.local);
const store = openStore(join(dir, 'library'));
const [course] = store.createCourses([{ title: 'PDF acceptance' }]).created;
const jobs = createJobRunner(store, textExtractor);
const host = '127.0.0.1';
const html = (body) => `<!doctype html><html><body>${body}</body></html>`;
function listen(handler) {
  const server = createServer(handler);
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}
const replyPdf = (res, bytes) => res.writeHead(200, {
  'Content-Type': 'application/pdf', 'Access-Control-Allow-Origin': '*',
}).end(bytes);
let library;
let fileHost;
let web;
let browser;
try {
  library = await startLibraryServer({ store, gate: createCourseGate(store), jobs }, 0, host);
  fileHost = await listen((req, res) =>
    replyPdf(res, req.url === '/files/canvas' ? originals.canvas
      : req.url === '/files/canvas-embed' ? originals.canvasEmbed : originals.gradescope));
const canvasHeader = '<header class="ic-app-header">Courses</header>';
  web = await listen((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    const remoteFiles = {
      '/files/42/download': 'canvas',
      '/courses/1/files/43/download': 'canvas-embed',
      '/submission/123/download': 'gradescope',
    };
    const name = remoteFiles[path];
    if (name) {
      return res.writeHead(302, { Location: `http://${host}:${fileHost.address().port}/files/${name}` }).end();
    }
    if (path === '/files/45/download' || path === '/courses/1/files/45/download') {
      return res.writeHead(403).end();
    }
    if (path === '/courses/1/files/45/file_preview') return replyPdf(res, originals.canvasFallback);
    if (path === '/online-document') return replyPdf(res, originals.online);
    if (path === '/handout.pdf') return replyPdf(res, originals.embed);
    const pages = {
      '/canvas': canvasHeader + '<a href="/files/42/download?download_frd=1">Syllabus.pdf</a><iframe src="/courses/1/files/42/file_preview?annotate=0" width="600" height="400" title="File Preview"></iframe>',
      '/canvas-fallback': canvasHeader + '<a href="/files/45/download">Download Notes PDF</a><a href="/courses/1/files/45/file_preview">Notes PDF</a>',
      '/gradescope': '<a href="/submission/123/download">Download graded copy</a>',
      '/embedded': '<embed src="/handout.pdf" type="application/pdf" width="600" height="400">',
      '/canvas-embedded': canvasHeader + '<iframe src="/courses/1/files/43/file_preview?annotate=0" width="600" height="400" title="Notes PDF"></iframe>',
    };
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(html(pages[path] ?? 'Preview shell'));
  });
  const base = `http://localhost:${web.address().port}`;
  const ext = join(dir, 'extension');
  await cp(resolve('dist/extension'), ext, { recursive: true });
  // The smoke library uses an ephemeral port so it can run alongside a real
  // library. Keep the production permission set and substitute only its port.
  for (const name of ['manifest.json', 'background.js', 'popup.js']) {
    const file = join(ext, name);
    const contents = await readFile(file, 'utf8');
    await writeFile(file, contents.replaceAll('127.0.0.1:4310', `127.0.0.1:${library.port}`));
  }

  // The pipe-controlled browser session can trigger the extension's actual
  // toolbar action. A programmatic popup does not grant activeTab.
  browser = await chromium.launch({
    channel: 'chromium', headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-automation', '--remote-debugging-port=0', '--enable-unsafe-extension-debugging',
      `--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const session = await browser.newBrowserCDPSession();
  const { arguments: launchArgs } = await session.send('Browser.getBrowserCommandLine');
  const profile = launchArgs.find(arg => arg.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
  await session.send('Target.createTarget', { url: 'about:blank' });
  const [debugPort] = (await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n');
  const debugging = await chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`);
  const context = debugging.contexts()[0];
  const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
  const extUrl = worker.url().split('/').slice(0, 3).join('/');
  assert.equal(await worker.evaluate(() => chrome.extension.isAllowedFileSchemeAccess()), true);
  const page = context.pages()[0];
  const id = new URL(extUrl).hostname;
  async function popupObserver() {
    const observer = await context.newPage();
    await observer.goto(extUrl + '/popup.html');
    await observer.evaluate(() => {
      window.testPopup = () => chrome.extension.getViews({ type: 'popup' })[0]?.document;
    });
    return observer;
  }

  async function openToolbar(url) {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 10000 });
    await page.bringToFront();
    const { targetInfos } = await session.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }] });
    const target = targetInfos.find(tab => tab.url === url);
    assert.ok(target, 'Could not find the fixture tab');
    await session.send('Extensions.triggerAction', { id, targetId: target.targetId });
  }

  const controller = await popupObserver();
  const scenarios = [
    { name: 'Canvas attachment', bytes: originals.canvas, path: '/canvas', checked: 1, saved: base + '/files/42/download?download_frd=1', fileName: 'Syllabus.pdf' },
    { name: 'Canvas preview fallback after denied downloads', bytes: originals.canvasFallback, path: '/canvas-fallback', checked: 1, saved: base + '/files/45/download?download_frd=1' },
    { name: 'Gradescope attachment redirect', bytes: originals.gradescope, path: '/gradescope', checked: 1, saved: base + '/submission/123/download' },
    { name: 'Canvas embed', bytes: originals.canvasEmbed, path: '/canvas-embedded', checked: 1, saved: base + '/files/43/download?download_frd=1' },
    { name: 'Generic embed', bytes: originals.embed, path: '/embedded', checked: 1, saved: base + '/handout.pdf' },
    { name: 'Open online PDF', bytes: originals.online, path: '/online-document', checked: 0, saved: base + '/online-document' },
    { name: 'Open local PDF', bytes: originals.local, url: pathToFileURL(local).href, checked: 0 },
  ];
  for (const scenario of scenarios) {
    const url = scenario.url ?? base + scenario.path;
    await openToolbar(url);
    await controller.waitForFunction(() => {
      const doc = window.testPopup();
      return doc && (doc.querySelector('#save')?.disabled === false || doc.querySelector('#status')?.classList.contains('error'));
    }, null, {timeout: 10000});
    const result = await controller.evaluate(({ checked, courseId }) => {
      const doc = window.testPopup();
      const boxes = Array.from(doc.querySelectorAll('#embeds input'));
      if (boxes.length === checked) {
        for (const box of boxes) box.click();
        doc.querySelector('#course').value = courseId;
        doc.querySelector('#save').click();
      }
      return {count: boxes.length, status: doc.querySelector('#status').textContent};
    }, {checked:scenario.checked, courseId:course.id});
    assert.equal(result.count, scenario.checked, `${scenario.name}: ${result.status}`);
    await controller.waitForFunction(() => {
      const doc = window.testPopup();
      return doc && !doc.querySelector('#save').disabled &&
        (doc.querySelector('#results li') || doc.querySelector('#status').classList.contains('error'));
    }, null, {timeout: 10000});
    const {rows, status} = await controller.evaluate(() => {
      const doc = window.testPopup();
      return {
        rows: Array.from(doc.querySelectorAll('#results li'), row => row.textContent),
        status: doc.querySelector('#status').textContent,
      };
    });
    assert.equal(rows.length, scenario.checked + 1, scenario.name + ' per-item rows ' + status + ' ' + rows.join(' / '));
    assert.ok(rows.every(row => /Saved/.test(row) && !/Not saved|Failed/i.test(row)), scenario.name + ': ' + rows.join(' / '));
    await controller.evaluate(() => chrome.extension.getViews({ type: 'popup' })[0].close());
    await controller.waitForFunction(() => !window.testPopup());
    const place = scenario.saved ? store.findWebPlace(scenario.saved) : null;
    const document = place ? store.getDocument(place.documentId)
      : scenario.saved ? null
      : store.listCourseDocuments(course.id).find(doc => doc.places.some(place => place.kind === 'local'));
    assert.ok(document, scenario.name + ' document');
    assert.equal(document.courseId, course.id);
    if (scenario.fileName) {
      // A Canvas /download address holds no file name, so the name the popup
      // showed is the only way the library can list the file by name.
      assert.equal(document.places[0]?.name, scenario.fileName, scenario.name + ' file name');
    }
    assert.deepEqual(store.openBytes(document.currentVersionId), scenario.bytes, scenario.name + ' exact bytes');
    for (let attempt = 0; attempt < 50 && !store.searchableText(document.id); attempt++) {
      await delay(100);
    }
    assert.ok(store.searchStoredText(course.id, 'Homework 3').some(result => result.documentId === document.id),
      scenario.name + ' searchable text');
    console.log(`PASS ${scenario.name}`);
  }

  const settings = await context.newPage();
  await settings.goto('chrome://extensions/?id=' + id);
  const allowFiles = settings.locator('#allow-on-file-urls');
  assert.equal(await allowFiles.getAttribute('checked'), '');
  await allowFiles.locator('cr-toggle').click();
  await settings.locator('#allow-on-file-urls:not([checked])').waitFor();
  const afterPermissionChange = await popupObserver();
  assert.equal(await afterPermissionChange.evaluate(() => chrome.extension.isAllowedFileSchemeAccess()), false);
  await openToolbar(pathToFileURL(local).href);
  await afterPermissionChange.waitForFunction(() =>
    window.testPopup()?.querySelector('#status')?.textContent.includes('Allow access to file URLs'));
  assert.equal(await afterPermissionChange.evaluate(() => window.testPopup().querySelector('#save').disabled), true);
  console.log('PASS Local PDF with Chrome file access disabled');
} finally {
  await browser?.close();
  await library?.close();
  web?.close();
  fileHost?.close();
  store.close();
  await rm(dir, { recursive: true, force: true });
}
