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
