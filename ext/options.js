const $ = id => document.getElementById(id);
const send = m => chrome.runtime.sendMessage(m);
const LABELS = {
  ads: ["Ads", "EasyList, uBlock filters, Peter Lowe's list"],
  privacy: ["Trackers", "EasyPrivacy, uBlock privacy"],
  malware: ["Malware & scam domains", "uBlock badware, URLhaus"],
  unbreak: ["Unbreak", "Fixes for sites broken by over-blocking"],
  cookies: ["Cookie notices", "Fanboy's cookie list"],
  annoyances: ["Annoyances", "Newsletter popups, chat boxes, social widgets"],
};
const fmt = n => n.toLocaleString();
let s = await send({ get: true });
const counts = await send({ rulesetInfo: true });

function render() {
  $("s-req").textContent = fmt(s.stats.requests); $("s-pop").textContent = fmt(s.stats.popups);
  $("s-red").textContent = fmt(s.stats.redirects); $("s-ov").textContent = fmt(s.stats.overlays);
  for (const el of document.querySelectorAll("[data-k]")) el.checked = !!s[el.dataset.k];
  $("lists").innerHTML = "";
  for (const id of Object.keys(s.rulesets)) {
    const [name, desc] = LABELS[id] || [id, ""];
    const row = document.createElement("label");
    row.className = "row";
    row.innerHTML = `<span class="t"></span><span class="n"></span><input type="checkbox" class="sw">`;
    row.children[0].textContent = name;
    row.children[0].insertAdjacentHTML("beforeend", "<small></small>");
    row.querySelector("small").textContent = desc;
    row.children[1].textContent = fmt(counts[id] || 0) + " rules";
    const cb = row.querySelector("input");
    cb.checked = s.rulesets[id];
    cb.onchange = async () => { s = await send({ set: { rulesets: { ...s.rulesets, [id]: cb.checked } } }); };
    $("lists").append(row);
  }
  for (const key of ["paused", "popupAllow", "learned"]) {
    const box = $(key);
    const hosts = Array.isArray(s[key]) ? s[key] : Object.keys(s[key] || {});
    box.innerHTML = hosts.length ? "" : '<span class="mut">None</span>';
    for (const h of hosts) {
      const c = document.createElement("span");
      c.className = "chip";
      c.textContent = h;
      const b = document.createElement("button");
      b.textContent = "✕"; b.title = "Remove"; b.setAttribute("aria-label", "Remove " + h);
      b.onclick = async () => {
        const next = Array.isArray(s[key]) ? s[key].filter(x => x !== h) : Object.fromEntries(Object.entries(s[key]).filter(([x]) => x !== h));
        s = await send({ set: { [key]: next } }); render();
      };
      c.append(b); box.append(c);
    }
  }
}
render();
$("learned-clear").onclick = async () => { s = await send({ set: { learned: {} } }); render(); };
$("uf").value = s.userFilters;
for (const el of document.querySelectorAll("[data-k]")) el.onchange = async () => { s = await send({ set: { [el.dataset.k]: el.checked } }); };
$("save").onclick = async () => {
  s = await send({ set: { userFilters: $("uf").value } });
  $("uf-msg").textContent = "Saved. Reload pages to apply.";
};

// migration: offer to remove the blockers Bastion replaces
async function old() {
  const list = await send({ oldExtensions: true });
  $("welcome").style.display = list.length ? "block" : "none";
  $("w-h").hidden = !list.length;
  $("old").innerHTML = "";
  for (const e of list) {
    const r = document.createElement("div");
    r.className = "row";
    r.innerHTML = `<span class="t"></span><button class="btn">Remove</button>`;
    r.firstChild.textContent = e.name;
    r.lastChild.onclick = async () => { await send({ uninstall: e.id }); old(); };
    $("old").append(r);
  }
}
old();
chrome.storage.onChanged.addListener(async () => { s = await send({ get: true }); render(); });
