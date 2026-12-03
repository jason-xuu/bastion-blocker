// Real-site smoke: load popular sites with the extension, count blocked requests, page errors from our code, and ad iframes left.
import { EXT } from "./ext.mjs";
import { createRequire } from "node:module";
const puppeteer = createRequire(import.meta.url)("puppeteer");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RAW = process.argv.includes("--raw");
const SITES = ["https://www.nytimes.com", "https://www.cnn.com", "https://www.forbes.com", "https://www.espn.com", "https://weather.com", "https://www.yahoo.com", "https://www.reddit.com", "https://en.wikipedia.org/wiki/Adblock_Plus", "https://github.com", "https://stackoverflow.com/questions", "https://www.amazon.com", "https://www.google.com/search?q=running+shoes", "https://www.bbc.com/news", "https://www.twitch.tv", "https://www.speedtest.net", "https://www.dailymail.co.uk/home/index.html"];
const b = await puppeteer.launch({ headless: true, enableExtensions: RAW ? false : [EXT], defaultViewport: { width: 1366, height: 900 } });
await sleep(RAW ? 300 : 3500);
const ua = (await b.userAgent()).replace("HeadlessChrome", "Chrome");
for (const url of SITES) {
  const p = await b.newPage();
  await p.setUserAgent(ua);
  let blocked = 0, errs = [];
  p.on("requestfailed", r => /BLOCKED_BY_CLIENT/.test(r.failure()?.errorText) && blocked++);
  p.on("pageerror", e => /bastion|main\.js|isolated\.js|chrome-extension/i.test(e.stack || e.message) && errs.push(e.message.slice(0, 100)));
  const t0 = Date.now();
  await p.goto(url, { waitUntil: "load", timeout: 45000 }).catch(e => errs.push("goto: " + e.message.slice(0, 60)));
  await sleep(4000);
  const info = await p.evaluate(() => {
    const adIframes = [...document.querySelectorAll("iframe")].filter(f => /doubleclick|googlesyndication|amazon-adsystem|adnxs|taboola|outbrain|criteo|rubicon|pubmatic/.test(f.src) && f.offsetWidth > 1).length;
    const vis = sel => [...document.querySelectorAll(sel)].filter(e => e.offsetWidth > 1 && e.offsetHeight > 1).length;
    return { adIframes, adSlots: vis('[id^="google_ads"],[id^="div-gpt-ad"],.adsbygoogle,[data-google-query-id]'), title: document.title.slice(0, 40), textLen: document.body?.innerText.length || 0 };
  }).catch(e => ({ err: e.message.slice(0, 60) }));
  console.log(`${new URL(url).hostname.padEnd(22)} blocked=${String(blocked).padStart(3)} adIframes=${info.adIframes} adSlots=${info.adSlots} text=${info.textLen} ${Date.now() - t0}ms ${errs.length ? "ERR " + errs.join("; ") : ""} | ${info.title}`);
  await p.screenshot({ path: `/tmp/sweep-${RAW ? "raw" : "ext"}-${new URL(url).hostname}.png` }).catch(() => {});
  await p.close();
}
await b.close();
