export function isPdfMime(type: string): boolean {
  const base = type.split(';', 1)[0].trim().toLowerCase();
  return base === 'application/pdf' || base === 'text/pdf' || base === 'application/x-pdf';
}

export function hasPdfMagic(bytes: Uint8Array): boolean {
  return bytes.length >= 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}
