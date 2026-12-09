import type { PassageDraft } from "../domain.ts";

// The longest passage, in characters. Short enough to quote as a citation,
// long enough to keep a heading with the sentence that follows it.
export const MAX_PASSAGE_LENGTH = 600;

// A passage may end early at a paragraph break once it is this long.
const MIN_PARAGRAPH_PASSAGE = 200;

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

// Where to cut a line that is longer than the limit: after the last sentence
// end, else after the last space, else at the limit. Never between the two
// halves of a surrogate pair.
function cutPoint(line: string, limit: number): number {
  const window = line.slice(0, limit);
  const sentence = Math.max(
    window.lastIndexOf(". "),
    window.lastIndexOf("? "),
    window.lastIndexOf("! "),
  );
  if (sentence > 0) return sentence + 2;
  const space = window.lastIndexOf(" ");
  if (space > 0) return space + 1;
  return isHighSurrogate(line.charCodeAt(limit - 1)) ? limit - 1 : limit;
}

// Lines keep their "\n", so the pieces joined in order equal the text.
function linesOf(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

function piecesOf(text: string, limit: number): string[] {
  const pieces: string[] = [];
  for (let line of linesOf(text)) {
    while (line.length > limit) {
      const cut = cutPoint(line, limit);
      pieces.push(line.slice(0, cut));
      line = line.slice(cut);
    }
    if (line !== "") pieces.push(line);
  }
  return pieces;
}

// Splits one read into passages with character-range locations. The passages
// cover the whole text with no gap and no overlap, so joining their text in
// order gives the text back, and every range points into it (rule 18, US-04).
export function splitPassages(text: string, limit = MAX_PASSAGE_LENGTH): PassageDraft[] {
  const passages: PassageDraft[] = [];
  let start = 0;
  let current = "";

  const close = () => {
    if (current === "") return;
    const end = start + current.length;
    passages.push({ text: current, location: { kind: "range", start, end } });
    start = end;
    current = "";
  };

  for (const piece of piecesOf(text, limit)) {
    const paragraphBreak = current.endsWith("\n\n");
    if (current.length + piece.length > limit) close();
    else if (paragraphBreak && current.length >= MIN_PARAGRAPH_PASSAGE) close();
    current += piece;
  }
  close();
  return passages;
}
