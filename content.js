let currentConfig = {
  blockPopups: true,
  blockOverlays: true,
  blockTabs: true,
  blockIframes: true,
  aggressiveMode: true
};

let observerStarted = false;
let aggressiveInterval = null;
let lastUserActionAt = 0;

const CLOSE_BUTTON_SELECTORS = [
  'button[aria-label*="close" i]',
  'button[aria-label*="zavřít" i]',
  '[role="button"][aria-label*="close" i]',
  '[role="button"][aria-label*="zavřít" i]',
  '[title*="close" i]',
  '[title*="zavřít" i]',
  '[class*="close" i]',
  '[id*="close" i]',
  '.close',
  '.close-btn',
  '.close-button',
  '.btn-close',
  '.modal-close',
  '.popup-close',
  '.mfp-close',
  '.fancybox-close',
  '.fancybox-close-small',
  '.fc-close',
  '.newsletter-close',
  '.overlay-close',
  '.lightbox-close',
  '.interstitial-close'
];

const OVERLAY_SELECTORS = [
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
  '[class*="newsletter" i]',
  '[id*="newsletter" i]',
  '[class*="interstitial" i]',
  '[id*="interstitial" i]',
  '[class*="cookie" i]',
  '[id*="cookie" i]',
  '[class*="consent" i]',
  '[id*="consent" i]',
  '[aria-modal="true"]',
  '[role="dialog"]'
];

const AD_KEYWORDS = [
  'ad',
  'ads',
  'advert',
  'advertisement',
  'banner',
  'promo',
  'sponsor',
  'popup',
  'overlay',
  'modal',
  'interstitial',
  'prebid',
  'vast',
  'doubleclick'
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
    blockPopups: true,
    blockOverlays: true,
    blockTabs: true,
    blockIframes: true,
    aggressiveMode: true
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

function isFixedLike(el) {
  const style = window.getComputedStyle(el);
  return style.position === "fixed" || style.position === "sticky";
}

function textLooksAdLike(text) {
  if (!text) return false;
  const lower = text.toLowerCase();
  return AD_KEYWORDS.some(word => lower.includes(word));
}

function elementLooksSuspicious(el) {
  if (!el || !(el instanceof Element)) return false;

  const id = el.id || "";
  const className = typeof el.className === "string" ? el.className : "";
  const ariaLabel = el.getAttribute("aria-label") || "";
  const title = el.getAttribute("title") || "";
  const testText = `${id} ${className} ${ariaLabel} ${title}`.toLowerCase();

  return AD_KEYWORDS.some(word => testText.includes(word));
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

    const rect = el.getBoundingClientRect();
    const fixedLike = isFixedLike(el);
    const largeEnough =
      rect.width > window.innerWidth * 0.25 ||
      rect.height > window.innerHeight * 0.2;

    const veryLarge =
      rect.width > window.innerWidth * 0.55 ||
      rect.height > window.innerHeight * 0.35;

    const suspicious = elementLooksSuspicious(el);

    if ((fixedLike && largeEnough) || veryLarge || suspicious) {
      el.remove();
      removedCount++;
    }
  }

  if (removedCount > 0) {
    addPopupKill(removedCount);
  }

  return removedCount > 0;
}

function removeGenericFullscreenLayers(root = document) {
  if (!currentConfig.blockOverlays || !currentConfig.aggressiveMode) return false;

  const all = root.querySelectorAll("div, section, aside");

  let removedCount = 0;

  for (const el of all) {
    if (!isVisible(el)) continue;

    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);

    const coversBigScreenPart =
      rect.width > window.innerWidth * 0.7 &&
      rect.height > window.innerHeight * 0.25;

    const coversAlmostWholeScreen =
      rect.width > window.innerWidth * 0.9 &&
      rect.height > window.innerHeight * 0.45;

    const z = parseInt(style.zIndex, 10);
    const highZ =
      z >= 999 ||
      style.zIndex === "2147483647" ||
      style.zIndex === "999999";

    const fixedLike = style.position === "fixed" || style.position === "sticky";
    const suspicious = elementLooksSuspicious(el) || textLooksAdLike(el.innerText || "");

    if ((fixedLike && coversBigScreenPart && highZ) || coversAlmostWholeScreen || suspicious) {
      el.remove();
      removedCount++;
    }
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
      src.includes("outbrain") ||
      title.includes("ad");

    const annoyingSize =
      rect.width > 250 ||
      rect.height > 120 ||
      (rect.width > window.innerWidth * 0.3 && rect.height > 80);

    if (suspiciousSource || annoyingSize) {
      iframe.remove();
      removedCount++;
    }
  }

  if (removedCount > 0) {
    addAdsRemoved(removedCount);
  }

  return removedCount > 0;
}

function killKnownVideoAdLayers(root = document) {
  if (!currentConfig.blockIframes || !currentConfig.aggressiveMode) return false;

  const videoAdSelectors = [
    '[class*="ad" i]',
    '[id*="ad" i]',
    '[class*="vast" i]',
    '[id*="vast" i]',
    '[class*="preroll" i]',
    '[id*="preroll" i]',
    '[class*="midroll" i]',
    '[id*="midroll" i]',
    '[class*="player-ad" i]',
    '[id*="player-ad" i]',
    '[class*="video-ad" i]',
    '[id*="video-ad" i]',
    '[class*="ima" i]',
    '[id*="ima" i]'
  ];

  const candidates = root.querySelectorAll(videoAdSelectors.join(","));
  let removedCount = 0;

  for (const el of candidates) {
    if (!isVisible(el)) continue;

    const rect = el.getBoundingClientRect();
    const largeEnough = rect.width > 100 || rect.height > 40;

    if (largeEnough || elementLooksSuspicious(el)) {
      el.remove();
      removedCount++;
    }
  }

  if (removedCount > 0) {
    addAdsRemoved(removedCount);
  }

  return removedCount > 0;
}

function hideByStyleFallback() {
  if (!currentConfig.aggressiveMode) return false;

  const selectors = [];

  if (currentConfig.blockOverlays) {
    selectors.push(...OVERLAY_SELECTORS, ...CLOSE_BUTTON_SELECTORS);
  }

  if (currentConfig.blockIframes) {
    selectors.push(
      'iframe[src*="doubleclick"]',
      'iframe[src*="googlesyndication"]',
      'iframe[src*="adservice"]'
    );
  }

  let changedCount = 0;

  for (const selector of selectors) {
    const nodes = document.querySelectorAll(selector);

    for (const node of nodes) {
      if (!(node instanceof Element)) continue;
      node.style.setProperty("display", "none", "important");
      node.style.setProperty("visibility", "hidden", "important");
      node.style.setProperty("opacity", "0", "important");
      node.style.setProperty("pointer-events", "none", "important");
      changedCount++;
    }
  }

  if (changedCount > 0) {
    addAdsRemoved(changedCount);
  }

  return changedCount > 0;
}

function scanAndKill() {
  if (!isAnythingEnabled()) return;

  const didClick = tryClickCloseButtons();
  const removedOverlay = removeOverlayLikeElements();
  const removedFullscreen = removeGenericFullscreenLayers();
  const removedIframes = removeAdIframes();
  const removedVideoAds = killKnownVideoAdLayers();
  const hiddenFallback = hideByStyleFallback();

  if (didClick || removedOverlay || removedFullscreen || removedIframes || removedVideoAds || hiddenFallback) {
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

    if (!currentConfig.aggressiveMode || !isAnythingEnabled() || age > 5000) {
      clearInterval(aggressiveInterval);
      aggressiveInterval = null;
      return;
    }

    scanAndKill();
  }, 250);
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
  () => {
    if (!isAnythingEnabled()) return;

    lastUserActionAt = Date.now();

    setTimeout(scanAndKill, 30);
    setTimeout(scanAndKill, 120);
    setTimeout(scanAndKill, 350);
    setTimeout(scanAndKill, 800);

    startAggressiveWindow();
  },
  true
);

document.addEventListener(
  "pointerdown",
  () => {
    if (!isAnythingEnabled()) return;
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