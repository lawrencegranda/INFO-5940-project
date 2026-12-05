import { describe, it } from "vitest";

describe("later: measured X and Y thresholds", () => {
  it.todo(
    "when X and Y are measured, a stored pair at or above both thresholds becomes one document, the newer version stays current, and the older bytes remain",
  );
  it.todo(
    "when X and Y are measured, overlap at or above X with a missing semantic score flags the pair and does not merge it",
  );
});
