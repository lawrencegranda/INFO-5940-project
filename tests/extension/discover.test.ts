import { expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { findEmbeds } from '../../src/extension/discover.ts';

const page = 'https://canvas.example.edu/courses/1/pages/week-3?session_id=abc';
const doc = (body: string) => parseHTML(`<!doctype html><html><body>${body}</body></html>`).document as unknown as Document;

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
