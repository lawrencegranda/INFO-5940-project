import { expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { parseHTML } from 'linkedom';
import { clearCanvasOriginMemory, loadCanvasOrigins, rememberCanvasOrigin } from '../../src/canvas-file.ts';
import { fileNameCandidate, findEmbeds } from '../../src/extension/discover.ts';

const page = 'https://canvas.example.edu/courses/1/pages/week-3?session_id=abc';
const doc = (body: string) => parseHTML(`<!doctype html><html><body>${body}</body></html>`).document as unknown as Document;
const canvasDoc = (body: string) => doc('<a id="global_nav_courses_link">Courses</a>' + body);

it('drops format-only labels but keeps real titles', () => {
  expect(fileNameCandidate('(PDF)')).toBeNull();
  expect(fileNameCandidate('PDF (185 KB)')).toBeNull();
  expect(fileNameCandidate('(Syllabus)')).toBe('(Syllabus)');
  expect(fileNameCandidate('(Lecture 1)')).toBe('(Lecture 1)');
  expect(fileNameCandidate('here')).toBeNull();
  expect(fileNameCandidate('this')).toBeNull();
  expect(fileNameCandidate('Assignment 2')).toBe('Assignment 2');
  expect(fileNameCandidate('Syllabus (PDF)')).toBe('Syllabus (PDF)');
  expect(fileNameCandidate('CS5110 · Syllabus.pdf')).toBe('CS5110 · Syllabus.pdf');
});

it('lists linked and embedded files once, unselected, with readable labels', () => {
  const embeds = findEmbeds(doc(`
    <a href="/courses/1/files/42/download">Syllabus</a>
    <a href="/courses/1/files/42/download#page=2">Syllabus again</a>
    <a href="slides/lecture%203.pdf"></a>
    <iframe src="/courses/1/files/77" title="Reading"></iframe>
    <object data="notes.docx"></object>
    <a href="/courses/1/announcements">Not a file</a>
    <a href="/help/index.html">A web page</a>
    <a href="javascript:void(0)">Script</a>
    <a href="mailto:ta@example.edu">Mail</a>
  `), page);
  expect(embeds).toEqual([
    { address: 'https://canvas.example.edu/courses/1/files/42/download', label: 'Syllabus', kind: 'file' },
    { address: 'https://canvas.example.edu/courses/1/pages/slides/lecture%203.pdf', label: 'lecture 3.pdf', kind: 'file' },
    { address: 'https://canvas.example.edu/courses/1/files/77', label: 'Reading', kind: 'file' },
    { address: 'https://canvas.example.edu/courses/1/pages/notes.docx', label: 'notes.docx', kind: 'file' },
  ]);
});

// UI review: a row shows the file's name, never the link's action. Canvas's
// download icon says only "Download"; the name comes from the link's own
// title, accessible name, download attribute, image alt, or the URL.
it('names a "Download" link after its file, not its action', () => {
  const embeds = findEmbeds(doc(`
    <a href="/courses/1/files/42/download" title="Syllabus.pdf">Download</a>
    <a href="/courses/1/files/43/download" aria-label="Rubric.docx"><img alt="file icon"></a>
    <a href="/courses/1/docs/handout.pdf">Download</a>
    <a href="/notes/week3.pdf">View PDF</a>
    <a href="/courses/1/files/44/download">Download</a>
  `), page);
  expect(embeds.map((embed) => embed.label)).toEqual([
    'Syllabus.pdf', 'Rubric.docx', 'handout.pdf', 'week3.pdf', 'Download',
  ]);
});

it('finds the file name shown beside an icon-only download control', () => {
  const embeds = findEmbeds(doc(`
    <header class="file-preview-header">
      <h1>Syllabus.pdf</h1>
      <a href="/courses/1/files/42/download?download_frd=1">Download</a>
    </header>
    <div class="ig-row">
      <a href="/courses/1/files/43/download">Download</a>
      <span class="ig-name">Rubric.docx</span>
    </div>
  `), page);
  expect(embeds.map((embed) => embed.label)).toEqual(['Syllabus.pdf', 'Rubric.docx']);
});

it('keeps a real name that already says something', () => {
  const embeds = findEmbeds(doc(`
    <a href="/courses/1/files/42/download" title="Other.pdf">9_22 Feedback.pdf</a>
    <a href="/courses/1/files/43/download">Download rubric.docx</a>
  `), page);
  expect(embeds.map((embed) => embed.label)).toEqual(['9_22 Feedback.pdf', 'rubric.docx']);
});

it('marks files on another site as blocked and audio or video as media', () => {
  const embeds = findEmbeds(doc(`
    <a href="https://cdn.other.example/handout.pdf">Handout</a>
    <video src="/media/lecture.mp4" title="Lecture video"></video>
    <audio><source src="/media/podcast.mp3"></audio>
  `), page);
  expect(embeds.map((e) => [e.label, e.kind])).toEqual([
    ['Handout', 'blocked'], ['Lecture video', 'media'], ['podcast.mp3', 'media'],
  ]);
});

it('does not list the page itself, even with a fragment or a token', () => {
  expect(findEmbeds(doc('<iframe src="/courses/1/pages/week-3?token=x#top"></iframe>'), page)).toEqual([]);
});

// Follow-up plan Step 4: only what the student can see, never by name, and one
// row per Canvas file.

// A browser lays the page out; linkedom does not. Give each frame what Chrome
// would answer: checkVisibility() and its size on the page.
function laidOut(document: Document, sizes: Record<string, [number, number, boolean?]>): Document {
  for (const element of document.querySelectorAll('iframe, embed, object')) {
    const [width, height, visible = true] = sizes[element.getAttribute('id') ?? ''] ?? [600, 400];
    Object.assign(element, {
      checkVisibility: () => visible,
      getBoundingClientRect: () => ({ width, height, x: 0, y: 0, top: 0, left: 0, right: width, bottom: height }),
    });
  }
  return document;
}

it('skips frames the student cannot see, and keeps a visible frame whatever its name', () => {
  const embeds = findEmbeds(laidOut(doc(`
    <iframe id="relay" src="/courses/1/post_message_forwarding?token=x"></iframe>
    <iframe id="tiny" src="/courses/1/tracker"></iframe>
    <iframe id="hidden" src="/courses/1/helper"></iframe>
    <iframe src="about:blank"></iframe>
    <div aria-hidden="true"><iframe src="/courses/1/offscreen"></iframe></div>
    <iframe src="/courses/1/zero" width="0" height="0"></iframe>
    <iframe id="lab" src="/courses/1/lab/main" title="main"></iframe>
  `), { relay: [0, 0, false], tiny: [1, 0], hidden: [300, 150, false] }), page);
  expect(embeds).toEqual([{ address: 'https://canvas.example.edu/courses/1/lab/main', label: 'main', kind: 'file' }]);
});

it('keeps a link named like code when its address is a file route', () => {
  const embeds = findEmbeds(doc('<a href="/courses/1/files/9/download">main</a><a href="/courses/1/main">main page</a>'), page);
  expect(embeds).toEqual([{ address: 'https://canvas.example.edu/courses/1/files/9/download', label: 'main', kind: 'file' }]);
});

it('lists a Canvas file once, by its download address, without "Download" in its name', () => {
  const filePage = 'https://canvas.example.edu/courses/1/files/16272113?module_item_id=5';
  const embeds = findEmbeds(laidOut(doc(`
    <a href="/courses/1/files/16272113?module_item_id=5">9_22 Feedback.pdf</a>
    <a href="/courses/1/files/16272113/download?download_frd=1">Download 9_22 Feedback.pdf</a>
    <iframe src="https://canvas.example.edu/api/v1/canvadoc_session?blob=eyJhbGciOiJIUzI1NiJ9.eyJ1c2VyX2lkIjoxfQ.sig" title="Document viewer"></iframe>
    <a href="/courses/1/files/500">Rubric.docx</a>
    <a href="/courses/1/files/500/download">Download Rubric.docx</a>
    <a href="/courses/1/files/600">Week 3 notes</a>
  `), {}), filePage);
  expect(embeds).toEqual([
    { address: 'https://canvas.example.edu/courses/1/files/16272113/download?download_frd=1', label: '9_22 Feedback.pdf', kind: 'file' },
    { address: 'https://canvas.example.edu/courses/1/files/500/download', label: 'Rubric.docx', kind: 'file' },
    { address: 'https://canvas.example.edu/courses/1/files/600', label: 'Week 3 notes', kind: 'file' },
  ]);
});

it('keeps the document viewer frame when the page offers no download of its file', () => {
  const filePage = 'https://canvas.example.edu/courses/1/files/77';
  const embeds = findEmbeds(laidOut(doc(`
    <iframe src="/api/v1/canvadoc_session?blob=abc" title="Document viewer"></iframe>
  `), {}), filePage);
  expect(embeds.map((embed) => embed.label)).toEqual(['Document viewer']);
});

// Step 8 Canvas findings (2026-12-11): a file's name link opens Canvas's HTML
// preview and its download icon is the file, two URLs for one file; and
// Canvas adds a hidden post_message_forwarding frame. Synthetic markup only.
it('lists a preview link and a download icon for the same file as one row that fetches the download', () => {
  const embeds = findEmbeds(canvasDoc(`
    <a class="inline_disabled preview_in_overlay" href="/courses/1/files/42?wrap=1">Milestone.pdf</a>
    <a class="file_download_btn" href="/courses/1/files/42/download?download_frd=1">Download Milestone.pdf</a>
    <a href="/courses/1/files/43/download?download_frd=1">Download</a>
    <a href="/courses/1/files/43?wrap=1&amp;location=syllabus">Syllabus.pdf</a>
    <a href="/courses/1/files/44?wrap=1">Reading.pdf</a>
  `), page);
  expect(embeds).toEqual([
    { address: 'https://canvas.example.edu/files/42/download?download_frd=1', downloadAddress: 'https://canvas.example.edu/courses/1/files/42/download?download_frd=1', downloadAddresses: ['https://canvas.example.edu/courses/1/files/42?wrap=1'], label: 'Milestone.pdf', kind: 'file', canvasAttachment: true },
    { address: 'https://canvas.example.edu/files/43/download?download_frd=1', downloadAddress: 'https://canvas.example.edu/courses/1/files/43/download?download_frd=1', downloadAddresses: ['https://canvas.example.edu/courses/1/files/43/download?location=syllabus&download_frd=1', 'https://canvas.example.edu/courses/1/files/43?wrap=1&location=syllabus'], label: 'Syllabus.pdf', kind: 'file', canvasAttachment: true },
    { address: 'https://canvas.example.edu/files/44/download?download_frd=1', downloadAddress: 'https://canvas.example.edu/courses/1/files/44/download?download_frd=1', downloadAddresses: ['https://canvas.example.edu/courses/1/files/44?wrap=1'], label: 'Reading.pdf', kind: 'file', canvasAttachment: true },
  ]);
});

it('keeps a later download link when the first one has no verifier', () => {
  const [embed] = findEmbeds(canvasDoc(`
    <a href="/courses/1/files/42/download">Syllabus.pdf</a>
    <a href="/courses/1/files/42/download?verifier=ok">Syllabus.pdf</a>
  `), page);
  expect(embed.downloadAddress).toBe('https://canvas.example.edu/courses/1/files/42/download');
  expect(embed.downloadAddresses).toEqual([
    'https://canvas.example.edu/courses/1/files/42/download?verifier=ok',
  ]);
});

it('uses Canvas’s download route for only the visible same-origin course-file link', () => {
  const embeds = findEmbeds(canvasDoc(`
    <a href="/courses/1/files/42?wrap=1&amp;location=syllabus">Syllabus.pdf</a>
    <iframe src="/courses/1/files/43?wrap=1" title="Existing embed"></iframe>
    <embed src="/docs/handout.pdf" type="application/pdf">
    <object data="/docs/reference.pdf" type="application/pdf"></object>
    <a href="/files/44?wrap=1">Another file route</a>
    <a href="https://other.example/courses/1/files/45?wrap=1">Other site</a>
  `), page);
  expect(embeds).toEqual([
    { address: 'https://canvas.example.edu/files/42/download?download_frd=1',
      downloadAddress: 'https://canvas.example.edu/courses/1/files/42/download?location=syllabus&download_frd=1',
      downloadAddresses: ['https://canvas.example.edu/courses/1/files/42?wrap=1&location=syllabus'], label: 'Syllabus.pdf', kind: 'file', canvasAttachment: true },
    { address: 'https://canvas.example.edu/files/44/download?download_frd=1', downloadAddresses: ['https://canvas.example.edu/files/44?wrap=1'], label: 'Another file route', kind: 'file', canvasAttachment: true },
    { address: 'https://other.example/courses/1/files/45?wrap=1', label: 'Other site', kind: 'blocked' },
    { address: 'https://canvas.example.edu/files/43/download?download_frd=1', downloadAddress: 'https://canvas.example.edu/courses/1/files/43/download?download_frd=1', downloadAddresses: ['https://canvas.example.edu/courses/1/files/43?wrap=1'], label: 'Existing embed', kind: 'file', canvasAttachment: true },
    { address: 'https://canvas.example.edu/docs/handout.pdf', label: 'handout.pdf', kind: 'file', pdfOnly: 'declared' },
    { address: 'https://canvas.example.edu/docs/reference.pdf', label: 'reference.pdf', kind: 'file', pdfOnly: 'declared' },
  ]);
});

it('keeps the origin, course, file and verifier when resolving Canvas preview links', () => {
  const courseFile = fc.record({
    courseId: fc.integer({ min: 1, max: 999_999 }),
    fileId: fc.integer({ min: 1, max: 99_999_999 }),
    verifier: fc.stringMatching(/^[a-zA-Z0-9]{1,24}$/),
  });
  const seed = Number(process.env.FAST_CHECK_SEED ?? 20261214);
  console.log(`Canvas download property seed ${seed}`);
  fc.assert(fc.property(courseFile, ({ courseId, fileId, verifier }) => {
    const path = `/courses/${courseId}/files/${fileId}`;
    const [embed] = findEmbeds(canvasDoc(`<a href="${path}?wrap=1&amp;verifier=${verifier}">Reading.pdf</a>`), page);
    expect(embed.address).toBe(new URL(`/files/${fileId}/download?download_frd=1`, page).href);
    const download = new URL(embed.downloadAddress!);
    expect(download.origin).toBe(new URL(page).origin);
    expect(download.pathname).toBe(`${path}/download`);
    expect(download.searchParams.get('verifier')).toBe(verifier);
    expect(download.searchParams.has('wrap')).toBe(false);
    expect(download.searchParams.get('download_frd')).toBe('1');
  }), { seed });
});

it('does not merge files with different ids or on different sites', () => {
  const embeds = findEmbeds(doc(`
    <a href="/courses/1/files/42?wrap=1">A.pdf</a>
    <a href="/courses/2/files/42/download">B.pdf</a>
    <a href="https://other.example/courses/1/files/42/download">C.pdf</a>
  `), page);
  expect(embeds.map((e) => e.label)).toEqual(['A.pdf', 'B.pdf', 'C.pdf']);
});

it('skips hidden frames but keeps visible ones', () => {
  const embeds = findEmbeds(doc(`
    <iframe src="https://sso.example.com/post_message_forwarding?token=x" title="post_message_forwarding" style="display:none;"></iframe>
    <iframe src="/frames/a" hidden></iframe>
    <iframe src="/frames/b" style="visibility: hidden"></iframe>
    <iframe src="/frames/c" width="0" height="0"></iframe>
    <embed src="/frames/d.pdf" style="DISPLAY: NONE">
    <iframe src="/frames/visible" title="Reading" width="600"></iframe>
  `), page);
  expect(embeds).toEqual([{ address: 'https://canvas.example.edu/frames/visible', label: 'Reading', kind: 'file' }]);
});

// Step 8 arXiv finding (2026-12-12): a "View PDF" link to /pdf/N has no file
// extension. Such links are listed as PDF-only: they are saved only if the
// download really is a PDF. Synthetic markup only.
it('lists a same-site link that says PDF, or has a /pdf/ path, as a PDF-only file', () => {
  const embeds = findEmbeds(doc(`
    <a href="/pdf/1234.5678">View PDF</a>
    <a href="/papers/42/get">Download pdf</a>
    <a href="/archive/pdf/99">Paper 99</a>
    <a href="https://other.example/pdf/1">View PDF</a>
    <a href="/pdfs-and-more">Resources</a>
    <a href="/about">About PDF accessibility</a>
  `), page);
  expect(embeds).toEqual([
    { address: 'https://canvas.example.edu/pdf/1234.5678', label: 'View PDF', kind: 'file', pdfOnly: true },
    { address: 'https://canvas.example.edu/papers/42/get', label: 'Download pdf', kind: 'file', pdfOnly: true },
    { address: 'https://canvas.example.edu/archive/pdf/99', label: 'Paper 99', kind: 'file', pdfOnly: true },
    { address: 'https://canvas.example.edu/about', label: 'About PDF accessibility', kind: 'file', pdfOnly: true },
  ]);
});

it('a link already known to be a file is not marked PDF-only', () => {
  const embeds = findEmbeds(doc('<a href="/files/notes.docx">Notes (not a PDF)</a>'), page);
  expect(embeds).toEqual([{ address: 'https://canvas.example.edu/files/notes.docx', label: 'Notes (not a PDF)', kind: 'file' }]);
});

it('skips hidden links and hidden containers so they cannot supply download URLs', () => {
  const embeds = findEmbeds(canvasDoc(`
    <a href="/courses/1/files/42?wrap=1">Visible.pdf</a>
    <a hidden href="/courses/1/files/42/download?verifier=hidden">Download Visible.pdf</a>
    <div style="display: none"><a href="/courses/1/files/99/download">Hidden container.pdf</a></div>
    <div aria-hidden="true"><a href="/courses/1/files/100/download">Aria hidden.pdf</a></div>
  `), page);
  expect(embeds).toEqual([
    { address: 'https://canvas.example.edu/files/42/download?download_frd=1', downloadAddress: 'https://canvas.example.edu/courses/1/files/42/download?download_frd=1', downloadAddresses: ['https://canvas.example.edu/courses/1/files/42?wrap=1'], label: 'Visible.pdf', kind: 'file', canvasAttachment: true },
  ]);
});

it('keeps a Canvas file when the link has an extra query, and leaves a format export alone', () => {
  const embeds = findEmbeds(canvasDoc(`
    <a href="/courses/1/files/42/download?download_frd=1&amp;cb=99">Notes.docx</a>
    <a href="/courses/1/files/43/download?format=csv">Notes.csv</a>
  `), page);
  expect(embeds).toEqual([
    {
      address: 'https://canvas.example.edu/files/42/download?download_frd=1',
      downloadAddress: 'https://canvas.example.edu/courses/1/files/42/download?download_frd=1&cb=99',
      label: 'Notes.docx', kind: 'file', canvasAttachment: true,
    },
    { address: 'https://canvas.example.edu/courses/1/files/43/download?format=csv', label: 'Notes.csv', kind: 'file' },
  ]);
});

it('uses the visible file name when a hidden one sits beside the link', () => {
  const [embed] = findEmbeds(doc(`
    <div>
      <span hidden>Old.pdf</span>
      <a href="/files/42/download">Download</a>
      <span>Current.pdf</span>
    </div>
  `), 'https://course.example/week');
  expect(embed.label).toBe('Current.pdf');
});

it('groups one file on a remembered school Canvas address even without the header', async () => {
  const bag: Record<string, unknown> = {};
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: async (key: string) => ({ [key]: bag[key] }),
        set: async (items: Record<string, unknown>) => { Object.assign(bag, items); },
      },
    },
  });
  try {
    const origin = 'https://learn.example.edu';
    await rememberCanvasOrigin(origin);
    clearCanvasOriginMemory();
    await loadCanvasOrigins();
    const embeds = findEmbeds(doc(`
      <a href="/courses/1/files/42/download">Notes.docx</a>
      <a href="/files/42/preview">Notes.docx</a>
    `), `${origin}/courses/1/pages/week`);
    expect(embeds).toHaveLength(1);
    expect(embeds[0].address).toBe(`${origin}/files/42/download?download_frd=1`);
  } finally {
    clearCanvasOriginMemory();
    vi.unstubAllGlobals();
  }
});

it('keeps two exports of one Canvas file as two rows', () => {
  const embeds = findEmbeds(doc(`
    <header class="ic-app-header"></header>
    <a href="/files/43/download?format=csv">Grades.csv</a>
    <a href="/files/43/download?format=xlsx">Grades.xlsx</a>
  `), 'https://canvas.example.edu/courses/1/assignments/2');
  expect(embeds.map((embed) => embed.address)).toEqual([
    'https://canvas.example.edu/files/43/download?format=csv',
    'https://canvas.example.edu/files/43/download?format=xlsx',
  ]);
});

it('leaves course-file URLs alone on a generic site', () => {
  const [embed] = findEmbeds(doc('<a href="/courses/1/files/42?wrap=1">PDF</a>'), 'https://course.example.edu/');
  expect(embed).toEqual({ address: 'https://course.example.edu/courses/1/files/42?wrap=1', label: 'PDF', kind: 'file' });
});

it.each([true, false])('keeps the wrapped download regardless of preview order (%s)', wrappedFirst => {
  const links = [
    '<a href="/courses/1/files/42">Notes</a>',
    '<a href="/courses/1/files/42?wrap=1&amp;verifier=visible">Notes</a>',
  ];
  if (wrappedFirst) links.reverse();
  const embeds = findEmbeds(canvasDoc(links.join('') +
    '<embed src="/courses/1/files/42/download?download_frd=1" hidden>'), page);
  expect(embeds).toEqual([{
    address: 'https://canvas.example.edu/files/42/download?download_frd=1',
    downloadAddress: 'https://canvas.example.edu/courses/1/files/42/download?verifier=visible&download_frd=1',
    downloadAddresses: [
      'https://canvas.example.edu/courses/1/files/42/download?download_frd=1',
      'https://canvas.example.edu/courses/1/files/42?wrap=1&verifier=visible',
      'https://canvas.example.edu/courses/1/files/42',
    ],
    label: 'Notes', kind: 'file', canvasAttachment: true,
  }]);
});

it('resolves a Canvas file page viewer without using its session URL', () => {
  const page = 'https://canvas.example.edu/courses/1/files/42';
  const embeds = findEmbeds(canvasDoc(
    '<iframe src="/api/v1/canvadoc_session?blob=viewer-session" title="Syllabus"></iframe>'
  ), page);
  expect(embeds).toEqual([{
    address: 'https://canvas.example.edu/files/42/download?download_frd=1',
    downloadAddress: page + '/download?download_frd=1', label: 'Syllabus', kind: 'file', canvasAttachment: true,
  }]);
});

it('offers one download for a Canvas overlay preview and the global link to that file', () => {
  const embeds = findEmbeds(canvasDoc(`
    <a href="/files/42/download?download_frd=1">Download syllabus.pdf</a>
    <iframe src="/courses/1/files/42/file_preview?annotate=0&amp;location=syllabus" title="File Preview"></iframe>
    <iframe src="/courses/1/files/43/file_preview?annotate=0" title="Other PDF"></iframe>
  `), page);
  expect(embeds).toEqual([
    {
      address: 'https://canvas.example.edu/files/42/download?download_frd=1',
      downloadAddresses: [
        'https://canvas.example.edu/courses/1/files/42/download?location=syllabus&download_frd=1',
        'https://canvas.example.edu/courses/1/files/42/file_preview?annotate=0&location=syllabus',
      ],
      label: 'syllabus.pdf', kind: 'file', canvasAttachment: true,
    },
    {
      address: 'https://canvas.example.edu/files/43/download?download_frd=1',
      downloadAddress: 'https://canvas.example.edu/courses/1/files/43/download?download_frd=1',
      downloadAddresses: [
        'https://canvas.example.edu/courses/1/files/43/file_preview?annotate=0',
      ],
      label: 'Other PDF', kind: 'file', canvasAttachment: true,
    },
  ]);
});

it('names each row from its own row, never a neighbour', () => {
  const embeds = findEmbeds(doc(`
    <div class="ig-row"><a href="/files/42/download">Download</a></div>
    <div class="ig-row"><span class="ig-name">Notes.docx</span><a href="/files/43/download">Download</a></div>
  `), 'https://course.example/week');
  expect(embeds.map((embed) => embed.label)).toEqual(['Download', 'Notes.docx']);
});

it('does not borrow a name from a page with no rows', () => {
  const embeds = findEmbeds(doc(`
    <div>
      <div><span>Rubric.docx</span></div>
      <div><a href="/files/42/download">Download</a></div>
    </div>
  `), 'https://course.example/week');
  expect(embeds.map((embed) => embed.label)).toEqual(['Download']);
});

it.each([false, true])('keeps the real file name whichever link states it (preview first: %s)', (previewFirst) => {
  const links = ['<a href="/courses/1/files/42?wrap=1">Preview</a>', '<a href="/files/42/download?download_frd=1">Syllabus.pdf</a>'];
  if (previewFirst) links.reverse();
  const embeds = findEmbeds(canvasDoc(links.join('')), page);
  expect(embeds).toHaveLength(1);
  expect(embeds[0].label).toBe('Syllabus.pdf');
});

it.each([false, true])('keeps a real name that has no extension (preview first: %s)', (previewFirst) => {
  const links = ['<a href="/courses/1/files/42?wrap=1">main</a>', '<a href="/files/42/download?download_frd=1">Download</a>'];
  if (previewFirst) links.reverse();
  const embeds = findEmbeds(canvasDoc(links.join('')), page);
  expect(embeds).toHaveLength(1);
  expect(embeds[0].label).toBe('main');
});

it.each([false, true])('prefers a real file name over a bare URL segment (unnamed link first: %s)', (previewFirst) => {
  const links = ['<a href="/courses/1/files/42?wrap=1"></a>', '<a href="/files/42/download?download_frd=1">Syllabus.pdf</a>'];
  if (previewFirst) links.reverse();
  const embeds = findEmbeds(canvasDoc(links.join('')), page);
  expect(embeds).toHaveLength(1);
  expect(embeds[0].label).toBe('Syllabus.pdf');
});

it('does not take a file name from an unrelated site header', () => {
  // A site-wide header can hold a file name that belongs to something else.
  // Only a file-preview header is the link's own row.
  const embeds = findEmbeds(doc(`
    <header class="ic-app-header">
      <h1>Course home.pdf</h1>
      <div><a href="/files/42/download?download_frd=1">Download</a></div>
    </header>
  `), 'https://course.example/week');
  expect(embeds.map((embed) => embed.label)).toEqual(['Download']);
});

it('takes the name from a preview link when the download control says only "Download"', () => {
  const embeds = findEmbeds(canvasDoc(`
    <a href="/files/42/download?download_frd=1">Download</a>
    <a href="/courses/1/files/42?wrap=1">Syllabus.pdf</a>
  `), page);
  expect(embeds).toHaveLength(1);
  expect(embeds[0].label).toBe('Syllabus.pdf');
});
