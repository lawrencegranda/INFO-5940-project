# Course Copilot capture extension

Saves the page you are viewing, and the files on it that you pick, to the local Course Copilot library. Nothing is saved until you click Save. The extension never reads or sends cookies, tokens or passwords.

## Build and load

1. Start the library: `npm start` (it listens on `http://127.0.0.1:4310`).
2. Build the extension: `node scripts/build-extension.mjs` (becomes `npm run build:extension` after the shared dependency merge). The output is `dist/extension/`, which is gitignored.
3. In Chrome, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and pick `dist/extension/`.

## Use

Open the popup on a page. Choose a course, or "Leave unfiled" to send the save to the library inbox. Tick any files you want saved; all start unticked. Click Save. Each item gets its own row: saved, nothing stored, not saved with the browser's reason, or failed after two tries.

## How it is split

- The content script (`capture.js`) runs in the page only after you open the popup. It reads the page and fetches the files you ticked from the same site, with your own LMS session. It never contacts the library.
- The background worker (`background.js`) receives the bytes and is the only part that sends saves to `127.0.0.1:4310`. The library sends no CORS headers, so the page itself could not reach it.
