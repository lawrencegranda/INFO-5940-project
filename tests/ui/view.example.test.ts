import { describe, expect, it } from "vitest";
import { askCourseFromHash, askHref } from "../../src/ui/screens/Ask.tsx";
import {
  importedBefore,
  plainReason,
  askExamples,
  elapsedLabel,
  passagesByFile,
  passageWhere,
  quoteStart,
  dayLabel,
  documentName,
  formatTags,
  inboxGroup,
  jobKindLabel,
  newCourseId,
  jobView,
  originalView,
  parseTags,
  placeName,
  savedDates,
  searchableName,
  searchWords,
  snippet,
  assignCourseColours,
  courseColour,
  courseItems,
  courseShortName,
  dayHeading,
  howFar,
  itemName,
  longDay,
  nextDate,
  shortDay,
  siteName,
  weekTab,
  writtenIn,
  quoteExcerpt,
  type ItemClaim,
  type ItemResult,
} from "../../src/ui/view.ts";

const bytes = (text: string) => new TextEncoder().encode(text);

describe("job labels", () => {
  it("says a read file is ready to search, and keeps an omission note", () => {
    expect(jobView({ status: "succeeded", message: null })).toEqual({
      kindLabel: "Text",
      label: "Ready to search",
      tone: "done",
      reason: null,
      details: [],
      canRetry: true,
    });
    expect(
      jobView({ status: "succeeded", message: "Page 2 has no text layer and was not read." })
        .reason,
    ).toBe("Page 2 has only a picture of text (likely scanned), so it was not read.");
    expect(jobView({ kind: "summary", status: "succeeded", message: null }).label).toBe("Done");
    // Only a text read can be run again; a summary has nothing to redo.
    expect(jobView({ kind: "summary", status: "succeeded", message: null }).canRetry).toBe(false);
  });

  it("says waiting for pending", () => {
    const view = jobView({ status: "pending", message: null });
    expect(view.label).toBe("Waiting");
    expect(view.tone).toBe("waiting");
    expect(view.canRetry).toBe(false);
  });

  it("shows the library's reason and Try again for failed and unsupported", () => {
    const failed = jobView({ status: "failed", message: "The PDF is damaged." });
    expect(failed).toMatchObject({
      label: "Couldn't read",
      tone: "problem",
      reason: "The PDF is damaged.",
      canRetry: true,
    });
    const unsupported = jobView({
      status: "unsupported",
      message: "This file type cannot be read yet: PNG image.",
    });
    expect(unsupported).toMatchObject({
      label: "No text found",
      tone: "problem",
      reason: "This file type cannot be read yet: PNG image.",
      canRetry: true,
    });
  });

  it("never hides a failure without a reason", () => {
    expect(jobView({ status: "failed", message: null }).reason).toBe("The file may be damaged.");
    expect(jobView({ status: "unsupported", message: "  " }).reason).toBe(
      "Images and scanned pages can't be read yet.",
    );
  });

  it("shows an unknown status as it is, not as done", () => {
    expect(jobView({ status: "running", message: null })).toMatchObject({
      label: "Unknown status: running",
      tone: "problem",
    });
  });

  it("names each job kind, and an unknown kind by its id", () => {
    expect(jobKindLabel("text-read")).toBe("Text");
    expect(jobKindLabel("word-search")).toBe("Word search");
    expect(jobKindLabel("summary")).toBe("Summary");
    expect(jobKindLabel("meaning-search")).toBe("Meaning search");
    expect(jobKindLabel(undefined)).toBe("Text");
    expect(jobKindLabel("course-facts")).toBe("course-facts");
    expect(jobKindLabel("toString")).toBe("toString");
  });
});

describe("date labels", () => {
  it("formats a stored day without shifting it by time zone", () => {
    expect(dayLabel("2026-12-08")).toBe("Dec 8, 2026");
    expect(dayLabel("2026-01-01T23:59:00Z")).toBe("Jan 1, 2026");
  });

  it("says unknown for a missing or impossible date", () => {
    expect(dayLabel(null)).toBe("Unknown");
    expect(dayLabel(undefined)).toBe("Unknown");
    expect(dayLabel("")).toBe("Unknown");
    expect(dayLabel("yesterday")).toBe("Unknown");
    expect(dayLabel("2026-02-30")).toBe("Unknown");
  });

  it("gives the saved date, and the saved-again date only when it is a later day", () => {
    expect(savedDates({ firstSaved: "2026-12-01", lastConfirmed: null })).toEqual([
      { label: "Saved", value: "Dec 1, 2026" },
    ]);
    expect(savedDates({ firstSaved: "2026-12-01", lastConfirmed: "2026-12-01" })).toEqual([
      { label: "Saved", value: "Dec 1, 2026" },
    ]);
    expect(savedDates({ firstSaved: "2026-12-01", lastConfirmed: "2026-12-05" })).toEqual([
      { label: "Saved", value: "Dec 1, 2026" },
      { label: "Saved again", value: "Dec 5, 2026" },
    ]);
    expect(savedDates({ firstSaved: null, lastConfirmed: null })).toEqual([
      { label: "Saved", value: "Unknown" },
    ]);
  });
});

describe("original kinds", () => {
  it("shows a PDF, HTML, and text, and downloads anything else", () => {
    expect(originalView(bytes("%PDF-1.7\n..."))).toEqual({ kind: "pdf" });
    expect(originalView(bytes("<!doctype html><title>Week 1</title>"))).toEqual({
      kind: "html",
    });
    expect(originalView(bytes("Office hours move to Thursday."))).toEqual({
      kind: "text",
    });
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(originalView(png)).toEqual({
      kind: "download",
      reason: "This is a PNG image. Download it to open it.",
    });
  });

  it("treats an empty file as text, the way the library does", () => {
    expect(originalView(new Uint8Array())).toEqual({ kind: "text" });
  });
});

describe("tag text", () => {
  it("parses a typed line into clean, unique tags", () => {
    expect(parseTags(" exam ,  midterm  review,, exam ,")).toEqual([
      "exam",
      "midterm review",
    ]);
    expect(parseTags("")).toEqual([]);
  });

  it("formats tags as one line that parses back", () => {
    expect(formatTags(["exam", "midterm review"])).toBe("exam, midterm review");
    expect(parseTags(formatTags(["exam", "midterm review"]))).toEqual([
      "exam",
      "midterm review",
    ]);
  });
});

describe("inbox groups", () => {
  it("puts any failed or unreadable job first, then waiting, then ready", () => {
    expect(inboxGroup([{ status: "succeeded" }, { status: "unsupported" }])).toBe("attention");
    expect(inboxGroup([{ status: "failed" }, { status: "pending" }])).toBe("attention");
    expect(inboxGroup([{ status: "pending" }])).toBe("reading");
    expect(inboxGroup([{ status: "succeeded" }])).toBe("ready");
    expect(inboxGroup([])).toBe("ready");
  });
});

describe("new course ids", () => {
  it("makes a readable id from the name", () => {
    expect(newCourseId("INFO 5940: Applied ML", [])).toBe("info-5940-applied-ml");
    expect(newCourseId("数据科学 101", [])).toBe("数据科学-101");
  });

  it("never makes an empty, dot, or taken id", () => {
    expect(newCourseId("...", [])).toBe("course");
    expect(newCourseId("..", [])).toBe("course");
    expect(newCourseId("!!!", ["course"])).toBe("course-2");
    expect(newCourseId("CS 4780", ["cs-4780", "cs-4780-2"])).toBe("cs-4780-3");
  });
});

describe("file names (issue 14)", () => {
  it("uses the title first, then the first place, then Untitled file", () => {
    const web = { kind: "web", label: "https://canvas.example.edu/courses/1/files/9/syllabus%20v2.pdf" };
    expect(documentName({ documentTitle: " Syllabus ", places: [web] })).toBe("Syllabus");
    expect(documentName({ documentTitle: "", places: [web] })).toBe("syllabus v2.pdf");
    expect(documentName({ documentTitle: "", places: [{ kind: "local", label: "Week 3.pdf" }] })).toBe(
      "Week 3.pdf",
    );
    expect(documentName({ documentTitle: "", places: [] })).toBe("Untitled file");
    expect(documentName({ documentTitle: "" })).toBe("Untitled file");
  });

  it("names a web page with no file name by its address without https", () => {
    expect(placeName({ kind: "web", label: "https://canvas.example.edu/courses/1/files/456" })).toBe("Canvas file 456");
    expect(placeName({ kind: "web", label: "https://example.edu/" })).toBe("example.edu");
    expect(placeName({ kind: "web", label: "not a url" })).toBe("not a url");
  });

  // Step 12d: course-site pages by what they are, other pages by site and words.
  it("names course-site pages by kind and other pages by site and path words", () => {
    const name = (label: string) => placeName({ kind: "web", label });
    expect(name("https://canvas.cornell.edu/courses/87794/discussion_topics/1124595")).toBe("Canvas discussion 1124595");
    expect(name("https://canvas.cornell.edu/courses/87794/announcements/77")).toBe("Canvas announcement 77");
    expect(name("https://canvas.cornell.edu/courses/87794/files/16272113?module_item_id=3961447")).toBe("Canvas file 16272113");
    expect(name("https://canvas.cornell.edu/courses/87794/assignments/syllabus")).toBe("Canvas syllabus");
    expect(name("https://canvas.cornell.edu/courses/87794/pages/week-3-reading")).toBe("Canvas page: week 3 reading");
    expect(name("https://canvas.cornell.edu/courses/87794")).toBe("Canvas course home");
    expect(name("https://edstem.org/us/courses/123/discussion/456")).toBe("Ed discussion 456");
    expect(name("https://www.gradescope.com/courses/9/assignments/42")).toBe("Gradescope assignment 42");
    expect(name("https://example.edu/unfiled/handout-3")).toBe("example.edu · handout 3");
    expect(name("https://en.wikipedia.org/wiki/Signs_of_AI_writing")).toBe("en.wikipedia.org · Signs of AI writing");
    expect(name("https://c.example/a/Week%203.pdf")).toBe("Week 3.pdf");
    expect(documentName({ documentTitle: "My notes", places: [{ kind: "web", label: "https://canvas.cornell.edu/courses/1/discussion_topics/2" }] })).toBe("My notes");
  });
});

// Step 12b: the text reader's notes in plain words, addresses folded.
describe("plain reasons", () => {
  it("counts files inside a page and keeps their addresses as details", () => {
    expect(plainReason("45 embedded files were not read: https://a.example/1.gif, https://a.example/2.svg, https://a.example/3.png, and 42 more.")).toEqual({
      text: "45 images or files inside this page weren't read.",
      details: ["https://a.example/1.gif", "https://a.example/2.svg", "https://a.example/3.png", "and 42 more"],
    });
    expect(plainReason("1 embedded file was not read: /x.svg.")).toEqual({
      text: "1 image or file inside this page wasn't read.",
      details: ["/x.svg"],
    });
    expect(plainReason("3 bytes were not valid UTF-8 and are shown as \uFFFD. 2 embedded files were not read: /a.png, /b.png.").text).toBe(
      "3 characters couldn't be read and are shown as \uFFFD. 2 images or files inside this page weren't read.",
    );
  });

  it("passes any other note through unchanged and never invents one", () => {
    expect(plainReason(null)).toEqual({ text: null, details: [] });
    expect(plainReason("The file is password protected.")).toEqual({ text: "The file is password protected.", details: [] });
  });
});

// Step 12f: no year for this year's dates.
describe("dates this year", () => {
  it("leaves the year out only for the current year", () => {
    expect(dayLabel("2026-12-08", "2026-12-12")).toBe("Dec 8");
    expect(dayLabel("2025-12-08", "2026-12-12")).toBe("Dec 8, 2025");
    expect(dayLabel("2026-12-08")).toBe("Dec 8, 2026");
    expect(savedDates({ firstSaved: "2026-12-01", lastConfirmed: "2026-12-05" }, "2026-12-12")).toEqual([
      { label: "Saved", value: "Dec 1" },
      { label: "Saved again", value: "Dec 5" },
    ]);
  });
});

// Step 12a: files imported before, newest first, and where they went.
describe("imported before", () => {
  const local = (id: string, name: string, firstSaved: string | null, title = "") => ({
    id, documentTitle: title, firstSaved, places: [{ kind: "local", label: name }],
  });
  it("lists only imports, newest first, with their course or the inbox", () => {
    const files = importedBefore([
      { courseId: null, documents: [local("a", "Week 14 notes.txt", "2026-12-10"), { id: "w", documentTitle: "", firstSaved: "2026-12-12", places: [{ kind: "web", label: "https://x.example/" }] }] },
      { courseId: "info-5940", documents: [local("b", "Lecture 12.pdf", "2026-12-11"), local("c", "old.pdf", null, "Renamed by me")] },
    ]);
    expect(files.map((file) => [file.name, file.courseId])).toEqual([
      ["Lecture 12.pdf", "info-5940"],
      ["Week 14 notes.txt", null],
      ["Renamed by me", "info-5940"],
    ]);
  });
});

describe("word search", () => {
  it("finds words in any script, split by spaces and punctuation", () => {
    expect(searchWords("Midterm, week-3!")).toEqual(["midterm", "week", "3"]);
    expect(searchWords("期中考试")).toEqual(["期中考试"]);
    expect(searchWords("期中 复习，第三周")).toEqual(["期中", "复习", "第三周"]);
    expect(searchWords("Résumé ÉCOLE")).toEqual(["résumé", "école"]);
    // A decomposed accent matches the composed one.
    expect(searchWords("Cafe\u0301")).toEqual(["café"]);
    expect(searchableName("Cafe\u0301 Notes.PDF")).toBe("café notes.pdf");
    expect(searchWords("?!… ——")).toEqual([]);
  });

  it("marks a Chinese word in a snippet", () => {
    const parts = snippet("第十四周：期中复习在周四。", ["期中"]) ?? [];
    expect(parts.filter((part) => part.match).map((part) => part.text)).toEqual(["期中"]);
    expect(parts.map((part) => part.text).join("")).toBe("第十四周：期中复习在周四。");
  });

  it("cuts a snippet at spaces around the first match and marks every word", () => {
    const text = `${"lead ".repeat(30)}The midterm review is on Friday. ${"tail ".repeat(60)}`;
    const parts = snippet(text, ["midterm", "friday"]) ?? [];
    expect(parts[0]).toEqual({ text: "…", match: false });
    expect(parts.at(-1)).toEqual({ text: "…", match: false });
    expect(parts.filter((part) => part.match).map((part) => part.text)).toEqual(["midterm", "Friday"]);
    const joined = parts.map((part) => part.text).join("");
    expect(joined).not.toMatch(/\.…$/);
    expect(joined.startsWith("…lead")).toBe(true);
  });

  it("is null when no word is in the text", () => {
    expect(snippet("Office hours", ["midterm"])).toBeNull();
    expect(snippet("Office hours", [])).toBeNull();
  });
});

describe("course pages (Step 7)", () => {
  it("names items from subject keys and invents nothing (rule 19)", () => {
    expect(itemName("assignment-4")).toBe("Assignment 4");
    expect(itemName("project-check-in")).toBe("Project check-in");
    expect(itemName("ps-9")).toBe("Problem set 9");
    expect(itemName("problem-set-9")).toBe("Problem set 9");
    expect(itemName("hw-3")).toBe("Homework 3");
    expect(itemName("final-exam")).toBe("Final exam");
    expect(itemName("cs-lab-7b")).toBe("Cs lab 7b");
    expect(itemName("")).toBe("");
  });

  it("puts a day in This week, Next week, Later, or the past (rule 17)", () => {
    // Thursday, December 10. This week ends Sunday the 13th.
    const today = "2026-12-10";
    expect(weekTab("2026-12-09", today)).toBe("past");
    expect(weekTab("2026-12-10", today)).toBe("this");
    expect(weekTab("2026-12-13", today)).toBe("this");
    expect(weekTab("2026-12-14", today)).toBe("next");
    expect(weekTab("2026-12-20", today)).toBe("next");
    expect(weekTab("2026-12-21", today)).toBe("later");
    // On a Sunday, this week is today only.
    expect(weekTab("2026-12-13", "2026-12-13")).toBe("this");
    expect(weekTab("2026-12-14", "2026-12-13")).toBe("next");
  });

  it("words days the same way everywhere", () => {
    const today = "2026-12-10";
    expect(shortDay("2026-12-16", today)).toBe("Wed, Dec 16");
    expect(shortDay("2027-01-08", today)).toBe("Fri, Jan 8, 2027");
    expect(longDay("2026-12-18", today)).toBe("Friday, December 18");
    expect(longDay("Barton Hall 200", today)).toBe("Barton Hall 200");
    expect(dayHeading("2026-12-10", today)).toBe("Today");
    expect(dayHeading("2026-12-11", today)).toBe("Tomorrow");
    expect(dayHeading("2026-12-16", today)).toBe("Wednesday");
    expect(howFar("2026-12-16", today)).toBe("In 6 days");
    expect(howFar("2026-12-07", today)).toBe("3 days ago");
  });

  it("says where an item is written (rule 17)", () => {
    const canvas = { places: [{ kind: "web", label: "https://canvas.cornell.edu/courses/1" }] };
    const ed = { places: [{ kind: "web", label: "https://edstem.org/us/courses/6" }] };
    const local = { places: [{ kind: "local", label: "notes.txt" }] };
    expect(writtenIn([canvas])).toBe("Canvas");
    expect(writtenIn([canvas, canvas, ed])).toBe("Canvas and Ed");
    expect(writtenIn([local])).toBe("an imported file");
    expect(writtenIn([canvas, local, local])).toBe("Canvas and 2 imported files");
    expect(writtenIn([null])).toBe("a saved file");
    expect(siteName({ kind: "web", label: "https://school.instructure.com/x" })).toBe("Canvas");
    expect(siteName({ kind: "web", label: "https://www.example.edu/page" })).toBe("example.edu");
    expect(siteName({ kind: "local", label: "a.pdf" })).toBeNull();
  });

  it("names the six course colours by slot, and gives a short name (rule 16)", () => {
    expect([0, 1, 5, 6, 7].map(courseColour)).toEqual([
      "var(--course-1)",
      "var(--course-2)",
      "var(--course-6)",
      "var(--course-1)",
      "var(--course-2)",
    ]);
    expect(courseShortName("INFO 5940 Applied Generative AI")).toBe("INFO 5940");
    expect(courseShortName("cs4780 Machine Learning")).toBe("CS 4780");
    expect(courseShortName("Design Studio")).toBe("Design Studio");
  });

  it("keeps a course's colour and gives a new course the least-used one (rule 16)", () => {
    // First run: course order, one colour each.
    expect(assignCourseColours(["a", "b", "c"], {})).toEqual({ a: 0, b: 1, c: 2 });
    // A new course sorting first does not move the others.
    expect(assignCourseColours(["z", "a", "b", "c"], { a: 0, b: 1, c: 2 })).toEqual({
      z: 3,
      a: 0,
      b: 1,
      c: 2,
    });
    // A removed course frees its colour; its entry is kept.
    expect(assignCourseColours(["a", "c", "d"], { a: 0, b: 1, c: 2 })).toEqual({
      a: 0,
      b: 1,
      c: 2,
      d: 1,
    });
    // Past six, the least-used colour, lowest first.
    const seven = assignCourseColours(["a", "b", "c", "d", "e", "f", "g"], {});
    expect(Object.values(seven)).toEqual([0, 1, 2, 3, 4, 5, 0]);
    // A bad kept value is replaced.
    expect(assignCourseColours(["a"], { a: 9 })).toEqual({ a: 0 });
  });

  it("keeps every date the files give, and never picks one (rule 18)", () => {
    const claim = (subject: string, value: string, documentId: string): ItemClaim => ({
      subject,
      value,
      quote: `${subject} ${value}`,
      capturedAt: "2026-12-01",
      source: { documentId },
    });
    const results: ItemResult[] = [
      {
        kind: "conflict",
        subject: "assignment-4:deadline",
        claims: [claim("assignment-4:deadline", "2026-12-18", "ed"), claim("assignment-4:deadline", "2026-12-16", "syl")],
      },
      {
        kind: "applies",
        subject: "final-exam:exam-date",
        claim: claim("final-exam:exam-date", "2026-12-17", "syl"),
        agreeing: [],
        disagreements: [],
      },
      {
        kind: "applies",
        subject: "final-exam:exam-place",
        claim: claim("final-exam:exam-place", "Barton Hall 200", "syl"),
        agreeing: [],
        disagreements: [],
      },
      {
        kind: "applies",
        subject: "lonely:exam-place",
        claim: claim("lonely:exam-place", "Gates G01", "syl"),
        agreeing: [],
        disagreements: [],
      },
    ];
    const items = courseItems(results);
    expect(items.map((item) => item.key)).toEqual(["assignment-4", "final-exam"]);
    expect(items[0].dates.map((group) => group.value)).toEqual(["2026-12-16", "2026-12-18"]);
    expect(items[0].exam).toBe(false);
    expect(items[1].exam).toBe(true);
    expect(items[1].places.map((group) => group.value)).toEqual(["Barton Hall 200"]);
    expect(nextDate(items[0], "2026-12-17")).toBe("2026-12-18");
    expect(nextDate(items[0], "2026-12-19")).toBeNull();
  });
});

describe("quote excerpts (rule 18)", () => {
  it("shows the quote's own sentences that name the item and give a date", () => {
    const passage = "Assignments\nAssignment 4: due December 16.\nFinal project: due December 18.";
    expect(quoteExcerpt(passage, "assignment-4")).toBe("Assignment 4: due December 16.");
    expect(quoteExcerpt(passage, "final-project")).toBe("Final project: due December 18.");
    expect(quoteExcerpt("Snow day.\nPS9 deadline pushed to Sunday, December 13.", "problem-set-9")).toBe(
      "PS9 deadline pushed to Sunday, December 13.",
    );
    // "Assignment 4" is not "Assignment 40".
    expect(quoteExcerpt("Assignment 40 due May 2.", "assignment-4")).toBe("Assignment 40 due May 2.");
    // An unspaced page wording still finds its sentence, for a key stored
    // before the letter-to-digit split and for one stored after it.
    expect(quoteExcerpt("Course notes.\nLab4 is due November 6, 2026.\nOffice hours Tuesday.", "lab-4")).toBe(
      "Lab4 is due November 6, 2026.",
    );
    expect(quoteExcerpt("Course notes.\nLab4 is due November 6, 2026.\nOffice hours Tuesday.", "lab4")).toBe(
      "Lab4 is due November 6, 2026.",
    );
    expect(quoteExcerpt("Notes.\nQuiz3 is on Nov 2.\nAsk later.", "quiz-3")).toBe("Quiz3 is on Nov 2.");
    expect(quoteExcerpt("Read chapter 3. Quiz 2 is on Friday.", "quiz-2")).toBe("Quiz 2 is on Friday.");
    expect(quoteExcerpt("Syllabus\nAssignment 4: Agents. Due Wednesday, December 16.\nOffice hours.", "assignment-4")).toBe(
      "Assignment 4: Agents. Due Wednesday, December 16.",
    );
    // The period of "Nov." does not end the sentence, so the date stays whole.
    expect(quoteExcerpt("Assignment 2 is due Nov. 4. Submit it on the portal.", "assignment-2")).toBe(
      "Assignment 2 is due Nov. 4.",
    );
    // A day-first date keeps the next sentence too.
    expect(quoteExcerpt("Assignment 2: Agents. Due 23 Nov. Submit it.", "assignment-2")).toBe(
      "Assignment 2: Agents. Due 23 Nov.",
    );
    // A plural noun in the quote names the singular item the fact uses.
    expect(
      quoteExcerpt("Intro. The exploratory papers will be due on November 2. Office hours.", "exploratory-paper"),
    ).toBe("The exploratory papers will be due on November 2.");
    // A calendar-invalid match is not a date, so the real dated sentence is kept.
    expect(
      quoteExcerpt("Assignment 2 meets on 11/31/26. It is due Nov 4.", "assignment-2"),
    ).toBe("Assignment 2 meets on 11/31/26. It is due Nov 4.");
  });
});

describe("Ask display rules (Step 10)", () => {
  it("says how long a question has waited, in words", () => {
    expect(elapsedLabel(0)).toBe("0 seconds");
    expect(elapsedLabel(1_400)).toBe("1 second");
    expect(elapsedLabel(59_999)).toBe("59 seconds");
    expect(elapsedLabel(60_000)).toBe("1 minute");
    expect(elapsedLabel(125_000)).toBe("2 minutes 5 seconds");
    expect(elapsedLabel(-5)).toBe("0 seconds");
  });

  it("names a passage's page, and never invents one for a text range", () => {
    expect(passageWhere({ kind: "page", page: 3 })).toBe("Page 3");
    expect(passageWhere({ kind: "range" })).toBe("Passage");
  });

  it("groups passages by file in the order cited, keeping every passage", () => {
    const p = (documentId: string, passageId: string) => ({ ref: { documentId, passageId } });
    expect(passagesByFile([p("ed", "1"), p("syl", "2"), p("ed", "3")])).toEqual([
      { documentId: "ed", passages: [p("ed", "1"), p("ed", "3")] },
      { documentId: "syl", passages: [p("syl", "2")] },
    ]);
    expect(passagesByFile([])).toEqual([]);
  });

  it("shortens only a long quote, at a word, and says so", () => {
    expect(quoteStart("  Due Monday.  ")).toEqual({ text: "Due Monday.", cut: false });
    const long = `${"word ".repeat(80)}end`;
    const start = quoteStart(long, 40);
    expect(start.cut).toBe(true);
    expect(start.text.endsWith(" …")).toBe(true);
    expect(long.startsWith(start.text.slice(0, -2))).toBe(true);
    expect([...start.text].length).toBeLessThanOrEqual(42);
  });

  it("reads and writes the Ask course in the address", () => {
    expect(askCourseFromHash("#/ask")).toBeNull();
    expect(askCourseFromHash("#/ask/")).toBeNull();
    expect(askCourseFromHash("#/inbox")).toBeNull();
    for (const id of ["info-5940", "a/b c", "期中"]) {
      expect(askCourseFromHash(askHref(id))).toBe(id);
    }
    expect(askHref(null)).toBe("#/ask");
  });
});

describe("Ask example questions (rule 23)", () => {
  const claim = (value: string, quote: string) => ({
    subject: "",
    value,
    quote,
    capturedAt: "2026-12-01",
    source: { documentId: "d" },
  });
  const item = (key: string, exam: boolean, value: string, quote: string) => ({
    key,
    exam,
    dates: [{ value, claims: [claim(value, quote)] }],
    places: [],
  });

  it("uses the course's own items, soonest first, with 'due' only when a file says it", () => {
    const items = [
      item("final-exam", true, "2026-12-17", "Final exam: December 17, Barton Hall 200."),
      item("assignment-2", false, "2026-12-16", "Assignment 2 is due December 16."),
      item("project-check-in", false, "2026-12-12", "Project check-in on December 12."),
      item("ps-3", false, "2026-11-01", "Problem set 3 is due November 1."),
    ];
    expect(askExamples(items, "2026-12-10")).toEqual([
      "Project check-in",
      "Assignment 2 due",
      "Final exam",
      "Problem set 3 due",
    ]);
    expect(askExamples(items, "2026-12-10", 2)).toHaveLength(2);
    expect(askExamples([], "2026-12-10")).toEqual([]);
  });
});

describe("document names", () => {
  const canvas = "https://canvas.example.edu/files/42/download?download_frd=1";
  it("prefers a recorded file name over a legacy Canvas address", () => {
    expect(documentName({
      documentTitle: "",
      places: [
        { kind: "web", label: canvas },
        { kind: "web", label: canvas, name: "Syllabus.pdf" },
      ],
    })).toBe("Syllabus.pdf");
  });

  it("still falls back to the address name when nothing was recorded", () => {
    expect(documentName({ documentTitle: "", places: [{ kind: "web", label: canvas }] }))
      .toBe("Canvas · download");
    expect(documentName({ documentTitle: "My notes", places: [] })).toBe("My notes");
  });
});

describe("document names from mixed places", () => {
  const canvas = "https://canvas.example.edu/files/42/download?download_frd=1";
  it("uses a local file's own name over an older Canvas address", () => {
    expect(documentName({
      documentTitle: "",
      places: [
        { kind: "web", label: canvas },
        { kind: "local", label: "Week 1 notes.pdf" },
      ],
    })).toBe("Week 1 notes.pdf");
  });
});
