import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../../src/library/course-gate.ts";
import type { Course, PassageDraft } from "../../../src/library/domain.ts";
import { textExtractor } from "../../../src/library/extraction/extractor.ts";
import { fakeGateway } from "../../../src/library/gateways/fake.ts";
import { createOllamaGateway } from "../../../src/library/gateways/ollama.ts";
import { createJobRunner } from "../../../src/library/jobs.ts";
import {
  FILING_SCHEMA,
  readFilingSuggestion,
  suggestFiling,
  type FilingInput,
} from "../../../src/library/knowledge/filing.ts";
import { SECTION_CHARACTERS } from "../../../src/library/knowledge/summaries.ts";
import { startLibraryServer } from "../../../src/library/server.ts";
import type { LibraryStore } from "../../../src/library/store.ts";
import { tempStore } from "../helpers.ts";

const courses: Course[] = [
  { id: "info-5940", title: "INFO 5940" },
  { id: "cs-5110", title: "CS 5110" },
];

function passages(...texts: string[]): PassageDraft[] {
  let start = 0;
  return texts.map((text) => {
    const passage: PassageDraft = { text, location: { kind: "range", start, end: start + text.length } };
    start += text.length;
    return passage;
  });
}

function input(...texts: string[]): FilingInput {
  return { itemId: "doc-1", passages: passages(...texts), courses };
}

const syllabus = ["INFO 5940 Syllabus\n\n", "Assignment 2 is due November 20, 2026.\n"];

describe("filing suggestions", () => {
  it("fits the start of one dense page into the actual gateway preflight", async () => {
    const text = "INFO 5940 " + "教材".repeat(5_000);
    const requests: string[] = [];
    const gateway = createOllamaGateway({ fetch: async (_url, init) => {
      const { prompt } = JSON.parse(String(init?.body));
      const [passage] = JSON.parse(prompt).passages;
      requests.push(passage.text);
      return Response.json({ done: true, model: "stub", response: JSON.stringify({ courseId: "info-5940", passageIds: ["0"] }) });
    } });
    const result = await suggestFiling(input(text), gateway);
    expect(result).toMatchObject({ status: "suggested", suggestion: { courseId: "info-5940" } });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatch(/^INFO 5940 /);
    expect(requests[0].length).toBeLessThan(text.length);
  });
  it("suggests an existing course in the unfiled scope, citing its passages", async () => {
    const gateway = fakeGateway.ok({ courseId: "info-5940", passageIds: ["0"] });
    const result = await suggestFiling(input(...syllabus), gateway);

    expect(gateway.calls).toHaveLength(1);
    expect(gateway.calls[0]).toMatchObject({
      scope: { kind: "unfiled", itemId: "doc-1" },
      passages: [{ passageId: "0" }, { passageId: "1" }],
      schema: FILING_SCHEMA,
    });
    expect(gateway.calls[0].prompt).toContain("- info-5940: INFO 5940");
    expect(gateway.calls[0].prompt).toContain("- cs-5110: CS 5110");
    expect(result).toEqual({
      status: "suggested",
      suggestion: { courseId: "info-5940", title: "INFO 5940", passages: [0], model: "fake-model" },
    });
  });

  it("matches a course when the model omits hyphens or copies the title", async () => {
    const result = await suggestFiling(
      input(...syllabus),
      fakeGateway.ok({ courseId: "CS5110", passageIds: ["0"] }),
    );
    expect(result).toMatchObject({
      status: "suggested",
      suggestion: { courseId: "cs-5110", title: "CS 5110" },
    });
  });

  it("rejects a course the student does not have, even one named in the file", async () => {
    const gateway = fakeGateway.ok({ courseId: "INFO 6000", passageIds: ["0"] });
    const result = await suggestFiling(input("INFO 6000 Syllabus\n"), gateway);

    expect(result).toEqual({
      status: "rejected",
      error: 'The model\'s filing suggestion could not be used: "INFO 6000" is not one of your courses.',
    });
  });

  it("leaves manual filing when the model is unavailable", async () => {
    expect(await suggestFiling(input(...syllabus), fakeGateway.unavailable())).toEqual({
      status: "no-model",
    });
  });

  it("shows an error and leaves manual filing on invalid output", async () => {
    const result = await suggestFiling(input(...syllabus), fakeGateway.invalidOutput("bad json"));
    expect(result).toEqual({
      status: "rejected",
      error: "The model's filing suggestion could not be used: bad json.",
    });
  });

  it("reports no match when the model finds no course that fits", async () => {
    const result = await suggestFiling(input(...syllabus), fakeGateway.ok({ courseId: " ", passageIds: [] }));
    expect(result).toEqual({ status: "no-match" });
  });

  it("rejects a suggestion with no evidence or a passage it was not sent", async () => {
    expect(
      await suggestFiling(input(...syllabus), fakeGateway.ok({ courseId: "info-5940", passageIds: [] })),
    ).toEqual({
      status: "rejected",
      error: "The model's filing suggestion could not be used: it does not name the passages it used.",
    });
    expect(
      await suggestFiling(input(...syllabus), fakeGateway.ok({ courseId: "info-5940", passageIds: ["7"] })),
    ).toEqual({
      status: "rejected",
      error: "The model's filing suggestion could not be used: it cites passage 7, which was not sent.",
    });
    expect(await suggestFiling(input(...syllabus), fakeGateway.ok({ course: "info-5940" }))).toEqual({
      status: "rejected",
      error: "The model's filing suggestion could not be used: the answer has no course id or passage list.",
    });
  });

  it("does not call the model when there are no courses or no text", async () => {
    const gateway = fakeGateway.ok({ courseId: "info-5940", passageIds: ["0"] });
    expect(await suggestFiling({ ...input(...syllabus), courses: [] }, gateway)).toEqual({
      status: "nothing-to-suggest",
      reason: "There are no courses to suggest yet.",
    });
    expect(await suggestFiling(input(), gateway)).toEqual({
      status: "nothing-to-suggest",
      reason: "There is no stored text to read.",
    });
    expect(gateway.calls).toHaveLength(0);
  });

  it("sends only the first section of a long file", async () => {
    const long = Array.from({ length: 3 }, (_, i) => `${i}`.repeat(SECTION_CHARACTERS - 10));
    const gateway = fakeGateway.ok({ courseId: "cs-5110", passageIds: ["0"] });
    await suggestFiling(input(...long), gateway);

    expect(gateway.calls[0].passages.map((passage) => passage.passageId)).toEqual(["0"]);
  });

  it("never files the item or creates a course", async () => {
    const { store, cleanup } = tempStore();
    try {
      store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/other.txt" },
        bytes: Buffer.from("CS 5110 notes\n"),
        course: courses[1],
        failureReason: null,
        day: "2026-12-08",
      });
      const saved = store.save({
        place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
        bytes: Buffer.from(syllabus.join("")),
        course: null,
        failureReason: null,
        day: "2026-12-08",
      });
      if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");
      await createJobRunner(store, textExtractor).schedule(saved.jobId);
      const before = store.listCourses();

      const result = await suggestFiling(
        { itemId: saved.documentId, passages: store.listCitablePassages(saved.versionId), courses: before },
        fakeGateway.ok({ courseId: "cs-5110", passageIds: ["0"] }),
      );

      expect(result.status).toBe("suggested");
      expect(store.getDocument(saved.documentId)?.courseId).toBeNull();
      expect(store.listInbox().map((document) => document.id)).toContain(saved.documentId);
      expect(store.listCourses()).toEqual(before);
    } finally {
      cleanup();
    }
  });
});

describe("filing suggestion read and route", () => {
  async function library(store: LibraryStore) {
    store.save({
      place: { kind: "web", address: "https://canvas.example.edu/files/notes.txt" },
      bytes: Buffer.from("CS 5110 notes\n"),
      course: courses[1],
      failureReason: null,
      day: "2026-12-09",
    });
    const saved = store.save({
      place: { kind: "web", address: "https://canvas.example.edu/files/syllabus.txt" },
      bytes: Buffer.from(syllabus.join("")),
      course: null,
      failureReason: null,
      day: "2026-12-09",
    });
    if (!saved.stored || !saved.jobId) throw new Error("expected a stored file with a job");
    await createJobRunner(store, textExtractor).schedule(saved.jobId);
    const other = store.save({
      place: { kind: "web", address: "https://canvas.example.edu/files/filed.txt" },
      bytes: Buffer.from("INFO 5940 lecture 1\n"),
      course: courses[0],
      failureReason: null,
      day: "2026-12-09",
    });
    if (!other.stored) throw new Error("expected a stored file");
    return { unfiled: saved.documentId, filed: other.documentId };
  }

  it("returns the suggestion for an unfiled document and does not file it", async () => {
    const { store, cleanup } = tempStore();
    try {
      const { unfiled } = await library(store);
      const gateway = fakeGateway.ok({ courseId: "info-5940", passageIds: ["0"] });
      const read = await readFilingSuggestion(store, gateway, unfiled);

      expect(read).toEqual({
        found: true,
        value: {
          status: "suggested",
          suggestion: { courseId: "info-5940", title: "INFO 5940", passages: [0], model: "fake-model" },
        },
      });
      expect(gateway.calls[0].scope).toEqual({ kind: "unfiled", itemId: unfiled });
      expect(store.getDocument(unfiled)?.courseId).toBeNull();
    } finally {
      cleanup();
    }
  });

  it("does not find a filed or unknown document, and does not call the model", async () => {
    const { store, cleanup } = tempStore();
    try {
      const { filed } = await library(store);
      const gateway = fakeGateway.ok({ courseId: "info-5940", passageIds: ["0"] });
      expect(await readFilingSuggestion(store, gateway, filed)).toEqual({ found: false });
      expect(await readFilingSuggestion(store, gateway, "no-such-document")).toEqual({ found: false });
      expect(gateway.calls).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it("serves the same body on the route, 404 for filed or unknown documents, and no-model without a gateway", async () => {
    const { store, cleanup } = tempStore();
    const { unfiled, filed } = await library(store);
    const gateway = fakeGateway.ok({ courseId: "cs-5110", passageIds: ["0"] });
    const jobs = createJobRunner(store, textExtractor);
    const server = await startLibraryServer({ store, gate: createCourseGate(store), jobs, gateway }, 0);
    const bare = await startLibraryServer({ store, gate: createCourseGate(store), jobs }, 0);
    const url = (port: number, id: string) => `http://127.0.0.1:${port}/documents/${id}/filing-suggestion`;
    try {
      const found = await fetch(url(server.port, unfiled));
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual(
        await readFilingSuggestion(store, fakeGateway.ok({ courseId: "cs-5110", passageIds: ["0"] }), unfiled),
      );

      for (const id of [filed, "no-such-document"]) {
        const missing = await fetch(url(server.port, id));
        expect(missing.status).toBe(404);
        expect(await missing.json()).toEqual({ found: false });
      }

      const noModel = await fetch(url(bare.port, unfiled));
      expect(noModel.status).toBe(200);
      expect(await noModel.json()).toEqual({ found: true, value: { status: "no-model" } });
      expect(store.getDocument(unfiled)?.courseId).toBeNull();
    } finally {
      await server.close();
      await bare.close();
      cleanup();
    }
  });

  it("keeps hyphens in course ids and matches each segment after colons", async () => {
    const commCourses: Course[] = [
      { id: "comm-2450", title: "COMM 2450" },
      { id: "info-5940", title: "INFO 5940" },
    ];
    const commInput = { itemId: "doc-1", passages: passages("COMM 2450 reading\n"), courses: commCourses };
    const hyphen = await suggestFiling(
      commInput,
      fakeGateway.ok({ courseId: "comm-2450", passageIds: ["0"] }),
    );
    expect(hyphen).toMatchObject({ status: "suggested", suggestion: { courseId: "comm-2450" } });

    const segment = await suggestFiling(
      input(...syllabus),
      fakeGateway.ok({ courseId: "cs-5110: CS 5110", passageIds: ["0"] }),
    );
    expect(segment).toMatchObject({ status: "suggested", suggestion: { courseId: "cs-5110" } });
  });

  it("rejects an answer that matches more than one course", async () => {
    const ambiguous: Course[] = [
      { id: "math-100", title: "MATH 100" },
      { id: "math100", title: "MATH 100 section 2" },
    ];
    const result = await suggestFiling(
      { itemId: "doc-1", passages: passages("MATH 100 worksheet\n"), courses: ambiguous },
      fakeGateway.ok({ courseId: "MATH 100", passageIds: ["0"] }),
    );
    expect(result).toEqual({
      status: "rejected",
      error: 'The model\'s filing suggestion could not be used: "MATH 100" matches more than one course.',
    });
  });
});
