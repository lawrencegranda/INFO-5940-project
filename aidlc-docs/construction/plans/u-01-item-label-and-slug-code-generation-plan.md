# Item label and slugger code generation plan

Branch `fix/item-label-and-slug`, from `9764564` (the pull request 64 merge).

This is the independent half of pull request 65. That PR bundled three changes; the item menu was found unsafe by review and is deferred, so only the two verified changes are here.

## The problem, stated precisely

A fact is grouped by its `subject` key. Two pages that mean the same assignment must produce the same key, or nothing links them: no conflict, no update detection, and Ask can answer with either.

The key is produced by `subjectName()` from the item name the rules or the model wrote, and the original wording was thrown away at save time. Two failures follow:

1. **Mechanical drift.** The slugger dropped characters outside `[a-z0-9]` without splitting letter and digit runs, so `Quiz 3` became `quiz-3` but `Quiz3` became `quiz3`. Those were different items.
2. **Nothing to compare later.** Because the wording was discarded, a wordings that slug differently (`Final Communication Deliverable and Client Handoff (team)` against a short page wording) could never be repaired.

## Scope

| Step | Change | Why |
| --- | --- | --- |
| 1 | Store the item label next to the key | Keeps the wording a page used, so a later pass can compare it |
| 2 | Split letter and digit runs in the slugger | Collapses the mechanical variants deterministically |

**Not in this PR: the item menu.** A review of pull request 65 found it can attach a date to the wrong existing item (`homework-1` satisfied by a page about `homework-10`), and that it pushed documents near the context budget over the limit. It is deferred until that guard is rebuilt.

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

**Not a renamer.** This changes future keys only. Existing rows keep their old keys, so a course with `quiz3` saved before this branch stays as it is. Renaming stored keys silently would rewrite the user's history.

**Known consequence.** `Quiz3` now resolves to `quiz-3`, which `dateKind` classifies as an exam date, where `quiz3` was a deadline. A library holding `quiz3` keeps its old key until that document is re-read, and re-reading it changes both the key and the kind. No committed fixture holds an unspaced key, so nothing in the repository moves.

## Tests

| Area | Test |
| --- | --- |
| Slugger | `HW8`, `HW 8`, `Homework #8` all give `homework-8`; `Quiz3` and `Quiz 3` give `quiz-3`; `hw-8` unchanged; `problem set 1` unchanged |
| Slugger guard | `discussion`, `project-write-up`, `homework-3b` unchanged |
| Label storage | A saved fact returns the label as written; an empty label when the caller has only a key |
| Migration | A database created before the column exists opens and reads with an empty label |
| Model label | A model fact records the wording it used, already proven present in the passage |
| Cross-page | Two pages writing `HW8` and `HW 8` land on one key |

## Verification

```bash
npm run typecheck
npm test
npm run build:ui
npm run build:extension
```

## Risks

| Risk | Mitigation |
| --- | --- |
| A slugger change renames an existing key | Checked against the live library; the change only affects keys with no separator before a digit, none stored. Pinned by tests |
| Storing the label bloats responses | One short string per fact |
| `Quiz3` changes kind on a later re-read | Recorded above; no committed fixture holds an unspaced key |

## Review findings, and what changed

An independent review rejected the first commit of this branch on two high findings and two medium ones. All are addressed here.

| # | Finding | Change |
| --- | --- | --- |
| 1 | High: `subjectAppears` matched `Homework 1` inside `Homework 10`, so a label the page never used could be stored | Replaced the substring test with a word-run comparison. `hw1` and `hw10` are different runs. Verified: a page about Homework 10 now refuses the subject `Homework 1` |
| 2 | Medium: `A1` split to `a-1`, so the UI showed "A 1" and Ask's `\ba1\b` pattern stopped matching | The UI's short-form table accepts both spellings, and Ask closes that one hyphen before matching (`subjectText`). Verified: `itemName("a-1")` is "Assignment 1" |
| 3 | Medium: the UI's mirrored slugger did not split letter-to-digit, so a quote excerpt fell back to the whole passage for `Lab4`, `Quiz3`, `Assignment2` | The mirror now splits the same way. Verified: the excerpt for `Lab4` is the one sentence |
| 4 | Medium: a model-written label was stored unnormalised, so a newline in a subject could forge a line in a later summary | `itemLabel` collapses whitespace and strips control characters, and both the label and the key derive from it, so they always agree. Verified: `"HW 8\nteam"` is stored as `"HW 8 team"` |
| 5 | Low: dead code and a test double missing the new field | `itemAtLineStart` removed, `ItemMatch` no longer exported, the UI fact fixture sets `label` |

**Deliberately kept.** `Quiz3` still becomes `quiz-3`, which classifies as an exam date. A page that writes it unspaced with no pairing cue therefore has the fact refused, and a re-read of a document that stored `quiz3` drops that fact. Reclassifying quizzes is a separate change, and a test now pins the consequence so it is visible rather than silent.

**Not fixed, recorded.** The rule-path title fallback can store a whole heading line as the label, and can take it from the previous passage while the fact cites the due-line passage. The key and the label still agree, so nothing is attached to a different item, but a consumer that wants to prove the label from the stored quote cannot. That belongs with the reconcile pass.

