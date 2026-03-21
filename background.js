const recentlyCreatedTabs = new Map();

function getConfigKey(hostname) {
  return `config:${hostname}`;
}

function getStatsKey(hostname) {
  return `stats:${hostname}`;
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

function getHostnameFromUrl(rawUrl) {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return null;
  }
}

async function incrementStats(hostname, changes = {}) {
  if (!hostname) return;

  const siteKey = getStatsKey(hostname);
  const totalKey = getTotalStatsKey();

  const data = await chrome.storage.local.get([siteKey, totalKey]);

  const siteStats = {
    popupsKilled: data[siteKey]?.popupsKilled || 0,
    adsRemoved: data[siteKey]?.adsRemoved || 0,
    tabsBlocked: data[siteKey]?.tabsBlocked || 0
  };

  const totalStats = {
    popupsKilled: data[totalKey]?.popupsKilled || 0,
    adsRemoved: data[totalKey]?.adsRemoved || 0,
    tabsBlocked: data[totalKey]?.tabsBlocked || 0
  };

  siteStats.popupsKilled += changes.popupsKilled || 0;
  siteStats.adsRemoved += changes.adsRemoved || 0;
  siteStats.tabsBlocked += changes.tabsBlocked || 0;

  totalStats.popupsKilled += changes.popupsKilled || 0;
  totalStats.adsRemoved += changes.adsRemoved || 0;
  totalStats.tabsBlocked += changes.tabsBlocked || 0;

  await chrome.storage.local.set({
    [siteKey]: siteStats,
    [totalKey]: totalStats
  });
}

async function updateBadgeForTab(tabId, rawUrl) {
  const hostname = getHostnameFromUrl(rawUrl);

  if (!hostname) {
    await chrome.action.setBadgeText({ tabId, text: "" });
    return;
  }

  const key = getConfigKey(hostname);
  const data = await chrome.storage.local.get(key);
  const config = { ...getDefaultConfig(), ...(data[key] || {}) };

  const enabled = Object.values(config).some(Boolean);

  await chrome.action.setBadgeText({
    tabId,
    text: enabled ? "ON" : "OFF"
  });

  await chrome.action.setBadgeBackgroundColor({
    tabId,
    color: enabled ? "#16a34a" : "#dc2626"
  });
}

function looksLikePopupTab(tab) {
  const url = (tab.pendingUrl || tab.url || "").toLowerCase();
  const title = (tab.title || "").toLowerCase();

  if (!url) return true;
  if (url === "about:blank") return true;
  if (url.startsWith("data:")) return true;
  if (url.startsWith("blob:")) return true;
  if (tab.active === false) return true;

  const suspiciousWords = [
    "popup",
    "popunder",
    "redirect",
    "ads",
    "adserver",
    "doubleclick",
    "tracker",
    "click",
    "campaign",
    "promo",
    "preland",
    "landing"
  ];

  const haystack = `${url} ${title}`;
  return suspiciousWords.some(word => haystack.includes(word));
}

async function shouldCloseTab(newTab) {
  if (!newTab.openerTabId) return { close: false, openerHostname: null };

  try {
    const openerTab = await chrome.tabs.get(newTab.openerTabId);
    const openerUrl = openerTab.pendingUrl || openerTab.url || "";
    const openerHostname = getHostnameFromUrl(openerUrl);

    if (!openerHostname) {
      return { close: false, openerHostname: null };
    }

    const storageKey = getConfigKey(openerHostname);
    const data = await chrome.storage.local.get(storageKey);
    const config = { ...getDefaultConfig(), ...(data[storageKey] || {}) };

    if (!config.blockTabs) {
      return { close: false, openerHostname };
    }

    return {
      close: looksLikePopupTab(newTab),
      openerHostname
    };
  } catch (error) {
    console.log("Kuro Ads Killer opener check error:", error);
    return { close: false, openerHostname: null };
  }
}

chrome.tabs.onCreated.addListener(async (tab) => {
  if (!tab.id) return;

  recentlyCreatedTabs.set(tab.id, Date.now());

  const result = await shouldCloseTab(tab);

  if (!result.close) return;

  try {
    await chrome.tabs.remove(tab.id);

    if (result.openerHostname) {
      await incrementStats(result.openerHostname, { tabsBlocked: 1 });
    }

    recentlyCreatedTabs.delete(tab.id);
  } catch (error) {
    console.log("Kuro Ads Killer close onCreated error:", error);
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (tab.url || tab.pendingUrl) {
    try {
      await updateBadgeForTab(tabId, tab.pendingUrl || tab.url);
    } catch (error) {
      console.log("Kuro Ads Killer badge update error:", error);
    }
  }

  if (!recentlyCreatedTabs.has(tabId)) return;

  const createdAt = recentlyCreatedTabs.get(tabId);

  if (Date.now() - createdAt > 8000) {
    recentlyCreatedTabs.delete(tabId);
    return;
  }

  if (!changeInfo.url && changeInfo.status !== "loading" && changeInfo.status !== "complete") {
    return;
  }

  const result = await shouldCloseTab(tab);

  if (!result.close) return;

  try {
    await chrome.tabs.remove(tabId);

    if (result.openerHostname) {
      await incrementStats(result.openerHostname, { tabsBlocked: 1 });
    }

    recentlyCreatedTabs.delete(tabId);
  } catch (error) {
    console.log("Kuro Ads Killer close onUpdated error:", error);
  }
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await updateBadgeForTab(tabId, tab.pendingUrl || tab.url || "");
  } catch (error) {
    console.log("Kuro Ads Killer onActivated error:", error);
  }
});

chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== "local") return;

  const tabs = await chrome.tabs.query({});

  for (const tab of tabs) {
    if (!tab.id) continue;
    if (!tab.url && !tab.pendingUrl) continue;

    try {
      await updateBadgeForTab(tab.id, tab.pendingUrl || tab.url);
    } catch (error) {
      console.log("Kuro Ads Killer storage badge refresh error:", error);
    }
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  recentlyCreatedTabs.delete(tabId);
});
