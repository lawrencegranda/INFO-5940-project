// One line handed from a page that is closing to the page it opens, such as
// "Removed “Syllabus”." after a file page removes its file and opens the
// course's files. Read once; a reload does not show it again.
let pending: string | null = null;

export function leaveNote(text: string): void {
  pending = text;
}

export function takeNote(): string | null {
  const text = pending;
  pending = null;
  return text;
}
