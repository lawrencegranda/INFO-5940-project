# Course Copilot final video script

For team review. The presentation comes first, followed by the app demo. Teammates record the voice-over after the screen takes. The screen directions are for whoever runs the capture, including an agent.

**The story.** It’s Sunday night. The syllabus and a discussion post give you two different deadlines for Assignment 2. The submission instructions are in a third place. Follow the assignment from those three sources to a date you can put on your calendar.

Each part has its own clock. Times are edit targets.

## Part 1 · Presentation · 6:22 target

### P1 · 0:00–0:35 · What goes on my calendar?

**Screen.** Show three excerpts from the fictional course. The syllabus says December 15, the discussion announcement says December 18, and the assignment handout has the submission instructions. Put the two dates side by side before showing the product name.

**Say**

It’s Sunday night and I’m trying to figure out what’s due this week. My syllabus says Assignment 2 is due on the fifteenth. There’s a discussion post that says the eighteenth. The instructions for what I actually have to turn in are in a separate PDF. I can find all three, but I have to put the story together myself. We built Course Copilot for that moment.

### P2 · 0:35–1:25 · Why students need the sources together

**Screen.** Show the three sources coming together in the DATA 2100 course library. Briefly show a source card with a readable excerpt.

**Say**

We were thinking about students juggling several classes. Each course has its own setup. One instructor updates the assignment page. Another posts an announcement, and the syllabus you downloaded in September is still sitting in your Downloads folder. Even if you remember seeing the update, you may have to open a few tabs to find it again. We wanted one place per course for the pages and files you decide to save. When you ask a question, you can go back to the passage the answer came from. For a deadline, I want to see that sentence before I change my calendar.

### P3 · 1:25–2:42 · What happens when you save or ask

**Screen.** Build the diagram in two passes. First, show a web page or PDF feeding the local SQLite library and yielding dates linked to excerpts. Then show Ask retrieving passages from the courses the student selected, sending them to Ollama, and displaying citations. Add a small loop from Ollama back to the app for an extra read.

**Say**

When I save a page or PDF, the app extracts the text and indexes it locally. It also looks for facts like due dates. Rules can pick up a date written plainly, and the local model can draft additional facts from the text. We keep the passage with each fact so I can check where the date came from. The app is written in TypeScript, runs on Node, and uses SQLite for the local library and text index.

Ask starts by finding relevant passages in the courses I selected. Then it sends those passages to Ollama. If the model needs more, it can request another search or a read of the saved text. Our app runs that read and keeps it inside the selected courses. Before displaying a citation, the app checks that it points to a passage the model was actually given. The student gets the saved excerpt alongside the answer.

### P4 · 2:42–4:22 · What the real-model tests changed

**Screen.** Show what shipped for readable files and show OCR and transcription as later work. Then show two small benchmark panels. In the original Qwen comparison, the first harness scored **0/7**, the custom harness with retrieval before generation scored **7/7**, and native Ollama tools and LangGraph each scored **5/7**. Show the later PR #32 Qwen recheck separately as **6/7**, with a note about missing the second page. End on the two similar-looking homework sheets from PR #45.

**Say**

We shipped the saved library and answers with sources for pages and files we can extract text from. Scanned-page OCR and media transcription stayed on the list for later. Early on, our multi-course Ask passed the automated checks but got zero out of seven answerable questions right in Xiaolong’s real-model run. We looked at what the model was getting. It could start with no passages and get the wrong idea about which courses were selected.

We changed Ask so our app finds the first set of passages. In one comparison with the same Qwen model, that custom path got seven out of seven. Native Ollama tools and LangGraph got five each. Both missed questions when the model skipped the tool call. We kept retrieval in the app so the model starts with something to read. In a later run it got six out of seven. One question needed evidence from a second page that the model missed. A citation can point to a real passage and still leave something out, so we show the excerpt under the answer.

We made a similar call with duplicate files. Two assignments using the same template can look almost identical. We keep both searchable and flag them for review.

### P5 · 4:22–6:02 · Where AI-DLC helped and where it got messy

**Screen.** Show an approval in the design plan, two parallel PRs, and a brief audit reconciliation example. Use short, public-safe excerpts. The second and third paragraphs draw on Lawrence’s reflection, so give him first choice to narrate them in his own words.

**Say**

The approval steps helped early on. We had to agree on what saving a file meant before people started building the library, the extension, and the screens. The record came in handy later, too. When the duplicate tests showed that two different assignments could get combined, we could point to the original decision and explain why we were changing it.

I can see AI-DLC working well when one person is prototyping or the team is handing work off in order. Once we had parallel PRs, several of us were working off the same plan and writing to the same audit log. At merge time we had to reconcile who changed what and keep everyone’s approvals in the record. Once the app was running, I got more out of opening the browser and trying a student task. The live checks showed us things the automated tests hadn’t caught, like Ask coming back without a usable answer.

Next time I’d keep the design approvals and start testing those user flows earlier. I’d also give each branch its own audit entries and combine them when it merges. For a small change inside an approved design, I’d put the reason and the test together so the team can review it in one place.

### P6 · 6:02–6:22 · Hand off to the demo

**Screen.** Return to the syllabus and discussion post. Switch to the teammate’s laptop capture.

**Say**

Let’s go back to Assignment 2. I want the date I should put on my calendar and the instructions for what to hand in. I’ll start with the same three files we showed at the beginning.

## Part 2 · Product demo · 6:30 target

### D1 · 0:00–0:27 · Start with the three separate sources

**Screen.** On the recording laptop, show the sample syllabus and announcement in separate Chrome tabs. Hold long enough to read both dates. Show the PDF handout title. Use the fictional course pages throughout.

**Say**

Here’s the syllabus with December fifteenth. The instructor’s post says Assignment 2 moved to the eighteenth. The PDF has the submission instructions. I’ll save both pages from Chrome and import the PDF I already have.

### D2 · 0:27–1:17 · Capture the two pages and import the PDF

**Screen.** Open the extension on the syllabus, choose DATA 2100, click Save, and hold on the result. Cut to the same workflow on the announcement. In the local app, go to **Import**, select the text-readable PDF, choose DATA 2100, and complete the import. Capture each success state in its own take.

**Say**

On the syllabus page I open the Course Copilot extension, choose DATA 2100, and save it. I do the same with the discussion post. For the handout, I open Import in the app and choose DATA 2100 again. Now both dates and the submission instructions are in the same course.

### D3 · 1:17–1:47 · Find the handout by something inside it

**Screen.** Start from the processed course. In **Files**, use **Search names and text** for `figures`. Open the match and stop on the PDF instruction.

**Say**

I remember there was something about figures, so I search for “figures.” The file is called “Assignment 2 handout.” The match comes from the text inside the PDF. I can open the saved copy to read the full instruction.

### D4 · 1:47–2:34 · Compare the two deadlines

**Screen.** Clear the search and return to the course view. Open Assignment 2 via **Compare files**. Hold on the two dates and their separate excerpts. Keep both sources visible.

**Say**

In the course view, Assignment 2 has two dates. Compare files shows me where each date came from. The fifteenth is still in the syllabus. The other date comes from the announcement. I can see what led to the discrepancy before I change anything on my calendar.

### D5 · 2:34–3:15 · Ask what to submit

**Screen.** Open **Ask**, select DATA 2100, enter the single-course prompt below, and submit. Briefly hold on the real waiting card. If the build has Mochi, the character stays in this shot. Keep the real transition when the answer returns.

**Say**

Here’s what I’d actually ask. “What should I submit for Assignment 2?” Course Copilot looks up the saved passages in DATA 2100. Ollama uses those passages to put the answer together.

### D6 · 3:15–4:23 · Check the answer against the handout

**Screen.** Start on the generated answer. Hold on the submission format and the quoted PDF passage. Click **Open your saved copy** for the handout, pause on the full instruction, then return to Ask. Preserve any uncertainty the model displays.

**Say**

The answer links to the handout. It says to submit one PDF with the write-up and two labeled figures. I can read the excerpt here or open the saved PDF to see the full instruction. Now I’ll check which deadlines go on my calendar.

### D7 · 4:23–5:22 · Plan the week across two courses

**Screen.** Back in **Ask**, open the course picker and select **All courses (2)**. Use a recording library that contains only DATA 2100 and CS 2200. Show **All courses** and submit the two-course prompt below. Hold on the generated result with separate evidence for both courses. Keep the course labels visible. Open the saved instructor announcement and hold on the line that moves the deadline from the fifteenth to the eighteenth.

**Say**

I’ve also got a lab this week. I’ll switch to All courses so Ask can read DATA 2100 and CS 2200 together. I want to see when Assignment 2 is due in DATA 2100 and when Lab 3 is due in CS 2200. The answer puts the lab on the sixteenth and the assignment on the eighteenth. I can see the lab schedule under one course and the discussion announcement under the other. I’ll open the saved announcement to confirm that the instructor moved the deadline from the fifteenth to the eighteenth.

### D8 · 5:22–6:15 · Open the same evidence from Codex

**Screen.** Open Codex CLI with Course Copilot MCP connected to the same synthetic library. Run the prompt below and hold on the returned announcement excerpt. Zoom the terminal so the excerpt and tool name can be read. Keep this shot in the main cut.

**Say**

We also wanted students to be able to use an assistant they already have. This is Codex CLI connected to the same Course Copilot library. It searches DATA 2100 through our read-only MCP tools and fetches the passage from the announcement. The local Ask screen runs through Ollama. This is Codex reading the same saved evidence through a separate connection.

### D9 · 6:15–6:30 · Put the dates on the calendar

**Screen.** End on the saved announcement and the handout. Give the December 18 line a clean final hold.

**Say**

I’d put the eighteenth on my calendar and submit one PDF. If that date changes again, I know which source I need to check.

## Optional screen shots · 25 seconds total

- **Saved copies and duplicate review · up to 12 seconds after D4.** Use two brief shots if both work on the recording build. Reopen an earlier saved copy after recapturing an edited page at the same URL. Then show two different but similar handouts kept in the library and the review notice on the flagged file. Use the same course and separate sample documents so neither insert changes the assignment evidence.
- **Model-off fallback · up to 13 seconds after D7.** On a separate take with the same indexed files and the model unavailable, show **Passages that match** for the single-course question. Resume from the normal recording for Codex. Optional voice-over. “If Ollama is unavailable, I can still read the passages that matched my question.”

The base cut is 6:30. Both inserts together bring it to 6:55. Drop the inserts first if a speaker or a reading hold needs more time.

## Capture notes

| Before the take | What to prepare or check |
| --- | --- |
| DATA 2100 syllabus and announcement | Use a fictional syllabus with “Assignment 2 is due December 15, 2026.” The separate instructor announcement says “Assignment 2 was moved from December 15 to December 18, 2026.” and “The rubric is unchanged.” The app can list both dates when publisher authority is unverified. The announcement is what the student reads to make the decision. |
| DATA 2100 handout | Import a text-readable “Assignment 2 handout.pdf” with “For Assignment 2, submit one PDF with your write-up and two labeled figures.” Keep “figures” out of the title so the shot proves the search reached the PDF text. |
| CS 2200 schedule | File a separate synthetic schedule in CS 2200 with “Lab 3 is due December 16, 2026.” |
| Recording build | Use the agreed integrated build on a teammate’s laptop. Start Ollama before importing. Begin D2 with the DATA 2100 pages unsaved. Begin D3 through D8 with all four files processed. If recording after the demo dates, move the entire sample week together and update the narration. |
| Single-course prompt | “What should I submit for Assignment 2?” Confirm one PDF with the write-up and two labeled figures, with a citation to the handout. Open the actual saved PDF from the source card. |
| Two-course prompt | “When is Assignment 2 due in DATA 2100, and when is Lab 3 due in CS 2200?” Confirm December 18 for DATA 2100 and December 16 for CS 2200, with evidence from each course. Open the announcement’s saved copy to check the revised date. If the selected model misses, rehearse a clearer wording and update the script to match the actual take. |
| Codex MCP prompt | “Use Course Copilot MCP to search DATA 2100 for the Assignment 2 deadline update and fetch the exact passage from the instructor announcement.” Confirm the tool call and returned excerpt before recording. |
| Mochi | Visual only in the actual Ask wait. Check that the recording build includes [PR #47](https://github.com/lawrencegranda/INFO-5940-project/pull/47). |
| Timing and evidence | Time each speaker’s read. Record the beats separately and leave time to read the results. Recheck the exact prompts, visible answers, and citations on the final build, especially if the Ask hardening branch lands or the recording model changes. Keep each edited part between 5 and 7 minutes. |

**Rehearsal on December 13.** On shared Construction at `7a8c57d`, a temporary synthetic library and local `qwen3-vl:8b-instruct` answered both prompts with the expected dates and sources, including the imported PDF. The fallback returned saved passages when the gateway was unavailable. The MCP search and fetch tools returned the exact announcement excerpt. These checks ran through the app’s library and MCP handlers. The browser capture and Codex CLI takes are still for the recording laptop.

**Rehearsal after Ask hardening.** In Chrome on the post-#50 build with Mochi, local `qwen3-vl:8b-instruct` cited the PDF for the focused submission question and cited the instructor announcement and lab schedule for the two deadlines with All courses selected. The earlier single-course prompt combining a date and submission requirements returned a grounding note. The recording script now shows submission in D5–D6 and both dates in D7. Rehearse those takes again on the recording laptop.

References for the team. [Final project checklist](final-project.md) · [Canvas handout and rubric](https://canvas.cornell.edu/courses/91792/assignments/1036183) · [Ask benchmark](https://github.com/lawrencegranda/INFO-5940-project/blob/7a8c57d50b58c8861514d79870ea395bdcdd1d67/aidlc-docs/construction/u-01/code/ask-harness-benchmark.md) · [Ask hardening](https://github.com/lawrencegranda/INFO-5940-project/pull/50) · [Duplicate handling review](https://github.com/lawrencegranda/INFO-5940-project/pull/45)
