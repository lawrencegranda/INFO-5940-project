// One budget for a saved file, shared by the extension and the library.
//
// The library reads a save request as JSON with the file's bytes in base64,
// so the request body is about 4/3 the file size. A browser capture larger
// than the body limit would be buffered in full and then refused, which reads
// to the student as a failed save with no useful reason. Both sides use these
// numbers so a file is refused before it is sent, with a plain explanation.

// The library's request body limit for a save (server.ts).
export const SAVE_BODY_MAX_BYTES = 16_000_000;

// The largest file whose base64 form, plus a small JSON envelope, fits in that
// body: 11,000,000 bytes become 14,666,668 characters.
export const MAX_CAPTURE_BYTES = 11_000_000;

// What the popup says when it refuses a file. Says the limit, not the reason,
// because the student cannot change the transport.
export const TOO_LARGE_REASON = "Too large to save (over 11 MB).";

// What the popup says when a download stops sending before the file arrives.
export const STALLED_REASON = "The download stopped before the file arrived.";
