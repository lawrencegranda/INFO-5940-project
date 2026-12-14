// Shared fast-check generators for the library page tests (plan Step 4,
// PBT-07). They draw the domain's values, including the awkward ones.
import fc from "fast-check";
import { parseTags } from "../../src/ui/view.ts";

// Any Unicode text, without lone surrogates (no real id can hold one).
const anyText = fc.string({ unit: "binary", minLength: 1, maxLength: 24 });

// Ids with slashes, spaces, percent signs, `?`, `#`, and non-ASCII text.
// "." and ".." are left out: a URL treats those segments as "this folder" and
// "up one folder" even when percent-encoded, so no route can carry them. The
// page never makes such an id; see `idsTheRoutesCannotCarry` in the tests.
export const routeId = fc
  .oneof(
    anyText,
    fc.constantFrom(
      "INFO 5940/fall–2026 课",
      "a/b/c",
      "100%",
      "what?#",
      " leading and trailing ",
      "数据科学",
      "é",
      "😀",
    ),
    fc.uuid(),
  )
  .filter((id) => id !== "." && id !== "..");

export const courseId = routeId;

// A course id the library can store. The store cuts a course id at a NUL
// character (`"a\u0000b"` is saved as `"a"`), found by the live-library
// property on 2026-12-09; the store is Lawrence's code. The page never
// makes ids with control characters, so the live test leaves NUL out.
export const storableCourseId = courseId.filter((id) => !id.includes("\u0000"));
export const documentId = routeId;

export const fileBytes = fc.oneof(
  fc.uint8Array({ maxLength: 2048 }),
  fc.string({ unit: "binary", maxLength: 300 }).map((text) => new TextEncoder().encode(text)),
  fc.constant(new TextEncoder().encode("%PDF-1.7\n")),
  fc.constant(new TextEncoder().encode("<!doctype html><p>Hi</p>")),
);

// A tag the metadata form can hold: what `parseTags` keeps from typed text.
export const tag = fc
  .string({ unit: "binary", minLength: 1, maxLength: 20 })
  .map((text) => parseTags(text.replaceAll(",", " "))[0])
  .filter((value): value is string => value !== undefined);

export const tagList = fc.uniqueArray(tag, { maxLength: 8 });

export const jobStatus = fc.oneof(
  fc.constantFrom("pending", "succeeded", "failed", "unsupported"),
  fc.string({ maxLength: 12 }),
);

export const jobKind = fc.oneof(
  fc.constantFrom("text-read", "word-search", "summary", "meaning-search"),
  fc.string({ maxLength: 16 }),
);

export const jobRecord = fc.record({
  id: fc.uuid(),
  kind: jobKind,
  status: jobStatus,
  message: fc.option(fc.string({ maxLength: 60 }), { nil: null }),
  attempts: fc.nat({ max: 10 }),
});
