import { describe, expect, it } from "vitest";
import { detectFormat } from "../../../src/library/extraction/detect.ts";
import { readDocx, readPptx } from "../../../src/library/extraction/ooxml.ts";

// A ZIP with stored (uncompressed) members, enough for the reader's central
// directory and local header walk. Course files use deflate; the reader runs
// the same size and offset checks either way, and inflate is Node's own.
function stored(files: Array<[string, string]>): Uint8Array {
  const encode = (text: string) => new TextEncoder().encode(text);
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, body] of files) {
    const nameBytes = encode(name);
    const data = encode(body);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(8, 0, true); // stored
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    locals.push(local);

    const header = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(header.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(10, 0, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, nameBytes.length, true);
    centralView.setUint32(42, offset, true);
    header.set(nameBytes, 46);
    central.push(header);
    offset += local.length;
  }
  const directorySize = central.reduce((total, part) => total + part.length, 0);
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, files.length, true);
  eocdView.setUint16(10, files.length, true);
  eocdView.setUint32(12, directorySize, true);
  eocdView.setUint32(16, offset, true);

  const all = [...locals, ...central, eocd];
  const out = new Uint8Array(all.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const docx = (body: string) => stored([
  ["[Content_Types].xml", "<Types/>"],
  ["word/document.xml", `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`],
]);

describe("Word and PowerPoint reading", () => {
  it("reads Word paragraphs, tabs, breaks, and entities in order", async () => {
    const bytes = docx(
      '<w:p><w:r><w:t>Assignment 2 is due Friday.</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t xml:space="preserve">Bring &amp; cite the reading</w:t><w:tab/>' +
      '<w:t>Chapter 3</w:t><w:br/><w:t>Late work loses 10%.</w:t></w:r></w:p>',
    );
    const result = await readDocx(bytes);
    expect(result.status).toBe("success");
    expect(result.reason).toBeNull();
    expect(result.passages.map((passage) => passage.text).join("")).toBe(
      "Assignment 2 is due Friday.\nBring & cite the reading\tChapter 3\nLate work loses 10%.",
    );
  });

  it("orders PowerPoint slides by number, not by archive name", async () => {
    const slide = (text: string) =>
      `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p>` +
      `<a:p><a:r><a:t>Second line</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
    const bytes = stored([
      ["ppt/presentation.xml", "<p:presentation/>"],
      ["ppt/slides/slide10.xml", slide("Week 10")],
      ["ppt/slides/slide2.xml", slide("Week 2")],
    ]);
    const result = await readPptx(bytes);
    expect(result.status).toBe("success");
    const text = result.passages.map((passage) => passage.text).join("");
    expect(text.indexOf("Week 2")).toBeLessThan(text.indexOf("Week 10"));
    expect(text).toContain("Slide 1\nWeek 2");
  });

  it("fails plainly when the archive is damaged", async () => {
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(await readDocx(bytes)).toEqual({
      status: "failed",
      passages: [],
      omissions: [],
      reason: "The file could not be opened; its archive is damaged.",
    });
  });

  it("fails a file whose text is empty", async () => {
    const result = await readDocx(docx("<w:p><w:r><w:t>  </w:t></w:r></w:p>"));
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("The file has no text.");
  });
});

describe("Word and PowerPoint detection", () => {
  it("names a Word file from its member names", () => {
    expect(detectFormat(docx("<w:p/>"))).toEqual({ format: "docx" });
  });

  it("names a PowerPoint file from its member names", () => {
    const bytes = stored([["ppt/presentation.xml", "<p:presentation/>"]]);
    expect(detectFormat(bytes)).toEqual({ format: "pptx" });
  });

  it("keeps Excel unsupported, by its own name", () => {
    const bytes = stored([["xl/workbook.xml", "<workbook/>"]]);
    expect(detectFormat(bytes)).toEqual({ format: "unsupported", kind: "Excel workbook" });
  });

  it("keeps an unrelated ZIP under the broad label", () => {
    expect(detectFormat(stored([["photos/pic.txt", "hello"]]))).toEqual({
      format: "unsupported",
      kind: "ZIP archive (including Word, PowerPoint, and Excel files)",
    });
  });
});
