// Chrome stops the service worker after ~30s idle. It must start again on the next
// message, or the toolbar panel can't read/save settings (JSON module imports broke this).
import { EXT } from "./ext.mjs";
import { createRequire } from "node:module";
const puppeteer = createRequire(import.meta.url)("puppeteer");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ headless: true, enableExtensions: [EXT] });
const id = new URL((await b.waitForTarget(t => t.type() === "service_worker")).url()).host;
let stopped = false;
for (let i = 0; i < 90 && !stopped; i++) { await sleep(1000); stopped = !b.targets().some(t => t.type() === "service_worker"); }
const p = await b.newPage();
await p.goto(`chrome-extension://${id}/popup.html`);
const r = await p.evaluate(() => chrome.runtime.sendMessage({ get: true }).then(s => !!s?.rulesets, e => e.message));
const ok = stopped && r === true;
console.log(`${ok ? "ok  " : "FAIL"} worker restarts after idle stop`, stopped ? r : "(worker never stopped)");
await b.close();
process.exitCode = ok ? 0 : 1;
