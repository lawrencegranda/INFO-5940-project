# Item identity across documents: code generation plan

Branch `feat/item-identity`, from `9764564` (the pull request 64 merge) after rebase.

## The problem, stated precisely

A fact is grouped by its `subject` key. Two pages that mean the same assignment must produce the same key, or nothing links them: no conflict, no update detection, and Ask can answer with either.

The key is produced by `subjectName()` from the item name the rules or the model wrote, and the original wording was then discarded. Two failures follow:

1. **Mechanical drift.** The slugger dropped characters outside `[a-z0-9]` without splitting letter and digit runs, so `Quiz 3` became `quiz-3` but `Quiz3` became `quiz3`. Those were different items.
2. **Semantic drift.** `Final Communication Deliverable and Client Handoff (team)` and `final deliverable` are the same work, with no rule that can know it. Only meaning can decide.

Because the written label was thrown away at save time, neither case could be repaired later: there was nothing left to compare.

## Scope

| Step | Change | Why |
| --- | --- | --- |
| 1 | Store the item label next to the key | Without it, no later repair is possible |
| 2 | Split letter and digit runs in the slugger | Collapses the mechanical variants deterministically |
| 3 | Offer existing item keys to the model as a menu | Stops semantic drift at the source |

Out of scope, recorded so it is not forgotten:

- **Batched reconcile pass** over labels already stored. It is the cure for existing libraries, and it only becomes possible once step 1 exists. Its own PR.
- **Bounded build queue.** Six concurrent saves share one model slot and the tail of the queue times out.
- **Quiz as a deadline.** `Quiz 3` still resolves to `exam-date` by design.
- **Negative cues** (`discussed on`, a heading date) and the Gradescope table.

## Step 1: store the label

The key stays the grouping identity. The label is what the page said.

```text
course_facts:  subject = "homework-8"    label = "HW 8"
```

**Schema.** One additive migration in the existing `ALTER TABLE` list, `label TEXT NOT NULL DEFAULT ''`. Rows written before this branch have an empty label, which reads as "unknown wording". Nothing backfills, because the wording was never stored.

**Types.**

- `FactDraft` gains `label?: string`, optional so a caller that only has a key can still save one.
- `StoredFact` gains `label: string`; the store records `''` when a draft has none.
- `Claim` in `precedence.ts` is left alone: precedence compares keys, not labels.

**Producers.** Both fact origins record the label as written: `ruleFacts` uses the matched item text, `checkModelFact` uses `raw.subject`.

**Readers.** `factRows` selects `row.label`. The MCP and UI already pass fact objects through, so the field travels without a route change.

## Step 2: split letter and digit runs

`subjectName()` gets one mechanical change: a boundary **after a letter run that a digit follows**. Not the other way round.

```text
HW 8        -> hw-8        -> homework-8    (unchanged)
HW8         -> hw-8        -> homework-8    (fixed)
Homework #8 -> homework-8  -> homework-8    (unchanged)
Quiz 3      -> quiz-3      -> quiz-3        (unchanged)
Quiz3       -> quiz-3      -> quiz-3        (fixed)
ps1         -> ps-1        -> problem-set-1 (fixed)
```

**A split in both directions was tried during review and rejected.** It turns `homework-3b` into `homework-3-b`, which renames an existing key in the live library. Only letter-to-digit is applied, and `3b` keeps its shape.

**Guard against changing good keys.** Checked against the live library's 13 stored rows: `discussion`, `project-write-up`, `homework-1..10`, `homework-3b` all keep their current key. The only keys that move are ones with no separator before a digit, and none are stored today. `courseIdFromTitle` is a different function and untouched.

**Not a renamer.** This changes future keys only. Existing rows keep their old keys, so a course with `quiz3` saved before this branch stays as it is. Renaming stored keys silently would rewrite the user's history. The reconcile pass is where a rename would happen, with a record.

## Step 3: offer the model the existing items

The date list already does this for dates. The same device for items, in the same prompt.

```text
Items already saved in this course. When this page means the same item, set `itemId` to its id and keep `subject` as the page writes it:
homework-8 = "HW 8"
homework-9 = "HW 9"
final-project = "Final project"
```

**New read.** `listItemLabels(courseId, limit)` returns distinct `{ key, label }` for the course, newest first, capped by `ITEM_MENU_LIMIT` (40). Capped because the prompt budget is real.

**Schema.** `itemId` is optional, so an existing fake in the tests keeps working and a model that omits it is simply naming a new item. `required` is unchanged.

**Checker.** When `itemId` is present:

- it must name an item in the menu for that course, else the fact is refused with a reason;
- when the model's own wording does not slug to the chosen key, the saved item's label or key must appear in the cited passage, else refused. This stops a date on a new page being attached to an unrelated existing assignment.

When `itemId` is absent, behaviour is exactly as before.

**What it does not do.** It does not merge anything already stored. It prevents divergence from now on.

## Reliability rules this plan keeps

- The model never types a key. It picks an id.
- Every accepted fact still cites a passage and a date the reader found.
- A refusal states a reason, so a wrong answer is visible rather than silent.
- Nothing is merged across documents without evidence in a passage.

## Tests

| Area | Test |
| --- | --- |
| Slugger | `HW8`, `HW 8`, `Homework #8` all give `homework-8`; `Quiz3` and `Quiz 3` give `quiz-3`; `hw-8` unchanged; `problem set 1` unchanged |
| Slugger guard | `discussion`, `project-write-up`, `homework-3b` unchanged |
| Label storage | A saved fact returns the label as written; an empty label when the caller has only a key |
| Migration | A database created before the column exists opens and reads with an empty label |
| Menu | The prompt contains each stored key and label |
| Menu accept | `itemId` naming a stored item, whose label is in the passage, is stored under that key |
| Menu refuse: unknown id | An id not in the menu is refused with a reason |
| Menu refuse: label absent | A valid id whose item is not mentioned in the passage is refused |
| Menu absent | A model fact with no `itemId` behaves as before |
| Cross-page | Two pages writing `HW8` and `HW 8` land on one key |

## Verification

```bash
npm run typecheck
npm test
npm run build:ui
npm run build:extension
```

Then live: the seven real pages, one page at a time, model on, checking that each item appears once per course.

## Risks

| Risk | Mitigation |
| --- | --- |
| A slugger change renames an existing key | Checked against the live library; the change only affects keys with no separator before a digit, none stored. Pinned by tests |
| Storing the label bloats responses | One short string per fact |
| The item menu grows without bound | Capped list, newest first |
| The model picks a plausible but wrong item | The saved item must be mentioned in the cited passage |
| Over-merging semantically similar items | Only an explicit `itemId` merges, and the evidence must be in that page |
| Prompt grows and slows the model | Menu capped; the date list is unchanged |
