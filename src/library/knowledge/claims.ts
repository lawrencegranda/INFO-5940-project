// C-10 course facts (Step 9; rules 24, 25, 30; US-16, US-25).
// Drafts facts from the citable passages of one document version. It opens no
// database: the caller saves `facts` with `store.saveFacts`.

import type { PassageDraft } from "../domain.ts";
import type { GatewayPassage, ModelGateway } from "../gateways/contracts.ts";
import { splitPassagesToFit } from "../gateways/fit-passages.ts";
import type { FactDraft } from "../store.ts";
import type { PublisherRole } from "./precedence.ts";

export type FactKind = "deadline" | "exam-date" | "exam-place";

export type FactsInput = {
  courseId: string;
  // The citable passages of one version, in order (`listCitablePassages`).
  // A fact cites a passage by its position in this list.
  passages: PassageDraft[];
  // Who published the source, decided by the caller. Never from the authority note.
  role: PublisherRole;
  // The capture day, YYYY-MM-DD. A date without a year takes this year.
  capturedAt: string;
};

export type RejectedFact = { fact: unknown; reason: string };

export type FactsResult = {
  facts: FactDraft[];
  // Model facts that failed the passage check (rule 25). Not saved.
  rejected: RejectedFact[];
  // Shown to the student when the model answered but its answer was unusable.
  error: string | null;
  // The model that drafted facts, or null when only the rule path ran.
  model: string | null;
};

// ---------------------------------------------------------------- dates

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const MONTH_NAME =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";

// A month in day-first order ("23 Nov"). After a number, a short month name is
// often the start of an ordinary word ("10 marks") and "may" is usually the
// verb ("Assignment 1 may be due"), so the month must end the word and "may"
// must be followed by a year, a punctuation mark, a line break, or the end of
// the text.
const DAY_MONTH =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may(?=\\s*(?:,?\\s*20\\d{2}\\b|[.,;:!?)\\n]|at\\s+\\d|$))|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?!\\w)";

// ISO, including a time ("2026-11-17T23:59:00Z" is kept as "2026-11-17"); month
// first ("Sep. 16", "November 2nd, 2026"); day first ("23 Nov", "2nd of
// November 2026"); and month/day/year with an explicit year ("11/2/2026",
// "11/2/26"). A bare "11/2" stays out: it is as often a fraction or a section
// number as a date. Timestamps store the calendar day written in the source,
// not the instant in a course timezone.
const DATE_PATTERN = new RegExp(
  [
    String.raw`\b(20\d{2})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b`,
    String.raw`\b${MONTH_NAME}\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(20\d{2})\b)?`,
    String.raw`\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?${DAY_MONTH}\.?(?:,?\s+(20\d{2})\b)?`,
    String.raw`\b(\d{1,2})/(\d{1,2})/(20\d{2}|\d{2})\b`,
  ].join("|"),
  "gi",
);

// "26" in "11/2/26" means 2026 in a saved course page, never 1926.
function twoDigitYear(two: number): number {
  return two <= 69 ? 2000 + two : 1900 + two;
}

function isoDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

type DateMatch = {
  index: number;
  // One past the last character of the date, so a sentence break can never
  // fall inside it ("Sep. 16").
  end: number;
  month: number;
  day: number;
  // Null when the text gives no year.
  year: number | null;
};

function monthNumber(name: string): number {
  return MONTHS[name.slice(0, 3).toLowerCase()];
}

// Every date-shaped match in the text, in order, before a year is chosen.
function dateMatches(text: string): DateMatch[] {
  return [...text.matchAll(DATE_PATTERN)].map((match): DateMatch => {
    const index = match.index ?? 0;
    const end = index + match[0].length;
    if (match[1] !== undefined) {
      return { index, end, year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
    }
    if (match[4] !== undefined) {
      return {
        index,
        end,
        year: match[6] ? Number(match[6]) : null,
        month: monthNumber(match[4]),
        day: Number(match[5]),
      };
    }
    if (match[7] !== undefined) {
      return {
        index,
        end,
        year: match[9] ? Number(match[9]) : null,
        month: monthNumber(match[8]),
        day: Number(match[7]),
      };
    }
    return {
      index,
      end,
      year: match[12].length === 2 ? twoDigitYear(Number(match[12])) : Number(match[12]),
      month: Number(match[10]),
      day: Number(match[11]),
    };
  });
}

// Every valid date in the text, as YYYY-MM-DD, in the order it appears.
export function findDates(text: string, year: number): string[] {
  const dates: string[] = [];
  for (const match of dateMatches(text)) {
    const date = isoDate(match.year ?? year, match.month, match.day);
    if (date) dates.push(date);
  }
  return dates;
}

// Whether the text contains a date the rules accept as a real calendar day.
export function hasDate(text: string): boolean {
  return dateMatches(text).some(
    (match) => isoDate(match.year ?? 2000, match.month, match.day) !== null,
  );
}

// A value that is exactly one date, as YYYY-MM-DD; otherwise null.
function oneDate(value: string, year: number): string | null {
  const dates = findDates(value, year);
  return dates.length === 1 ? dates[0] : null;
}

// ---------------------------------------------------------------- subjects

const EXAM_NAME = /^(midterm|final-exam|(exam|prelim|quiz)-\d+)$/;

// "HW #3" -> "homework-3", "Midterm Exam" -> "midterm".
export function subjectName(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/^hw-?(?=\d)/, "homework-")
    .replace(/^ps-?(?=\d)/, "problem-set-")
    .replace(/^midterm-exam$/, "midterm");
}

function dateKind(name: string): FactKind {
  return EXAM_NAME.test(name) ? "exam-date" : "deadline";
}

// ---------------------------------------------------------------- rule path

const DATE_WORDS =
  /\b(due|deadline|submit|submission|moved|extended|changed|rescheduled|postponed)\b/i;
const CHANGE_WORDS =
  /\b(moved|extended|changed|rescheduled|postponed|replaces|supersedes)\b/i;
// An item word, then at most one listed word ("Lab report 4"), then its number.
const NUMBERED_ITEM =
  /\b(final\s+project|course\s+project|final\s+exam|midterm(?:\s+exam)?|(?:project|assignment|homework|hw|problem\s+set|ps|quiz|lab|exam|prelim|reading)(?:\s+(?:report|proposal|response|write-?up|draft|reflection|memo|essay|checkpoint|milestone|presentation|part))?\s*#?\s*\d+)\b/i;

// Words that name which item of that kind is meant. Any other word in front
// ("the", "open", "short") says nothing about the item and is left out, so an
// "open presentation" stays the same subject it was before.
const ITEM_QUALIFIERS =
  "(exploratory|final|term|research|group|individual|team|midterm|draft)";
const ITEM_QUALIFIER = new RegExp(`^${ITEM_QUALIFIERS}$`, "i");

// "The first problem set will be handed out on Sep. 2" names the item with a
// word, not a digit. Named items accept the same qualifier so "the 2nd group
// report" and "Group report 2" are one subject.
const ORDINALS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
};
const ORDINAL_ITEM = new RegExp(
  String.raw`\b(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\d+(?:st|nd|rd|th))\s+` +
    String.raw`(?:${ITEM_QUALIFIERS}\s+)?` +
    String.raw`(problem\s+set|assignment|homework|hw|project|paper|exam|quiz|lab|presentation|proposal|write-?up|roadmap(?:\s+document)?|report)\b`,
  "i",
);

// Unnumbered items in prose ("the exploratory papers will be due on November
// 2"). Only nouns that rarely carry a point value, so "Assignment worth 10
// points" is not read as an item. One word in front of the noun distinguishes
// "exploratory paper" from "final paper" (rule 26: similar wording never
// merges two subjects). A number after the noun ("Group report 2") is part of
// the item, as it is for "Assignment 2", unless it starts a date ("report 2
// Nov", "report 2/15/2026").
const MONTH_WORD =
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const NAMED_ITEM = new RegExp(
  String.raw`\b(?:([A-Za-z][A-Za-z-]*)\s+)?` +
    String.raw`(problem\s+set|paper|write-?up|proposal|presentation|roadmap(?:\s+document)?|report)s?` +
    String.raw`(?:\s*#?\s*(\d+)(?!\s*\/|\s+(?:of\s+)?(?:${MONTH_WORD})\b))?\b`,
  "i",
);

function itemName(sentence: string): string | null {
  const ordinal = ORDINAL_ITEM.exec(sentence);
  if (ordinal) {
    const word = ordinal[1].toLowerCase();
    const number = ORDINALS[word] ?? Number(word.replace(/(?:st|nd|rd|th)$/, ""));
    const modifier = ordinal[2] ? `${ordinal[2]} ` : "";
    return subjectName(`${modifier}${ordinal[3]} ${number}`);
  }
  const numbered = NUMBERED_ITEM.exec(sentence);
  if (numbered) return subjectName(numbered[1]);
  const named = NAMED_ITEM.exec(sentence);
  if (!named) return null;
  const modifier = named[1] && ITEM_QUALIFIER.test(named[1]) ? `${named[1]} ` : "";
  const number = named[3] ? ` ${named[3]}` : "";
  return subjectName(`${modifier}${named[2]}${number}`);
}

// "posted", "replied", and "last activity" are thread metadata. Bare "updated"
// is too, but "updated to" is a reschedule.
const POST_METADATA = /\b(?:posted|replied|last\s+activity)\b|\bupdated\b(?!\s+to\b)/i;

const EXAM_DATE_CUE =
  /\b(?:due|deadline|held|scheduled|rescheduled|postponed|extended|moved|updated\s+to)\b/i;

// A colon that introduces a label, not the colon inside a time such as 11:59.
function hasLabelColon(span: string): boolean {
  for (const match of span.matchAll(/:/g)) {
    const at = match.index ?? 0;
    const before = span.slice(Math.max(0, at - 3), at);
    const after = span.slice(at + 1, at + 8);
    if (/\d\s*$/.test(before) && /^\s*\d/.test(after)) continue;
    return true;
  }
  return false;
}

// The cue has to sit between this subject and this date. A clock later in the
// sentence does not cancel a label colon, and a previous line is not a cue.
function pairCue(between: string): boolean {
  if (EXAM_DATE_CUE.test(between)) return true;
  if (/\bon\b/i.test(between)) return true;
  if (hasLabelColon(between)) return true;
  return /[()—–|]/.test(between) || /\s-\s/.test(between);
}

function leadingItemOnLine(line: string, titleOnly: boolean): string | null {
  const trimmed = line.trim();
  for (const pattern of [ORDINAL_ITEM, NUMBERED_ITEM, NAMED_ITEM]) {
    const anchored = new RegExp(`^${pattern.source}`, pattern.flags);
    const match = anchored.exec(trimmed);
    if (!match) continue;
    const name = itemName(match[0]);
    if (!name) continue;
    if (!titleOnly) return name;
    const rest = trimmed.slice(match[0].length).trim();
    if (rest === "" || /^[\s:.,;!?-]+$/u.test(rest)) return name;
  }
  return null;
}

function itemAtLineStart(line: string): string | null {
  return leadingItemOnLine(line, true);
}

function nearestSubjectBeforeDate(
  sentence: string,
  dateIndex: number,
): { name: string; index: number } | null {
  const spans: Array<{ index: number; name: string }> = [];
  for (const pattern of [ORDINAL_ITEM, NUMBERED_ITEM, NAMED_ITEM]) {
    const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`;
    for (const match of sentence.matchAll(new RegExp(pattern.source, flags))) {
      const index = match.index ?? 0;
      const name = itemName(match[0]);
      if (name) spans.push({ index, name });
    }
  }
  spans.sort((left, right) => left.index - right.index);
  let chosen: { name: string; index: number } | null = null;
  for (const span of spans) {
    if (span.index > dateIndex) break;
    chosen = span;
  }
  return chosen;
}

function examDateInPassage(
  passage: string,
  subjectKey: string,
  iso: string,
  year: number,
): boolean {
  for (const sentence of sentences(passage)) {
    if (POST_METADATA.test(sentence)) continue;
    const dates = sentenceDates(sentence, year).filter((entry) => !entry.ruledOut);
    for (const entry of dates) {
      if (entry.date !== iso) continue;
      const subject = nearestSubjectBeforeDate(sentence, entry.index);
      if (!subject || subject.name !== subjectKey) continue;
      if (pairCue(sentence.slice(subject.index, entry.index))) return true;
    }
  }
  return false;
}

function isPureDueFragment(line: string): boolean {
  const trimmed = line.trim();
  return /^(?:due|deadline)\b/i.test(trimmed) && itemName(trimmed) === null;
}

function isChangeOnlyLine(line: string): boolean {
  const trimmed = line.trim();
  return /^(?:moved|extended|changed|rescheduled|postponed)\s+to\b/i.test(trimmed) &&
    itemName(trimmed) === null;
}

// How far back a due word may sit and still belong to the date after it.
const DUE_WINDOW = 45;

// "not January 8", "instead of Dec 1", "rather than on Oct 7", "no longer due Nov 4",
// "not be held on Nov 4". "not due until Jan 8" keeps its date.
const RULED_OUT =
  /\b(?:not|instead\s+of|rather\s+than|no\s+longer)\s+(?:(?:be|due|held|on|by|the)\s+){0,3}$/i;

// The year among the dated year and its neighbours that puts the date closest
// to the dated date, so "December 28 to January 3, 2027" keeps 2026-12-28.
function closestYear(match: DateMatch, anchor: DateMatch & { year: number }): number {
  const target = Date.UTC(anchor.year, anchor.month - 1, anchor.day);
  return [anchor.year - 1, anchor.year, anchor.year + 1].reduce((best, year) =>
    Math.abs(Date.UTC(year, match.month - 1, match.day) - target) <
    Math.abs(Date.UTC(best, match.month - 1, match.day) - target)
      ? year
      : best,
  );
}

// The sentence's dates as YYYY-MM-DD, in order. A date without a year takes it
// from the nearest date in the sentence that has one, else from the save year.
function sentenceDates(
  sentence: string,
  saveYear: number,
): Array<{ date: string; index: number; ruledOut: boolean }> {
  const matches = dateMatches(sentence);
  const dated = matches.filter((match): match is DateMatch & { year: number } => match.year !== null);
  const dates: Array<{ date: string; index: number; ruledOut: boolean }> = [];
  for (const match of matches) {
    let year = match.year;
    if (year === null) {
      const anchor = [...dated].sort(
        (left, right) => Math.abs(left.index - match.index) - Math.abs(right.index - match.index),
      )[0];
      year = anchor ? closestYear(match, anchor) : saveYear;
    }
    const date = isoDate(year, match.month, match.day);
    if (date) {
      dates.push({
        date,
        index: match.index,
        ruledOut: RULED_OUT.test(sentence.slice(0, match.index)),
      });
    }
  }
  return dates;
}

// Sentence breaks, except one that would fall inside a date. The period in
// "Sep. 16" belongs to the date, so it must not end the sentence.
export function sentences(text: string): string[] {
  const spans = dateMatches(text);
  const parts: string[] = [];
  let start = 0;
  for (const match of text.matchAll(/\n+|(?<=[.!?])\s+/g)) {
    const cut = (match.index ?? 0) + match[0].length;
    if (spans.some((span) => cut > span.index && cut < span.end)) continue;
    parts.push(text.slice(start, cut));
    start = cut;
  }
  parts.push(text.slice(start));
  return parts.filter((part) => part.trim() !== "");
}

// Deadline sentences with an item name and a date, without a model.
export function ruleFacts(input: FactsInput): FactDraft[] {
  const year = Number(input.capturedAt.slice(0, 4));
  const facts: FactDraft[] = [];
  input.passages.forEach((passage, index) => {
    const parts = sentences(passage.text);
    let lastFact: FactDraft | null = null;
    for (let sentenceIndex = 0; sentenceIndex < parts.length; sentenceIndex += 1) {
      const sentence = parts[sentenceIndex];
      if (!DATE_WORDS.test(sentence)) {
        lastFact = null;
        continue;
      }
      const previous = sentenceIndex > 0 ? parts[sentenceIndex - 1] : "";
      let name = itemName(sentence);
      if (!name && isPureDueFragment(sentence)) {
        name = itemAtLineStart(previous);
      }
      if (!name && isChangeOnlyLine(sentence)) {
        name = leadingItemOnLine(previous, false);
      }
      if (!name) {
        lastFact = null;
        continue;
      }
      const dates = sentenceDates(sentence, year);
      const remaining = dates.filter((date) => !date.ruledOut);
      if (remaining.length === 0) {
        lastFact = null;
        continue;
      }
      const change = CHANGE_WORDS.test(sentence);
      // Without a change word, take the one date a due word sits closest
      // before ("handed out on Sep. 2 and due on Sep. 16"). Two dates that
      // both follow a due word cannot be told apart, so neither is taken.
      const value =
        remaining.length === 1
          ? remaining[0].date
          : change
            ? remaining[remaining.length - 1].date
            : (() => {
                const due = remaining.filter((date) =>
                  DATE_WORDS.test(sentence.slice(Math.max(0, date.index - DUE_WINDOW), date.index)),
                );
                return due.length === 1 ? due[0].date : null;
              })();
      if (!value) {
        lastFact = null;
        continue;
      }
      const fact: FactDraft = {
        subject: `${name}:${dateKind(name)}`,
        value,
        role: input.role,
        passage: index,
        capturedAt: input.capturedAt,
        origin: "rule",
      };
      // "moved from November 20 to November 22": the first date is replaced.
      if (change && dates[0].date !== value) fact.replaces = dates[0].date;
      // An unknown-role fact is not retired by `replaces`, so a following
      // change line drops the date it supersedes instead of leaving a conflict.
      if (isChangeOnlyLine(sentence) && lastFact?.subject === fact.subject) {
        const at = facts.lastIndexOf(lastFact);
        if (at >= 0) facts.splice(at, 1);
      }
      facts.push(fact);
      lastFact = fact;
    }
  });
  return unique(facts);
}

// ---------------------------------------------------------------- model path

type ModelFact = {
  subject: string;
  kind: FactKind;
  value: string;
  replaces: string | null;
  passageId: string;
};

export const FACT_SCHEMA = {
  type: "object",
  required: ["facts"],
  additionalProperties: false,
  properties: {
    facts: {
      type: "array",
      items: {
        type: "object",
        required: ["subject", "kind", "value", "replaces", "passageId"],
        additionalProperties: false,
        properties: {
          subject: { type: "string" },
          kind: { type: "string", enum: ["deadline", "exam-date", "exam-place"] },
          value: { type: "string" },
          replaces: { type: ["string", "null"] },
          passageId: { type: "string" },
        },
      },
    },
  },
} as const;

export const FACT_PROMPT = [
  "Find course facts in the passages: assignment and project deadlines, exam dates, and exam places.",
  "Return one fact per item and kind, with the item's name as `subject` (for example \"Assignment 2\" or \"Midterm\").",
  "`kind` is deadline, exam-date, or exam-place. For a date, give `value` as YYYY-MM-DD.",
  "If the passage changes an earlier value, put the earlier value in `replaces`; otherwise null.",
  "`passageId` is the id of the one passage that states the fact. Use only what the passages say.",
].join("\n");

function normalText(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function isModelFact(value: unknown): value is ModelFact {
  if (typeof value !== "object" || value === null) return false;
  const fact = value as Record<string, unknown>;
  return (
    typeof fact.subject === "string" &&
    (fact.kind === "deadline" || fact.kind === "exam-date" || fact.kind === "exam-place") &&
    typeof fact.value === "string" &&
    (fact.replaces === null || fact.replaces === undefined || typeof fact.replaces === "string") &&
    typeof fact.passageId === "string"
  );
}

// Rule 25: a model fact must cite a passage, and its values must be in it.
function checkModelFact(
  raw: unknown,
  input: FactsInput,
  year: number,
  delivered: Map<string, string>,
): { fact: FactDraft } | { reason: string } {
  if (!isModelFact(raw)) return { reason: "The answer is not a fact." };
  if (!/^\d+$/.test(raw.passageId) || Number(raw.passageId) >= input.passages.length) {
    return { reason: `Passage ${raw.passageId} is not one of this document's passages.` };
  }
  const index = Number(raw.passageId);
  const passage = delivered.get(raw.passageId);
  if (passage === undefined) return { reason: `Passage ${raw.passageId} was not sent with this request.` };
  const name = subjectName(raw.subject);
  if (!name) return { reason: "The fact names no subject." };

  let kind: FactKind;
  let value: string;
  let replaces: string | undefined;
  if (raw.kind === "exam-place") {
    kind = "exam-place";
    value = raw.value.trim();
    if (!value || !normalText(passage).includes(normalText(value))) {
      return { reason: `"${raw.value}" is not in passage ${index}.` };
    }
    if (raw.replaces) {
      if (!normalText(passage).includes(normalText(raw.replaces))) {
        return { reason: `"${raw.replaces}" is not in passage ${index}.` };
      }
      replaces = raw.replaces.trim();
    }
  } else {
    kind = dateKind(name);
    const inPassage = findDates(passage, year);
    const date = oneDate(raw.value, year);
    if (!date) return { reason: `"${raw.value}" is not a date.` };
    if (!inPassage.includes(date)) {
      return { reason: `The date ${date} is not in passage ${index}.` };
    }
    if (kind === "exam-date" && !examDateInPassage(passage, name, date, year)) {
      return {
        reason: `The date ${date} is not tied to an exam in passage ${index}.`,
      };
    }
    value = date;
    if (raw.replaces) {
      const earlier = oneDate(raw.replaces, year);
      if (!earlier || !inPassage.includes(earlier)) {
        return { reason: `The earlier date "${raw.replaces}" is not in passage ${index}.` };
      }
      replaces = earlier;
    }
  }

  const fact: FactDraft = {
    subject: `${name}:${kind}`,
    value,
    role: input.role,
    passage: index,
    capturedAt: input.capturedAt,
    origin: "model",
  };
  if (replaces !== undefined && replaces !== value) fact.replaces = replaces;
  return { fact };
}

// ---------------------------------------------------------------- both

function factKey(fact: FactDraft): string {
  return `${fact.subject}\u0000${fact.value}\u0000${fact.passage}`;
}

// The first fact with a subject, value, and passage is kept; rule facts come first.
function unique(facts: FactDraft[]): FactDraft[] {
  const seen = new Set<string>();
  return facts.filter((fact) => {
    const key = factKey(fact);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Rule facts always; model facts that pass the passage check when the model
// answers. `unavailable` keeps the rule facts with no error (the no-model path).
// `invalid_output` keeps the rule facts and reports the error.
export async function draftFacts(
  input: FactsInput,
  gateway: ModelGateway,
): Promise<FactsResult> {
  const rules = ruleFacts(input);
  if (input.passages.length === 0) {
    return { facts: rules, rejected: [], error: null, model: null };
  }

  const passages: GatewayPassage[] = input.passages.map((passage, index) => ({
    passageId: String(index),
    text: passage.text,
    location: passage.location,
  }));
  const requests = splitPassagesToFit(gateway, {
      scope: { kind: "course", courseId: input.courseId },
      prompt: FACT_PROMPT,
      passages,
      schema: FACT_SCHEMA,
  }, 4);
  if (!requests) {
    return { facts: rules, rejected: [], error: "The saved passages exceed the local model context. Facts found without the model are kept.", model: null };
  }

  const year = Number(input.capturedAt.slice(0, 4));
  const accepted: FactDraft[] = [];
  const rejected: RejectedFact[] = [];
  let model: string | null = null;
  let error: string | null = null;
  for (const request of requests) {
    let result;
    try {
      result = await gateway.generate<{ facts: unknown }>(request);
    } catch (cause) {
      result = { status: "unavailable" as const, reason: String(cause) };
    }
    if (result.status === "unavailable") {
      if (model) error = "The local model could not read all sections. Previously verified facts are kept.";
      break;
    }
    if (result.status === "invalid_output" || !Array.isArray(result.data?.facts)) {
      const reason = result.status === "invalid_output" ? result.reason : "the answer has no list of facts";
      error = `The model's course facts could not be used: ${reason}. Facts found without the model are kept.`;
      break;
    }
    const delivered = new Map(request.passages.map((passage) => [passage.passageId, passage.text]));
    model = result.model;
    for (const raw of result.data.facts) {
      const checked = checkModelFact(raw, input, year, delivered);
      if ("fact" in checked) accepted.push(checked.fact);
      else rejected.push({ fact: raw, reason: checked.reason });
    }
  }
  return {
    facts: unique([...rules, ...accepted]),
    rejected,
    error,
    model,
  };
}
