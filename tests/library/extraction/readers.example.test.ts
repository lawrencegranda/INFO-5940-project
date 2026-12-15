import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readHtml } from "../../../src/library/extraction/html.ts";
import { decodeUtf8, readText } from "../../../src/library/extraction/text.ts";

const fixture = (name: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/${name}`, import.meta.url)));
const encode = (text: string) => new TextEncoder().encode(text);

describe("plain-text reader", () => {
  it("reads a syllabus as one range passage with Unix line endings", async () => {
    const result = await readText(fixture("syllabus.txt"));
    expect(result.status).toBe("success");
    expect(result.omissions).toEqual([]);
    expect(result.reason).toBeNull();
    expect(result.passages).toHaveLength(1);
    const [passage] = result.passages;
    expect(passage.text).toContain("Homework 3 is due Friday, December 11, at 11:59 PM.");
    expect(passage.text).not.toContain("\r");
    expect(passage.location).toEqual({ kind: "range", start: 0, end: passage.text.length });
  });

  it("reports bytes that are not UTF-8 as an omission and keeps the rest", async () => {
    const result = await readText(fixture("latin1.txt"));
    expect(result.status).toBe("success");
    expect(result.omissions).toEqual([{ kind: "unreadable-bytes", count: 1 }]);
    expect(result.passages[0].text).toContain("Office hours");
  });

  it("does not count a replacement character the source wrote on purpose", () => {
    expect(decodeUtf8(encode("A � marks a missing glyph.")).unreadable).toBe(0);
  });

  it("drops a leading byte order mark", async () => {
    const result = await readText(new Uint8Array([0xef, 0xbb, 0xbf, ...encode("Week 1")]));
    expect(result.passages[0].text).toBe("Week 1");
  });

  it("fails an empty file", async () => {
    expect(await readText(new Uint8Array())).toEqual({
      status: "failed",
      passages: [],
      omissions: [],
      reason: "The file has no text.",
    });
  });

  it("fails a file of only whitespace", async () => {
    expect((await readText(encode(" \n\t\n"))).status).toBe("failed");
  });

  it("fails a file with no readable UTF-8 at all", async () => {
    const result = await readText(new Uint8Array([0xff, 0xfe, 0xa0, 0xa1]));
    expect(result).toMatchObject({ status: "failed", passages: [] });
    expect(result.reason).toBe("The file is not readable UTF-8 text.");
  });

  it("calls binary bytes unsupported, not text", async () => {
    const result = await readText(new Uint8Array([0x00, 0x01, 0x41, 0x42]));
    expect(result).toEqual({
      status: "unsupported",
      passages: [],
      omissions: [],
      reason: "The file contains binary data, not text.",
    });
  });
});

describe("HTML reader", () => {
  it("keeps visible text in reading order, one block per line", async () => {
    const result = await readHtml(fixture("announcement.html"));
    expect(result.status).toBe("success");
    expect(result.passages).toHaveLength(1);
    expect(result.passages[0].text).toBe(
      [
        "Exam moved",
        "The midterm moves to Thursday, December 10.",
        "Room: Gates G01",
        "Bring a calculator",
      ].join("\n"),
    );
  });

  it("drops scripts, styles, the head, hidden elements, and forms", async () => {
    const { passages } = await readHtml(fixture("announcement.html"));
    const text = passages[0].text;
    for (const dropped of ["tracker", "display: none", "Announcement", "Draft note", "Search", "Go", "query"]) {
      expect(text).not.toContain(dropped);
    }
  });

  it("reports embedded files once each and does not fetch them", async () => {
    const { omissions } = await readHtml(fixture("announcement.html"));
    expect(omissions).toEqual([
      { kind: "embedded-file", reference: "https://canvas.example.edu/files/42/preview" },
      { kind: "embedded-file", reference: "diagram.png" },
    ]);
  });

  it("gives a range location that covers the read", async () => {
    const { passages } = await readHtml(fixture("announcement.html"));
    expect(passages[0].location).toEqual({
      kind: "range",
      start: 0,
      end: passages[0].text.length,
    });
  });

  it("reads a fragment without html or body tags", async () => {
    const result = await readHtml(encode("<div>Exam <b>moved</b></div><p>Friday</p>"));
    expect(result.passages[0].text).toBe("Exam moved\nFriday");
  });

  it("decodes entities and skips comments", async () => {
    const result = await readHtml(encode("<p>Q&amp;A session<!-- internal --></p>"));
    expect(result.passages[0].text).toBe("Q&A session");
  });

  it("fails a page that is only scripts", async () => {
    expect(await readHtml(fixture("script-only.html"))).toEqual({
      status: "failed",
      passages: [],
      omissions: [],
      reason: "The page has no visible text.",
    });
  });

  it("fails an empty page", async () => {
    const result = await readHtml(new Uint8Array());
    expect(result.status).toBe("failed");
    expect(result.passages).toEqual([]);
  });

  it("never runs page scripts", async () => {
    const before = (globalThis as { pwned?: boolean }).pwned;
    await readHtml(encode("<p>Hi</p><script>globalThis.pwned = true</script>"));
    expect((globalThis as { pwned?: boolean }).pwned).toBe(before);
  });

  it("prefers main or role=main and skips navigation, hidden styles, and separates adjacent time tags", async () => {
    const html = `<!doctype html><html><body>
      <nav>Dashboard Courses Calendar</nav>
      <aside>30 unrelated threads</aside>
      <main>
        <div role="navigation">Breadcrumbs</div>
        <div style="display: none">Enable JavaScript</div>
        <div style="visibility: hidden">Hidden modal</div>
        <h1>Project Write-Up</h1>
        <table><tr><td><time>Nov 23 at 6:00PM</time><time>Dec 15 at 2:30PM</time></td></tr></table>
      </main>
    </body></html>`;
    const result = await readHtml(encode(html));
    expect(result.status).toBe("success");
    expect(result.passages[0].text).toBe("Project Write-Up\nNov 23 at 6:00PM Dec 15 at 2:30PM");
  });

  it("keeps prose that merely starts like a skip link", async () => {
    const html = `<!doctype html><html><body><main>
      <p>Skip to main content is a common accessibility pattern.</p>
      <p>Week 3 notes.</p>
    </main></body></html>`;
    const result = await readHtml(encode(html));
    expect(result.status).toBe("success");
    expect(result.passages[0].text).toContain("Skip to main content is a common accessibility pattern.");
  });

  it("drops a skip-to-content link inside the saved page", async () => {
    const html = `<!doctype html><html><body><main>
      <a href="#main">Skip to main content</a>
      <h1>Week 3</h1>
      <p>Bring the notes.</p>
    </main></body></html>`;
    const result = await readHtml(encode(html));
    expect(result.status).toBe("success");
    expect(result.passages[0].text.startsWith("Week 3")).toBe(true);
    expect(result.passages[0].text.toLowerCase()).not.toContain("skip to");
  });

  it("falls back to the full body when main is empty", async () => {
    const html = `<!doctype html><html><body><main></main><p>Standalone syllabus notice</p></body></html>`;
    const result = await readHtml(encode(html));
    expect(result.status).toBe("success");
    expect(result.passages[0].text).toBe("Standalone syllabus notice");
  });

  it("ignores main inside hidden or nav ancestors, keeps page-wide omissions, and preserves punctuation after time tags", async () => {
    const html = `<!doctype html><html><body>
      <div hidden><main>Archived panel</main></div>
      <nav><main>Nav panel</main></nav>
      <aside><iframe src="https://files.example.edu/handout.pdf"></iframe></aside>
      <main>
        <p style="display:none;display:block">Due <time>Friday</time>.</p>
      </main>
    </body></html>`;
    const result = await readHtml(encode(html));
    expect(result.status).toBe("success");
    expect(result.passages[0].text).toBe("Due Friday.");
    expect(result.omissions).toEqual([
      { kind: "embedded-file", reference: "https://files.example.edu/handout.pdf" },
    ]);
  });

  it("skips dialog modals, handles mixed display/visibility styles, and preserves wrapped table header button labels", async () => {
    const html = `<!doctype html><html><body><main>
      <table>
        <tr><th><span><button type="button">Project Write-Up</button></span></th><td>No Submission</td></tr>
      </table>
      <p style="display:none;visibility:visible">Hidden mixed</p>
      <p style="visibility:hidden;display:block">Also hidden</p>
      <dialog open><h1>Submit Assignment</h1></dialog>
      <div aria-modal="true">Unenroll from Course?</div>
    </main></body></html>`;
    const result = await readHtml(encode(html));
    expect(result.status).toBe("success");
    expect(result.passages[0].text).toBe("Project Write-Up\nNo Submission");
  });
});
