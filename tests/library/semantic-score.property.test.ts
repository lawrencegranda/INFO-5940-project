import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { cosineSimilarity } from "../../src/library/gateways/semantic-score.ts";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261208);
const propertyOptions = { seed, numRuns: 100 };
console.log(`semantic score fast-check seed ${seed}`);

// Embedding-shaped vectors, with shrinking left enabled. Integer components
// keep the unscaled reference well conditioned; every vector is nonzero.
function vectorOfSize(size: number): fc.Arbitrary<number[]> {
  return fc
    .array(fc.integer({ min: -1_000, max: 1_000 }), {
      minLength: size,
      maxLength: size,
    })
    .filter((values) => values.some((value) => value !== 0));
}

const dimensions = fc.integer({ min: 2, max: 32 });
const vector = dimensions.chain(vectorOfSize);
const vectorPair = dimensions.chain((size) =>
  fc.tuple(vectorOfSize(size), vectorOfSize(size)),
);
// Even the largest generated component remains finite after scaling. The
// extremes make naive squared norms overflow or underflow, however.
const positiveScale = fc.integer({ min: -250, max: 250 }).map((power) => 10 ** power);

function score(left: readonly number[], right: readonly number[]): number {
  const result = cosineSimilarity(left, right);
  expect(result).not.toBeNull();
  expect(Number.isFinite(result)).toBe(true);
  return result!;
}

describe("property: raw cosine similarity", () => {
  it("is symmetric and remains within the raw [-1, 1] scale", () => {
    fc.assert(
      fc.property(vectorPair, ([left, right]) => {
        const forward = score(left, right);
        const backward = score(right, left);
        expect(forward).toBeGreaterThanOrEqual(-1);
        expect(forward).toBeLessThanOrEqual(1);
        expect(backward).toBeCloseTo(forward, 12);
      }),
      propertyOptions,
    );
  });

  it("scores a nonzero vector as one with itself and minus one with its opposite", () => {
    fc.assert(
      fc.property(vector, (values) => {
        expect(score(values, values)).toBeCloseTo(1, 12);
        expect(score(values, values.map((value) => -value))).toBeCloseTo(-1, 12);
      }),
      propertyOptions,
    );
  });

  it("is invariant under independent positive scaling, including huge and tiny magnitudes", () => {
    fc.assert(
      fc.property(vectorPair, positiveScale, positiveScale, ([left, right], leftScale, rightScale) => {
        const reference = score(left, right);
        const scaled = score(
          left.map((value) => value * leftScale),
          right.map((value) => value * rightScale),
        );
        expect(scaled).toBeGreaterThanOrEqual(-1);
        expect(scaled).toBeLessThanOrEqual(1);
        expect(scaled).toBeCloseTo(reference, 12);
      }),
      propertyOptions,
    );
  });

  it("refuses zero vectors, unequal dimensions and nonfinite components on either side", () => {
    fc.assert(
      fc.property(vector, fc.constantFrom(NaN, Infinity, -Infinity), fc.nat(), (values, invalid, offset) => {
        const zero = values.map(() => 0);
        const nonfinite = [...values];
        nonfinite[offset % values.length] = invalid;
        expect(cosineSimilarity(zero, values)).toBeNull();
        expect(cosineSimilarity(values, zero)).toBeNull();
        expect(cosineSimilarity(values, [...values, 0])).toBeNull();
        expect(cosineSimilarity([...values, 0], values)).toBeNull();
        expect(cosineSimilarity(nonfinite, values)).toBeNull();
        expect(cosineSimilarity(values, nonfinite)).toBeNull();
      }),
      propertyOptions,
    );
  });
});

describe("cosine numeric boundaries", () => {
  const hugeUnit = Number.MAX_VALUE / 4;
  const tinyUnit = Number.MIN_VALUE;

  it.each([
    { name: "ordinary", left: [3, 4], right: [4, 3] },
    { name: "near maximum finite", left: [3 * hugeUnit, 4 * hugeUnit], right: [4 * hugeUnit, 3 * hugeUnit] },
    { name: "subnormal", left: [3 * tinyUnit, 4 * tinyUnit], right: [4 * tinyUnit, 3 * tinyUnit] },
    { name: "independently huge and subnormal", left: [3 * hugeUnit, 4 * hugeUnit], right: [4 * tinyUnit, 3 * tinyUnit] },
  ])("preserves a known nontrivial angle for $name vectors", ({ left, right }) => {
    // The angle between (3, 4) and (4, 3) has cosine 24/25.
    expect(score(left, right)).toBeCloseTo(24 / 25, 12);
  });

  it("keeps huge and subnormal orthogonal vectors at zero", () => {
    for (const magnitude of [Number.MAX_VALUE, Number.MIN_VALUE]) {
      expect(score([magnitude, magnitude], [magnitude, -magnitude])).toBeCloseTo(0, 12);
    }
  });

  it("refuses empty vectors and signed zero norms", () => {
    expect(cosineSimilarity([], [])).toBeNull();
    expect(cosineSimilarity([], [1, 2])).toBeNull();
    expect(cosineSimilarity([1, 2], [])).toBeNull();
    expect(cosineSimilarity([-0, 0], [1, 2])).toBeNull();
  });
});
