# Class Project: Final Submission

- **Course**: INFO 5940, Fall 2026
- **Source of truth**: [Canvas handout and rubric](https://canvas.cornell.edu/courses/91792/assignments/1036183)
- **Due**: Wednesday, December 16, 2026, 11:59 PM
- **Weight**: 35% of the course grade. The Canvas handout states the point total and how the team score and the individual peer score are split.
- **Team submission**: one repository link and one video link. Each student also submits a peer evaluation.

This file is a team checklist. It does not replace the Canvas handout. Read Canvas for the full instructions and the grading levels.

The same AI-DLC v1.0.1 workflow continues from the [mid-semester milestone](mid-semester-milestone.md). Construction designs and builds each unit, then builds and tests the product. Stop after Build and Test. Operations is not required. The product runs on a team laptop. Application code stays at the repository root, outside `aidlc-docs/`.

## Working app and AI-DLC record

- [ ] Every unit in the execution plan has the Construction stages that plan called for, including an approved code-generation plan and the code.
- [ ] Application code is at the repository root and matches the design documents.
- [ ] `aidlc-docs/audit.md` and `aidlc-docs/aidlc-state.md` record both Inception and Construction, including team answers and approvals.
- [ ] Build and Test has run. `aidlc-docs/construction/build-and-test/build-and-test-summary.md` reports the real results, including anything that still fails.
- [ ] `aidlc-state.md` shows Build and Test complete and Operations not started.
- [ ] Requirements, user stories, the vision document, and the technical environment document match what was built.
- [ ] The repository has the AI-DLC v1.0.1 rules for every coding agent the team used.
- [ ] No API keys or other secrets are in the repository.
- [ ] The repository link opens in a private browser window without signing in.

## README setup test

- [ ] `README.md` names every teammate, with full name and NetID, the coding agents used, and AI-DLC v1.0.1.
- [ ] The overview covers the problem and why an LLM fits, how the LLM works in the built product, the final scope, and how the team worked.
- [ ] The run section says what to install, which model to set up, any settings a user must supply, and the commands to start the product and run the tests. It does not contain a real key.
- [ ] A teammate has followed those instructions on a laptop where the product was not already set up, and the README was fixed where the steps failed.

## Presentation and demo

- [ ] One video has two parts in order: a 5–7 minute presentation, then a 5–7 minute demo.
- [ ] The presentation covers the product and why an LLM fits, what was planned compared with what was built, and a critique of using AI-DLC.
- [ ] The demo shows the product running on a teammate’s laptop, including where the LLM does its work.
- [ ] The video link opens without signing in.

## Individual peer evaluation

- [ ] Each student submits the Canvas peer evaluation by the deadline. This score is individual.

## When the Construction driver uses this checklist

Use the applicable items at three reviews. Do not treat a later item as done early.

- **Code-generation plan**: the file list covers the approved design, application code is planned at the repository root, and the product model is available before files that call it are generated.
- **Build and Test results**: the summary states what was actually run and what failed, and the workflow stops before Operations.
- **Submission**: every item in this file is checked against the repository, the README trial, the video, and the peer-evaluation reminder.
