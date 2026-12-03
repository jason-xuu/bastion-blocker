// YouTube regression: clicking the player (pause/play) must not hide or swallow the video,
// and the page should start playing promptly. `node test/ytclick.mjs [--raw]`
import { EXT } from "./ext.mjs";
import { createRequire } from "node:module";
const puppeteer = createRequire(import.meta.url)("puppeteer");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RAW = process.argv.includes("--raw");
const b = await puppeteer.launch({ headless: true, enableExtensions: RAW ? false : [EXT], args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"], defaultViewport: { width: 1366, height: 900 } });
await sleep(RAW ? 300 : 3500);
const ua = (await b.userAgent()).replace("HeadlessChrome", "Chrome");
let fails = 0;
for (const id of ["dQw4w9WgXcQ", "kJQP7kiw5Fk", "aqz-KE-bpKQ", "jNQXAC9IVRw"]) {
  const p = await b.newPage(); await p.setUserAgent(ua);
  const t0 = Date.now();
  await p.goto("https://www.youtube.com/watch?v=" + id, { waitUntil: "domcontentloaded" });
  let startMs = null;
  for (let i = 0; i < 160 && startMs == null; i++) {
    await sleep(250);
    const t = await p.evaluate(() => { const v = document.querySelector(".html5-video-player video"); const pl = v?.closest(".html5-video-player"); return v && v.offsetWidth > 200 && !pl.classList.contains("ad-showing") ? v.currentTime : 0; }).catch(() => 0);
    if (t > 0.3) startMs = Date.now() - t0;
    // headless autoplay sometimes stalls on the first try: nudge it like a user would
    if (i === 20 && await p.evaluate(() => document.querySelector(".html5-video-player video")?.paused).catch(() => false)) await p.keyboard.press("k").catch(() => {});
  }
  const st = () => p.evaluate(() => { const v = document.querySelector(".html5-video-player video"); const r = v.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { paused: v.paused, vis: getComputedStyle(v).visibility, muted: v.muted, hit: top?.tagName + "." + [...(top?.classList || [])].join("."), cx: r.left + r.width / 2, cy: r.top + r.height / 2 }; });
  if (startMs == null) { console.log(id, "FAIL never started", await p.evaluate(() => { const v = document.querySelector(".html5-video-player video"); return JSON.stringify({ t: v?.currentTime, paused: v?.paused, w: v?.offsetWidth, ad: v?.closest(".html5-video-player")?.classList.contains("ad-showing") }); }).catch(e => e.message)); fails++; await p.close(); continue; }
  await sleep(1500); // let the control bar fade so the click lands on the video area
  const before = await st();
  await p.mouse.click(before.cx, before.cy); await sleep(800);
  const afterPause = await st();
  await p.mouse.click(before.cx, before.cy); await sleep(800);
  const afterPlay = await st();
  const ok = startMs != null && afterPause.paused && !afterPlay.paused && afterPause.vis === "visible" && afterPlay.vis === "visible";
  if (!ok) fails++;
  console.log(id, ok ? "OK  " : "FAIL", "start=" + startMs + "ms", "hit=" + before.hit, "pause:", JSON.stringify({ paused: afterPause.paused, vis: afterPause.vis }), "play:", JSON.stringify({ paused: afterPlay.paused, vis: afterPlay.vis, muted: afterPlay.muted }));
  await p.close();
}
console.log(`${RAW ? "RAW" : "EXT"}: ${fails ? fails + " FAILED" : "all OK"}`);
await b.close();
process.exit(fails ? 1 : 0);
