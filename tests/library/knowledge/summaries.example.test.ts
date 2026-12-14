import { describe, expect, it } from "vitest";
import type { PassageDraft } from "../../../src/library/domain.ts";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import { fakeGateway } from "../../../src/library/gateways/fake.ts";
import { createOllamaGateway } from "../../../src/library/gateways/ollama.ts";
import { createCourseGate } from "../../../src/library/course-gate.ts";
import { createJobRunner } from "../../../src/library/jobs.ts";
import type { LibraryStore } from "../../../src/library/store.ts";
import {
  draftSummary,
  MAX_SECTIONS,
  SECTION_CHARACTERS,
  sections,
  SUMMARY_SCHEMA,
  type SummaryInput,
} from "../../../src/library/knowledge/summaries.ts";
import { tempStore } from "../helpers.ts";

function passages(...texts: string[]): PassageDraft[] {
  let start = 0;
  return texts.map((text) => {
    const passage: PassageDraft = { text, location: { kind: "range", start, end: start + text.length } };
    start += text.length;
    return passage;
  });
}

function input(...texts: string[]): SummaryInput {
  return { courseId: "info-5940", passages: passages(...texts) };
}

const syllabus = [
  "INFO 5940 meets Tuesdays and Thursdays.\n\n",
  "Assignment 2 is due November 20, 2026.\n\n",
  "The final project is a group project.\n",
];

describe("sections", () => {
  it("keeps passages in order and whole, at most the limit per section", () => {
    const list = passages("a".repeat(5), "b".repeat(4), "c".repeat(12), "d".repeat(3));
    expect(sections(list, 10)).toEqual([[0, 1], [2], [3]]);
    expect(sections(passages(...syllabus))).toEqual([[0, 1, 2]]);
  });
});

describe("document summaries", () => {
  it("splits a dense page at the gateway limit and keeps the original evidence ID", async () => {
    const text = "序" + "教材".repeat(5_000) + "末";
    const parts: Array<{ passageId: string; text: string }> = [];
    const gateway = createOllamaGateway({ fetch: async (_url, init) => {
      const { prompt } = JSON.parse(String(init?.body));
      parts.push(...JSON.parse(prompt).passages);
      return Response.json({ done: true, model: "stub", response: JSON.stringify({ summary: "Course material.", passageIds: ["0"] }) });
    } });
    const result = await draftSummary(input(text), gateway);
    expect(result).toMatchObject({ status: "drafted", summary: { passages: [0] } });
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.map((part) => part.text).join("")).toBe(text);
    expect(parts.every((part) => part.passageId === "0")).toBe(true);
  });
  it("drafts a summary in the course scope that cites the passages it used", async () => {
    const gateway = fakeGateway.ok({
      summary: "The course meets twice a week; Assignment 2 is due November 20.",
      passageIds: ["1", "0", "1"],
    });
    const result = await draftSummary(input(...syllabus), gateway);

    expect(gateway.calls).toHaveLength(1);
    expect(gateway.calls[0]).toMatchObject({
      scope: { kind: "course", courseId: "info-5940" },
      passages: [{ passageId: "0" }, { passageId: "1" }, { passageId: "2" }],
      schema: SUMMARY_SCHEMA,
    });
    expect(result).toEqual({
      status: "drafted",
      summary: {
        text: "The course meets twice a week; Assignment 2 is due November 20.",
        passages: [0, 1],
        model: "fake-model",
      },
    });
  });

  it("summarizes a long document in sections, one paragraph each", async () => {
    const long = passages(...Array.from({ length: 3 }, (_, i) => `${i}`.repeat(SECTION_CHARACTERS - 10)));
    const gateway = fakeGateway.ok((req) => ({
      summary: `Section starting at passage ${req.passages[0].passageId}.`,
      passageIds: req.passages.map((passage) => passage.passageId),
    }));
    const result = await draftSummary({ courseId: "info-5940", passages: long }, gateway);

    expect(gateway.calls.map((call) => call.passages.map((passage) => passage.passageId))).toEqual([
      ["0"],
      ["1"],
      ["2"],
    ]);
    expect(result).toEqual({
      status: "drafted",
      summary: {
        text: "Section starting at passage 0.\n\nSection starting at passage 1.\n\nSection starting at passage 2.",
        passages: [0, 1, 2],
        model: "fake-model",
      },
    });
  });

  it("does not summarize a document that needs too many sections", async () => {
    const long = passages(...Array.from({ length: MAX_SECTIONS + 1 }, () => "x".repeat(SECTION_CHARACTERS)));
    const gateway = fakeGateway.ok({ summary: "s", passageIds: ["0"] });
    expect(await draftSummary({ courseId: "info-5940", passages: long }, gateway)).toEqual({
      status: "rejected",
      error: "This document is too long to summarize with the local model.",
    });
    expect(gateway.calls).toHaveLength(0);
  });

  it("drafts no summary and shows no error when the model is unavailable", async () => {
    expect(await draftSummary(input(...syllabus), fakeGateway.unavailable())).toEqual({ status: "no-model" });
  });

  it("drafts no summary when a later section finds the model unavailable", async () => {
    const long = passages("x".repeat(SECTION_CHARACTERS), "y".repeat(SECTION_CHARACTERS));
    const gateway = fakeGateway.from((req) =>
      req.passages[0].passageId === "0"
        ? { status: "ok", data: { summary: "s", passageIds: ["0"] }, model: "fake-model" }
        : { status: "unavailable", reason: "timed out" },
    );
    expect(await draftSummary({ courseId: "info-5940", passages: long }, gateway)).toEqual({ status: "no-model" });
  });

  it("saves nothing and shows the error on invalid output", async () => {
    expect(await draftSummary(input(...syllabus), fakeGateway.invalidOutput("not JSON"))).toEqual({
      status: "rejected",
      error: "The model's summary could not be used: not JSON.",
    });
  });

  it("rejects an empty summary, a summary without citations, an unsent passage, and an overlong summary", async () => {
    const answers: [unknown, string][] = [
      [{ summary: "  ", passageIds: ["0"] }, "the summary is empty"],
      [{ summary: "s", passageIds: [] }, "the summary cites no passage"],
      [{ summary: "s", passageIds: ["0", "5"] }, "passage 5 was not sent"],
      [{ summary: "s".repeat(2001), passageIds: ["0"] }, "the summary is longer than 2000 characters"],
      ["just text", "the answer is not a summary"],
    ];
    for (const [answer, reason] of answers) {
      expect(await draftSummary(input(...syllabus), fakeGateway.ok(answer))).toEqual({
        status: "rejected",
        error: `The model's summary could not be used: ${reason}.`,
      });
    }
  });

  it("does not call the model when there is no stored text", async () => {
    const gateway = fakeGateway.ok({ summary: "s", passageIds: ["0"] });
    expect(await draftSummary(input(), gateway)).toEqual({
      status: "rejected",
      error: "There is no stored text to summarize.",
    });
    expect(gateway.calls).toHaveLength(0);
  });
});

describe("summaries in the store", () => {
  const course = { id: "info-5940", title: "INFO 5940" };

  async function saveAndRead(store: LibraryStore, name: string, text: string) {
    const saved = store.save({
      place: { kind: "web", address: `https://canvas.example.edu/files/${name}` },
      bytes: Buffer.from(text),
      course,
      failureReason: null,
      day: "2026-12-08",
    });
    if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");
    await createJobRunner(store, textExtractor).schedule(saved.jobId);
    return saved;
  }

  async function summarize(store: LibraryStore, documentId: string, versionId: string) {
    const passageIds = store.listCitablePassages(versionId).map((_, index) => String(index));
    const result = await draftSummary(
      { courseId: course.id, passages: store.listCitablePassages(versionId) },
      fakeGateway.ok({ summary: `Summary of ${versionId}.`, passageIds }),
    );
    if (result.status !== "drafted") throw new Error("expected a drafted summary");
    expect(store.saveSummary(documentId, versionId, result.summary, "2026-12-08")).toEqual({ saved: true });
  }

  it("rebuilds only the changed document's summary and keeps the file readable without one", async () => {
    const { store, cleanup } = tempStore();
    try {
      const a = await saveAndRead(store, "syllabus.txt", syllabus.join(""));
      const b = await saveAndRead(store, "announcement.txt", "The final project moved to November 22, 2026.\n");
      await summarize(store, a.documentId, a.versionId);
      await summarize(store, b.documentId, b.versionId);

      const revised = await saveAndRead(store, "syllabus.txt", "INFO 5940 now meets on Fridays.\n");
      expect(revised.documentId).toBe(a.documentId);

      expect(store.getSummary(course.id, a.documentId)).toBeNull();
      expect(store.getSummary(course.id, b.documentId)).toMatchObject({ text: `Summary of ${b.versionId}.` });
      const rebuild = store.listKnowledgeToRebuild(course.id);
      expect(rebuild).toHaveLength(2);
      expect(rebuild).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ documentId: a.documentId, versionId: revised.versionId, summary: true }),
          // b still needs facts, but its summary is not rebuilt.
          expect.objectContaining({ documentId: b.documentId, summary: false }),
        ]),
      );

      // With no model, no summary is drafted, and the text stays searchable.
      expect(
        await draftSummary(
          { courseId: course.id, passages: store.listCitablePassages(revised.versionId) },
          fakeGateway.unavailable(),
        ),
      ).toEqual({ status: "no-model" });
      expect(createCourseGate(store).search(course.id, "Fridays")).toEqual([
        expect.objectContaining({ documentId: a.documentId }),
      ]);
    } finally {
      cleanup();
    }
  });
});
