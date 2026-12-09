// Writes the small PDF fixtures used by pdf.example.test.ts.
// Run from the repository root: node tests/library/extraction/fixtures/make-pdf-fixtures.mjs
// The PDFs are written by hand so each one has exactly the structure a test needs.
import { writeFileSync } from "node:fs";

const here = new URL("./", import.meta.url);

// A page is { text: string[] } (one line per entry), { graphicsOnly: true },
// or { missing: true } (the page tree points at an object that does not exist).
function buildPdf(pages) {
  const objects = [];
  const add = (body) => {
    objects.push(body);
    return objects.length;
  };

  const catalog = add(null);
  const pageTree = add(null);
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");

  const kids = [];
  for (const page of pages) {
    if (page.missing) {
      kids.push(9999);
      continue;
    }
    let stream;
    if (page.graphicsOnly) {
      stream = "0.2 0.4 0.8 rg 72 300 300 200 re f";
    } else {
      const lines = page.text.map(
        (line, index) =>
          `BT /F1 12 Tf 72 ${720 - index * 18} Td (${line.replace(/([()\\])/g, "\\$1")}) Tj ET`,
      );
      stream = lines.join("\n");
    }
    const content = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent ${pageTree} 0 R /MediaBox [0 0 612 792] ` +
          `/Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`,
      ),
    );
  }

  objects[catalog - 1] = `<< /Type /Catalog /Pages ${pageTree} 0 R >>`;
  objects[pageTree - 1] =
    `<< /Type /Pages /Kids [${kids.map((id) => `${id} 0 R`).join(" ")}] /Count ${kids.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, "latin1");
}

const fixtures = {
  "syllabus.pdf": buildPdf([
    { text: ["INFO 5940 Syllabus", "Homework 3 is due Friday, December 11."] },
    { text: ["The final exam is in Gates G01."] },
  ]),
  "figure-page.pdf": buildPdf([
    { text: ["Week 5 lecture notes"] },
    { graphicsOnly: true },
    { text: ["Quiz 2 covers weeks 4 and 5."] },
  ]),
  "stops-partway.pdf": buildPdf([
    { text: ["Project brief, page one"] },
    { text: ["Milestones, page two"] },
    { missing: true },
  ]),
  "scanned.pdf": buildPdf([{ graphicsOnly: true }, { graphicsOnly: true }]),
  "damaged.pdf": Buffer.concat([
    Buffer.from("%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R"),
    Buffer.from([0x00, 0xff, 0x13, 0x37, 0x00, 0x42]),
  ]),
};

for (const [name, bytes] of Object.entries(fixtures)) {
  writeFileSync(new URL(name, here), bytes);
}
