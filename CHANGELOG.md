# Changelog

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
