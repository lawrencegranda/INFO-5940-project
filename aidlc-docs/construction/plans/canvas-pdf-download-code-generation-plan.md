# Canvas attachment download fix

This is a U-01 / M-01 correction to the existing page and selected-attachment behavior (FR-02 through FR-04, US-01 and US-03). The library's existing save API still receives each original and its independent outcome. [Approved capture plan](u-01-remove-and-capture-followups-code-generation-plan.md) · [Issue #54 report](https://github.com/lawrencegranda/INFO-5940-project/issues/54#issuecomment-7714466449)

## Checklist

- [x] Check the workspace and upstream. Use the separate checkout from `main` at `9b83714`. The app and existing AI-DLC records are present. The update since the test revision changes documentation only.
- [x] Reproduce the URL-selection failure with redacted shapes from the course home and assignment pages. Both select the file preview route with `wrap=1`. With a modeled HTML response the extension reports the same error as in the real-site test.
- [x] After approval, add regressions for the two observed link shapes in `tests/extension/discover.test.ts` and assert PDF bytes reach the save handoff in `tests/extension/save-flow.test.ts` or an equivalent extension integration test. Verify opened PDF tabs and visible PDF embeds separately against the original bytes. Cover explicit download precedence, visible same-origin Canvas links and rejection of invalid file payloads. Cover the origin and file-identity invariant with the existing seeded fast-check runner if the patch adds a URL transformation.
- [x] Correct attachment URL selection in `src/extension/discover.ts` and adjust `src/extension/embed-fetch.ts` only if the existing byte validation needs a targeted correction. Prefer a visible matching Canvas download link. When Canvas provides only a same-origin wrapper link of the observed shape, use its documented download route for the same file. Retain the existing browser permission checks, local credential scrubbing and independent page and file results. [Canvas routes](https://github.com/instructure/canvas-lms/blob/master/config/routes.rb#L2334) · [Canvas file response behavior](https://github.com/instructure/canvas-lms/blob/master/app/controllers/files_controller.rb#L3705)
- [x] Run the extension regressions, full test suite, typecheck and builds. Observed the six expected failures before the fix, then 879 tests passed across 79 files. The unpacked extension was built successfully.
- [x] Check the unpacked capture flow in Chromium with synthetic HTTP pages and a temporary library. Both Canvas-style links followed a redirect to a separate file origin. The two attachments, one embedded PDF and one standalone PDF all saved their exact original bytes.
- [x] Record the live download result. Iris reported that PDF downloads worked during her browser checks.
- [ ] Confirm the exact syllabus and Assignment 2 cases if their individual results are needed for #54. Iris did not name the files in her retest.

## Extension applicability

- Course rubric INFO5940-01 and INFO5940-05 apply to traceability, audit and excluding course data and credentials. INFO5940-07 applies to plan and test evidence. The original Inception milestone, team requirements questions, and LLM design are outside this capture correction.
- Use the project's approved partial property-based testing mode. A URL rewrite has an origin and file-identity invariant (PBT-03). The generator, seed and framework requirements (PBT-07 through PBT-09) apply when that property is added. PBT-02 does not apply to the one-way normalization.
- The project has Security Baseline and Resiliency Baseline disabled. The approved capture data boundaries still apply.

## Approval

Approve this scoped source and test change.

A) Approve and implement the plan.

B) Request a change to the plan.

X) Other (describe after the answer marker).

[Answer]: A (Iris replied `go`.)

## Reviewer follow-up and five-case PDF acceptance

Lawrence approved continuation of PR #60 against the five-case acceptance checklist. This continues FR-02 through FR-04 and US-01/US-03.

1. [x] Correct Canvas link selection, retain an explicit download link when available, keep one source identity for an attachment, and preserve working links on generic course pages.
2. [x] Exercise Gradescope attachment downloads, embedded PDFs and online PDF viewer tabs through the existing capture path. Verify original bytes and independent page/file outcomes.
3. [x] Add local PDF viewer capture using Chrome's file access control and the library's existing local import format. Use a display filename and opaque import identity; do not send the local path to the library.
4. [x] Build and run the automated suite and an isolated Chromium check through the popup. Record live Canvas and Gradescope cases for Lawrence's manual test on the same build.
5. [ ] Run independent review on the resulting branch.

### Live feedback

- [x] Coalesce a Canvas course-scoped file preview and its global download link by file ID. Exercise both the overlay with a working download and a preview-only frame in the Chromium smoke.
- [x] Publish the refreshed course list from Inbox filing to the shared sidebar. Test course creation without leaving Inbox.
- [x] Guard legacy recapture matching with Canvas capture provenance, attachment URL parameters that do not choose a different file, and the previous PDF signature.
- [x] Recheck the revised Canvas overlay and Inbox with the live course build. Lawrence confirmed the fixes on the earlier test build.

### Final review follow-up

1. [x] Retain the original Canvas preview as a fallback behind download links. Check that the fallback saves the original PDF bytes and rejects an HTML viewer shell.
2. [x] Accept legal spacing around Excel reference attributes and keep the existing bounds. Preserve the reason for an empty reading copy and release unused archive members during preflight.
3. [x] Run typecheck, all tests, both builds, and the Chromium popup smoke. The added fallback check passes through the same save and indexing path as the original attachment.
4. [ ] Record the independent review and complete live acceptance of the original Canvas syllabus, Assignment 2, and a Gradescope attachment on the handoff build.
