import { describe, expect, it } from "vitest";
import type { PassageDraft } from "../../../src/library/domain.ts";
import { fakeGateway } from "../../../src/library/gateways/fake.ts";
import type { ModelGateway } from "../../../src/library/gateways/contracts.ts";
import { FACT_PROMPT, draftFacts, type FactsInput } from "../../../src/library/knowledge/claims.ts";

// One passage per text, with ascending ranges, so a test controls how many
// model calls happen. Short text would otherwise merge into one passage.
function input(...texts: string[]): FactsInput {
  let start = 0;
  const passages: PassageDraft[] = texts.map((text) => {
    const passage: PassageDraft = { text, location: { kind: "range", start, end: start + text.length } };
    start += text.length;
    return passage;
  });
  return { courseId: "orie-5340", passages, role: "unknown", capturedAt: "2026-12-16" };
}

const edLine = "HW 8 will be due 12 NOV (late date 13 NOV)\n";

// Answers per passage id, so a test can make one passage behave differently.
function byPassage(
  answers: Record<string, { status: "ok"; facts: unknown[] } | { status: "unavailable" }>,
): ModelGateway & { calls: number } {
  const gateway = {
    calls: 0,
    async generate(req: { passages: Array<{ passageId: string }> }) {
      gateway.calls += 1;
      const id = req.passages[0]?.passageId ?? "0";
      const answer = answers[id];
      if (!answer || answer.status === "unavailable") {
        return { status: "unavailable" as const, reason: "off" };
      }
      return { status: "ok" as const, model: "probe", data: { facts: answer.facts } };
    },
  };
  return gateway;
}

describe("a late date is not the deadline", () => {
  it("drops a model deadline whose own wording is a late date", async () => {
    const result = await draftFacts(
      input(edLine),
      fakeGateway.ok((req) => ({
        facts: [
          // The model reports both dates for one item, as it did on the real page.
          { subject: "HW 8", kind: "deadline", value: "d1", replaces: null, passageId: req.passages[0].passageId },
          { subject: "HW 8", kind: "deadline", value: "d2", replaces: null, passageId: req.passages[0].passageId },
        ],
      })),
    );
    expect(result.rejected.map((entry) => entry.reason)).toEqual([
      "The date 2026-11-13 is a late date, not the deadline, in passage 0.",
    ]);
    // The rule path already found the due date, so the item has one value.
    expect(
      result.facts
        .filter((fact) => fact.subject === "homework-8:deadline")
        .map((fact) => `${fact.origin}=${fact.value}`),
    ).toEqual(["rule=2026-11-12"]);
  });

  it("tells the model that a late date is not the deadline", () => {
    expect(FACT_PROMPT).toContain('"late date"');
    expect(FACT_PROMPT).toContain("not the deadline");
  });

  it("drops a post timestamp the model reports as a deadline", async () => {
    // The Ed question post stands alone in one passage once each passage is
    // sent separately, and the model then reaches for the post's own timestamp.
    const page = [
      "Assignments Left In this Class",
      "Anonymous 2 months ago 2 months ago, Oct 27, 2026, 4:30 PM General",
      "As I understand, we have HW8 and HW9 before the final project.",
    ].join("\n");
    const result = await draftFacts(
      input(page),
      fakeGateway.ok((req) => ({
        facts: [{ subject: "HW 8", kind: "deadline", value: "d1", replaces: null, passageId: req.passages[0].passageId }],
      })),
    );
    expect(result.facts.filter((fact) => fact.origin === "model")).toEqual([]);
    expect(result.rejected.map((entry) => entry.reason)).toEqual([
      "The date 2026-10-27 is a post or submission time, not the deadline, in passage 0.",
    ]);
  });
});

describe("one model request per passage", () => {
  it("sends each passage in its own request", async () => {
    const gateway = fakeGateway.ok({ facts: [] });
    await draftFacts(input("First passage about HW 1.", "Second passage about HW 2."), gateway);
    expect(gateway.calls).toHaveLength(2);
    expect(gateway.calls.map((call) => call.passages.length)).toEqual([1, 1]);
    expect(gateway.calls.map((call) => call.passages[0].passageId)).toEqual(["0", "1"]);
  });

  it("keeps going when a single passage fails", async () => {
    const gateway = byPassage({
      "0": { status: "ok", facts: [] },
      "1": { status: "unavailable" },
      "2": { status: "ok", facts: [] },
    });
    const result = await draftFacts(input("One.", "Two.", "Three."), gateway);
    // Passages 0 and 2 answered; passage 1 failed twice and the run continued,
    // because it was not two failures in a row.
    expect(result.error).toContain("could not read all sections");
    expect(gateway.calls).toBe(4);
  });

  it("stops once two passages in a row fail, instead of paying for every one", async () => {
    const gateway = byPassage({
      "0": { status: "ok", facts: [] },
      "1": { status: "unavailable" },
      "2": { status: "unavailable" },
      "3": { status: "unavailable" },
      "4": { status: "unavailable" },
    });
    const result = await draftFacts(input("One.", "Two.", "Three.", "Four.", "Five."), gateway);
    expect(result.error).toContain("could not read all sections");
    // 1 (ok) + 2 + 2 for passages 1 and 2, then stopped before 3 and 4.
    expect(gateway.calls).toBe(5);
  });

  it("retries a failed passage once and keeps the answer", async () => {
    let attempts = 0;
    const gateway = {
      async generate() {
        attempts += 1;
        if (attempts === 1) return { status: "unavailable" as const, reason: "off" };
        return { status: "ok" as const, model: "probe", data: { facts: [] } };
      },
    } as unknown as ModelGateway;
    const result = await draftFacts(input("One passage about HW 1."), gateway);
    expect(attempts).toBe(2);
    expect(result.error).toBeNull();
    expect(result.model).toBe("probe");
  });
});
