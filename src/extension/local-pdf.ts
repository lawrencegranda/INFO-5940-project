import type { Course } from '../library/domain.ts';
import { hasPdfMagic } from '../pdf-type.ts';
import { MAX_CAPTURE_BYTES, TOO_LARGE_REASON } from '../capture-size.ts';
import { toBase64 } from './embed-fetch.ts';
import type { SaveRow } from './save-flow.ts';
import { transfer } from './transfer.ts';

export const FILE_ACCESS_MESSAGE =
  'To save a local PDF, turn on “Allow access to file URLs” in the extension’s Chrome settings, or use Import files in Course Copilot.';

export function localPdf(address: string | undefined): { address: string; name: string } | null {
  if (!address?.startsWith('file://')) return null;
  try {
    const url = new URL(address);
    if (url.hostname || !/\.pdf$/i.test(decodeURIComponent(url.pathname))) return null;
    const name = decodeURIComponent(url.pathname.split('/').pop() ?? '');
    if (/[\\/]/.test(name)) return null;
    url.search = '';
    url.hash = '';
    return { address: url.href, name };
  } catch {
    return null;
  }
}

export async function saveLocalPdf(
  file: NonNullable<ReturnType<typeof localPdf>>,
  course: Course | null,
  stillOpen: () => Promise<boolean>,
  read: typeof fetch = fetch,
  send: typeof fetch = fetch,
): Promise<SaveRow> {
  const row = { address: file.address, label: file.name };
  let bytes: Uint8Array;
  try {
    const response = await read(file.address, { credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw new Error('Unreadable file');
    const declared = Number(response.headers.get('content-length') ?? '');
    if (Number.isFinite(declared) && declared > MAX_CAPTURE_BYTES) {
      return { ...row, outcome: 'Not saved', detail: TOO_LARGE_REASON };
    }
    bytes = new Uint8Array(await response.arrayBuffer());
  } catch {
    return { ...row, outcome: 'Not saved', detail: 'Could not read the open local PDF. Use Import files in Course Copilot.' };
  }
  if (bytes.byteLength > MAX_CAPTURE_BYTES) {
    return { ...row, outcome: 'Not saved', detail: TOO_LARGE_REASON };
  }
  if (!await stillOpen()) return { ...row, outcome: 'Not saved', detail: 'cancelled capture' };
  if (!hasPdfMagic(bytes)) return { ...row, outcome: 'Not saved', detail: "couldn't download the file" };
  // The download and the local library stay on the same machine. The source
  // record gets a digest for recapture and the displayed filename.
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(file.address));
  const importIdentity = 'browser-pdf:' + Array.from(new Uint8Array(hash), (byte) =>
    byte.toString(16).padStart(2, '0')).join('');
  try {
    const outcome = await transfer({
      place: { kind: 'local', displayName: file.name, importIdentity },
      course,
      bytesBase64: toBase64(bytes),
    }, send);
    return { ...row, outcome, detail: null };
  } catch (error) {
    return { ...row, outcome: 'Failed', detail: error instanceof Error ? error.message : 'The save did not reach the library.' };
  }
}
