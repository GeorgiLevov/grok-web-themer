/**
 * Runs at document_start to avoid a flash of the native grok.com theme.
 * Applies optimistic defaults; storage values are applied later in content.js.
 */
(function () {
  const ROOT = document.documentElement;
  const DEFAULT_DARKNESS = 0.72;

  if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.getURL) {
    ROOT.style.setProperty(
      "--wg-texture",
      `url("${chrome.runtime.getURL("assets/wet-glass-texture.svg")}")`
    );
  }

  ROOT.setAttribute("data-wg-enabled", "true");
  ROOT.style.setProperty("--wg-enabled", "1");
  ROOT.style.setProperty("--wg-density", "1");
  ROOT.style.setProperty("--wg-blur", "16px");
  ROOT.style.setProperty("--wg-darkness", String(DEFAULT_DARKNESS));
  ROOT.style.setProperty("--wg-panel-alpha", "0.65");
})();