// Pure display rules for the library page (plan Step 3). No React, no fetch:
// screens call these so every screen words jobs, dates, originals, and tags
// the same way. Screen rules are in `frontend-components.md`.
import { detectFormat } from "../library/extraction/detect.ts";
import { hasDate, sentences } from "../library/knowledge/claims.ts";

// ---- Jobs (screen rule 2, US-23) -------------------------------------------

export type JobTone = "done" | "waiting" | "problem";

export type JobView = {
  kindLabel: string;
  label: string;
  tone: JobTone;
  // Why it failed, or what a successful read left out, in plain words
  // (`plainReason`); `details` holds any addresses the library listed.
  reason: string | null;
  details: string[];
  canRetry: boolean;
};

// The text reader's notes, said the way a student would: "45 images or files
// inside this page weren't read" instead of "45 embedded files were not read:
// https://…". The addresses move to `details`. A note this does not recognise
// is passed through unchanged, so nothing is ever claimed that the library did
// not say (screen rule 2).
export function plainReason(message: string | null): { text: string | null; details: string[] } {
  if (message === null) return { text: null, details: [] };
  let text = message;
  let details: string[] = [];
  const embedded = /(\d+) embedded (?:file was|files were) not read: ([\s\S]*?)(?:, and (\d+) more)?\.$/.exec(text);
  if (embedded) {
    const count = Number(embedded[1]);
    // Follow-up Step 6: an address is shown without its query, which can hold
    // a login token in notes saved before tokens were removed at capture.
    details = embedded[2]
      .split(", ")
      .map((item) => item.trim().split(/[?#]/, 1)[0])
      .filter((item) => item !== "");
    if (embedded[3]) details.push(`and ${embedded[3]} more`);
    const plain = count === 1
      ? "1 image or file inside this page wasn't read."
      : `${count} images or files inside this page weren't read.`;
    text = text.slice(0, embedded.index) + plain;
  }
  text = text
    .replace(/(\d+) bytes? (?:was|were) not valid UTF-8 and (?:is|are) shown as \uFFFD\./, (_all, count: string) =>
      Number(count) === 1 ? "1 character couldn't be read and is shown as \uFFFD." : `${count} characters couldn't be read and are shown as \uFFFD.`)
    .replace(/ no text layer and (was|were) not read\./, (_all, verb: string) =>
      ` only a picture of text (likely scanned), so ${verb === "was" ? "it was" : "they were"} not read.`);
  return { text, details };
}

const KIND_LABELS: Readonly<Record<string, string>> = {
  "text-read": "Text",
  "word-search": "Word search",
  summary: "Summary",
  "meaning-search": "Meaning search",
};

export function jobKindLabel(kind: string | undefined): string {
  if (kind === undefined || kind === "") return "Text";
  return Object.hasOwn(KIND_LABELS, kind) ? KIND_LABELS[kind] : kind;
}

// Only `succeeded` is ever shown as done. An unknown status is shown as it is
// and never as done. Wording agreed with Iris on 2026-12-09: say what the
// result means for the student, not the job's state.
export function jobView(job: {
  kind?: string;
  status: string;
  message: string | null;
}): JobView {
  const kindLabel = jobKindLabel(job.kind);
  const plain = plainReason(job.message && job.message.trim() !== "" ? job.message : null);
  const message = plain.text;
  const details = plain.details;
  switch (job.status) {
    case "succeeded":
      return {
        kindLabel,
        label: isTextRead(job.kind) ? "Ready to search" : "Done",
        tone: "done",
        reason: message,
        details,
        // A read can be run again: course facts come from it, and a page saved
        // while the local model was busy has none until it is.
        canRetry: isTextRead(job.kind),
      };
    case "pending":
      return { kindLabel, label: "Waiting", tone: "waiting", reason: null, details: [], canRetry: false };
    case "failed":
      return {
        kindLabel,
        label: "Couldn't read",
        tone: "problem",
        reason: message ?? "The file may be damaged.",
        details,
        canRetry: true,
      };
    case "unsupported":
      return {
        kindLabel,
        label: "No text found",
        tone: "problem",
        reason: message ?? "Images and scanned pages can't be read yet.",
        details,
        canRetry: true,
      };
    default:
      return {
        kindLabel,
        label: `Unknown status: ${job.status || "none"}`,
        tone: "problem",
        reason: message,
        details,
        canRetry: false,
      };
  }
}

function isTextRead(kind: string | undefined): boolean {
  return kind === undefined || kind === "" || kind === "text-read";
}

// ---- Inbox groups -----------------------------------------------------------

export type InboxGroup = "attention" | "reading" | "ready";

export const INBOX_GROUPS: ReadonlyArray<{ id: InboxGroup; label: string }> = [
  { id: "attention", label: "Couldn't read" },
  { id: "reading", label: "Still reading" },
  { id: "ready", label: "Ready to add" },
];

// A file with any failed or unreadable job goes under "Couldn't read". A file
// with a job still waiting is being read. Everything else is ready to add to a
// course.
export function inboxGroup(jobs: ReadonlyArray<{ status: string }>): InboxGroup {
  if (jobs.some((job) => job.status === "failed" || job.status === "unsupported")) {
    return "attention";
  }
  if (jobs.some((job) => job.status === "pending")) return "reading";
  return "ready";
}

// ---- Dates (screen rule 3, US-12) ------------------------------------------

const DAY = /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/;

const DAY_FORMAT = new Intl.DateTimeFormat("en-US", {
  year: "numeric",
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

const DAY_FORMAT_THIS_YEAR = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

// The library stores days as `YYYY-MM-DD`. Anything missing or unreadable is
// "Unknown", never a guessed date. Given today, a day in the same year leaves
// the year out ("Dec 8"), as the other dates on the page do.
export function dayLabel(value: string | null | undefined, today?: string): string {
  const match = value ? DAY.exec(value) : null;
  if (!match) return "Unknown";
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return "Unknown";
  }
  return today && today.slice(0, 4) === match[1] ? DAY_FORMAT_THIS_YEAR.format(date) : DAY_FORMAT.format(date);
}

export type DateLine = { label: string; value: string };

// "Saved", and "Saved again" only when the same copy was saved again on a
// later day. "Saved again" is when the library last received these same
// bytes, not proof that the course site still says this.
export function savedDates(
  document: {
    firstSaved: string | null;
    lastConfirmed: string | null;
  },
  today?: string,
): DateLine[] {
  const saved = dayLabel(document.firstSaved, today);
  const again = dayLabel(document.lastConfirmed, today);
  const lines: DateLine[] = [{ label: "Saved", value: saved }];
  if (again !== "Unknown" && again !== saved) {
    lines.push({ label: "Saved again", value: again });
  }
  return lines;
}

// ---- File names (issue 14) -------------------------------------------------

// A web address names the file by its last path segment when that looks like
// a file name ("syllabus.pdf"). A course-site page is named by what it is
// ("Canvas discussion 1124595", "Canvas page: Week 3 reading"), and any other
// page by its site and the words of its path ("example.edu · week 3 handout"),
// until the library keeps page titles. A local place is already its file name.
const PAGE_KINDS: ReadonlyArray<readonly [string, RegExp, string]> = [
  ["Canvas", /\/courses\/\d+\/discussion_topics\/(\d+)/, "discussion"],
  ["Canvas", /\/courses\/\d+\/announcements\/(\d+)/, "announcement"],
  ["Canvas", /\/courses\/\d+\/announcements\/?$/, "announcements"],
  ["Canvas", /\/courses\/\d+\/assignments\/(\d+)/, "assignment"],
  ["Canvas", /\/courses\/\d+\/assignments\/?$/, "assignments"],
  ["Canvas", /\/courses\/\d+\/quizzes\/(\d+)/, "quiz"],
  ["Canvas", /\/courses\/\d+\/files\/(\d+)/, "file"],
  ["Canvas", /\/courses\/\d+\/assignments\/syllabus\/?$/, "syllabus"],
  ["Canvas", /\/courses\/\d+\/modules\/?$/, "modules"],
  ["Canvas", /\/courses\/\d+\/?$/, "course home"],
  ["Ed", /\/courses\/\d+\/discussion\/(\d+)/, "discussion"],
  ["Ed", /\/courses\/\d+\/lessons\/(\d+)/, "lesson"],
  ["Gradescope", /\/courses\/\d+\/assignments\/(\d+)/, "assignment"],
];

function pathWords(segment: string): string {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    // Keep the raw segment.
  }
  return decoded.replace(/[-_+]+/g, " ").replace(/\s+/g, " ").trim();
}

export function placeName(place: { kind: string; label: string; name?: string }): string {
  const named = place.name?.trim() ?? "";
  if (named !== "") return named;
  if (place.kind !== "web") return place.label;
  let url: URL;
  try {
    url = new URL(place.label);
  } catch {
    return place.label;
  }
  const segments = url.pathname.split("/").filter(Boolean);
  const last = segments[segments.length - 1] ?? "";
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    // Keep the raw segment.
  }
  if (/\p{L}.*\.[\p{L}\p{N}]{1,8}$/u.test(decoded)) return decoded;
  const site = siteName(place) ?? url.host;
  for (const [name, pattern, kind] of PAGE_KINDS) {
    if (site !== name) continue;
    const match = pattern.exec(url.pathname);
    if (match) return `${name} ${kind}${match[1] ? ` ${match[1]}` : ""}`;
  }
  const page = /\/pages\/([^/]+)\/?$/.exec(url.pathname);
  if (page && (site === "Canvas" || site === "Ed")) return `${site} page: ${pathWords(page[1])}`;
  const host = url.host.replace(/^www\./, "");
  // The last path words that are not just a number ("handout 3", not "wiki").
  const words = [...segments].reverse().map(pathWords).find((word) => word !== "" && !/^\d+$/.test(word));
  const where = site === host ? host : site;
  return words ? `${where} · ${words}` : where;
}

// The name a file is listed under: the title the student gave it, else a name
// recorded with any of its places, else a name read from the first place's
// address, else "Untitled file".
export function documentName(document: {
  documentTitle: string;
  places?: ReadonlyArray<{ kind: string; label: string; name?: string }>;
}): string {
  const title = document.documentTitle.trim();
  if (title !== "") return title;
  // A newer save can record the real name on a later place, so any stored name
  // beats guessing from a legacy address such as Canvas's "/download". A
  // local place's label is the file name the import was given.
  const recorded = document.places
    ?.map((place) => (place.name ?? (place.kind === "local" ? place.label : "")).trim())
    .find((name) => name !== "");
  if (recorded) return recorded;
  const place = document.places?.[0];
  const name = place ? placeName(place).trim() : "";
  return name === "" ? "Untitled file" : name;
}

// ---- Word search (Step 7) ---------------------------------------------------

// The searched words: runs of letters, numbers and combining marks in any
// script, NFC-normalized and lower case, like the library's `/hits` search.
// "期中" and "midterm" are both words; punctuation and spaces split them.
export function searchWords(query: string): string[] {
  return query.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
}

// A file name as the name search reads it.
export function searchableName(name: string): string {
  return name.normalize("NFC").toLowerCase();
}

export type SnippetPart = { text: string; match: boolean };

// A short piece of `text` around the first searched word, cut at spaces, with
// every searched word marked. Null when no word is in the text.
export function snippet(
  original: string,
  words: readonly string[],
  before = 60,
  after = 160,
): SnippetPart[] | null {
  // Positions are found in, and cut from, the same NFC text.
  const text = original.normalize("NFC");
  const lower = text.toLowerCase();
  const positions = words
    .map((word) => lower.indexOf(word))
    .filter((index) => index >= 0);
  if (words.length === 0 || positions.length === 0) return null;
  const at = Math.min(...positions);
  let start = Math.max(0, at - before);
  let end = Math.min(text.length, at + after);
  if (start > 0) {
    const space = text.indexOf(" ", start);
    start = space >= 0 && space < at ? space + 1 : at;
  }
  if (end < text.length) {
    const space = text.lastIndexOf(" ", end);
    if (space > at) end = space;
  }
  let piece = text.slice(start, end).replace(/\s+/g, " ");
  if (end < text.length) piece = piece.replace(/[\s.,;:!?]+$/, "");
  piece = piece.trim();
  const pattern = new RegExp(
    `(${[...words].sort((a, b) => b.length - a.length).join("|")})`,
    "giu",
  );
  const parts: SnippetPart[] = [];
  if (start > 0) parts.push({ text: "…", match: false });
  for (const chunk of piece.split(pattern)) {
    if (chunk === "") continue;
    parts.push({ text: chunk, match: words.includes(chunk.toLowerCase()) });
  }
  if (end < text.length) parts.push({ text: "…", match: false });
  return parts;
}

// ---- New course ids (Step 4 findings) --------------------------------------

// An id for a course the student names. Letters and digits in any script are
// kept, lower-cased; everything else becomes "-". Never empty, never "." or
// "..", never holds a control character, and never one of `taken`.
export function newCourseId(title: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const slug = title
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  const base = Array.from(slug).slice(0, 60).join("").replace(/-+$/g, "") || "course";
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
  return id;
}

// ---- Originals (screen rule 8, Question 8, US-07) --------------------------

export type OriginalView =
  | { kind: "pdf" }
  | { kind: "html" }
  | { kind: "text" }
  // Word and PowerPoint cannot be laid out in the page; their saved reading
  // copy is shown instead while the original stays downloadable.
  | { kind: "docx" }
  | { kind: "pptx" }
  | { kind: "xlsx" }
  | { kind: "download"; reason: string };

// Uses the library's own detector, so the page shows a file the way the
// library read it. Never throws.
export function originalView(bytes: Uint8Array): OriginalView {
  try {
    const detection = detectFormat(bytes);
    if (detection.format === "unsupported") {
      return {
        kind: "download",
        reason: `This is a ${detection.kind}. Download it to open it.`,
      };
    }
    return { kind: detection.format };
  } catch {
    return { kind: "download", reason: "The page cannot show this file. Download it to open it." };
  }
}

// ---- Tags (US-10) ----------------------------------------------------------

// Tags are typed as one comma-separated line. Spaces around a tag are
// dropped, inner runs of spaces become one, empty tags are dropped, and a
// repeated tag is kept once. A tag cannot contain a comma.
export function parseTags(text: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of text.split(",")) {
    const tag = part.trim().replace(/\s+/g, " ");
    if (tag !== "" && !seen.has(tag)) {
      seen.add(tag);
      tags.push(tag);
    }
  }
  return tags;
}

export function formatTags(tags: readonly string[]): string {
  return tags.join(", ");
}

// ---- Course pages (Step 7, screen rules 16 to 19) --------------------------
// "Coming up", the dates that differ, and the check page all read the
// library's conflicts route. These rules turn its subjects and claims into
// what the student sees. They invent no item and no date.

// A subject is `<item>:<kind>`, such as `assignment-4:deadline`.
export function subjectItem(subject: string): string {
  const at = subject.lastIndexOf(":");
  return at < 0 ? subject : subject.slice(0, at);
}

export function subjectKind(subject: string): string {
  const at = subject.lastIndexOf(":");
  return at < 0 ? "" : subject.slice(at + 1);
}

// Screen rule 19. Hyphens become spaces, common short forms are spelled out,
// and known compound words keep their hyphen. Any other key is shown as it
// is, with a capital first letter, so no name is invented.
const SHORT_FORMS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(?:ps|pset) (\d+)$/, "problem set $1"],
  [/^hw (\d+)$/, "homework $1"],
  [/^rr (\d+)$/, "reading response $1"],
  // "A1" reaches here as "a 1", because a digit after a letter starts a new run
  // in the stored key. Both spellings are the same shorthand.
  [/^a ?(\d+)$/, "assignment $1"],
];

const COMPOUNDS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\bcheck in\b/g, "check-in"],
  [/\bfollow up\b/g, "follow-up"],
  [/\bpre lab\b/g, "pre-lab"],
  [/\bmid term\b/g, "midterm"],
];

export function itemName(key: string): string {
  let name = key.replace(/-+/g, " ").replace(/\s+/g, " ").trim();
  if (name === "") return key;
  for (const [pattern, spelled] of SHORT_FORMS) {
    if (pattern.test(name)) {
      name = name.replace(pattern, spelled);
      break;
    }
  }
  for (const [pattern, kept] of COMPOUNDS) name = name.replace(pattern, kept);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// A library day, `YYYY-MM-DD`, that is a real calendar day.
export function isDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && dayLabel(value) !== "Unknown";
}

function dayNumber(value: string): number {
  return Math.round(Date.parse(`${value}T00:00:00Z`) / 86_400_000);
}

// Whole days from `today` to `value`; negative in the past.
export function daysFrom(today: string, value: string): number {
  return dayNumber(value) - dayNumber(today);
}

// Today on the student's own clock, as a library day.
export function todayDay(now: Date = new Date()): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export type WeekTab = "this" | "next" | "later" | "past";

export const WEEK_TABS: ReadonlyArray<{ id: WeekTab; label: string }> = [
  { id: "this", label: "This week" },
  { id: "next", label: "Next week" },
  { id: "later", label: "Later" },
  { id: "past", label: "Past" },
];

// Screen rule 17. This week runs from today to Sunday, next week from Monday
// to Sunday, Later is everything after, and Past is everything before today.
export function weekTab(value: string, today: string): WeekTab {
  const away = daysFrom(today, value);
  if (away < 0) return "past";
  const weekday = new Date(Date.parse(`${today}T00:00:00Z`)).getUTCDay();
  const thisWeekEnds = (7 - weekday) % 7;
  if (away <= thisWeekEnds) return "this";
  if (away <= thisWeekEnds + 7) return "next";
  return "later";
}

function formatDay(value: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: "UTC" }).format(
    Date.parse(`${value}T00:00:00Z`),
  );
}

// The year is shown only when it is not this year.
function withYear(value: string, today: string | undefined): Intl.DateTimeFormatOptions {
  return today && value.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {};
}

// "Thu, Dec 10". Any other value is shown as it is.
export function shortDay(value: string, today?: string): string {
  if (!isDay(value)) return value;
  return formatDay(value, { weekday: "short", month: "short", day: "numeric", ...withYear(value, today) });
}

// "Thursday, December 10". Any other value is shown as it is.
export function longDay(value: string, today?: string): string {
  if (!isDay(value)) return value;
  return formatDay(value, { weekday: "long", month: "long", day: "numeric", ...withYear(value, today) });
}

// The heading of one day in "Coming up".
export function dayHeading(value: string, today: string): string {
  const away = daysFrom(today, value);
  if (away === 0) return "Today";
  if (away === 1) return "Tomorrow";
  if (away === -1) return "Yesterday";
  return formatDay(value, { weekday: "long" });
}

export function howFar(value: string, today: string): string {
  if (!isDay(value)) return "";
  const away = daysFrom(today, value);
  if (away === 0) return "Today";
  if (away === 1) return "Tomorrow";
  if (away === -1) return "Yesterday";
  return away > 1 ? `In ${away} days` : `${-away} days ago`;
}

export function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

// ---- Where a file came from (screen rules 17, 18, 22) ----------------------

const SITES: ReadonlyArray<readonly [RegExp, string]> = [
  [/(^|\.)instructure\.com$|(^|\.)canvas\./, "Canvas"],
  [/(^|\.)edstem\.org$/, "Ed"],
  [/(^|\.)piazza\.com$/, "Piazza"],
  [/(^|\.)gradescope\.com$/, "Gradescope"],
];

// The site a web file came from, by name when the page knows it ("Canvas",
// "Ed"), else its host. Null for a file imported from the computer.
export function siteName(place: { kind: string; label: string }): string | null {
  if (place.kind !== "web") return null;
  let host: string;
  try {
    host = new URL(place.label).host.toLowerCase();
  } catch {
    return place.label;
  }
  for (const [pattern, name] of SITES) if (pattern.test(host)) return name;
  return host.replace(/^www\./, "");
}

// The first web place of a file, which "Open on <site>" goes to.
export function webPlace<P extends { kind: string; label: string }>(
  places: ReadonlyArray<P> | undefined,
): P | null {
  return places?.find((place) => place.kind === "web") ?? null;
}

// "Canvas", "Ed", or "Imported": the short word for where one file came from.
export function fileSource(document: {
  places?: ReadonlyArray<{ kind: string; label: string }>;
}): string {
  const web = webPlace(document.places);
  if (web) return siteName(web) ?? "Saved from the web";
  return document.places?.some((place) => place.kind === "local") ? "Imported" : "Saved file";
}

// Screen rule 17: where an item is written. "Canvas", "Canvas and Ed",
// "an imported file", "Canvas and 2 imported files". `documents` holds one
// entry per file; a file the page could not read is "a saved file".
export function writtenIn(
  documents: ReadonlyArray<{ places?: ReadonlyArray<{ kind: string; label: string }> } | null>,
): string {
  const sites: string[] = [];
  let imported = 0;
  let unknown = 0;
  for (const document of documents) {
    const web = document ? webPlace(document.places) : null;
    const site = web ? siteName(web) : null;
    if (site) {
      if (!sites.includes(site)) sites.push(site);
    } else if (document?.places?.some((place) => place.kind === "local")) {
      imported += 1;
    } else {
      unknown += 1;
    }
  }
  const parts = [...sites];
  if (imported > 0) parts.push(imported === 1 ? "an imported file" : `${imported} imported files`);
  if (unknown > 0) parts.push(unknown === 1 ? "a saved file" : `${unknown} saved files`);
  if (parts.length <= 1) return parts[0] ?? "a saved file";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

// ---- Courses (screen rule 16) ------------------------------------------------

export const COURSE_COLOURS = 6;

// One of the six course colours, by slot 0 to 5 (larger numbers wrap).
export function courseColour(slot: number): string {
  return `var(--course-${(((slot % COURSE_COLOURS) + COURSE_COLOURS) % COURSE_COLOURS) + 1})`;
}

// Each course keeps its colour once it has one, so adding or removing a
// course never repaints the others. A course without a colour gets the one
// fewest current courses use, the lowest slot on a tie: the first six
// courses get six different colours, in the order given. Kept entries for
// courses that are gone stay as they are and free their colour.
export function assignCourseColours(
  ids: readonly string[],
  kept: Readonly<Record<string, number>>,
): Record<string, number> {
  const slots: Record<string, number> = { ...kept };
  const use = new Array<number>(COURSE_COLOURS).fill(0);
  const isSlot = (value: unknown): value is number =>
    Number.isInteger(value) && (value as number) >= 0 && (value as number) < COURSE_COLOURS;
  for (const id of ids) {
    if (isSlot(slots[id])) use[slots[id]] += 1;
    else delete slots[id];
  }
  for (const id of ids) {
    if (slots[id] !== undefined) continue;
    const slot = use.indexOf(Math.min(...use));
    slots[id] = slot;
    use[slot] += 1;
  }
  return slots;
}

// "INFO 5940" from "INFO 5940 Applied Generative AI". A title that does not
// start with a course code is used whole.
export function courseShortName(title: string): string {
  const code = /^([A-Za-z]{2,6})\s*-?\s*(\d{3,5}[A-Za-z]?)\b/.exec(title.trim());
  return code ? `${code[1].toUpperCase()} ${code[2]}` : title.trim() || title;
}

// ---- Items and their dates (screen rules 17 and 18) -------------------------

// The parts of a stored fact the page reads.
export type ItemClaim = {
  subject: string;
  value: string;
  quote: string;
  capturedAt: string;
  source: { documentId: string };
};

// A conflicts result, as the route sends it.
export type ItemResult<C extends ItemClaim = ItemClaim> =
  | { kind: "applies"; subject: string; claim: C; agreeing: C[]; disagreements: C[] }
  | { kind: "conflict"; subject: string; claims: C[] };

export type ValueGroup<C extends ItemClaim = ItemClaim> = { value: string; claims: C[] };

export type CourseItem<C extends ItemClaim = ItemClaim> = {
  key: string;
  exam: boolean;
  // Every value the saved files give, earliest first. More than one means
  // the files differ; the page never picks one.
  dates: ValueGroup<C>[];
  places: ValueGroup<C>[];
};

// Every current claim of a result. A claim an instructor update replaced
// (`superseded`) is left out: it is no longer current in the library. Every
// fact's publisher is `unknown` for now, so no claim is left out today.
function currentClaims<C extends ItemClaim>(result: ItemResult<C>): C[] {
  return result.kind === "applies"
    ? [result.claim, ...result.agreeing, ...result.disagreements]
    : result.claims;
}

function groupByValue<C extends ItemClaim>(claims: readonly C[]): ValueGroup<C>[] {
  const groups = new Map<string, C[]>();
  for (const claim of claims) groups.set(claim.value, [...(groups.get(claim.value) ?? []), claim]);
  return [...groups]
    .map(([value, grouped]) => ({ value, claims: grouped }))
    .sort((left, right) => (left.value < right.value ? -1 : left.value > right.value ? 1 : 0));
}

// One entry per assignment or exam: deadlines and exam dates, and exam places.
export function courseItems<C extends ItemClaim>(results: ReadonlyArray<ItemResult<C>>): CourseItem<C>[] {
  const byKey = new Map<string, { exam: boolean; dates: C[]; places: C[] }>();
  for (const result of results) {
    const kind = subjectKind(result.subject);
    const key = subjectItem(result.subject);
    const entry = byKey.get(key) ?? { exam: false, dates: [], places: [] };
    if (kind === "exam-place") {
      entry.places.push(...currentClaims(result));
    } else if (kind === "deadline" || kind === "exam-date") {
      entry.dates.push(...currentClaims(result));
      if (kind === "exam-date") entry.exam = true;
    } else {
      continue;
    }
    byKey.set(key, entry);
  }
  return [...byKey]
    .filter(([, entry]) => entry.dates.length > 0)
    .map(([key, entry]) => ({
      key,
      exam: entry.exam,
      dates: groupByValue(entry.dates),
      places: groupByValue(entry.places),
    }));
}

// The earliest date of an item that is today or later, or null.
export function nextDate(item: CourseItem, today: string): string | null {
  return item.dates.map((group) => group.value).find((value) => isDay(value) && daysFrom(today, value) >= 0) ?? null;
}

// Screen rule 18: items whose files give different dates and that still have
// a date ahead.
export function differs(item: CourseItem): boolean {
  return item.dates.length > 1;
}

// The documents a group of claims comes from, once each, in claim order.
export function claimDocuments<C extends ItemClaim>(claims: readonly C[]): Array<{ documentId: string; claims: C[] }> {
  const byDocument = new Map<string, C[]>();
  for (const claim of claims) {
    const id = claim.source.documentId;
    byDocument.set(id, [...(byDocument.get(id) ?? []), claim]);
  }
  return [...byDocument].map(([documentId, grouped]) => ({ documentId, claims: grouped }));
}

// ---- Quotes (screen rule 18) ---------------------------------------------------

// A stored fact's quote is the whole passage it was found in, which can be a
// long part of a page. The page shows the sentences of that quote that name
// the item and give a date: the file's own words, cut at sentence ends the
// way the library's date rules cut them. With no such sentence, the sentences
// that name the item; with none of those, the whole quote. Nothing is added.
export function quoteExcerpt(quote: string, item: string): string {
  const parts = sentences(quote)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence !== "");
  // A sentence that names the item but gives no date keeps the next sentence
  // when that one gives the date ("Assignment 4: Agents. Due December 16.").
  const named: string[] = [];
  parts.forEach((sentence, index) => {
    if (!namesItem(sentence, item)) return;
    const next = parts[index + 1];
    named.push(
      !hasDate(sentence) && next && hasDate(next) ? `${sentence} ${next}` : sentence,
    );
  });
  const dated = named.filter((sentence) => hasDate(sentence));
  const chosen = dated.length > 0 ? dated : named;
  return chosen.length > 0 ? chosen.join(" … ") : quote.trim();
}

// The sentence, written the way the library writes subject keys ("PS9" is
// "problem-set-9", "HW #3" is "homework-3"), contains the item's key. A plural
// noun ("exploratory papers") names the singular subject it creates.
function namesItem(sentence: string, item: string): boolean {
  const build = (split: boolean): string => {
    const base = split
      // A digit after a letter starts a new run, as in claims.subjectName, so
      // "Quiz3" produces "quiz-3" and matches a key stored today.
      ? sentence.toLowerCase().replace(/([a-z])(\d)/g, "$1-$2")
      : sentence.toLowerCase();
    return base
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^|-)hw-?(?=\d)/g, "$1homework-")
      .replace(/(^|-)ps-?(?=\d)/g, "$1problem-set-")
      .replace(/(^|-)midterm-exam(?=-|$)/g, "$1midterm");
  };
  // Both spellings: a key stored before the split ("lab4") and one stored after
  // it ("lab-4") must each find their sentence, or the excerpt falls back to
  // the whole passage.
  return [true, false].some((split) => {
    const key = build(split);
    const singular = key.replace(/s(?=-|$)/g, "");
    return `-${key}-`.includes(`-${item}-`) || `-${singular}-`.includes(`-${item}-`);
  });
}

// ---- Ask (plan Step 10) ---------------------------------------------------------

// How long a question has been waiting, as text that changes once a second:
// "5 seconds", "1 minute 20 seconds". Changing text is not motion (rule 21).
export function elapsedLabel(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  const secondText = plural(seconds, "second", "seconds");
  if (minutes === 0) return secondText;
  const minuteText = plural(minutes, "minute", "minutes");
  return seconds === 0 ? minuteText : `${minuteText} ${secondText}`;
}

// Where a passage is in its file. A PDF passage names its page; a text range
// has no page to name.
export function passageWhere(location: { kind: "page"; page: number } | { kind: "range" }): string {
  return location.kind === "page" ? `Page ${location.page}` : "Passage";
}

// Passages grouped by the file they come from, files in the order they are
// first cited and passages in the order given. Nothing is merged or dropped.
export function passagesByFile<P extends { ref: { documentId: string } }>(
  passages: readonly P[],
): Array<{ documentId: string; passages: P[] }> {
  const byFile = new Map<string, P[]>();
  for (const passage of passages) {
    const id = passage.ref.documentId;
    byFile.set(id, [...(byFile.get(id) ?? []), passage]);
  }
  return [...byFile].map(([documentId, grouped]) => ({ documentId, passages: grouped }));
}

// The first part of a long quote, cut at a word and marked with "…", for the
// collapsed view (rule 20). A short quote is returned whole and `cut` is false.
export function quoteStart(quote: string, max = 280): { text: string; cut: boolean } {
  const trimmed = quote.trim();
  const points = [...trimmed];
  if (points.length <= max) return { text: trimmed, cut: false };
  const head = points.slice(0, max).join("");
  const space = head.search(/\s\S*$/);
  return { text: `${(space > max / 2 ? head.slice(0, space) : head).trimEnd()} …`, cut: true };
}

// Example questions for the empty Ask box (rule 23), made only from the
// course's own assignments and exams, soonest first. Each is worded so the
// course's word search can find it: the item's name, plus "due" only when a
// file that dates the item says "due". Nothing is invented.
export function askExamples(items: readonly CourseItem[], today: string, max = 4): string[] {
  const order = [...items].sort((left, right) => {
    const a = nextDate(left, today) ?? `~${left.dates[0]?.value ?? ""}`;
    const b = nextDate(right, today) ?? `~${right.dates[0]?.value ?? ""}`;
    return a < b ? -1 : a > b ? 1 : 0;
  });
  const out: string[] = [];
  for (const item of order) {
    const name = itemName(item.key);
    const saysDue = item.dates.some((group) => group.claims.some((claim) => /\bdue\b/i.test(claim.quote)));
    const example = !item.exam && saysDue ? `${name} due` : name;
    if (!out.includes(example)) out.push(example);
    if (out.length === max) break;
  }
  return out;
}

// ---- Imported before (Step 12a) ----------------------------------------------

export type ImportedFile = {
  documentId: string;
  name: string;
  // Null while the file waits in the inbox.
  courseId: string | null;
  firstSaved: string | null;
};

// Files imported from this computer, newest first, from the inbox and every
// course's file list. A file saved from the web is not an import. The name is
// the one the file had on the computer unless the student gave it a title.
export function importedBefore(
  lists: ReadonlyArray<{
    courseId: string | null;
    documents: ReadonlyArray<{
      id: string;
      documentTitle: string;
      firstSaved: string | null;
      places?: ReadonlyArray<{ kind: string; label: string }>;
    }>;
  }>,
): ImportedFile[] {
  const seen = new Set<string>();
  const files: ImportedFile[] = [];
  for (const list of lists) {
    for (const document of list.documents) {
      const local = document.places?.find((place) => place.kind === "local");
      if (!local || seen.has(document.id)) continue;
      seen.add(document.id);
      const title = document.documentTitle.trim();
      files.push({
        documentId: document.id,
        name: title !== "" ? title : local.label.trim() || "Untitled file",
        courseId: list.courseId,
        firstSaved: document.firstSaved,
      });
    }
  }
  return files.sort(
    (a, b) => (b.firstSaved ?? "").localeCompare(a.firstSaved ?? "") || a.name.localeCompare(b.name),
  );
}
