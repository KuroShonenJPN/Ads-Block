const siteName = document.getElementById("siteName");

const blockPopups = document.getElementById("blockPopups");
const blockOverlays = document.getElementById("blockOverlays");
const blockTabs = document.getElementById("blockTabs");
const blockIframes = document.getElementById("blockIframes");
const aggressiveMode = document.getElementById("aggressiveMode");

const sitePopups = document.getElementById("sitePopups");
const siteAds = document.getElementById("siteAds");
const siteTabs = document.getElementById("siteTabs");

const totalPopups = document.getElementById("totalPopups");
const totalAds = document.getElementById("totalAds");
const totalTabs = document.getElementById("totalTabs");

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
    blockPopups: true,
    blockOverlays: true,
    blockTabs: true,
    blockIframes: true,
    aggressiveMode: true
  };
}

async function getCurrentTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

function canRunOnUrl(url) {
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol);
  } catch {
    return false;
  }
}

function fillStats(elements, stats = {}) {
  if (elements.popups) elements.popups.textContent = stats.popupsKilled || 0;
  if (elements.ads) elements.ads.textContent = stats.adsRemoved || 0;
  if (elements.tabs) elements.tabs.textContent = stats.tabsBlocked || 0;
}

function fillConfig(config) {
  blockPopups.checked = Boolean(config.blockPopups);
  blockOverlays.checked = Boolean(config.blockOverlays);
  blockTabs.checked = Boolean(config.blockTabs);
  blockIframes.checked = Boolean(config.blockIframes);
  aggressiveMode.checked = Boolean(config.aggressiveMode);
}

function readConfigFromUI() {
  return {
    blockPopups: blockPopups.checked,
    blockOverlays: blockOverlays.checked,
    blockTabs: blockTabs.checked,
    blockIframes: blockIframes.checked,
    aggressiveMode: aggressiveMode.checked
  };
}

async function safeSendMessage(tabId, payload) {
  try {
    await chrome.tabs.sendMessage(tabId, payload);
  } catch (error) {
    console.log("Kuro Ads Killer sendMessage skipped:", error?.message || error);
  }
}

async function loadState() {
  const tab = await getCurrentTab();

  if (!tab || !tab.url || !canRunOnUrl(tab.url)) {
    siteName.textContent = "Na této stránce rozšíření nefunguje.";
    blockPopups.disabled = true;
    blockOverlays.disabled = true;
    blockTabs.disabled = true;
    blockIframes.disabled = true;
    aggressiveMode.disabled = true;
    return;
  }

  const url = new URL(tab.url);
  const hostname = url.hostname;
  const configKey = getConfigKey(hostname);
  const siteStatsKey = getStatsKey(hostname);
  const totalStatsKey = getTotalStatsKey();

  siteName.textContent = hostname;

  const data = await chrome.storage.local.get([configKey, siteStatsKey, totalStatsKey]);
  const config = { ...getDefaultConfig(), ...(data[configKey] || {}) };
  const currentSiteStats = data[siteStatsKey] || {};
  const currentTotalStats = data[totalStatsKey] || {};

  fillConfig(config);
  fillStats({ popups: sitePopups, ads: siteAds, tabs: siteTabs }, currentSiteStats);
  fillStats({ popups: totalPopups, ads: totalAds, tabs: totalTabs }, currentTotalStats);

  async function saveConfig() {
    const newConfig = readConfigFromUI();

    await chrome.storage.local.set({
      [configKey]: newConfig
    });

    await safeSendMessage(tab.id, {
      type: "KURO_CONFIG_UPDATED",
      config: newConfig,
      hostname
    });
  }

  [blockPopups, blockOverlays, blockTabs, blockIframes, aggressiveMode].forEach((el) => {
    el.addEventListener("change", saveConfig);
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== "local") return;

    if (changes[siteStatsKey]) {
      fillStats(
        { popups: sitePopups, ads: siteAds, tabs: siteTabs },
        changes[siteStatsKey].newValue || {}
      );
    }

    if (changes[totalStatsKey]) {
      fillStats(
        { popups: totalPopups, ads: totalAds, tabs: totalTabs },
        changes[totalStatsKey].newValue || {}
      );
    }

    if (changes[configKey]) {
      fillConfig({ ...getDefaultConfig(), ...(changes[configKey].newValue || {}) });
    }
  });
}

loadState();