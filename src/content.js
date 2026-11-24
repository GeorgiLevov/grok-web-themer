/**
 * Enables the wet-glass theme on grok.com and applies CSS variable defaults from storage.
 * Theme is off until data-wg-enabled="true" is set on the document element.
 */
(function () {
  const ROOT = document.documentElement;

  const DEFAULTS = {
    wgEnabled: true,
    wgDensity: 1,
    wgBlur: 16,
    wgDarkness: 0.72,
  };

  function applyVars(vars) {
    const enabled = vars.wgEnabled !== false;
    ROOT.setAttribute("data-wg-enabled", enabled ? "true" : "false");
    ROOT.style.setProperty("--wg-enabled", enabled ? "1" : "0");
    ROOT.style.setProperty("--wg-density", String(vars.wgDensity ?? DEFAULTS.wgDensity));
    ROOT.style.setProperty("--wg-blur", `${vars.wgBlur ?? DEFAULTS.wgBlur}px`);
    ROOT.style.setProperty(
      "--wg-darkness",
      String(vars.wgDarkness ?? DEFAULTS.wgDarkness)
    );
  }

  function mapStorage(items) {
    return {
      wgEnabled: items.wgEnabled !== undefined ? items.wgEnabled : DEFAULTS.wgEnabled,
      wgDensity: items.wgDensity !== undefined ? items.wgDensity : DEFAULTS.wgDensity,
      wgBlur: items.wgBlur !== undefined ? items.wgBlur : DEFAULTS.wgBlur,
      wgDarkness:
        items.wgDarkness !== undefined ? items.wgDarkness : DEFAULTS.wgDarkness,
    };
  }

  if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
    chrome.storage.sync.get(
      ["wgEnabled", "wgDensity", "wgBlur", "wgDarkness"],
      (items) => {
        applyVars(mapStorage(items));
      }
    );
  } else {
    applyVars(DEFAULTS);
  }
})();