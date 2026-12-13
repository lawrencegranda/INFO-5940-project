# Course Copilot final video script

For team review. The presentation comes first, followed by the recorded app demo. Both parts use a fictional course and the same assignment. Teammates record the voice-over after the screen takes. The screen directions are for whoever runs the capture, including an agent.

**The story.** It’s Sunday. You’re planning the week, and your syllabus and a discussion post give you two different dates for Assignment 2. The instructions for what to submit are in a third place. Follow that assignment from the original pages to a decision the student can explain.

The times are targets. Each part has its own clock.

## Part 1 · Presentation · 6:10 target

### P1 · 0:00–0:35 · What goes on my calendar?

**Screen.** Show three windows or excerpts from the fictional course. The syllabus says December 15, the discussion announcement says December 18, and the assignment handout has the submission instructions. Put the two dates side by side before showing the product name.

**Say**

It’s Sunday night and I’m trying to figure out what’s due this week. My syllabus says Assignment 2 is due on the fifteenth. There’s a discussion post that says the eighteenth. The instructions for what I actually have to turn in are in a separate PDF. I can find all three, but I have to put the story together myself. We built Course Copilot for that moment.

### P2 · 0:35–1:25 · Why this problem is worth solving

**Screen.** Show the same three sources coming together in the DATA 2100 course library. Briefly show the result with a source card, then return to the explanation.

**Say**

We were thinking about students who juggle several classes. Each course has its own setup. One instructor updates the assignment page. Another posts an announcement, and last month’s syllabus is still the first PDF you find. Even if you remember seeing an update, you might spend ten minutes trying to figure out where it was. Our idea was to give each course a place for the pages and files you decide to save. Then if you ask a question, you can see the passage behind the answer. You can go back and read it yourself, which matters a lot when the answer is a deadline.

### P3 · 1:25–2:43 · Where we use the model

**Screen.** Reveal the path one step at a time. Chrome capture and file import lead to a local library. Text search finds course passages. Ollama drafts the answer. The app checks the citation references and displays the saved excerpts.

**Say**

A keyword search is handy when I know there’s a handout that mentions figures. It’s a different job when I have two documents open and want to know what changed. The syllabus might say “due,” and the announcement might say “moved.” The language model can read the relevant passages together and explain what the two sources say. The rest of the work happens in the app. The Chrome extension saves the page you choose. Our TypeScript app runs on Node and uses SQLite for the local library and its text index. When you use Ask, it searches inside the selected course and hands passages to an Ollama model on the laptop. The app checks that the references the model returns are among the passages it received. Then it displays the actual excerpts, so you can check the model’s reading. We treated that as one unit of work because the student needs the whole path, from saving a page to opening the source.

### P4 · 2:43–3:58 · What we built and what we changed

**Screen.** Show the path that shipped, then two sample assignments using the same template. Show that both documents can stay visible in the course. Display PR #45 in a small reference on the slide.

**Say**

What we have today is a library for saved web pages and files with readable text. You can find them by course, see dates pulled from what you saved, compare sources, and ask a question with citations. We left scanned-page OCR and media transcription for later. We also changed part of the design during review. We had been looking at how to automatically combine documents that seemed almost identical. Then we tried examples where a short page repeats a section of a longer syllabus, or two homework sheets share a template. They scored as very similar even though students might need both. We ended up flagging files for review and keeping both searchable. That was a smaller feature than the one we first discussed. It made more sense once we saw what could disappear from search.

### P5 · 3:58–5:35 · What AI-DLC was like to use

**Screen.** Show the phase names with a small trace from the design decision to the review and the regression tests. Use a short public-safe excerpt or summarize the decision on a slide. This is proposed first-person wording for the team to confirm.

**Say**

The useful part of AI-DLC was being able to find the decision we’d made and see why we’d made it. When the duplicate cases came up, we could point to the design and then add tests for those exact cases. That made the review easier. We were talking about two files that a student could lose track of, which was a much better conversation than trying to agree on a number in the abstract.

Next time I’d run a few student tasks much earlier. I’d save a syllabus, save an update that disagrees with it, and give someone else the laptop. What do they click? Can they tell which document came from where? Does the answer give them enough to make a decision? We would learn more from that half hour than from another pass on parts of the plan.

One thing I’d change about the framework is how it handles small changes during Construction. I’d like a shorter review for a decision inside a unit the team has already approved. Show me what changed, why, and which test covers it on one page. I’d still want everyone to see the decision. Right now that conversation can end up spread across a plan, a pull request, and the audit log.

### P6 · 5:35–6:10 · Start the walkthrough

**Screen.** Back on the synthetic course material, zoom in on the original date. Switch to the product capture on the teammate’s laptop.

**Say**

Let’s try it with the assignment from the beginning. The syllabus already exists, there’s an update in a different place, and I still need the handout to find out what to submit. We’ll put the files in one course, see what the app does with the two dates, and ask the same question we started with.

## Part 2 · Product demo · 6:30 target

### D1 · 0:00–0:38 · Start with the three separate sources

**Screen.** On the recording laptop, show the open sample syllabus and announcement in separate Chrome tabs. Hold long enough to read both dates. Show the PDF handout title. Use plain fictional course pages so each source is recognizable without displaying a real student account.

**Say**

Here’s our sample course. The syllabus says Assignment 2 is due December fifteenth. On the course discussion page, the instructor writes that it moved to the eighteenth. I still need the PDF to check what to hand in. I’ll save the pages from Chrome and bring in the PDF I already have.

### D2 · 0:38–1:29 · Capture the two pages and import the PDF

**Screen.** Open the extension on the syllabus, choose DATA 2100, click Save, and hold on the result. Cut to the same workflow on the announcement. In the local app, go to **Import**, select the text-readable PDF, choose DATA 2100, and complete the import. Capture each success state in its own take.

**Say**

On the syllabus page I open the Course Copilot extension, choose DATA 2100, and save it. I do the same on the discussion post, so the original date and the update land in the same course. For the handout, I already have the PDF. I go to Import in the app and file it under DATA 2100 as well. Those are the three pieces I’d otherwise be switching tabs to find.

### D3 · 1:29–2:17 · Find the handout by something inside it

**Screen.** Start from the processed course. Open **Files** and use **Search names and text** for `figures`, a word in the PDF text and absent from its title. Open the match and stop on the PDF instruction. Show another course in the course list only if it is safely seeded and the navigation adds context.

**Say**

I remember that the handout said something about figures, so I search for “figures” inside DATA 2100. The file name is just “Assignment 2 handout.” The match comes from the words in the PDF. I open the saved copy and can see the instruction in context. It says to submit one PDF with the write-up and two labeled figures.

### D4 · 2:17–3:05 · Compare the two deadlines

**Screen.** Clear the file search and return to the course view. Open the Assignment 2 callout using **Compare files**. Hold on the two dates, then each source excerpt. If a same-URL recapture has been verified on the submission build, include a brief look at **Saved copies** here. Use ordinary source comparison for the main take.

**Say**

Back in the course, Assignment 2 shows up with two dates. I can open Compare files and see which file gave each date. The syllabus still says the fifteenth, which explains why I had that date written down. The other source is the discussion post. The course page lets me look at both before I change anything on my calendar.

### D5 · 3:05–3:43 · Ask the question

**Screen.** Open **Ask**, select DATA 2100, enter the exact rehearsal prompt below, and submit once. If Mochi is present on the submission build, hold on the real waiting card for a couple of seconds. Let the animation sit under the narration or in a short quiet beat. Use the regular waiting state if that build lacks Mochi.

**Say**

I’m going to ask what the files say about the deadline and which source says it moved. This is where the local model does its part. Course Copilot retrieves passages from DATA 2100, and Ollama uses those passages to write the answer.

### D6 · 3:43–4:45 · Read the answer and open its source

**Screen.** Start on the real generated answer. Hold on the answer and the source card long enough to read both. Click **Open your saved copy** for the announcement. Frame the line that says “moved from December 15 to December 18, 2026.” If the generated answer describes both dates, leave that wording visible.

**Say**

The answer has the dates from the saved materials. I want to see where the eighteenth came from, so I open the saved discussion post from its source card. The post says that Assignment 2 moved from December fifteenth to December eighteenth. That’s the sentence I was looking for. I can go back to the source later and read exactly what the instructor wrote, including whether anything else in the assignment changed.

### D7 · 4:45–5:39 · Check what I need to do

**Screen.** Bring the announcement and the PDF instruction back in two short takes. Show the related file list as a final orientation shot. For a verified **Saved copies** recording, show the newest and an earlier capture on the same document in place of the file-list shot.

**Say**

At this point I have the date from the announcement and the submission format from the handout. I’d put the eighteenth on my calendar and turn in one PDF with the write-up and two labeled figures. If there’s another update next week, I have a place to save it and a way to check it against what I already have. The course view only reflects the material I’ve actually saved.

### D8 · 5:39–6:14 · Read the same library from Codex, if rehearsed

**Screen.** Open Codex CLI with the Course Copilot MCP server connected to the same synthetic library. Show a successful read from the course and one returned excerpt, with the terminal zoomed for reading. Cut this entire beat if a teammate prefers to keep the demo in the app, or if the final-build MCP take doesn’t work end to end.

**Say**

The library also has a read-only connection for Codex. I can ask Codex to look up Assignment 2 in DATA 2100, and it can fetch the passage from that same saved announcement. That’s a separate way to read the library. The Ask screen we just used runs its own local model through Ollama.

### D9 · 6:14–6:30 · End on the evidence

**Screen.** End with the saved announcement sentence and its source title. If D8 is cut, join this directly after D7 and aim for 5:55.

**Say**

We started with three pieces of an assignment in three places. Now I know what I’m submitting and why the date on my calendar is different from the date on the syllabus.

## Capture notes and review choices

| Before the take | What to prepare or check |
| --- | --- |
| Course and syllabus | Create DATA 2100. Use a synthetic syllabus page with the title “DATA 2100 syllabus” and the sentence “Assignment 2 is due December 15, 2026.” |
| Announcement | Use a separate synthetic discussion page titled “DATA 2100 instructor announcement.” Include “Assignment 2 was moved from December 15 to December 18, 2026.” and “The rubric is unchanged.” The page is the evidence for the student’s decision. The library can show both dates when publisher authority is unverified. |
| Handout | Use a text-readable PDF named “Assignment 2 handout.pdf.” Include “For Assignment 2, submit one PDF with your write-up and two labeled figures.” Keep “figures” out of the file title so that shot proves text search. |
| Clean state | Record on a teammate’s laptop running the intended submission build. Use a clean demo library and synthetic sources throughout. For the capture takes start with the page unsaved. For browsing, start from the same course with all three files indexed. |
| Ask | Start the local model before recording. Paste “What do my files say about the deadline for Assignment 2? Which source says it moved?” Check that the app returns a generated response, cites the announcement, and opens its saved copy. Check the real response for wording or stray passage IDs before recording. If it describes uncertainty, keep that visible and use the source to explain the student’s choice. |
| Date comparison | Look for the two saved dates and their separate sources in **Compare files**. If recording after both dates have passed, move the example to a future week and update every occurrence in the fixture and voice-over. |
| Saved copies | If the team wants this shot, recapture a changed version from the same sample URL and confirm the earlier capture still opens. Keep that example separate from the syllabus and announcement so it does not muddy the deadline comparison. |
| Mochi | A visual during the actual wait in D5, optional on the answer transition. Zero voice-over about it. Check the submission build includes [PR #47](https://github.com/lawrencegranda/INFO-5940-project/pull/47) before planning the shot. |
| MCP | Confirm the final-build take against the same sample library. Try “Use Course Copilot MCP to find the DATA 2100 Assignment 2 update and fetch the exact passage that says the deadline moved.” Hold on the tool result. |
| Timing | Time a read by each speaker. Capture screen clips separately with a short hold on each result. Keep the moment Ask actually returns and trim only the excess waiting. Allow enough time to read both the answer and the source. Both edited parts need to land between 5 and 7 minutes. |

For team review, the open editorial choices are whether to keep the short MCP take, whether saved-copy history earns a shot, and who wants to tell the AI-DLC story in their own words.

References for the team. [Final project checklist](final-project.md) · [Canvas handout and rubric](https://canvas.cornell.edu/courses/91792/assignments/1036183) · [Duplicate handling review](https://github.com/lawrencegranda/INFO-5940-project/pull/45)
