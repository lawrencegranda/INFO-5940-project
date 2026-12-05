import { describe, expect, it } from "vitest";
import type { MemoryRow } from "../../src/library/domain.ts";
import {
  applySave,
  decideSameDocument,
  latestSearchableText,
  recordAttempt,
  visibleInCourse,
} from "../../src/library/rules.ts";

const day = "2026-12-05";

function row(overrides: Partial<MemoryRow> = {}): MemoryRow {
  return {
    hash: "hash-a",
    placeKey: "web:https://canvas.example.edu/files/1",
    documentId: "doc-1",
    versionId: "ver-1",
    firstSaved: "2026-12-01",
    lastConfirmed: "2026-12-01",
    current: true,
    ...overrides,
  };
}

describe("save and version rules", () => {
  it("keeps one version when the same bytes arrive again", () => {
    const saved = applySave([row()], {
      hash: "hash-a",
      placeKey: "web:https://canvas.example.edu/files/1",
      day,
      versionId: "ver-2",
      documentId: "doc-2",
    });
    expect(saved).toHaveLength(1);
    expect(saved[0]?.firstSaved).toBe("2026-12-01");
    expect(saved[0]?.lastConfirmed).toBe(day);
  });

  it("keeps the older bytes when the same address changes", () => {
    const saved = applySave([row()], {
      hash: "hash-b",
      placeKey: "web:https://canvas.example.edu/files/1",
      day,
      versionId: "ver-2",
      documentId: "doc-ignored",
    });
    expect(saved.map((item) => item.hash).sort()).toEqual(["hash-a", "hash-b"]);
    expect(saved.find((item) => item.hash === "hash-b")?.current).toBe(true);
    expect(saved.find((item) => item.hash === "hash-a")?.current).toBe(false);
  });

  it("does not use the display name as the remembered local file", () => {
    const saved = applySave([row({ placeKey: "local:import-1" })], {
      hash: "hash-b",
      placeKey: "local:import-2",
      day,
      versionId: "ver-2",
      documentId: "doc-2",
    });
    expect(saved).toHaveLength(2);
    expect(saved[1]?.documentId).toBe("doc-2");
  });
});

describe("text reads and courses", () => {
  it("keeps the latest successful read", () => {
    expect(
      latestSearchableText([
        { status: "failed", text: "page one only" },
        { status: "success", text: "the full syllabus" },
        { status: "partial", text: "a conflicting fragment" },
      ]),
    ).toBe("the full syllabus");
  });

  it("hides an unfiled file and another course", () => {
    expect(visibleInCourse(null, "course-a")).toBe(false);
    expect(visibleInCourse("course-b", "course-a")).toBe(false);
    expect(visibleInCourse("course-a", "course-a")).toBe(true);
  });
});

describe("same-document comparison", () => {
  const thresholds = { literal: 0.6, semantic: 0.9 };

  it("follows the overlap and semantic table", () => {
    expect(
      decideSameDocument({
        sameCourse: true,
        overlap: 0.2,
        semantic: { kind: "score", value: 0.99 },
        thresholds,
      }).kind,
    ).toBe("separate");
    expect(
      decideSameDocument({
        sameCourse: true,
        overlap: 0.8,
        semantic: { kind: "score", value: 0.95 },
        thresholds,
      }).kind,
    ).toBe("merge");
    expect(
      decideSameDocument({
        sameCourse: true,
        overlap: 0.8,
        semantic: { kind: "score", value: 0.2 },
        thresholds,
      }).kind,
    ).toBe("separate");
    expect(
      decideSameDocument({
        sameCourse: true,
        overlap: 0.8,
        semantic: { kind: "missing" },
        thresholds,
      }).kind,
    ).toBe("flag");
    expect(
      decideSameDocument({
        sameCourse: false,
        overlap: 1,
        semantic: { kind: "score", value: 1 },
        thresholds,
      }).kind,
    ).toBe("separate");
    expect(
      decideSameDocument({
        sameCourse: true,
        overlap: 1,
        semantic: { kind: "score", value: 1 },
        thresholds: { literal: null, semantic: null },
      }).kind,
    ).toBe("not-measured");
  });
});

describe("library job attempts", () => {
  it("tries twice and then stops", () => {
    expect(recordAttempt(0, false)).toEqual({ attempts: 1, status: "pending" });
    expect(recordAttempt(1, false)).toEqual({ attempts: 2, status: "failed" });
    expect(recordAttempt(1, true)).toEqual({
      attempts: 2,
      status: "succeeded",
    });
  });
});
