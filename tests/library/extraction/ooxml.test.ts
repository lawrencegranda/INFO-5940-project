import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { detectFormat } from "../../../src/library/extraction/detect.ts";
import { readDocx, readPptx, readXlsx } from "../../../src/library/extraction/ooxml.ts";

// A ZIP with stored (uncompressed) members, enough for the reader's central
// directory and local header walk. Course files use deflate; the reader runs
// the same size and offset checks either way, and inflate is Node's own.
function stored(files: Array<[string, string]>, method: 0 | 8 = 0): Uint8Array {
  const encode = (text: string) => new TextEncoder().encode(text);
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, body] of files) {
    const nameBytes = encode(name);
    const raw = encode(body);
    const data = method === 8 ? deflateRawSync(raw) : raw;
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint16(8, method, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, raw.length, true);
    view.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    locals.push(local);

    const header = new Uint8Array(46 + nameBytes.length);
    const centralView = new DataView(header.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(10, method, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, raw.length, true);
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

function claimUncompressedSize(bytes: Uint8Array, member: string, claimed: number): Uint8Array {
  const copy = new Uint8Array(bytes);
  const view = new DataView(copy.buffer);
  let eocd = -1;
  for (let at = copy.length - 22; at >= 0; at -= 1) {
    if (view.getUint32(at, true) === 0x06054b50) {
      eocd = at;
      break;
    }
  }
  let at = view.getUint32(eocd + 16, true);
  const count = view.getUint16(eocd + 10, true);
  for (let index = 0; index < count; index += 1) {
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const name = new TextDecoder().decode(copy.subarray(at + 46, at + 46 + nameLength));
    if (name === member) {
      view.setUint32(at + 24, claimed, true);
      return copy;
    }
    at += 46 + nameLength + extra + comment;
  }
  throw new Error(member);
}

const docx = (body: string) => stored([
  ["[Content_Types].xml",
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    "</Types>"],
  ["word/document.xml",
    '<?xml version="1.0"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:body>${body}</w:body></w:document>`],
]);

describe("Word and PowerPoint reading", () => {
  it("treats a self-closing text run as empty", async () => {
    const bytes = docx(
      '<w:p><w:r><w:t xml:space="preserve"/><w:t>Visible</w:t></w:r></w:p>',
    );
    const text = (await readDocx(bytes)).passages.map((passage) => passage.text).join("");
    expect(text).toBe("Visible");
    expect(text).not.toContain("w:t");
  });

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

  it("keeps a line break inside a link", async () => {
    const bytes = docx(
      '<w:p><w:hyperlink r:id="rId1"><w:r><w:t>Before</w:t><w:br/><w:t>After</w:t></w:r></w:hyperlink></w:p>',
    );
    const text = (await readDocx(bytes)).passages.map((passage) => passage.text).join("");
    expect(text).toBe("Before\nAfter");
  });

  it("keeps a heading on its own line and decodes an entity once", async () => {
    const bytes = docx(
      '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Methods</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Results &lt; 10 and &amp;lt; 10</w:t></w:r></w:p>',
    );
    const text = (await readDocx(bytes)).passages.map((passage) => passage.text).join("");
    expect(text).toBe("Methods\nResults < 10 and &lt; 10");
  });

  it("refuses a Word file whose extra part claims to be larger than the cap", async () => {
    const bytes = claimUncompressedSize(stored([
      ["[Content_Types].xml", "<Types/>"],
      ["word/document.xml",
        '<?xml version="1.0"?>' +
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        "<w:body><w:p><w:r><w:t>Keep</w:t></w:r></w:p></w:body></w:document>"],
      ["word/styles.xml", "<w:styles/>"],
    ]), "word/styles.xml", 32 * 1024 * 1024 + 1);
    const result = await readDocx(bytes);
    expect(result.status).toBe("failed");
    expect(result.passages).toEqual([]);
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

  it("follows the presentation order when it differs from the file names", async () => {
    const slide = (text: string) =>
      `<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`;
    const bytes = stored([
      ["ppt/presentation.xml",
        '<p:presentation><p:sldIdLst><p:sldId r:id="rId2"/><p:sldId r:id="rId1"/></p:sldIdLst></p:presentation>'],
      ["ppt/_rels/presentation.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/>' +
        '<Relationship Id="rId2" Target="slides/slide2.xml"/></Relationships>'],
      ["ppt/slides/slide1.xml", slide("Second")],
      ["ppt/slides/slide2.xml", slide("First")],
    ]);
    const text = (await readPptx(bytes)).passages.map((passage) => passage.text).join("");
    expect(text.indexOf("First")).toBeLessThan(text.indexOf("Second"));
    expect(text).toContain("Slide 1\nFirst");
  });

  it("reads a repeated slide once", async () => {
    const slide =
      '<p:sld><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Once</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>';
    const bytes = stored([
      ["ppt/presentation.xml",
        '<p:presentation><p:sldIdLst><p:sldId r:id="rId1"/><p:sldId r:id="rId1"/></p:sldIdLst></p:presentation>'],
      ["ppt/_rels/presentation.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/></Relationships>'],
      ["ppt/slides/slide1.xml", slide],
    ]);
    const text = (await readPptx(bytes)).passages.map((passage) => passage.text).join("");
    expect(text.split("Once").length - 1).toBe(1);
  });

  it("does not keep a slide that is longer than the reading copy", async () => {
    const bytes = stored([
      ["ppt/slides/slide1.xml", `<a:t>${"A".repeat(1_000_001)}</a:t>`],
    ]);
    const result = await readPptx(bytes);
    expect(result.status).toBe("partial");
    expect(result.passages).toHaveLength(0);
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

describe("Excel reading", () => {
  const xlsx = stored([
    ["xl/workbook.xml",
      '<workbook><sheets><sheet name="Grades" sheetId="1" r:id="rId1"/>' +
      '<sheet name="Deadlines" sheetId="2" r:id="rId2"/></sheets></workbook>'],
    ["xl/_rels/workbook.xml.rels",
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet2.xml"/>' +
      '<Relationship Id="rId2" Target="/xl/worksheets/sheet1.xml"/></Relationships>'],
    ["xl/sharedStrings.xml",
      "<sst><si><t>Assignment</t></si><si><t>Due date</t></si>" +
      "<si><t>Essay &amp; notes</t></si></sst>"],
    ["xl/worksheets/sheet2.xml",
      '<worksheet><sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>' +
      '<row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>45000</v></c>' +
      '<c r="D2" t="inlineStr"><is><t>late loses 10%</t></is></c></row>' +
      "</sheetData></worksheet>"],
    ["xl/worksheets/sheet1.xml",
      '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Quiz 4</t></is></c>' +
      '<c r="B1" t="b"><v>1</v></c></row></sheetData></worksheet>'],
  ]);

  it("keeps an empty shared-string slot so later cells stay in place", async () => {
    const bytes = stored([
      ["xl/workbook.xml",
        '<workbook><sheets><sheet name="Quiz" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
      ["xl/sharedStrings.xml",
        "<sst><si/><si><t>Second</t></si><si><t>Third</t></si></sst>"],
      ["xl/worksheets/sheet1.xml",
        '<worksheet><sheetData><row r="1">' +
        '<c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c>' +
        "</row></sheetData></worksheet>"],
    ]);
    const text = (await readXlsx(bytes)).passages.map((passage) => passage.text).join("");
    expect(text).toContain("\tSecond\tThird");
    expect(text.startsWith("Second")).toBe(false);
  });

  it("reads shared and inline strings with each cell under its column", async () => {
    const result = await readXlsx(xlsx);
    expect(result.status).toBe("success");
    const text = result.passages.map((passage) => passage.text).join("");
    expect(text).toBe(
      "Grades\nAssignment\tDue date\nEssay & notes\t45000\t\tlate loses 10%\n\n" +
      "Deadlines\nQuiz 4\tTRUE",
    );
  });

  it("follows the workbook's sheet order, not the archive's", async () => {
    const result = await readXlsx(xlsx);
    const text = result.passages.map((passage) => passage.text).join("");
    expect(text.indexOf("Grades")).toBeLessThan(text.indexOf("Deadlines"));
  });

  it("names a spreadsheet from its member names", () => {
    expect(detectFormat(xlsx)).toEqual({ format: "xlsx" });
  });

  it("fails a spreadsheet that holds only empty sheets", async () => {
    const empty = stored([
      ["xl/workbook.xml", '<workbook><sheets/></workbook>'],
      ["xl/worksheets/sheet1.xml", "<worksheet><sheetData/></worksheet>"],
    ]);
    const result = await readXlsx(empty);
    expect(result.status).toBe("failed");
    expect(result.reason).toBe("The file has no text.");
  });

  function oneSheet(rows: string): Uint8Array {
    return stored([
      ["xl/workbook.xml",
        '<workbook><sheets><sheet name="Sparse" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml", `<worksheet><sheetData>${rows}</sheetData></worksheet>`],
    ]);
  }

  it("leaves out a cell past column XFD instead of expanding it", async () => {
    const bytes = oneSheet(
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Keep</t></is></c>' +
      '<c r="XFE1" t="inlineStr"><is><t>Drop</t></is></c>' +
      '<c r="AAAA1" t="inlineStr"><is><t>Nope</t></is></c></row>',
    );
    const result = await readXlsx(bytes);
    const text = result.passages.map((passage) => passage.text).join("");
    expect(result.status).toBe("success");
    expect(text).toContain("Keep");
    expect(text).not.toContain("Drop");
    expect(text).not.toContain("Nope");
    expect(result.reason).toContain("column XFD");
  });

  it("keeps spaced row and cell addresses and applies the column limit", async () => {
    const bytes = oneSheet(
      '<row r = "4"><c r = "A4" t="inlineStr"><is><t>Left</t></is></c>' +
      `<c r = 'C4' t="inlineStr"><is><t>Right</t></is></c>` +
      '<c r = "XFE4" t="inlineStr"><is><t>Outside Excel</t></is></c></row>' +
      '<row><c t="inlineStr"><is><t>Next</t></is></c></row>',
    );
    const result = await readXlsx(bytes);
    expect(result.status).toBe("success");
    expect(result.passages.map((passage) => passage.text).join("")).toContain("Left\t\tRight\nNext");
    expect(result.reason).toContain("column XFD");
  });

  it("numbers rows that do not name their own place", async () => {
    const sheet = (rows: string) => stored([
      ["xl/workbook.xml",
        '<workbook><sheets><sheet name="Sparse" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml", `<worksheet><sheetData>${rows}</sheetData></worksheet>`],
    ]);
    const both = await readXlsx(sheet(
      '<row><c t="inlineStr"><is><t>One</t></is></c></row>' +
      '<row><c t="inlineStr"><is><t>Two</t></is></c></row>',
    ));
    const after = await readXlsx(sheet(
      '<row r="3"><c t="inlineStr"><is><t>Third</t></is></c></row>' +
      '<row><c t="inlineStr"><is><t>Fourth</t></is></c></row>',
    ));
    const bothText = both.passages.map((passage) => passage.text).join("");
    const afterText = after.passages.map((passage) => passage.text).join("");
    expect(both.status).toBe("success");
    expect(bothText).toContain("One\nTwo");
    expect(after.status).toBe("success");
    expect(afterText).toContain("Third\nFourth");
  });

  it("writes a merged heading once and leaves the covered columns blank", async () => {
    const bytes = stored([
      ["xl/workbook.xml",
        '<workbook><sheets><sheet name="Sparse" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml",
        '<worksheet><sheetData><row r="1">' +
        '<c r="A1" t="inlineStr"><is><t>Heading</t></is></c>' +
        '<c r="D1" t="inlineStr"><is><t>End</t></is></c></row></sheetData>' +
        '<mergeCells count="1"><mergeCell ref="A1:C1"/></mergeCells></worksheet>'],
    ]);
    const result = await readXlsx(bytes);
    const text = result.passages.map((passage) => passage.text).join("");
    expect(result.status).toBe("success");
    expect(text).toContain("Heading\t\t\tEnd");
    expect(text).not.toContain("Heading\tHeading");
  });

  it("does not expand a merge that is too large to lay out", async () => {
    const bytes = stored([
      ["xl/workbook.xml",
        '<workbook><sheets><sheet name="Sparse" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml",
        '<worksheet><sheetData><row r="1">' +
        '<c r="A1" t="inlineStr"><is><t>Keep</t></is></c></row></sheetData>' +
        '<mergeCells count="1"><mergeCell ref="A1:XFD20000"/></mergeCells></worksheet>'],
    ]);
    const result = await readXlsx(bytes);
    const text = result.passages.map((passage) => passage.text).join("");
    expect(result.status).toBe("partial");
    expect(text).toContain("Keep");
    expect(result.reason).toContain("too large");
  });

  it("stops a sparse sheet once the laid-out cells pass the cap", async () => {
    const rows = Array.from({ length: 13 }, (_, index) => {
      const n = index + 1;
      return `<row r="${n}"><c r="XFD${n}" t="inlineStr"><is><t>ROW${n}</t></is></c></row>`;
    }).join("");
    const result = await readXlsx(oneSheet(rows));
    const text = result.passages.map((passage) => passage.text).join("");
    expect(result.status).toBe("partial");
    expect(result.reason).toContain("too large to lay out");
    expect(text).toContain("ROW1");
    expect(text).toContain("ROW12");
    expect(text).not.toContain("ROW13");
  });

  it("shares the cell budget across sheets", async () => {
    const rows = (label: string, count: number) => Array.from({ length: count }, (_, index) => {
      const n = index + 1;
      return `<row r="${n}"><c r="XFD${n}" t="inlineStr"><is><t>${label}${n}</t></is></c></row>`;
    }).join("");
    const bytes = stored([
      ["xl/workbook.xml",
        '<workbook><sheets><sheet name="One" sheetId="1" r:id="rId1"/>' +
        '<sheet name="Two" sheetId="2" r:id="rId2"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml", `<worksheet><sheetData>${rows("S1-", 7)}</sheetData></worksheet>`],
      ["xl/worksheets/sheet2.xml", `<worksheet><sheetData>${rows("S2-", 7)}</sheetData></worksheet>`],
    ]);
    const result = await readXlsx(bytes);
    const text = result.passages.map((passage) => passage.text).join("");
    expect(result.status).toBe("partial");
    expect(text).toContain("S1-7");
    expect(text).toContain("S2-5");
    expect(text).not.toContain("S2-6");
  });

  it("does not keep a cell whose text is past the reading budget", async () => {
    const huge = "A".repeat(1_000_001);
    const bytes = stored([
      ["xl/workbook.xml",
        '<workbook><sheets><sheet name="Huge" sheetId="1" r:id="rId1"/>' +
        '<sheet name="Next" sheetId="2" r:id="rId2"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml",
        `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>${huge}</t></is></c></row></sheetData></worksheet>`],
      ["xl/worksheets/sheet2.xml",
        '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Quiz</t></is></c></row></sheetData></worksheet>'],
    ]);
    const result = await readXlsx(bytes);
    const text = result.passages.map((passage) => passage.text).join("");
    expect(result.status).toBe("partial");
    expect(result.reason).toContain("too large to lay out");
    expect(text).not.toContain(huge);
    expect(text).not.toContain("Quiz");
  });

  it("reads a deflated sheet that quotes its attributes with single quotes", async () => {
    const bytes = stored([
      ["xl/workbook.xml",
        "<workbook><sheets><sheet name='Quiz' sheetId='1' r:id='rId1'/></sheets></workbook>"],
      ["xl/_rels/workbook.xml.rels",
        "<Relationships><Relationship Id='rId1' Target='worksheets/sheet1.xml'/></Relationships>"],
      ["xl/worksheets/sheet1.xml",
        "<worksheet><sheetData><row r='1'><c r='A1' t='inlineStr'><is><t>Kept</t></is></c></row></sheetData></worksheet>"],
    ], 8);
    const result = await readXlsx(bytes);
    expect(result.status).toBe("success");
    expect(result.passages.map((passage) => passage.text).join("")).toContain("Kept");
  });

  it("skips an empty text run instead of reading the markup after it", async () => {
    const inline = oneSheet(
      '<row r="1"><c t="inlineStr"><is><r><t/></r><r><t>Week one</t></r></is></c></row>',
    );
    const shared = stored([
      ["xl/sharedStrings.xml", '<sst><si><r><t/></r><r><t>Week one</t></r></si></sst>'],
      ["xl/workbook.xml",
        '<workbook><sheets><sheet name="Quiz" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels",
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml",
        '<worksheet><sheetData><row r="1"><c t="s"><v>0</v></c></row></sheetData></worksheet>'],
    ]);
    for (const bytes of [inline, shared]) {
      const result = await readXlsx(bytes);
      const text = result.passages.map((passage) => passage.text).join("");
      expect(result.status).toBe("success");
      expect(text).toContain("Week one");
      expect(text).not.toContain("<t>");
    }
  });

  it("keeps an unaddressed cell after column Z", async () => {
    const bytes = oneSheet(
      '<row r="1"><c r="Z1" t="inlineStr"><is><t>Zed</t></is></c>' +
      '<c t="inlineStr"><is><t>Next</t></is></c></row>',
    );
    const result = await readXlsx(bytes);
    const text = result.passages.map((passage) => passage.text).join("");
    expect(result.status).toBe("success");
    expect(text).toContain("Zed");
    expect(text).toContain("Next");
    expect(result.reason ?? "").not.toContain("column XFD");
  });

  it("puts cells in column order when the file lists them backwards", async () => {
    const bytes = oneSheet(
      '<row r="1"><c r="B1" t="inlineStr"><is><t>Keep</t></is></c>' +
      '<c r="A1" t="inlineStr"><is><t>Left</t></is></c></row>',
    );
    const result = await readXlsx(bytes);
    const text = result.passages.map((passage) => passage.text).join("");
    expect(result.status).toBe("success");
    expect(text).toContain("Left\tKeep");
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

  it("keeps an unrelated ZIP under the broad label", () => {
    expect(detectFormat(stored([["photos/pic.txt", "hello"]]))).toEqual({
      format: "unsupported",
      kind: "ZIP archive (including Word, PowerPoint, and Excel files)",
    });
    expect(detectFormat(stored([["readme.txt", "see word/document.xml"]]))).toEqual({
      format: "unsupported",
      kind: "ZIP archive (including Word, PowerPoint, and Excel files)",
    });
  });
});
