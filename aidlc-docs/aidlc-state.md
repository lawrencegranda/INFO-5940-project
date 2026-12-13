# AI-DLC State Tracking

## Project Information

- **Project**: Course Copilot
- **AI-DLC Version**: 1.0.1
- **Project Type**: Greenfield
- **Start Date**: 2026-11-19T17:28:00Z
- **Current Phase**: CONSTRUCTION
- **Current Stage**: Construction closeout. Code Generation follow-ups and shared Build and Test are pending.
- **Historical Inception Completed At**: 2026-11-20T04:20:19Z
- **Working Integration Branch**: `main` (candidate integrated through PR #10; local Construction branch is based on `main` at `642bd9e7d73d41c6587d4c6cb17b59f852a1b918`)
- **Active Stage Branch**: `construction/01-functional-design`. The previous integration [PR #15](https://github.com/lawrencegranda/INFO-5940-project/pull/15) closed without merging; prepare a new final integration PR after the shared candidate is verified.
- **Module ownership recorded this session**: Lawrence owns M-03 API and Workflow and M-04 Evidence Store. Source: verbal team agreement during the INFO 5940 class period on Thursday, December 3, 2026, written in `aidlc-docs/construction/plans/construction-resumption-questions.md` Question 1 answer B. Other module leads remain the Inception proposals until their own acceptance is recorded.
- **Historical Inception Stage Review**: [Lawrence’s approval](https://github.com/lawrencegranda/INFO-5940-project/pull/8#issuecomment-7115984386), `lawrencegranda`, 2026-11-23T22:37:29Z, explicitly accepts the revised Inception artifacts, local Ask/read-only local MCP MVP and documented deferrals. No other reviewer is recorded as approving.
- **Prior Stage Dependency**: Historical approvals remain in the audit. Chloe, Iris, Safi and Lawrence supplied their assigned substantive review inputs; the corrective pass reconciles them, and Lawrence’s separate revised-artifact approval closes Inception through Units Generation.
- **Course Checkpoint**: Inception through Units Generation due 2026-11-24T23:59:00-05:00; STOP before Construction

## Completed Inception Integration

- [x] [PR #8](https://github.com/lawrencegranda/INFO-5940-project/pull/8) included the commits from PRs #5–#7 and merged into `candidate/course-copilot` at 2026-11-24T00:35:07Z.
- [x] [PR #10](https://github.com/lawrencegranda/INFO-5940-project/pull/10) merged `candidate/course-copilot` into `main` at 2026-11-24T00:50:15Z.
- [x] [PR #11](https://github.com/lawrencegranda/INFO-5940-project/pull/11) merged the final milestone README into `main` at 2026-11-24T01:28:17Z.

The integration used PR #8 to bring in the earlier stage commits, followed by PR #10 into `main`. Inception is complete through Units Generation. That milestone stopped before Construction. Construction has since resumed on the shared branch.

## Initial Workspace State (Inception baseline)

- **Existing Application Code**: No
- **Programming Languages Present**: None in application source; TypeScript proposed for Construction
- **Build System Present**: No application build system yet; Node.js/npm proposed
- **Project Structure**: Greenfield documentation and AI-DLC rule files
- **Reverse Engineering Needed**: No (Greenfield)
- **Workspace Root**: Root of `lawrencegranda/INFO-5940-project`

## Code Location Rules

- **Application Code**: Repository workspace root and application packages only; NEVER inside `aidlc-docs/`.
- **Documentation**: Generated AI-DLC artifacts under `aidlc-docs/`; project input documents under `docs/`.
- **No Secrets**: No LMS session tokens, credentials, or API secrets in version control or documentation.
- **Structure Patterns**: Follow `.aidlc-rule-details/construction/code-generation.md` when Construction is authorized.

## Extension Configuration

| Extension                           | Enabled       | Decided At                      |
| ----------------------------------- | ------------- | ------------------------------- |
| INFO 5940 Course Rubric (mandatory) | Yes           | Workflow start; always enforced |
| Security Baseline (optional)        | No            | Requirements Analysis, Q41 = B  |
| Resiliency Baseline (optional)      | No            | Requirements Analysis, Q42 = B  |
| Property-Based Testing (optional)   | Yes (Partial) | Requirements Analysis, Q43 = B  |

**Property-Based Testing scope:** Partial option B: pure transformations, serialization round trips, and versioning invariants.

## Historical Stage Progress (before the corrective pass)

### INCEPTION PHASE

- [x] **Workspace Detection** — Greenfield repository verified; rule files active; reverse engineering skipped (2026-11-19T17:28:00Z).
- [x] **Reverse Engineering** — SKIPPED (Greenfield).
- [x] **Requirements Analysis** — Vision, technical environment, 43 verification questions, and 8 follow-up clarifications reconciled; decision register locked and requirements specification (`FR-01`–`FR-15`, `NFR-01`–`NFR-07`) approved on 2026-11-19T19:26:39Z.
- [x] **User Stories** — Planning and generated-artifact approvals explicitly recorded; P-01 persona and 25 stories validated in PR #5; approved on 2026-11-20T03:04:34Z.
- [x] **Workflow Planning** — Execution plan explicitly approved on 2026-11-20T03:18:17Z in PR #6; Application Design selected next; future Construction remains deferred.
- [x] **Application Design** — Five mandatory artifacts, twelve components and four logical services explicitly approved on 2026-11-20T03:43:36Z in PR #7.
- [x] **Units Generation** — Plan and all three generated artifacts separately approved; final approval 2026-11-20T04:20:19Z in PR #8. U-01/nine modules cover all 25 stories, 15 FRs and seven NFRs.

### CONSTRUCTION PHASE

- [x] **Functional Design** — U-01 save, version, extraction, retry, and course-reading design approved on 2026-12-04T03:35:00Z.
- [x] **NFR Requirements** — Approved on 2026-12-04 after a consistency review of the save, version, and course-reading design.
- [x] **NFR Design** — Approved on 2026-12-04. Local save, background jobs, optional semantic score, and the course gate.
- [x] **Infrastructure Design** — Approved on 2026-12-05. `data/` at the project root, library on `127.0.0.1` port 4310.
- [x] **Code Generation** — Lawrence reviewed the twelve library steps and accepted them on 2026-12-05. The previously deferred X/Y database tests were superseded by the flag-only keyword duplicate correction in [PR #45](https://github.com/lawrencegranda/INFO-5940-project/pull/45); real database regressions replace the two TODOs.
  - [x] **Lawrence — Ask Steps 7 and 8** (`lawrence/ask`) — Merged as pull request 25 on 2026-12-11T16:11:23Z, commit `006854eab4bd2001bfd273fa323cb27fea0ea2c7`. Xiaolong approved `7ba2aab`. The reservation cleanup is in that merge. He has not reviewed that last commit separately.
  - [ ] **Chloe — M-05 Extraction, M-07 Knowledge** (`chloe/extraction`) — Part 1 (plan) approved on 2026-12-07 by Lawrence and Xiaolong. Part 2 in progress: Steps 0–12, 14, 6a, 9a, 9b, and 11a of 0–14 done (Step 13, stretch, not built); Lawrence approved 9a and 9b and chose the Step 11a route (Decision 10); Lawrence approved Steps 11, 11a, and 12 on PR 20, merged into `construction/01-functional-design` on 2026-12-09 (`3e3f3b7`); Step 12 real-model smoke test recorded in `u-01/code/knowledge-smoke-test.md`; Step 14 code summary merged as pull request 22 on 2026-12-10 (`c9fcff76e303bfb9984d17ab6f9575e5d7f98b19`). Gate 1 accepted by Lawrence; Step 6a approved by Lawrence; merged into `construction/01-functional-design` through PR 17. Rule-path Steps 9c/9d are merged in #33/#43; no-year rollover and rebuilding missing facts after the model returns remain limitations; do not mark the module complete from this reconciliation alone.
  - [x] **Iris — M-02 Library UI** — Steps 0–11, including Step 7a search and passage routes, are merged through [PR #26](https://github.com/lawrencegranda/INFO-5940-project/pull/26) and [PR #27](https://github.com/lawrencegranda/INFO-5940-project/pull/27). The audit catch-up merged through [PR #31](https://github.com/lawrencegranda/INFO-5940-project/pull/31). Consolidated UI follow-up #38 and follow-up #46 merged into `construction/01-functional-design` via [PR #32](https://github.com/lawrencegranda/INFO-5940-project/pull/32) (`f544824`, 2026-12-13T16:22:55Z); #47 (`iris/ask-buddy`) is retargeted to `construction/01-functional-design`.
  - [ ] **Safi — M-01 Capture, M-09 MCP** — Steps 0–10 delivered through [PR #24](https://github.com/lawrencegranda/INFO-5940-project/pull/24), [PR #28](https://github.com/lawrencegranda/INFO-5940-project/pull/28), and [PR #41](https://github.com/lawrencegranda/INFO-5940-project/pull/41) (merged Dec 13, `b32ad42`). Real capture and earlier six-tool Codex read-only checks recorded; the current full tool set still needs integrated manual verification. Follow-up #46 (token scrubbing, saved-before lookup, and document removal) merged into `construction/01-functional-design` via PR #32 (`f544824`). [PR #45](https://github.com/lawrencegranda/INFO-5940-project/pull/45) merged Dec 13 (`7ff4867`): word-overlap threshold 0.7 flags only, no automatic merge, scorer removed, facts preserved, two threshold TODOs replaced; 696 tests passed on Safi's reviewed implementation before the combined merge.
  - [ ] **Xiaolong — M-06 Model Gateways, M-08 Index and Query** — Steps 1–11 and 13 are merged through #18, #19, #21, #23, #34 and #36. Step 12 regression and runtime results are recorded in [PR #39](https://github.com/lawrencegranda/INFO-5940-project/pull/39) (merged Dec 13, `f55694d`); repeat Ask check after #32 remains. [PR #44](https://github.com/lawrencegranda/INFO-5940-project/pull/44) merged Dec 13 (`f20638d`): configurable 16,384-token default context, with recorded long-prompt limitations. The semantic scorer is superseded by #45.
- [ ] **Build and Test** — Integrated submission candidate (`construction/01-functional-design` including PR #32 and PR #50) still needs a shared run on the supported Node 22.23.3 environment, live capture/Ask/MCP smoke tests, and team approval. The former X/Y threshold TODOs were replaced by flag-only regressions in #45.

**The November 24 milestone stop is complete.** Construction has resumed. Lawrence accepted the twelve library steps on 2026-12-05. The measured X/Y database test is superseded by #45; Build and Test approval is pending. Operations has not started.

**Construction status (2026-12-13, after PR #50 merge `a61aff3`):** The shared branch includes the deadline and MCP reads (#30), keyword fallback (#36), extraction fix (#43), capture fixes (#41), Step 12 records (#39), context setting (#44), flag-only duplicates (#45), PR #32 (integrating #38 UI, #46 removal/scrubbing/saved-before, and Ask harness repair), and PR #50 (`a61aff3`, Phase 2 Ask hardening: multi-page pre-retrieval, blank-text/repeated-read/schema guards, item-name fidelity & grounding, multi-course disambiguation, prompt-injection/trap resilience, `16,384`-token `num_ctx` budgeting, startup model selection, and PR #32 Low polish; `819/819` tests, live `qwen3-vl:8b-instruct` `23/23` + `gemma3:4b` evals, `ASK_TOKEN_PROBE=1` `L01`/`L02` measurements, live Chromium captures, and `MERGE-READY` `agy` review). PR #47 (`iris/ask-buddy`) targets `construction/01-functional-design`. Issue #29's centralized state-update policy remains in effect. Shared Build and Test and final integration into `main` remain pending. Operations has not started.

### OPERATIONS PHASE

- [ ] **Operations** — Out of scope.

## Execution Plan Summary

- **Plan**: `aidlc-docs/inception/plans/execution-plan.md` (historical baseline preserved; November 23 corrective artifacts separately approved).
- **Stage slots**: 14 total; 12 selected for lifecycle execution, one skipped, one placeholder. Construction stages repeat as applicable to later approved units.
- **Completed selected stages**: Workspace Detection, Requirements Analysis, User Stories, Workflow Planning, Application Design, Units Generation, Functional Design, NFR Requirements, NFR Design, Infrastructure Design.
- **Remaining milestone work**: Corrective Inception documentation and integration into `main` are complete. The final README is merged through PR #11; the team’s final verification/submission remain separate Issue #9 tasks.
- **Skipped**: Reverse Engineering (Greenfield; no existing application).
- **Pending**: Shared Build and Test for the integrated submission candidate.
- **Placeholder**: Operations (production deployment excluded; local demo setup remains required).
- **Risk**: Medium; real-site capture, earlier MCP smoke checks, PR #32 Ask repair, and PR #50 Phase 2 Ask hardening (`819/819` unit tests, live UI + Ollama checks, and `MERGE-READY` review) are merged on `construction/01-functional-design`, while shared Build and Test smoke checks and team sign-off remain pending.

## Current Checkpoint and Handoff

**Current scope:** Focused local course Ask + local read-only MCP. The November 23 [scope amendment](inception/requirements/decision-register.md#november-23-scope-amendment--ask-and-local-mcp) replaces the historical no-chat exclusion for this feature. Remote ChatGPT/hosted MCP is retained as a later integration, outside the current MVP. Coordinated artifacts follow the explicit [MVP/later-work allocation](inception/requirements/mvp-scope.md) and have Lawrence’s separate revised-artifact approval recorded in the current gate.

**Retained catalog:** 16 FRs, seven NFRs, 26 stories, P-01 with synthetic Maya, 13 components and five logical services, U-01/nine internal modules, and the unchanged six MCP tools. Current MVP acceptance covers native HTML/text/PDF, local filing/retrieval, exact evidence and local Ask/MCP. Jev, scan/image OCR, advanced math/diagram recognition, audio/video processing and remote assistant integration remain planned post-MVP work; their IDs/contracts are retained. FR-16/US-26/C-13/S-05 describe local grounded Ask, exact citation validation, visible conflicts/insufficient evidence, per-course navigation continuity and in-flight isolation. Ask has no library-write or hosted-provider capability; external Codex model processing remains a separate boundary.

The [corrective plan](inception/plans/step2-request-changes-plan.md) and [review package](inception/reviews/step2-review-package.md) record actual PR #5–#8/Issue #9 inputs and dispositions, proposed leads, five Open questions and the four web-commit explanations. The withdrawn earlier story question is not an approval. Historical gate answers/audit bytes remain preserved; the old wider local unanswered questionnaire is not silently filled or imposed on this bounded pass.

Technical inputs contain proposed version ranges, the six-tool course scope, a queued capture example and a limited paired deadline function/test. Safi's exact two illustrative tests passed independently, while additional synthetic probes exposed authority/chain limitations; the draft explains those limits. Contract/example checks validate documentation only, not model performance, actual source capture or product acceptance. Jev and advanced media requirements remain in the post-MVP backlog. C-08 and deferred adapters are not part of the MVP composition, and their success tests do not block MVP acceptance. Original preservation, honest status and current local fallback still apply. Final model/embedding/OCR choices and measured budgets belong to later authorized design/Construction.

**Delivery-allocation publication:** The 25-file phase-aware package was published on existing PR #8 through xiaolonglin1124-bit. Byte-for-byte comparison at f5ee67fad2e003bd3900cf58d6e01cd4c70cee6d found zero mismatches; all eight publication commits use that account. The retained feature catalog and current-MVP acceptance are consistent. At that earlier checkpoint, the revised gate was pending. The minutes and later actual approval are now incorporated; no Construction is authorized.

**Earlier publication checkpoint:** The 25-file corrective package was published through the verified xiaolonglin1124-bit browser session in eight commits on the existing PR #8 branch. Fetch and byte-for-byte comparison at remote c1202512668fea2d22d0154b466b830bae1174c6 found zero mismatches; all eight commit authors are xiaolonglin1124-bit. This state/audit/checklist follow-up records that observed result and remains review-only. No new branch/PR, Ready transition, merge or prototype integration. Other-account command-line/connector credentials were not used for writes. At that earlier checkpoint, observed PR metadata was #5–#7 Draft and #8 non-Draft; all were unmerged and revised-artifact approval was pending.

**Meeting details:** November 23, 2026, 10:00–10:10 AM EST (America/New_York), on Zoom, with Lawrence Granda Zarzuela, Jiaxin (Iris) Li, Xiaolong Lin, Safiullah Safdariyan and Chloe Wang. [Iris's original and expanded minutes](inception/reviews/meeting-minutes-2026-11-23.md) are incorporated. The [expanded record](https://github.com/lawrencegranda/INFO-5940-project/pull/8#issuecomment-7119034325) adds fragmented course information, changes/version history, exam-week workload, a dedicated course workspace and the rationale for LLM-supported retrieval and questions. Product scope remains Ask + local MCP; the meeting's direction is separate from the revised-artifact approval.

**Next handoff:** Inception integration into `main` is complete through PRs #8 and #10, and the final README is merged through PR #11. After this documentation follow-up is merged, Iris and Chloe perform the final incognito check and Lawrence submits the repository URL on Canvas under Issue #9. The actual approval remains recorded in [the review gate](inception/reviews/step2-approval.md). Final model selection, runtime benchmarks and proposed module-lead acceptance remain future work; they do not reopen the approved Inception gate.

**Handoff:** Corrected Inception is complete through Units Generation and integrated into `main`. PR #8 included the commits from PRs #5–#7, PR #10 merged the candidate into `main`, and PR #11 merged the final README. The November 24 stop is historical. On 2026-12-03 there was no open Construction PR and no remote Construction branch, so work continues on local `construction/01-functional-design` from `main`. Final verification/submission remain under Issue #9. The prototype remains separate.

**Construction resumption (2026-12-03T22:34:24Z):** Lawrence is the workflow driver for this session. He stated that the team agreed to the module assignments and that he owns M-03 API and Workflow and M-04 Evidence Store. The written record is the December 3 class agreement in `aidlc-docs/construction/plans/construction-resumption-questions.md`. No open pull requests were present. Remote branches did not include a Construction branch. Prototype branches `prototype/local-course-copilot` and `safi/prototype-improvements` are separate from this workflow.

**Functional Design plan (2026-12-03T22:40:53Z):** The M-03/M-04 contract plan and questions are in `aidlc-docs/construction/plans/u-01-functional-design-plan.md`. Team review is open. Artifacts, application code, commits, and pushes are stopped.

**Historical Ready handoff (2026-11-23T22:56:30Z):** PRs #5, #6 and #7 were changed from Draft to Ready through xiaolonglin1124-bit; #8 was already non-Draft. At that checkpoint, the PR descriptions linked the revised-artifact approval and planned integration sequence, and GitHub metadata reported all four unmerged and mergeable. The 26-file approval/status publication at `2b8a9eef52e8a9e1c23a6fa6c6f7a615bbd42994` matched the checked local files and preserved the audit prefix. Step 2 was complete and Step 3 was pending at that time; the completed integration is recorded above.
