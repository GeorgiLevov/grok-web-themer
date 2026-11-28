/**
 * Surface guard: stable shell tagging, bounded opaque scans, route/resize triggers.
 */
(function () {
  const ROOT = document.documentElement;
  const GLASS_ORIGIN_STABLE = "stable";
  const GLASS_ORIGIN_OPAQUE = "opaque";

  const VIEWPORT_AREA_RATIO = 0.5;
  const PANEL_AREA_RATIO = 0.14;
  const MIN_AREA_RATIO = 0.08;
  const FULL_SCAN_MAX_DEPTH = 8;
  const RESIZE_DEBOUNCE_MS = 300;
  const PATH_POLL_MS = 800;
  const IDLE_TIMEOUT_MS = 500;
  const HYDRATION_RESCAN_MS = [1000, 3000, 6000];

  const STABLE_SHELL_SELECTORS = [
    '[class*="pane-card"]',
    '[class*="bg-surface-base"]',
    '[role="main"]',
    '[class*="sidebar-wrapper"]',
    '[class*="h-dvh"]',
    '[class*="h-svh"]',
    "body > div",
  ];

  const SKIP_TAGS = new Set([
    "SVG",
    "IMG",
    "VIDEO",
    "CANVAS",
    "IFRAME",
    "PICTURE",
    "INPUT",
    "TEXTAREA",
    "SELECT",
    "BUTTON",
  ]);

  const OVERLAY_MATCH =
    '[role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"], [data-radix-popper-content-wrapper]';
  const OVERLAY_OPEN_MATCH =
    '[data-state="open"][role="dialog"], [data-state="open"][role="menu"], [data-state="open"][role="listbox"], [data-state="open"][role="tooltip"]';

  let surfaceObserver = null;
  let themeActive = false;
  let opaqueFullScanCount = 0;
  let fullScanScheduled = false;
  let idleHandle = null;
  let resizeTimer = null;
  let pathPollId = null;
  let lastPathname = "";
  let routeHooksInstalled = false;
  let historyRestore = null;
  let popstateHandler = null;
  let hydrationTimers = [];
  let loadHandler = null;
  let skipHydrationRescans = false;

  function domReady() {
    return (
      typeof document !== "undefined" &&
      typeof document.querySelectorAll === "function" &&
      typeof window !== "undefined" &&
      typeof window.innerWidth === "number" &&
      typeof MutationObserver === "function"
    );
  }

  function isOpaqueBackground(color) {
    if (!color || color === "transparent" || color === "rgba(0, 0, 0, 0)") {
      return false;
    }
    if (/^(lab|oklab|oklch|lch)\(/i.test(color)) {
      return true;
    }
    const match = color.match(/rgba?\(([^)]+)\)/);
    if (!match) {
      return true;
    }
    const parts = match[1].split(",").map((part) => part.trim());
    if (parts.length === 4) {
      const alpha = parseFloat(parts[3]);
      return !Number.isNaN(alpha) && alpha > 0.12;
    }
    return true;
  }

  function isOverlaySubtree(el) {
    if (!el || el.nodeType !== 1) {
      return false;
    }
    const tag = el.tagName;
    if (tag === "PRE" || tag === "CODE") {
      return true;
    }
    if (typeof el.closest === "function") {
      if (el.closest("pre, code")) {
        return true;
      }
      if (el.closest(OVERLAY_MATCH)) {
        return true;
      }
      if (el.closest(OVERLAY_OPEN_MATCH)) {
        return true;
      }
    }
    if (typeof el.matches === "function") {
      if (el.matches(`${OVERLAY_MATCH}, ${OVERLAY_OPEN_MATCH}, pre, code`)) {
        return true;
      }
    }
    return false;
  }

  function shouldSkipElement(el) {
    if (!el || el === ROOT || el === document.body) {
      return true;
    }
    if (SKIP_TAGS.has(el.tagName)) {
      return true;
    }
    if (isOverlaySubtree(el)) {
      return true;
    }
    if (el.hasAttribute("data-wg-glass-skip")) {
      return true;
    }
    return false;
  }

  function isInsideMainContent(el) {
    if (!el || typeof el.closest !== "function") {
      return false;
    }
    const main = el.closest('[role="main"]');
    if (!main) {
      return false;
    }
    if (el === main) {
      return false;
    }
    if (el.matches?.('[class*="pane-card"]')) {
      return false;
    }
  const rect = el.getBoundingClientRect?.();
  if (rect && typeof window !== "undefined") {
    const vp = window.innerWidth * window.innerHeight;
    if (vp > 0 && rect.width * rect.height >= vp * VIEWPORT_AREA_RATIO) {
      return false;
    }
  }
    return true;
  }

  function classifyGlass(el, area, viewportArea) {
    if (el.matches?.('[class*="pane-card"]')) {
      return "panel";
    }
    if (el.getAttribute("role") === "main") {
      return "viewport";
    }
    if (area >= viewportArea * VIEWPORT_AREA_RATIO) {
      return "viewport";
    }
    if (area >= viewportArea * PANEL_AREA_RATIO) {
      return "panel";
    }
    if (el.matches?.('[class*="sidebar"]')) {
      return "shell";
    }
    return "shell";
  }

  function setGlassTag(el, kind, origin) {
    el.setAttribute("data-wg-glass", kind);
    el.setAttribute("data-wg-glass-origin", origin);
  }

  function tagStableShell() {
    if (!domReady()) {
      return;
    }
    for (const selector of STABLE_SHELL_SELECTORS) {
      for (const el of document.querySelectorAll(selector)) {
        if (shouldSkipElement(el)) {
          continue;
        }
        if (selector === "body > div") {
          const rect = el.getBoundingClientRect();
          const area = rect.width * rect.height;
          const viewportArea = window.innerWidth * window.innerHeight;
          if (area < viewportArea * 0.35) {
            continue;
          }
        }
        const kind = el.matches('[class*="pane-card"]') ? "panel" : "viewport";
        setGlassTag(el, kind, GLASS_ORIGIN_STABLE);
      }
    }
  }

  function shouldNotDescend(el) {
    const role = el.getAttribute?.("role");
    if (role === "log") {
      return true;
    }
    if (el.getAttribute("data-wg-glass-origin") === GLASS_ORIGIN_OPAQUE) {
      return true;
    }
    if (isOverlaySubtree(el)) {
      return true;
    }
    return false;
  }

  function tagOpaqueElement(el) {
    if (shouldSkipElement(el)) {
      return;
    }
    const viewportArea = window.innerWidth * window.innerHeight;
    if (viewportArea > 0) {
      const rect = el.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (isInsideMainContent(el) && area < viewportArea * PANEL_AREA_RATIO) {
        return;
      }
    } else if (isInsideMainContent(el)) {
      return;
    }
    if (el.getAttribute("data-wg-glass-origin") === GLASS_ORIGIN_STABLE) {
      return;
    }
    if (viewportArea <= 0) {
      return;
    }
    const rect = el.getBoundingClientRect();
    const area = rect.width * rect.height;
    if (area < viewportArea * MIN_AREA_RATIO) {
      return;
    }
    const bg = getComputedStyle(el).backgroundColor;
    if (!isOpaqueBackground(bg)) {
      return;
    }
    const kind = classifyGlass(el, area, viewportArea);
    setGlassTag(el, kind, GLASS_ORIGIN_OPAQUE);
  }

  function tagOpaqueLayersFull() {
    if (!domReady() || !document.body) {
      return;
    }
    const queue = [];
    for (const child of document.body.children) {
      if (child.nodeType === 1) {
        queue.push({ el: child, depth: 1 });
      }
    }
    while (queue.length > 0) {
      const { el, depth } = queue.shift();
      tagOpaqueElement(el);
      if (depth >= FULL_SCAN_MAX_DEPTH || shouldNotDescend(el)) {
        continue;
      }
      for (const child of el.children) {
        if (child.nodeType === 1) {
          queue.push({ el: child, depth: depth + 1 });
        }
      }
    }
  }

  function maybeScanAddedContainer(el) {
    if (!el || el.nodeType !== 1 || shouldSkipElement(el) || isInsideMainContent(el)) {
      return;
    }
    tagOpaqueElement(el);
  }

  function runFullOpaqueScan() {
    opaqueFullScanCount += 1;
    tagStableShell();
    tagOpaqueLayersFull();
  }

  function cancelScheduledFullScan() {
    fullScanScheduled = false;
    if (idleHandle !== null) {
      if (typeof globalThis.cancelIdleCallback === "function") {
        globalThis.cancelIdleCallback(idleHandle);
      } else {
        globalThis.clearTimeout(idleHandle);
      }
      idleHandle = null;
    }
  }

  function scheduleFullOpaqueScan() {
    if (!themeActive || fullScanScheduled) {
      return;
    }
    fullScanScheduled = true;
    const run = () => {
      idleHandle = null;
      fullScanScheduled = false;
      if (!themeActive || ROOT.getAttribute("data-wg-enabled") !== "true") {
        return;
      }
      runFullOpaqueScan();
    };
    if (typeof globalThis.requestIdleCallback === "function") {
      idleHandle = globalThis.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
    } else {
      idleHandle = globalThis.setTimeout(run, 0);
    }
  }

  function scheduleHydrationFullScan() {
    if (!themeActive) {
      return;
    }
    const run = () => {
      if (!themeActive || ROOT.getAttribute("data-wg-enabled") !== "true") {
        return;
      }
      runFullOpaqueScan();
    };
    if (typeof globalThis.requestIdleCallback === "function") {
      globalThis.requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS });
    } else {
      globalThis.setTimeout(run, 0);
    }
  }

  function cancelHydrationRescans() {
    for (const id of hydrationTimers) {
      globalThis.clearTimeout(id);
    }
    hydrationTimers = [];
    if (loadHandler) {
      window.removeEventListener("load", loadHandler);
      loadHandler = null;
    }
  }

  function scheduleHydrationRescans() {
    if (skipHydrationRescans) {
      return;
    }
    cancelHydrationRescans();
    loadHandler = () => scheduleHydrationFullScan();
    if (document.readyState === "complete") {
      scheduleHydrationFullScan();
    } else {
      window.addEventListener("load", loadHandler);
    }
    for (const ms of HYDRATION_RESCAN_MS) {
      hydrationTimers.push(
        globalThis.setTimeout(() => {
          if (themeActive) {
            scheduleHydrationFullScan();
          }
        }, ms)
      );
    }
  }

  function clearOpaqueGlassTags() {
    if (!domReady()) {
      return;
    }
    for (const el of document.querySelectorAll(
      `[data-wg-glass-origin="${GLASS_ORIGIN_OPAQUE}"]`
    )) {
      el.removeAttribute("data-wg-glass");
      el.removeAttribute("data-wg-glass-origin");
    }
  }

  function clearAllGlassTags() {
    if (!domReady()) {
      return;
    }
    for (const el of document.querySelectorAll("[data-wg-glass]")) {
      el.removeAttribute("data-wg-glass");
      el.removeAttribute("data-wg-glass-origin");
    }
  }

  function findLargeUntaggedOpaque() {
    if (!domReady() || !document.body) {
      return [];
    }
    const viewportArea = window.innerWidth * window.innerHeight;
    const hits = [];
    for (const el of document.querySelectorAll("body *")) {
      if (shouldSkipElement(el) || el.hasAttribute("data-wg-glass")) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      const area = rect.width * rect.height;
      if (area < viewportArea * 0.15) {
        continue;
      }
      const bg = getComputedStyle(el).backgroundColor;
      if (!isOpaqueBackground(bg)) {
        continue;
      }
      hits.push({
        tag: el.tagName,
        role: el.getAttribute("role"),
        class: String(el.className || "").slice(0, 80),
        bg,
        area: Math.round(area),
      });
    }
    return hits;
  }

  function handleRouteChange() {
    if (!themeActive) {
      return;
    }
    lastPathname = location.pathname;
    clearOpaqueGlassTags();
    tagStableShell();
    scheduleFullOpaqueScan();
  }

  function onResizeDebounced() {
    if (resizeTimer !== null) {
      globalThis.clearTimeout(resizeTimer);
    }
    resizeTimer = globalThis.setTimeout(() => {
      resizeTimer = null;
      scheduleFullOpaqueScan();
    }, RESIZE_DEBOUNCE_MS);
  }

  function installRouteHooks() {
    if (routeHooksInstalled || !domReady()) {
      return;
    }
    routeHooksInstalled = true;
    lastPathname = location.pathname;

    popstateHandler = () => handleRouteChange();

    const push = history.pushState;
    const replace = history.replaceState;
    history.pushState = function wgGuardPushState(...args) {
      const result = push.apply(this, args);
      handleRouteChange();
      return result;
    };
    history.replaceState = function wgGuardReplaceState(...args) {
      const result = replace.apply(this, args);
      handleRouteChange();
      return result;
    };
    historyRestore = { push, replace };
    window.addEventListener("popstate", popstateHandler);
    pathPollId = globalThis.setInterval(() => {
      if (location.pathname !== lastPathname) {
        handleRouteChange();
      }
    }, PATH_POLL_MS);
    window.addEventListener("resize", onResizeDebounced);
  }

  function uninstallRouteHooks() {
    if (!routeHooksInstalled) {
      return;
    }
    if (historyRestore) {
      history.pushState = historyRestore.push;
      history.replaceState = historyRestore.replace;
      historyRestore = null;
    }
    if (popstateHandler) {
      window.removeEventListener("popstate", popstateHandler);
      popstateHandler = null;
    }
    window.removeEventListener("resize", onResizeDebounced);
    if (pathPollId !== null) {
      globalThis.clearInterval(pathPollId);
      pathPollId = null;
    }
    routeHooksInstalled = false;
    if (resizeTimer !== null) {
      globalThis.clearTimeout(resizeTimer);
      resizeTimer = null;
    }
  }

  let tagShellQueued = false;

  function queueTagStableShell() {
    if (tagShellQueued) {
      return;
    }
    tagShellQueued = true;
    const run = () => {
      tagShellQueued = false;
      if (!themeActive || ROOT.getAttribute("data-wg-enabled") !== "true") {
        return;
      }
      tagStableShell();
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(run);
      return;
    }
    if (typeof queueMicrotask === "function") {
      queueMicrotask(run);
      return;
    }
    globalThis.setTimeout(run, 0);
  }

  function handleMutations(records) {
    if (!themeActive || ROOT.getAttribute("data-wg-enabled") !== "true") {
      return;
    }
    let shouldTag = false;
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1) {
          continue;
        }
        shouldTag = true;
        maybeScanAddedContainer(node);
        for (const child of node.children) {
          if (child.nodeType === 1) {
            maybeScanAddedContainer(child);
          }
        }
      }
      if (record.type === "attributes") {
        shouldTag = true;
      }
    }
    if (shouldTag) {
      queueTagStableShell();
    }
  }

  function start(options = {}) {
    if (!domReady()) {
      return;
    }
    skipHydrationRescans = options.skipHydrationRescans === true;
    themeActive = true;
    tagStableShell();
    scheduleFullOpaqueScan();
    scheduleHydrationRescans();
    installRouteHooks();
    if (!surfaceObserver) {
      surfaceObserver = new MutationObserver(handleMutations);
      surfaceObserver.observe(document.body, {
        childList: true,
        subtree: true,
      });
    }
  }

  function stop() {
    themeActive = false;
    skipHydrationRescans = false;
    if (surfaceObserver) {
      surfaceObserver.disconnect();
      surfaceObserver = null;
    }
    cancelScheduledFullScan();
    cancelHydrationRescans();
    uninstallRouteHooks();
    clearAllGlassTags();
  }

  function resetCounters() {
    opaqueFullScanCount = 0;
  }

  function getHydrationRescansPending() {
    return hydrationTimers.length + (loadHandler ? 1 : 0);
  }

  globalThis.wgSurfaceGuard = {
    start,
    stop,
    tagStableShell,
    tagOpaqueLayersFull,
    runFullOpaqueScan,
    scheduleFullOpaqueScan,
    scheduleHydrationFullScan,
    scheduleHydrationRescans,
    cancelHydrationRescans,
    handleMutations,
    handleRouteChange,
    clearOpaqueGlassTags,
    isOverlaySubtree,
    isOpaqueBackground,
    findLargeUntaggedOpaque,
    resetCounters,
    getOpaqueFullScanCount: () => opaqueFullScanCount,
    getHydrationRescansPending,
    GLASS_ORIGIN_STABLE,
    GLASS_ORIGIN_OPAQUE,
    HYDRATION_RESCAN_MS,
  };
})();