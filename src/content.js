// SideClip - runs on every normal web page.
// Job 1: notice when you copy or cut, and send that text to be saved.
// Job 2: remember the last text box you clicked in, so Paste knows where to go.
// (Site "Copy" buttons are reported by clipboard-hook.js, which runs in the page world.)

(function () {
  // Content scripts of every SideClip version share one isolated world per tab.
  // When the extension is installed or updated, the copy of this script that was
  // already running in open tabs is cut off from the extension ("orphaned"),
  // and the new copy gets injected next to it. Old builds bailed out here when
  // they saw the old flag, so tabs that were open across an install/update never
  // captured copies again until reloaded. Now the newest copy always takes over:
  // it shuts the previous copy down and installs its own listeners.
  if (typeof window.__sideClipTeardown === "function") {
    try { window.__sideClipTeardown(); } catch (e) {}
  }
  window.__sideClipLoaded = true;

  var alive = true;
  var registered = [];
  function on(target, type, fn, opts) {
    target.addEventListener(type, fn, opts);
    registered.push([target, type, fn, opts]);
  }
  function teardown() {
    if (!alive) return;
    alive = false;
    registered.forEach(function (r) {
      try { r[0].removeEventListener(r[1], r[2], r[3]); } catch (e) {}
    });
    registered = [];
    try { chrome.runtime.onMessage.removeListener(onRuntimeMessage); } catch (e) {}
    if (window.__sideClipTeardown === teardown) window.__sideClipTeardown = null;
  }
  window.__sideClipTeardown = teardown;

  function contextOk() {
    try {
      return !!(chrome.runtime && chrome.runtime.id);
    } catch (e) {
      return false;
    }
  }

  let lastEditable = null;

  function isEditable(el) {
    if (!el) return false;
    return (
      el.tagName === "TEXTAREA" ||
      el.tagName === "INPUT" ||
      el.isContentEditable === true
    );
  }

  on(
    document,
    "focusin",
    function (e) {
      if (isEditable(e.target)) lastEditable = e.target;
    },
    true
  );

  function currentSelection() {
    var el = document.activeElement;
    if (
      el &&
      (el.tagName === "TEXTAREA" || el.tagName === "INPUT") &&
      typeof el.selectionStart === "number" &&
      el.selectionStart !== el.selectionEnd
    ) {
      return String(el.value).substring(el.selectionStart, el.selectionEnd);
    }
    var sel = window.getSelection ? String(window.getSelection()) : "";
    return sel;
  }

  // Grabs the formatted version of what was just selected, so a copied
  // table or article can be turned back into a proper document later.
  var MAX_HTML = 120000;
  function currentHtml() {
    try {
      var sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return "";
      var box = document.createElement("div");
      for (var i = 0; i < sel.rangeCount; i++) {
        box.appendChild(sel.getRangeAt(i).cloneContents());
      }
      var html = box.innerHTML || "";
      if (!html || html.length > MAX_HTML) return "";
      // Only worth keeping if there is actual markup in there.
      if (!/<[a-z][\s\S]*>/i.test(html)) return "";
      return html;
    } catch (e) {
      return "";
    }
  }

  /* ---------- automatic copy / cut capture ---------- */

  // One pending capture per copy/cut. The capture-phase listener grabs the
  // selection before the page can change it; a later bubble-phase listener
  // picks up text the page itself put on the clipboard (sites that override
  // copy with clipboardData.setData). The clip is sent once, a tick later.
  var pending = null;

  function sendClip(text, html) {
    text = String(text || "").trim();
    if (!text) return;
    if (!contextOk()) {
      teardown();
      return;
    }
    try {
      chrome.runtime.sendMessage(
        { type: "CM_SAVE_CLIP", text: text, html: html || "" },
        function () {
          void chrome.runtime.lastError;
        }
      );
    } catch (err) {
      teardown();
    }
  }

  function onCopyCapture(e) {
    if (!alive) return;
    var text = currentSelection().trim();
    var html = currentHtml();
    var job = { text: text, html: html, overrideText: "" };
    pending = job;
    setTimeout(function () {
      if (pending === job) pending = null;
      var finalText = job.overrideText || job.text;
      var finalHtml = job.overrideText ? "" : job.html;
      if (!finalText) finalText = currentSelection().trim();
      sendClip(finalText, finalHtml);
    }, 10);
  }

  function onCopyBubble(e) {
    if (!alive || !pending) return;
    try {
      if (e.defaultPrevented && e.clipboardData) {
        var t = e.clipboardData.getData("text/plain");
        if (t && t.trim()) pending.overrideText = t.trim();
      }
    } catch (err) {}
  }

  on(window, "copy", onCopyCapture, true);
  on(window, "cut", onCopyCapture, true);
  on(window, "copy", onCopyBubble, false);
  on(window, "cut", onCopyBubble, false);

  // Site "Copy" buttons (navigator.clipboard.writeText) never fire a copy
  // event. clipboard-hook.js (page world) reports those writes here. Only
  // accepted while the user has just clicked/typed (transient user
  // activation), so a page can't silently stuff clips into the history.
  var lastHookText = "";
  var lastHookAt = 0;
  on(document, "__sideclip_clipboard_write", function (e) {
    if (!alive) return;
    var ua = navigator.userActivation;
    if (ua && !ua.isActive) return;
    var t = "";
    try {
      t = String((e && e.detail) || "");
    } catch (err) {
      return;
    }
    t = t.trim();
    if (!t || t.length > 200000) return;
    var now = Date.now();
    if (t === lastHookText && now - lastHookAt < 1500) return;
    lastHookText = t;
    lastHookAt = now;
    sendClip(t, "");
  }, true);

  function insert(el, text) {
    el.focus();
    if (el.isContentEditable) {
      document.execCommand("insertText", false, text);
      return;
    }
    var start = el.selectionStart;
    var end = el.selectionEnd;
    if (typeof start !== "number") {
      start = el.value.length;
      end = el.value.length;
    }
    var proto =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    var setter = Object.getOwnPropertyDescriptor(proto, "value").set;
    setter.call(el, el.value.slice(0, start) + text + el.value.slice(end));
    var pos = start + text.length;
    try {
      el.setSelectionRange(pos, pos);
    } catch (e) {}
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  chrome.runtime.onMessage.addListener(onRuntimeMessage);
  function onRuntimeMessage(msg, sender, sendResponse) {
    if (!alive || !msg) return;

    if (msg.type === "CM_PING") {
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === "CM_PASTE") {
      var target = isEditable(document.activeElement)
        ? document.activeElement
        : lastEditable;
      if (!target) {
        sendResponse({ ok: false, reason: "no-field" });
        return true;
      }
      try {
        insert(target, msg.text);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, reason: String(e) });
      }
      return true;
    }
  }
})();
