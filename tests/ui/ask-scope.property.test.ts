// Scope selection is a pure set transformation. PBT-02/03, US-26.
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  askHrefForScope,
  askScopeFromHash,
  askScopeFromIds,
  askScopeFromKey,
  askScopeHref,
  toggleAskCourse,
} from "../../src/ui/screens/Ask.tsx";

const seed = Number(process.env.FAST_CHECK_SEED ?? 20261205);
console.log(`fast-check seed ${seed}`);

// Valid generated IDs include URL delimiters, Unicode and the reserved
// all-courses segment; a unique known set has one to eight courses.
const id = fc.oneof(
  fc.constantFrom("every", "a,b", "a/b c", "期中", "*", "x%y"),
  fc.integer({ min: 1, max: 9999 }).map((n) => `course-${n}`),
);
const knownIds = fc.uniqueArray(id, { minLength: 1, maxLength: 8 });
const scopes = knownIds.chain((known) =>
  fc.subarray(known, { minLength: 1 }).map((selected) => ({ known, selected })),
);

describe("Ask scope properties", () => {
  it("round trips explicit sets and canonical keys, independent of order and duplicate IDs", () => {
    fc.assert(fc.property(scopes, ({ known, selected }) => {
      const scope = askScopeFromIds(selected, known);
      if (scope.kind !== "some") throw new Error("expected a valid scope");
      expect(askScopeFromHash(askHrefForScope(scope), known)).toEqual(scope);
      expect(askScopeFromKey(scope.key, known)).toEqual(scope);
      expect(askScopeFromIds([...selected].reverse(), known)).toEqual(scope);
      expect(askScopeFromIds([...selected, ...selected], known)).toEqual(scope);
      expect(askScopeFromHash(askScopeHref(selected[0], selected.slice(1)), known)).toEqual(scope);
      expect(scope.courses).toEqual([...selected].sort());
      expect(scope.key).not.toBe("*");
      expect(askScopeFromIds([...selected, "unknown-course"], known).kind).toBe("missing");
    }), { seed, numRuns: 300 });
  });

  it("toggles exactly one course, never widens implicitly from an invalid ID or empties the set", () => {
    fc.assert(fc.property(scopes, fc.nat(), ({ known, selected }, index) => {
      const scope = askScopeFromIds(selected, known);
      if (scope.kind !== "some") throw new Error("expected a valid scope");
      const course = known[index % known.length];
      const next = toggleAskCourse(scope, course, known);
      if (!next) throw new Error("selection must stay nonempty");
      const actual = next.kind === "all" ? [...known].sort() : next.courses;
      const expected = selected.includes(course)
        ? selected.length === 1 ? selected : selected.filter((item) => item !== course)
        : [...selected, course];
      expect(actual).toEqual([...expected].sort());
      expect(actual.length).toBeGreaterThan(0);
      expect(toggleAskCourse(scope, "unknown-course", known)).toBe(scope);
      expect(askScopeFromHash(askHrefForScope(next), known)).toEqual(next);
    }), { seed, numRuns: 300 });
  });

  it("keeps all-courses distinct from legacy explicit full selections", () => {
    fc.assert(fc.property(knownIds, (known) => {
      const all = askScopeFromHash("#/ask/every", known);
      expect(all).toEqual({ kind: "all", key: "*", courses: null });
      expect(askScopeFromKey(null, known)).toEqual(all);
      const explicit = askScopeFromHash(askScopeHref(known[0], known.slice(1)), known);
      expect(explicit?.kind).toBe("some");
      expect(askScopeFromHash(askScopeHref(known[0], ["unknown-course"]), known)?.kind).toBe("missing");
    }), { seed, numRuns: 300 });
  });
});
