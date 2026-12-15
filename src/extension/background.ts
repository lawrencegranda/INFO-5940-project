// Background service worker. It receives the popup's Save request, reads the
// page and the selected files through the content script, and alone sends the
// saves to the library on 127.0.0.1:4310. The save keeps running if the popup
// closes.
import { collectPage, fetchEmbedInPage } from './page.ts';
import { isSaveMessage, type SaveMessage, type SaveReply } from './messages.ts';
import { saveSelection } from './save-flow.ts';
import { FILE_ACCESS_MESSAGE, localPdf, saveLocalPdf } from './local-pdf.ts';

async function handleSave(message: SaveMessage): Promise<SaveReply> {
  try {
    if (message.pageAddress.startsWith('file://')) {
      if (!await chrome.extension.isAllowedFileSchemeAccess()) return { ok: false, error: FILE_ACCESS_MESSAGE };
      const file = localPdf(message.pageAddress);
      if (!file) return { ok: false, error: 'Open a local PDF to save it, or use Import files in Course Copilot.' };
      const stillOpen = async () => localPdf((await chrome.tabs.get(message.tabId)).url)?.address === file.address;
      if (!await stillOpen()) return { ok: false, pageChanged: true, error: 'The page changed. Review the current page before saving.' };
      const row = await saveLocalPdf(file, message.course, stillOpen);
      return { ok: true, rows: [row] };
    }
    const page = await collectPage(message.tabId);
    if (
      page.address !== message.pageAddress ||
      (message.pageToken !== undefined && page.pageToken !== message.pageToken) ||
      (message.documentId !== undefined && page.documentId !== message.documentId)
    ) {
      return { ok: false, pageChanged: true, error: 'The page changed. Review the current page before saving.' };
    }
    const rows = await saveSelection(
      page,
      { course: message.course, savePage: message.savePage, selected: message.selected },
      (address, options) => fetchEmbedInPage(message.tabId, address, options, page.pageToken, page.documentId),
    );
    return { ok: true, rows };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : 'The save could not start.' };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  // Only the popup (an extension page, no tab) may start a save.
  if (sender.tab || !isSaveMessage(message)) return false;
  void handleSave(message).then(sendResponse);
  return true;
});
