// Course colours (screen rule 16) are kept in local storage, so a course keeps
// its colour when another course is added or removed. `assignCourseColours`
// in view.ts decides the colours; this file only reads and writes them.
import { safeStorage } from "./storage.ts";
import { assignCourseColours, courseColour } from "./view.ts";

export const COURSE_COLOURS_KEY = "cc-course-colours";

// The colour of every course in `ids`, as a CSS value. New courses are given
// a colour and it is saved. Without storage the colours follow course order.
export function courseColours(
  ids: readonly string[],
  storage: Pick<Storage, "getItem" | "setItem"> | null = safeStorage(),
): Map<string, string> {
  const kept = readKept(storage);
  const slots = assignCourseColours(ids, kept);
  if (ids.some((id) => kept[id] !== slots[id])) {
    try {
      storage?.setItem(COURSE_COLOURS_KEY, JSON.stringify(slots));
    } catch {
      // Storage full or blocked: the colours still show, they are just not kept.
    }
  }
  return new Map(ids.map((id) => [id, courseColour(slots[id])]));
}

function readKept(storage: Pick<Storage, "getItem"> | null): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(COURSE_COLOURS_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, number>)
      : {};
  } catch {
    return {};
  }
}
