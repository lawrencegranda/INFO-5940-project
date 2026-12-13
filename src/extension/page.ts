// Helpers for the popup and the worker to run the content script in a tab.
import type { EmbedRead, ReadOptions } from './embed-fetch.ts';
import type { PageCapture } from './save-flow.ts';

export type CollectedPage = PageCapture & { pageToken: string; documentId?: string };

async function inject(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['capture.js'] });
}

export async function collectPage(tabId: number): Promise<CollectedPage> {
  await inject(tabId);
  const [first] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => globalThis.courseCopilotCapture!.collect(),
  });
  if (!first?.result) throw new Error('This page could not be read. Chrome does not allow extensions on some pages.');
  const documentId = first.documentId;
  return {
    ...first.result,
    pageToken: documentId ?? first.result.pageToken,
    ...(documentId ? { documentId } : {}),
  };
}

export async function fetchEmbedInPage(
  tabId: number,
  address: string,
  options: ReadOptions = {},
  expectedToken?: string,
  documentId?: string,
): Promise<EmbedRead> {
  const target = documentId ? { tabId, documentIds: [documentId] } : { tabId };
  const [first] = await chrome.scripting.executeScript({
    target,
    func: (targetUrl: string, pdfOnly: boolean, token: string) =>
      globalThis.courseCopilotCapture?.fetchEmbed(targetUrl, { pdfOnly }, token || undefined)
      ?? Promise.resolve({ failureReason: 'cancelled capture' as const }),
    args: [address, options.pdfOnly === true, expectedToken ?? ''],
  });
  if (!first?.result) throw new Error('The page closed before the file was read.');
  return first.result;
}
