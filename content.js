let currentConfig = {
  blockPopups: false,
  blockOverlays: false,
  blockTabs: false,
  blockIframes: false,
  aggressiveMode: false
};

let observerStarted = false;
let aggressiveInterval = null;
let lastUserActionAt = 0;

const CLOSE_BUTTON_SELECTORS = [
  'button[aria-label*="close" i]',
  'button[aria-label*="dismiss" i]',
  'button[aria-label*="skip" i]',
  'button[aria-label*="zavřít" i]',
  '[role="button"][aria-label*="close" i]',
  '[role="button"][aria-label*="dismiss" i]',
  '[role="button"][aria-label*="skip" i]',
  '[title*="close" i]',
  '[title*="dismiss" i]',
  '[title*="zavřít" i]',
  '.close',
  '.close-btn',
  '.close-button',
  '.btn-close',
  '.modal-close',
  '.popup-close',
  '.overlay-close',
  '.lightbox-close',
  '.interstitial-close',
  '.mfp-close',
  '.fancybox-close',
  '.fancybox-close-small'
];

const OVERLAY_SELECTORS = [
  '[aria-modal="true"]',
  '[role="dialog"]',
  '[class*="popup" i]',
  '[id*="popup" i]',
  '[class*="modal" i]',
  '[id*="modal" i]',
  '[class*="overlay" i]',
  '[id*="overlay" i]',
  '[class*="lightbox" i]',
  '[id*="lightbox" i]',
  '[class*="backdrop" i]',
  '[id*="backdrop" i]',
  '[class*="interstitial" i]',
  '[id*="interstitial" i]',
  '[class*="newsletter" i]',
  '[id*="newsletter" i]',
  '[class*="cookie" i]',
  '[id*="cookie" i]',
  '[class*="consent" i]',
  '[id*="consent" i]'
];

let pageStats = {
  popupsKilled: 0,
  adsRemoved: 0,
  tabsBlocked: 0
};

function getConfigKey() {
  return `config:${location.hostname}`;
}

function getStatsKey() {
  return `stats:${location.hostname}`;
}

function getTotalStatsKey() {
  return "stats:total";
}

function getDefaultConfig() {
  return {
    blockPopups: false,
    blockOverlays: false,
    blockTabs: false,
    blockIframes: false,
    aggressiveMode: false
  };
}

async function loadConfig() {
  try {
    const key = getConfigKey();
    const data = await chrome.storage.local.get(key);
    currentConfig = { ...getDefaultConfig(), ...(data[key] || {}) };
  } catch (error) {
    console.log("Kuro Ads Killer loadConfig error:", error);
  }
}

async function loadStats() {
  try {
    const key = getStatsKey();
    const data = await chrome.storage.local.get(key);

    pageStats = {
      popupsKilled: data[key]?.popupsKilled || 0,
      adsRemoved: data[key]?.adsRemoved || 0,
      tabsBlocked: data[key]?.tabsBlocked || 0
    };
  } catch (error) {
    console.log("Kuro Ads Killer loadStats error:", error);
  }
}

let saveStatsTimer = null;

async function syncTotalStats(changes = {}) {
  try {
    const totalKey = getTotalStatsKey();
    const data = await chrome.storage.local.get(totalKey);

    const totalStats = {
      popupsKilled: data[totalKey]?.popupsKilled || 0,
      adsRemoved: data[totalKey]?.adsRemoved || 0,
      tabsBlocked: data[totalKey]?.tabsBlocked || 0
    };

    totalStats.popupsKilled += changes.popupsKilled || 0;
    totalStats.adsRemoved += changes.adsRemoved || 0;
    totalStats.tabsBlocked += changes.tabsBlocked || 0;

    await chrome.storage.local.set({
      [totalKey]: totalStats
    });
  } catch (error) {
    console.log("Kuro Ads Killer syncTotalStats error:", error);
  }
}

function scheduleStatsSave() {
  if (saveStatsTimer) clearTimeout(saveStatsTimer);

  saveStatsTimer = setTimeout(async () => {
    try {
      await chrome.storage.local.set({
        [getStatsKey()]: pageStats
      });
    } catch (error) {
      console.log("Kuro Ads Killer saveStats error:", error);
    }
  }, 150);
}

function addPopupKill(count = 1) {
  pageStats.popupsKilled += count;
  scheduleStatsSave();
  syncTotalStats({ popupsKilled: count });
}

function addAdsRemoved(count = 1) {
  pageStats.adsRemoved += count;
  scheduleStatsSave();
  syncTotalStats({ adsRemoved: count });
}

function isAnythingEnabled() {
  return (
    currentConfig.blockPopups ||
    currentConfig.blockOverlays ||
    currentConfig.blockIframes ||
    currentConfig.aggressiveMode
  );
}

function isVisible(el) {
  if (!el || !(el instanceof Element)) return false;

  const style = window.getComputedStyle(el);
  const rect = el.getBoundingClientRect();

  return (
    style.display !== "none" &&
    style.visibility !== "hidden" &&
    style.opacity !== "0" &&
    rect.width > 0 &&
    rect.height > 0
  );
}

function isSafeToRemove(el) {
  if (!el || !(el instanceof Element)) return false;

  const tag = el.tagName.toLowerCase();

  if (["video", "img", "svg", "canvas", "iframe"].includes(tag)) return false;
  if (el.closest("video")) return false;
  if (el.matches("video, iframe")) return false;
  if (el.querySelector("video")) return false;

  return true;
}

function isLikelyOverlay(el) {
  if (!el || !(el instanceof Element)) return false;

  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);

  const fixedLike = style.position === "fixed" || style.position === "sticky";
  const highZ = (() => {
    const z = parseInt(style.zIndex, 10);
    return Number.isFinite(z) && z >= 100;
  })();

  const largeEnough =
    rect.width >= window.innerWidth * 0.35 ||
    rect.height >= window.innerHeight * 0.2;

  const almostFullscreen =
    rect.width >= window.innerWidth * 0.8 &&
    rect.height >= window.innerHeight * 0.35;

  return (fixedLike && largeEnough && highZ) || almostFullscreen;
}

function safeClick(el) {
  try {
    el.click();
    return true;
  } catch {
    return false;
  }
}

function tryPressEscape() {
  try {
    const event = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      keyCode: 27,
      which: 27,
      bubbles: true
    });

    document.dispatchEvent(event);
  } catch (error) {
    console.log("Kuro Ads Killer Escape dispatch error:", error);
  }
}

function unlockScroll() {
  document.documentElement.style.overflow = "";
  document.body.style.overflow = "";
  document.documentElement.style.position = "";
  document.body.style.position = "";
  document.documentElement.style.touchAction = "";
  document.body.style.touchAction = "";
}

function tryClickCloseButtons(root = document) {
  if (!currentConfig.blockPopups) return false;

  const selector = CLOSE_BUTTON_SELECTORS.join(",");
  const candidates = root.querySelectorAll(selector);

  let clickedCount = 0;

  for (const el of candidates) {
    if (!isVisible(el)) continue;
    if (!safeClick(el)) continue;
    clickedCount++;
  }

  if (clickedCount > 0) {
    addPopupKill(clickedCount);
  }

  return clickedCount > 0;
}

function removeOverlayLikeElements(root = document) {
  if (!currentConfig.blockOverlays) return false;

  const selector = OVERLAY_SELECTORS.join(",");
  const candidates = root.querySelectorAll(selector);

  let removedCount = 0;

  for (const el of candidates) {
    if (!isVisible(el)) continue;
    if (!isSafeToRemove(el)) continue;
    if (!isLikelyOverlay(el)) continue;

    el.remove();
    removedCount++;
  }

  if (removedCount > 0) {
    addPopupKill(removedCount);
  }

  return removedCount > 0;
}

function removeAdIframes(root = document) {
  if (!currentConfig.blockIframes) return false;

  const iframes = root.querySelectorAll("iframe");
  let removedCount = 0;

  for (const iframe of iframes) {
    if (!isVisible(iframe)) continue;

    const rect = iframe.getBoundingClientRect();
    const src = (iframe.src || "").toLowerCase();
    const title = (iframe.title || "").toLowerCase();

    const suspiciousSource =
      src.includes("doubleclick") ||
      src.includes("adservice") ||
      src.includes("googlesyndication") ||
      src.includes("adnxs") ||
      src.includes("taboola") ||
      src.includes("outbrain");

    const suspiciousTitle =
      title.includes("ad") ||
      title.includes("advert");

    const smallOrBannerLike =
      (rect.width >= 200 && rect.height >= 60 && rect.height <= 400 && rect.width <= 1200);

    if (suspiciousSource || suspiciousTitle) {
      iframe.remove();
      removedCount++;
      continue;
    }

    if (currentConfig.aggressiveMode && smallOrBannerLike && rect.height < window.innerHeight * 0.5) {
      iframe.remove();
      removedCount++;
    }
  }

  if (removedCount > 0) {
    addAdsRemoved(removedCount);
  }

  return removedCount > 0;
}

function hideKnownBackdropOnly() {
  if (!currentConfig.aggressiveMode || !currentConfig.blockOverlays) return false;

  const selectors = [
    '.modal-backdrop',
    '.popup-backdrop',
    '.overlay-backdrop',
    '.backdrop',
    '[class*="backdrop" i]',
    '[id*="backdrop" i]'
  ];

  let changed = false;

  for (const selector of selectors) {
    const nodes = document.querySelectorAll(selector);

    for (const node of nodes) {
      if (!(node instanceof Element)) continue;
      if (!isVisible(node)) continue;
      if (!isLikelyOverlay(node)) continue;

      node.style.setProperty("display", "none", "important");
      node.style.setProperty("visibility", "hidden", "important");
      node.style.setProperty("pointer-events", "none", "important");
      changed = true;
    }
  }

  return changed;
}

function scanAndKill() {
  if (!isAnythingEnabled()) return;

  const didClick = tryClickCloseButtons();
  const removedOverlay = removeOverlayLikeElements();
  const removedIframes = removeAdIframes();
  const hiddenBackdrop = hideKnownBackdropOnly();

  if (didClick || removedOverlay || removedIframes || hiddenBackdrop) {
    unlockScroll();
    tryPressEscape();
  }
}

function startObserver() {
  if (observerStarted) return;
  observerStarted = true;

  const observer = new MutationObserver(() => {
    if (!isAnythingEnabled()) return;
    scanAndKill();
  });

  observer.observe(document.documentElement || document.body, {
    childList: true,
    subtree: true,
    attributes: true
  });
}

function startAggressiveWindow() {
  if (!currentConfig.aggressiveMode || !isAnythingEnabled()) return;

  lastUserActionAt = Date.now();

  if (aggressiveInterval) {
    clearInterval(aggressiveInterval);
  }

  aggressiveInterval = setInterval(() => {
    const age = Date.now() - lastUserActionAt;

    if (!currentConfig.aggressiveMode || !isAnythingEnabled() || age > 2500) {
      clearInterval(aggressiveInterval);
      aggressiveInterval = null;
      return;
    }

    scanAndKill();
  }, 300);
}

async function loadInitialState() {
  await loadConfig();
  await loadStats();

  startObserver();

  if (isAnythingEnabled()) {
    scanAndKill();
    startAggressiveWindow();
  }
}

document.addEventListener(
  "click",
  (event) => {
    if (!isAnythingEnabled()) return;

    const target = event.target;
    if (target instanceof Element && (target.closest("video") || target.matches("video"))) {
      return;
    }

    lastUserActionAt = Date.now();

    setTimeout(scanAndKill, 80);
    setTimeout(scanAndKill, 250);
    setTimeout(scanAndKill, 600);

    startAggressiveWindow();
  },
  true
);

document.addEventListener(
  "pointerdown",
  (event) => {
    if (!isAnythingEnabled()) return;

    const target = event.target;
    if (target instanceof Element && (target.closest("video") || target.matches("video"))) {
      return;
    }

    lastUserActionAt = Date.now();
    startAggressiveWindow();
  },
  true
);

document.addEventListener(
  "keydown",
  () => {
    if (!isAnythingEnabled()) return;
    lastUserActionAt = Date.now();
    startAggressiveWindow();
  },
  true
);

chrome.runtime.onMessage.addListener((message) => {
  if (!message) return;

  if (message.type === "KURO_CONFIG_UPDATED") {
    currentConfig = { ...getDefaultConfig(), ...(message.config || {}) };

    if (isAnythingEnabled()) {
      scanAndKill();
      startAggressiveWindow();
    } else if (aggressiveInterval) {
      clearInterval(aggressiveInterval);
      aggressiveInterval = null;
    }
  }
});

loadInitialState();
