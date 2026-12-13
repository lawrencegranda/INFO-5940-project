import { describe, expect, it } from "vitest";
import { runAskHarness } from "../../src/library/ask-harness.ts";
import { createCourseGate } from "../../src/library/course-gate.ts";
import type { Course } from "../../src/library/domain.ts";
import { fakeGateway } from "../../src/library/gateways/fake.ts";
import { createJobRunner, type TextExtractor } from "../../src/library/jobs.ts";
import { readDocumentPassages } from "../../src/library/query/document-passages.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import type { FactDraft, LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

const info: Course = { id: "info-5940", title: "INFO 5940" };
const cs: Course = { id: "cs-4780", title: "CS 4780" };
const idle: TextExtractor = {
  async read() {
    return { status: "failed", text: "", reason: "not used" };
  },
};

function script(steps: unknown[]) {
  let n = 0;
  return fakeGateway.ok(() => {
    const step = steps[n] ?? { action: "answer", text: "", passageIds: [], notes: [] };
    n += 1;
    return step;
  });
}

async function filed(store: LibraryStore, course: Course, text: string) {
  const saved = store.save({
    place: { kind: "web", address: `https://canvas.example.edu/${course.id}/${text}` },
    bytes: Buffer.from(text),
    course,
    failureReason: null,
    day: "2026-12-12",
  });
  if (!saved.stored) throw new Error("expected a file");
  store.recordExtraction(
    saved.versionId,
    {
      status: "success",
      text,
      passages: [{ text, location: { kind: "page", page: 1 } }],
      reason: null,
    },
    "2026-12-12",
  );
  const fact: FactDraft = {
    subject: "assignment-2:deadline",
    value: "2026-12-16",
    role: "unknown",
    passage: 0,
    capturedAt: "2026-12-12",
    origin: "rule",
  };
  store.saveFacts(saved.documentId, saved.versionId, [fact], "2026-12-12");
  const passageId = store.selectedRead(saved.documentId)?.passages[0]?.passageId ?? "";
  return { documentId: saved.documentId, passageId };
}

describe("Ask harness", () => {
  it("reads deadlines, then the file, and keeps a suggestion out of the citations", async () => {
    const { store, cleanup } = tempStore();
    try {
      const { documentId, passageId } = await filed(store, info, "The draft is due Monday.");
      const result = await runAskHarness(store, script([
        { action: "deadlines" },
        { action: "passages", courseId: info.id, documentId },
        {
          action: "answer",
          text: "The draft is due Monday.",
          passageIds: [passageId],
          notes: ["Start with the draft."],
        },
      ]), { questionId: "q-1", text: "What is due, and what should I do first?", courses: [info.id] });
      expect(result).toMatchObject({
        status: "answer",
        text: "The draft is due Monday.",
        notes: ["Start with the draft."],
      });
      if (result.status !== "answer") return;
      expect(result.citations.map((cite) => cite.passageId)).toEqual([passageId]);
    } finally {
      cleanup();
    }
  });

  it("does not read a course that is not selected", async () => {
    const { store, cleanup } = tempStore();
    try {
      await filed(store, info, "The draft is due Monday.");
      await filed(store, cs, "The exam is Friday.");
      const gateway = script([
        { action: "search", courseId: cs.id, query: "exam" },
        { action: "answer", text: "CS 4780 is not selected.", passageIds: [], notes: [] },
      ]);
      const result = await runAskHarness(store, gateway, {
        questionId: "q-2",
        text: "When is the CS exam?",
        courses: [info.id],
      });
      expect(result).toMatchObject({
        status: "answer",
        text: "",
        notes: ["CS 4780 is not selected."],
        citations: [],
      });
      expect(gateway.calls[1]?.prompt).toContain("That course is not selected.");
      expect(gateway.calls[1]?.prompt).not.toContain("The exam is Friday.");
    } finally {
      cleanup();
    }
  });

  it("rejects a citation that was not retrieved and stops after too many reads", async () => {
    const { store, cleanup } = tempStore();
    try {
      await filed(store, info, "The draft is due Monday.");
      const cited = await runAskHarness(store, script([
        { action: "answer", text: "Monday.", passageIds: ["not-retrieved"], notes: [] },
      ]), { questionId: "q-3", text: "When?", courses: [info.id] });
      expect(cited).toMatchObject({
        status: "error",
        reason: "The answer cited a passage that was not retrieved.",
      });
      const loop = await runAskHarness(store, script(Array.from({ length: 6 }, () => ({ action: "deadlines" }))), {
        questionId: "q-4",
        text: "Again?",
        courses: [info.id],
      });
      expect(loop).toMatchObject({ status: "error", reason: "The question took too many steps." });
    } finally {
      cleanup();
    }
  });

  it("reads one file's passages and hides a file from another course", async () => {
    const { store, cleanup } = tempStore();
    try {
      const { documentId, passageId } = await filed(store, info, "Bring a pencil.");
      const other = await filed(store, cs, "Closed book.");
      const read = readDocumentPassages(store, info.id, documentId);
      expect(read.found).toBe(true);
      if (!read.found) return;
      expect(read.value.items.map((item) => item.ref.passageId)).toEqual([passageId]);
      expect(readDocumentPassages(store, info.id, other.documentId)).toEqual({ found: false });

      const cited = await runAskHarness(store, script([
        { action: "deadlines" },
        { action: "answer", text: "Monday.", passageIds: [passageId], notes: [] },
      ]), { questionId: "q-6", text: "What is due?", courses: [info.id] });
      expect(cited).toMatchObject({ status: "answer", text: "Monday." });
      if (cited.status === "answer") {
        expect(cited.citations.map((cite) => cite.passageId)).toEqual([passageId]);
      }

      const uncited = await runAskHarness(store, script([
        { action: "answer", text: "It is due Friday.", passageIds: [], notes: [] },
      ]), { questionId: "q-7", text: "When?", courses: [info.id] });
      expect(uncited).toMatchObject({
        status: "answer",
        text: "",
        notes: ["It is due Friday."],
        citations: [],
      });

      const offline = await runAskHarness(store, fakeGateway.unavailable(), {
        questionId: "q-8",
        text: "pencil",
        courses: [info.id],
      });
      expect(offline).toMatchObject({
        status: "retrieval-only",
        passages: [{ quote: "Bring a pencil." }],
      });
      const none = await runAskHarness(store, fakeGateway.unavailable(), {
        questionId: "q-9",
        text: "zzznomatch",
        courses: [info.id],
      });
      expect(none).toMatchObject({ status: "no-evidence" });

      const server = await startLibraryServer(
        { store, gate: createCourseGate(store), jobs: createJobRunner(store, idle) },
        0,
      );
      try {
        const found = await fetch(
          `http://127.0.0.1:${server.port}/courses/${info.id}/documents/${documentId}/passages`,
        );
        expect(found.status).toBe(200);
        const asked = await fetch(`http://127.0.0.1:${server.port}/ask`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            questionId: "q-5",
            text: "What do I bring?",
            courses: [info.id],
          }),
        });
        expect(asked.status).toBe(200);
        expect(await asked.json()).toMatchObject({
          status: "retrieval-only",
          questionId: "q-5",
          passages: [{ quote: "Bring a pencil." }],
        });
      } finally {
        await server.close();
      }
    } finally {
      cleanup();
    }
  });

  it("passes all selected courses in scope and pre-retrieves scoped passages", async () => {
    const { store, cleanup } = tempStore();
    try {
      const a = await filed(store, info, "Office hours are Tuesdays 2 PM in Gates Hall.");
      await filed(store, cs, "Midterm exam is closed book.");
      const gateway = script([
        {
          action: "answer",
          text: "Office hours are Tuesdays 2 PM in Gates Hall.",
          passageIds: [a.passageId],
          notes: [],
        },
      ]);
      const result = await runAskHarness(store, gateway, {
        questionId: "q-scope",
        text: "What are the office hours for INFO 5940?",
        courses: null,
      });
      expect(result).toMatchObject({
        status: "answer",
        text: "Office hours are Tuesdays 2 PM in Gates Hall.",
      });
      const firstCall = gateway.calls[0];
      expect(firstCall?.scope).toEqual({
        kind: "course",
        courseId: `${cs.id}, ${info.id}`,
      });
      expect(firstCall?.passages.map((p) => p.passageId)).toContain(a.passageId);
    } finally {
      cleanup();
    }
  });

  it("accepts text fallback on search and reports missing query accurately", async () => {
    const { store, cleanup } = tempStore();
    try {
      const { passageId } = await filed(store, info, "Bring a scientific calculator.");
      const gateway = script([
        { action: "search", courseId: info.id, text: "calculator" },
        { action: "search", courseId: info.id },
        {
          action: "answer",
          text: "Bring a scientific calculator.",
          passageIds: [passageId],
          notes: [],
        },
      ]);
      const result = await runAskHarness(store, gateway, {
        questionId: "q-search-fallback",
        text: "anything",
        courses: [info.id],
      });
      expect(result).toMatchObject({
        status: "answer",
        text: "Bring a scientific calculator.",
      });
      expect(gateway.calls[1]?.prompt).toContain("Bring a scientific calculator.");
      expect(gateway.calls[2]?.prompt).toContain("Search requires a non-empty query string.");
      expect(gateway.calls[2]?.prompt).not.toContain("That course is not selected.");
    } finally {
      cleanup();
    }
  });
});
