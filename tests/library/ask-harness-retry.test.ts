import { describe, expect, it } from "vitest";
import {
  ASK_ALREADY_READ,
  ASK_RETRY_BLANK_MAIN,
  askRetryMissingItem,
  askRetryMultiCourse,
  askRetrySourceOnly,
  askRetryUnsupported,
  stripHarnessRetrySentences,
} from "../../src/library/ask-harness-retry.ts";

describe("ask harness retry sentences", () => {
  it("strips each retry we send and keeps nearby wording", () => {
    const retries = [
      ASK_RETRY_BLANK_MAIN,
      askRetrySourceOnly("doc-1"),
      askRetryMissingItem("Assignment 2"),
      askRetryUnsupported("Quiz 5 on Friday"),
      askRetryMultiCourse(["info-5940", "cs-5110"]),
      ASK_ALREADY_READ,
    ];
    for (const retry of retries) {
      expect(stripHarnessRetrySentences(retry)).toBe("");
    }
    expect(
      stripHarnessRetrySentences(
        `The final is Dec 17\n${askRetrySourceOnly("doc-1")}`,
      ),
    ).toBe("The final is Dec 17");
    expect(
      stripHarnessRetrySentences(
        "Multiple selected courses (info-5940, cs-5110) cover this topic. Ask your instructor.",
      ),
    ).toBe("Multiple selected courses (info-5940, cs-5110) cover this topic. Ask your instructor.");
    expect(
      stripHarnessRetrySentences("The exact time is not found in the cited passages."),
    ).toBe("The exact time is not found in the cited passages.");
  });
});