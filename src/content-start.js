/**
 * Runs at document_start to avoid a flash of the native grok.com theme.
 * Reads wgEnabled cache first; applies optimistic defaults when enabled.
 */
(function () {
  const { DEFAULTS, readEnabledCache } = wgSettings;
  const ext = wgExt;
  const ROOT = document.documentElement;

  const cached = readEnabledCache();
  if (cached === "false") {
    ROOT.setAttribute("data-wg-enabled", "false");
    return;
  }

  if (ext && ext.runtime && ext.runtime.getURL) {
    ROOT.style.setProperty(
      "--wg-texture",
      `url("${ext.runtime.getURL("assets/rainy-glass.webp")}")`
    );
  }

  ROOT.setAttribute("data-wg-enabled", "true");
  ROOT.setAttribute("data-wg-forced-dark", "true");
  ROOT.classList.add("dark");
  ROOT.classList.remove("light");
  ROOT.style.setProperty("--wg-enabled", "1");
  ROOT.style.setProperty("--wg-blur", `${DEFAULTS.wgBlur}px`);
  ROOT.style.setProperty("--wg-blur-num", String(DEFAULTS.wgBlur));
  ROOT.style.setProperty("--wg-darkness", String(DEFAULTS.wgDarkness));
  ROOT.style.setProperty("--wg-rain-overlay", "0.25");
  ROOT.style.setProperty("--wg-panel-alpha", "0.65");
  ROOT.style.setProperty("color-scheme", "dark");
  ROOT.style.setProperty("background-color", "#12141a");
})();