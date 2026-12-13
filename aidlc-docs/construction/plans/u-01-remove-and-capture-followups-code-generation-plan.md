# U-01 Remove, Saved-Before and Capture Follow-ups — Code Generation Plan

**Stage:** Construction / Code Generation, Part 1 (follow-up to PR #38)
**Unit:** U-01 Local Course Copilot
**Owner:** Iris (`irisli0926`). The changes to the library (Lawrence's `store.ts` and `server.ts`) and to capture (Safi's `discover.ts`, `capture.ts`, `transfer.ts`, `save-flow.ts`) are made by Iris and reviewed by their owners afterwards, as Iris decided on 2026-12-13 ("我们能做就自己做了").
**Branch:** a new branch stacked on PR #38 (`lawrence/ask-course-picker`), so PR #38 stays UI-only and each owner can review their part.
**Status:** Approved by Iris on 2026-12-13 ("批准批准"), including step 6 (tokens removed from saved pages). Code generation runs in a new session on a branch stacked on PR #38.

## What Iris found (2026-12-13, real Chrome, real Canvas)

1. **Nothing can be removed.** A wrong save or a wrong import stays in the inbox and in search for good. The library has no remove route, and the requirements never asked for one.
2. **A "PDF" that was not a PDF.** On a Canvas file page Iris ticked "9_22 On-Campus Teams Presentation Feedback.pdf" (tagged PDF). It saved Canvas's 40 KB preview page (HTML), not the PDF. The tag came from the link text; the address was the preview route `/files/16272113`. The real PDF is the "Download …" link (`/files/16272113/download`). The type tag is from PR #38's popup.
3. **Saving twice is silent.** Iris clicked Save twice on the same page. The page itself was stored once (same bytes), the ticked file twice (two copies, because Canvas's preview HTML changes between loads). Both clicks just said "Saved". The library answers `stored: true` in both cases, so the popup cannot tell a first save from a repeat.
4. **Login tokens are inside saved pages.** The saved Canvas HTML contains a `canvadoc_session?blob=<JWT>` address (the JWT carries the user id) and a `post_message_forwarding?…&token=<JWT>` address, plus more `eyJ…` tokens in inline scripts. The text reader then copies the frame addresses into its note, so the library stores them twice, and Step 12b's "Show which" displays them. The capture rules say the extension never sends tokens (infrastructure design, business rule 1), and capture Step 8 requires checking saved records for tokens. Through the read-only MCP, saved text can reach an outside assistant.
5. **Machinery shown as files.** Hidden frames (`post_message_forwarding`, `about:blank`) and the PDF viewer frame (`canvadoc_session`) are listed. Iris asked how hiding can be safe for, say, a coding class whose files do not look like files. Answer: never decide from the name. Hide only what the student cannot see on the page.

## Steps

- [x] **1. Remove from library (library, Lawrence reviews).** `POST /documents/:documentId/remove` in `server.ts`, and `removeDocument` in `store.ts`. In one transaction it deletes the document and everything that belongs to it only: places, versions, text reads and passages, the document's word-index rows, course facts, summaries, jobs and notices. An original file on disk is deleted only when no remaining version uses the same bytes. The answer is 200 with `{ removed: true }`, or 404 when the document does not exist. No other document, course or index entry changes. Example tests: after removal the document is gone from the inbox, its course's file list, `/hits` word search and `/passages`; another document with the same bytes in another place keeps its original; removing twice gives 404; a course with no files left still lists. Property test (PBT-03): removing any subset of saved documents leaves exactly the others readable.
- [x] **2. Remove buttons (screens).** A "Remove from library" button in the Inbox details and in the file page's Details panel, styled as a quiet destructive action. Pressing it opens an inline confirmation in place: "Remove "<name>" and its <n> saved copies? This can't be undone." with "Remove" and "Keep". Escape or "Keep" cancels, and focus returns to the button. After removal the screen goes back to the inbox or the course, says "Removed "<name>"", and Import's "Imported before" no longer lists it. Example tests: confirm, cancel, library off (nothing removed, the reason shown), and a file being read (allowed; its job stops being shown).
- [x] **3. Saved before (library, capture, popup).**
  - (a) `SaveResult` gains an additive field, `copy: "new" | "new-copy" | "same-copy"`: first time at this place, a new copy of a place already saved, or the same bytes again. Older clients ignore it.
  - (b) A read-only route, `GET /places?address=<cleaned address>`, answers `{ documentId, courseId, lastConfirmed, copies }` or 404. It needs no new extension permission.
  - (c) The popup asks it when it opens and, if the page was saved before, says "You saved this page on Dec 13 (in INFO 5940)" under the title.
  - (d) `transfer.ts` and `save-flow.ts` pass `copy` through. Rows read "Saved", "Saved a new copy" or "Already saved, nothing changed", and the status line says so when nothing changed.

  Example tests for each value and for the lookup.
- [x] **4. Visible-only discovery and Canvas files (capture, Safi reviews).**
  - In `discover.ts`, run in the page, skip a frame, embed or object that the student cannot see: `checkVisibility()` false, zero width or height, `aria-hidden="true"`, or `about:blank`. Also skip Canvas's document viewer frame when the same file is listed as a download.
  - Links keep today's rule (a file extension or a file route). Names are never used to hide anything.
  - Treat `/files/<id>`, `/files/<id>/download` and the current page's `/files/<id>` as one Canvas file. Prefer the download address, and drop a leading "Download " from its label.

  Example tests with linkedom: a hidden frame and a 0×0 frame are skipped; a visible frame with a name that does not look like a file is kept; Canvas's three addresses for one file become one download row; a link named `main` with a file route stays.
- [x] **5. File type only when the address is the file (popup).** The tag comes from the address's extension. The link text's extension is used only when the address is a download route (`/download`). Otherwise the tag is "File". This fixes finding 2's "PDF" on a preview page. Example tests.
- [x] **6. No tokens in saved pages (capture, Safi reviews; needs Iris's decision).** Before the page is sent, `capture.ts` rewrites the copied HTML: every `src`, `href`, `data` and `action` address goes through `cleanUrl`, with `blob` added to its private parameters; inline `<script>` bodies are emptied. The library never runs saved scripts, but they can hold tokens. The visible text, links and layout are kept. This changes the "original" from exact bytes to the page with its secrets removed; the capture details should say so. Step 12b's "Show which" also shows addresses without their query. Example and property tests: no known token parameter, and no `eyJ…` JWT, survives in the sent HTML; the page's text is unchanged.
- [x] **7. Clean up Iris's test saves.** Use step 2 to remove the two wrong Canvas saves in the scratch library (the preview page saved as "PDF", with two copies) and check the inbox afterwards. *(Done 2026-12-13 with the Remove button: the ticked "PDF", `/courses/87794/files/16272113`, both copies and both originals. The "This page" save of the same Canvas page, `…/files/16272113?module_item_id=3961447`, one copy saved before tokens were removed, is kept until Iris decides.)*
- [ ] **8. Checks and records.** *(2026-12-13: typecheck, 801 tests (1 file skipped, 2 todo), `build:ui` and `build:extension` pass; real library checked at 1440 px light and 375 px dark; records updated. Waiting for: Iris's Chrome check, then push and PR with her approval, then the review requests.)* `npm run typecheck`, `npm test`, `npm run build:ui`, `npm run build:extension`; the real library at 1440 px light and 375 px dark; the unpacked extension on an ordinary page and on Canvas by Iris (save, save again, remove). Update `business-rules.md` (removal; saved-before; tokens), `frontend-components.md`, the capture and library plans, `code-summary.md` and `audit.md`. Commit locally; push and open the PR only with Iris's approval; then ask Lawrence (library) and Safi (capture) to review.

## Not in this plan

Removing a single saved copy while keeping the document; undo after removal; removing from the MCP (it stays read-only); real page titles; the UTC saved day.

## Extension compliance at planning

INFO5940-01: request and decisions logged in `audit.md`; `aidlc-state.md` left to Lawrence. INFO5940-04/05: local only, code at the repository root, no secrets. Security baseline: step 6 removes credentials from stored data. PBT partial mode: removal invariant (step 1) and token-free invariant (step 6), with the seed logged.
