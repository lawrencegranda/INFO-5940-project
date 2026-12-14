# PR #57 Follow-Up Plan: Past Deadlines Tab in Coming Up

- **Authorization**: Direct implementation requested by Lawrence in session `2026-12-14T14:59:54Z` (logged in `aidlc-docs/audit.md`). Retrospective checklist added during PR #57 review (no separate pre-implementation plan gate was run for this scoped UI follow-up).
- **Branch / PR**: `feat/past-deadlines-tab` ([PR #57](https://github.com/lawrencegranda/INFO-5940-project/pull/57))

## Checklist

- [x] Promote `Past` into `WEEK_TABS` (`src/ui/view.ts`) and `WeekTabs` / `ComingUp` (`src/ui/screens/Course.tsx`), sorted newest-first, with `remembered.tab` persistence and `"Nothing due in the past"` empty state.
- [x] Keep the tab strip single-row with horizontal scroll, visible scrollbar, inset `:focus-visible` outline, and reduced-motion-safe scroll reveal (`src/ui/styles.css`, `src/ui/screens/Course.tsx`).
- [x] Update Screen rule 17 and course journey docs (`aidlc-docs/construction/u-01/functional-design/frontend-components.md`, `aidlc-docs/construction/u-01/functional-design/course-page-journey.md`).
- [x] Expand unit tests (`tests/ui/course.example.test.tsx`), run `npm run typecheck`, `npm test`, and `npm run build:ui`, and verify live in browser (`#/courses`, `#/courses/cs-6850`).
- [x] Append interaction and review follow-up records to `aidlc-docs/audit.md` (`-0` deletions) and resolve independent Codex review findings.
