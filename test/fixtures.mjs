// Fake sites for the regression suite. Every *.test host resolves to 127.0.0.1 (see run.mjs).
// Each case: page HTML on site.test, what the test clicks, and the expected outcome.
const OTHER = "http://other.test:8787/landing";
const AD = "http://ads.test:8787/ad";
// ad-hop URLs shaped like the live ones (see risk.js); *.qpon / *.sbs resolve to 127.0.0.1 too
const TOKEN = "7Qo78R1u78fJ7fLvT1pdZV2P4gOu5iz8lk1uipKV5lCU9D0SMkrXdFY3";
const HOP = `http://yz.woolderstrolld.qpon:8787/cx/${TOKEN}`;
const STREAM = `http://watch.mirror.sbs:8787/live/${TOKEN}`; // odd-looking but the user clicked it
const page = (body, head = "") => `<!doctype html><html><head><meta charset=utf-8>${head}<style>body{margin:0;font:16px sans-serif}#blank{position:absolute;left:600px;top:500px;width:200px;height:100px}.row{display:block;margin:20px;padding:10px;background:#eee;width:300px}</style></head><body>${body}<div id=blank></div></body></html>`;

export const CASES = [
  // ---------- legit: must keep working ----------
  { id: "legit-onclick-open", kind: "legit", click: "#go", expect: { tabs: [OTHER], mainStays: true },
    html: page(`<table><tr><td id=go class=row onclick="window.open('${OTHER}','_blank')">streamer</td></tr></table>`) },
  { id: "legit-anchor-blank", kind: "legit", click: "#go", expect: { tabs: [OTHER], mainStays: true },
    html: page(`<a id=go class=row href="${OTHER}" target=_blank>link</a>`) },
  { id: "legit-delegated-bubble", kind: "legit", click: "#go", expect: { tabs: [OTHER], mainStays: true },
    html: page(`<button id=go class="row share">share</button><script>document.addEventListener('click',e=>{if(e.target.closest('.share'))window.open('${OTHER}','_blank')})</script>`) },
  { id: "legit-async-open-after-button", kind: "legit", click: "#go", expect: { tabs: [OTHER], mainStays: true },
    html: page(`<button id=go class=row onclick="setTimeout(()=>window.open('${OTHER}','_blank'),150)">pay</button>`) },
  { id: "legit-same-tab-link", kind: "legit", click: "#go", expect: { tabs: [], mainTo: OTHER },
    html: page(`<a id=go class=row href="${OTHER}">same tab</a>`) },
  { id: "legit-samesite-global-popup", kind: "legit", click: "#blank", expect: { tabs: ["http://www.site.test:8787/help"], mainStays: true },
    html: page(`<script>addEventListener('click',()=>window.open('http://www.site.test:8787/help'),true)</script>`) },
  { id: "legit-firstparty-load-redirect", kind: "legit", click: null, expect: { tabs: [], mainTo: OTHER },
    html: page(`<script>setTimeout(()=>location.href='${OTHER}',300)</script>`) },
  { id: "legit-iframe-postmessage-redirect", kind: "legit", click: "iframe", expect: { tabs: [], mainTo: OTHER },
    html: page(`<iframe src="http://other.test:8787/widget" style="width:400px;height:200px;margin:200px"></iframe><script>addEventListener('message',e=>{if(e.data==='paid')location.href='${OTHER}'})</script>`) },

  { id: "legit-capture-open-clicked-link", kind: "legit", click: "#go", expect: { tabs: [OTHER], mainStays: true },
    html: page(`<a id=go class=row href="${OTHER}">external</a><script>document.addEventListener('click',e=>{const a=e.target.closest('a');if(a){e.preventDefault();window.open(a.href)}},true)</script>`) },
  { id: "legit-cdn-script-sso-redirect", kind: "legit", click: null, expect: { tabs: [], mainTo: "http://login.idp.test:8787/authorize" },
    html: page(`<script src="http://cdn.thirdparty.test:8787/sso.js"></script>`) },

  // YouTube-shaped player: absolute, transparent <video>. Clicking it (pause) must reach the
  // site's handler and must not hide the video (that left audio over a blank player).
  { id: "legit-click-video-player", kind: "legit", click: "#v", expect: { tabs: [], mainStays: true, check: "window.clicked === 1 && getComputedStyle(v).visibility === 'visible'" },
    html: page(`<div style="position:relative;width:640px;height:360px;background:#000"><video id=v style="position:absolute;left:0;top:0;width:640px;height:360px" onclick="window.clicked=(window.clicked||0)+1"></video></div>`) },

  // ---------- malicious: must be stopped ----------
  { id: "ad-capture-listener-popup", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<script>addEventListener('click',()=>window.open('${AD}'),true)</script>`) },
  { id: "ad-capture-listener-while-clicking-real-link", kind: "ad", click: "#go", expect: { tabs: [OTHER], mainStays: true },
    html: page(`<table><tr><td id=go class=row onclick="window.open('${OTHER}','_blank')">streamer</td></tr></table><script>document.addEventListener('click',()=>window.open('${AD}'),true)</script>`) },
  { id: "ad-bubble-listener-blank-area", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<script>document.addEventListener('click',()=>window.open('${AD}'))</script>`) },
  { id: "ad-invisible-overlay-div", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<div onclick="window.open('${AD}');" style="position:fixed;inset:0;z-index:2147483647;opacity:0"></div>`) },
  { id: "ad-invisible-overlay-anchor", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<a href="${AD}" target=_blank style="position:fixed;inset:0;z-index:999999;background:transparent"></a>`) },
  { id: "ad-tab-under", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<script>addEventListener('click',()=>{window.open(location.href);location.href='${AD}'},true)</script>`) },
  { id: "ad-async-tab-under-blank", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<script>addEventListener('click',()=>setTimeout(()=>{window.open('${AD}')||0;location.replace('${AD}')},50),true)</script>`) },
  { id: "ad-iframe-blur-hijack", kind: "ad", click: "iframe", expect: { tabs: [], mainStays: true },
    html: page(`<iframe src="http://other.test:8787/player" style="width:400px;height:200px;margin:200px"></iframe><script src="http://thirdparty.test:8787/blur.js"></script>`) },
  { id: "ad-iframe-blur-hijack-inline", kind: "ad", click: "iframe", expect: { tabs: [], mainStays: true },
    html: page(`<iframe src="http://other.test:8787/player" style="width:400px;height:200px;margin:200px"></iframe><script>addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement.tagName==='IFRAME')location.href='${AD}'},0))</script>`) },
  { id: "ad-thirdparty-load-redirect", kind: "ad", click: null, expect: { tabs: [], mainStays: true },
    html: page(`<script src="http://thirdparty.test:8787/redirect.js"></script>`) },
  { id: "ad-clean-open-from-iframe", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<script>const f=document.createElement('iframe');f.style.display='none';document.body.appendChild(f);const o=f.contentWindow.open;addEventListener('click',()=>o.call(window,'${AD}'),true)</script>`) },
  { id: "ad-synthetic-anchor-click", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<script>addEventListener('click',()=>{const a=document.createElement('a');a.href='${AD}';a.target='_blank';a.click()},true)</script>`) },
  { id: "ad-dispatch-anchor-click", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<script>addEventListener('mousedown',()=>{const a=document.createElement('a');a.href='${AD}';a.target='_blank';document.body.append(a);a.dispatchEvent(new MouseEvent('click',{bubbles:true}))},true)</script>`) },
  { id: "ad-form-submit-blank", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<script>addEventListener('click',()=>{const f=document.createElement('form');f.action='${AD}';f.target='_blank';document.body.append(f);f.submit()},true)</script>`) },
  { id: "ad-document-open-3args", kind: "ad", click: "#blank", expect: { tabs: [], mainStays: true },
    html: page(`<script>addEventListener('click',()=>document.open('${AD}','x',''),true)</script>`) },
  { id: "ad-cancels-real-link-newtab", kind: "ad", click: "#go", expect: { tabs: [OTHER], mainStays: true, note: "ad preventDefaults the link; we block the ad and replay the link" },
    html: page(`<a id=go class=row href="${OTHER}" target=_blank>stream</a><script>addEventListener('click',e=>{e.preventDefault();window.open('${AD}')},true)</script>`) },
  { id: "ad-cancels-real-link-sametab", kind: "ad", click: "#go", expect: { tabs: [], mainTo: OTHER },
    html: page(`<a id=go class=row href="${OTHER}">stream</a><script>document.addEventListener('click',e=>{e.preventDefault();window.open('${AD}')},true)</script>`) },
  { id: "legit-spa-router-prevents-default", kind: "legit", click: "#go", expect: { tabs: [], mainStays: true },
    html: page(`<a id=go class=row href="/case/legit-spa-router-prevents-default?x">route</a><script>document.addEventListener('click',e=>{const a=e.target.closest('a');if(a){e.preventDefault();history.pushState(0,'',location.pathname)}})</script>`) },
  { id: "ad-iframe-open-pointerdown-cancel-then-tabunder", kind: "ad", click: "#go", expect: { tabs: [OTHER], mainStays: true, note: "the totalsportek pattern" },
    html: page(`<a id=go class=row href="${OTHER}" target=_blank><span>stream</span></a><script>const f=document.createElement('iframe');f.style.display='none';document.body.appendChild(f);const o=f.contentWindow.open;let armed=0;document.addEventListener('pointerdown',()=>{o.call(window,'${AD}');armed=1},true);document.addEventListener('click',e=>{if(armed){e.preventDefault();setTimeout(()=>location.href='${AD}',30)}})</script>`) },
  { id: "ad-known-popup-host-via-real-link", kind: "ad", click: "#go", expect: { tabs: [], mainStays: true, note: "background net closes tabs to $popup-listed ad hosts" },
    html: page(`<a id=go class=row href="https://revmasters.com/x" target=_blank>looks legit</a>`) },

  // ---------- 2026-11-15: totalsportek hijack to yz.woolderstrolld.qpon ----------
  { id: "ad-firstparty-script-redirect-to-adhop", kind: "ad", click: null, expect: { tabs: [], mainStays: true, note: "inline ad code looks first-party; the destination gives it away" },
    html: page(`<script>setTimeout(()=>location.href='${HOP}',300)</script>`) },
  { id: "ad-adhop-popup-from-button", kind: "ad", click: "#go", expect: { tabs: [], mainStays: true },
    html: page(`<button id=go class=row onclick="window.open('${HOP}')">watch</button>`) },
  { id: "ad-tabunder-after-allowed-popup", kind: "ad", click: "#go", expect: { tabs: [OTHER], mainStays: true, note: "popup let through, then this tab sent away" },
    html: page(`<button id=go class=row onclick="window.open('${OTHER}');setTimeout(()=>location.href='${AD}',100)">watch</button>`) },
  { id: "ad-iframe-blur-hijack-chatty-frame", kind: "ad", click: "iframe", expect: { tabs: [], mainStays: true, note: "a live-chat iframe posting messages must not disable the blur check" },
    html: page(`<iframe src="http://other.test:8787/player" style="width:400px;height:200px;margin:200px"></iframe><iframe src="http://chat.test:8787/chat" style="width:100px;height:100px"></iframe><script>addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement.tagName==='IFRAME')location.href='${AD}'},0))</script>`) },
  { id: "ad-player-iframe-busts-top", kind: "ad", click: "iframe", expect: { tabs: [], mainStays: true, note: "ad code inside the player frame sets top.location; background watchdog sends the tab back" },
    html: page(`<iframe src="http://player.test:8787/bust" style="width:400px;height:200px;margin:200px"></iframe>`) },
  { id: "ad-player-iframe-busts-top-adhop", kind: "ad", click: "iframe", expect: { tabs: [], mainStays: true },
    html: page(`<iframe src="http://player.test:8787/bust-hop" style="width:400px;height:200px;margin:200px"></iframe>`) },
  { id: "legit-user-clicks-odd-looking-link", kind: "legit", click: "#go", expect: { tabs: [], mainTo: STREAM },
    html: page(`<a id=go class=row href="${STREAM}">stream 1</a>`) },
  { id: "legit-user-clicks-odd-looking-link-newtab", kind: "legit", click: "#go", expect: { tabs: [STREAM], mainStays: true },
    html: page(`<a id=go class=row href="${STREAM}" target=_blank>stream 1</a>`) },
  { id: "legit-link-inside-iframe-target-top", kind: "legit", click: "iframe", expect: { tabs: [], mainTo: OTHER },
    html: page(`<iframe src="http://widget.test:8787/toplink" style="width:400px;height:200px;margin:200px"></iframe>`) },
];

// sub-resources served for the cases above
export const ROUTES = {
  "other.test/landing": () => page("<h1>landing</h1>"),
  "other.test/player": () => page("<video width=300 height=150></video><div style='width:400px;height:200px' onclick=''>player</div>"),
  "other.test/widget": () => page(`<button style="width:400px;height:200px" onclick="parent.postMessage('paid','*')">Pay</button>`),
  "ads.test/ad": () => page("<h1>AD</h1>"),
  [`yz.woolderstrolld.qpon/cx/${TOKEN}`]: () => page("<h1>AD HOP</h1>"),
  [`watch.mirror.sbs/live/${TOKEN}`]: () => page("<h1>stream</h1>"),
  "chat.test/chat": () => page("<script>setInterval(()=>parent.postMessage('tick','*'),100)</script>"),
  "player.test/bust": () => page(`<div style="width:400px;height:200px" onclick="top.location.href='${AD}'">player</div>`),
  "player.test/bust-hop": () => page(`<div style="width:400px;height:200px" onclick="top.location.href='${HOP}'">player</div>`),
  "widget.test/toplink": () => page(`<a href="${OTHER}" target=_top style="display:block;width:400px;height:200px">read more</a>`),
  "thirdparty.test/redirect.js": () => ["setTimeout(()=>{location.href='" + AD + "'},200)", "text/javascript"],
  "login.idp.test/authorize": () => page("<h1>sign in</h1>"),
  "cdn.thirdparty.test/sso.js": () => ["setTimeout(()=>{location.href='http://login.idp.test:8787/authorize'},200)", "text/javascript"],
  "thirdparty.test/blur.js": () => ["addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement.tagName==='IFRAME')location.href='" + AD + "'},0))", "text/javascript"],
};
