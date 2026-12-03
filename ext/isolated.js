// Isolated-world bridge: forwards guard reports to the background, shows the
// "popup blocked" toast in the top frame, and runs the element picker.
(() => {
  if (window.__bastionIso) return;
  window.__bastionIso = true;
  const sent = { go: 0, other: 0 };
  document.addEventListener("bastion:report", e => {
    let d; try { d = JSON.parse(e.detail); } catch { return; }
    if (!d || typeof d.kind !== "string") return;
    if (++sent[d.kind === "go" ? "go" : "other"] > (d.kind === "go" ? 2000 : 200)) return; // a hostile page can spam this event; cap it
    chrome.runtime.sendMessage({ report: { kind: d.kind, url: String(d.url || ""), by: typeof d.by === "string" ? d.by : null } }).catch(() => {});
  });

  if (window !== window.top) return;

  // ---------------- toast ----------------
  let host, list, hideTimer;
  const toast = ({ kind, url }) => {
    if (!host) {
      host = document.createElement("bastion-toast");
      const root = host.attachShadow({ mode: "closed" });
      root.innerHTML = `<style>
        :host{all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647;font:13px/1.35 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
        .box{background:#16181d;color:#e9eaee;border:1px solid #2c3038;border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.35);padding:10px 12px;width:320px}
        .row{display:flex;gap:8px;align-items:baseline;padding:4px 0}
        .row+.row{border-top:1px solid #262a31}
        b{font-weight:600;color:#ff8a7a;flex:none}
        .u{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#a9adb7;flex:1;min-width:0}
        .acts{display:flex;gap:6px;margin-top:8px}
        button{all:unset;cursor:pointer;font-size:12px;padding:4px 8px;border-radius:6px;background:#262a31;color:#e9eaee}
        button:hover{background:#323743}
        .x{margin-left:auto;background:none;color:#7d828d}
      </style><div class="box"><div class="list"></div><div class="acts">
        <button data-a="once">Open last one</button><button data-a="site">Allow popups here</button><button class="x" data-a="x">✕</button></div></div>`;
      list = root.querySelector(".list");
      root.querySelector(".acts").addEventListener("click", e => {
        const a = e.target.dataset?.a;
        const last = host.dataset.last;
        if (a === "once" && last) chrome.runtime.sendMessage({ openOnce: last });
        if (a === "site") chrome.runtime.sendMessage({ allowPopups: location.hostname.replace(/^www\./, "") }).then(() => location.reload());
        host.remove(); host = null;
      });
      (document.body || document.documentElement).appendChild(host);
    }
    const row = document.createElement("div");
    row.className = "row";
    row.innerHTML = `<b></b><span class="u"></span>`;
    row.firstChild.textContent = kind === "redirect" ? "Redirect blocked" : "Popup blocked";
    row.lastChild.textContent = url.replace(/^https?:\/\//, "");
    list.prepend(row);
    while (list.children.length > 3) list.lastChild.remove();
    if (kind === "popup") host.dataset.last = url;
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => { host?.remove(); host = null; }, 6000);
  };

  // ---------------- element picker ----------------
  const cssEsc = s => CSS.escape(s);
  const selectorFor = el => {
    const parts = [];
    for (; el && el.nodeType === 1 && el !== document.documentElement; el = el.parentElement) {
      if (el.id && !/\d{3,}/.test(el.id)) { parts.unshift("#" + cssEsc(el.id)); break; }
      let p = el.localName;
      const cls = [...el.classList].filter(c => !/\d{3,}|^(active|hover|show|open|visible)$/.test(c)).slice(0, 2);
      if (cls.length) p += "." + cls.map(cssEsc).join(".");
      const sib = el.parentElement ? [...el.parentElement.children].filter(c => c.localName === el.localName) : [];
      if (sib.length > 1 && !cls.length) p += `:nth-of-type(${sib.indexOf(el) + 1})`;
      parts.unshift(p);
      if (document.querySelectorAll(parts.join(" > ")).length === 1) break;
    }
    return parts.join(" > ");
  };
  const pick = () => {
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;background:rgba(179,38,30,.18);outline:2px solid #b3261e;transition:all .05s";
    const tip = document.createElement("div");
    tip.style.cssText = "position:fixed;left:50%;top:12px;transform:translateX(-50%);z-index:2147483647;background:#16181d;color:#e9eaee;font:13px -apple-system,sans-serif;padding:6px 10px;border-radius:8px";
    tip.textContent = "Click an element to block it · Esc to cancel";
    document.documentElement.append(box, tip);
    let cur;
    const move = e => {
      cur = document.elementFromPoint(e.clientX, e.clientY);
      if (!cur) return;
      const r = cur.getBoundingClientRect();
      Object.assign(box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
    };
    const done = () => { box.remove(); tip.remove(); removeEventListener("mousemove", move, true); removeEventListener("click", click, true); removeEventListener("keydown", key, true); };
    const click = e => {
      e.preventDefault(); e.stopImmediatePropagation();
      if (!cur) return done();
      const sel = selectorFor(cur);
      document.querySelectorAll(sel).forEach(n => n.style.setProperty("display", "none", "important"));
      chrome.runtime.sendMessage({ addFilter: `${location.hostname.replace(/^www\./, "")}##${sel}` });
      done();
    };
    const key = e => { if (e.key === "Escape") { e.preventDefault(); done(); } };
    addEventListener("mousemove", move, true);
    addEventListener("click", click, true);
    addEventListener("keydown", key, true);
  };

  chrome.runtime.onMessage.addListener(m => {
    if (m.toast) toast(m.toast);
    if (m.pick) pick();
  });
})();
