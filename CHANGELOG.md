# Changelog

## 3.6.3 — Built on the live SideClip 3.6, share options up front

Based on the Chrome Web Store build **3.6** (SideClip branding, icons, colors, and styling unchanged). Supersedes the 3.6.1/3.6.2 builds in this repo, which used a different visual identity.

### Fixed
- **Copies not appearing automatically.** Tabs that were already open when SideClip was installed or auto-updated had no working listener, so copies there were lost until a reload, and the old load guard blocked a fresh copy of the script from starting. The newest content script now takes over from a stale one; the panel checks the current tab, restarts capture when Chrome allows, and otherwise shows a one-click **Reload tab** notice.
- **Site "Copy" buttons** (`navigator.clipboard.writeText`) are captured via a small page-world helper (`clipboard-hook.js`), only right after a user click/keypress, and still pass the card-number / seed-phrase filter.
- Sites that rewrite copied text now save the text that actually went to the clipboard; copy listeners run at window capture phase; `about:blank`/`srcdoc` frames covered.

### Changed
- **Removed "Import copied text"** and the optional `clipboardRead` permission.
- The **Share** sheet is no longer a pop-up: its exact card layout (share-menu button, Send it / Post it / Keep it, Scan to your phone) is always shown at the top of the panel for the newest clip. Tap a clip (or its **Send to** button) to show that clip instead; a new copy switches back to the newest.
- QR code moved up, right under the share-menu button, so it's visible as soon as the panel opens.

### Permissions
- Removed: optional `clipboardRead`. Nothing added (no `host_permissions`).

## 3.6.2 — Automatic copy capture fix, Send to, home-screen QR

### Fixed
- **Copies not showing up automatically.** Root cause: Chrome only adds Side Clip's page script to pages loaded *after* Side Clip is installed or updated. Every tab already open at that moment (including after each auto-update) had no working listener, so Ctrl+C there saved nothing until the tab was reloaded, and the old load guard (`__sideClipLoaded`) also blocked the side panel from re-adding the script to those tabs. Now:
  - The newest content script always takes over from an old/disconnected copy instead of bailing out.
  - When the side panel opens or you switch tabs, it checks whether the current tab is listening, re-adds the script when Chrome allows it, and otherwise shows a one-click **Reload tab** notice.
  - A disconnected script shuts itself down instead of silently failing.
- **Site "Copy" buttons** (which use `navigator.clipboard.writeText` and never fire a copy event) are now captured, via a small page-world helper (`clipboard-hook.js`). Only accepted right after a user click/keypress, and still passes the card-number / seed-phrase filter.
- Sites that rewrite copied text (`clipboardData.setData`) now save the text that actually went to the clipboard.
- Copy listeners moved to `window` capture phase so page handlers can't swallow the event first; frames like `about:blank`/`srcdoc` editors are covered (`match_origin_as_fallback`).

### Changed
- **Removed "From clipboard"** (import copied text) button and the optional `clipboardRead` permission.
- **Send to** button replaces it in the toolbar (sends the newest or clicked clip) and replaces **Share** on each clip; the full send sheet is kept.
- Each clip has a row of always-visible quick icons: Copy, Email, Gmail, PDF, QR, X, WhatsApp, Search.
- **Scan to your phone** QR code is always visible at the top of the panel for the newest clip, updates live as new clips arrive, and switches to any clip you click.
- Version **3.6.2**; manifest description updated.

### Permissions
- Removed: optional `clipboardRead`.
- No new permissions and no new `host_permissions`. (The existing `<all_urls>` content-script match is unchanged.)

## 3.6.1 — Region snip (text + local image)

### Added
- **Region snip**: arm a one-shot freeform lasso via right-click **Snip region to Side Clip**, the side panel **Region snip** button, or **Alt+drag**. Saves best-effort text under the region **and** a local JPEG snip (`clip.imageDataUrl`) into history.
- Side panel **thumbnails** for clips that include a region image; **SNIP** badge.
- Context menu item **Snip region to Side Clip**.
- Near-duplicate merge when saving similar text clips (UX polish).
- Toast-style status confirmation after Save selection / region snip.

### Changed
- Version **3.6.1**.
- Content-script load guard renamed `__copyBuddyLoaded` → `__sideClipLoaded`.
- Manifest description mentions optional region snips.
- Snip overlay is **opt-in only** (never global click-hold) so normal page selection, drag/drop, and maps keep working.

### Unchanged
- No `desktopCapture`. No new broad `host_permissions`. Capture uses existing `activeTab` via user gesture.
- Auto-capture on copy/cut, Paste, archive purge, PDF/share, optional `clipboardRead` for **From clipboard**.

### Notes for store upload
- Package: `sideclip-3.6.1.zip` (manifest at zip root).
- Privacy policy **must** disclose on-device region image storage before submit (see `PRIVACY_POLICY_EDITS.md`).
- Icons: paths unchanged (`package/icons/`); use updated PNGs if present.

## 3.6.0 — Side Clip rebrand & Save selection

### Changed
- Rebranded user-facing **CopyBuddy** → **Side Clip** (manifest, side panel, context menus, PDF view, share/download defaults).
- Replaced primary **Grab copy** CTA with **Save selection**, which asks the page’s content script for the current selection and saves it through the same path as the context menu.
- Moved clipboard import to a secondary **From clipboard** control (still uses optional `clipboardRead`).
- Bumped version to **3.6.0**.
- Updated command description to Side Clip; shortcut remains **Alt+Shift+C**.
- Improved empty-state copy for the new workflow.

### Unchanged
- Manifest V3 permissions and host access (no new broad permissions).
- Auto-capture on copy/cut, Paste into page fields, archive purge, PDF/share features.

### Notes for store upload
- Package: `sideclip-3.6.0.zip` (manifest at zip root).
- Icons/screenshots still use the prior visual identity; redesign remaining.
