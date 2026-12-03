// Compiles ABP/uBO filter lists into DNR static rulesets + cosmetic data.
// Usage: node build.mjs   (reads lists/*.txt, writes ../ext/rules/* and ../ext/data/*)
import { convertFilter } from "@eyeo/abp2dnr";
import fs from "node:fs";
import { createRequire } from "node:module";
const puppeteer = createRequire(import.meta.url)("puppeteer");
const browser = await puppeteer.launch({ headless: true });
const vpage = await browser.newPage();
async function validSelectors(sels) {
  return vpage.evaluate(list => list.filter(s => { try { document.querySelector(s); return !/[{}]/.test(s); } catch { return false; } }), sels);
}

const OUT = new URL("../ext/", import.meta.url).pathname;
// ruleset id -> source lists. `on` = enabled by default.
const RULESETS = [
  { id: "ads", on: true, lists: ["easylist", "ubo-filters", "peterlowe"] },
  { id: "privacy", on: true, lists: ["easyprivacy", "ubo-privacy"] },
  { id: "malware", on: true, lists: ["ubo-badware", "urlhaus"] },
  { id: "unbreak", on: true, lists: ["ubo-unbreak"] },
  { id: "cookies", on: false, lists: ["cookies"] },
  { id: "annoyances", on: false, lists: ["annoyances"] },
];
const MAX_REGEX = 900; // Chrome caps regex rules at 1000 per extension

// uBO option aliases -> ABP spelling; null = drop the whole filter
const OPT = {
  "3p": "third-party", "1p": "~third-party", "first-party": "~third-party", "~3p": "~third-party", "~1p": "third-party",
  xhr: "xmlhttprequest", frame: "subdocument", css: "stylesheet", doc: "document", ghide: "generichide",
  ehide: "elemhide", shide: "specifichide", all: "", important: "", "redirect-rule": null,
  removeparam: null, queryprune: null, csp: null, permissions: null, header: null, replace: null,
  urlskip: null, uritransform: null, method: null, to: null, ipaddress: null, denyallow: null,
  cname: null, badfilter: null, empty: "", mp4: "media", "inline-script": null, "inline-font": null, strict1p: null, strict3p: null,
};

function normalize(line) {
  const i = line.lastIndexOf("$");
  if (i < 0 || /\$\/$/.test(line)) return { text: line, important: false };
  let important = false;
  const opts = [];
  for (let o of line.slice(i + 1).split(",")) {
    const [k, v] = o.split("=");
    if (k === "important") important = true;
    if (k === "redirect") continue; // keep as plain block
    if (k === "from") { opts.push("domain=" + v); continue; }
    if (k in OPT) { if (OPT[k] === null) return null; if (OPT[k]) opts.push(OPT[k]); continue; }
    opts.push(o);
  }
  return { text: line.slice(0, i) + (opts.length ? "$" + opts.join(",") : ""), important };
}

const BAD_PROC = /:-abp-|:has-text|:contains|:xpath|:upward|:remove|:style|:matches-|:min-text|:watch-attr|:others|:if\(|:if-not|:nth-ancestor|:matches-path|:matches-attr|\+js\(|:spath|:shadow/;

let cosmetic; // per ruleset: { generic, host, except }; except: host -> [sel]
const popupHosts = new Set();
const seen = new Set();
let regexCount = 0;

async function convertList(name) {
  const rules = [];
  const lines = fs.readFileSync(`lists/${name}.txt`, "utf8").split(/\r?\n/);
  for (let raw of lines) {
    const line = raw.trim();
    if (!line || line[0] === "!" || line[0] === "[") continue;
    if (/^[a-z0-9.,~*_-]*#@?\??#/i.test(line)) { parseCosmetic(line); continue; }
    if (/^[a-z0-9.,~*_-]*#@?[$%]#|^[a-z0-9.,~*_-]*\$\$/i.test(line)) continue; // snippets / html filters
    const m = line.match(/^\|\|([a-z0-9.-]+)\^\$(.*popup.*)$/i);
    if (m && /(^|,)popup(,|$)/.test(m[2]) && !/domain=|from=/.test(m[2])) popupHosts.add(m[1]);
    const gh = line.match(/^@@\|\|([a-z0-9.-]+)\^?\$.*\b(generichide|ghide|elemhide|ehide)\b/i);
    if (gh) { (cosmetic.except[gh[1]] ||= []).push(/elemhide|ehide/.test(gh[2]) ? "*all" : "*generic"); continue; }
    const n = normalize(line);
    if (!n) continue;
    if (/(^|,)popup(,|$)/.test(n.text.split("$")[1] || "")) continue;
    if (seen.has(n.text)) continue;
    seen.add(n.text);
    let out;
    try { out = await convertFilter(n.text); } catch { continue; }
    for (const r of out) {
      if (r.condition.regexFilter) { if (++regexCount > MAX_REGEX) continue; }
      if (n.important && r.action.type === "block") r.priority = 100000;
      rules.push(r);
    }
  }
  return rules;
}

function parseCosmetic(line) {
  const m = line.match(/^([^#]*)#(@?)(\??)#(.+)$/);
  if (!m) return;
  let [, domains, exc, , sel] = m;
  sel = sel.replace(/:-abp-has\(/g, ":has(");
  if (BAD_PROC.test(sel) || sel.startsWith("^") || sel.startsWith("+js")) return;
  const hosts = domains ? domains.split(",").filter(d => d && !d.startsWith("~")) : [];
  if (domains && !hosts.length) return; // only negated domains: skip
  if (exc) { for (const h of hosts.length ? hosts : ["*"]) (cosmetic.except[h] ||= []).push(sel); return; }
  if (!hosts.length) cosmetic.generic.add(sel);
  else for (const h of hosts) (cosmetic.host[h.replace(/\.\*$/, "")] ||= []).push(sel);
}

fs.mkdirSync(OUT + "rules", { recursive: true });
fs.mkdirSync(OUT + "data", { recursive: true });
const manifestRes = [];
for (const rs of RULESETS) {
  let rules = [];
  cosmetic = { generic: new Set(), host: {}, except: {} };
  for (const l of rs.lists) rules = rules.concat(await convertList(l));
  rules.forEach((r, i) => (r.id = i + 1));
  fs.writeFileSync(`${OUT}rules/${rs.id}.json`, JSON.stringify(rules));
  manifestRes.push({ id: rs.id, enabled: rs.on, path: `rules/${rs.id}.json` });
  const all = new Set([...cosmetic.generic, ...Object.values(cosmetic.host).flat()]);
  const ok = new Set(await validSelectors([...all]));
  const host = {};
  for (const [h, list] of Object.entries(cosmetic.host)) { const v = list.filter(x => ok.has(x)); if (v.length) host[h] = v; }
  console.log(rs.id, "dropped invalid selectors:", all.size - ok.size);
  fs.writeFileSync(`${OUT}data/cosmetic-${rs.id}.json`, JSON.stringify({ generic: [...cosmetic.generic].filter(x => ok.has(x)), host, except: cosmetic.except }));
  console.log(rs.id, rules.length, "rules", cosmetic.generic.size, "generic sel", Object.keys(cosmetic.host).length, "hosts");
}
console.log("regex rules", Math.min(regexCount, MAX_REGEX), "of", regexCount);
// .js not .json: an extension service worker can't reload JSON module imports after it idles out
fs.writeFileSync(OUT + "data/rulesets.js", "export default " + JSON.stringify(manifestRes, null, 1) + ";\n");
fs.writeFileSync(OUT + "data/popup-hosts.js", "export default " + JSON.stringify([...popupHosts].sort()) + ";\n");
// popup-only ad hosts: also block them as top-level documents (catches tab-under redirects)
const ph = [...popupHosts].sort();
const adsRules = JSON.parse(fs.readFileSync(`${OUT}rules/ads.json`));
let id = adsRules.length;
for (let i = 0; i < ph.length; i += 1000) adsRules.push({ id: ++id, priority: 1000, action: { type: "block" }, condition: { requestDomains: ph.slice(i, i + 1000), resourceTypes: ["main_frame"] } });
fs.writeFileSync(`${OUT}rules/ads.json`, JSON.stringify(adsRules));
console.log("popup hosts", popupHosts.size);
await browser.close();
