# Course Copilot capture extension

Saves the page you are viewing, and the files on it that you pick, to the local Course Copilot library. Nothing is saved until you click Save. The extension never reads cookies or sends library requests with credentials, and it removes login and session parameters from saved addresses. See "Known limits" for tokens that some sites write into their own pages.

## Build and load

1. Start the library: `npm start` (it listens on `http://127.0.0.1:4310`).
2. Build the extension: `npm run build:extension`. The output is `dist/extension/`, which is gitignored.
3. In Chrome, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and pick `dist/extension/` in your copy of the repository.

After every rebuild, click the reload button on the extension's card in `chrome://extensions`, then reload the tab you want to save. A tab that was open before the reload can still be running the old page script.

## Use

Open the popup on a page (including an open PDF tab in Chrome). If the page is already in the library, the popup says when you saved it and where. Choose a course, or "Inbox (choose a course later)" to send the save to the library inbox. **This page** is ticked by default; untick it to save only the files you pick without reading or sending the page (if no file is also ticked, Save is disabled and says "Nothing to save"). Tick any files you want saved; all start unticked. Click Save. Each item gets its own row: saved (using the file's actual name, not a bare "Download" button label), saved a new copy, already saved with nothing changed, nothing stored, not saved with the reason, or failed after two tries (non-retryable 4xx errors such as HTTP 413 fail immediately without retrying). On direct PDF tabs (`application/pdf`), the extension fetches and uploads the PDF bytes directly rather than Chrome's empty viewer wrapper.

For a local PDF opened in Chrome, open the extension's **Details** under `chrome://extensions` and turn on **Allow access to file URLs** if it is off. Chromium normally enables it when an extension is loaded unpacked. Open the PDF in a normal Chrome tab, then choose a course and click **Save**. Course Copilot imports the PDF as a local file and keeps its filename without recording the full path. If file access is unavailable, use **Import files** in the library.

For Canvas Word (`.docx`), PowerPoint (`.pptx`), and Excel (`.xlsx`) files, the library keeps the original file in its original format and shows a text reading copy for search, Ask, and the document page. Download returns the original file untouched. Legacy `.doc` and `.xls` files can still be saved and downloaded but are not read. Reading copies are text only: layout, images, slide design, speaker notes, and spreadsheet formatting are not shown, and date cells may show Excel's stored serial number.

Which links are listed as files:

- Links ending in a document extension (`.pdf`, `.docx`, `.pptx`, `.xlsx`, `.txt`, `.csv`, `.md`, `.rtf`, OpenDocument) and LMS file routes such as Canvas's `/files/N`.
- On Canvas, a course file's preview and download link share one saved address. The extension prefers a visible download link and can use Canvas's download route for a preview or a supported course-file embed.
- A same-site link with no extension whose text says "PDF" or whose path has a `/pdf/` part (for example "View PDF" on arXiv). It is saved only if the download really is a PDF; otherwise the row says "Not saved: Couldn't download the file."
- Visible frames and embeds. Hidden frames (such as Canvas's message frame) are not listed, nor are frames with no size on the page, under `aria-hidden`, or blank. A name never decides this. Canvas's document viewer frame is not listed when the page's own file is already listed by its download link. Images are not listed. Audio and video are listed as not supported.
- A file on another site is listed as a blocked embed and is not downloaded.

Reasons shown for a file that was not saved: "File not found." (404), "Sign in to the site, then save again." (401 or a sign-in page), "Access denied." (403), "Couldn't download the file (HTTP n)." (other errors), "Couldn't download the file." (no response, or an HTML page where a file was expected), blocked embed, empty file, cancelled capture, and not selected.

## Checked on real sites (2026-12-12, with 2026-12-14 follow-up trial)

| Site | Address saved without login or session parameters | File saved | Page HTML free of the site's own tokens |
| ---- | ---- | ---- | ---- |
| Canvas | Yes | Yes (PDF through the download link) | No: see Known limits |
| Gradescope (opened in its own tab) | Yes | Yes (graded copy PDF) | No: see Known limits |
| Ed Discussion | Yes | No attached file was available to test | Yes |
| A public page (arXiv) | Yes | Yes ("View PDF") | Yes |

On 2026-12-14 (PR #55), re-extraction against saved HTML originals confirmed `<main>` boilerplate pruning stripped navigation/sidebars on Canvas, Gradescope, and Ed Discussion while plain pages without `<main>` (`cs.cornell.edu`) fell back to full body unchanged (`aidlc-docs/construction/build-and-test/real-site-capture-trial.md`).

On 2026-12-15, live acceptance on the PR #60 handoff build (`f89f1c9`) confirmed Gradescope grades and PDFs; Canvas grades, Word documents, Excel spreadsheets, and PDFs; and EdStem PDFs and announcements. Direct open-online and local PDF capture are covered by the smoke test below.

## PDF capture smoke test

The test starts its own library on a temporary port, opens the extension through Chromium’s toolbar action, then removes the test library and browser profile. It checks the PDF’s exact bytes, course filing, searchable text, and the behavior when Chrome file access is disabled. The LMS pages and file-host redirect use local fixtures.

```sh
npx playwright install chromium
npm run build:extension
npm run smoke:pdf-capture
```

## Known limits

- **Tokens and chrome inside some sites' pages.** Canvas and Gradescope write short-lived values into their own page HTML (credential query parameters, inline scripts, and JWTs) alongside navigation/sidebar chrome. Before a page's HTML leaves the browser (`src/extension/clean-html.ts` and `src/extension/scrub.ts`), `cleanCapturedHtml` keeps visible `<main>` content when present, strips navigation, hidden dialogs/styles, `<noscript>`, and icon-only buttons, and runs `scrubTree` to remove credential parameters from address attributes, empty inline scripts, and strip JWTs in attributes while keeping page text, links, and layout. A saved page is therefore the page after this targeted cleanup, not its exact bytes; arbitrary page text is not scanned for secrets.
- **Gradescope inside Canvas.** When Canvas shows Gradescope (or another tool) in a frame, the extension sees only the Canvas page. Open the tool in its own tab to save it.
- **Files the site serves from another domain** are blocked embeds and are not saved (eligible same-origin downloads can still follow a redirect to a file host).
- **Request size limit.** The library enforces a 16,000,000-byte JSON/base64 request-body limit. Because the file is base64-encoded in a JSON envelope, both the extension and the library cap a saved file at 11,000,000 bytes; the popup refuses a larger file before downloading it with "Too large to save (over 11 MB)." A direct request over 16,000,000 bytes returns HTTP 413 immediately without retrying.

## How it is split

- The content script (`capture.js`) runs in the page only after you open the popup. It reads the page and fetches the files you ticked from the same site, with your own LMS session. It never contacts the library.
- The background worker (`background.js`) receives the bytes and is the only part that sends saves to `127.0.0.1:4310`. The library sends no CORS headers, so the page itself could not reach it.
