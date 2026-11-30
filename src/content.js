// Side Clip - runs on every normal web page.
// Job 1: notice when you copy or cut, and send that text to be saved.
// Job 2: remember the last text box you clicked in, so Paste knows where to go.
// Job 3: optional region snip — ONLY when armed (context menu / side panel) or Alt+drag.

(function () {
  // Content scripts of every Side Clip version share one isolated world per tab.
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

  /* ---------- Region snip (top frame only; armed or Alt+drag) ---------- */

  var HOLD_MS = 250;
  var MIN_POINTS = 8;
  var MIN_SPAN = 12;
  var MAX_IMG_DIM = 1200;
  var JPEG_Q = 0.7;
  var MAX_IMG_BYTES = 400 * 1024;
  var BANNER = "Side Clip snip — drag to capture · Esc cancel";

  var snipArmed = false;
  var snipOverlay = null;
  var snipPath = null;
  var snipHint = null;
  var snipPoints = [];
  var snipDrawing = false;
  var snipHoldTimer = null;
  var snipStart = null;
  var snipBusy = false;
  var snipSkipHold = false; // Alt+drag starts drawing once armed mid-gesture

  // Alt+drag prelude (no preventDefault until gesture becomes a real drag)
  var altTrack = null;

  function isTopFrame() {
    try {
      return window === window.top;
    } catch (e) {
      return false;
    }
  }

  function pointInPoly(x, y, pts) {
    var inside = false;
    for (var i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      var xi = pts[i].x,
        yi = pts[i].y;
      var xj = pts[j].x,
        yj = pts[j].y;
      var intersect =
        yi > y !== yj > y &&
        x < ((xj - xi) * (y - yi)) / (yj - yi + 0.0000001) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function boundsOf(pts) {
    var minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (var i = 0; i < pts.length; i++) {
      if (pts[i].x < minX) minX = pts[i].x;
      if (pts[i].y < minY) minY = pts[i].y;
      if (pts[i].x > maxX) maxX = pts[i].x;
      if (pts[i].y > maxY) maxY = pts[i].y;
    }
    return { minX: minX, minY: minY, maxX: maxX, maxY: maxY };
  }

  function extractTextInRegion(pts) {
    var b = boundsOf(pts);
    var texts = [];
    var seen = {};
    var stepsX = Math.max(4, Math.min(24, Math.ceil((b.maxX - b.minX) / 28)));
    var stepsY = Math.max(4, Math.min(24, Math.ceil((b.maxY - b.minY) / 28)));

    function addText(t) {
      t = String(t || "").replace(/\s+/g, " ").trim();
      if (!t || t.length < 1) return;
      if (seen[t]) return;
      seen[t] = true;
      texts.push(t);
    }

    for (var yi = 0; yi <= stepsY; yi++) {
      for (var xi = 0; xi <= stepsX; xi++) {
        var x = b.minX + ((b.maxX - b.minX) * xi) / stepsX;
        var y = b.minY + ((b.maxY - b.minY) * yi) / stepsY;
        if (!pointInPoly(x, y, pts)) continue;
        try {
          if (document.caretRangeFromPoint) {
            var range = document.caretRangeFromPoint(x, y);
            if (range && range.startContainer) {
              var node = range.startContainer;
              if (node.nodeType === 3) addText(node.nodeValue);
              else if (node.textContent) addText(node.textContent.slice(0, 400));
            }
          }
        } catch (e1) {}
        try {
          if (document.elementsFromPoint) {
            var els = document.elementsFromPoint(x, y);
            for (var k = 0; k < els.length && k < 6; k++) {
              var el = els[k];
              if (!el || (el.closest && el.closest("#sideclip-snip-overlay"))) continue;
              var tag = (el.tagName || "").toLowerCase();
              if (tag === "script" || tag === "style" || tag === "noscript") continue;
              if (el.innerText && el.innerText.length < 800) addText(el.innerText);
            }
          }
        } catch (e2) {}
      }
    }

    texts.sort(function (a, b) {
      return b.length - a.length;
    });
    if (!texts.length) return "";
    var best = texts[0];
    if (best.length > 8000) best = best.slice(0, 8000);
    return best.trim();
  }

  function ensureOverlay() {
    if (snipOverlay) return;
    snipOverlay = document.createElement("div");
    snipOverlay.id = "sideclip-snip-overlay";
    snipOverlay.setAttribute("data-sideclip", "1");
    Object.assign(snipOverlay.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2147483646",
      cursor: "crosshair",
      background: "rgba(0,0,0,0.18)",
      touchAction: "none",
      userSelect: "none"
    });

    var snipSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    snipSvg.setAttribute("width", "100%");
    snipSvg.setAttribute("height", "100%");
    Object.assign(snipSvg.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      pointerEvents: "none"
    });

    snipPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
    snipPath.setAttribute("fill", "rgba(57,255,20,0.12)");
    snipPath.setAttribute("stroke", "#39ff14");
    snipPath.setAttribute("stroke-width", "2");
    snipPath.setAttribute("stroke-linejoin", "round");
    snipPath.setAttribute("stroke-linecap", "round");
    snipSvg.appendChild(snipPath);

    snipHint = document.createElement("div");
    Object.assign(snipHint.style, {
      position: "fixed",
      top: "16px",
      left: "50%",
      transform: "translateX(-50%)",
      background: "rgba(5,5,5,0.92)",
      color: "#39ff14",
      border: "1px solid #1f9c0d",
      borderRadius: "8px",
      padding: "8px 14px",
      font: "600 13px/1.3 -apple-system,Segoe UI,Roboto,sans-serif",
      zIndex: "2147483647",
      pointerEvents: "none",
      boxShadow: "0 0 16px rgba(57,255,20,0.35)",
      maxWidth: "90vw",
      textAlign: "center"
    });
    snipHint.textContent = BANNER;

    snipOverlay.appendChild(snipSvg);
    snipOverlay.appendChild(snipHint);
    document.documentElement.appendChild(snipOverlay);

    snipOverlay.addEventListener("mousedown", onSnipDown, true);
    snipOverlay.addEventListener("mousemove", onSnipMove, true);
    snipOverlay.addEventListener("mouseup", onSnipUp, true);
    snipOverlay.addEventListener("contextmenu", function (e) {
      e.preventDefault();
      e.stopPropagation();
    }, true);
    window.addEventListener("keydown", onSnipKey, true);
  }

  function destroyOverlay() {
    clearHold();
    snipArmed = false;
    snipDrawing = false;
    snipPoints = [];
    snipStart = null;
    snipSkipHold = false;
    snipBusy = false;
    altTrack = null;
    if (snipOverlay && snipOverlay.parentNode) snipOverlay.parentNode.removeChild(snipOverlay);
    snipOverlay = null;
    snipPath = null;
    snipHint = null;
    window.removeEventListener("keydown", onSnipKey, true);
  }

  function clearHold() {
    if (snipHoldTimer) {
      clearTimeout(snipHoldTimer);
      snipHoldTimer = null;
    }
  }

  function pathD(pts, close) {
    if (!pts.length) return "";
    var d = "M " + pts[0].x + " " + pts[0].y;
    for (var i = 1; i < pts.length; i++) d += " L " + pts[i].x + " " + pts[i].y;
    if (close) d += " Z";
    return d;
  }

  function updatePath(close) {
    if (snipPath) snipPath.setAttribute("d", pathD(snipPoints, !!close));
  }

  function armSnip(opts) {
    if (!isTopFrame()) return { ok: false, reason: "not-top" };
    opts = opts || {};
    snipArmed = true;
    snipSkipHold = !!opts.skipHold;
    ensureOverlay();
    snipPoints = [];
    updatePath(false);
    if (snipHint) snipHint.textContent = BANNER;
    return { ok: true };
  }

  function onSnipKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      destroyOverlay();
    }
  }

  function beginDraw(x, y) {
    snipDrawing = true;
    snipPoints = [{ x: x, y: y }];
    updatePath(false);
    if (snipHint) snipHint.textContent = BANNER;
  }

  function onSnipDown(e) {
    if (!snipArmed || snipBusy) return;
    if (e.button !== 0) return;
    // Overlay is active — safe to capture this gesture only.
    e.preventDefault();
    e.stopPropagation();
    clearHold();
    snipDrawing = false;
    snipPoints = [];
    snipStart = { x: e.clientX, y: e.clientY, t: Date.now() };
    updatePath(false);

    if (snipSkipHold) {
      beginDraw(e.clientX, e.clientY);
      return;
    }

    // Click-and-hold (~250ms) then drag — only while overlay is armed.
    snipHoldTimer = setTimeout(function () {
      snipHoldTimer = null;
      if (!snipStart || !snipArmed) return;
      beginDraw(snipStart.x, snipStart.y);
    }, HOLD_MS);
  }

  function onSnipMove(e) {
    if (!snipArmed || !snipStart) return;
    e.preventDefault();
    e.stopPropagation();
    if (!snipDrawing) {
      var dx = e.clientX - snipStart.x;
      var dy = e.clientY - snipStart.y;
      if (Math.hypot(dx, dy) > 8 && snipHoldTimer) {
        // Moved before hold completed — restart hold at new point.
        clearHold();
        snipStart = { x: e.clientX, y: e.clientY, t: Date.now() };
        snipHoldTimer = setTimeout(function () {
          snipHoldTimer = null;
          if (!snipStart || !snipArmed) return;
          beginDraw(snipStart.x, snipStart.y);
        }, HOLD_MS);
      }
      return;
    }
    var last = snipPoints[snipPoints.length - 1];
    if (!last || Math.hypot(e.clientX - last.x, e.clientY - last.y) >= 2) {
      snipPoints.push({ x: e.clientX, y: e.clientY });
      updatePath(false);
    }
  }

  function onSnipUp(e) {
    if (!snipArmed) return;
    e.preventDefault();
    e.stopPropagation();
    clearHold();
    if (!snipDrawing || snipPoints.length < MIN_POINTS) {
      snipDrawing = false;
      snipStart = null;
      snipPoints = [];
      updatePath(false);
      if (snipHint) snipHint.textContent = BANNER + " · hold briefly, then drag a larger area";
      return;
    }
    var pts = snipPoints.slice();
    snipDrawing = false;
    snipStart = null;
    updatePath(true);
    finalizeSnip(pts);
  }

  function finalizeSnip(pts) {
    var b = boundsOf(pts);
    if (b.maxX - b.minX < MIN_SPAN || b.maxY - b.minY < MIN_SPAN) {
      if (snipHint) snipHint.textContent = BANNER + " · region too small";
      snipPoints = [];
      updatePath(false);
      return;
    }
    if (snipBusy) return;
    snipBusy = true;
    if (snipHint) snipHint.textContent = "Side Clip snip — capturing…";

    var text = "";
    try {
      text = extractTextInRegion(pts);
    } catch (e) {
      text = "";
    }

    if (snipOverlay) snipOverlay.style.visibility = "hidden";

    chrome.runtime.sendMessage({ type: "CM_CAPTURE_VISIBLE" }, function (res) {
      if (snipOverlay) snipOverlay.style.visibility = "visible";
      if (chrome.runtime.lastError || !res || !res.ok || !res.dataUrl) {
        snipBusy = false;
        if (snipHint) {
          snipHint.textContent =
            "Capture failed — use right-click “Snip region to Side Clip” or the side panel button, then draw again. Esc cancel";
        }
        return;
      }
      cropRegionToDataUrl(res.dataUrl, pts, b)
        .then(function (imageDataUrl) {
          chrome.runtime.sendMessage(
            {
              type: "CM_SAVE_CLIP",
              text: text || "[Region snip]",
              html: "",
              imageDataUrl: imageDataUrl || "",
              isRegionSnip: true
            },
            function () {
              snipBusy = false;
              destroyOverlay();
            }
          );
        })
        .catch(function () {
          snipBusy = false;
          if (snipHint) snipHint.textContent = BANNER + " · crop failed, try again";
        });
    });
  }

  function loadImage(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        resolve(img);
      };
      img.onerror = function () {
        reject(new Error("img"));
      };
      img.src = dataUrl;
    });
  }

  function cropRegionToDataUrl(fullDataUrl, pts, b) {
    return loadImage(fullDataUrl).then(function (img) {
      var vw = window.innerWidth;
      var vh = window.innerHeight;
      var scaleX = img.naturalWidth / vw;
      var scaleY = img.naturalHeight / vh;

      var pad = 2;
      var sx = Math.max(0, Math.floor((b.minX - pad) * scaleX));
      var sy = Math.max(0, Math.floor((b.minY - pad) * scaleY));
      var sw = Math.min(
        img.naturalWidth - sx,
        Math.ceil((b.maxX - b.minX + pad * 2) * scaleX)
      );
      var sh = Math.min(
        img.naturalHeight - sy,
        Math.ceil((b.maxY - b.minY + pad * 2) * scaleY)
      );
      if (sw < 2 || sh < 2) return "";

      var outW = sw;
      var outH = sh;
      var maxDim = Math.max(outW, outH);
      if (maxDim > MAX_IMG_DIM) {
        var r = MAX_IMG_DIM / maxDim;
        outW = Math.max(1, Math.round(outW * r));
        outH = Math.max(1, Math.round(outH * r));
      }

      var canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      var ctx = canvas.getContext("2d");

      ctx.save();
      ctx.beginPath();
      for (var i = 0; i < pts.length; i++) {
        var px = ((pts[i].x - b.minX + pad) * scaleX * outW) / sw;
        var py = ((pts[i].y - b.minY + pad) * scaleY * outH) / sh;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
      ctx.restore();

      function encode(q) {
        return canvas.toDataURL("image/jpeg", q);
      }

      var dataUrl = encode(JPEG_Q);
      var q = JPEG_Q;
      while (dataUrl.length > MAX_IMG_BYTES * 1.37 && q > 0.35) {
        q -= 0.1;
        dataUrl = encode(q);
      }
      if (dataUrl.length > MAX_IMG_BYTES * 1.37) return "";
      return dataUrl;
    });
  }

  /* Alt+drag only: never arms on plain click-hold. No preventDefault until drag. */
  if (isTopFrame()) {
    on(
      document,
      "mousedown",
      function (e) {
        if (snipArmed || snipBusy) return;
        if (!e.altKey || e.button !== 0) return;
        if (isEditable(e.target)) return;
        altTrack = { x: e.clientX, y: e.clientY };
      },
      true
    );

    on(
      document,
      "mousemove",
      function (e) {
        if (!altTrack || snipArmed || snipBusy) return;
        if (!(e.buttons & 1) || !e.altKey) {
          altTrack = null;
          return;
        }
        if (Math.hypot(e.clientX - altTrack.x, e.clientY - altTrack.y) < 10) return;
        var sx = altTrack.x;
        var sy = altTrack.y;
        altTrack = null;
        armSnip({ skipHold: true });
        snipStart = { x: sx, y: sy, t: Date.now() };
        beginDraw(sx, sy);
        snipPoints.push({ x: e.clientX, y: e.clientY });
        updatePath(false);
      },
      true
    );

    on(
      document,
      "mouseup",
      function () {
        altTrack = null;
      },
      true
    );
  }

  chrome.runtime.onMessage.addListener(onRuntimeMessage);
  function onRuntimeMessage(msg, sender, sendResponse) {
    if (!alive || !msg) return;

    if (msg.type === "CM_PING") {
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === "CM_GET_SELECTION") {
      sendResponse({
        ok: true,
        text: currentSelection().trim(),
        html: currentHtml()
      });
      return true;
    }

    if (msg.type === "CM_ARM_REGION_SNIP") {
      if (!isTopFrame()) {
        sendResponse({ ok: false, reason: "not-top" });
        return true;
      }
      sendResponse(armSnip({ skipHold: false }));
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
