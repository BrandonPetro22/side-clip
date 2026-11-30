# SideClip

A Chrome extension (Manifest V3) that keeps clipboard history in a private side panel. Copies and cuts are saved automatically. Every way to send your newest clip (share menu, email, chat, social, file, PDF, and a QR code for your phone) is right at the top of the panel. You can also search clips, paste them back, and turn them into a PDF.

**Privacy:** History stays on this device. There is no SideClip account, no SideClip server, and no analytics. Optional filtering can skip card numbers and seed phrases.

Version **3.6.3** is the current source (built on the live Chrome Web Store 3.6 package) in this repo. It is not claimed here as a live Chrome Web Store listing.

## Features

- **Automatic capture** — copies and cuts on normal websites are saved as you go, including text from a site's own **Copy** button. Tabs open before install/update need one reload (the panel offers a **Reload tab** button)
- **Share options up front** — the top of the panel always shows the newest (or tapped) clip with the share-menu button, Send it / Post it / Keep it cards, and a **Scan to your phone** QR code; no pop-up
- **Save selection** — right-click selected text to save it
- **Search and paste** — filter history and paste a clip back into the page
- **Archive** — older clips move aside, sorted by type, and expire after a week
- **PDF** — print-ready PDF view, plus `.txt` / `.html` download
- Dark, light, or system appearance
- Shortcut: **Alt+Shift+C** opens the side panel

## Screenshots

![SideClip 3.6.3 side panel](docs/sideclip-3.6.3-main.png)

![Tapping a clip shows its share options](docs/sideclip-3.6.3-picked-clip.png)

## Folder layout

- `src/` — extension source (load this folder unpacked in Chrome). This is version 3.6.3
- `privacy-site/index.html` — privacy policy page, ready to host
- `PRIVACY_POLICY.md` — the same policy in Markdown
- `STORE_LISTING.md` — short and long Chrome Web Store descriptions
- `CHANGELOG.md` — 3.6.0 rebrand, 3.6.1 region snip, 3.6.2 capture fix, 3.6.3 live-3.6-based share-up-front UI
- `docs/` — current 3.6.3 screenshots
- `store-assets/` — older store images from the 3.6.1 build (different visual identity; not used by 3.6.3)

`src/qr.js` is a small offline QR generator I wrote for the extension. It does not use the network.

## Load it unpacked (for development)

1. Open `chrome://extensions`
2. Turn on Developer mode
3. Click **Load unpacked** and choose the `src/` folder

## How I do this

The extension opens a Chrome side panel and stores clips in `chrome.storage.local`, which is just storage on your computer. A content script on each page listens for copy and cut events and sends the copied text to the background worker, which filters out card numbers and seed phrases and saves it. A tiny page-world helper (`clipboard-hook.js`) notices when a site's own Copy button writes text to the clipboard, so those copies are saved too. The side panel listens for storage changes, so new clips, their share options, and the QR code appear instantly. The snip is opt-in (you start it on purpose) so normal clicking and dragging still work. PDF export opens a print-ready view of the clip you picked. Nothing is uploaded unless you yourself share, search, or download it.
