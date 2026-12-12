// Helpers for the popup and the worker to run the content script in a tab.
import type { EmbedRead, ReadOptions } from './embed-fetch.ts';
import type { PageCapture } from './save-flow.ts';

async function inject(tabId: number): Promise<void> {
  await chrome.scripting.executeScript({ target: { tabId }, files: ['capture.js'] });
}

export async function collectPage(tabId: number): Promise<PageCapture> {
  await inject(tabId);
  const [first] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => globalThis.courseCopilotCapture!.collect(),
  });
  if (!first?.result) throw new Error('This page could not be read. Chrome does not allow extensions on some pages.');
  return first.result;
}

export async function fetchEmbedInPage(tabId: number, address: string, options: ReadOptions = {}): Promise<EmbedRead> {
  const [first] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (target: string, pdfOnly: boolean) => globalThis.courseCopilotCapture!.fetchEmbed(target, { pdfOnly }),
    args: [address, options.pdfOnly === true],
  });
  if (!first?.result) throw new Error('The page closed before the file was read.');
  return first.result;
}
