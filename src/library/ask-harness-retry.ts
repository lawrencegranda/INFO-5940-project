// Retry instructions sent to the model during Ask. A sentence is removed from
// an answer only when the whole sentence is one of these instructions.

export const ASK_RETRY_BLANK_MAIN =
  "You returned passageIds with an empty text string. Write a concise grounded answer in text citing those passageIds, or return passageIds: [] with an explanation in notes.";

export function askRetrySourceOnly(documentId: string): string {
  return `Answer this question using only the requested document ${documentId}. Read its passages before answering.`;
}

export function askRetryMissingItem(item: string): string {
  return `None of your cited passages mention ${item}. Search or read files for ${item}; if no file in the selected courses mentions ${item}, do NOT substitute another assignment—return action="answer", text="", passageIds=[], and state in notes that ${item} is not mentioned.`;
}

export function askRetryUnsupported(details: string): string {
  return `Your answer included factual details (${details}) not found in the cited passages. Cite the exact passage containing those details or remove unsupported claims.`;
}

export function askRetryMultiCourse(courseIds: string[]): string {
  return `Multiple selected courses (${courseIds.join(", ")}) have relevant passages. Cover all matching courses with citations from each course, or explicitly ask in notes which course the user meant.`;
}

export const ASK_ALREADY_READ =
  "That exact read was already completed and its results are above. Choose a different read or return action=\"answer\" now.";

const RETRY_SENTENCE: RegExp[] = [
  /^You returned passageIds with an empty text string\.$/,
  /^Write a concise grounded answer in text citing those passageIds, or return passageIds: \[\] with an explanation in notes\.$/,
  /^Answer this question using only the requested document \S+\.$/,
  /^Read its passages before answering\.$/,
  /^None of your cited passages mention .+\.$/,
  /^Search or read files for .+;$/,
  /^if no file in the selected courses mentions .+, do NOT substitute another assignment—return action="answer", text="", passageIds=\[\], and state in notes that .+ is not mentioned\.$/,
  /^Your answer included factual details \(.+\) not found in the cited passages\.$/,
  /^Cite the exact passage containing those details or remove unsupported claims\.$/,
  /^Multiple selected courses \(.+\) have relevant passages\.$/,
  /^Cover all matching courses with citations from each course, or explicitly ask in notes which course the user meant\.$/,
  /^That exact read was already completed and its results are above\.$/,
  /^Choose a different read or return action="answer" now\.$/,
];

function keep(part: string): boolean {
  return !RETRY_SENTENCE.some((pattern) => pattern.test(part));
}

export function stripHarnessRetrySentences(text: string): string {
  return text
    .split(/\n+/)
    .map((line) =>
      line
        .split(/(?<=[.!?;])\s+/)
        .map((part) => part.trim())
        .filter((part) => part !== "" && keep(part))
        .join(" "),
    )
    .filter((line) => line !== "")
    .join("\n")
    .trim();
}