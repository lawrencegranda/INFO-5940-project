import type { Course } from '../library/domain.ts';
import type { SaveRow } from './save-flow.ts';

// The popup's Save request to the background worker, and the reply.
export type SaveMessage = { type: 'course-copilot/save'; tabId: number; pageAddress: string; pageToken?: string; documentId?: string; course: Course | null; selected: string[] };
export type SaveReply = { ok: true; rows: SaveRow[] } | { ok: false; error: string; pageChanged?: true };

export function isSaveMessage(message: unknown): message is SaveMessage {
  const m = message as SaveMessage;
  return typeof m === 'object' && m !== null && m.type === 'course-copilot/save'
    && Number.isInteger(m.tabId)
    && typeof m.pageAddress === 'string' && m.pageAddress.length > 0
    && (m.pageToken === undefined || (typeof m.pageToken === 'string' && m.pageToken.length > 0))
    && (m.documentId === undefined || (typeof m.documentId === 'string' && m.documentId.length > 0))
    && Array.isArray(m.selected) && m.selected.every((s) => typeof s === 'string')
    && (m.course === null || (typeof m.course === 'object' && typeof m.course?.id === 'string' && typeof m.course?.title === 'string'));
}
