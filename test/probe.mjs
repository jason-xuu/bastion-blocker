// Repro helper: open a stream page with the extension, click the player, log every
// top-frame navigation with the frame + script stack that started it.
// node test/probe.mjs <url> [--raw]
import { createRequire } from "node:module";
import { EXT } from "./ext.mjs";
const puppeteer = createRequire(import.meta.url)("puppeteer");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [URL_, flag] = process.argv.slice(2);
const raw = flag === "--raw";
const b = await puppeteer.launch({ headless: !process.env.HEADFUL, enableExtensions: raw ? false : [EXT], ignoreDefaultArgs: ["--disable-popup-blocking"], args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"], defaultViewport: { width: 1400, height: 900 } });
const ua = (await b.userAgent()).replace("HeadlessChrome", "Chrome");
await sleep(raw ? 300 : 3000);
for (const p of await b.pages()) if (p.url().startsWith("chrome-extension")) await p.close();
const page = (await b.pages())[0];
await page.setUserAgent(ua);
const cdp = await page.createCDPSession();
await cdp.send("Network.enable"); await cdp.send("Page.enable");
const frames = new Map();
cdp.on("Page.frameNavigated", e => frames.set(e.frame.id, e.frame.url));
cdp.on("Page.frameAttached", e => frames.set(e.frameId, frames.get(e.frameId) || "?"));
cdp.on("Network.requestWillBeSent", e => {
  if (e.type !== "Document") return;
  const isTop = e.frameId === page.mainFrame()._id;
  const st = (e.initiator.stack?.callFrames || []).slice(0, 4).map(c => c.url.slice(0, 70) + ":" + c.functionName).join(" < ");
  console.log(`${isTop ? "TOP " : "sub "}${e.request.url.slice(0, 90)}\n   init=${e.initiator.type} ${e.initiator.url?.slice(0, 80) || ""} ${st}`);
});
b.on("targetcreated", t => t.type() === "page" && console.log("NEWTAB", t.url().slice(0, 90)));
page.on("console", m => /bastion/i.test(m.text()) && console.log("CONSOLE", m.text()));
await page.goto(URL_, { waitUntil: "domcontentloaded", timeout: 60000 }).catch(e => console.log("goto", e.message));
await sleep(6000);
for (let i = 0; i < 8; i++) {
  if (!/totalsportek|nflbite/.test(page.url())) { console.log("HIJACKED ->", page.url()); break; }
  const tgt = await page.evaluate(() => { const c = [...document.querySelectorAll("iframe,video")].map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 300 && r.height > 150).sort((a, b) => b[1].width * b[1].height - a[1].width * a[1].height)[0]; if (!c) return [700, 400]; c[0].scrollIntoView({ block: "center" }); const r = c[0].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }).catch(() => [700, 400]);
  console.log("CLICK", i, tgt.map(Math.round).join(","));
  await page.mouse.click(...(i % 2 ? [200 + i * 60, 700] : tgt)); await sleep(4000);
}
console.log("FINAL", page.url().slice(0, 100));
await b.close();
