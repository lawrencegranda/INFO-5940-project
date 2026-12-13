# U-01 Ask Course Picker Code Generation Plan

**Stage:** Construction / Code Generation, Part 1 (follow-up to Ask harness Step 4)
**Unit:** U-01 Local Course Copilot
**Branch:** `lawrence/ask-course-picker`, targeting `lawrence/ask-harness` (PR #32 at `5dd7530`)
**Status:** Explicitly approved by Lawrence: "Approved, implement the plan". Steps 1–3 implemented/authored; Step 4 documentation recorded and isolated checks passed; integrated execution and review pending.

## Intent and scope

Lawrence requested a symmetric selector because the current primary course dropdown plus adjacent checkboxes treats courses differently and does not scale to four to eight courses. The reviewed concept is a compact multi-select dropdown inside Iris's existing question box. The user asked for a stacked PR implementing that design and following AI-DLC. This plan does not authorize implementation until the Code Generation Part 1 gate is approved.

This is a bounded U-01 Construction follow-up (M-02 Library UI, M-03 API and Workflow). US-26 / FR-16, US-08 course isolation, business rule 36, screen rules 6, 14–16 and 23 remain the governing contracts. No new unit, service, model, infrastructure, database, network call or backend capability is needed. Requirements are already established for this unit; the selector refines how an existing scope is chosen. Do not reopen Inception or advance shared Build and Test or Operations.

## Proposed interaction

- One trigger replaces the asymmetric dropdown and all inline secondary checkboxes. Its closed label is "All courses", the short course name for one, or "N courses selected" for multiple. No selected course has primary status. A single course can retain its existing colour dot; multiple or all use the existing course icon.
- An anchored, compact popover has a select-all row and one equal checkbox row per course, using the existing colour dots and course short names. The all-courses checkbox shows a mixed state for a partial selection. Keep the list open while individual choices change, close on Escape, outside click, or the trigger, and restore trigger focus after Escape. Native checkbox semantics, labelled group, accessible name, visible focus, stable test IDs, keyboard and touch operation.
- Keep the selected set non-empty while courses exist: the last remaining checked course cannot be unchecked; selecting all is always available. The all-courses row selects all rather than clearing all. Provide a short accessible explanation for the last-selection constraint. Do not turn an empty or invalid selection into an implicit all-courses request.
- Keep the existing visual tokens, light/dark themes, 44 px controls, 10 px radius, and system fonts. The trigger must remain bounded for long labels; the list scrolls internally when needed, wraps or clearly displays names, and fits a 375 px viewport and the visible screen. With four to eight courses, the question box does not grow horizontally with course count.
- First entry via `#/ask` defaults to all courses; later visits restore the valid last scope within the current session. Explicit single-course links retain their scope, and existing multi-course links remain accepted. Reload clears Ask state as today.
- Changing selection keeps the existing per-scope draft, pending request, result and error isolation. Scope changes must not submit a question, overwrite another scope's draft, or attach a pending answer to the new scope. Preserve the existing one-question card, citations and "Not from a file" section.
- Select-all sends `courses: null` through the existing harness client (omitted from request body as today); a non-empty subset sends only its selected IDs. Checking every individual course produces all-courses scope. A legacy explicit subset route remains readable even if it happens to contain every current course; do not silently broaden its read beyond those IDs.
- The URL may retain the legacy first-path-segment plus `/with/` encoding for compatibility, but no course is primary in the UI or state identity. Stable set keys must be independent of choice order. Missing-course recovery must remain explicit and must not silently expand the requested set.

## Files and numbered generation sequence

- [x] **Step 1 — Scope and navigation.** Modify `src/ui/screens/Ask.tsx` and `src/ui/App.tsx` in place (the frame must distinguish scope changes from page navigation so checkbox focus stays put); keep the existing scope parser and URL compatibility where practical. Add or adjust pure scope helpers for symmetric selection, canonical set identity, all-courses default and restoration, and explicit missing-course handling. Keep `src/ui/ask-state.ts` and the API unchanged unless a narrowly necessary compatibility edit is documented. US-26/US-08, business rule 36 and screen rule 6.
- [x] **Step 2 — Picker and responsive styling.** Replace the existing `ScopeControl` and missing-course recovery control with the same accessible picker where applicable; edit `src/ui/styles.css` to fit the existing frame and tokens. No new dependencies. Preserve question submit, example typing, focus behavior, result rendering and themes. US-26, screen rules 14–16 and 23.
- [x] **Step 3 — UI examples and properties.** Update `tests/ui/ask.example.test.tsx` and `tests/ui/ask-library.ts` where necessary; add a focused `tests/ui/ask-scope.property.test.ts` for pure scope helpers. Test all/one/subset, four to eight courses, select-all mixed state, last-course protection, keyboard/outside dismissal, old links, initial default, session restoration and pending/draft/result isolation; verify exact API selection, no implicit submission or scope broadening. Keep existing answer, source, error and retrieval tests. Use the existing fast-check seed convention and reproducible valid course IDs; assert round-trip and set invariants including order independence and no unknown IDs. Document any intentionally lossy route normalization.
- [ ] **Step 4 — Documentation and review.** After approval, update `aidlc-docs/construction/u-01/functional-design/frontend-components.md` and `aidlc-docs/construction/u-01/code/code-summary.md` to reflect the implemented selector, and update this plan, `aidlc-docs/audit.md`, and `aidlc-docs/aidlc-state.md` with actual outcomes. Keep existing history intact. Confirm `npm run typecheck` and `npm test` results; manually exercise the picker at 1440 px light and 375 px dark with eight courses, keyboard and touch, and verify an actual local answer if the environment supports it. Record any unavailable checks as pending. Do not claim shared Build and Test completion. Request Iris's UI review and Lawrence's integration review before merging into PR #32.

## Extension compliance at planning

- INFO5940-01: planning and audit recorded; approval received before application code generation.
- INFO5940-02: N/A; Construction has already been authorized for this project.
- INFO5940-03: no new question file required for this bounded proposal; no unanswered question is treated as an approval.
- INFO5940-04/05: existing local model and read-only route unchanged; all application code stays in root `src/` and `tests/`; no secrets.
- INFO5940-06: N/A; this is a Construction follow-up, not a parallel Inception gate.
- INFO5940-07: final-project checklist read; plan names files and tests, no model-calling change; actual integrated results and submission items remain pending/N/A at this gate.
- PBT partial mode: PBT-02/03/07/08/09 covered in Step 3 (round-trip/invariants, valid generators, recorded results and repeatable seed); execution pending. Other PBT rules advisory. Security and resiliency extensions disabled per state.
- Content validation: plain Markdown headings and numbered checklist, no embedded diagrams; no syntax-sensitive generated code at this gate.

## Verification record (2026-12-12)

- Steps 1–3 implemented on the stacked branch. Existing harness API and Ask reducer unchanged. The frame now keeps focus and scroll when changing scopes.
- Scope keys are canonical JSON sets; duplicate IDs and order are intentionally normalized. Legacy links retain explicit scope even when they name all current courses; the reserved `every` path has a separate encoding for a real course ID.
- Isolated check: the scope functions were copied from the committed source into a local TypeScript harness. Strict TypeScript compilation passed (local TypeScript 5.8.3). Exhaustive eight-course checks covered all 255 non-empty subsets and 2,040 single-course toggles, URL/key round-trips, order and duplicate invariance, special IDs and missing-course rejection. This is not execution of the repository's fast-check suite.
- Chromium isolated preview: source-based markup/CSS and the extracted scope helpers, not the full React application. Eight sample courses at 1440 × 900 light/dark and 375 × 812 dark/touch. Assertions passed for mixed state, last-course lock, Escape/trigger focus restoration, outside dismissal, selecting all, internal scrolling, no horizontal overflow, no growth of the question box, mobile Ask alignment and no implicit submission. Four screenshots captured.
- Full repository checkout was blocked by GitHub DNS resolution; project dependencies unavailable. `npm run typecheck`, `npm test` (including new example/property regressions), live React UI verification and actual local-model answer remain pending. No integrated pass claim.
- Code Generation review and Iris UI / Lawrence integration review remain pending. PR #38 remains draft, stacked onto #32. Shared Build and Test has not advanced.

## Approval gate

Lawrence explicitly approved the complete plan: "Approved, implement the plan". The approval is recorded in the audit. No test-pass claim or shared stage advancement without evidence. PR #32 remains open and untouched. The stacked PR is a draft until review and implementation checks are complete.


## Consolidation note (2026-12-12)

PR #38 is now the single UI follow-up, including the #40 right rail correction and the approved popup presentation refinement. Base remains PR #32. Iris has been requested as reviewer and assigned the UI handoff; she has not yet accepted. This plan's Ask-specific checks and pending integrated review are unchanged. See [capture plan](u-01-capture-mcp-code-generation-plan.md) for additional verification and handoff details.

## Iris's integrated verification and review fixes (2026-12-13)

Iris took over PR #38 and approved fixing every finding from her review. Checks ran in a scratch worktree at the PR head after `npm ci`, with the real library on `127.0.0.1:4310`, eight synthetic courses, and `qwen3:8b` standing in for `gemma3:4b` (not installed).

- [x] **Integrated checks.** At the PR head: `npm run typecheck`, `npm run build:ui` and `npm run build:extension` passed; `npm test` failed only because `tests/extension/popup.test.ts` could not load (fixed under the capture plan's review fixes). After the fixes: typecheck passed, 755 tests passed, both builds passed.
- [x] **Live picker and scope.** 1440 px and 375 px, light and dark: mixed state, select all, last-course lock, Escape and focus return, keyboard toggling, 44 px controls, no horizontal overflow. The page sends no `courses` for all courses, the exact ids for a subset, one id for one course; three questions waiting at once kept separate results.
- [x] **Local answers.** Specific questions were answered with citations from the selected course (INFO 5940 demo date; WRIT 1380 essay under all courses). A CS 4780 question asked in INFO 5940 alone was refused. General questions ("When is the final exam?") came back "Not from a file" in one- and two-course scopes; that is the PR #32 harness or the stand-in model, reported to Lawrence, not changed here.
- [x] **Last course stays focusable.** It was `disabled`, which removed it from the Tab order. It is now `aria-disabled`, stays checked when pressed (`toggleAskCourse` already ignored it), and is described by the hint.
- [x] **Popover height.** Up to 480 px, so the select-all row, eight courses and the hint fit without scrolling when the window allows; a shorter window still limits it.
- [x] **Full course titles.** Rows show the code and then the rest of the title, muted with an ellipsis; the checkbox's name is the whole title. Before, the full title was only in a hover tooltip.
- [x] **Closing.** The popover also closes when keyboard focus arrives anywhere outside it, including Tab past the end of the page.
- [x] **"Also asked" on a phone.** Five other selections took about 400 px above the answer at 375 px. One or two stay inline; three or more collapse into one closed line, "Also asked: N other questions", with how many are waiting.
- [x] **Tests.** `tests/ui/ask.example.test.tsx` covers the focusable locked course, full-title names, closing on focus outside and the collapsed "Also asked" line. 15 Ask example tests and 3 scope property tests pass.
- [ ] Lawrence's integration review before merging into PR #32. `aidlc-state.md` is left to Lawrence (issue 29).

