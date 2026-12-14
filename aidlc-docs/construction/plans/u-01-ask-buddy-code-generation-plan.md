# U-01 Ask Buddy (Mochi) Code Generation Plan

**Stage:** Construction / Code Generation, Part 1 (follow-up to the Ask harness screen)
**Unit:** U-01 Local Course Copilot, M-02 Library UI (owner: Iris)
**Branch:** `iris/ask-buddy`, targeting `construction/01-functional-design` (PR #47)
**Design:** [`ask-buddy.md`](../u-01/functional-design/ask-buddy.md) and [`ask-buddy-mochi-mockup.html`](../u-01/functional-design/ask-buddy-mochi-mockup.html)
**Status:** Approved by Iris on 2026-12-13 ("Approve, build it"). Steps 1–5 done. Code Generation approved by Iris on 2026-12-13 ("Approve, continue"). Lawrence's integration review on PR 47 pending.

## Intent and scope

Iris chose Mochi (Lawrence voted Mochi on PR 47). Build Mochi in the Ask screen for the moments in the design note: waiting, still going after 30 s, the answer arriving, and the local model being off. Errors, no evidence and an unavailable search stay as they are today.

- **In scope:** `src/ui/` and `tests/ui/` only. No change to the backend, routes, `HarnessResult`, the Ask reducer or `src/ui/ask-state.ts`. No new dependency and nothing loaded from the network.
- **Out of scope:** Mochi outside Ask, sound, a setting to turn it off, or other outfits.
- **Governing rules:** US-26 / FR-16 (Ask answers cite saved files), screen rule 21 (motion only where it says something is still working), and the Ask header rule "No made-up steps". The bold `role="status"` title keeps saying what is really happening.

## Behaviour to build

| Moment | Trigger | Mochi | Line under the title |
|---|---|---|---|
| Waiting | `entry.pending`, elapsed < 30 s | Sitting by the stash: 6.5 s loop of blink, scrap into cheeks, three puffs, look around | Rotates every 7 s through honest lines (below) |
| Still going | `entry.pending`, elapsed ≥ 30 s (the timer `Waiting` already keeps) | Side view running in the wheel, cheeks full, a sweat drop | Rotates every 7 s through the "still going" lines |
| Answer | `result.status === "answer"` and no error | Holds the note overhead; hops once (1.2 s) only the first time that `questionId` is shown in this page session | None: the answer is the content |
| Model off | `result.status === "retrieval-only"` and no error | Asleep on its stash, with z's | "Mochi is napping. Here are the passages Ask found." replaces the current muted sentence |

Waiting lines (one course; the course's short name fills in): "Mochi is rummaging through {name}'s files.", "Running on this laptop, so nothing leaves it.", "You can switch pages or courses; Mochi will hold on to your answer.", and, only when the course has one, "Meanwhile: {item} is due {date}." from the course's saved items. That item is the nearest one still ahead with only one date in the files (an item whose files disagree is never shown here). For several courses the name becomes "the selected courses" and there is no date line. Still-going lines: "Still going. Local models take their time.", "Cheeks full. Almost there, probably.", "You can switch pages or courses; Mochi will hold on to your answer."

Rules carried over from the design note:
- Mochi replaces the clock icon at about 88 px. The waiting card keeps the same height when the moment changes from waiting to still going.
- CSS keyframes in whole-pixel steps. Under `prefers-reduced-motion: reduce`, each moment shows one still frame, the hop doesn't play and the line stays on "You can switch pages or courses; Mochi will hold on to your answer."
- The art is `aria-hidden`. The rotating line is ordinary text, not a live region. Only the existing title is announced.
- Pixel art on one 30 × 30 grid; the wheel is a vector with one-grid-pixel lines. The outline is `light-dark(#4a3326, #b38763)`. Course colour comes from the existing course colour map (`--c`), falling back to `--accent` when several courses are asked.

## Files and numbered generation sequence

- [x] **Step 1 — Mochi component.** Create `src/ui/mochi.tsx`: the sprite rows and palette from the mockup as typed data, a `Mochi` component with `pose: "waiting" | "running" | "holding" | "napping"` and `hop: boolean`, rendering `<svg aria-hidden="true">` with `<rect>`s (frames stacked and switched by CSS classes), plus `data-testid="ask-buddy"` and `data-pose`. Also export the pure helpers the tests use: `buddyPose(elapsedMs)`, `buddyLines(...)` and a page-session record of which answers already hopped (`firstShowing(questionId)`).
- [x] **Step 2 — Styles.** Add a `.mochi` block to `src/ui/styles.css` with the mockup's keyframes, prefixed `mochi-`, all inside `@media (prefers-reduced-motion: no-preference)` so reduced motion gets the still frames. Add the `--mochi-ink` token next to the theme tokens. Widen `.ask-state`'s first column for the buddy only where Mochi is shown, and keep the existing `ask-dots` and elapsed styles.
- [x] **Step 3 — Wire into Ask.** Modify `src/ui/screens/Ask.tsx` in place. In `Waiting`, swap `ClockIcon` for `Mochi` (waiting or running by elapsed time), and replace the fixed muted sentence with the rotating line (7 s, no rotation under reduced motion). Pass the course colour and, for one course, the upcoming-date line from `items`. In `Result`, show `Mochi` holding (hop once) beside the answer, and napping in the retrieval-only card. Error, no-evidence and search-unavailable cards are unchanged. All existing test IDs stay.
- [x] **Step 4 — Tests.** Add `tests/ui/mochi.example.test.tsx` and extend `tests/ui/ask.example.test.tsx`: the waiting card shows `data-pose="waiting"`, then `"running"` once 30 s have passed (injected clock); an answer shows `"holding"` with the hop class the first time and without it after leaving and coming back; retrieval-only shows `"napping"` and the napping line; error and no-evidence show no buddy; the art is `aria-hidden` and the title is still the only `role="status"`; under mocked reduced motion the line doesn't rotate. A unit test checks the date line never uses an item whose files disagree. Existing Ask tests must still pass unchanged.
- [x] **Step 5 — Checks and documentation.** Run `npm run typecheck` and `npm test`. Look at the four moments in the real app in light and dark at 1440 px and 375 px, with and without reduced motion. Update `frontend-components.md` (Ask), `code/code-summary.md`, this plan's checkboxes, `audit.md` and `aidlc-state.md`. Refresh PR 47's description, take it out of draft and ask Lawrence to review it before merging into PR #32.

## Extension compliance at planning

- INFO5940-01: request and approval prompt logged in `audit.md`; no application code before approval.
- INFO5940-02 and 06: N/A, Construction is already authorized and this is not an Inception gate.
- INFO5940-03: no question file needed; the vote result and Iris's instruction settle the only open choice.
- INFO5940-04/05: no model or route change; code stays in root `src/` and `tests/`; no secrets.
- INFO5940-07: plan names files and tests; results are recorded in Step 5, not claimed now.
- PBT (partial): the pose and line helpers are small, finite functions, so example tests cover them; no new property test is planned.
- Content validation: plain Markdown and one table; no diagrams.

## Verification record (2026-12-13)

- `npm run typecheck` clean; `npm test` 78 files, 805 passed, on Node 22.22.3 (the team's supported version is 22.23.3, not run here).
- The existing 15 Ask tests pass unchanged. A deliberate break (Mochi hopping on every showing) makes the new revisit test fail, so that test guards the one-hop rule.
- Built page with the test library (`tests/ui/ask-library.ts`, fake model): waiting at 1024 px light (88 px, course colour on the stash), the switch to the wheel after 30 s with the card the same height, dark mode, the answer with the hop, no hop after leaving and coming back, 375 px dark (64 px, no sideways scroll), and the model-off nap.
- Not checked in a browser: reduced motion (the pane can't emulate it; the still frame is the CSS default and the line is covered by a test), and a real local-model answer.
- Wording changes from the plan: the second waiting line is "It all runs on this laptop, so nothing leaves it."; the fixed sentence "On this laptop this can take a minute." stays above the rotating line (an existing test asserts it); the model-off card keeps its sentence after "Mochi is napping."

## Reconciliation after PR #50

- [x] Keep the hardening result states, reason, and named-file preview. Mochi naps beside the saved passages and the model attribution stays hidden for rule-based answers.
- [x] Verify the combined branch on Node 22.23.3 and npm 10.9.9. Typecheck, both builds, and 30 focused UI tests passed. The full run passed 832 tests in UTC. The New York run passed 831 tests and reproduced the shared branch's deadline fixture failure when local and UTC dates differ.
- [x] Smoke-test the built Ask screen in Chrome with synthetic materials and local `qwen3-vl:8b-instruct`. Verified Mochi waiting and holding, a cited PDF submission answer, both due dates with citations under All courses, and the passages-only nap with the gateway unavailable. The longer single-course prompt combining the deadline and submission returned a grounding note, so it remains a recording check.
- [ ] Announce the merge in the team chat and land PR #47 before the audit-only PRs.
