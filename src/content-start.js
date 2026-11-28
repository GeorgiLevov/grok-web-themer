/**
 * Runs at document_start to avoid a flash of the native grok.com theme.
 * Reads the on/off cache and the last Blur and Darkness.
 * A missing or bad cache uses the defaults. Theme off still wins.
 * A stored custom image paints the shell colour here, not the rain.
 * Storage confirms the image later. A stale flag is cleared on that check.
 */
(function () {
  const {
    readEnabledCache,
    readVarsCache,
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

  const vars = readVarsCache();
  if (vars.hasCustom === true) {
    ROOT.setAttribute("data-wg-hold", "image");
  } else if (ext && ext.runtime && ext.runtime.getURL) {
    ROOT.style.setProperty(
      "--wg-texture",
      `url("${ext.runtime.getURL("assets/rain-texture.webp")}")`
    );
  }

  ROOT.setAttribute("data-wg-enabled", "true");
  ROOT.style.setProperty("--wg-enabled", "1");
  ROOT.style.setProperty("--wg-blur", `${vars.wgBlur}px`);
  ROOT.style.setProperty("--wg-blur-num", String(vars.wgBlur));
  ROOT.style.setProperty("--wg-darkness", String(vars.wgDarkness));
  ROOT.style.setProperty("--wg-rain-overlay", String(rainOverlayAlpha(vars.wgDarkness)));
  ROOT.style.setProperty("--wg-alpha-scale", String(alphaScale(vars.wgDarkness)));
  ROOT.style.setProperty("--wg-glass-fill", String(glassFill()));
  ROOT.style.setProperty("--wg-panel-alpha", "0.65");
  const shell = shellBackgroundRgb();
  ROOT.style.setProperty("background-color", `rgb(${shell.r}, ${shell.g}, ${shell.b})`);
})();