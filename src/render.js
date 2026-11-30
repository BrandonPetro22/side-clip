/* Side Clip - turns a saved clip into something you can print or save as PDF.
   Everything happens locally. Nothing is uploaded.
   The clip's HTML is scrubbed down to a safe allow-list before it is shown. */

(function () {
  "use strict";

  var payload = null;
  var contentEl, imgsEl, srcEl, srcWrap;

  /* ---------- sanitiser ---------- */

  var ALLOWED_TAGS = {
    A: 1, ABBR: 1, ADDRESS: 1, ARTICLE: 1, ASIDE: 1, B: 1, BLOCKQUOTE: 1, BR: 1,
    CAPTION: 1, CITE: 1, CODE: 1, COL: 1, COLGROUP: 1, DD: 1, DEL: 1, DFN: 1,
    DIV: 1, DL: 1, DT: 1, EM: 1, FIGCAPTION: 1, FIGURE: 1, FOOTER: 1, H1: 1,
    H2: 1, H3: 1, H4: 1, H5: 1, H6: 1, HEADER: 1, HR: 1, I: 1, IMG: 1, INS: 1,
    KBD: 1, LI: 1, MAIN: 1, MARK: 1, NAV: 1, OL: 1, P: 1, PRE: 1, Q: 1, S: 1,
    SAMP: 1, SECTION: 1, SMALL: 1, SPAN: 1, STRONG: 1, SUB: 1, SUP: 1, TABLE: 1,
    TBODY: 1, TD: 1, TFOOT: 1, TH: 1, THEAD: 1, TIME: 1, TR: 1, U: 1, UL: 1,
    VAR: 1, WBR: 1
  };

  var ALLOWED_ATTRS = {
    href: 1, src: 1, alt: 1, title: 1, colspan: 1, rowspan: 1, width: 1,
    height: 1, start: 1, type: 1, datetime: 1, cite: 1
  };

  function safeUrl(value, allowData) {
    var v = String(value || "").trim();
    if (/^https?:\/\//i.test(v)) return v;
    if (/^mailto:/i.test(v)) return v;
    if (allowData && /^data:image\/(png|jpe?g|gif|webp|bmp);base64,/i.test(v)) return v;
    return "";
  }

  function clean(dirtyHtml, keepRemoteImages) {
    // DOMParser builds an inert document - nothing in here runs.
    var doc = new DOMParser().parseFromString(
      "<div id='cbroot'>" + dirtyHtml + "</div>",
      "text/html"
    );
    var root = doc.getElementById("cbroot");
    if (!root) return document.createElement("div");

    walk(root, keepRemoteImages);

    var out = document.createElement("div");
    var kids = root.childNodes;
    for (var i = 0; i < kids.length; i++) {
      out.appendChild(document.importNode(kids[i], true));
    }
    return out;
  }

  function walk(node, keepRemoteImages) {
    var children = [];
    for (var i = 0; i < node.childNodes.length; i++) children.push(node.childNodes[i]);

    for (var c = 0; c < children.length; c++) {
      var el = children[c];

      if (el.nodeType === 3) continue;          // text is always fine
      if (el.nodeType === 8) {                  // comments go
        el.parentNode.removeChild(el);
        continue;
      }
      if (el.nodeType !== 1) {
        el.parentNode.removeChild(el);
        continue;
      }

      var tag = el.tagName.toUpperCase();

      // Anything not on the list is dropped completely, contents and all.
      if (tag === "SCRIPT" || tag === "STYLE" || tag === "TITLE" ||
          tag === "IFRAME" ||
          tag === "OBJECT" || tag === "EMBED" || tag === "LINK" ||
          tag === "META" || tag === "FORM" || tag === "INPUT" ||
          tag === "BUTTON" || tag === "SELECT" || tag === "TEXTAREA" ||
          tag === "SVG" || tag === "MATH" || tag === "CANVAS" ||
          tag === "AUDIO" || tag === "VIDEO" || tag === "SOURCE" ||
          tag === "BASE" || tag === "TEMPLATE" || tag === "NOSCRIPT") {
        el.parentNode.removeChild(el);
        continue;
      }

      if (!ALLOWED_TAGS[tag]) {
        // Unknown but harmless wrapper: keep the words, drop the tag.
        while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
        el.parentNode.removeChild(el);
        continue;
      }

      // Strip every attribute except the safe ones.
      var attrs = [];
      for (var a = 0; a < el.attributes.length; a++) attrs.push(el.attributes[a].name);
      for (var b = 0; b < attrs.length; b++) {
        var name = attrs[b].toLowerCase();
        if (!ALLOWED_ATTRS[name]) {
          el.removeAttribute(attrs[b]);
          continue;
        }
        if (name === "href") {
          var h = safeUrl(el.getAttribute("href"), false);
          if (h) el.setAttribute("href", h);
          else el.removeAttribute("href");
        }
        if (name === "src") {
          var s = safeUrl(el.getAttribute("src"), true);
          var isData = /^data:/i.test(s);
          if (!s || (!keepRemoteImages && !isData)) {
            // Swap the picture for a quiet placeholder so nothing is fetched.
            var ph = document.createElement("span");
            ph.className = "cb-noimg";
            ph.textContent = "picture skipped" +
              (el.getAttribute("alt") ? " — " + el.getAttribute("alt") : "");
            el.parentNode.replaceChild(ph, el);
            continue;
          } else {
            el.setAttribute("src", s);
          }
        }
      }

      if (tag === "A") {
        el.setAttribute("rel", "noopener noreferrer");
        el.setAttribute("target", "_blank");
      }

      walk(el, keepRemoteImages);
    }
  }

  /* ---------- is this clip raw markup typed out as text? ---------- */

  function tagsIn(text) {
    return String(text || "").match(/<\/?[a-z!][a-z0-9-]*(\s[^<>]*)?\/?>/gi) || [];
  }

  function looksLikeHtmlSource(text) {
    var t = String(text || "").trim();
    if (t.length < 6) return false;
    var tags = tagsIn(t);
    if (tags.length < 2) return false;
    // Either it opens with a tag, or enough of the clip is markup to be source.
    if (/^\s*<(!doctype|\/?[a-z])/i.test(t)) return true;
    return tags.join("").length / t.length > 0.12;
  }

  // Copied source is sometimes entity-escaped once (or twice) on the way out of
  // a code viewer. Unescape until real tags appear, then hand back the markup.
  function unescapeToMarkup(text) {
    var out = String(text || "");
    for (var pass = 0; pass < 3; pass++) {
      if (tagsIn(out).length >= 2) return out;
      if (out.indexOf("&lt;") === -1 && out.indexOf("&#") === -1) break;
      var ta = document.createElement("textarea");
      ta.innerHTML = out;
      var next = ta.value;
      if (next === out) break;
      out = next;
    }
    return out;
  }

  /* ---------- plain text fallback ---------- */

  function plainBlock(text) {
    var d = document.createElement("div");
    d.className = "cb-plain";
    d.textContent = text;
    return d;
  }

  /* ---------- draw ---------- */

  function draw() {
    if (!payload) return;
    contentEl.innerHTML = "";

    var keepImages = imgsEl.checked;
    var asSource = srcEl.checked;

    if (asSource) {
      // The clip is markup written out as text. Parse the TEXT, never the
      // captured wrapper markup - a code block's own markup is escaped, which
      // is what made this print the tags instead of the page.
      contentEl.appendChild(clean(unescapeToMarkup(payload.text), keepImages));
    } else if (payload.html) {
      contentEl.appendChild(clean(payload.html, keepImages));
    } else {
      contentEl.appendChild(plainBlock(payload.text || ""));
    }

    if (!contentEl.textContent.trim() && !contentEl.querySelector("img")) {
      contentEl.innerHTML = "";
      contentEl.appendChild(plainBlock(payload.text || ""));
    }

    document.title = titleFor(payload);
  }

  function titleFor(p) {
    var t = String(p.text || "").trim().split("\n")[0];
    t = t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (t.length > 60) t = t.slice(0, 60);
    return t ? "Side Clip — " + t : "Side Clip clip";
  }

  /* ---------- boot ---------- */

  document.addEventListener("DOMContentLoaded", function () {
    contentEl = document.getElementById("content");
    imgsEl = document.getElementById("imgs");
    srcEl = document.getElementById("assrc");
    srcWrap = document.getElementById("srcWrap");

    document.getElementById("print").addEventListener("click", function () {
      window.print();
    });
    document.getElementById("close").addEventListener("click", function () {
      window.close();
    });
    imgsEl.addEventListener("change", draw);
    srcEl.addEventListener("change", draw);

    chrome.storage.local.get("cb_print", function (store) {
      payload = store.cb_print || null;
      if (!payload) {
        contentEl.appendChild(
          plainBlock("Nothing to print. Open a clip from the Side Clip panel and press PDF.")
        );
        return;
      }

      // Decide up front whether this clip is source code, and let the user
      // flip the choice if the guess is wrong.
      var isSource = looksLikeHtmlSource(unescapeToMarkup(payload.text));
      srcEl.checked = isSource;
      if (isSource || payload.html) srcWrap.hidden = false;

      draw();
      // The clip stays in your history; this is just the hand-off copy.
      chrome.storage.local.remove("cb_print");
      // For source code, hold the print box back so the page can be eyeballed
      // first and the toggle flipped if the guess was wrong.
      if (!isSource) {
        setTimeout(function () {
          window.print();
        }, 400);
      }
    });
  });
})();
