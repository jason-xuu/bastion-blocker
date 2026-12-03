// Live E2E against a real stream-link page: EXT=ext node test/live.mjs <link-page-url> [rows]
// E2E: link page -> click streamer rows -> in each stream tab click the player -> is video playing? any ad tabs?
import { createRequire } from 'node:module';
const puppeteer = createRequire(import.meta.url)('puppeteer');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const [URL_, N = '3'] = process.argv.slice(2);
const ext = process.env.EXT;
const b = await puppeteer.launch({ headless: !process.env.HEADFUL, enableExtensions: ext ? [ext] : false, ignoreDefaultArgs: ['--disable-popup-blocking'], args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'], defaultViewport: { width: 1400, height: 900 } });
const ua = (await b.userAgent()).replace('HeadlessChrome', 'Chrome');
await sleep(ext ? 4000 : 500);
for (const p of await b.pages()) if (p.url().startsWith('chrome-extension')) await p.close();
const opened = []; const hijacks = [];
b.on('targetcreated', async t => { if (t.type() !== 'page') return; const p = await t.page().catch(() => null); if (p) { p.setUserAgent(ua).catch(() => {}); opened.push(p); } });
const page = (await b.pages())[0];
await page.setUserAgent(ua);
const host0 = new URL(URL_).hostname;
page.on('framenavigated', f => f === page.mainFrame() && new URL(f.url()).hostname !== host0 && hijacks.push(f.url()));
await page.goto(URL_, { waitUntil: 'domcontentloaded', timeout: 60000 });
await sleep(5000);
const rows = await page.evaluate(() => {
  const out = [];
  document.querySelectorAll('tr td.display-bg[onclick]').forEach(td => { const id = td.getAttribute('onclick').match(/\d+/)[0]; if (!out.some(o => o.id === id)) out.push({ id, sel: `td.display-bg[onclick="view(${id})"]`, name: td.innerText.trim(), url: document.getElementById('linkk' + id)?.value }); });
  [...document.querySelectorAll('a.nocolor[target=_blank]')].forEach((a, i) => { a.dataset.e2e = i; out.push({ id: i, sel: `a[data-e2e="${i}"]`, name: a.innerText.trim().split('\n')[0], url: a.href }); });
  return out;
});
console.log('ROWS', rows.length);
const legit = new Set();
for (const r of rows.slice(0, +N)) {
  legit.add(new URL(r.url).hostname);
  if (new URL(page.url()).hostname !== host0) { await page.goto(URL_, { waitUntil: 'domcontentloaded' }).catch(() => {}); await sleep(4000); await page.evaluate(() => [...document.querySelectorAll('a.nocolor[target=_blank]')].forEach((a, i) => a.dataset.e2e = i)); }
  const box = await page.evaluate(sel => { const td = document.querySelector(sel); if (!td) return null; td.scrollIntoView({ block: 'center' }); const q = td.getBoundingClientRect(); return [q.x + Math.min(q.width / 2, 120), q.y + q.height / 2]; }, r.sel);
  await sleep(300);
  if (!box) { console.log('  (row missing)'); continue; }
  await page.mouse.click(...box); await sleep(2500);
  console.log(`CLICK ${r.name} -> expects ${r.url.slice(0, 60)}`);
}
await sleep(3000);
const report = { adTabs: [], streams: [] };
for (const p of opened) {
  const u = p.url(); let h = ''; try { h = new URL(u).hostname; } catch {}
  if (![...legit].some(l => h === l)) { report.adTabs.push(u.slice(0, 100)); continue; }
  // stream tab: click the biggest player-ish element a few times, then sample video time
  await p.bringToFront(); await sleep(4000);
  const tgt = await p.evaluate(() => { const c = [...document.querySelectorAll('iframe,video')].map(e => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width > 300 && r.height > 150).sort((a, b) => b[1].width * b[1].height - a[1].width * a[1].height)[0]; if (!c) return null; c[0].scrollIntoView({ block: 'center' }); const r = c[0].getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }).catch(() => null);
  const before = opened.length;
  const vids = async () => (await Promise.all(p.frames().map(f => f.evaluate(() => [...document.querySelectorAll('video')].map(v => v.currentTime)).catch(() => [])))).flat();
  // click like a user until the video moves (max 3 tries); stop once it plays so we don't toggle pause
  for (let i = 0; i < 3 && tgt; i++) { const a = await vids(); await sleep(1500); const z = await vids(); if (z.some((t, j) => t - (a[j] || 0) > 0.5)) break; await p.mouse.move(tgt[0] - 3, tgt[1] - 3); await p.mouse.click(...tgt); await sleep(3000); }
  const t1 = await vids(); await sleep(4000); const t2 = await vids();
  const playing = t2.some((t, i) => t - (t1[i] || 0) > 1);
  report.streams.push({ frames: p.frames().map(f => f.url().slice(0, 50)).filter(x => x && !x.startsWith('about')).slice(0, 6), url: u.slice(0, 70), mainUrlNow: p.url().slice(0, 70), playing, times: t2.map(x => x.toFixed(1)).join(',') });
  await p.screenshot({ path: `e2e-${ext ? 'ext' : 'raw'}-${report.streams.length}.png` }).catch(() => {});
}
await sleep(1500);
for (const p of opened.slice()) { const h = (() => { try { return new URL(p.url()).hostname; } catch { return ''; } })(); if (![...legit].includes(h) && !report.adTabs.includes(p.url().slice(0, 100))) report.adTabs.push(p.url().slice(0, 100)); }
report.linkPageHijacks = hijacks.map(x => x.slice(0, 80));
console.log(JSON.stringify(report, null, 1));
await b.close();
