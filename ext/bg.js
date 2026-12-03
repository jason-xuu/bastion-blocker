// Bastion background service worker.
import { splitUserFilters } from "./filters.js";
import RULESETS from "./data/rulesets.js";
import POPUP_LIST from "./data/popup-hosts.js";
import "./risk.js";
const POPUP_HOSTS = new Set(POPUP_LIST);
const riskOf = self.__bastionRisk;
const RISKY = 4;

const DEFAULTS = {
  rulesets: Object.fromEntries(RULESETS.map(r => [r.id, r.enabled])),
  popups: true,      // popup / redirect / overlay guard
  cosmetic: true,    // element hiding
  youtube: true,     // YouTube ad stripping
  paused: [],        // hosts where Bastion is fully off
  learned: {},       // site -> last seen ms: ad hosts + ad scripts Bastion caught in the act, blocked at network level
  popupAllow: [],    // hosts allowed to open popups
  userFilters: "",   // ABP-style custom filters
  stats: { requests: 0, popups: 0, overlays: 0, redirects: 0 },
};
const get = async () => ({ ...DEFAULTS, ...(await chrome.storage.local.get(null)) });
const hostOf = u => { try { return new URL(u).hostname; } catch { return ""; } };
const matchesHost = (host, list) => list.some(h => host === h || host.endsWith("." + h));

// ---------------- content scripts (MAIN world guard is excluded per site) ----------------
const patterns = hosts => hosts.flatMap(h => [`*://${h}/*`, `*://*.${h}/*`]);
async function registerScripts(s) {
  await chrome.scripting.unregisterContentScripts().catch(() => {});
  const off = [...s.paused];
  const scripts = [];
  if (s.popups) scripts.push({ id: "guard", js: ["risk.js", "main.js"], world: "MAIN", matches: ["<all_urls>"], excludeMatches: patterns([...off, ...s.popupAllow]), runAt: "document_start", allFrames: true, matchOriginAsFallback: true });
  if (s.youtube) scripts.push({ id: "yt", js: ["yt.js"], world: "MAIN", matches: ["*://*.youtube.com/*", "*://*.youtube-nocookie.com/*"], excludeMatches: patterns(off), runAt: "document_start", allFrames: true });
  if (scripts.length) await chrome.scripting.registerContentScripts(scripts);
}

// ---------------- network rules ----------------
const PAUSE_BASE = 1, LEARN_ID = 999, USER_BASE = 1000;
const LEARN_TYPES = ["main_frame", "sub_frame", "script", "xmlhttprequest", "image", "media", "ping", "other"];
const learnRule = learned => ({ id: LEARN_ID, priority: 2, action: { type: "block" }, condition: { requestDomains: Object.keys(learned), resourceTypes: LEARN_TYPES } });
async function syncDynamicRules(s) {
  const rules = [];
  // paused sites: allow everything they load
  s.paused.forEach((h, i) => rules.push({ id: PAUSE_BASE + i, priority: 1e6, action: { type: "allowAllRequests" }, condition: { requestDomains: [h], resourceTypes: ["main_frame", "sub_frame"] } }));
  if (Object.keys(s.learned).length) rules.push(learnRule(s.learned));
  splitUserFilters(s.userFilters).net.forEach((r, i) => rules.push({ ...r, id: USER_BASE + i, priority: r.priority * 1e5 }));
  const old = (await chrome.declarativeNetRequest.getDynamicRules()).map(r => r.id);
  // validate one by one so a single bad user rule can't take the rest down
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: old });
  const bad = [];
  for (const r of rules) await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [r] }).catch(() => bad.push(r.id));
  return bad.length;
}

async function syncRulesets(s) {
  const on = RULESETS.filter(r => s.rulesets[r.id]).map(r => r.id);
  const current = await chrome.declarativeNetRequest.getEnabledRulesets();
  await chrome.declarativeNetRequest.updateEnabledRulesets({ enableRulesetIds: on, disableRulesetIds: current.filter(id => !on.includes(id)) });
}

async function applyAll() {
  const s = await get();
  await Promise.all([registerScripts(s), syncRulesets(s), syncDynamicRules(s)]);
  cosmeticCache.clear();
}

// ---------------- cosmetic filtering ----------------
const cosmeticCache = new Map();
const loadCosmetic = async id => cosmeticCache.get(id) || cosmeticCache.set(id, await (await fetch(`data/cosmetic-${id}.json`)).json()).get(id);
const suffixes = host => { const p = host.split("."), out = []; for (let i = 0; i < p.length - 1; i++) out.push(p.slice(i).join(".")); return out; };

async function cssFor(host, s) {
  const sx = suffixes(host);
  const generic = [], specific = [], except = new Set();
  let noGeneric = false, noAll = false;
  const sets = await Promise.all(RULESETS.filter(r => s.rulesets[r.id]).map(r => loadCosmetic(r.id)));
  for (const c of sets) {
    for (const h of sx) for (const e of c.except[h] || []) e === "*generic" ? (noGeneric = true) : e === "*all" ? (noAll = true) : except.add(e);
    for (const e of c.except["*"] || []) except.add(e);
  }
  if (noAll) return "";
  for (const c of sets) {
    if (!noGeneric) generic.push(...c.generic);
    for (const h of sx) if (c.host[h]) specific.push(...c.host[h]);
  }
  for (const f of splitUserFilters(s.userFilters).cos) {
    if (f.except) { if (!f.hosts.length || f.hosts.some(h => sx.includes(h))) except.add(f.sel); }
    else if (!f.hosts.length || f.hosts.some(h => sx.includes(h))) specific.push(f.sel);
  }
  const sels = [...new Set([...generic, ...specific])].filter(x => !except.has(x));
  // group in chunks; each chunk is its own rule so one bad selector only loses its chunk
  let css = "";
  for (let i = 0; i < sels.length; i += 200) css += sels.slice(i, i + 200).join(",\n") + "{display:none!important}\n";
  return css;
}

chrome.webNavigation.onCommitted.addListener(async d => {
  if (!/^https?:/.test(d.url)) return;
  const s = await get();
  const host = hostOf(d.url);
  let topHost = host;
  if (d.frameId !== 0) { const t = await chrome.tabs.get(d.tabId).catch(() => null); topHost = hostOf(t?.url || ""); }
  if (!s.cosmetic || matchesHost(host, s.paused) || matchesHost(topHost, s.paused)) return;
  const css = await cssFor(host, s);
  if (css) chrome.scripting.insertCSS({ target: { tabId: d.tabId, frameIds: [d.frameId] }, css, origin: "USER" }).catch(() => {});
});

// ---------------- popup safety net (catches anything that bypassed the in-page guard) ----------------
const popupTabs = new Map(); // tabId -> {source, at}
chrome.webNavigation.onCreatedNavigationTarget.addListener(async d => {
  const s = await get();
  const src = await chrome.tabs.get(d.sourceTabId).catch(() => null);
  const srcHost = hostOf(src?.url || "");
  if (!s.popups || matchesHost(srcHost, s.paused) || matchesHost(srcHost, s.popupAllow)) return;
  popupTabs.set(d.tabId, { source: d.sourceTabId, at: Date.now() });
  checkPopup(d.tabId, d.url);
});
const isAdHost = host => suffixes(host).some(h => POPUP_HOSTS.has(h) || learnedNow.has(h));
const isBad = url => isAdHost(hostOf(url)) || riskOf(url) >= RISKY;
async function checkPopup(tabId, url) {
  const p = popupTabs.get(tabId);
  if (!p || Date.now() - p.at > 8000) return popupTabs.delete(tabId);
  if (isBad(url) && !userChose(p.source, url)) { learn([url]); killPopup(tabId, url); }
}
async function killPopup(tabId, url) {
  const p = popupTabs.get(tabId);
  popupTabs.delete(tabId);
  await chrome.tabs.remove(tabId).catch(() => {});
  if (p) { bump("popups", p.source); notifyTab(p.source, { kind: "popup", url }); }
}
chrome.webNavigation.onBeforeNavigate.addListener(d => d.frameId === 0 && popupTabs.has(d.tabId) && checkPopup(d.tabId, d.url));
chrome.webNavigation.onCommitted.addListener(d => d.frameId === 0 && popupTabs.has(d.tabId) && checkPopup(d.tabId, d.url));
chrome.webNavigation.onErrorOccurred.addListener(d => {
  if (d.frameId !== 0 || !/ERR_BLOCKED_BY_CLIENT/.test(d.error)) return;
  if (popupTabs.has(d.tabId)) return killPopup(d.tabId, d.url);
  // a tab hijacked into a blocked ad page: send it back where it was
  if (isAdHost(hostOf(d.url))) chrome.tabs.goBack(d.tabId).then(() => { bump("redirects", d.tabId); notifyTab(d.tabId, { kind: "redirect", url: d.url }); }).catch(() => {});
});
chrome.tabs.onRemoved.addListener(id => popupTabs.delete(id));

// ---------------- learning ----------------
// Every ad hop or ad script caught in the act is banned at network level from then on, so a
// network that got one trick past the page guard can't load anything on the next page.
// Sites only, and only if they look like ad infrastructure (risk >= 2): a normal site that
// tripped the guard once is never banned. Settings > Learned threats lists and clears them.
const SLD2 = /\.(co|com|net|org|gov|edu|ac|or|ne|go)\.[a-z]{2}$/;
const siteOf = host => host.split(".").slice(SLD2.test(host) ? -3 : -2).join(".");
const LEARN_MAX = 3000;
let learnedNow = new Set();
chrome.storage.local.get("learned").then(r => { learnedNow = new Set(Object.keys(r.learned || {})); });
chrome.storage.onChanged.addListener(c => { if (c.learned) learnedNow = new Set(Object.keys(c.learned.newValue || {})); });
let learnChain = Promise.resolve();
const learn = (urls, spare = []) => (learnChain = learnChain.then(async () => {
  const keepOut = new Set(spare.map(u => siteOf(hostOf(u))));
  const sites = [...new Set(urls.filter(u => u && (riskOf(u) >= 2 || isAdHost(hostOf(u)))).map(u => siteOf(hostOf(u))).filter(h => h.includes(".") && !keepOut.has(h)))];
  if (!sites.length) return;
  const { learned = {}, paused = [], popupAllow = [] } = await chrome.storage.local.get(["learned", "paused", "popupAllow"]);
  const fresh = sites.filter(h => !matchesHost(h, [...paused, ...popupAllow]));
  if (!fresh.length) return;
  for (const h of fresh) learned[h] = Date.now();
  const keep = Object.fromEntries(Object.entries(learned).sort((a, b) => b[1] - a[1]).slice(0, LEARN_MAX));
  await chrome.storage.local.set({ learned: keep });
  await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: [LEARN_ID], addRules: [learnRule(keep)] }).catch(() => {});
}).catch(() => {}));

// ---------------- user intent ----------------
// Links the user really clicked (reported by the page guard). The watchdog and the popup net
// never touch those, however odd the destination looks.
const intents = new Map(); // tabId -> [{site, at}]
const noteIntent = (tabId, url) => {
  const l = (intents.get(tabId) || []).filter(i => Date.now() - i.at < 10000);
  l.push({ site: siteOf(hostOf(url)), at: Date.now() });
  intents.set(tabId, l.slice(-20));
};
const userChose = (tabId, url) => (intents.get(tabId) || []).some(i => Date.now() - i.at < 10000 && i.site === siteOf(hostOf(url)));
chrome.tabs.onRemoved.addListener(id => intents.delete(id));

// ---------------- hijack watchdog ----------------
// Last-resort net for same-tab hijacks the page guard missed (iframe tricks, meta refresh,
// anything new). Per tab it remembers the last page you were really on; when the tab
// is then carried to an ad hop you didn't click, it learns the hop and sends the tab back.
// Who started each top-level navigation (Chrome reports the initiating frame's origin).
const navInit = new Map(); // tabId -> {site, url, at}
chrome.webRequest.onBeforeRequest.addListener(d => {
  if (d.tabId >= 0) navInit.set(d.tabId, { site: d.initiator ? siteOf(hostOf(d.initiator)) : null, url: d.url, at: Date.now() });
}, { urls: ["<all_urls>"], types: ["main_frame"] });
chrome.tabs.onRemoved.addListener(id => navInit.delete(id));
const MANUAL = /^(typed|auto_bookmark|keyword|keyword_generated|generated|reload|start_page|auto_toplevel)$/;
const stableKey = id => "stable:" + id;
chrome.webNavigation.onCommitted.addListener(async d => {
  if (d.frameId !== 0 || !/^https?:/.test(d.url)) return;
  const q = d.transitionQualifiers || [];
  const key = stableKey(d.tabId);
  if (MANUAL.test(d.transitionType) || q.includes("forward_back") || q.includes("from_address_bar")) return chrome.storage.session.set({ [key]: { url: d.url, chain: [] } });
  const prev = (await chrome.storage.session.get(key))[key];
  const s = await get();
  const prevHost = hostOf(prev?.url || "");
  const redirect = q.includes("client_redirect") || q.includes("server_redirect");
  const prevSite = siteOf(prevHost), destSite = siteOf(hostOf(d.url));
  // started by a third site's frame (an ad script inside the video player busting out to the top)
  const init = navInit.get(d.tabId);
  const thirdParty = !redirect && init && Date.now() - init.at < 15000 && init.site && init.site !== prevSite && init.site !== destSite;
  const bad = s.popups && prev && prevSite !== destSite && (isBad(d.url) || thirdParty)
    && !userChose(d.tabId, d.url) && !matchesHost(prevHost, [...s.paused, ...s.popupAllow]);
  if (bad) {
    learn([...prev.chain, d.url], [prev.url]);
    await chrome.storage.session.set({ [key]: { url: prev.url, chain: [] } });
    pendingToast.set(d.tabId, { kind: "redirect", url: d.url });
    bump("redirects", d.tabId);
    return chrome.tabs.update(d.tabId, { url: prev.url }).catch(() => {});
  }
  // a redirect hop keeps the old page as "where you were" and remembers the hop
  if (redirect && prev) return chrome.storage.session.set({ [key]: { url: prev.url, chain: [...prev.chain, d.url].slice(-8) } });
  chrome.storage.session.set({ [key]: { url: d.url, chain: [] } });
});
const pendingToast = new Map();
chrome.webNavigation.onDOMContentLoaded.addListener(d => {
  if (d.frameId !== 0 || !pendingToast.has(d.tabId)) return;
  notifyTab(d.tabId, pendingToast.get(d.tabId));
  pendingToast.delete(d.tabId);
});
chrome.tabs.onRemoved.addListener(id => { pendingToast.delete(id); chrome.storage.session.remove(stableKey(id)); });

// ---------------- stats / badge ----------------
let statsQueue = {};
let statsTimer = 0;
function bump(kind, tabId) {
  statsQueue[kind] = (statsQueue[kind] || 0) + 1;
  if (tabId >= 0) chrome.declarativeNetRequest.setExtensionActionOptions({ tabUpdate: { tabId, increment: 1 } }).catch(() => {});
  if (tabId >= 0 && kind !== "requests") tabCounts.set(tabId, { ...(tabCounts.get(tabId) || {}), [kind]: ((tabCounts.get(tabId) || {})[kind] || 0) + 1 });
  clearTimeout(statsTimer);
  statsTimer = setTimeout(async () => {
    const q = statsQueue; statsQueue = {};
    const { stats = DEFAULTS.stats } = await chrome.storage.local.get("stats");
    for (const k in q) stats[k] = (stats[k] || 0) + q[k];
    chrome.storage.local.set({ stats });
  }, 500);
}
const tabCounts = new Map();
chrome.tabs.onRemoved.addListener(id => tabCounts.delete(id));
chrome.webNavigation.onCommitted.addListener(d => d.frameId === 0 && !/client_redirect/.test(d.transitionQualifiers) && tabCounts.delete(d.tabId));
if (chrome.declarativeNetRequest.onRuleMatchedDebug) chrome.declarativeNetRequest.onRuleMatchedDebug.addListener(i => i.rule.rulesetId !== "_dynamic" || i.rule.ruleId >= USER_BASE ? bump("requests", -1) : 0);
const notifyTab = (tabId, msg) => chrome.tabs.sendMessage(tabId, { toast: msg }, { frameId: 0 }).catch(() => {});

// ---------------- messages ----------------
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  (async () => {
    const tabId = sender.tab?.id;
    if (m.report) {
      if (m.report.kind === "go") { noteIntent(tabId, m.report.url); return reply(true); }
      // the blocked destination, and the third-party script that tried it, if it looks like ad infra
      // never the page itself (an inline ad script shows up as the page's own site)
      if (m.report.kind !== "overlay") learn([m.report.url, m.report.by && "https://" + m.report.by + "/"], [sender.tab?.url, sender.url]);
      const k = { popup: "popups", overlay: "overlays", redirect: "redirects" }[m.report.kind];
      if (k) { bump(k, tabId); if (m.report.kind !== "overlay") notifyTab(tabId, m.report); }
      return reply(true);
    }
    if (m.get) return reply(await get());
    if (m.set) { await chrome.storage.local.set(m.set); await applyAll(); return reply(await get()); }
    if (m.tabInfo) {
      const matched = await chrome.declarativeNetRequest.getMatchedRules({ tabId: m.tabInfo }).catch(() => ({ rulesMatchedInfo: [] }));
      return reply({ requests: matched.rulesMatchedInfo.filter(r => r.rule.rulesetId !== "_dynamic" || r.rule.ruleId >= USER_BASE).length, ...(tabCounts.get(m.tabInfo) || {}) });
    }
    if (m.openOnce) { await chrome.tabs.create({ url: m.openOnce, openerTabId: tabId }); return reply(true); }
    if (m.allowPopups) { const s = await get(); s.popupAllow = [...new Set([...s.popupAllow, m.allowPopups])]; await chrome.storage.local.set({ popupAllow: s.popupAllow }); await applyAll(); return reply(true); }
    if (m.addFilter) { const s = await get(); await chrome.storage.local.set({ userFilters: (s.userFilters.trim() + "\n" + m.addFilter).trim() }); await applyAll(); return reply(true); }
    if (m.pick) { await chrome.tabs.sendMessage(m.pick, { pick: true }, { frameId: 0 }); return reply(true); }
    if (m.rulesetInfo) {
      const counts = {};
      for (const r of RULESETS) counts[r.id] = (await (await fetch(r.path)).json()).length;
      return reply(counts);
    }
    if (m.oldExtensions) {
      const all = await chrome.management.getAll();
      return reply(all.filter(e => /poper ?blocker|adblock plus|^adblock$/i.test(e.name) && e.id !== chrome.runtime.id).map(e => ({ id: e.id, name: e.name, enabled: e.enabled })));
    }
    if (m.uninstall) { await chrome.management.uninstall(m.uninstall, { showConfirmDialog: true }).catch(e => e); return reply(true); }
    reply(null);
  })();
  return true;
});

// ---------------- context menu ----------------
function menus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: "pick", title: "Block element…", contexts: ["all"] });
    chrome.contextMenus.create({ id: "pause", title: "Pause Bastion on this site", contexts: ["all"] });
  });
}
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "pick") chrome.tabs.sendMessage(tab.id, { pick: true }, { frameId: 0 }).catch(() => {});
  if (info.menuItemId === "pause") {
    const s = await get();
    const h = hostOf(tab.url).replace(/^www\./, "");
    if (!h) return;
    await chrome.storage.local.set({ paused: [...new Set([...s.paused, h])] });
    await applyAll();
    chrome.tabs.reload(tab.id);
  }
});

chrome.runtime.onInstalled.addListener(async d => {
  menus();
  await applyAll();
  chrome.declarativeNetRequest.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
  chrome.action.setBadgeBackgroundColor({ color: "#b3261e" });
  if (d.reason === "install") chrome.tabs.create({ url: "options.html#welcome" });
});
chrome.runtime.onStartup.addListener(() => chrome.declarativeNetRequest.setExtensionActionOptions({ displayActionCountAsBadgeText: true }));
