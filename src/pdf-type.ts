// PDF recognition, shared by the extension and the library.
//
// Readers accept a PDF header anywhere in the first kilobyte: a byte-order
// mark, a mail wrapper, or leading whitespace can sit before "%PDF-". The same
// rule is used everywhere, so a file the extractor reads is never refused as
// "not a PDF" by capture and never splits a Canvas file's history.

// The shorter four-byte form: the old extension check accepted "%PDF" and the
// extractor accepted "%PDF-", so the shared rule takes the common part and
// widens only the window, not what counts as a PDF.
const PDF_MARKER = [0x25, 0x50, 0x44, 0x46, 0x2d]; // "%PDF-"
const PDF_HEADER_WINDOW = 1024;

export function isPdfMime(type: string): boolean {
  const base = type.split(';', 1)[0].trim().toLowerCase();
  return base === 'application/pdf' || base === 'text/pdf' || base === 'application/x-pdf';
}

export function hasPdfMagic(bytes: Uint8Array): boolean {
  const end = Math.min(bytes.length, PDF_HEADER_WINDOW) - PDF_MARKER.length;
  for (let offset = 0; offset <= end; offset += 1) {
    let matched = true;
    for (let i = 0; i < PDF_MARKER.length; i += 1) {
      if (bytes[offset + i] !== PDF_MARKER[i]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}
