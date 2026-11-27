/**
 * Fills popup text from _locales via the wgExt wrapper.
 * data-i18n sets text. data-i18n-title sets title. data-i18n-aria-label sets aria-label.
 */
(function () {
  const ext = globalThis.wgExt;

  function message(key) {
    if (!ext || !ext.i18n || typeof ext.i18n.getMessage !== "function") {
      return "";
    }
    return ext.i18n.getMessage(key);
  }

  for (const el of document.querySelectorAll("[data-i18n]")) {
    el.textContent = message(el.getAttribute("data-i18n"));
  }
  for (const el of document.querySelectorAll("[data-i18n-title]")) {
    el.title = message(el.getAttribute("data-i18n-title"));
  }
  for (const el of document.querySelectorAll("[data-i18n-aria-label]")) {
    el.setAttribute("aria-label", message(el.getAttribute("data-i18n-aria-label")));
  }
})();
