/**
 * Runs at document_start to avoid a flash of the native grok.com theme.
 * Reads wgEnabled cache first; applies optimistic defaults when enabled.
 */
(function () {
  const {
    DEFAULTS,
    readEnabledCache,
    alphaScale,
    glassFill,
    rainOverlayAlpha,
    shellBackgroundRgb,
  } = wgSettings;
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
      `url("${ext.runtime.getURL("assets/rain-texture.webp")}")`
    );
  }

  ROOT.setAttribute("data-wg-enabled", "true");
  ROOT.style.setProperty("--wg-enabled", "1");
  ROOT.style.setProperty("--wg-blur", `${DEFAULTS.wgBlur}px`);
  ROOT.style.setProperty("--wg-blur-num", String(DEFAULTS.wgBlur));
  ROOT.style.setProperty("--wg-darkness", String(DEFAULTS.wgDarkness));
  ROOT.style.setProperty("--wg-rain-overlay", String(rainOverlayAlpha(DEFAULTS.wgDarkness)));
  ROOT.style.setProperty("--wg-alpha-scale", String(alphaScale(DEFAULTS.wgDarkness)));
  ROOT.style.setProperty("--wg-glass-fill", String(glassFill(DEFAULTS.wgBlur)));
  ROOT.style.setProperty("--wg-panel-alpha", "0.65");
  const shell = shellBackgroundRgb(DEFAULTS.wgBlur);
  ROOT.style.setProperty("background-color", `rgb(${shell.r}, ${shell.g}, ${shell.b})`);
})();