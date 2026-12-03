// Feature flows through the real extension: toast + badge, popup/options UI, pause site,
// allow-popups site, user network + cosmetic filters, element picker.
import { EXT } from "./ext.mjs";
import http from "node:http";
import { createRequire } from "node:module";
import { CASES } from "./fixtures.mjs";
const puppeteer = createRequire(import.meta.url)("puppeteer");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const server = http.createServer((req, res) => {
  const c = CASES.find(c => req.url === "/case/" + c.id);
  const out = c ? c.html : req.url === "/filters" ? `<div class="promo-box" style="height:50px">PROMO</div><div id=pick-me style="height:40px">PICK ME</div><script src="http://tracker.test:8787/t.js"></script><div id=keep>keep</div>` : req.url === "/t.js" ? "window.trackerRan=1" : "<h1>ok</h1>";
  res.writeHead(200, { "content-type": req.url.endsWith(".js") ? "text/javascript" : "text/html" }); res.end(out);
}).listen(8787);
const b = await puppeteer.launch({ headless: true, enableExtensions: [EXT], ignoreDefaultArgs: ["--disable-popup-blocking"], args: ["--host-resolver-rules=MAP *.test 127.0.0.1"], defaultViewport: { width: 1280, height: 800 } });
const swT = await b.waitForTarget(t => t.type() === "service_worker" && t.url().endsWith("bg.js"));
const sw = await swT.worker();
const id = new URL(swT.url()).host;
await sleep(3000);
let ok = 0, bad = 0;
const check = (name, cond, extra = "") => { cond ? ok++ : bad++; console.log(`${cond ? "ok  " : "FAIL"} ${name} ${extra}`); };
const ctl = await b.newPage();
await ctl.goto(`chrome-extension://${id}/options.html`);
const send = m => ctl.evaluate(m => chrome.runtime.sendMessage(m), m);
const blockedPopupTest = async () => {
  const before = (await b.pages()).length;
  const p = await b.newPage();
  await p.goto("http://site.test:8787/case/ad-capture-listener-popup");
  await sleep(700); await p.mouse.click(700, 550); await sleep(1500);
  const opened = (await b.pages()).length - before - 1;
  return { p, opened };
};

// 1. toast + badge + per-tab counts after a blocked popup
let { p, opened } = await blockedPopupTest();
check("popup blocked", opened === 0);
check("toast shown", await p.evaluate(() => !!document.querySelector("bastion-toast")));
const tabId = await sw.evaluate(async () => (await chrome.tabs.query({ url: "http://site.test/*" }))[0]?.id);
const badge = await sw.evaluate(t => chrome.action.getBadgeText({ tabId: t }), tabId);
check("badge counts it", +badge >= 1, `badge="${badge}"`);
const ti = await send({ tabInfo: tabId });
check("per-tab popup count", ti.popups >= 1, JSON.stringify(ti));
await p.close();

// 2. options page renders lists with counts
await ctl.reload(); await sleep(1500);
const optTxt = await ctl.evaluate(() => document.body.innerText);
check("options shows rulesets + counts", /Ads[\s\S]*rules/.test(optTxt) && /Malware/.test(optTxt), optTxt.match(/[\d,]+ rules/)?.[0]);
await ctl.screenshot({ path: "/tmp/bastion-options.png", fullPage: true });
const pop = await b.newPage();
await pop.goto(`chrome-extension://${id}/popup.html`); await sleep(800);
check("popup renders", /Protection/.test(await pop.evaluate(() => document.body.innerText)));
await pop.close();

// 3. pause site -> guard excluded, popup goes through; unpause -> blocked again
await send({ set: { paused: ["site.test"] } });
({ p, opened } = await blockedPopupTest());
check("paused site: guard off", opened === 1, `opened=${opened}`);
for (const x of await b.pages()) if (/ads\.test|site\.test/.test(x.url())) await x.close();
await send({ set: { paused: [] } });
({ p, opened } = await blockedPopupTest());
check("unpaused: guard back", opened === 0, `opened=${opened}`);
await p.close();

// 4. allow popups on site
await send({ allowPopups: "site.test" });
({ p, opened } = await blockedPopupTest());
check("popup-allowed site: popups pass", opened === 1, `opened=${opened}`);
for (const x of await b.pages()) if (/ads\.test|site\.test/.test(x.url())) await x.close();
await send({ set: { popupAllow: [] } });

// 5. user filters: network block + cosmetic hide
await send({ set: { userFilters: "||tracker.test^\nsite.test##.promo-box" } });
p = await b.newPage();
await p.goto("http://site.test:8787/filters"); await sleep(800);
const f = await p.evaluate(() => ({ tracker: !!window.trackerRan, promo: getComputedStyle(document.querySelector(".promo-box")).display, keep: getComputedStyle(document.querySelector("#keep")).display }));
check("user network filter blocks script", !f.tracker);
check("user cosmetic filter hides element", f.promo === "none" && f.keep !== "none", JSON.stringify(f));

// 6. element picker: click #pick-me -> hidden now and saved as filter
await sw.evaluate(async t => chrome.tabs.sendMessage(t, { pick: true }, { frameId: 0 }), (await sw.evaluate(async () => (await chrome.tabs.query({ url: "http://site.test/filters" }))[0].id)));
await sleep(300);
const pb = await p.evaluate(() => { const r = document.querySelector("#pick-me").getBoundingClientRect(); return [r.x + 20, r.y + 10]; });
await p.mouse.move(...pb); await sleep(100); await p.mouse.click(...pb); await sleep(800);
const picked = await p.evaluate(() => getComputedStyle(document.querySelector("#pick-me")).display);
const s = await send({ get: true });
check("picker hides element + saves filter", picked === "none" && /site\.test###pick-me/.test(s.userFilters), JSON.stringify(s.userFilters));
await p.reload(); await sleep(800);
check("picked filter persists after reload", await p.evaluate(() => getComputedStyle(document.querySelector("#pick-me")).display) === "none");

console.log(`\n${ok} passed, ${bad} failed`);
await b.close(); server.close();
process.exitCode = bad ? 1 : 0;
