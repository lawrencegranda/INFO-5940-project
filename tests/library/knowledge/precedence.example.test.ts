import { describe, expect, it } from "vitest";
import { type Claim, precedenceView } from "../../../src/library/knowledge/precedence.ts";

const course = "info-5940";

function claim(id: string, overrides: Partial<Claim> = {}): Claim {
  return {
    id,
    courseId: course,
    subject: "assignment-2:deadline",
    value: "2026-11-20",
    role: "instructor",
    source: { documentId: `doc-${id}`, versionId: `ver-${id}`, passage: 0 },
    capturedAt: "2026-11-01",
    ...overrides,
  };
}

// Maya's synthetic INFO 5940 case from US-17.
const syllabus = claim("syllabus");
const announcement = claim("announcement", {
  value: "2026-11-22",
  replaces: "2026-11-20",
  capturedAt: "2026-11-15",
});

describe("precedence view", () => {
  it("favors an explicit instructor update and keeps the old syllabus inspectable", () => {
    expect(precedenceView(course, [syllabus, announcement])).toEqual([
      {
        kind: "applies",
        subject: "assignment-2:deadline",
        claim: announcement,
        agreeing: [],
        superseded: [syllabus],
        disagreements: [],
      },
    ]);
  });

  it("does not let a later recapture of the old syllabus reverse the update", () => {
    const recaptured = claim("syllabus-recaptured", {
      source: { documentId: "doc-syllabus", versionId: "ver-syllabus-2", passage: 0 },
      capturedAt: "2026-11-30",
    });
    const [result] = precedenceView(course, [syllabus, announcement, recaptured]);
    expect(result.kind).toBe("applies");
    if (result.kind !== "applies") return;
    expect(result.claim).toEqual(announcement);
    expect(result.superseded).toEqual([syllabus, recaptured]);
  });

  it("shows a student note's disagreement without letting it win", () => {
    const note = claim("note", { role: "student", value: "2026-11-24", replaces: "2026-11-22" });
    const [result] = precedenceView(course, [syllabus, announcement, note]);
    expect(result).toMatchObject({ kind: "applies", claim: announcement, disagreements: [note] });
  });

  it("does not let a later student note override an instructor instruction", () => {
    const note = claim("note", { role: "student", value: "2026-11-21", capturedAt: "2026-12-01" });
    const [result] = precedenceView(course, [syllabus, note]);
    expect(result).toMatchObject({ kind: "applies", claim: syllabus, disagreements: [note] });
  });

  it("treats a source with no established publisher as unable to update", () => {
    const relabeled = claim("forum", { role: "unknown", value: "2026-11-25", replaces: "2026-11-20" });
    const [result] = precedenceView(course, [syllabus, relabeled]);
    expect(result).toMatchObject({ kind: "applies", claim: syllabus, superseded: [], disagreements: [relabeled] });
  });

  it("keeps two instructor claims that disagree without an update as an open conflict", () => {
    const slides = claim("slides", { value: "2026-11-21" });
    expect(precedenceView(course, [syllabus, slides])).toEqual([
      { kind: "conflict", subject: "assignment-2:deadline", claims: [slides, syllabus], superseded: [] },
    ]);
  });

  it("does not use capture time to pick a winner", () => {
    const later = claim("later", { value: "2026-11-21", capturedAt: "2026-12-05" });
    expect(precedenceView(course, [syllabus, later])[0].kind).toBe("conflict");
  });

  it("changes only the claim the update is about", () => {
    const exam = claim("exam", { subject: "final-exam:room", value: "Gates G01" });
    const results = precedenceView(course, [syllabus, exam, announcement]);
    expect(results.map((result) => [result.subject, result.kind])).toEqual([
      ["assignment-2:deadline", "applies"],
      ["final-exam:room", "applies"],
    ]);
    expect(results[1]).toMatchObject({ claim: exam, superseded: [] });
  });

  it("does not merge subjects that only sound alike", () => {
    const hw = claim("hw", { subject: "homework-2:deadline", value: "2026-11-22" });
    expect(precedenceView(course, [syllabus, hw])).toHaveLength(2);
  });

  it("lists agreeing sources together", () => {
    const slides = claim("slides");
    const [result] = precedenceView(course, [syllabus, slides]);
    expect(result).toMatchObject({ kind: "applies", claim: slides, agreeing: [syllabus] });
  });

  it("keeps every claim visible when updates undo each other", () => {
    const back = claim("back", { value: "2026-11-20", replaces: "2026-11-22" });
    const [result] = precedenceView(course, [syllabus, announcement, back]);
    expect(result).toEqual({
      kind: "conflict",
      subject: "assignment-2:deadline",
      claims: [announcement, back, syllabus],
      superseded: [],
    });
  });

  it("follows a chain of explicit updates", () => {
    const again = claim("again", { value: "2026-11-24", replaces: "2026-11-22" });
    const [result] = precedenceView(course, [again, syllabus, announcement]);
    expect(result).toMatchObject({ kind: "applies", claim: again, superseded: [announcement, syllabus] });
  });

  it("leaves student-only disagreement open", () => {
    const a = claim("a", { role: "student" });
    const b = claim("b", { role: "student", value: "2026-11-23" });
    expect(precedenceView(course, [a, b])[0].kind).toBe("conflict");
  });

  it("ignores claims from another course", () => {
    const other = claim("other", { courseId: "cs-4780", value: "2026-11-30", replaces: "2026-11-20" });
    expect(precedenceView(course, [syllabus, other])).toEqual([
      {
        kind: "applies",
        subject: "assignment-2:deadline",
        claim: syllabus,
        agreeing: [],
        superseded: [],
        disagreements: [],
      },
    ]);
    expect(precedenceView("empty-course", [syllabus])).toEqual([]);
  });
});
