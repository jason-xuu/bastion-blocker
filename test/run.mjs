// Regression suite: node test/run.mjs [--raw]   (--raw = without the extension, to prove the cases bite)
import http from "node:http";
import { createRequire } from "node:module";
import { CASES, ROUTES } from "./fixtures.mjs";
const puppeteer = createRequire(import.meta.url)("puppeteer");
const RAW = process.argv.includes("--raw");
const ONLY = process.argv.find(a => a.startsWith("--only="))?.slice(7);
import { EXT } from "./ext.mjs";
const sleep = ms => new Promise(r => setTimeout(r, ms));

const server = http.createServer((req, res) => {
  const host = (req.headers.host || "").split(":")[0].replace(/^www\./, "");
  const key = host + req.url.split("?")[0];
  const c = host === "site.test" && CASES.find(c => req.url === "/case/" + c.id);
  let out = c ? c.html : ROUTES[key]?.() ?? (host === "site.test" && req.url === "/help" ? "<h1>help</h1>" : null);
  if (out == null) { res.writeHead(404); return res.end(); }
  const [body, type] = Array.isArray(out) ? out : [out, "text/html"];
  res.writeHead(200, { "content-type": type });
  res.end(body);
}).listen(8787);

const browser = await puppeteer.launch({
  headless: true,
  enableExtensions: RAW ? false : [EXT],
  ignoreDefaultArgs: ["--disable-popup-blocking"],
  args: ["--host-resolver-rules=MAP *.test 127.0.0.1, MAP *.qpon 127.0.0.1, MAP *.sbs 127.0.0.1"],
  defaultViewport: { width: 1280, height: 800 },
});
await sleep(RAW ? 300 : 3500);
for (const p of await browser.pages()) if (p.url().startsWith("chrome-extension")) await p.close();
const strip = u => u.replace(/\/$/, "");
let pass = 0, fail = 0;
for (const c of CASES.filter(c => !ONLY || c.id === ONLY)) {
  const page = await browser.newPage();
  const before = new Set((await browser.pages()));
  const caseUrl = "http://site.test:8787/case/" + c.id;
  await page.goto(caseUrl, { waitUntil: "load" });
  await sleep(c.click ? 700 : 1500);
  if (c.click) {
    const box = await page.evaluate(sel => { const r = document.querySelector(sel).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, c.click);
    await page.mouse.move(box[0] - 5, box[1] - 5);
    await page.mouse.click(...box);
  }
  await sleep(2200);
  const opened = (await browser.pages()).filter(p => !before.has(p));
  const tabs = opened.map(p => strip(p.url())).filter(u => !u.startsWith("chrome-extension"));
  const main = strip(page.url());
  const errs = [];
  const want = c.expect.tabs.map(strip);
  if (JSON.stringify(tabs.sort()) !== JSON.stringify([...want].sort())) errs.push(`tabs ${JSON.stringify(tabs)} != ${JSON.stringify(want)}`);
  if (c.expect.mainStays && main !== caseUrl) errs.push(`main navigated to ${main}`);
  if (c.expect.mainTo && main !== strip(c.expect.mainTo)) errs.push(`main at ${main}, wanted ${c.expect.mainTo}`);
  if (c.expect.check && !(await page.evaluate(c.expect.check).catch(() => false))) errs.push(`check failed: ${c.expect.check}`);
  errs.length ? fail++ : pass++;
  console.log(`${errs.length ? "FAIL" : "ok  "} [${c.kind.padEnd(5)}] ${c.id}${errs.length ? "\n       " + errs.join("\n       ") : ""}`);
  for (const p of [...opened, page]) await p.close().catch(() => {});
}
console.log(`\n${pass} passed, ${fail} failed${RAW ? " (RAW: no extension)" : ""}`);
await browser.close();
server.close();
process.exitCode = fail ? 1 : 0;
