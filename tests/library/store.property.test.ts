import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { tempStore } from "./helpers.ts";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261205);
console.log(`fast-check seed ${seed}`);

describe("property: stored bytes round-trip", () => {
  it("returns the same bytes that were saved", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uint8Array({ minLength: 1, maxLength: 128 }),
        async (bytes) => {
          const { store, cleanup } = tempStore();
          try {
            const saved = store.save({
              place: {
                kind: "web",
                address: "https://canvas.example.edu/files/round-trip",
              },
              bytes,
              course: null,
              failureReason: null,
              day: "2026-12-05",
            });
            if (!saved.stored) {
              throw new Error("expected the bytes to be stored");
            }
            expect(Buffer.from(store.openBytes(saved.versionId) ?? [])).toEqual(
              Buffer.from(bytes),
            );
          } finally {
            cleanup();
          }
        },
      ),
      { seed, numRuns: 20 },
    );
  });
});
