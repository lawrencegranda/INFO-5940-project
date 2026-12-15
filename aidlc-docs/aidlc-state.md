# AI-DLC State Tracking

## Project Information

- **Project**: Course Copilot
- **AI-DLC Version**: 1.0.1
- **Project Type**: Greenfield
- **Start Date**: 2026-11-19T17:28:00Z
- **Current Phase**: CONSTRUCTION
- **Current Stage**: Inception and Construction complete through Build and Test; PR #60 (U-01 Canvas attachment follow-up) merged into `main` via merge commit `bb29e83` at 2026-12-15T15:28:58Z with all live acceptance passed (Operations out of scope). See the final items at the end of this file.
- **Historical Inception Completed At**: 2026-11-20T04:20:19Z
- **Working Integration Branch**: `main` (candidate integrated through PR #10; local Construction branch is based on `main` at `642bd9e7d73d41c6587d4c6cb17b59f852a1b918`)
- **Active Stage Branch**: None (`construction/01-functional-design` merged into `main` via [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53) at `f3d40d3` and deleted; Draft [PR #49](https://github.com/lawrencegranda/INFO-5940-project/pull/49) `codex/course-copilot-video` is retargeted to `main`). The previous integration [PR #15](https://github.com/lawrencegranda/INFO-5940-project/pull/15) closed without merging.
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
  - [x] **Chloe — M-05 Extraction, M-07 Knowledge** (`chloe/extraction`) — Part 1 (plan) approved on 2026-12-07 by Lawrence and Xiaolong. Steps 0–12, 14, 6a, 9a, 9b, 9c/9d, and 11a merged through PRs #17, #20, #22, #33, and #43 (Step 13, stretch, not built). Integrated `smoke:knowledge` (`qwen3-vl:8b-instruct`) verified fact extraction, conflict detection, summary drafting, and course-gate rejection on `92d2cd8`. Post-integration PR #59 (`d1ed000`) expanded date/item-name parsing, guarded untrustworthy empty/rejected builds from wiping facts or marking builds complete, and added `Re-extract`; `23 Nov 26` two-digit years after month names remain a documented limitation (slash `11/2/26` works).
  - [x] **Iris — M-02 Library UI** — Steps 0–11, including Step 7a search and passage routes, are merged through [PR #26](https://github.com/lawrencegranda/INFO-5940-project/pull/26) and [PR #27](https://github.com/lawrencegranda/INFO-5940-project/pull/27). The audit catch-up merged through [PR #31](https://github.com/lawrencegranda/INFO-5940-project/pull/31) and [PR #48](https://github.com/lawrencegranda/INFO-5940-project/pull/48) (`18e0c6b`). Consolidated UI follow-up #38 and follow-up #46 merged into `construction/01-functional-design` via [PR #32](https://github.com/lawrencegranda/INFO-5940-project/pull/32) (`f544824`, 2026-12-13T16:22:55Z), and Ask buddy (Mochi) merged via [PR #47](https://github.com/lawrencegranda/INFO-5940-project/pull/47) (`ffe3822`, 2026-12-14T03:49:44Z).
  - [x] **Safi — M-01 Capture, M-09 MCP** — Steps 0–10 delivered through [PR #24](https://github.com/lawrencegranda/INFO-5940-project/pull/24), [PR #28](https://github.com/lawrencegranda/INFO-5940-project/pull/28), and [PR #41](https://github.com/lawrencegranda/INFO-5940-project/pull/41) (`b32ad42`). Follow-up #46 merged via PR #32 (`f544824`), [PR #45](https://github.com/lawrencegranda/INFO-5940-project/pull/45) (`7ff4867`) replaced the two threshold TODOs with flag-only regressions, and [PR #52](https://github.com/lawrencegranda/INFO-5940-project/pull/52) (`f341bb2`) stabilized `tests/ui/remove.example.test.tsx`. Integrated 9-tool stdio MCP verification passed against live `http://127.0.0.1:4310`.
  - [x] **Xiaolong — M-06 Model Gateways, M-08 Index and Query** — Steps 1–11 and 13 merged through #18, #19, #21, #23, #34, and #36; Step 12 records merged in [PR #39](https://github.com/lawrencegranda/INFO-5940-project/pull/39) (`f55694d`); configurable 16,384-token default context merged in [PR #44](https://github.com/lawrencegranda/INFO-5940-project/pull/44) (`f20638d`). Integrated `smoke:gateway` (`qwen3-vl:8b-instruct`) and live Ask UI verification passed on `92d2cd8`.
- [x] **Build and Test (historical, before the current U-01 follow-up)** — Completed on `construction/01-functional-design` (`92d2cd8` / `c321c9d`, Node `v22.23.3`, npm `10.9.9`): `npm run typecheck`, `npm test` (`78` files, `832/832` passed), `npm run build:ui`, `npm run build:extension`, `smoke:gateway`, `smoke:knowledge`, 9-tool stdio MCP check, and live Playwright Chromium UI captures (`#/inbox`, `#/courses/info-5940`, `#/ask` desktop + `375px` mobile). Verified again on `main` after PRs #55–#59 (`d1ed000`): `npm run typecheck`, `npm test` (`79` files, `874/874` passed, `0` failed, `0` todo), `npm run build:ui`, `npm run build:extension`, and a full-team manual check in which all five teammates ran the built product on their own real coursework across Canvas, Ed Discussion, Gradescope, and general course websites (capture and save, Inbox, Courses, Deadlines, Conflicts, Ask with Ollama on and off, and the read-only MCP server).

**The November 24 milestone stop is complete.** Construction is complete through Build and Test (`c321c9d`) and integrated into `main` via [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53) (`f3d40d3`), with post-integration improvements merged through [PR #59](https://github.com/lawrencegranda/INFO-5940-project/pull/59) (`d1ed000`). Operations is out of scope.

**Construction status (2026-12-14, `main` at `d1ed000`):** All U-01 modules and pre-integration follow-ups (#30, #32, #36, #39, #41, #43, #44, #45, #47, #48, #50, #51, #52) were merged into `main` via [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53) (`f3d40d3`). Post-integration PRs on `main` add: [PR #55](https://github.com/lawrencegranda/INFO-5940-project/pull/55) (`ef17f04`, direct PDF tab capture and `<main>` HTML boilerplate pruning), [PR #56](https://github.com/lawrencegranda/INFO-5940-project/pull/56) (`b8b2c7f`, bulk empty course creation modal), [PR #57](https://github.com/lawrencegranda/INFO-5940-project/pull/57) (`0b3f84c`, [`past-deadlines-tab-plan.md`](construction/plans/past-deadlines-tab-plan.md), `Past` deadlines tab), [PR #58](https://github.com/lawrencegranda/INFO-5940-project/pull/58) (`ef3c3eb`, deduplicated same-document warning and manual `Merge…` / `Dismiss` modal), and [PR #59](https://github.com/lawrencegranda/INFO-5940-project/pull/59) (`d1ed000`, expanded date/item parsing, untrustworthy empty-build preservation, and `Re-extract`). Integrated and post-merge Build and Test results are recorded in `aidlc-docs/construction/build-and-test/`. Operations has not started.

**Construction closeout (2026-12-15, `main` at `bb29e83`):** [PR #60](https://github.com/lawrencegranda/INFO-5940-project/pull/60) (`codex/canvas-pdf-download`, head `f89f1c9`, audit closeout `bea0353`) merged into `main` with merge commit `bb29e830e5897b04fb9772f8870bc01a699a5f33` at 2026-12-15T15:28:58Z. It completes the Canvas attachment download follow-up from Issue #54: six capture paths (Canvas attachments, Gradescope attachments, embeds, open online PDFs, local PDFs, and Canvas Word/PowerPoint/Excel files kept as originals with text reading copies), one document history per Canvas file, file-name resolution in the popup, the This page toggle, and the shared 11 MB file cap. Build and Test on merged `main` (`bb29e83`) passes `npm run typecheck`, `npm test` (83 files, 996/996 tests), `npm run build:ui`, `npm run build:extension`, and `npm run smoke:pdf-capture` (8/8 Chromium checks). Live acceptance on the handoff build (`f89f1c9`) passed. Operations remains out of scope.

### OPERATIONS PHASE

- [ ] **Operations** — Out of scope.

## Execution Plan Summary

- **Plan**: `aidlc-docs/inception/plans/execution-plan.md` (historical baseline preserved; November 23 corrective artifacts separately approved).
- **Stage slots**: 14 total; 12 selected for lifecycle execution, one skipped, one placeholder. Construction stages repeat as applicable to later approved units.
- **Completed selected stages**: Workspace Detection, Requirements Analysis, User Stories, Workflow Planning, Application Design, Units Generation, Functional Design, NFR Requirements, NFR Design, Infrastructure Design, Code Generation, Build and Test.
- **Remaining milestone work (historical, as of the milestone)**: None (`construction/01-functional-design` merged into `main` via [PR #53](https://github.com/lawrencegranda/INFO-5940-project/pull/53) at `f3d40d3`; Draft [PR #49](https://github.com/lawrencegranda/INFO-5940-project/pull/49) `codex/course-copilot-video` retargeted to `main` for the final demo video).
- **Skipped**: Reverse Engineering (Greenfield; no existing application).
- **Pending (historical, as of the milestone)**: None (Operations out of scope; Draft PR #49 deferred for video recording). The U-01 live acceptance retest completed on 2026-12-15 (see the final items at the end of this file).
- **Placeholder**: Operations (production deployment excluded; local demo setup remains required).
- **Risk**: Low; integrated Build and Test (`832/832` unit tests, `typecheck`, `build:ui`, `build:extension`, live `smoke:gateway`, live `smoke:knowledge`, 9-tool stdio MCP, and live Chromium UI captures) passed on `construction/01-functional-design`; post-integration `main` (`d1ed000`, PRs #55–#59) passed `npm run typecheck`, `npm test` (`79` files, `874/874` tests), `npm run build:ui`, and `npm run build:extension`; and merged `main` at `bb29e83` (PR #60) passes `npm run typecheck`, `npm test` (`83` files, `996/996` tests), `npm run build:ui`, `npm run build:extension`, and `npm run smoke:pdf-capture` (`8/8`).

## Historical Checkpoints and Handoff Notes

**Historical November Inception scope:** Focused local course Ask + local read-only MCP. The November 23 [scope amendment](inception/requirements/decision-register.md#november-23-scope-amendment--ask-and-local-mcp) replaces the historical no-chat exclusion for this feature. Remote ChatGPT/hosted MCP is retained as a later integration, outside the current MVP. Coordinated artifacts follow the explicit [MVP/later-work allocation](inception/requirements/mvp-scope.md) and have Lawrence’s separate revised-artifact approval recorded in the current gate.

**Retained catalog:** 16 FRs, seven NFRs, 26 stories, P-01 with synthetic Maya, 13 components and five logical services, U-01/nine internal modules, and the unchanged six MCP tools. Current MVP acceptance covers native HTML/text/PDF, local filing/retrieval, exact evidence and local Ask/MCP. Jev, scan/image OCR, advanced math/diagram recognition, audio/video processing and remote assistant integration remain planned post-MVP work; their IDs/contracts are retained. FR-16/US-26/C-13/S-05 describe local grounded Ask, exact citation validation, visible conflicts/insufficient evidence, per-course navigation continuity and in-flight isolation. Ask has no library-write or hosted-provider capability; external Codex model processing remains a separate boundary.

The [corrective plan](inception/plans/step2-request-changes-plan.md) and [review package](inception/reviews/step2-review-package.md) record actual PR #5–#8/Issue #9 inputs and dispositions, proposed leads, five Open questions and the four web-commit explanations. The withdrawn earlier story question is not an approval. Historical gate answers/audit bytes remain preserved; the old wider local unanswered questionnaire is not silently filled or imposed on this bounded pass.

Technical inputs contain proposed version ranges, the six-tool course scope, a queued capture example and a limited paired deadline function/test. Safi's exact two illustrative tests passed independently, while additional synthetic probes exposed authority/chain limitations; the draft explains those limits. Contract/example checks validate documentation only, not model performance, actual source capture or product acceptance. Jev and advanced media requirements remain in the post-MVP backlog. C-08 and deferred adapters are not part of the MVP composition, and their success tests do not block MVP acceptance. Original preservation, honest status and current local fallback still apply. Final model/embedding/OCR choices and measured budgets belong to later authorized design/Construction.

**Delivery-allocation publication:** The 25-file phase-aware package was published on existing PR #8 through xiaolonglin1124-bit. Byte-for-byte comparison at f5ee67fad2e003bd3900cf58d6e01cd4c70cee6d found zero mismatches; all eight publication commits use that account. The retained feature catalog and current-MVP acceptance are consistent. At that earlier checkpoint, the revised gate was pending. The minutes and later actual approval are now incorporated; no Construction is authorized.

**Earlier publication checkpoint:** The 25-file corrective package was published through the verified xiaolonglin1124-bit browser session in eight commits on the existing PR #8 branch. Fetch and byte-for-byte comparison at remote c1202512668fea2d22d0154b466b830bae1174c6 found zero mismatches; all eight commit authors are xiaolonglin1124-bit. This state/audit/checklist follow-up records that observed result and remains review-only. No new branch/PR, Ready transition, merge or prototype integration. Other-account command-line/connector credentials were not used for writes. At that earlier checkpoint, observed PR metadata was #5–#7 Draft and #8 non-Draft; all were unmerged and revised-artifact approval was pending.

**Meeting details:** November 23, 2026, 10:00–10:10 AM EST (America/New_York), on Zoom, with Lawrence Granda Zarzuela, Jiaxin (Iris) Li, Xiaolong Lin, Safiullah Safdariyan and Chloe Wang. [Iris's original and expanded minutes](inception/reviews/meeting-minutes-2026-11-23.md) are incorporated. The [expanded record](https://github.com/lawrencegranda/INFO-5940-project/pull/8#issuecomment-7119034325) adds fragmented course information, changes/version history, exam-week workload, a dedicated course workspace and the rationale for LLM-supported retrieval and questions. Product scope remains Ask + local MCP; the meeting's direction is separate from the revised-artifact approval.

**Historical November handoff:** Inception integration into `main` is complete through PRs #8 and #10, and the final README is merged through PR #11. After this documentation follow-up is merged, Iris and Chloe perform the final incognito check and Lawrence submits the repository URL on Canvas under Issue #9. The actual approval remains recorded in [the review gate](inception/reviews/step2-approval.md). Final model selection, runtime benchmarks and proposed module-lead acceptance remain future work; they do not reopen the approved Inception gate.

**Handoff:** Corrected Inception is complete through Units Generation and integrated into `main`. PR #8 included the commits from PRs #5–#7, PR #10 merged the candidate into `main`, and PR #11 merged the final README. The November 24 stop is historical. On 2026-12-03 there was no open Construction PR and no remote Construction branch, so work continues on local `construction/01-functional-design` from `main`. Final verification/submission remain under Issue #9. The prototype remains separate.

**Construction resumption (2026-12-03T22:34:24Z):** Lawrence is the workflow driver for this session. He stated that the team agreed to the module assignments and that he owns M-03 API and Workflow and M-04 Evidence Store. The written record is the December 3 class agreement in `aidlc-docs/construction/plans/construction-resumption-questions.md`. No open pull requests were present. Remote branches did not include a Construction branch. Prototype branches `prototype/local-course-copilot` and `safi/prototype-improvements` are separate from this workflow.

**Functional Design plan (2026-12-03T22:40:53Z):** The M-03/M-04 contract plan and questions are in `aidlc-docs/construction/plans/u-01-functional-design-plan.md`. Team review is open. Artifacts, application code, commits, and pushes are stopped.

**Historical Ready handoff (2026-11-23T22:56:30Z):** PRs #5, #6 and #7 were changed from Draft to Ready through xiaolonglin1124-bit; #8 was already non-Draft. At that checkpoint, the PR descriptions linked the revised-artifact approval and planned integration sequence, and GitHub metadata reported all four unmerged and mergeable. The 26-file approval/status publication at `2b8a9eef52e8a9e1c23a6fa6c6f7a615bbd42994` matched the checked local files and preserved the audit prefix. Step 2 was complete and Step 3 was pending at that time; the completed integration is recorded above.

## Post-integration Canvas attachment correction

- [x] Confirmed the #54 failure shape on the existing U-01 capture flow and checked current `main` at `9b83714`.
- [x] **Code Generation Part 1 approval** — Iris approved the [Canvas attachment download plan](construction/plans/canvas-pdf-download-code-generation-plan.md) and requested coverage for opened and embedded PDFs.
- [x] **Code Generation and local verification** — Added the Canvas preview fallback. Typecheck, both builds, 879 tests and four isolated Chromium capture checks passed.
- [x] **Live PDF download check** — Iris reported successful browser PDF downloads. Individual retest results for the original two files were not specified.

- [x] **Five-path PDF capture follow-up** — Local verification passed for Canvas and Gradescope attachment fixtures, Canvas and generic PDF embeds, and online and local PDF viewer tabs. The Chromium popup smoke test checks stored bytes and search.
- [x] **Follow-up independent reviews** — The independent reviews are recorded in the audit, most recently on `d803b59`, which found no high or critical issue and whose two medium and seven low findings are fixed below. The live check of the original Canvas syllabus and Assignment 2 attachments, the Gradescope attached-PDF flow, an embed, an online PDF, and a local PDF tab completed on the handoff build (see the final item).
- [x] **Office history and popup border** — This page has no border. Canvas Office files share one history across links. PDF history no longer depends on a short prefix check. An extra Canvas query still names the file, and a format export stays separate. Lawrence accepted that already-split documents stay split and old binary .doc files do not join across links.
- [x] **Merge-review fixes** — Excel layout stops at column XFD and at 200,000 laid-out cells, and says so when it stops. An older Office copy shows that copy's text, including after extraction finishes. An opened Canvas PDF uses the same file address as its link. A Word file does not join an earlier spreadsheet or plain zip.
- [x] **Second merge-review fixes** — Excel's cell and text budget is shared by every sheet, and a cell past that budget is left out. A partial reading copy is shown on the file page and stays out of Ask. The page says when the reading copy stops early. Slides follow the deck order. Only a real ZIP member name counts as Word, Excel, or PowerPoint. A lookalike path on another site is not treated as Canvas.
- [x] **Third merge-review fixes** — A repeated PowerPoint slide is read once, and a slide past the text limit is left out. An out-of-order Excel cell is left out instead of shrinking the size limit. The file page waits for the selected copy's reading. An opened Canvas PDF is looked up under its saved address. Two format exports of one Canvas file stay two rows.
- [x] **Fourth merge-review fixes** — A Canvas site on the school's own address keeps one history after the link is saved. Single-quoted spreadsheet markup is read. The page tick returns when a local PDF tab becomes a web page. A hidden file name does not replace the visible one.
- [x] **Fifth merge-review fixes** — A school's Canvas address is stored with the extension, so the popup and a restarted worker use the same file address. A self-closing Word text run stays empty. A spreadsheet cell with no address after column Z keeps its place.
- [x] **Sixth merge-review fixes** — A web address that only starts with "canvas." does not share one file history. Cornell's Canvas address and Instructure addresses still do. An empty spreadsheet text run is skipped. Save stays available when a web tab becomes a local PDF after This page was unticked.
- [x] **Maintained Office readers** — Word is read with Mammoth and Excel with ExcelJS. Slides stay with the existing reader. An empty shared-string slot keeps later cells in place. A remembered school Canvas page lists one file once. A local PDF drops a slow lookup from the previous page.
- [x] **Reader-swap review fixes** — Every part of a Word or Excel file counts toward the size cap, including styles and comments. A spreadsheet merge is not expanded in memory, and a merged heading is written once. A school Canvas page is remembered from the live page, before cleaning removes the header. Word headings stay on their own line, and an encoded character is decoded once.
- [x] **Second reader-swap review fixes** — Two download links for one Canvas file stay one row, and a denied link is followed by the next link. A line break inside a Word link stays a line break. Spreadsheet rows that do not number themselves keep their order.

- [x] **Final reader and capture follow-up** — Canvas keeps the selected file's original preview route behind its download routes and rejects viewer HTML. Excel accepts spaces around row, cell, and merge reference attributes while retaining column limits. The document page shows the reading limit even when zero text was saved. Word and Excel preflight checks release each checked archive member before the next. Node 22 typecheck, 965 tests, both builds, and eight Chromium popup checks passed.

- [x] **Live test feedback recorded** — Lawrence reported working Ed announcement and Canvas grades, download and link capture. The follow-up fixes the Canvas preview duplicate and delayed sidebar refresh after Inbox course creation.
- [x] **Fourteenth review fixes** — No high or critical finding remained. Row names come from the link's own row only. A partial read stops after one attempt and keeps its reason. A failed read exposes its reason on the file page. A large Office original is classified from its central directory. Office detection makes one pass. The save-request validator accepts an absent page tick, and the audit prefix is byte-exact append-only again. Node 22 typecheck, 971 tests, both builds, and eight Chromium popup checks passed.
- [x] **Shared size budget** — One constant now defines the save limit: an 11 MB file whose base64 form fits the library's 16 MB request body. The popup refuses a larger file before buffering it and says so plainly. Node 22 typecheck, 972 tests, both builds, and eight Chromium popup checks passed.
- [x] **Saved file names and one PDF rule** — A Canvas PDF is listed by the name the popup showed, such as "Syllabus.pdf", instead of "Canvas · download": a web place carries the name beside its address, and a later save without a name keeps it. One shared PDF check accepts a header anywhere in the first kilobyte for the extension, the library, and the extractor, so a file the reader accepts is never refused as "not a PDF". Node 22 typecheck, 975 tests, both builds, and eight Chromium popup checks passed, with the browser suite asserting the saved Canvas file keeps its name.
- [x] **Bounded reads and visible failures** — A response body is read in chunks and cancelled at the 11 MB budget, so a chunked file cannot fill memory. A recorded file name is never overwritten by a later save. The real file name wins whichever Canvas link states it, both orders. A name recorded on a newer place beats a legacy address guess. PDF MIME types are checked consistently. A later page failing no longer hides pages already read. Node 22 typecheck, 984 tests, both builds, and eight Chromium popup checks passed; every new test was confirmed to fail without its fix.
- [x] **Cancel safety and the last name edges** — A local file's own name beats an older Canvas address. A name without an extension beats a bare "Download" in either link order. The bounded reader cancels without waiting, cancels a body it refuses on a declared length, and always releases the lock. Node 22 typecheck, 991 tests in 83 files, both builds, and eight Chromium popup checks passed; every new test was confirmed to fail without its fix.
- [x] **Label quality, read deadline, page size** — A real file name beats a bare URL segment in either link order. A site-wide header cannot name a download. A download that stalls ends with a stated reason instead of a popup that never finishes. An oversized page is refused with a plain reason instead of an opaque HTTP 413. Node 22 typecheck, 996 tests in 83 files, both builds, and eight Chromium popup checks passed; every new test was confirmed to fail without its fix.
- [x] **Live acceptance on the handoff build** — Passed by Lawrence on `f89f1c9`: Gradescope grades and PDFs; Canvas grades, Word documents, Excel spreadsheets, and PDFs; and EdStem PDFs and announcements. AI-side checks on the same commit: Node 22.23.3 typecheck, 996 tests in 83 files, both builds, and all eight Chromium popup checks.
- [x] **PR #60 merged and post-merge verification** — Merged into `main` with merge commit `bb29e83` on 2026-12-15T15:28:58Z. Post-merge verification on `bb29e83`: Node 22.23.3 `npm run typecheck`, `npm test` (83 files, 996/996 tests), `npm run build:ui`, `npm run build:extension`, and `npm run smoke:pdf-capture` (8/8 Chromium checks) all passed. AI-DLC state, audit, Build and Test summary, and READMEs reconciled.
