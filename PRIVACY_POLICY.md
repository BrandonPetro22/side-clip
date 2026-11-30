# Side Clip — Privacy Policy

**Effective / last updated:** September 19, 2026  
**Applies to:** Side Clip browser extension version 3.6.1 and later.  
Side Clip was previously published as CopyBuddy; the name changed and data handling stays local-first as described here.

## Short version

Side Clip stores clipboard and selection history **on your own computer**, inside your browser. There is **no Side Clip account**, **no Side Clip server**, and **no analytics**. Clip text and optional region-snip images stay in `chrome.storage.local` on this device unless **you** choose to paste, share, search, export, or download them.

## Who runs this extension

Side Clip is published by Brandon Petrykowski (Michigan, United States). Privacy questions and data requests: [bpetrykowski@outlook.com](mailto:bpetrykowski@outlook.com).

Because nothing is stored on a Side Clip server, the developer cannot look up, recover, or hand over your clipboard history.

## What the extension stores (on this device only)

In `chrome.storage.local`:

- Text from copy/cut on normal web pages while the extension is enabled.
- Text you save with **Save selection**, or the right-click **Save selection to Side Clip** item.
- Text imported with **From clipboard** (only if you grant optional clipboard permission when asked).
- Optional HTML formatting for clips (if you keep formatting enabled), capped in size, for PDF/export.
- Pins, archive entries, and settings (search engine preference, filters, etc.).
- **Region snips:** when you explicitly use **Snip region to Side Clip**, the side panel **Region snip** button, or **Alt+drag**, Side Clip may store (a) best-effort text from that region and (b) **a local image (compressed JPEG data URL) of the page area you outlined**. Images are size-capped. They are **not** uploaded to any Side Clip backend (there is none). Deleting a clip removes its image. Archive overflow may drop image payloads to protect storage quota.

## What we do not do

- No continuous screen recording.
- No `desktopCapture` / desktop-wide capture.
- No capture of regions you did not outline.
- No Side Clip servers receiving your clips or snip images.
- No selling or renting your data.
- No third-party analytics SDKs in the extension.

## When data leaves your machine

Only when **you** act:

- **Search** — opens your chosen search engine with that clip text in the URL.
- **Share** — opens a service you pick, or your OS share sheet, with the clip you chose.
- **Export / PDF / download** — files you save go to your Downloads (or print dialog) via the browser.

Those destinations then handle data under their own policies. Side Clip receives nothing back.

## Permissions (why)

- **storage** — local history and settings.
- **sidePanel** — the Side Clip UI.
- **contextMenus** — Save selection / Search selection / Snip region.
- **scripting** — inject helpers on the active tab when needed for selection, paste, or snip.
- **activeTab** — user-gesture access so a region snip can capture the **visible tab** you armed, then crop to your outline. Not background screenshots.
- **alarms** — purge expired archive items.
- **clipboardRead (optional)** — only when you press **From clipboard**.
- A content script on web pages — to notice copy/cut, help paste, and run the **armed** snip overlay. It does not phone home.

## Your controls

Delete clips, clear history/archive, decline optional clipboard permission, disable or uninstall the extension (uninstall removes stored extension data).

## Children / Limited Use

General-purpose utility. Use of browser data is limited to providing this single on-device clipboard/selection companion. No advertising use, no sale of personal data.

## Changes

If a future version changes storage or starts network calls to a Side Clip service, this policy and the Chrome Web Store privacy disclosures will be updated **before** that version is published.

## Contact

Brandon Petrykowski · Michigan, United States · [store contact email]
