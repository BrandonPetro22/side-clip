// Side Clip - background service worker

var DEFAULT_ENGINE = "https://www.perplexity.ai/search?q=%s";
var MAX_ACTIVE = 50;              // how many clips stay in the main list
var ARCHIVE_DAYS = 7;             // archived clips die after this many days
var DAY_MS = 24 * 60 * 60 * 1000;
var MAX_IMAGE_CHARS = Math.ceil(400 * 1024 * 1.37); // ~400KB binary as data-URL

/* ---------- side panel opening ---------- */

if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {});
}

if (chrome.commands && chrome.commands.onCommand) {
  chrome.commands.onCommand.addListener(function (cmd) {
    if (cmd !== "toggle-panel") return;
    chrome.windows.getCurrent(function (win) {
      if (chrome.sidePanel && chrome.sidePanel.open) {
        chrome.sidePanel.open({ windowId: win.id }).catch(function () {});
      }
    });
  });
}

/* ---------- setup ---------- */

function ensureMenus() {
  chrome.contextMenus.removeAll(function () {
    chrome.contextMenus.create({
      id: "cm-save",
      title: "Save selection to Side Clip",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "cm-search",
      title: "Search selection with my engine",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "cm-snip",
      title: "Snip region to Side Clip",
      contexts: ["page", "frame", "editable", "selection"]
    });
  });
}

chrome.runtime.onInstalled.addListener(function () {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {});
  }
  chrome.storage.local.get("engine", function (res) {
    if (!res.engine) chrome.storage.local.set({ engine: DEFAULT_ENGINE });
  });
  ensureMenus();
  if (chrome.alarms) chrome.alarms.create("cm-purge", { periodInMinutes: 60, delayInMinutes: 1 });
  purgeArchive();
});

chrome.runtime.onStartup.addListener(function () {
  ensureMenus();
  if (chrome.alarms) chrome.alarms.create("cm-purge", { periodInMinutes: 60, delayInMinutes: 1 });
  purgeArchive();
});

if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener(function (a) {
    if (a.name === "cm-purge") purgeArchive();
  });
}

/* ---------- menus + messages ---------- */

function armRegionSnip(tab) {
  if (!tab || !tab.id) return;
  var url = tab.url || "";
  if (/^(chrome|edge|about|chrome-extension|devtools|view-source|chrome-search):/i.test(url)) {
    return;
  }
  chrome.tabs.sendMessage(tab.id, { type: "CM_ARM_REGION_SNIP" }, function () {
    if (chrome.runtime.lastError) {
      chrome.scripting.executeScript(
        { target: { tabId: tab.id, allFrames: false }, files: ["content.js"] },
        function () {
          chrome.tabs.sendMessage(tab.id, { type: "CM_ARM_REGION_SNIP" }, function () {});
        }
      );
    }
  });
}

chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (info.menuItemId === "cm-snip") {
    armRegionSnip(tab);
    return;
  }
  var text = (info.selectionText || "").trim();
  if (!text) return;
  if (info.menuItemId === "cm-save") saveClip(text);
  if (info.menuItemId === "cm-search") searchClip(text);
});

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg) return;

  if (msg.type === "CM_SAVE_CLIP") {
    saveClip(msg.text, msg.html, {
      imageDataUrl: msg.imageDataUrl,
      isRegionSnip: !!msg.isRegionSnip
    }).then(function (saved) {
      sendResponse({ ok: true, saved: saved });
    });
    return true;
  }

  if (msg.type === "CM_SEARCH") {
    searchClip(msg.text).then(function () {
      sendResponse({ ok: true });
    });
    return true;
  }

  if (msg.type === "CM_PURGE") {
    purgeArchive().then(function (n) {
      sendResponse({ ok: true, removed: n });
    });
    return true;
  }

  if (msg.type === "CM_CAPTURE_VISIBLE") {
    var windowId =
      sender && sender.tab && typeof sender.tab.windowId === "number"
        ? sender.tab.windowId
        : chrome.windows.WINDOW_ID_CURRENT;
    chrome.tabs.captureVisibleTab(windowId, { format: "png" }, function (dataUrl) {
      if (chrome.runtime.lastError || !dataUrl) {
        sendResponse({
          ok: false,
          reason: (chrome.runtime.lastError && chrome.runtime.lastError.message) || "capture-failed"
        });
        return;
      }
      sendResponse({ ok: true, dataUrl: dataUrl });
    });
    return true;
  }

  if (msg.type === "CM_ARM_REGION_SNIP_TAB") {
    // Side panel asks to arm the active tab (one-shot overlay).
    var tabId = msg.tabId;
    if (!tabId) {
      sendResponse({ ok: false, reason: "no-tab" });
      return true;
    }
    chrome.tabs.get(tabId, function (tab) {
      if (chrome.runtime.lastError || !tab) {
        sendResponse({ ok: false, reason: "no-tab" });
        return;
      }
      armRegionSnip(tab);
      sendResponse({ ok: true });
    });
    return true;
  }
});

/* ---------- filtering ---------- */

function looksSensitive(t) {
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(t)) return true;
  if (/^[\d \-]+$/.test(t)) {
    var digits = t.replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19) return true;
  }
  var words = t.split(/\s+/);
  if (
    (words.length === 12 || words.length === 24) &&
    words.every(function (w) {
      return /^[a-z]{3,8}$/.test(w);
    })
  ) {
    return true;
  }
  return false;
}

/* ---------- near-duplicate merge ---------- */

function normText(t) {
  return String(t || "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function isNearDuplicate(a, b) {
  var na = normText(a);
  var nb = normText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  // One contains the other and lengths are close (near-identical paste variants).
  var shorter = na.length <= nb.length ? na : nb;
  var longer = na.length <= nb.length ? nb : na;
  if (shorter.length < 24) return false;
  if (longer.indexOf(shorter) === -1) return false;
  return shorter.length / longer.length >= 0.92;
}

/* ---------- saving ---------- */

function saveClip(rawText, rawHtml, extras) {
  extras = extras || {};
  return new Promise(function (resolve) {
    var text = String(rawText || "").trim();
    var html = String(rawHtml || "");
    var imageDataUrl = String(extras.imageDataUrl || "");
    var isRegionSnip = !!extras.isRegionSnip;

    if (html.length > 120000) html = "";
    if (imageDataUrl && imageDataUrl.length > MAX_IMAGE_CHARS) imageDataUrl = "";

    if (!text && imageDataUrl) text = "[Region snip]";
    if (!text) return resolve(false);

    chrome.storage.local.get(["clips", "archive", "filterSecrets", "keepFormatting"], function (store) {
      var clips = store.clips || [];
      var archive = store.archive || [];
      var filterSecrets = store.filterSecrets !== false;
      if (store.keepFormatting === false) html = "";

      if (filterSecrets && looksSensitive(text) && !imageDataUrl) return resolve(false);

      var existing = null;
      var rest = [];

      if (isRegionSnip && imageDataUrl) {
        // Always a new entry for image snips (stub text would otherwise collide).
        rest = clips.slice();
      } else {
        for (var i = 0; i < clips.length; i++) {
          if (clips[i].text === text || isNearDuplicate(clips[i].text, text)) {
            if (!existing) existing = clips[i];
            // Drop near-dupes; keep the first match as the merge base.
          } else {
            rest.push(clips[i]);
          }
        }
        archive = archive.filter(function (a) {
          return a.text !== text && !isNearDuplicate(a.text, text);
        });
      }

      var entry = {
        text: text,
        time: Date.now(),
        pinned: existing ? existing.pinned === true : false
      };
      if (html) entry.html = html;
      else if (existing && existing.html) entry.html = existing.html;

      if (imageDataUrl) entry.imageDataUrl = imageDataUrl;
      else if (existing && existing.imageDataUrl && !isRegionSnip) {
        entry.imageDataUrl = existing.imageDataUrl;
      }

      var next = [entry].concat(rest);

      var pinned = next.filter(function (c) {
        return c.pinned;
      });
      var loose = next.filter(function (c) {
        return !c.pinned;
      });
      loose.sort(function (a, b) {
        return b.time - a.time;
      });

      var room = Math.max(5, MAX_ACTIVE - pinned.length);
      if (loose.length > room) {
        var overflow = loose.slice(room);
        loose = loose.slice(0, room);
        for (var j = 0; j < overflow.length; j++) {
          var moved = {
            text: overflow[j].text,
            time: overflow[j].time,
            archivedAt: Date.now()
          };
          if (overflow[j].html) moved.html = overflow[j].html;
          // Drop large images from archive to protect storage quota.
          archive.unshift(moved);
        }
      }

      next = pinned.concat(loose).sort(function (a, b) {
        return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.time - a.time;
      });

      archive = dropExpired(archive);

      chrome.storage.local.set({ clips: next, archive: archive }, function () {
        setBadge(next.length);
        resolve(true);
      });
    });
  });
}

/* ---------- archive housekeeping ---------- */

function dropExpired(archive) {
  var cutoff = Date.now() - ARCHIVE_DAYS * DAY_MS;
  return (archive || []).filter(function (a) {
    return (a.archivedAt || 0) > cutoff;
  });
}

function purgeArchive() {
  return new Promise(function (resolve) {
    chrome.storage.local.get("archive", function (store) {
      var before = (store.archive || []).length;
      var after = dropExpired(store.archive);
      if (after.length === before) return resolve(0);
      chrome.storage.local.set({ archive: after }, function () {
        resolve(before - after.length);
      });
    });
  });
}

/* ---------- misc ---------- */

function searchClip(text) {
  return new Promise(function (resolve) {
    chrome.storage.local.get("engine", function (res) {
      var t = String(res.engine || "").trim();
      if (!/^https?:\/\//i.test(t) || t.indexOf("%s") === -1) t = DEFAULT_ENGINE;
      chrome.tabs.create({ url: t.replace("%s", encodeURIComponent(text)) }, function () {
        resolve();
      });
    });
  });
}

function setBadge(count) {
  chrome.action.setBadgeBackgroundColor({ color: "#ff0033" });
  chrome.action.setBadgeText({ text: count ? String(count) : "" });
}
