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
  library = await startLibraryServer({ store, gate: createCourseGate(store), jobs }, 4310, host);
  fileHost = await listen((req, res) =>
    replyPdf(res, req.url === '/files/canvas' ? originals.canvas : originals.gradescope));
const canvasHeader = '<header class="ic-app-header">Courses</header>';
  web = await listen((req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path === '/courses/1/files/42/download' || path === '/submission/123/download') {
      const name = path.startsWith('/courses/') ? 'canvas' : 'gradescope';
      return res.writeHead(302, { Location: `http://${host}:${fileHost.address().port}/files/${name}` }).end();
    }
    if (path === '/online-document') return replyPdf(res, originals.online);
    if (path === '/handout.pdf') return replyPdf(res, originals.embed);
    const pages = {
      '/canvas': canvasHeader + '<a href="/courses/1/files/42">Notes</a><a href="/courses/1/files/42?wrap=1">Notes PDF</a>',
      '/gradescope': '<a href="/submission/123/download">Download graded copy</a>',
      '/embedded': '<embed src="/handout.pdf" type="application/pdf" width="600" height="400">',
      '/canvas-embedded': canvasHeader + '<iframe src="/courses/1/files/42?wrap=1" width="600" height="400" title="Notes PDF"></iframe>',
    };
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(html(pages[path] ?? 'Preview shell'));
  });
  const base = `http://127.0.0.1:${web.address().port}`;
  const ext = join(dir, 'extension');
  await cp(resolve('dist/extension'), ext, { recursive: true });
  const manifest = JSON.parse(await readFile(join(ext, 'manifest.json'), 'utf8'));
  // Tabs are driven by automation, so grant the fixture origin the permission a
  // toolbar click normally supplies. The local-file permission is unmodified.
  manifest.host_permissions.push('http://127.0.0.1/*');
  await writeFile(join(ext, 'manifest.json'), JSON.stringify(manifest));

  browser = await chromium.launchPersistentContext(join(dir, 'profile'), {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const worker = browser.serviceWorkers()[0] ?? await browser.waitForEvent('serviceworker');
  const extUrl = worker.url().split('/').slice(0, 3).join('/');
  assert.equal(await worker.evaluate(() => chrome.extension.isAllowedFileSchemeAccess()), true);
  const page = browser.pages()[0];
  const controller = await browser.newPage();
  await controller.goto(extUrl + '/popup.html');
  await controller.evaluate(() => {
    window.testPopup = () => chrome.extension.getViews({type:'popup'})[0]?.document;
  });
  const scenarios = [
    { name: 'Canvas attachment', bytes: originals.canvas, path: '/canvas', checked: 1, saved: base + '/courses/1/files/42/download?download_frd=1' },
    { name: 'Gradescope attachment redirect', bytes: originals.gradescope, path: '/gradescope', checked: 1, saved: base + '/submission/123/download' },
    { name: 'Canvas embed', bytes: originals.canvas, path: '/canvas-embedded', checked: 1, saved: base + '/courses/1/files/42/download?download_frd=1' },
    { name: 'Generic embed', bytes: originals.embed, path: '/embedded', checked: 1, saved: base + '/handout.pdf' },
    { name: 'Open online PDF', bytes: originals.online, path: '/online-document', checked: 0, saved: base + '/online-document' },
    { name: 'Open local PDF', bytes: originals.local, url: pathToFileURL(local).href, checked: 0 },
  ];
  for (const scenario of scenarios) {
    const url = scenario.url ?? base + scenario.path;
    await page.goto(url, {waitUntil:'domcontentloaded',timeout:10000});
    await page.bringToFront();
    await worker.evaluate(async () => chrome.action.openPopup());
    await controller.waitForFunction(() => {
      const doc = window.testPopup();
      return doc && (!doc.querySelector('#save')?.disabled || doc.querySelector('#status')?.classList.contains('error'));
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
    assert.ok(rows.every(row => /Saved|Already saved/.test(row) && !/Not saved|Failed/i.test(row)), scenario.name + ': ' + rows.join(' / '));
    await controller.evaluate(() => chrome.extension.getViews({type:'popup'})[0].close());
    const place = scenario.saved ? store.findWebPlace(scenario.saved) : null;
    const document = place ? store.getDocument(place.documentId)
      : scenario.saved ? null
      : store.listCourseDocuments(course.id).find(doc => doc.places.some(place => place.kind === 'local'));
    assert.ok(document, scenario.name + ' document');
    assert.equal(document.courseId, course.id);
    assert.deepEqual(store.openBytes(document.currentVersionId), scenario.bytes, scenario.name + ' exact bytes');
    for (let attempt = 0; attempt < 50 && !store.searchableText(document.id); attempt++) {
      await delay(100);
    }
    assert.ok(store.searchStoredText(course.id, 'Homework 3').some(result => result.documentId === document.id),
      scenario.name + ' searchable text');
    console.log(`PASS ${scenario.name}`);
  }
} finally {
  await browser?.close();
  await library?.close();
  web?.close();
  fileHost?.close();
  store.close();
  await rm(dir, { recursive: true, force: true });
}
