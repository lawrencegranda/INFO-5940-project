// Deadline read for issue 29 (rules 33 and 34). Read-only: it uses facts
// already stored and does not draft new ones or call a model.

import { findDates } from "./claims.ts";
import { precedenceView } from "./precedence.ts";
import type { Course } from "../domain.ts";
import type { LibraryStore, StoredFact } from "../store.ts";

export type DeadlineStanding = "applies" | "conflict";

export type DeadlineSource = {
  documentId: string;
  versionId: string;
  passage: number;
  textReadId?: string;
  passageId?: string;
};

export type DeadlineItem = {
  courseId: string;
  subject: string;
  value: string;
  date: string;
  quote: string;
  standing: DeadlineStanding;
  source: DeadlineSource;
};

export type UnparsedDeadline = {
  courseId: string;
  subject: string;
  value: string;
  quote: string;
  standing: DeadlineStanding;
  source: DeadlineSource;
};

export type DeadlineRange = {
  start: string | null;
  end: string | null;
  includePast: boolean;
};

export type DeadlineQuery = DeadlineRange & {
  // Null means every course. A list limits the read to those courses.
  courses: string[] | null;
};

export type DeadlineValue = {
  range: DeadlineRange;
  items: DeadlineItem[];
  unparsed: UnparsedDeadline[];
  notBuilt: Array<{ courseId: string; documentId: string; versionId: string }>;
};

export type DeadlineRead =
  { found: false } | { found: true; value: DeadlineValue };

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function localDay(now = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function parseDay(value: string): string | null {
  if (!DAY.test(value)) return null;
  const dates = findDates(value, Number(value.slice(0, 4)));
  return dates.length === 1 && dates[0] === value ? value : null;
}

function factKind(subject: string): "deadline" | "exam-date" | null {
  const kind = subject.slice(subject.lastIndexOf(":") + 1);
  return kind === "deadline" || kind === "exam-date" ? kind : null;
}

function parsedDay(value: string, capturedAt: string): string | null {
  const year = Number(capturedAt.slice(0, 4));
  const dates = findDates(value, Number.isInteger(year) ? year : 0);
  return dates.length === 1 ? dates[0] : null;
}

// The request window. include_past applies only when start is absent.
export function deadlineWindow(
  query: DeadlineRange,
  today: string,
): { start: string | null; end: string | null } {
  if (query.start) return { start: query.start, end: query.end };
  if (query.includePast) return { start: null, end: query.end };
  return { start: today, end: query.end };
}

function inWindow(
  day: string,
  window: { start: string | null; end: string | null },
): boolean {
  if (window.start && day < window.start) return false;
  if (window.end && day > window.end) return false;
  return true;
}

function currentClaims(
  result: ReturnType<typeof precedenceView<StoredFact>>[number],
): Array<{ fact: StoredFact; standing: DeadlineStanding }> {
  if (result.kind === "conflict") {
    return result.claims.map((fact) => ({ fact, standing: "conflict" }));
  }
  return [result.claim, ...result.agreeing].map((fact) => ({
    fact,
    standing: "applies",
  }));
}

export function deadlineQuery(
  params: URLSearchParams,
): { ok: true; query: DeadlineQuery } | { ok: false; error: string } {
  const start = params.get("start");
  const end = params.get("end");
  const past = params.get("include_past");
  const courses = [...new Set(params.getAll("course"))];
  if (start !== null && !parseDay(start)) {
    return { ok: false, error: "start must be a YYYY-MM-DD day." };
  }
  if (end !== null && !parseDay(end)) {
    return { ok: false, error: "end must be a YYYY-MM-DD day." };
  }
  if (past !== null && past !== "true" && past !== "false") {
    return { ok: false, error: "include_past must be true or false." };
  }
  if (courses.some((course) => course.trim() === "")) {
    return { ok: false, error: "course must be a course id." };
  }
  return {
    ok: true,
    query: {
      courses: params.has("course") ? courses : null,
      start,
      end,
      includePast: past === "true",
    },
  };
}

function factMatchesCurrentRead(
  store: LibraryStore,
  courseId: string,
  fact: StoredFact,
): boolean {
  const doc = store.getDocument(fact.source.documentId);
  if (!doc || doc.courseId !== courseId || doc.currentVersionId !== fact.source.versionId) {
    return false;
  }
  const read = store.selectedRead(fact.source.documentId);
  if (!read || read.versionId !== fact.source.versionId) return false;
  if (fact.source.textReadId !== undefined && read.textReadId !== fact.source.textReadId) {
    return false;
  }
  const passage = read.passages.find((item) => item.position === fact.source.passage);
  if (!passage) return false;
  if (fact.source.passageId !== undefined && passage.passageId !== fact.source.passageId) {
    return false;
  }
  return passage.text === fact.quote;
}

export function readDeadlines(
  store: LibraryStore,
  query: DeadlineQuery,
  today = localDay(),
): DeadlineRead {
  const known = store.listCourses();
  const selected =
    query.courses === null
      ? known
      : query.courses.map((id) => known.find((course) => course.id === id));
  if (selected.some((course) => !course)) return { found: false };
  const courses = selected.filter(
    (course): course is Course => course !== undefined,
  );

  const window = deadlineWindow(query, today);
  const items: DeadlineItem[] = [];
  const unparsed: UnparsedDeadline[] = [];
  const notBuilt: DeadlineValue["notBuilt"] = [];

  for (const course of courses) {
    const facts = store
      .listFacts(course.id)
      .filter((fact) => factKind(fact.subject) && factMatchesCurrentRead(store, course.id, fact));
    for (const result of precedenceView(course.id, facts)) {
      for (const { fact, standing } of currentClaims(result)) {
        const source: DeadlineSource = {
          documentId: fact.source.documentId,
          versionId: fact.source.versionId,
          passage: fact.source.passage,
          ...(fact.source.textReadId ? { textReadId: fact.source.textReadId } : {}),
          ...(fact.source.passageId ? { passageId: fact.source.passageId } : {}),
        };
        const shared = {
          courseId: course.id,
          subject: fact.subject,
          value: fact.value,
          quote: fact.quote,
          standing,
          source,
        };
        const day = parsedDay(fact.value, fact.capturedAt);
        if (!day) {
          unparsed.push(shared);
          continue;
        }
        if (!inWindow(day, window)) continue;
        items.push({ ...shared, date: day });
      }
    }
    for (const rebuild of store.listKnowledgeToRebuild(course.id)) {
      if (!rebuild.facts) continue;
      notBuilt.push({
        courseId: course.id,
        documentId: rebuild.documentId,
        versionId: rebuild.versionId,
      });
    }
  }

  items.sort(byItem);
  unparsed.sort(byItem);
  notBuilt.sort(
    (left, right) =>
      left.courseId.localeCompare(right.courseId) ||
      left.documentId.localeCompare(right.documentId),
  );
  return {
    found: true,
    value: {
      range: {
        start: query.start,
        end: query.end,
        includePast: query.includePast,
      },
      items,
      unparsed,
      notBuilt,
    },
  };
}

function byItem(
  left: { courseId: string; subject: string; source: DeadlineSource },
  right: { courseId: string; subject: string; source: DeadlineSource },
): number {
  return (
    left.courseId.localeCompare(right.courseId) ||
    left.subject.localeCompare(right.subject) ||
    left.source.documentId.localeCompare(right.source.documentId)
  );
}
