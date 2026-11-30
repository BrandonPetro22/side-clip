// SideClip - background service worker

var DEFAULT_ENGINE = "https://www.perplexity.ai/search?q=%s";
var MAX_ACTIVE = 50;              // how many clips stay in the main list
var ARCHIVE_DAYS = 7;             // archived clips die after this many days
var DAY_MS = 24 * 60 * 60 * 1000;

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

chrome.runtime.onInstalled.addListener(function () {
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(function () {});
  }
  chrome.storage.local.get("engine", function (res) {
    if (!res.engine) chrome.storage.local.set({ engine: DEFAULT_ENGINE });
  });
  chrome.contextMenus.removeAll(function () {
    chrome.contextMenus.create({
      id: "cm-save",
      title: "Save selection to SideClip",
      contexts: ["selection"]
    });
    chrome.contextMenus.create({
      id: "cm-search",
      title: "Search selection with my engine",
      contexts: ["selection"]
    });
  });
  if (chrome.alarms) chrome.alarms.create("cm-purge", { periodInMinutes: 60, delayInMinutes: 1 });
  purgeArchive();
});

chrome.runtime.onStartup.addListener(function () {
  if (chrome.alarms) chrome.alarms.create("cm-purge", { periodInMinutes: 60, delayInMinutes: 1 });
  purgeArchive();
});

if (chrome.alarms) {
  chrome.alarms.onAlarm.addListener(function (a) {
    if (a.name === "cm-purge") purgeArchive();
  });
}

/* ---------- menus + messages ---------- */

chrome.contextMenus.onClicked.addListener(function (info) {
  var text = (info.selectionText || "").trim();
  if (!text) return;
  if (info.menuItemId === "cm-save") saveClip(text);
  if (info.menuItemId === "cm-search") searchClip(text);
});

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg) return;
  if (msg.type === "CM_SAVE_CLIP") {
    saveClip(msg.text, msg.html).then(function (saved) {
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

/* ---------- saving ---------- */

function saveClip(rawText, rawHtml) {
  return new Promise(function (resolve) {
    var text = String(rawText || "").trim();
    var html = String(rawHtml || "");
    if (html.length > 120000) html = "";
    if (!text) return resolve(false);

    chrome.storage.local.get(["clips", "archive", "filterSecrets", "keepFormatting"], function (store) {
      var clips = store.clips || [];
      var archive = store.archive || [];
      var filterSecrets = store.filterSecrets !== false;
      if (store.keepFormatting === false) html = "";

      if (filterSecrets && looksSensitive(text)) return resolve(false);

      // Pull out any existing copy so it moves back to the top
      var existing = null;
      var rest = [];
      for (var i = 0; i < clips.length; i++) {
        if (clips[i].text === text) existing = clips[i];
        else rest.push(clips[i]);
      }
      // If it was sitting in the archive, take it out of there too
      archive = archive.filter(function (a) {
        return a.text !== text;
      });

      var entry = {
        text: text,
        time: Date.now(),
        pinned: existing ? existing.pinned === true : false
      };
      // Keep the formatted version if we got one, or reuse the one we already had.
      if (html) entry.html = html;
      else if (existing && existing.html) entry.html = existing.html;

      var next = [entry].concat(rest);

      // Overflow: oldest unpinned clips fall off into the archive.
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
