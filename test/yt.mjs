import { EXT } from "./ext.mjs";
import { createRequire } from "node:module";
const puppeteer = createRequire(import.meta.url)("puppeteer");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const RAW = process.argv.includes("--raw");
const b = await puppeteer.launch({ headless: true, enableExtensions: RAW ? false : [EXT], args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"], defaultViewport: { width: 1366, height: 900 } });
await sleep(RAW ? 300 : 3500);
const ua = (await b.userAgent()).replace("HeadlessChrome", "Chrome");
let adShows = 0, played = 0;
for (const v of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube.com/watch?v=kJQP7kiw5Fk", "https://www.youtube.com/watch?v=JGwWNGJdvx8", "https://www.youtube.com/watch?v=9bZkp7q5f0Q"]) {
  const p = await b.newPage(); await p.setUserAgent(ua);
  await p.goto(v, { waitUntil: "domcontentloaded" });
  let sawAd = false, info;
  for (let i = 0; i < 12; i++) {
    await sleep(1000);
    info = await p.evaluate(() => { const pl = document.querySelector(".html5-video-player"); const vid = pl?.querySelector("video"); return { ad: !!pl?.classList.contains("ad-showing"), t: vid?.currentTime || 0, paused: vid?.paused, placements: (window.ytInitialPlayerResponse?.adPlacements || []).length, title: document.title.slice(0, 30) }; }).catch(() => ({}));
    if (info.ad) sawAd = true;
  }
  if (sawAd) adShows++;
  if (info.t > 2 && !info.ad) played++;
  console.log(v.slice(-11), JSON.stringify(info), "sawAdShowing=" + sawAd);
  await p.close();
}
console.log(`${RAW ? "RAW" : "EXT"}: videos with ad shown: ${adShows}/4, content playing: ${played}/4`);
await b.close();
