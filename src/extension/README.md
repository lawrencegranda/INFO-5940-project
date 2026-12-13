# Course Copilot capture extension

Saves the page you are viewing, and the files on it that you pick, to the local Course Copilot library. Nothing is saved until you click Save. The extension never reads or sends cookies, tokens or passwords.

## Build and load

1. Start the library: `npm start` (it listens on `http://127.0.0.1:4310`).
2. Build the extension: `npm run build:extension`. The output is `dist/extension/`, which is gitignored.
3. In Chrome, open `chrome://extensions`, turn on Developer mode, choose **Load unpacked**, and pick `dist/extension/`.

## Use

Open the popup on a page. If the page is already in the library, the popup says when you saved it and where. Choose a course, or "Inbox (choose a course later)" to send the save to the library inbox. Tick any files you want saved; all start unticked. Only items you can see on the page are listed, and a Canvas file is one row that saves the file itself, not its preview page. Click Save. Each item gets its own row: saved, saved a new copy, already saved with nothing changed, nothing stored, not saved with the browser's reason, or failed after two tries.

## What a saved page holds

A saved web page is the page with its secrets removed, not its exact bytes. Before the page (or a web page file you ticked) leaves the browser, every `src`, `href`, `data` and `action` address loses its credential parameters (the same ones a saved address loses, including Canvas's `blob`), inline scripts are emptied, and any login token (JWT) left in an attribute is removed. The page's text, links and layout are kept. Other files, such as PDFs, are saved byte for byte.

## How it is split

- The content script (`capture.js`) runs in the page only after you open the popup. It reads the page and fetches the files you ticked from the same site, with your own LMS session. It never contacts the library.
- The background worker (`background.js`) receives the bytes and is the only part that sends saves to `127.0.0.1:4310`. The library sends no CORS headers, so the page itself could not reach it.
