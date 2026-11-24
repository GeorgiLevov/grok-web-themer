/**
 * Cross-browser WebExtension namespace (Firefox/Zen use browser; Chromium uses chrome).
 */
(function () {
  globalThis.wgExt = globalThis.browser ?? globalThis.chrome;
})();