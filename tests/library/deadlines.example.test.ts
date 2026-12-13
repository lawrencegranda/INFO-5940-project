import { describe, expect, it } from "vitest";
import { createCourseGate } from "../../src/library/course-gate.ts";
import { textExtractor } from "../../src/library/extraction/extractor.ts";
import { createJobRunner } from "../../src/library/jobs.ts";
import {
  deadlineQuery,
  localDay,
  readDeadlines,
  type DeadlineQuery,
} from "../../src/library/knowledge/deadlines.ts";
import { startLibraryServer } from "../../src/library/server.ts";
import type { FactDraft, LibraryStore } from "../../src/library/store.ts";
import { tempStore } from "./helpers.ts";

const info = { id: "info-5940", title: "INFO 5940" };
const other = { id: "cs-5110", title: "CS 5110" };
const third = { id: "math-2210", title: "MATH 2210" };
const today = localDay();

function shift(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(year, month - 1, date);
  next.setDate(next.getDate() + days);
  return localDay(next);
}

const yesterday = shift(today, -1);
const tomorrow = shift(today, 1);

async function saveFile(
  store: LibraryStore,
  name: string,
  course: { id: string; title: string },
) {
  const saved = store.save({
    place: { kind: "web", address: `https://canvas.example.edu/files/${name}` },
    bytes: Buffer.from(`${name} has a page of text.\n`),
    course,
    failureReason: null,
    day: today,
  });
  if (!saved.stored || !saved.jobId || !saved.versionId) {
    throw new Error("expected a stored file");
  }
  await createJobRunner(store, textExtractor).schedule(saved.jobId);
  return saved;
}

function fact(subject: string, value: string): FactDraft {
  return {
    subject,
    value,
    role: "unknown",
    passage: 0,
    capturedAt: today,
    origin: "rule",
  };
}

async function filed(
  store: LibraryStore,
  name: string,
  course: { id: string; title: string },
  facts: FactDraft[],
) {
  const saved = await saveFile(store, name, course);
  const result = store.saveFacts(
    saved.documentId,
    saved.versionId,
    facts,
    today,
  );
  if (!result.saved) throw new Error(result.reason);
  return saved;
}

function query(partial: Partial<DeadlineQuery> = {}): DeadlineQuery {
  return {
    courses: null,
    start: null,
    end: null,
    includePast: false,
    ...partial,
  };
}

function dates(
  store: LibraryStore,
  partial?: Partial<DeadlineQuery>,
): string[] {
  const read = readDeadlines(store, query(partial));
  if (!read.found) throw new Error("expected the read");
  return read.value.items.map((item) => `${item.courseId}:${item.date}`);
}

describe("deadline read", () => {
  it("includes today, excludes yesterday, and keeps an unparsed value", async () => {
    const { store, cleanup } = tempStore();
    try {
      await filed(store, "today.txt", info, [
        fact("assignment-2:deadline", today),
      ]);
      await filed(store, "yesterday.txt", info, [
        fact("assignment-1:deadline", yesterday),
      ]);
      await filed(store, "vague.txt", info, [
        fact("assignment-3:deadline", "sometime soon"),
      ]);

      const read = readDeadlines(store, query());
      expect(read.found).toBe(true);
      if (!read.found) return;
      expect(read.value.items.map((item) => item.date)).toEqual([today]);
      expect(read.value.unparsed.map((item) => item.value)).toEqual([
        "sometime soon",
      ]);
      expect(read.value.range).toEqual({
        start: null,
        end: null,
        includePast: false,
      });
    } finally {
      cleanup();
    }
  });

  it("stops at an end day and, with include_past, reaches back through that day", async () => {
    const { store, cleanup } = tempStore();
    try {
      await filed(store, "old.txt", info, [
        fact("assignment-1:deadline", yesterday),
      ]);
      await filed(store, "soon.txt", info, [
        fact("assignment-2:deadline", tomorrow),
      ]);

      expect(dates(store, { end: yesterday })).toEqual([]);
      expect(dates(store, { end: yesterday, includePast: true })).toEqual([
        `${info.id}:${yesterday}`,
      ]);
      expect(dates(store, { end: tomorrow })).toEqual([
        `${info.id}:${tomorrow}`,
      ]);
    } finally {
      cleanup();
    }
  });

  it("returns every date when include_past is set and no bound is given", async () => {
    const { store, cleanup } = tempStore();
    try {
      await filed(store, "old.txt", info, [
        fact("assignment-1:deadline", yesterday),
      ]);
      await filed(store, "now.txt", info, [
        fact("assignment-2:deadline", today),
      ]);
      expect(dates(store, { includePast: true }).sort()).toEqual(
        [`${info.id}:${today}`, `${info.id}:${yesterday}`].sort(),
      );
    } finally {
      cleanup();
    }
  });

  it("keeps a past start even when include_past is false, and clips both bounds", async () => {
    const { store, cleanup } = tempStore();
    try {
      await filed(store, "old.txt", info, [
        fact("assignment-1:deadline", yesterday),
      ]);
      await filed(store, "now.txt", info, [
        fact("assignment-2:deadline", today),
      ]);
      await filed(store, "soon.txt", info, [
        fact("assignment-3:deadline", tomorrow),
      ]);

      expect(dates(store, { start: yesterday, includePast: false })).toEqual([
        `${info.id}:${yesterday}`,
        `${info.id}:${today}`,
        `${info.id}:${tomorrow}`,
      ]);
      expect(dates(store, { start: today, end: today })).toEqual([
        `${info.id}:${today}`,
      ]);
      expect(dates(store, { start: tomorrow, end: yesterday })).toEqual([]);
    } finally {
      cleanup();
    }
  });

  it("ignores include_past once a start is set", async () => {
    const { store, cleanup } = tempStore();
    try {
      await filed(store, "old.txt", info, [
        fact("assignment-1:deadline", yesterday),
      ]);
      await filed(store, "soon.txt", info, [
        fact("assignment-2:deadline", tomorrow),
      ]);
      expect(dates(store, { start: tomorrow, includePast: true })).toEqual([
        `${info.id}:${tomorrow}`,
      ]);
    } finally {
      cleanup();
    }
  });

  it("parses a month-name date, drops an exam place, and keeps a two-date value unparsed", async () => {
    const { store, cleanup } = tempStore();
    try {
      await filed(store, "named.txt", info, [
        fact("final-exam:exam-date", "December 16, 2026"),
        fact("final-exam:exam-place", "Gates Hall"),
        fact("assignment-9:deadline", `${yesterday} or ${tomorrow}`),
      ]);
      const read = readDeadlines(store, query({ includePast: true }));
      if (!read.found) throw new Error("expected the read");
      expect(read.value.items.map((item) => item.date)).toEqual(["2026-12-16"]);
      expect(read.value.items[0].standing).toBe("applies");
      expect(read.value.unparsed.map((item) => item.value)).toEqual([
        `${yesterday} or ${tomorrow}`,
      ]);
    } finally {
      cleanup();
    }
  });

  it("reads every course, one course, or an empty course, and rejects an unknown course", async () => {
    const { store, cleanup } = tempStore();
    try {
      await filed(store, "info.txt", info, [
        fact("assignment-2:deadline", today),
      ]);
      await filed(store, "cs.txt", other, [
        fact("homework-1:deadline", tomorrow),
      ]);
      await saveFile(store, "empty.txt", third);

      const all = readDeadlines(store, query());
      if (!all.found) throw new Error("expected the read");
      expect(all.value.items.map((item) => item.courseId).sort()).toEqual([
        other.id,
        info.id,
      ]);
      expect(all.value.notBuilt.map((row) => row.courseId)).toEqual([third.id]);

      const one = readDeadlines(store, query({ courses: [other.id] }));
      if (!one.found) throw new Error("expected the course");
      expect(one.value.items.map((item) => item.courseId)).toEqual([other.id]);
      expect(one.value.notBuilt).toEqual([]);

      const empty = readDeadlines(store, query({ courses: [third.id] }));
      if (!empty.found) throw new Error("expected the empty course");
      expect(empty.value.items).toEqual([]);
      expect(empty.value.unparsed).toEqual([]);
      expect(empty.value.notBuilt).toHaveLength(1);

      const emptyLibrary = tempStore();
      try {
        expect(readDeadlines(emptyLibrary.store, query())).toEqual({
          found: true,
          value: {
            range: { start: null, end: null, includePast: false },
            items: [],
            unparsed: [],
            notBuilt: [],
          },
        });
      } finally {
        emptyLibrary.cleanup();
      }

      expect(readDeadlines(store, query({ courses: ["no-such"] }))).toEqual({
        found: false,
      });
      expect(
        readDeadlines(store, query({ courses: [info.id, "no-such"] })),
      ).toEqual({ found: false });
    } finally {
      cleanup();
    }
  });

  it("rejects a bad bound, a bad flag, and an empty course id", () => {
    expect(deadlineQuery(new URLSearchParams("start=2026-02-31"))).toEqual({
      ok: false,
      error: "start must be a YYYY-MM-DD day.",
    });
    expect(deadlineQuery(new URLSearchParams("include_past=yes"))).toEqual({
      ok: false,
      error: "include_past must be true or false.",
    });
    expect(deadlineQuery(new URLSearchParams("course="))).toEqual({
      ok: false,
      error: "course must be a course id.",
    });
    const parsed = deadlineQuery(
      new URLSearchParams(
        "course=info-5940&course=info-5940&include_past=false",
      ),
    );
    expect(parsed).toEqual({
      ok: true,
      query: {
        courses: ["info-5940"],
        start: null,
        end: null,
        includePast: false,
      },
    });
  });

  it("serves the same body on GET /deadlines, and 400 or 404 for a bad request", async () => {
    const { store, cleanup } = tempStore();
    const server = await startLibraryServer(
      {
        store,
        gate: createCourseGate(store),
        jobs: createJobRunner(store, textExtractor),
      },
      0,
    );
    try {
      await filed(store, "info.txt", info, [
        fact("assignment-2:deadline", today),
      ]);
      await filed(store, "cs.txt", other, [
        fact("homework-1:deadline", tomorrow),
      ]);

      const found = await fetch(
        `http://127.0.0.1:${server.port}/deadlines?course=${info.id}`,
      );
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual(
        JSON.parse(
          JSON.stringify(readDeadlines(store, query({ courses: [info.id] }))),
        ),
      );

      const everyone = await fetch(`http://127.0.0.1:${server.port}/deadlines`);
      expect(everyone.status).toBe(200);
      const body = (await everyone.json()) as {
        found: boolean;
        value: { items: Array<{ courseId: string }> };
      };
      expect(body.value.items.map((item) => item.courseId).sort()).toEqual([
        other.id,
        info.id,
      ]);

      const missing = await fetch(
        `http://127.0.0.1:${server.port}/deadlines?course=no-such`,
      );
      expect(missing.status).toBe(404);
      expect(await missing.json()).toEqual({ found: false });

      const bad = await fetch(
        `http://127.0.0.1:${server.port}/deadlines?end=yesterday`,
      );
      expect(bad.status).toBe(400);
      expect(await bad.json()).toEqual({
        error: "end must be a YYYY-MM-DD day.",
      });
    } finally {
      await server.close();
      cleanup();
    }
  });

  it("filters stale re-extracted claims before computing deadline precedence", async () => {
    const { store, cleanup } = tempStore();
    try {
      const syllabus = await filed(store, "syllabus-deadline.txt", info, [
        { ...fact("assignment-2:deadline", tomorrow), role: "instructor" },
      ]);
      const override = await filed(store, "announcement-deadline.txt", info, [
        { ...fact("assignment-2:deadline", today), role: "instructor", replaces: tomorrow },
      ]);
      // Re-extract the override document with different text so its old fact is stale.
      store.recordExtraction(
        override.versionId,
        {
          status: "success",
          text: "No deadline mentioned anymore.",
          passages: [{ text: "No deadline mentioned anymore.", location: { kind: "page", page: 1 } }],
          reason: null,
        },
        today,
      );
      const read = readDeadlines(store, query({ courses: [info.id] }));
      expect(read.found).toBe(true);
      if (!read.found) return;
      expect(read.value.items.map((item) => ({ doc: item.source.documentId, date: item.date }))).toEqual([
        { doc: syllabus.documentId, date: tomorrow },
      ]);
    } finally {
      cleanup();
    }
  });
});
