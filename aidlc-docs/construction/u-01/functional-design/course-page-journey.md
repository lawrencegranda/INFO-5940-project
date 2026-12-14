# Course Pages: Student Journey, Layout, and Rules

**Status:** Approved by Iris on 2026-12-10 (audit entries "Tokens and Shared Frame Approved" and the mockup reviews before it). It replaces the file-browser design built first in Step 7 (commit `90f7a98`, local and not pushed), which Iris judged not useful to a student. The design was settled through five clickable mockups; the approved one is mockup 5.1. Nothing in this note is built yet. Building waits for Iris's "build it".

**Library side:** no backend change. The page uses routes that already exist: `GET /courses`, `GET /courses/:courseId/documents` (added in `90f7a98`, approved by Lawrence on issue 14), `GET /courses/:courseId/conflicts` (Chloe's, on `construction/01-functional-design`), the document, history, original, and search reads, and job retry.

## What the course pages are for

The same assignment or exam is described in several places: the syllabus, the Canvas assignments page, an Ed post, an email page, an instructor's own site. Students get confused when these disagree. The library keeps a copy of everything the student saved and pulls the dates out of it, so it can show what is due and where the saved files disagree.

The unit the student cares about is the assignment or exam, not the file. Files are the evidence. The student reaches a file from a date, to check the exact words.

This follows the persona in `aidlc-docs/inception/user-stories/personas.md` (Maya is a synthetic persona, not research) and US-12, US-15, US-16, US-17, US-18, US-19, and US-26. Safi's prototype (`safi/prototype-improvements`, 2026-11-22) had the same idea in its Deadlines section.

## Journeys

| When the student opens the library | What she needs first | Where she ends |
| --- | --- | --- |
| Planning the week | Everything due or happening this week, across all courses | Her own planner |
| She will be away next week | The same for next week | The same list for that week |
| She heard a date moved | The items whose saved files disagree, with each date and its files side by side | The saved copy or the original site |
| A deadline is close | What is due, and where it is written | The original site, to submit there |
| Studying, looking for a topic | A search over names and text in one course | The file that matches |
| Checking an answer | The saved copy, where it came from, and its other saved copies | Back where she came from |

## Pages

1. **Courses** (`#/courses`): "Coming up" across every course, with each item's course named. Items whose files give different dates are listed above it. The side panel lists the student's courses.
2. **One course** (`#/courses/:courseId`): the same "Coming up" for this course only, its items with different dates above it, and a side panel with the four newest files, a link to all files, and the search.
3. **Check page** (`#/courses/:courseId/items/:item`): one assignment or exam. A verdict first ("Due Friday, December 18" with how many files agree, or "Your files give 2 different dates"), then every saved file that gives a date for it, grouped by the date it gives, with its quote and two links: "Open your saved copy" and "Open on Canvas" (or the site it came from). Dates that differ are columns side by side, split by one line.
4. **Files** (`#/courses/:courseId/files`): every file in the course, newest first, with the word search over names and read text.
5. **Saved file** (`#/courses/:courseId/documents/:documentId`): the saved copy, where it came from, "Open on <site>", Download, and a side panel with the dates found in this file (each opens its check page) and the saved copies. The original viewer keeps screen rule 8 (PDF in a frame, HTML in a sandbox with scripts off, text as text, anything else as a download with the reason). Notices keep screen rule 9.

## Frame and design tokens

Every screen of the library page shares one frame: a dark navigation panel, a light main area, and on some pages a tinted side panel. Import and Inbox move into the same frame; their content does not change.

Approved new tokens, added to the top of `src/ui/styles.css` with light and dark values:

| Token | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--nav` | `#1c2230` | `#0a0c10` | The navigation panel |
| `--nav-line` | `#2c3444` | `#1d2129` | Lines in the navigation panel |
| `--on-nav` | `#eef0f4` | `#e8eaed` | Main text on the navigation panel |
| `--on-nav-muted` | `#a8b0be` | `#9ba3af` | Secondary text on the navigation panel |
| `--nav-active` | `#2c3548` | `#1b2030` | The current screen or course in the panel |
| `--panel` | `#eef1f5` | `#12151b` | The side panel, quote blocks, the saved copy |
| `--panel-line` | `#dde2e9` | `#232832` | The side panel's edge |
| `--course-1` to `--course-6` | six colours | six lighter colours | One colour per course |
| `--space-7` | `48px` | `48px` | Space between sections |
| `--ease-in-out` | `cubic-bezier(0.77, 0, 0.175, 1)` | same | On-screen movement (the tab underline) |

The existing rules stay: type scale 14/16/18/24, weights 400 and 600, one 10px radius, 44px controls. Text colours are `--text` and `--muted` in the main area, and `--on-nav` and `--on-nav-muted` in the navigation panel, which play the same two roles. `--accent` is only for what can be clicked; `--problem` only for the small problem icon. Muted text contrast was measured at 5.28:1 or more on every surface, in both themes.

## Rules

Screen rules 14 to 22 in `frontend-components.md` hold these rules in full. In short:

- **Frame and theme (14, 15):** the shared frame; Auto, Light, and Dark, remembered and applied before the page draws; on a phone the switch sits behind a "Theme" button.
- **Course colours (16):** one of six per course, repeated after six, always next to the course name, never on text, never the only sign.
- **Coming up (17):** deadlines, exam dates, and exam places from the conflicts route, by day, under This week, Next week, Later, and Past (newest first). Each row: the item, "Due" or a bold "Exam" with its place, and where it is written. Empty future tabs say so and link the next item; an empty Past tab says nothing is due in the past. The page invents no date.
- **Dates that differ (18):** listed first, soonest first, three at a time; the check page shows every date with its files and never picks one.
- **Item names (19):** from the library's subject keys, with hyphens turned into spaces, known compounds kept, and common short forms spelled out.
- **Collapsing (20):** anything that expands can collapse with the same control.
- **Motion (21):** pages appear at once; only the tab underline slides and pressed controls scale slightly; reduced motion turns both off.
- **Files and the saved file page (22).**

## What this version does not do

- It cannot know about a change on a page or email the student never saved. The note under "Coming up" says the dates come from saved files.
- It finds three kinds of fact only: deadlines, exam dates, and exam places. Other details need search now and Ask later (Step 10).
- Every fact's publisher is recorded as `unknown`, so the page never says "your instructor moved it". It says the files differ and shows each one.
- When one file is saved again with a new date, only the current version's date is shown. Showing that change would need a library change.
- Dates have no time of day.
- It cannot submit work. "Open on <site>" takes the student to the page she saved, which for a Canvas assignment is where she submits.
- Course colours, item types, and tags: colour means course only. Item type is shown by icon shape and a word. Tags belong to files, not to dates, so dated items have no tags.

## Not yet tested with students

The design is checked against the design rules, but not with students. Before or soon after building, three classmates, five minutes each, should try: "When is Assignment 4 really due?", "What do you have due next week?", and "Which room is the final exam in, and where does it say so?"
