import { describe, expect, it } from "vitest";
import { detectFormat } from "../../../src/library/extraction/detect.ts";

const encode = (text: string) => new TextEncoder().encode(text);
const bytes = (...values: number[]) => new Uint8Array(values);

describe("format detection from leading bytes", () => {
  it("reads a PDF header", () => {
    expect(detectFormat(encode("%PDF-1.7\n%âãÏÓ\n1 0 obj"))).toEqual({ format: "pdf" });
  });

  it("reads a PDF header that follows a few junk bytes", () => {
    expect(detectFormat(encode("\n\n  %PDF-1.4\n"))).toEqual({ format: "pdf" });
  });

  it("reads HTML from a doctype", () => {
    expect(detectFormat(encode("<!DOCTYPE html><html><body>Syllabus</body></html>")))
      .toEqual({ format: "html" });
  });

  it("reads HTML after whitespace, a byte order mark, and a comment", () => {
    const html = new Uint8Array([0xef, 0xbb, 0xbf, ...encode("\n  <!-- saved page --><html>")]);
    expect(detectFormat(html)).toEqual({ format: "html" });
  });

  it("reads a fragment that opens with a common tag as HTML", () => {
    expect(detectFormat(encode("<div class=\"announcement\">Exam moved</div>")))
      .toEqual({ format: "html" });
  });

  it("does not take a tag-like word for HTML", () => {
    expect(detectFormat(encode("<boolean> values are true or false"))).toEqual({ format: "text" });
  });

  it("reads plain text", () => {
    expect(detectFormat(encode("Homework 3 is due Friday at 11:59 PM.\n")))
      .toEqual({ format: "text" });
  });

  it("passes empty bytes to the text reader, which decides", () => {
    expect(detectFormat(new Uint8Array())).toEqual({ format: "text" });
  });

  it("decides by bytes, not by what the text says about itself", () => {
    expect(detectFormat(encode("This file is a PDF: %PDF in name only"))).toEqual({
      format: "text",
    });
  });

  it.each([
    ["PNG image", bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)],
    ["JPEG image", bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10)],
    ["GIF image", encode("GIF89a")],
    ["WebP image", encode("RIFF\u0000\u0000\u0000\u0000WEBPVP8 ")],
    ["TIFF image", bytes(0x49, 0x49, 0x2a, 0x00, 0x08, 0x00)],
    ["WAV audio", encode("RIFF\u0000\u0000\u0000\u0000WAVEfmt ")],
    ["MP3 audio", encode("ID3\u0004\u0000")],
    ["MP4 or MOV video", bytes(0x00, 0x00, 0x00, 0x18, ...encode("ftypmp42"))],
    [
      "ZIP archive (including Word, PowerPoint, and Excel files)",
      bytes(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00),
    ],
  ])("names a %s as unsupported", (kind, input) => {
    expect(detectFormat(input)).toEqual({ format: "unsupported", kind });
  });

  it("calls unknown binary bytes unsupported", () => {
    expect(detectFormat(bytes(0x00, 0x01, 0x02, 0x41, 0x42))).toEqual({
      format: "unsupported",
      kind: "binary file",
    });
  });

  it("looks only at the first kilobyte", () => {
    const late = new Uint8Array([...encode("a".repeat(2048)), 0x00]);
    expect(detectFormat(late)).toEqual({ format: "text" });
  });
});
