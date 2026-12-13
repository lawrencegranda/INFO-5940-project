# Ask Buddy (Default: Mochi, the Hoarder Hamster)

**Status**: Team vote open · 2026-12-13 · Mochi checked in a throwaway spike on PR 38's branch
**Owner**: Iris (M-02 Library UI)
**Options**: [`ask-buddy-options.html`](ask-buddy-options.html) shows the three finalists side by side, each playing a sped-up ask: Mochi, Tsuru (a paper crane) and Margin doodles (a pencil with study verbs), plus Neither (keep the clock). Two reviewers vote on the PR; Iris closes the vote after two votes. Iris's pick is Mochi, and it is the default if nobody objects.
**Mochi mockup**: [`ask-buddy-mochi-mockup.html`](ask-buddy-mochi-mockup.html). Open it in a browser and press "Play a real ask". It holds the sprites and timings.

## If the Vote Picks Another Option

The moments, the triggers, the rules and the code structure below stay the same; only the drawing and the lines change. Tsuru is a flat-faceted vector crane: it hovers and pecks at the stash, flies loops after 30 s, flies in with the answer in its beak, and sleeps with its head tucked when the model is off. Margin doodles has no character: a pencil doodles in a notebook margin under a shimmering study verb that changes every 3.5 s, scribbles faster after 30 s, draws a star for the answer and is put down when the model is off. If the vote is Neither, this PR is closed and the clock stays.

## Why

Ask's answer comes from a local model and can take about a minute. Right now that minute shows a clock, three dots and a timer. Students sit through it, and so will the people watching our demo video. Iris wants something small, cute and with character that makes the wait pleasant, helps students want to come back, and makes the demo memorable. The backend stays unchanged.

## What it is

Mochi is a pixel-art hamster. It replaces the clock icon in Ask's waiting card and appears in two of the result states. Its personality is a hoarder: hamsters stuff things in their cheeks and stash them away, the same way Course Copilot keeps your course pages. Every pose is drawn in the course's colour where colour appears (the stash, the note, the sparkles).

| Moment | How the page knows | What Mochi does | Line under the title |
|---|---|---|---|
| Waiting, first 30 s | `entry.pending` is set; elapsed < 30 s | Sits beside a small stash of pages. Every 6.5 s it does one small thing: blinks, stuffs a scrap from the stash into its cheeks and munches (the cheeks puff three times), or looks around. | Rotates every 7 s through honest lines, plus one real upcoming date of the course when there is one |
| Still going, 30 s+ | Same, elapsed ≥ 30 s (the card's timer already computes it) | Runs in the wheel with its cheeks full, with a bead of sweat | "Still going. Local models take their time." and similar |
| Answer arrives | `result.status === "answer"` | Holds the note over its head and hops once (about 1.2 s), then stays still. The hop plays only the first time that answer is seen. | none (the answer is the content) |
| Model off | `result.status === "retrieval-only"` | Asleep on its stash, with z's | "Mochi is napping. Here are the passages Ask found." |
| Error, no evidence, search unavailable | other statuses | Not shown. These stay serious. | n/a |

## Goals

- The waiting minute is pleasant and memorable on video.
- Mochi feels like a character rather than a spinner: it's still most of the time, with small idle beats.
- It's honest. The bold title still says what is really happening. Mochi never names or counts steps, and the stash never grows, so nothing reads as a progress bar (Ask.tsx header rule: "No made-up steps").

## Non-goals (for now)

- Mochi anywhere outside Ask, such as Inbox, Import or the extension pop-up. These are possible later variations.
- Sound, settings to turn Mochi off, or extra outfits and variants.
- Any change to the backend, the routes or the result types.

## Anti-goals (a failure even if it works)

- It's annoying: constant fast motion, lines changing faster than every 7 s, or a hop that replays every time you come back to the page.
- It's dishonest: animation or lines that suggest a step the route didn't report.
- It breaks the existing Ask tests or test IDs, or makes the card jump in size between states.

## Constraints

- **Look**: everything except the wheel is pixel art on one 30 × 30 grid, so every line is one pixel thick. The wheel is a smooth vector so it really spins, but its lines are one grid pixel thick too (Iris's call after the v2 review). The fur colours are fixed. The outline is dark brown in light mode and a lighter brown in dark mode (`light-dark(#4a3326, #b38763)`), because the spike showed the dark outline disappearing on the dark theme. The course colour comes from the existing course-colour tokens.
- **Size**: about 88 px in the card, taking the clock icon's place. The card's height doesn't change between moments.
- **Motion**: CSS keyframes only, in whole-pixel steps (no smooth scaling of pixels). With `prefers-reduced-motion: reduce`, Mochi shows one still frame per moment and the lines don't rotate.
- **Accessibility**: the art is `aria-hidden`. The existing `role="status"` title is unchanged, and the rotating line is not announced.
- **Local only**: inline SVG, nothing loaded from the network, no new dependency.
- **Branch**: open PRs 32 and 38 rewrite `Ask.tsx` (`Waiting` now takes `looking`, and the result type is `HarnessResult` with the same statuses). This work has to sit on top of PR 38 or wait for it to merge.

## Approaches considered

1. **Inline SVG React component + CSS keyframes (chosen).** The sprites are data in TypeScript, rendered as `<rect>`s, with the motion in `styles.css`. It takes the course colour and the theme, needs no asset serving, and can be tested.
2. **GIF or PNG sprite sheet.** Rejected: it can't follow the course colour or dark mode, and it needs a new served asset.
3. **An animation library (such as Lottie).** Rejected: it adds a dependency three days before the deadline, for no gain over CSS.

Directions dropped during the design (see audit.md): the page, bookworm and lamp characters; the crane and the margin doodles; and the all-pixel wheel, which didn't feel like it was turning.

## Decided

- Character: Mochi, a front-facing pixel hamster with a hoarding personality. The name was Claude's suggestion; Iris didn't change it.
- The moments, the timings (a 6.5 s idle loop with three cheek puffs per munch, a 30 s switch to the wheel, lines changing every 7 s, one hop per answer) and which states stay plain: as in the table. The munch was sped up from 8 s and changed from one puff to three after Iris saw the spike.
- The sprites and colours: as in the mockup.

## Left to the builder

- Splitting it into files, e.g. `src/ui/mochi.tsx` (sprites and component) plus a CSS block in `styles.css`.
- How to remember that an answer's hop has been seen (e.g. a set of request IDs in the frame-level Ask state, or a ref).
- The exact wording of the honest lines, within the rules above.
- Tests: example tests showing that each moment shows the right pose, that the hop plays only once, and that reduced motion gives a still frame, with the existing Ask tests still passing.
