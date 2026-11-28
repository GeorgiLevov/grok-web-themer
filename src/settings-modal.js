/**
 * In-page settings dialog on grok.com. Toolbar action opens it via messaging.
 * Panel UI lives in an extension-origin iframe (popup.html) for storage/IDB access.
 */
(function () {
  const ext = globalThis.wgExt || globalThis.browser || globalThis.chrome;
  const DIALOG_ID = "wg-settings-dialog";
  const FRAME_ID = "wg-settings-frame";
  const FRAME_MIN_HEIGHT = 360;
  const FRAME_MAX_HEIGHT_VH = 32;

  function popupUrl() {
    if (!ext || !ext.runtime || typeof ext.runtime.getURL !== "function") {
      return "";
    }
    return ext.runtime.getURL("popup/popup.html?wgModal=1");
  }

  function frameMaxHeightPx() {
    const vh = typeof window !== "undefined" && window.innerHeight ? window.innerHeight : 800;
    return Math.max(FRAME_MIN_HEIGHT, vh - FRAME_MAX_HEIGHT_VH);
  }

  function setFrameHeight(px) {
    const frame = document.getElementById(FRAME_ID);
    if (!frame) {
      return;
    }
    const max = frameMaxHeightPx();
    const reported = Math.round(Number(px) || 0);
    const next = Math.min(max, Math.max(1, reported || FRAME_MIN_HEIGHT));
    frame.style.height = next + "px";
    frame.style.maxHeight = max + "px";
    frame.style.overflow = reported > max ? "auto" : "hidden";
  }

  function ensureDialog() {
    let dialog = document.getElementById(DIALOG_ID);
    if (dialog) {
      return dialog;
    }
    dialog = document.createElement("dialog");
    dialog.id = DIALOG_ID;
    dialog.setAttribute("data-wg-settings-dialog", "");
    const label =
      ext && ext.i18n && typeof ext.i18n.getMessage === "function"
        ? ext.i18n.getMessage("extensionName")
        : "";
    if (label) {
      dialog.setAttribute("aria-label", label);
    }
    Object.assign(dialog.style, {
      border: "0",
      padding: "0",
      margin: "0",
      background: "transparent",
      maxWidth: "min(280px, 92vw)",
      width: "280px",
      overflow: "visible",
      position: "fixed",
      top: "16px",
      right: "16px",
      left: "auto",
      bottom: "auto",
    });

    const frame = document.createElement("iframe");
    frame.id = FRAME_ID;
    if (label) {
      frame.title = label;
    }
    frame.src = popupUrl();
    Object.assign(frame.style, {
      width: "100%",
      height: FRAME_MIN_HEIGHT + "px",
      maxHeight: frameMaxHeightPx() + "px",
      border: "0",
      borderRadius: "14px",
      display: "block",
      background: "transparent",
      overflow: "hidden",
    });
    dialog.appendChild(frame);

    const style = document.createElement("style");
    style.textContent = `
      #${DIALOG_ID} {
        margin: 0 !important;
        position: fixed !important;
        top: 16px !important;
        right: 16px !important;
        left: auto !important;
        bottom: auto !important;
        background: transparent !important;
        border: 0 !important;
        padding: 0 !important;
        max-width: min(280px, 92vw) !important;
        width: 280px !important;
        overflow: visible !important;
        box-shadow: none !important;
        backdrop-filter: none !important;
        -webkit-backdrop-filter: none !important;
      }
      #${DIALOG_ID}::backdrop {
        background: transparent;
        backdrop-filter: none;
        -webkit-backdrop-filter: none;
      }
      @media (prefers-reduced-motion: reduce) {
        #${DIALOG_ID}, #${DIALOG_ID}::backdrop { transition: none !important; }
      }
    `;
    document.documentElement.appendChild(style);
    document.documentElement.appendChild(dialog);

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeModal();
    });
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) {
        closeModal();
      }
    });
    return dialog;
  }

  function openModal() {
    const dialog = ensureDialog();
    const frame = document.getElementById(FRAME_ID);
    if (frame && !frame.src) {
      frame.src = popupUrl();
    }
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      dialog.setAttribute("open", "");
    }
  }

  function closeModal() {
    const dialog = document.getElementById(DIALOG_ID);
    if (!dialog) {
      return;
    }
    if (typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
  }

  function onMessage(msg, _sender, sendResponse) {
    const type = msg && msg.type;
    if (type === "openSettingsModal") {
      openModal();
      sendResponse({ ok: true });
      return false;
    }
    if (type === "closeSettingsModal") {
      closeModal();
      sendResponse({ ok: true });
      return false;
    }
    if (type === "wgSettingsFrameHeight") {
      setFrameHeight(msg.height);
      sendResponse({ ok: true });
      return false;
    }
    if (type === "wgOptimisticPaint" && msg.vars) {
      if (typeof globalThis.wgThemeApplyOptimistic === "function") {
        globalThis.wgThemeApplyOptimistic(msg.vars);
      }
      sendResponse({ ok: true });
      return false;
    }
    return false;
  }

  if (ext && ext.runtime && ext.runtime.onMessage) {
    ext.runtime.onMessage.addListener(onMessage);
  }

  globalThis.wgSettingsModal = { openModal, closeModal, ensureDialog, setFrameHeight };
})();
