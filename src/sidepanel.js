var DEFAULT_ENGINE = "https://www.perplexity.ai/search?q=%s";

var listEl, searchEl, statusEl, settingsEl, presetEl, customEl, filterEl, formatEl, engineNowEl, savedMsg;
var tabClips, tabArchive;
var clips = [];
var archive = [];
var view = "clips";
var ARCHIVE_DAYS = 7;
var engine = DEFAULT_ENGINE;
var activeTab = null;

// Anything that blows up gets shown on screen instead of failing silently.
window.addEventListener("error", function (e) {
  showError("Error: " + (e.message || "unknown"));
});
window.addEventListener("unhandledrejection", function (e) {
  showError("Error: " + (e.reason && e.reason.message ? e.reason.message : e.reason));
});

function showError(msg) {
  var el = document.getElementById("status");
  if (el) {
    el.textContent = msg;
    el.style.color = "#ff9b9b";
  }
}

function setStatus(msg) {
  if (statusEl) {
    statusEl.textContent = msg || "";
    statusEl.style.color = "#7d8593";
  }
}

function toastOk(msg) {
  if (statusEl) {
    statusEl.textContent = msg || "";
    statusEl.style.color = "#39ff14";
  }
}

function armRegionSnipFromPanel() {
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    var tab = tabs && tabs[0] ? tabs[0] : activeTab;
    if (!tab || !tab.id) {
      setStatus("No active tab found.");
      return;
    }
    activeTab = tab;
    var url = tab.url || "";
    if (url && /^(chrome|edge|about|chrome-extension|devtools|view-source|chrome-search):/i.test(url)) {
      setStatus("Can't snip a browser system page. Open a normal website first.");
      return;
    }
    function armedOk() {
      toastOk("Snip armed on the page — hold briefly, then drag. Esc cancels.");
    }
    function tryArm() {
      send(tab.id, { type: "CM_ARM_REGION_SNIP" }, function (r) {
        if (r === null) {
          chrome.scripting.executeScript(
            { target: { tabId: tab.id }, files: ["content.js"] },
            function () {
              send(tab.id, { type: "CM_ARM_REGION_SNIP" }, function (r2) {
                if (!r2 || !r2.ok) setStatus("Couldn't arm snip on that page. Refresh the tab and try again.");
                else armedOk();
              });
            }
          );
        } else if (!r.ok) {
          setStatus("Couldn't arm snip on that page.");
        } else {
          armedOk();
        }
      });
    }
    chrome.runtime.sendMessage({ type: "CM_ARM_REGION_SNIP_TAB", tabId: tab.id }, function (res) {
      if (chrome.runtime.lastError || !res || !res.ok) tryArm();
      else armedOk();
    });
  });
}

document.addEventListener("DOMContentLoaded", function () {
  listEl = document.getElementById("list");
  searchEl = document.getElementById("search");
  statusEl = document.getElementById("status");
  settingsEl = document.getElementById("settings");
  presetEl = document.getElementById("enginePreset");
  customEl = document.getElementById("engineCustom");
  filterEl = document.getElementById("filterSecrets");
  formatEl = document.getElementById("keepFormatting");
  engineNowEl = document.getElementById("engineNow");
  savedMsg = document.getElementById("savedMsg");
  tabClips = document.getElementById("tabClips");
  tabArchive = document.getElementById("tabArchive");

  wireUp();
  init();
});

function wireUp() {
  document.getElementById("settingsBtn").addEventListener("click", function () {
    settingsEl.classList.toggle("hidden");
  });

  presetEl.addEventListener("change", function () {
    var isCustom = presetEl.value === "custom";
    customEl.classList.toggle("hidden", !isCustom);
    if (isCustom) customEl.focus();
  });

  document.getElementById("saveSettings").addEventListener("click", function () {
    var value = presetEl.value === "custom" ? customEl.value.trim() : presetEl.value;
    if (!/^https?:\/\//i.test(value)) {
      setStatus("That must be a normal http/https web address.");
      return;
    }
    if (value.indexOf("%s") === -1) {
      setStatus("URL needs %s where the words go, e.g. .../search?q=%s");
      return;
    }
    engine = value;
    chrome.storage.local.set({
      engine: engine,
      filterSecrets: filterEl.checked,
      keepFormatting: formatEl.checked
    }, function () {
      engineNowEl.textContent = "Now using: " + engine;
      savedMsg.classList.remove("hidden");
      setTimeout(function () {
        savedMsg.classList.add("hidden");
      }, 1500);
    });
  });

  searchEl.addEventListener("input", render);

  tabClips.addEventListener("click", function () {
    view = "clips";
    tabClips.classList.add("active");
    tabArchive.classList.remove("active");
    setStatus("");
    render();
  });

  tabArchive.addEventListener("click", function () {
    view = "archive";
    tabArchive.classList.add("active");
    tabClips.classList.remove("active");
    setStatus("Archived clips auto-delete after " + ARCHIVE_DAYS + " days.");
    render();
  });

  document.getElementById("saveSelection").addEventListener("click", function () {
    saveSelectionFromPage();
  });

  document.getElementById("regionSnip").addEventListener("click", function () {
    armRegionSnipFromPanel();
  });

  document.getElementById("sendTo").addEventListener("click", function () {
    var clip = currentClip();
    if (!clip) {
      setStatus("Nothing to send yet. Copy something on a page first.");
      return;
    }
    openShare(clip);
  });

  document.getElementById("clearAll").addEventListener("click", function () {
    if (view === "archive") {
      archive = [];
      chrome.storage.local.set({ archive: archive }, function () {
        updateTabs();
        render();
        setStatus("Archive emptied.");
      });
      return;
    }
    clips = clips.filter(function (c) {
      return c.pinned;
    });
    chrome.storage.local.set({ clips: clips }, function () {
      updateTabs();
      render();
    });
  });

  chrome.storage.onChanged.addListener(function (changes) {
    var prevTop = clips[0] && clips[0].time;
    if (changes.clips) clips = changes.clips.newValue || [];
    if (changes.archive) archive = changes.archive.newValue || [];
    if (changes.clips || changes.archive) {
      updateTabs();
      render();
      if (changes.clips && clips[0] && clips[0].time !== prevTop && clips[0].imageDataUrl) {
        toastOk("Region snip saved.");
      }
    }
  });

  // The panel stays open while you move around, so keep track of the current tab.
  chrome.tabs.onActivated.addListener(function () {
    refreshActiveTab();
  });
  chrome.tabs.onUpdated.addListener(function (id, info) {
    if (info.status === "complete") refreshActiveTab();
  });
  if (chrome.windows && chrome.windows.onFocusChanged) {
    chrome.windows.onFocusChanged.addListener(function () {
      refreshActiveTab();
    });
  }
}

function refreshActiveTab() {
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    activeTab = tabs && tabs[0] ? tabs[0] : null;
    setStatus("");
    pageNote();
    checkCapture();
  });
}

/* ---------- is auto-capture running on this tab? ---------- */

// Chrome only adds Side Clip's page script to pages loaded after Side Clip was
// installed or updated. A tab that was already open has no (or a disconnected)
// script, so copies there can't be caught. Check the active tab; if it isn't
// listening, try to start it (works when Chrome gave us access to this tab,
// e.g. the panel was opened from the toolbar icon); otherwise offer a reload.
var captureCheckSeq = 0;
function isSystemUrl(url) {
  return /^(chrome|edge|about|chrome-extension|devtools|view-source|chrome-search):/i.test(url || "") ||
    String(url || "").indexOf("chromewebstore.google.com") !== -1;
}

function checkCapture() {
  var tab = activeTab;
  hideReloadNote();
  if (!tab || !tab.id || isSystemUrl(tab.url)) return;
  if (tab.status && tab.status !== "complete") return;
  var seq = ++captureCheckSeq;
  send(tab.id, { type: "CM_PING" }, function (r) {
    if (seq !== captureCheckSeq) return;
    if (r && r.ok) return;
    var target = { tabId: tab.id, allFrames: true };
    chrome.scripting.executeScript({ target: target, files: ["clipboard-hook.js"], world: "MAIN" }, function () {
      void chrome.runtime.lastError;
      chrome.scripting.executeScript({ target: target, files: ["content.js"] }, function () {
        void chrome.runtime.lastError;
        send(tab.id, { type: "CM_PING" }, function (r2) {
          if (seq !== captureCheckSeq) return;
          if (!r2 || !r2.ok) showReloadNote(tab);
        });
      });
    });
  });
}

function showReloadNote(tab) {
  var el = document.getElementById("reloadNote");
  if (!el) return;
  el.classList.remove("hidden");
  var b = document.getElementById("reloadTab");
  b.onclick = function () {
    chrome.tabs.reload(tab.id, function () {
      hideReloadNote();
      toastOk("Reloaded. Copies on this page now save automatically.");
    });
  };
}

function hideReloadNote() {
  var el = document.getElementById("reloadNote");
  if (el) el.classList.add("hidden");
}

function init() {
  chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
    activeTab = tabs && tabs[0] ? tabs[0] : null;

    chrome.storage.local.get(["clips", "archive", "engine", "filterSecrets", "keepFormatting"], function (store) {
      clips = store.clips || [];
      archive = store.archive || [];
      engine = store.engine || DEFAULT_ENGINE;
      filterEl.checked = store.filterSecrets !== false;
      formatEl.checked = store.keepFormatting !== false;
      loadEngineIntoUI();
      updateTabs();
      render();
      pageNote();
      checkCapture();
      chrome.runtime.sendMessage({ type: "CM_PURGE" }, function () {});
    });
  });
}

function loadEngineIntoUI() {
  var found = false;
  for (var i = 0; i < presetEl.options.length; i++) {
    if (presetEl.options[i].value === engine) found = true;
  }
  if (found) {
    presetEl.value = engine;
    customEl.classList.add("hidden");
  } else {
    presetEl.value = "custom";
    customEl.classList.remove("hidden");
    customEl.value = engine;
  }
  engineNowEl.textContent = "Now using: " + engine;
}

function pageNote() {
  var url = (activeTab && activeTab.url) || "";
  if (url && /^(chrome|edge|about|chrome-extension|devtools|view-source):/i.test(url) ||
      url.indexOf("chromewebstore.google.com") !== -1) {
    setStatus("This is a browser system page. Auto-capture and Paste only work on normal websites.");
  }
}

function saveSelectionFromPage() {
  if (!activeTab) {
    setStatus("No active tab found.");
    return;
  }
  var url = activeTab.url || "";
  if (url && /^(chrome|edge|about|chrome-extension|devtools|view-source):/i.test(url)) {
    setStatus("Can't read a selection on a browser system page. Open a normal website first.");
    return;
  }

  function handleSelection(res) {
    if (res === null) {
      setStatus("Couldn't reach that page. Refresh the tab and try again.");
      return;
    }
    var text = String(res.text || "").trim();
    var html = String(res.html || "");
    if (!text) {
      setStatus("Nothing selected. Highlight text on the page, then hit Save selection.");
      return;
    }
    if (clips.length && clips[0].text === text) {
      setStatus("That one's already at the top.");
      return;
    }
    chrome.runtime.sendMessage({ type: "CM_SAVE_CLIP", text: text, html: html }, function () {
      chrome.storage.local.get("clips", function (store) {
        clips = store.clips || clips;
        updateTabs();
        render();
        toastOk("Saved selection to Side Clip.");
      });
    });
  }

  send(activeTab.id, { type: "CM_GET_SELECTION" }, function (res) {
    if (res === null) {
      chrome.scripting.executeScript(
        { target: { tabId: activeTab.id, allFrames: true }, files: ["content.js"] },
        function () {
          send(activeTab.id, { type: "CM_GET_SELECTION" }, handleSelection);
        }
      );
    } else {
      handleSelection(res);
    }
  });
}

/* ---------- auto categories ---------- */

// Figures out what a clip actually is, so the archive can sort itself.
var CATEGORIES = [
  "Links",
  "Code",
  "Commands",
  "File paths",
  "Emails",
  "Phone numbers",
  "Numbers",
  "Notes",
  "Text"
];

function categorize(text) {
  var t = String(text || "").trim();
  var lower = t.toLowerCase();

  // Email and phone get checked first, otherwise they look like bare domains.
  if (/^[\w.+-]+@[\w-]+\.[\w.]+$/.test(t)) return "Emails";
  if (/^(https?:\/\/|www\.)\S+$/i.test(t)) return "Links";
  if (/^[^@\s]+\.(com|net|org|io|gov|edu|co|dev|ai|tv)(\/\S*)?$/i.test(t) && t.indexOf("@") === -1) {
    return "Links";
  }
  if (/^\+?[\d][\d\s().-]{7,}$/.test(t)) return "Phone numbers";
  if (/^[a-z]:\\/i.test(t) || /^(\/|\.\/|~\/)[\w./ -]+$/.test(t) || /\.(exe|zip|iso|dll|bat|msi|png|jpg|pdf|txt|log|cfg|ini)$/i.test(t)) {
    return "File paths";
  }
  if (/^(sudo|npm|pip|git|docker|cd |ls |dir |ipconfig|ping|winget|choco|apt|python|node|curl|wget|reg |powershell|cmd|chkdsk|sfc|diskpart)\b/i.test(lower)) {
    return "Commands";
  }
  if (/[{};]\s*$/.test(t) || /^(function|const|let|var|class|def|import|public|private|<[a-z!/])/i.test(t) || /=>|===|!==|<\/\w+>/.test(t)) {
    return "Code";
  }
  if (/^[\d.,$%\s+-]+$/.test(t) && /\d/.test(t)) return "Numbers";
  if (t.length > 120 || t.indexOf("\n") !== -1) return "Notes";
  return "Text";
}

function daysLeft(clip) {
  var DAY = 24 * 60 * 60 * 1000;
  var age = Date.now() - (clip.archivedAt || clip.time || Date.now());
  var left = ARCHIVE_DAYS - Math.floor(age / DAY);
  return left < 0 ? 0 : left;
}

function updateTabs() {
  if (tabClips) tabClips.textContent = "Clips (" + clips.length + ")";
  if (tabArchive) tabArchive.textContent = "Archive (" + archive.length + ")";
}

/* ---------- the list ---------- */

function render() {
  if (view === "archive") return renderArchive();
  return renderClips();
}

function renderClips() {
  renderNowCard();
  var q = searchEl.value.trim().toLowerCase();
  var shown = clips
    .filter(function (c) {
      return !q || c.text.toLowerCase().indexOf(q) !== -1;
    })
    .sort(function (a, b) {
      return (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.time - a.time;
    });

  listEl.innerHTML = "";

  if (!shown.length) {
    listEl.appendChild(emptyMsg(
      clips.length
        ? "Nothing matches that filter."
        : "Nothing saved yet. Copy or cut text on any website and it shows up here, or use Save selection / Region snip."
    ));
    return;
  }

  shown.forEach(function (clip) {
    var li = card(clip, false);
    listEl.appendChild(li);
  });
}

function renderArchive() {
  renderNowCard();
  var q = searchEl.value.trim().toLowerCase();
  var shown = archive.filter(function (c) {
    return !q || c.text.toLowerCase().indexOf(q) !== -1;
  });

  listEl.innerHTML = "";

  if (!shown.length) {
    listEl.appendChild(emptyMsg(
      archive.length
        ? "Nothing matches that filter."
        : "Archive is empty. Old clips land here once the main list fills up."
    ));
    return;
  }

  // Bucket everything by its auto-detected category.
  var buckets = {};
  shown.forEach(function (clip) {
    var cat = categorize(clip.text);
    if (!buckets[cat]) buckets[cat] = [];
    buckets[cat].push(clip);
  });

  CATEGORIES.forEach(function (cat) {
    var items = buckets[cat];
    if (!items || !items.length) return;

    items.sort(function (a, b) {
      return (b.archivedAt || b.time) - (a.archivedAt || a.time);
    });

    var head = document.createElement("li");
    head.className = "group";
    head.textContent = cat + " · " + items.length;
    listEl.appendChild(head);

    items.forEach(function (clip) {
      listEl.appendChild(card(clip, true));
    });
  });
}

function emptyMsg(msg) {
  var d = document.createElement("div");
  d.className = "empty";
  d.textContent = msg;
  return d;
}

function card(clip, isArchived) {
  var li = document.createElement("li");
  if (!isArchived && clip.pinned) li.className = "pinned";
  if (isArchived) li.className = "archived";

  if (isArchived) {
    var left = daysLeft(clip);
    var tag = document.createElement("div");
    tag.className = "expiry" + (left <= 1 ? " urgent" : "");
    tag.textContent = left <= 0 ? "gone today" : left + "d left";
    li.appendChild(tag);
  }

  var kind = kindOf(clip);
  if (kind.badge) {
    var badge = document.createElement("div");
    badge.className = "kind " + kind.tone;
    badge.textContent = kind.badge;
    li.appendChild(badge);
  }

  if (clip.imageDataUrl) {
    var thumbWrap = document.createElement("div");
    thumbWrap.className = "snipThumb";
    var img = document.createElement("img");
    img.src = clip.imageDataUrl;
    img.alt = "Region snip";
    img.loading = "lazy";
    thumbWrap.appendChild(img);
    li.appendChild(thumbWrap);
  }

  var text = document.createElement("div");
  text.className = "text";
  text.textContent = clip.text;
  li.appendChild(text);

  var actions = document.createElement("div");
  actions.className = "actions";

  if (isArchived) {
    actions.appendChild(btn("Restore", function () { restore(clip); }));
    actions.appendChild(sendBtn(clip));
    var adel = btn("Delete", function () { removeArchived(clip); });
    adel.className = "danger";
    actions.appendChild(adel);
  } else {
    actions.appendChild(btn("Paste", function () { doPaste(clip.text); }));
    actions.appendChild(sendBtn(clip));
    actions.appendChild(btn(clip.pinned ? "Unpin" : "Pin", function () { togglePin(clip); }));
    var del = btn("Delete", function () { remove(clip); });
    del.className = "danger";
    actions.appendChild(del);
    if (isSelected(clip)) li.className += " selected";
    li.addEventListener("click", function (e) {
      if (e.target.closest("button")) return;
      selectClip(clip);
    });
  }

  li.appendChild(actions);
  li.appendChild(quickRow(clip, kind, isArchived));
  return li;
}

function restore(clip) {
  chrome.runtime.sendMessage({
    type: "CM_SAVE_CLIP",
    text: clip.text,
    html: clip.html || "",
    imageDataUrl: clip.imageDataUrl || ""
  }, function () {
    chrome.storage.local.get(["clips", "archive"], function (store) {
      clips = store.clips || clips;
      archive = store.archive || archive;
      updateTabs();
      render();
      setStatus("Restored to your clips.");
    });
  });
}

function removeArchived(clip) {
  archive = archive.filter(function (c) {
    return c.text !== clip.text;
  });
  chrome.storage.local.set({ archive: archive }, function () {
    updateTabs();
    render();
  });
}

function accentBtn(label, fn) {
  var b = btn(label, fn);
  b.className = "accent";
  return b;
}

function btn(label, fn) {
  var b = document.createElement("button");
  b.textContent = label;
  b.addEventListener("click", fn);
  return b;
}

function togglePin(clip) {
  for (var i = 0; i < clips.length; i++) {
    if (clips[i].text === clip.text) clips[i].pinned = !clips[i].pinned;
  }
  chrome.storage.local.set({ clips: clips }, function () { updateTabs(); render(); });
}

function remove(clip) {
  clips = clips.filter(function (c) {
    return c.text !== clip.text;
  });
  chrome.storage.local.set({ clips: clips }, function () { updateTabs(); render(); });
}

function copyOut(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(function () {
      setStatus("Copied.");
    });
  }
}

function doSearch(text) {
  chrome.runtime.sendMessage({ type: "CM_SEARCH", text: text }, function () {
    setStatus("Opened search in a new tab.");
  });
}

function doPaste(text) {
  if (!activeTab) {
    setStatus("No active tab found.");
    return;
  }
  var url = activeTab.url || "";
  if (url && /^(chrome|edge|about|chrome-extension|devtools|view-source):/i.test(url)) {
    setStatus("Can't paste into a browser system page. Open a normal website first.");
    return;
  }

  send(activeTab.id, { type: "CM_PASTE", text: text }, function (res) {
    if (res === null) {
      chrome.scripting.executeScript(
        { target: { tabId: activeTab.id, allFrames: true }, files: ["content.js"] },
        function () {
          send(activeTab.id, { type: "CM_PASTE", text: text }, function (res2) {
            finishPaste(res2);
          });
        }
      );
    } else {
      finishPaste(res);
    }
  });
}

function finishPaste(res) {
  if (res === null) {
    setStatus("Couldn't reach that page. Refresh the tab and try again.");
  } else if (!res.ok) {
    setStatus("Click inside a text box on the page first, then hit Paste.");
  } else {
    setStatus("Pasted.");
  }
}

function send(tabId, msg, cb) {
  chrome.tabs.sendMessage(tabId, msg, function (response) {
    if (chrome.runtime.lastError) cb(null);
    else cb(response || { ok: false });
  });
}

/* ================================================================
   Side Clip extras: HTML to PDF, and sharing links & documents
   ================================================================ */

var DOC_EXT = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|rtf|txt|csv|epub|pages|numbers|key|zip)(\?|#|$)/i;
var DOC_HOST = /(docs\.google\.com|drive\.google\.com|dropbox\.com|onedrive\.live\.com|1drv\.ms|sharepoint\.com|box\.com|scribd\.com|slideshare\.net|notion\.so|figma\.com)/i;

function firstUrl(text) {
  var t = String(text || "").trim();
  var m = t.match(/https?:\/\/[^\s<>"')]+/i);
  if (m) return m[0];
  // bare domain typed without the https:// bit
  var bare = t.match(/^(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?$/i);
  if (bare && t.indexOf("@") === -1) return "https://" + t.replace(/^https?:\/\//i, "");
  return "";
}

// Is this clip raw HTML that was copied as text (rather than formatted text)?
function looksLikeHtmlSource(text) {
  var t = String(text || "").trim();
  if (t.length < 6) return false;
  // Code viewers hand the markup over entity-escaped; unescape before testing.
  if (/&lt;\/?[a-z]/i.test(t)) {
    var ta = document.createElement("textarea");
    ta.innerHTML = t;
    t = ta.value.trim();
  }
  var tags = t.match(/<\/?[a-z!][a-z0-9-]*(\s[^<>]*)?\/?>/gi);
  if (!tags || tags.length < 2) return false;
  if (/^\s*<(!doctype|\/?[a-z])/i.test(t)) return true;
  return tags.join("").length / t.length > 0.12;
}

function kindOf(clip) {
  var url = firstUrl(clip.text);
  var isHtml = !!clip.html || looksLikeHtmlSource(clip.text);
  var isDoc = !!url && (DOC_EXT.test(url) || DOC_HOST.test(url));
  var isSnip = !!clip.imageDataUrl;
  var badge = "";
  var tone = "";

  if (isSnip) { badge = "SNIP"; tone = "snip"; }
  else if (isDoc) { badge = "DOCUMENT"; tone = "doc"; }
  else if (url) { badge = "LINK"; tone = "link"; }
  else if (isHtml) { badge = "HTML"; tone = "html"; }

  return {
    url: url,
    isLink: !!url,
    isDoc: isDoc,
    isHtml: isHtml,
    isSnip: isSnip,
    canPdf: isHtml,
    badge: badge,
    tone: tone
  };
}

/* ---------- save as PDF ---------- */

function openPdf(clip) {
  // A clip can carry BOTH: the wrapper markup captured from a code block AND
  // source code as its text. In that case the text is what should be rendered,
  // so the flag no longer depends on clip.html being empty.
  var payload = {
    text: clip.text,
    html: clip.html || "",
    isHtmlSource: looksLikeHtmlSource(clip.text)
  };
  chrome.storage.local.set({ cb_print: payload }, function () {
    chrome.tabs.create({ url: chrome.runtime.getURL("render.html") }, function () {
      setStatus("Opened the print view. Pick \"Save as PDF\" in the box.");
    });
  });
}

/* ---------- share sheet ---------- */

var shareClip = null;

function openShare(clip) {
  shareClip = clip;
  var kind = kindOf(clip);
  var wrap = document.getElementById("shareWrap");

  document.getElementById("shareKind").textContent =
    kind.isDoc ? "document" : kind.isLink ? "link" : kind.isHtml ? "page" : "text";

  var preview = document.getElementById("sharePreview");
  preview.textContent = clip.text.length > 220 ? clip.text.slice(0, 220) + "…" : clip.text;

  buildTargets(clip, kind);
  drawQr(kind.url || clip.text, document.getElementById("qr"), document.getElementById("qrNote"));

  document.getElementById("shareMsg").textContent = "";
  wrap.classList.remove("hidden");
}

function closeShare() {
  document.getElementById("shareWrap").classList.add("hidden");
  shareClip = null;
}

function shareMsg(m) {
  var el = document.getElementById("shareMsg");
  if (el) el.textContent = m || "";
}

function tile(label, sub, fn) {
  var b = document.createElement("button");
  b.className = "tile";
  var t = document.createElement("span");
  t.className = "tileName";
  t.textContent = label;
  b.appendChild(t);
  if (sub) {
    var s = document.createElement("span");
    s.className = "tileSub";
    s.textContent = sub;
    b.appendChild(s);
  }
  b.addEventListener("click", fn);
  return b;
}

function openTab(url) {
  chrome.tabs.create({ url: url }, function () {
    if (chrome.runtime.lastError) shareMsg("Chrome wouldn't open that one.");
    else shareMsg("Opened in a new tab.");
  });
}

function enc(s) {
  return encodeURIComponent(String(s || ""));
}

function buildTargets(clip, kind) {
  var send = document.getElementById("shareSend");
  var post = document.getElementById("sharePost");
  var save = document.getElementById("shareSave");
  send.innerHTML = "";
  post.innerHTML = "";
  save.innerHTML = "";

  var body = clip.text;
  var url = kind.url;
  var subject = (clip.text.split("\n")[0] || "Shared with Side Clip").slice(0, 70);

  /* --- send --- */
  send.appendChild(tile("Email app", "Outlook, Mail, Thunderbird", function () { sendEmail(clip); }));
  send.appendChild(tile("Gmail", "in the browser", function () { sendGmail(clip); }));
  send.appendChild(tile("Outlook web", "office.com", function () {
    openTab("https://outlook.office.com/mail/deeplink/compose?subject=" + enc(subject) + "&body=" + enc(body));
  }));
  send.appendChild(tile("WhatsApp", "web.whatsapp.com", function () { sendWhatsApp(clip); }));
  send.appendChild(tile("Telegram", "share sheet", function () {
    openTab("https://t.me/share/url?url=" + enc(url || body) + "&text=" + enc(url ? subject : ""));
  }));
  send.appendChild(tile("Teams", "microsoft teams", function () {
    if (!url) return shareMsg("Teams needs a link. This clip doesn't have one.");
    openTab("https://teams.microsoft.com/share?href=" + enc(url) + "&msgText=" + enc(subject));
  }));
  send.appendChild(tile("Slack", "opens Slack", function () {
    copyOut(url || body);
    openTab("https://app.slack.com/client");
    shareMsg("Copied it, and opened Slack. Just paste into a chat.");
  }));
  send.appendChild(tile("Discord", "opens Discord", function () {
    copyOut(url || body);
    openTab("https://discord.com/channels/@me");
    shareMsg("Copied it, and opened Discord. Just paste into a chat.");
  }));

  /* --- post --- */
  post.appendChild(tile("X / Twitter", "new post", function () { sendX(clip); }));
  post.appendChild(tile("Facebook", "needs a link", function () {
    if (!url) return shareMsg("Facebook only takes links. This clip doesn't have one.");
    openTab("https://www.facebook.com/sharer/sharer.php?u=" + enc(url));
  }));
  post.appendChild(tile("LinkedIn", "needs a link", function () {
    if (!url) return shareMsg("LinkedIn only takes links. This clip doesn't have one.");
    openTab("https://www.linkedin.com/sharing/share-offsite/?url=" + enc(url));
  }));
  post.appendChild(tile("Reddit", "new submission", function () {
    openTab(url
      ? "https://www.reddit.com/submit?url=" + enc(url) + "&title=" + enc(subject)
      : "https://www.reddit.com/submit?title=" + enc(subject) + "&text=" + enc(body));
  }));
  post.appendChild(tile("Pinterest", "needs a link", function () {
    if (!url) return shareMsg("Pinterest only takes links. This clip doesn't have one.");
    openTab("https://pinterest.com/pin/create/button/?url=" + enc(url) + "&description=" + enc(subject));
  }));
  post.appendChild(tile("Tumblr", "new post", function () {
    openTab("https://www.tumblr.com/widgets/share/tool?canonicalUrl=" + enc(url || "") +
      "&caption=" + enc(subject));
  }));

  /* --- keep --- */
  save.appendChild(tile("Copy text", "to the clipboard", function () {
    copyOut(clip.text);
    shareMsg("Copied.");
  }));
  if (url) {
    save.appendChild(tile("Copy just the link", url.slice(0, 28) + (url.length > 28 ? "…" : ""), function () {
      copyOut(url);
      shareMsg("Link copied.");
    }));
    save.appendChild(tile("Copy as markdown", "[title](link)", function () {
      copyOut("[" + subject + "](" + url + ")");
      shareMsg("Markdown link copied.");
    }));
    save.appendChild(tile("Open the link", "new tab", function () {
      openTab(url);
    }));
  }
  save.appendChild(tile("Save as .txt", "download", function () {
    downloadBlob(clip.text, "text/plain;charset=utf-8", fileName(subject, "txt"));
  }));
  if (clip.html || looksLikeHtmlSource(clip.text)) {
    save.appendChild(tile("Save as .html", "download", function () {
      downloadBlob(clip.html || clip.text, "text/html;charset=utf-8", fileName(subject, "html"));
    }));
    save.appendChild(tile("Save as PDF", "print view", function () {
      closeShare();
      openPdf(clip);
    }));
  } else {
    save.appendChild(tile("Save as PDF", "print view", function () {
      closeShare();
      openPdf(clip);
    }));
  }
}

function fileName(base, ext) {
  var n = String(base || "sideclip").replace(/[^a-z0-9 _-]/gi, "").trim().replace(/\s+/g, "-");
  if (!n) n = "sideclip-clip";
  return n.slice(0, 40).toLowerCase() + "." + ext;
}

function downloadBlob(data, mime, name) {
  try {
    var blob = new Blob([data], { type: mime });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 2000);
    shareMsg("Saved to your Downloads folder.");
  } catch (e) {
    shareMsg("Couldn't save that file.");
  }
}

/* ---------- the computer's own share menu ---------- */

function nativeShare() {
  var clip = shareClip;
  if (!clip) return;
  var kind = kindOf(clip);
  var data = { title: "Side Clip", text: clip.text.slice(0, 900) };
  if (kind.url) data.url = kind.url;

  if (!navigator.share) {
    shareMsg("Your Chrome build has no system share menu. Use the buttons below.");
    return;
  }
  try {
    navigator.share(data).then(
      function () { shareMsg("Sent to the share menu."); },
      function (err) {
        if (err && err.name === "AbortError") shareMsg("");
        else shareMsg("Windows wouldn't open the share menu. Use the buttons below.");
      }
    );
  } catch (e) {
    shareMsg("Your Chrome build has no system share menu. Use the buttons below.");
  }
}

/* ---------- QR code ---------- */

function drawQr(value, canvas, note) {
  var ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  var text = String(value || "");
  if (text.length > 300) {
    note.textContent = "Too long for a QR code. Share the link or the file instead.";
    ctx.fillStyle = "#111";
    return;
  }

  var m = window.CBQR ? window.CBQR.matrix(text) : null;
  if (!m) {
    note.textContent = "Couldn't make a QR code for this one.";
    return;
  }

  var quiet = 4;
  var modules = m.length + quiet * 2;
  var scale = Math.floor(canvas.width / modules);
  var size = scale * modules;
  var pad = Math.floor((canvas.width - size) / 2);

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  for (var r = 0; r < m.length; r++) {
    for (var c = 0; c < m.length; c++) {
      if (m[r][c]) {
        ctx.fillRect(pad + (c + quiet) * scale, pad + (r + quiet) * scale, scale, scale);
      }
    }
  }
  note.textContent = "Point your phone camera at this.";
}

function saveQr() {
  var canvas = document.getElementById("qr");
  try {
    canvas.toBlob(function (blob) {
      if (!blob) return shareMsg("Couldn't save the QR code.");
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "sideclip-qr.png";
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        URL.revokeObjectURL(a.href);
        a.remove();
      }, 2000);
      shareMsg("QR code saved to your Downloads folder.");
    });
  } catch (e) {
    shareMsg("Couldn't save the QR code.");
  }
}

/* ---------- hook the sheet up ---------- */

document.addEventListener("DOMContentLoaded", function () {
  var close = document.getElementById("shareClose");
  if (close) close.addEventListener("click", closeShare);

  var wrap = document.getElementById("shareWrap");
  if (wrap) {
    wrap.addEventListener("click", function (e) {
      if (e.target === wrap) closeShare();
    });
  }

  var nat = document.getElementById("shareNative");
  if (nat) nat.addEventListener("click", nativeShare);

  var qs = document.getElementById("qrSave");
  if (qs) qs.addEventListener("click", saveQr);

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeShare();
  });
});

/* ================================================================
   3.6.2: Send-to everywhere, quick icons, and the home-screen QR
   ================================================================ */

var selectedKey = null; // which clip the home QR + toolbar "Send to" use
var lastTopKey = null;

function clipKey(c) {
  return c ? c.time + "|" + c.text.slice(0, 64) : "";
}

function newestClip() {
  var best = null;
  clips.forEach(function (c) {
    if (!best || c.time > best.time) best = c;
  });
  return best;
}

function currentClip() {
  if (selectedKey) {
    for (var i = 0; i < clips.length; i++) {
      if (clipKey(clips[i]) === selectedKey) return clips[i];
    }
    selectedKey = null;
  }
  return newestClip();
}

function isSelected(clip) {
  var c = currentClip();
  return !!c && clipKey(c) === clipKey(clip);
}

function selectClip(clip) {
  selectedKey = clipKey(clip);
  render();
}

function subjectOf(clip) {
  return (clip.text.split("\n")[0] || "Shared with Side Clip").slice(0, 70);
}

function sendEmail(clip) {
  openTab("mailto:?subject=" + enc(subjectOf(clip)) + "&body=" + enc(clip.text));
}
function sendGmail(clip) {
  openTab("https://mail.google.com/mail/?view=cm&fs=1&su=" + enc(subjectOf(clip)) + "&body=" + enc(clip.text));
}
function sendWhatsApp(clip) {
  openTab("https://web.whatsapp.com/send?text=" + enc(clip.text));
}
function sendX(clip) {
  var url = kindOf(clip).url;
  openTab("https://twitter.com/intent/tweet?text=" + enc(url ? subjectOf(clip) : clip.text.slice(0, 240)) +
    (url ? "&url=" + enc(url) : ""));
}

function sendBtn(clip) {
  var b = btn("Send to", function () { openShare(clip); });
  b.className = "send";
  b.title = "All the ways to send or save this clip";
  return b;
}

var ICONS = {
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>',
  gmail: '<svg viewBox="0 0 24 24"><path d="M3 19V7l9 6 9-6v12" /><path d="M3 7l9 6 9-6" /></svg>',
  qr: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2"/></svg>',
  wa: '<svg viewBox="0 0 24 24"><path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9.5c.5 2 2.5 4 4.5 4.5l1.2-1.2 2 1-.5 1.7c-3.5.3-8-4.2-7.7-7.7L10.2 7l1 2z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/></svg>'
};

function iconBtn(cls, html, title, fn) {
  var b = document.createElement("button");
  b.className = "qi " + cls;
  b.innerHTML = html;
  b.title = title;
  b.setAttribute("aria-label", title);
  b.addEventListener("click", function (e) {
    e.stopPropagation();
    fn();
  });
  return b;
}

function quickRow(clip, kind, isArchived) {
  var row = document.createElement("div");
  row.className = "quick";
  row.appendChild(iconBtn("copy", ICONS.copy, "Copy", function () { copyOut(clip.text); }));
  row.appendChild(iconBtn("mail", ICONS.mail, "Email app", function () { sendEmail(clip); }));
  row.appendChild(iconBtn("gmail", ICONS.gmail, "Gmail", function () { sendGmail(clip); }));
  row.appendChild(iconBtn("pdf", "PDF", "Save as PDF", function () { openPdf(clip); }));
  row.appendChild(iconBtn("qr", ICONS.qr, "Show QR code for your phone", function () {
    if (isArchived) {
      openShare(clip);
      var q = document.getElementById("qr");
      if (q) q.scrollIntoView({ block: "center" });
      return;
    }
    selectClip(clip);
    var nc = document.getElementById("nowCard");
    if (nc) nc.scrollIntoView({ block: "nearest" });
    toastOk("QR code at the top is now for this clip.");
  }));
  row.appendChild(iconBtn("x", "\ud835\udd4f", "Post on X", function () { sendX(clip); }));
  row.appendChild(iconBtn("wa", ICONS.wa, "WhatsApp", function () { sendWhatsApp(clip); }));
  row.appendChild(iconBtn("search", ICONS.search, "Search with my engine", function () { doSearch(clip.text); }));
  return row;
}

function renderNowCard() {
  var card = document.getElementById("nowCard");
  if (!card) return;
  // A brand-new clip at the top (e.g. just copied on a page) takes over the QR.
  var top = newestClip();
  var topKey = clipKey(top);
  if (topKey !== lastTopKey) {
    if (lastTopKey !== null) selectedKey = null;
    lastTopKey = topKey;
  }
  var clip = currentClip();
  if (!clip || view !== "clips") {
    card.classList.add("hidden");
    return;
  }
  card.classList.remove("hidden");
  var kind = kindOf(clip);
  document.getElementById("nowWhich").textContent =
    clipKey(clip) === topKey ? "newest clip" : "selected clip";
  var t = clip.text.replace(/\s+/g, " ").trim();
  document.getElementById("nowText").textContent = t.length > 90 ? t.slice(0, 90) + "…" : t;
  drawQr(kind.url || clip.text, document.getElementById("homeQr"), document.getElementById("nowNote"));
  var note = document.getElementById("nowNote");
  if (note.textContent === "Point your phone camera at this.") note.textContent = "Point your phone camera at it. Click any clip to switch.";
}
