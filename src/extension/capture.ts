// Content script. Injected into the active tab only after the student opens
// the popup or clicks Save (activeTab). It reads the page and the files the
// student picked; it never contacts the library and never reads cookies.
import { loadCanvasOrigins } from '../canvas-file.ts';
import { cleanCapturedHtml } from './clean-html.ts';
import { findEmbeds } from './discover.ts';
import { readEmbed, type ReadOptions } from './embed-fetch.ts';
import type { PageCapture } from './save-flow.ts';

const PAGE_TOKEN = globalThis.courseCopilotCapture?.pageToken ?? crypto.randomUUID();

declare global {
  // eslint-disable-next-line no-var
  var courseCopilotCapture: {
    pageToken: string;
    collect(): Promise<PageCapture & { pageToken: string }>;
    fetchEmbed(address: string, options?: ReadOptions, expectedToken?: string): ReturnType<typeof readEmbed>;
  } | undefined;
}

globalThis.courseCopilotCapture = {
  pageToken: PAGE_TOKEN,
  async collect() {
    const address = location.href;
    if (document.contentType === 'application/pdf') {
      return { address, isPdf: true as const, html: '', embeds: [], pageToken: PAGE_TOKEN };
    }
    // A school Canvas address is remembered from an earlier page. Load it
    // before listing files, so this page groups them even without the header.
    await loadCanvasOrigins();
    // Follow-up Step 6: clean boilerplate/hidden chrome and scrub login tokens.
    return { address, html: cleanCapturedHtml(document), embeds: findEmbeds(document, address), pageToken: PAGE_TOKEN };
  },
  fetchEmbed(address: string, options?: ReadOptions, expectedToken?: string) {
    if (expectedToken && expectedToken !== PAGE_TOKEN) {
      return Promise.resolve({ failureReason: 'cancelled capture' });
    }
    return readEmbed(address, location.origin, fetch, options);
  },
};
