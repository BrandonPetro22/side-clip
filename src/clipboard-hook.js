// Side Clip - page-world helper (runs in the page's own JS world).
// Many sites copy with a "Copy" button that calls navigator.clipboard.writeText()
// instead of a normal Ctrl+C. That never fires a copy event, so Side Clip's
// content script can't see it. This wraps writeText()/write() so the copied
// plain text is also announced to Side Clip's content script on this page.
// Nothing leaves the browser; the content script decides whether to save it
// (privacy filter + user-activation check happen there and in the background).
(function () {
  try {
    if (window.__sideClipHooked) return;
    Object.defineProperty(window, "__sideClipHooked", { value: true });
    var cb = navigator.clipboard;
    if (!cb) return;
    var proto = Object.getPrototypeOf(cb);
    var EVT = "__sideclip_clipboard_write";

    function announce(text) {
      try {
        if (typeof text !== "string" || !text) return;
        document.dispatchEvent(new CustomEvent(EVT, { detail: text }));
      } catch (e) {}
    }

    var origWriteText = proto && proto.writeText;
    if (typeof origWriteText === "function") {
      proto.writeText = function (data) {
        var p = origWriteText.apply(this, arguments);
        try {
          p.then(function () { announce(String(data)); }, function () {});
        } catch (e) {}
        return p;
      };
    }

    var origWrite = proto && proto.write;
    if (typeof origWrite === "function") {
      proto.write = function (items) {
        var p = origWrite.apply(this, arguments);
        try {
          var item = items && items[0];
          if (item && item.types && item.types.indexOf("text/plain") !== -1) {
            p.then(function () {
              return item.getType("text/plain").then(function (blob) {
                return blob.text();
              }).then(announce);
            }, function () {}).catch(function () {});
          }
        } catch (e) {}
        return p;
      };
    }
  } catch (e) {}
})();
