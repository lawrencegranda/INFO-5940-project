# Real-Site Capture & Extraction Trial (Canvas, Gradescope, EdStem, Open PDFs)

**Date:** 2026-12-14
**Branch:** `fix/pdf-and-main-content-extraction` (off `main` at `b9fbe6a`)

## 1. Initial Real-Site Trial Findings (Before Fix)

Testing the Chrome extension and local library against live Canvas, Gradescope, EdStem, and static course pages surfaced two generic extraction/capture gaps:

| Page Type | Observed Behavior Before Fix | Root Cause |
|---|---|---|
| **Open PDF tabs** (Gradescope S3 presigned PDF, Ed `edusercontent.com` file URL without `.pdf` suffix) | Saved as `failed`: `The page has no visible text.` (`0` chars) | Chrome renders direct PDF tabs inside an empty `<embed type="application/pdf">` viewer HTML shell; `capture.ts` uploaded that HTML wrapper instead of fetching the PDF bytes. |
| **EdStem discussions** (`edstem.org/.../discussion/...`) | `4,146` / `3,644` chars (`8` / `7` passages); included top bar and 30 unrelated sidebar threads | `readHtml` walked the entire `<html>` tree instead of `<main>`. |
| **Canvas pages** (course homepage, assignments, discussions) | `12,722` / `8,157` / `1,017` chars; included global Canvas nav, course nav, right sidebar, and footer | `readHtml` walked outside `<div id="content" role="main">` and did not check inline `display:none` / `visibility:hidden` styles. |
| **Gradescope course homepage** (`gradescope.com/courses/...`) | `2,650` chars (`5` passages); included 12 instructors, account links, and concatenated dates (`Nov 23 at 6:00PMDec 15 at 2:30PM`) | `readHtml` walked outside `<main id="main-content">` and concatenated adjacent `<time>` elements inside `<td>`. |
| **Static course pages** (`cs.cornell.edu/courses/...`) | Clean (`5,826` / `11,624` chars) | Plain HTML without `<main>` landmark. |

## 2. Generic Fixes Implemented (No Domain/University Hardcoding)

1. **Direct PDF tab capture (`src/extension/capture.ts`, `src/extension/save-flow.ts`, `src/extension/embed-fetch.ts`):**
   - When `document.contentType === 'application/pdf'`, `capture.ts` flags `isPdf: true` and `saveSelection` fetches `page.address` via `readEmbed(..., { pdfOnly: true })` so raw PDF bytes are uploaded instead of Chrome's empty viewer HTML. `embed-fetch.ts` accepts `application/pdf`, `text/pdf`, and `application/x-pdf` with `%PDF` magic bytes.
2. **Main-content & boilerplate pruning (`src/library/extraction/html.ts`):**
   - Prefer visible `<main>` or `[role="main"]` (with no hidden or skipped `<nav>` ancestor) when present and non-empty, falling back to `documentElement` when absent or empty, while preserving page-wide embedded-file `omissions`.
   - Skip `<nav>`, `[role="navigation"]`, and inline `style` `display:none` / `visibility:hidden` (evaluated in declaration order so `display:none;display:block` stays visible).
   - Add a space separator after `<time>` only when followed by an element or non-punctuation text so adjacent release/due timestamps in tables remain separated without breaking punctuation like `Due Friday.`.

## 3. Verification Results

- **Typecheck & full unit/property suite:** `npm run typecheck` exited `0`; `npm test` passed **78/78** files, **837/837** tests (`11.88s`), including 5 new regression tests in `tests/extension/save-flow.test.ts`, `tests/extension/embed-fetch.test.ts`, and `tests/library/extraction/readers.example.test.ts`.
- **Builds:** `npm run build:ui` and `npm run build:extension` both exited `0`.
- **Re-extraction check on saved HTML originals (`data/originals/`):**

| Saved URL | Before (`chars` / `passages`) | After (`chars` / `passages` / `omissions`) | Notes |
|---|---|---|---|
| `https://canvas.cornell.edu/courses/88360/discussion_topics/1108466` | `1,017` / `2` | `501` / `1` / `1` | Nav/footer stripped; page-wide omissions preserved |
| `https://canvas.cornell.edu/courses/90028` | `12,722` / `23` | `12,184` / `22` / `3` | Global/course nav stripped |
| `https://canvas.cornell.edu/courses/90028/assignments` | `8,157` / `15` | `7,624` / `14` / `1` | Global/course nav stripped |
| `https://edstem.org/us/courses/104665/discussion/8225702` | `4,146` / `8` | `1,046` / `2` / `0` | 30-thread sidebar removed |
| `https://edstem.org/us/courses/104665/discussion/8565314` | `3,644` / `7` | `544` / `1` / `0` | 30-thread sidebar removed |
| `https://www.gradescope.com/courses/1379311` | `2,650` / `5` | `1,306` / `3` / `2` | Instructor/account chrome removed; `<time>` separated |
| `https://www.cs.cornell.edu/courses/cs6850/2026fa/` | `5,826` / `12` | `5,826` / `12` / `0` | Unchanged (fallback to full body) |
| `https://www.cs.cornell.edu/courses/cs6850/2026fa/coursework.html` | `11,624` / `26` | `11,624` / `26` / `0` | Unchanged (fallback to full body) |

## 4. Remaining Live Chrome Check

- Reload `dist/extension/` in `chrome://extensions` and re-save an open PDF tab (e.g., Gradescope S3 PDF or `edusercontent.com` file URL) to confirm live end-to-end PDF extraction in Chrome.

## 5. Full-Team Manual Coursework Check (2026-12-14)

- **Who:** all five team members, each on their own machine and their own courses.
- **What they ran:** the full product from [`README.md`](../../../README.md), meaning the local library, the React workspace UI, and the Chrome capture extension.
- **Where they tried it:** real coursework on **Canvas** (course pages, announcements, PDFs), **Ed Discussion** (posts and attached files), **Gradescope** (courses and PDFs opened in their own tab), and general course websites outside a learning-management system.
- **Flows checked per site:** capture and save, Inbox filing suggestions, Courses, Deadlines (**Coming up** and **Past**), Conflicts, Ask with Ollama running and with Ollama off, and the read-only MCP server via `npm run mcp`.
- **Outcome:** the flow worked end to end on real material; findings that were reproducible became the generic extraction fixes in Sections 2 and 3 above. The one open item is the live Chrome PDF re-save in Section 4.
