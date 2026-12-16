import { describe, expect, it } from "vitest";
import { FACT_PROMPT } from "../../src/library/knowledge/claims.ts";

describe("the fact prompt", () => {
  it("tells the model that a late date is not the deadline", () => {
    // Measured on the real Ed thread: with the line the model reported only the
    // due dates, and the three conflicts the page produced disappeared. Without
    // it the model reported both dates for each item.
    expect(FACT_PROMPT).toContain('"late date"');
    expect(FACT_PROMPT).toContain("not the deadline");
    expect(FACT_PROMPT).toContain("Report the due date only, once per item");
  });
});
