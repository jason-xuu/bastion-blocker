const $ = id => document.getElementById(id);
const send = m => chrome.runtime.sendMessage(m);
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
let host = "";
try { const u = new URL(tab.url); if (/^https?:$/.test(u.protocol)) host = u.hostname.replace(/^www\./, ""); } catch {}
const has = (list, h) => list.some(x => h === x || h.endsWith("." + x));
const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : n >= 1e4 ? Math.round(n / 1e3) + "k" : String(n);

async function render() {
  const s = await send({ get: true });
  const t = await send({ tabInfo: tab.id });
  $("host").textContent = host || "-";
  const paused = host && has(s.paused, host);
  $("on").checked = !!host && !paused;
  $("on").disabled = !host;
  $("state").textContent = !host ? "Not available on this page" : paused ? "Paused on this site" : "Active on this site";
  document.body.classList.toggle("off", !host || paused);
  $("pop").checked = has(s.popupAllow, host);
  $("n-req").textContent = fmt(t.requests || 0);
  $("n-pop").textContent = fmt((t.popups || 0) + (t.redirects || 0));
  $("n-ov").textContent = fmt(t.overlays || 0);
  const st = s.stats;
  $("life").textContent = `All time: ${fmt(st.requests)} requests · ${fmt(st.popups + st.redirects)} popups/redirects · ${fmt(st.overlays)} overlays`;
  return s;
}
let s = await render();

$("on").onchange = async e => {
  s = await send({ get: true });
  const paused = e.target.checked ? s.paused.filter(h => !(host === h || host.endsWith("." + h))) : [...new Set([...s.paused, host])];
  await send({ set: { paused } });
  chrome.tabs.reload(tab.id);
  render();
};
$("pop").onchange = async e => {
  s = await send({ get: true });
  const popupAllow = e.target.checked ? [...new Set([...s.popupAllow, host])] : s.popupAllow.filter(h => h !== host);
  await send({ set: { popupAllow } });
  chrome.tabs.reload(tab.id);
};
$("pick").onclick = async () => { await send({ pick: tab.id }).catch(() => {}); window.close(); };
$("opts").onclick = () => chrome.runtime.openOptionsPage();
