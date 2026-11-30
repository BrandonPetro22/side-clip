# Side Clip

A Chrome extension (Manifest V3) that keeps clipboard history in a private side panel. Copies and cuts are saved automatically. You can also save selections and optional region snips, search them, paste them back, send them anywhere in one click, and turn clips into a PDF.

**Privacy:** History stays on this device. There is no Side Clip account, no Side Clip server, and no analytics. Optional filtering can skip card numbers and seed phrases. Region-snip images stay in local storage on the computer.

Side Clip was previously named CopyBuddy. Version **3.6.2** is the current source in this repo. It is not claimed here as a live Chrome Web Store listing.

## Features

- **Automatic capture** — copies and cuts on normal websites are saved as you go, including text from a site's own **Copy** button. Tabs that were open before install/update need one reload (the panel offers a **Reload tab** button)
- **Save selection** — highlight text on a page and save it (button or right-click)
- **Region snip** — a one-shot lasso (right-click **Snip region to Side Clip**, the side panel button, or Alt+drag). Saves text in the region when it can, plus a local image of that area
- **Send to** — a **Send to** button on every clip (and at the top for the newest/selected clip) opens all the send and save options at once, and each clip has quick icons for Copy, Email, Gmail, PDF, QR, X, WhatsApp, and Search
- **Scan to your phone** — a QR code for the newest (or clicked) clip is always visible at the top of the panel and updates live
- **Search and paste** — filter history and paste a clip back into the page
- **Archive** — older clips move aside and expire after a week
- **Share and PDF** — system share menu, email/chat/social, `.txt` / `.html` download, or a print-ready PDF view
- Shortcut: **Alt+Shift+C** opens the side panel

## Screenshots

![Side panel](store-assets/screenshot-1.png)

![Saving a selection](store-assets/screenshot-2.png)

![Search and paste](store-assets/screenshot-3.png)

![Region snip](store-assets/screenshot-4.png)

![PDF / share](store-assets/screenshot-5.png)

## Folder layout

- `src/` — extension source (load this folder unpacked in Chrome). This is version 3.6.2
- `privacy-site/index.html` — privacy policy page, ready to host
- `PRIVACY_POLICY.md` — the same policy in Markdown
- `STORE_LISTING.md` — short and long Chrome Web Store descriptions
- `CHANGELOG.md` — 3.6.0 rebrand, 3.6.1 region snip, 3.6.2 capture fix and Send to
- `store-assets/` — screenshots and icons

`src/qr.js` is a small offline QR generator I wrote for the extension. It does not use the network.

## Load it unpacked (for development)

1. Open `chrome://extensions`
2. Turn on Developer mode
3. Click **Load unpacked** and choose the `src/` folder

## How I do this

The extension opens a Chrome side panel and stores clips in `chrome.storage.local`, which is just storage on your computer. A content script on each page listens for copy and cut events and sends the copied text to the background worker, which filters out card numbers and seed phrases and saves it. A tiny page-world helper (`clipboard-hook.js`) notices when a site's own Copy button writes text to the clipboard, so those copies are saved too. The side panel listens for storage changes, so new clips (and the QR code) appear instantly. A content script can also grab the current selection or help with a region snip. The snip is opt-in (you start it on purpose) so normal clicking and dragging still work. PDF export opens a print-ready view of the clip you picked. Nothing is uploaded unless you yourself share, search, or download it.
